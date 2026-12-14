# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from plane.db.models import (
    ApprovalAuditLog,
    ApprovalClarification,
    ApprovalDecision,
    ApprovalDelegation,
    ApprovalInstance,
    ApprovalInstanceStatus,
    ApprovalNodeInstance,
    ApprovalQuorumMode,
    ApprovalResolverType,
    ApprovalRound,
    ApprovalSigningLevel,
    ApprovalStageInstance,
    ApprovalStageStatus,
    ApprovalStepActionType,
    ApprovalTask,
    ApprovalTaskRole,
    FileAsset,
    HrEmployeeProfile,
    Issue,
    Page,
    Project,
    ProjectMember,
    User,
    UserSignatureProfile,
    WorkflowTemplate,
    Workspace,
    WorkspaceMember,
)
from plane.hr.sync_service import vmhrm_global_admin_emails
from plane.license.models import Instance, InstanceAdmin

from .access import can_read_workflow_issue, can_read_workflow_page
from .crypto import (
    append_audit_log,
    compute_round_diff,
    compute_snapshot_sha256,
    validate_signature_png_data_url,
    verify_step_up_auth,
)
from .notifications import record_issue_approval_activity, schedule_workflow_notifications

POSITIVE_DECISIONS = {
    ApprovalDecision.INITIALED,
    ApprovalDecision.APPROVED,
    ApprovalDecision.ADVISORY_NOTED,
}

VALID_TASK_DECISIONS = {
    ApprovalDecision.INITIALED,
    ApprovalDecision.APPROVED,
    ApprovalDecision.ADVISORY_NOTED,
    ApprovalDecision.CHANGES_REQUESTED,
    ApprovalDecision.RETURNED_PREV_STEP,
    ApprovalDecision.REJECTED,
}

WORKFLOW_ATTACHMENT_IDS_FIELD = "approval_attachment_asset_ids"
MAX_WORKFLOW_ATTACHMENT_COUNT = 20


class WorkflowValidationError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


class WorkflowForbiddenError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


def validate_submitter_signature_form_data(
    form_data: dict[str, Any], *, required: bool
) -> dict[str, Any]:
    signature_key = "submitter_signature_data_url"
    raw_signature = form_data.get(signature_key)
    if not raw_signature:
        if required:
            raise WorkflowValidationError(
                "submitter_signature_required",
                "Cần có chữ ký của người đề xuất trước khi gửi tờ trình.",
            )
        return form_data

    try:
        signature = validate_signature_png_data_url(raw_signature)
    except ValueError as exc:
        raise WorkflowValidationError("invalid_submitter_signature", str(exc)) from exc
    return {**form_data, signature_key: signature}


def validate_workflow_attachment_ids(
    form_data: dict[str, Any], *, workspace: Workspace | None, user: User
) -> dict[str, Any]:
    raw_asset_ids = form_data.get(WORKFLOW_ATTACHMENT_IDS_FIELD, [])
    if raw_asset_ids in (None, ""):
        raw_asset_ids = []
    if not isinstance(raw_asset_ids, list):
        raise WorkflowValidationError("invalid_approval_attachments", "Danh sách tệp đính kèm không hợp lệ.")
    if len(raw_asset_ids) > MAX_WORKFLOW_ATTACHMENT_COUNT:
        raise WorkflowValidationError(
            "too_many_approval_attachments",
            f"Mỗi hồ sơ được đính kèm tối đa {MAX_WORKFLOW_ATTACHMENT_COUNT} tệp.",
        )

    asset_ids: list[str] = []
    for raw_asset_id in raw_asset_ids:
        try:
            asset_ids.append(str(UUID(str(raw_asset_id).strip())))
        except (TypeError, ValueError, AttributeError) as exc:
            raise WorkflowValidationError("invalid_approval_attachment_id", "Mã tệp đính kèm không hợp lệ.") from exc
    asset_ids = list(dict.fromkeys(asset_ids))
    if not asset_ids:
        return {**form_data, WORKFLOW_ATTACHMENT_IDS_FIELD: []}
    if workspace is None:
        raise WorkflowValidationError("attachment_workspace_required", "Cần chọn phòng ban trước khi tải tệp lên.")

    valid_asset_ids = set(
        str(asset_id)
        for asset_id in FileAsset.objects.filter(
            id__in=asset_ids,
            workspace=workspace,
            created_by=user,
            entity_type=FileAsset.EntityTypeContext.ISSUE_ATTACHMENT,
            issue__isnull=True,
            page__isnull=True,
            is_uploaded=True,
            is_deleted=False,
            deleted_at__isnull=True,
        ).values_list("id", flat=True)
    )
    if valid_asset_ids != set(asset_ids):
        raise WorkflowValidationError(
            "approval_attachment_not_available",
            "Một hoặc nhiều tệp chưa tải xong hoặc không thuộc hồ sơ của bạn.",
        )
    return {**form_data, WORKFLOW_ATTACHMENT_IDS_FIELD: asset_ids}


class WorkflowConflictError(Exception):
    def __init__(self, code: str, detail: str, extra: dict[str, Any] | None = None):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.extra = extra or {}


def parse_vnd_amount(raw_value: Any) -> Decimal:
    if raw_value in (None, ""):
        return Decimal("0")
    try:
        dec = Decimal(str(raw_value).strip())
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise WorkflowValidationError("invalid_amount", "Tổng giá trị không hợp lệ.") from exc
    if not dec.is_finite() or dec < 0:
        raise WorkflowValidationError("invalid_amount", "Tổng giá trị phải lớn hơn hoặc bằng 0.")
    return dec.quantize(Decimal("1"))


def generate_reference_code(now=None) -> str:
    ts = now or timezone.now()
    prefix = f"TK-{ts.strftime('%Y%m')}-"
    existing_codes = list(
        ApprovalInstance.all_objects.filter(reference_code__startswith=prefix).values_list("reference_code", flat=True)
    )
    purged_codes = list(
        ApprovalAuditLog.objects.filter(
            purged_instance_id__isnull=False,
            event_type="INSTANCE_CREATED",
            payload__reference_code__startswith=prefix,
        ).values_list("payload__reference_code", flat=True)
    )
    max_seq = 0
    for code in [*existing_codes, *purged_codes]:
        suffix = code[len(prefix) :]
        if suffix.isdigit():
            max_seq = max(max_seq, int(suffix))
    next_seq = max_seq + 1
    while True:
        candidate = f"{prefix}{next_seq:04d}"
        if not ApprovalInstance.all_objects.filter(reference_code=candidate).exists():
            return candidate
        next_seq += 1


def generate_verification_token() -> str:
    while True:
        token = secrets.token_urlsafe(32)
        if not ApprovalInstance.all_objects.filter(verification_token=token).exists():
            return token


def get_effective_stages(instance: ApprovalInstance) -> list[dict[str, Any]]:
    if instance.custom_stages and isinstance(instance.custom_stages, list):
        return instance.custom_stages
    if instance.template_version_id and instance.template_version is not None:
        return instance.template_version.stages or []
    return []


def build_data_snapshot(instance: ApprovalInstance) -> dict[str, Any]:
    effective_stages = get_effective_stages(instance)
    snapshot: dict[str, Any] = {
        "title": instance.title,
        "summary": instance.summary or "",
        "total_amount": str(instance.total_amount),
        "currency": instance.currency or "VND",
        "dntt_reference_number": instance.dntt_reference_number or "",
        "require_executive": bool(instance.require_executive),
        "document_number": instance.document_number or "",
        "entity_scope": instance.entity_scope,
        "form_data": instance.form_data or {},
        "effective_stages": effective_stages,
    }
    if instance.issue_id and instance.issue is not None:
        snapshot["issue_id"] = str(instance.issue_id)
        snapshot["issue_name"] = instance.issue.name
        snapshot["issue_priority"] = instance.issue.priority
        snapshot["issue_description_stripped"] = instance.issue.description_stripped or ""
        snapshot["issue_target_date"] = (
            instance.issue.target_date.isoformat() if instance.issue.target_date else None
        )
    if instance.page_id and instance.page is not None:
        snapshot["page_id"] = str(instance.page_id)
        snapshot["page_name"] = instance.page.name or ""
        snapshot["page_description_stripped"] = instance.page.description_stripped or ""
    return snapshot


def build_attachments_manifest(instance: ApprovalInstance) -> list[dict[str, Any]]:
    assets_by_id: dict[str, FileAsset] = {}
    if instance.issue_id:
        linked_assets = FileAsset.objects.filter(
            issue_id=instance.issue_id,
            is_deleted=False,
            deleted_at__isnull=True,
        ).order_by("created_at", "id")
    elif instance.page_id:
        linked_assets = FileAsset.objects.filter(
            page_id=instance.page_id,
            is_deleted=False,
            deleted_at__isnull=True,
        ).order_by("created_at", "id")
    else:
        linked_assets = FileAsset.objects.none()

    for asset in linked_assets:
        assets_by_id[str(asset.id)] = asset

    selected_asset_ids = (instance.form_data or {}).get(WORKFLOW_ATTACHMENT_IDS_FIELD, [])
    if isinstance(selected_asset_ids, list) and selected_asset_ids and instance.origin_workspace_id:
        workflow_assets = FileAsset.objects.filter(
            id__in=selected_asset_ids,
            workspace_id=instance.origin_workspace_id,
            created_by_id=instance.submitted_by_id,
            entity_type=FileAsset.EntityTypeContext.ISSUE_ATTACHMENT,
            issue__isnull=True,
            page__isnull=True,
            is_uploaded=True,
            is_deleted=False,
            deleted_at__isnull=True,
        )
        for asset in workflow_assets:
            assets_by_id[str(asset.id)] = asset

    manifest: list[dict[str, Any]] = []
    for asset in assets_by_id.values():
        attrs = asset.attributes if isinstance(asset.attributes, dict) else {}
        filename = attrs.get("name") or (str(asset.asset).rsplit("/", 1)[-1] if asset.asset else str(asset.id))
        size = int(asset.size or attrs.get("size") or 0)
        meta = asset.storage_metadata if isinstance(asset.storage_metadata, dict) else {}
        digest = meta.get("sha256") or meta.get("etag", "").strip('"')
        if not digest or len(digest) != 64:
            ident = f"{asset.id}:{filename}:{size}:{asset.asset}"
            digest = hashlib.sha256(ident.encode("utf-8")).hexdigest()
        manifest.append(
            {
                "asset_id": str(asset.id),
                "filename": str(filename),
                "size": size,
                "sha256": str(digest),
                "content_type": str(attrs.get("type") or ""),
                "download_url": (
                    f"/api/workflows/instances/{instance.id}/attachments/{asset.id}/download/"
                ),
            }
        )
    return manifest


def resolve_department_workspace(slug_hint: str | None) -> Workspace | None:
    if not slug_hint:
        return None
    cleaned = slug_hint.strip()
    if not cleaned:
        return None

    exact = Workspace.objects.filter(slug__iexact=cleaned, deleted_at__isnull=True).first()
    if exact is not None:
        return exact

    lower_hint = cleaned.lower()
    alias_filters = Q()
    if lower_hint in {"cntt", "cntt1", "it", "phong-cntt"}:
        alias_filters = (
            Q(slug__iexact="cntt1")
            | Q(slug__iexact="cntt")
            | Q(slug__iexact="it")
            | Q(slug__icontains="cntt")
            | Q(name__icontains="CNTT")
            | Q(name__icontains="Công nghệ thông tin")
        )
    elif lower_hint in {"ke-toan", "ketoan", "finance", "accounting", "tckt"}:
        alias_filters = (
            Q(slug__icontains="ke-toan")
            | Q(slug__icontains="ketoan")
            | Q(slug__icontains="finance")
            | Q(name__icontains="Kế toán")
            | Q(name__icontains="Tài chính")
        )
    elif lower_hint in {"ban-giam-doc", "bgd", "bdh", "executive", "board"}:
        alias_filters = (
            Q(slug__iexact="bgd")
            | Q(slug__icontains="ban-giam-doc")
            | Q(slug__icontains="giam-doc")
            | Q(slug__icontains="bgd")
            | Q(slug__icontains="board")
            | Q(name__icontains="Giám Đốc")
            | Q(name__icontains="Giám đốc")
            | Q(name__icontains="BGĐ")
        )
    elif lower_hint in {"hanh-chinh", "hcth", "hcns", "phong-hanh-chinh"}:
        alias_filters = (
            Q(slug__icontains="hanh-chinh")
            | Q(slug__iexact="hcth")
            | Q(name__icontains="Hành chính")
        )
    elif lower_hint in {"nhan-su", "hr", "nhansu", "phong-nhan-su"}:
        alias_filters = (
            Q(slug__icontains="nhan-su")
            | Q(slug__icontains="nhansu")
            | Q(slug__iexact="hr")
            | Q(name__icontains="Nhân sự")
        )
    elif lower_hint in {"mua-hang", "muahang", "purchasing", "procurement"}:
        alias_filters = (
            Q(slug__icontains="muahang")
            | Q(slug__icontains="mua-hang")
            | Q(name__icontains="Mua hàng")
            | Q(name__icontains="Mua Hàng")
        )
    elif lower_hint in {"marketing", "mkt", "phong-marketing"}:
        alias_filters = (
            Q(slug__icontains="marketing")
            | Q(slug__iexact="mkt")
            | Q(name__icontains="Marketing")
        )
    elif lower_hint in {"du-hoc", "duhoc"}:
        alias_filters = (
            Q(slug__icontains="du-hoc")
            | Q(slug__icontains="duhoc")
            | Q(name__icontains="Du học")
        )
    elif lower_hint in {"van-tai", "vantai", "vthk", "dieu-do"}:
        alias_filters = (
            Q(slug__icontains="van-tai")
            | Q(slug__icontains="vantai")
            | Q(name__icontains="Vận tải")
            | Q(name__icontains="Điều độ")
        )
    elif lower_hint in {"tong-dai", "tongdai", "cskh"}:
        alias_filters = (
            Q(slug__icontains="tong-dai")
            | Q(slug__icontains="tongdai")
            | Q(slug__iexact="cskh")
            | Q(name__icontains="Tổng đài")
            | Q(name__icontains="CSKH")
        )
    elif lower_hint in {"he-thong-phong-ve", "phong-ve", "phongve"}:
        alias_filters = (
            Q(slug__icontains="phong-ve")
            | Q(slug__icontains="phongve")
            | Q(name__icontains="Phòng Vé")
            | Q(name__icontains="Phòng vé")
        )
    elif lower_hint in {"chuyen-phat-nhanh", "cpn", "cphh", "chuyen-phat"}:
        alias_filters = (
            Q(slug__icontains="chuyen-phat")
            | Q(slug__iexact="cpn")
            | Q(slug__iexact="cphh")
            | Q(name__icontains="Chuyển phát")
            | Q(name__icontains="CPN")
        )

    if alias_filters:
        return Workspace.objects.filter(alias_filters, deleted_at__isnull=True).order_by("created_at").first()
    return None


def check_circular_delegation(
    delegator_id,
    delegatee_id,
    valid_from,
    valid_until,
    template_id=None,
) -> bool:
    """Return True if adding delegator_id -> delegatee_id introduces a direct or transitive cycle."""
    target_str = str(delegator_id)
    if str(delegatee_id) == target_str:
        return True

    visited: set[str] = set()
    frontier: list[str] = [str(delegatee_id)]

    while frontier and len(visited) < 25:
        curr_id = frontier.pop(0)
        if curr_id in visited:
            continue
        visited.add(curr_id)

        scope_q = Q(template__isnull=True)
        if template_id is not None:
            scope_q = Q(template__isnull=True) | Q(template_id=template_id)
        else:
            # Global delegation overlaps with any active delegation
            scope_q = Q()

        outgoing = ApprovalDelegation.objects.filter(
            delegator_id=curr_id,
            is_active=True,
            deleted_at__isnull=True,
            valid_from__lt=valid_until,
            valid_until__gt=valid_from,
        ).filter(scope_q)

        for next_id in outgoing.values_list("delegatee_id", flat=True):
            next_str = str(next_id)
            if next_str == target_str:
                return True
            if next_str not in visited:
                frontier.append(next_str)

    return False


def resolve_effective_assignee(
    user: User,
    template_id,
    now=None,
) -> tuple[User, User | None, str]:
    """
    Resolve active OOO delegation at stage activation time.
    Returns (assigned_user, delegated_from_user, task_role).
    """
    ts = now or timezone.now()
    curr = user
    visited = {str(user.id)}

    for _ in range(5):
        delegation = (
            ApprovalDelegation.objects.filter(
                delegator_id=curr.id,
                is_active=True,
                deleted_at__isnull=True,
                valid_from__lte=ts,
                valid_until__gte=ts,
            )
            .filter(Q(template__isnull=True) | Q(template_id=template_id))
            .select_related("delegatee")
            .order_by("-template_id", "-created_at")
            .first()
        )
        if delegation is None:
            break
        delegatee = delegation.delegatee
        if not delegatee.is_active or delegatee.is_bot or str(delegatee.id) in visited:
            break
        visited.add(str(delegatee.id))
        curr = delegatee

    if curr.id != user.id:
        return curr, user, ApprovalTaskRole.DELEGATE
    return user, None, ApprovalTaskRole.PRIMARY


def normalize_and_validate_stages(stages: Any) -> list[dict[str, Any]]:
    """Validate and normalize template or per-instance custom_stages definitions."""
    if not isinstance(stages, list) or not stages:
        raise WorkflowValidationError("invalid_stages", "Quy trình phải có ít nhất 1 bước phê duyệt.")

    valid_actions = set(ApprovalStepActionType.values)
    valid_quorums = set(ApprovalQuorumMode.values)
    valid_signing_levels = set(ApprovalSigningLevel.values)
    valid_resolvers = set(ApprovalResolverType.values)
    seen_keys: set[str] = set()
    cleaned_stages: list[dict[str, Any]] = []

    for idx, stg in enumerate(stages, start=1):
        if not isinstance(stg, dict):
            raise WorkflowValidationError("invalid_stage_item", "Cấu trúc bước phê duyệt không hợp lệ.")
        nodes = stg.get("nodes")
        if not isinstance(nodes, list) or not nodes:
            raise WorkflowValidationError("empty_stage_nodes", f"Bước {idx} phải có ít nhất 1 nhánh xử lý.")

        try:
            sla_hours = max(int(stg.get("sla_hours") or 24), 1)
        except (ValueError, TypeError) as exc:
            raise WorkflowValidationError("invalid_sla_hours", f"Thời hạn SLA tại Bước {idx} không hợp lệ.") from exc

        raw_stg_min = stg.get("min_amount")
        stg_min_amount = int(parse_vnd_amount(raw_stg_min)) if raw_stg_min not in (None, "") else None

        cleaned_nodes: list[dict[str, Any]] = []
        for n_idx, nd in enumerate(nodes, start=1):
            if not isinstance(nd, dict):
                raise WorkflowValidationError("invalid_node_item", "Cấu trúc nhánh phê duyệt không hợp lệ.")

            key = str(nd.get("key") or f"stage_{idx}_node_{n_idx}").strip()[:64]
            if not key:
                raise WorkflowValidationError("invalid_node_key", "Mã nhánh phê duyệt không được để trống.")
            if key in seen_keys:
                raise WorkflowValidationError(
                    "duplicate_node_key",
                    f"Mã nhánh phê duyệt '{key}' bị trùng lặp trong quy trình.",
                )
            seen_keys.add(key)

            name = str(nd.get("name") or f"Nhánh {n_idx}").strip()[:255]
            if not name:
                raise WorkflowValidationError("invalid_node_name", "Tên nhánh phê duyệt không được để trống.")

            action_type = str(nd.get("action_type") or "REVIEW_INITIAL").strip().upper()
            if action_type not in valid_actions:
                raise WorkflowValidationError(
                    "invalid_action_type",
                    f"Loại hành động '{action_type}' tại nhánh '{name}' không hợp lệ.",
                )

            quorum_mode = str(nd.get("quorum_mode") or "ANY_ONE").strip().upper()
            if quorum_mode not in valid_quorums:
                raise WorkflowValidationError(
                    "invalid_quorum_mode",
                    f"Chế độ biểu quyết '{quorum_mode}' tại nhánh '{name}' không hợp lệ.",
                )

            try:
                quorum_required = max(int(nd.get("quorum_required") or 1), 1)
            except (ValueError, TypeError) as exc:
                raise WorkflowValidationError("invalid_quorum_required", "Số lượng biểu quyết không hợp lệ.") from exc

            signing_level = str(nd.get("signing_level") or "L1_INTERNAL").strip().upper()
            if signing_level not in valid_signing_levels:
                raise WorkflowValidationError(
                    "invalid_signing_level",
                    f"Cấp độ chữ ký '{signing_level}' tại nhánh '{name}' không hợp lệ.",
                )

            resolver_type = str(nd.get("resolver_type") or "ORIGIN_WORKSPACE_ADMIN").strip().upper()
            if resolver_type not in valid_resolvers:
                raise WorkflowValidationError(
                    "invalid_resolver_type",
                    f"Cơ chế định tuyến người duyệt '{resolver_type}' tại nhánh '{name}' không hợp lệ.",
                )

            raw_explicit = nd.get("explicit_user_ids") or []
            if not isinstance(raw_explicit, list):
                raise WorkflowValidationError("invalid_explicit_users", "Danh sách người duyệt chỉ định không hợp lệ.")
            explicit_user_ids = [str(uid).strip() for uid in raw_explicit if str(uid).strip()]

            raw_nd_min = nd.get("min_amount")
            nd_min_amount = int(parse_vnd_amount(raw_nd_min)) if raw_nd_min not in (None, "") else None

            raw_ws_slug = nd.get("department_workspace_slug")
            dept_ws_slug = str(raw_ws_slug).strip() if raw_ws_slug and str(raw_ws_slug).strip() else None

            cleaned_nodes.append(
                {
                    "key": key,
                    "name": name,
                    "department_workspace_slug": dept_ws_slug,
                    "department_label": str(nd.get("department_label") or "").strip()[:120],
                    "action_type": action_type,
                    "quorum_mode": quorum_mode,
                    "quorum_required": quorum_required,
                    "is_advisory_only": bool(nd.get("is_advisory_only", False)),
                    "is_mandatory_veto": bool(nd.get("is_mandatory_veto", False)),
                    "is_locked_governance": bool(nd.get("is_locked_governance", False)),
                    "signing_level": signing_level,
                    "resolver_type": resolver_type,
                    "explicit_user_ids": explicit_user_ids,
                    "min_amount": nd_min_amount,
                }
            )

        cleaned_stages.append(
            {
                "sequence_order": idx,
                "name": str(stg.get("name") or f"Bước {idx}").strip()[:255],
                "sla_hours": sla_hours,
                "min_amount": stg_min_amount,
                "require_executive": bool(stg.get("require_executive", False)),
                "nodes": cleaned_nodes,
            }
        )

    return cleaned_stages


def enforce_locked_governance_nodes(
    template_stages: list[dict[str, Any]] | None,
    custom_stages: list[dict[str, Any]],
    total_amount: Decimal,
) -> list[dict[str, Any]]:
    """
    Ensure custom_stages retains every applicable `is_locked_governance: True` node
    from template_version.stages (where min_amount is None/0 or total_amount >= min_amount).
    """
    custom_nodes_by_key: dict[str, dict[str, Any]] = {
        str(nd.get("key") or ""): nd
        for stg in custom_stages
        for nd in (stg.get("nodes") or [])
    }

    for stg in template_stages or []:
        raw_stg_min = stg.get("min_amount")
        stg_applies = (
            raw_stg_min is None
            or Decimal(str(raw_stg_min)) <= 0
            or total_amount >= Decimal(str(raw_stg_min))
        )
        if not stg_applies:
            continue

        for tpl_nd in stg.get("nodes") or []:
            if tpl_nd.get("is_locked_governance") is not True:
                continue
            raw_nd_min = tpl_nd.get("min_amount")
            nd_applies = (
                raw_nd_min is None
                or Decimal(str(raw_nd_min)) <= 0
                or total_amount >= Decimal(str(raw_nd_min))
            )
            if not nd_applies:
                continue

            locked_key = str(tpl_nd.get("key") or "").strip()
            locked_name = str(tpl_nd.get("name") or locked_key).strip()
            if locked_key not in custom_nodes_by_key:
                raise WorkflowValidationError(
                    "locked_governance_node_removed",
                    f"Không được xóa bước kiểm soát bắt buộc theo quy chế công ty: {locked_name}",
                )

            custom_nd = custom_nodes_by_key[locked_key]
            custom_nd["is_locked_governance"] = True
            if tpl_nd.get("is_mandatory_veto"):
                custom_nd["is_mandatory_veto"] = True
                custom_nd["is_advisory_only"] = False

            tpl_slug = str(tpl_nd.get("department_workspace_slug") or "").strip()
            if tpl_slug:
                cust_slug = str(custom_nd.get("department_workspace_slug") or "").strip()
                if not cust_slug:
                    custom_nd["department_workspace_slug"] = tpl_slug
                else:
                    tpl_ws = resolve_department_workspace(tpl_slug)
                    cust_ws = resolve_department_workspace(cust_slug)
                    if tpl_ws is not None and (cust_ws is None or cust_ws.id != tpl_ws.id):
                        raise WorkflowValidationError(
                            "locked_governance_department_altered",
                            f"Không được thay đổi phòng ban kiểm soát bắt buộc theo quy chế công ty: {locked_name}",
                        )
                    if tpl_ws is None and cust_slug.lower() != tpl_slug.lower():
                        raise WorkflowValidationError(
                            "locked_governance_department_altered",
                            f"Không được thay đổi phòng ban kiểm soát bắt buộc theo quy chế công ty: {locked_name}",
                        )

    return custom_stages


def is_cross_added_global_admin_membership(
    wm: WorkspaceMember,
    ws: Workspace | None,
    global_admin_user_ids: set,
) -> bool:
    """
    Return True if WorkspaceMember is a cross-added global IT/instance-admin account
    that does NOT actually belong to `ws`'s HR department.
    """
    u = wm.member
    hp: HrEmployeeProfile | None = None
    if "hr_profile" in u._state.fields_cache:
        hp = u._state.fields_cache.get("hr_profile")
    else:
        try:
            hp = u.hr_profile
        except HrEmployeeProfile.DoesNotExist:
            hp = None
    if hp is not None and hp.deleted_at is not None:
        hp = None

    belongs_to_dept = False
    if hp is not None and ws is not None:
        if hp.primary_workspace_id == ws.id:
            belongs_to_dept = True
        elif hp.org_unit_id and hp.org_unit and hp.org_unit.mapped_workspace_id == ws.id:
            belongs_to_dept = True
        elif (
            ws.slug in {"cntt", "cntt1"}
            and hp.org_unit_id
            and hp.org_unit
            and hp.org_unit.code == "VP_PHONG_CONG_NGHE_THONG_TIN"
        ):
            belongs_to_dept = True

    if belongs_to_dept:
        return False

    email_lower = (u.email or "").strip().lower()
    global_emails = set(vmhrm_global_admin_emails())
    return bool(
        u.is_superuser
        or u.id in global_admin_user_ids
        or email_lower in global_emails
        or (wm.company_role or "").strip() == "Quản trị hệ thống"
    )


def _users_from_workspace(workspace_id, min_role: int = 20) -> list[User]:
    if not workspace_id:
        return []
    memberships = list(
        WorkspaceMember.objects.filter(
            workspace_id=workspace_id,
            role__gte=min_role,
            is_active=True,
            deleted_at__isnull=True,
            member__is_active=True,
            member__is_bot=False,
        )
        .select_related("member", "member__hr_profile", "member__hr_profile__org_unit", "workspace")
        .order_by("-role", "created_at")
    )
    if not memberships:
        return []

    ws = memberships[0].workspace
    global_admin_ids = set(
        InstanceAdmin.objects.filter(role__gte=15, deleted_at__isnull=True).values_list("user_id", flat=True)
    )
    dept_wms = [wm for wm in memberships if not is_cross_added_global_admin_membership(wm, ws, global_admin_ids)]
    effective_wms = dept_wms if dept_wms else memberships

    def _wm_sort_key(wm: WorkspaceMember):
        hp: HrEmployeeProfile | None = None
        if "hr_profile" in wm.member._state.fields_cache:
            hp = wm.member._state.fields_cache.get("hr_profile")
        if hp is not None and hp.deleted_at is not None:
            hp = None
        lvl = int(hp.level_order) if hp is not None else 999
        emp_code = (hp.employee_code or "ZZZZ") if hp is not None else "ZZZZ"
        is_owner_rank = 0 if (ws and ws.owner_id == wm.member_id) else 1
        return (-int(wm.role or 0), lvl, is_owner_rank, emp_code, wm.created_at)

    effective_wms.sort(key=_wm_sort_key)
    return [m.member for m in effective_wms]


def resolve_node_approvers(
    instance: ApprovalInstance,
    node: ApprovalNodeInstance,
    node_def: dict[str, Any],
) -> list[User]:
    """
    Resolve primary approver Users for a node with graceful fallbacks so workflows
    never stall with 0 assignees in small/demo workspaces.
    """
    overrides = instance.node_approver_overrides if isinstance(instance.node_approver_overrides, dict) else {}
    override_ids = overrides.get(node.node_key) or []
    if isinstance(override_ids, list) and override_ids:
        users_by_id = {
            str(u.id): u
            for u in User.objects.filter(id__in=override_ids, is_active=True, is_bot=False)
        }
        ordered = [users_by_id[str(uid)] for uid in override_ids if str(uid) in users_by_id]
        if ordered:
            return ordered

    resolver_type = (node_def.get("resolver_type") or "ORIGIN_WORKSPACE_ADMIN").upper()
    explicit_ids = node_def.get("explicit_user_ids") or []
    candidates: list[User] = []

    if resolver_type == "EXPLICIT_USERS" or (isinstance(explicit_ids, list) and explicit_ids):
        if explicit_ids:
            users_by_id = {
                str(u.id): u
                for u in User.objects.filter(id__in=explicit_ids, is_active=True, is_bot=False)
            }
            candidates = [users_by_id[str(uid)] for uid in explicit_ids if str(uid) in users_by_id]
            if candidates:
                return candidates

    if resolver_type == "DIRECT_MANAGER" and not candidates:
        hr_prof = (
            HrEmployeeProfile.objects.select_related("direct_manager")
            .filter(user_id=instance.submitted_by_id, deleted_at__isnull=True)
            .first()
        )
        if (
            hr_prof is not None
            and hr_prof.direct_manager is not None
            and hr_prof.direct_manager.is_active
            and not hr_prof.direct_manager.is_bot
        ):
            return [hr_prof.direct_manager]
        candidates = _users_from_workspace(instance.origin_workspace_id, min_role=20)

    elif resolver_type == "PROJECT_LEAD" and not candidates:
        if instance.origin_project_id:
            project = instance.origin_project or Project.objects.filter(pk=instance.origin_project_id).first()
            if project and project.project_lead_id:
                lead = User.objects.filter(pk=project.project_lead_id, is_active=True, is_bot=False).first()
                if lead:
                    candidates = [lead]
            if not candidates:
                proj_admins = (
                    ProjectMember.objects.filter(
                        project_id=instance.origin_project_id,
                        role__gte=20,
                        is_active=True,
                        deleted_at__isnull=True,
                        member__is_active=True,
                        member__is_bot=False,
                    )
                    .select_related("member")
                    .order_by("created_at")
                )
                candidates = [pm.member for pm in proj_admins]

    elif resolver_type == "TARGET_WORKSPACE_ADMIN":
        candidates = _users_from_workspace(node.department_workspace_id, min_role=20)
        if not candidates and node.department_workspace_id:
            candidates = _users_from_workspace(node.department_workspace_id, min_role=15)

    elif resolver_type == "TARGET_WORKSPACE_MEMBER":
        candidates = _users_from_workspace(node.department_workspace_id, min_role=15)

    elif resolver_type == "ORIGIN_WORKSPACE_ADMIN":
        candidates = _users_from_workspace(instance.origin_workspace_id, min_role=20)

    # Graceful fallback chain if primary resolver matched 0 users
    if not candidates and instance.origin_workspace_id:
        candidates = _users_from_workspace(instance.origin_workspace_id, min_role=20)
    if not candidates and instance.origin_workspace_id:
        candidates = _users_from_workspace(instance.origin_workspace_id, min_role=15)
    if not candidates:
        inst = Instance.objects.first()
        if inst:
            inst_admins = (
                InstanceAdmin.objects.filter(
                    instance=inst,
                    role__gte=15,
                    user__is_active=True,
                    user__is_bot=False,
                )
                .select_related("user")
                .order_by("-role", "created_at")
            )
            candidates = [ia.user for ia in inst_admins]
    if not candidates:
        candidates = [instance.submitted_by]

    # Deduplicate preserving order
    seen: set[str] = set()
    unique_users: list[User] = []
    for u in candidates:
        uid = str(u.id)
        if uid not in seen:
            seen.add(uid)
            unique_users.append(u)
    return unique_users


def _should_activate_stage(instance: ApprovalInstance, stage_def: dict[str, Any]) -> bool:
    raw_min = stage_def.get("min_amount")
    has_min = raw_min is not None and Decimal(str(raw_min)) > 0
    min_val = Decimal(str(raw_min)) if has_min else Decimal("0")
    req_exec = bool(stage_def.get("require_executive", False))

    if has_min and req_exec:
        return (instance.total_amount >= min_val) or bool(instance.require_executive)
    if has_min:
        return instance.total_amount >= min_val
    if req_exec:
        return bool(instance.require_executive)
    return True


def _should_activate_node(instance: ApprovalInstance, node_def: dict[str, Any]) -> bool:
    raw_min = node_def.get("min_amount")
    if raw_min is not None and Decimal(str(raw_min)) > 0:
        return instance.total_amount >= Decimal(str(raw_min))
    return True


def _find_node_def(instance: ApprovalInstance, stage_order: int, node_key: str) -> dict[str, Any]:
    stages = get_effective_stages(instance)
    for s_def in stages:
        if int(s_def.get("sequence_order", 0)) == int(stage_order):
            for n_def in s_def.get("nodes") or []:
                if n_def.get("key") == node_key:
                    return n_def
    for s_def in stages:
        for n_def in s_def.get("nodes") or []:
            if n_def.get("key") == node_key:
                return n_def
    return {"key": node_key, "resolver_type": "ORIGIN_WORKSPACE_ADMIN"}


def _activate_stage(
    instance: ApprovalInstance,
    stage: ApprovalStageInstance,
    actor: User | None,
    now=None,
) -> list[ApprovalTask]:
    """Activate a stage and create actionable ApprovalTasks (resolving OOO delegations) for non-skipped nodes."""
    ts = now or timezone.now()
    stage.status = ApprovalStageStatus.ACTIVE
    stage.sla_due_at = ts + timedelta(hours=max(int(stage.sla_hours or 24), 1))
    stage.sla_paused_at = None
    stage.sla_breached_at = None
    stage.save(update_fields=["status", "sla_due_at", "sla_paused_at", "sla_breached_at", "updated_at"])

    created_tasks: list[ApprovalTask] = []
    nodes = list(stage.nodes.filter(deleted_at__isnull=True).order_by("created_at", "id"))

    for node in nodes:
        if node.status == ApprovalStageStatus.SKIPPED:
            continue

        # Mark any leftover active/returned tasks from an earlier returned cycle as SUPERSEDED
        node.tasks.filter(deleted_at__isnull=True).exclude(
            decision__in=[
                ApprovalDecision.SUPERSEDED,
                ApprovalDecision.RETURNED_PREV_STEP,
                ApprovalDecision.WITHDRAWN,
            ]
        ).update(decision=ApprovalDecision.SUPERSEDED, updated_at=ts)

        node.status = ApprovalStageStatus.ACTIVE
        node.save(update_fields=["status", "updated_at"])

        node_def = _find_node_def(instance, stage.sequence_order, node.node_key)
        raw_approvers = resolve_node_approvers(instance, node, node_def)

        seen_effective: set[str] = set()
        for raw_user in raw_approvers:
            eff_user, delegated_from, role = resolve_effective_assignee(
                raw_user,
                instance.template_id,
                now=ts,
            )
            eff_id = str(eff_user.id)
            if eff_id in seen_effective:
                continue
            seen_effective.add(eff_id)

            task = ApprovalTask.objects.create(
                node=node,
                assigned_user=eff_user,
                delegated_from_user=delegated_from,
                task_role=role,
                decision=ApprovalDecision.PENDING,
            )
            created_tasks.append(task)

            if delegated_from is not None:
                append_audit_log(
                    instance=instance,
                    round_number=instance.current_round_number,
                    actor=actor,
                    event_type="TASK_DELEGATED_AUTO",
                    payload={
                        "stage_order": stage.sequence_order,
                        "node_key": node.node_key,
                        "delegator_id": str(delegated_from.id),
                        "delegatee_id": str(eff_user.id),
                        "task_id": str(task.id),
                    },
                )

    # Schedule cross-workspace notifications per node
    for task in created_tasks:
        schedule_workflow_notifications(
            instance=instance,
            actor=actor,
            receivers=[task.assigned_user],
            title=f"Yêu cầu phê duyệt [{instance.reference_code}]: {instance.title}",
            message_text=f"Bước '{stage.name}' ({task.node.node_name}) đang chờ bạn xem xét và ký duyệt.",
            event_type="STAGE_ACTIVATED",
            preferred_workspace=task.node.department_workspace,
        )

    return created_tasks


def _build_round_stages_and_activate(
    instance: ApprovalInstance,
    approval_round: ApprovalRound,
    actor: User,
    now=None,
) -> None:
    ts = now or timezone.now()
    stage_defs = sorted(
        get_effective_stages(instance),
        key=lambda item: int(item.get("sequence_order", 1)),
    )
    if not stage_defs:
        raise WorkflowValidationError("empty_template_stages", "Mẫu quy trình không có bước phê duyệt nào.")

    created_stages: list[ApprovalStageInstance] = []
    for s_def in stage_defs:
        seq = int(s_def.get("sequence_order", len(created_stages) + 1))
        sla_hours = max(int(s_def.get("sla_hours") or 24), 1)
        stage_needed = _should_activate_stage(instance, s_def)

        node_defs = s_def.get("nodes") or []
        node_needed_flags = [_should_activate_node(instance, n_def) if stage_needed else False for n_def in node_defs]
        any_node_needed = any(node_needed_flags)

        initial_stage_status = (
            ApprovalStageStatus.UPCOMING
            if (stage_needed and any_node_needed)
            else ApprovalStageStatus.SKIPPED
        )
        stage_obj = ApprovalStageInstance.objects.create(
            round=approval_round,
            sequence_order=seq,
            name=str(s_def.get("name") or f"Bước {seq}"),
            status=initial_stage_status,
            sla_hours=sla_hours,
        )

        for n_def, n_needed in zip(node_defs, node_needed_flags):
            dept_ws = resolve_department_workspace(n_def.get("department_workspace_slug"))
            dept_label = str(n_def.get("department_label") or "")
            if not dept_label:
                if dept_ws:
                    dept_label = dept_ws.name
                elif instance.origin_workspace:
                    dept_label = instance.origin_workspace.name
                else:
                    dept_label = "Nội bộ"

            ApprovalNodeInstance.objects.create(
                stage=stage_obj,
                node_key=str(n_def.get("key") or f"node_{seq}"),
                node_name=str(n_def.get("name") or stage_obj.name),
                department_workspace=dept_ws,
                department_label=dept_label[:120],
                action_type=str(n_def.get("action_type") or "REVIEW_INITIAL"),
                quorum_mode=str(n_def.get("quorum_mode") or "ANY_ONE"),
                quorum_required=max(int(n_def.get("quorum_required") or 1), 1),
                is_advisory_only=bool(n_def.get("is_advisory_only", False)),
                is_mandatory_veto=bool(n_def.get("is_mandatory_veto", False)),
                signing_level=str(n_def.get("signing_level") or "L1_INTERNAL"),
                status=ApprovalStageStatus.UPCOMING if n_needed else ApprovalStageStatus.SKIPPED,
            )

        created_stages.append(stage_obj)

    first_actionable = next((s for s in created_stages if s.status == ApprovalStageStatus.UPCOMING), None)
    if first_actionable is None:
        # All stages skipped -> auto-approve cleanly
        instance.status = ApprovalInstanceStatus.APPROVED
        instance.is_data_locked = True
        instance.save(update_fields=["status", "is_data_locked", "updated_at"])
        append_audit_log(
            instance=instance,
            round_number=approval_round.round_number,
            actor=actor,
            event_type="INSTANCE_APPROVED",
            payload={"auto_approved": True},
        )
        return

    _activate_stage(instance, first_actionable, actor=actor, now=ts)


def _require_workflow_source_access(*, user, issue, page, project_id):
    if issue and not can_read_workflow_issue(user, issue):
        raise WorkflowForbiddenError("issue_not_accessible", "Bạn không có quyền xem công việc được liên kết.")
    if page and not can_read_workflow_page(user, page, project_id):
        raise WorkflowForbiddenError("page_not_accessible", "Bạn không có quyền xem tài liệu được liên kết.")


def create_approval_instance(*, user: User, payload: dict[str, Any]) -> ApprovalInstance:
    template_id = payload.get("template_id")
    if not template_id:
        raise WorkflowValidationError("missing_template", "Vui lòng chọn mẫu quy trình trình ký.")

    template = (
        WorkflowTemplate.objects.select_related("active_version")
        .filter(pk=template_id, deleted_at__isnull=True)
        .first()
    )
    if template is None or not template.is_active:
        raise WorkflowValidationError("invalid_template", "Mẫu quy trình không tồn tại hoặc đã ngưng hoạt động.")

    template_version = template.active_version or template.versions.order_by("-version_number").first()
    if template_version is None:
        raise WorkflowValidationError("invalid_template_version", "Mẫu quy trình chưa có phiên bản phát hành.")

    title = str(payload.get("title") or "").strip()
    if not title:
        raise WorkflowValidationError("missing_title", "Tiêu đề hồ sơ trình ký không được để trống.")

    issue: Issue | None = None
    page: Page | None = None
    origin_project: Project | None = None
    origin_workspace: Workspace | None = None

    issue_id = payload.get("issue_id")
    if issue_id:
        issue = (
            Issue.objects.select_related("project", "workspace")
            .filter(pk=issue_id, deleted_at__isnull=True)
            .first()
        )
        if issue is None:
            raise WorkflowValidationError("issue_not_found", "Không tìm thấy hạng mục công việc (Issue) liên kết.")
        origin_project = issue.project
        origin_workspace = issue.workspace

    page_id = payload.get("page_id")
    if page_id:
        page = Page.objects.select_related("workspace").filter(pk=page_id, deleted_at__isnull=True).first()
        if page is None:
            raise WorkflowValidationError("page_not_found", "Không tìm thấy tài liệu (Page) liên kết.")
        if origin_workspace is None:
            origin_workspace = page.workspace

    if payload.get("origin_project_id") and origin_project is None:
        origin_project = (
            Project.objects.select_related("workspace")
            .filter(pk=payload["origin_project_id"], deleted_at__isnull=True)
            .first()
        )
        if origin_project and origin_workspace is None:
            origin_workspace = origin_project.workspace

    if (
        origin_project
        and not issue
        and not page
        and not ProjectMember.objects.filter(project=origin_project, member=user, is_active=True).exists()
    ):
        raise WorkflowForbiddenError("project_not_accessible", "Bạn không có quyền xem dự án được liên kết.")

    _require_workflow_source_access(
        user=user, issue=issue, page=page, project_id=origin_project.id if origin_project else None
    )

    if payload.get("origin_workspace_slug") and origin_workspace is None:
        origin_workspace = resolve_department_workspace(str(payload["origin_workspace_slug"]).strip())

    if origin_workspace is None:
        hr_prof = (
            HrEmployeeProfile.objects.select_related("primary_workspace", "org_unit__mapped_workspace")
            .filter(user=user, deleted_at__isnull=True)
            .first()
        )
        if hr_prof is not None:
            if hr_prof.primary_workspace and hr_prof.primary_workspace.deleted_at is None:
                origin_workspace = hr_prof.primary_workspace
            elif (
                hr_prof.org_unit
                and hr_prof.org_unit.mapped_workspace
                and hr_prof.org_unit.mapped_workspace.deleted_at is None
            ):
                origin_workspace = hr_prof.org_unit.mapped_workspace

    if origin_workspace is None:
        first_ws_member = (
            WorkspaceMember.objects.filter(
                member=user,
                is_active=True,
                deleted_at__isnull=True,
                workspace__deleted_at__isnull=True,
            )
            .select_related("workspace")
            .order_by("-role", "created_at")
            .first()
        )
        if first_ws_member:
            origin_workspace = first_ws_member.workspace

    total_amount = parse_vnd_amount(payload.get("total_amount"))
    form_data = payload.get("form_data") if isinstance(payload.get("form_data"), dict) else {}
    submitter_hr_name = (
        HrEmployeeProfile.objects.filter(user_id=user.id, deleted_at__isnull=True)
        .values_list("full_name", flat=True)
        .first()
    )
    submitter_hr_name = submitter_hr_name or f"{user.first_name or ''} {user.last_name or ''}".strip()
    if submitter_hr_name and str(submitter_hr_name).strip():
        form_data = {**form_data, "submitter_full_name": str(submitter_hr_name).strip()}
    form_data = validate_workflow_attachment_ids(form_data, workspace=origin_workspace, user=user)
    form_data = validate_submitter_signature_form_data(
        form_data,
        required=template.code == "TO_TRINH_NOI_BO_VAN_MINH",
    )
    overrides = (
        payload.get("node_approver_overrides")
        if isinstance(payload.get("node_approver_overrides"), dict)
        else {}
    )
    custom_stages: list[dict[str, Any]] = []
    if "custom_stages" in payload and payload["custom_stages"] is not None:
        normalized_stages = normalize_and_validate_stages(payload["custom_stages"])
        custom_stages = enforce_locked_governance_nodes(
            template_version.stages,
            normalized_stages,
            total_amount,
        )

    entity_scope = template.entity_scope
    if issue is not None:
        entity_scope = "ISSUE"
    elif page is not None and entity_scope not in {"PAGE", "DNTT"}:
        entity_scope = "PAGE"

    with transaction.atomic():
        instance = ApprovalInstance.objects.create(
            reference_code=generate_reference_code(),
            template=template,
            template_version=template_version,
            entity_scope=entity_scope,
            origin_workspace=origin_workspace,
            origin_project=origin_project,
            issue=issue,
            page=page,
            dntt_reference_number=str(payload.get("dntt_reference_number") or "").strip()[:64],
            title=title[:255],
            summary=str(payload.get("summary") or "").strip(),
            total_amount=total_amount,
            currency="VND",
            require_executive=bool(payload.get("require_executive", False)),
            form_data=form_data,
            custom_stages=custom_stages,
            node_approver_overrides=overrides,
            status=ApprovalInstanceStatus.DRAFT,
            current_round_number=0,
            is_data_locked=False,
            verification_token=generate_verification_token(),
            submitted_by=user,
        )
        append_audit_log(
            instance=instance,
            round_number=0,
            actor=user,
            event_type="INSTANCE_CREATED",
            payload={
                "reference_code": instance.reference_code,
                "template_code": template.code,
                "version_number": template_version.version_number,
                "total_amount": str(instance.total_amount),
                "issue_id": str(instance.issue_id) if instance.issue_id else None,
            },
        )
        if bool(payload.get("submit_immediately", False)):
            submit_approval_instance(instance=instance, actor=user)

    return instance


def submit_approval_instance(*, instance: ApprovalInstance, actor: User) -> ApprovalInstance:
    with transaction.atomic():
        locked_inst = (
            ApprovalInstance.objects.select_for_update(of=("self",))
            .select_related("template", "template_version", "origin_workspace", "origin_project", "issue", "page")
            .get(pk=instance.pk)
        )
        if locked_inst.status != ApprovalInstanceStatus.DRAFT:
            raise WorkflowValidationError(
                "invalid_status_for_submit",
                "Chỉ có thể gửi trình ký từ trạng thái Bản nháp (DRAFT).",
            )
        if locked_inst.submitted_by_id != actor.id:
            raise WorkflowForbiddenError("not_submitter", "Chỉ người khởi tạo mới được phép gửi hồ sơ trình ký.")

        _require_workflow_source_access(
            user=actor, issue=locked_inst.issue, page=locked_inst.page, project_id=locked_inst.origin_project_id
        )
        locked_inst.form_data = validate_workflow_attachment_ids(
            locked_inst.form_data or {},
            workspace=locked_inst.origin_workspace,
            user=actor,
        )
        now = timezone.now()
        data_snapshot = build_data_snapshot(locked_inst)
        attachments_manifest = build_attachments_manifest(locked_inst)
        snapshot_sha256 = compute_snapshot_sha256(data_snapshot, attachments_manifest)

        round_obj = ApprovalRound.objects.create(
            instance=locked_inst,
            round_number=1,
            submitted_by=actor,
            submitted_at=now,
            data_snapshot=data_snapshot,
            attachments_manifest=attachments_manifest,
            diff_from_previous=[],
            snapshot_sha256=snapshot_sha256,
        )

        old_status = locked_inst.status
        locked_inst.status = ApprovalInstanceStatus.PENDING
        locked_inst.current_round_number = 1
        locked_inst.is_data_locked = True
        locked_inst.latest_snapshot_sha256 = snapshot_sha256
        locked_inst.save(
            update_fields=[
                "status",
                "current_round_number",
                "is_data_locked",
                "latest_snapshot_sha256",
                "updated_at",
            ]
        )

        append_audit_log(
            instance=locked_inst,
            round_number=1,
            actor=actor,
            event_type="ROUND_SUBMITTED",
            payload={
                "round_number": 1,
                "snapshot_sha256": snapshot_sha256,
                "total_amount": str(locked_inst.total_amount),
            },
        )

        _build_round_stages_and_activate(locked_inst, round_obj, actor=actor, now=now)

        record_issue_approval_activity(
            instance=locked_inst,
            actor=actor,
            verb="submitted_for_approval",
            old_value=old_status,
            new_value=locked_inst.status,
            comment=f"Trình ký hồ sơ [{locked_inst.reference_code}] (Vòng 1)",
        )
        schedule_workflow_notifications(
            instance=locked_inst,
            actor=actor,
            receivers=[locked_inst.submitted_by],
            title=f"Đã tiếp nhận phiếu trình [{locked_inst.reference_code}]",
            message_text=f"Phiếu '{locked_inst.title}' đã được nộp và chuyển tới người xử lý bước đầu.",
            event_type="ROUND_SUBMITTED",
            preferred_workspace=locked_inst.origin_workspace,
            include_actor=True,
        )
        return locked_inst


def resubmit_approval_instance(
    *,
    instance: ApprovalInstance,
    actor: User,
    payload: dict[str, Any],
) -> ApprovalInstance:
    with transaction.atomic():
        locked_inst = (
            ApprovalInstance.objects.select_for_update(of=("self",))
            .select_related("template", "template_version", "origin_workspace", "origin_project", "issue", "page")
            .get(pk=instance.pk)
        )
        if locked_inst.status not in {
            ApprovalInstanceStatus.CHANGES_REQUESTED,
            ApprovalInstanceStatus.WITHDRAWN,
            ApprovalInstanceStatus.REJECTED,
        }:
            raise WorkflowValidationError(
                "invalid_status_for_resubmit",
                "Hồ sơ chỉ được trình lại khi ở trạng thái Yêu cầu chỉnh sửa, Đã rút hoặc Bị từ chối.",
            )
        if locked_inst.submitted_by_id != actor.id:
            raise WorkflowForbiddenError("not_submitter", "Chỉ người trình hồ sơ mới được phép trình lại.")

        _require_workflow_source_access(
            user=actor, issue=locked_inst.issue, page=locked_inst.page, project_id=locked_inst.origin_project_id
        )
        if "title" in payload and payload["title"] is not None:
            new_title = str(payload["title"]).strip()
            if not new_title:
                raise WorkflowValidationError("missing_title", "Tiêu đề hồ sơ không được để trống.")
            locked_inst.title = new_title[:255]

        if "summary" in payload and payload["summary"] is not None:
            locked_inst.summary = str(payload["summary"]).strip()

        if "dntt_reference_number" in payload and payload["dntt_reference_number"] is not None:
            locked_inst.dntt_reference_number = str(payload["dntt_reference_number"]).strip()[:64]

        if "total_amount" in payload and payload["total_amount"] is not None:
            locked_inst.total_amount = parse_vnd_amount(payload["total_amount"])

        if "require_executive" in payload and payload["require_executive"] is not None:
            locked_inst.require_executive = bool(payload["require_executive"])

        if "form_data" in payload and isinstance(payload["form_data"], dict):
            merged_form = dict(locked_inst.form_data or {})
            merged_form.update(payload["form_data"])
            locked_inst.form_data = merged_form

        submitter_hr_name = (
            HrEmployeeProfile.objects.filter(user_id=actor.id, deleted_at__isnull=True)
            .values_list("full_name", flat=True)
            .first()
        )
        submitter_hr_name = submitter_hr_name or f"{actor.first_name or ''} {actor.last_name or ''}".strip()
        if submitter_hr_name and str(submitter_hr_name).strip():
            locked_inst.form_data = {
                **(locked_inst.form_data or {}),
                "submitter_full_name": str(submitter_hr_name).strip(),
            }
        locked_inst.form_data = validate_workflow_attachment_ids(
            locked_inst.form_data or {},
            workspace=locked_inst.origin_workspace,
            user=actor,
        )
        locked_inst.form_data = validate_submitter_signature_form_data(
            locked_inst.form_data or {},
            required=locked_inst.template.code == "TO_TRINH_NOI_BO_VAN_MINH",
        )

        if "custom_stages" in payload and payload["custom_stages"] is not None:
            normalized_stages = normalize_and_validate_stages(payload["custom_stages"])
            locked_inst.custom_stages = enforce_locked_governance_nodes(
                locked_inst.template_version.stages,
                normalized_stages,
                locked_inst.total_amount,
            )
        elif locked_inst.custom_stages:
            locked_inst.custom_stages = enforce_locked_governance_nodes(
                locked_inst.template_version.stages,
                locked_inst.custom_stages,
                locked_inst.total_amount,
            )

        # Reload issue/page so any edits made while unlocked are captured in new snapshot
        if locked_inst.issue_id:
            locked_inst.issue = Issue.objects.filter(pk=locked_inst.issue_id).first()
        if locked_inst.page_id:
            locked_inst.page = Page.objects.filter(pk=locked_inst.page_id).first()

        prev_round = (
            ApprovalRound.objects.filter(instance=locked_inst, round_number=locked_inst.current_round_number).first()
        )
        now = timezone.now()
        new_round_number = locked_inst.current_round_number + 1
        data_snapshot = build_data_snapshot(locked_inst)
        attachments_manifest = build_attachments_manifest(locked_inst)
        snapshot_sha256 = compute_snapshot_sha256(data_snapshot, attachments_manifest)

        diffs = compute_round_diff(prev_round.data_snapshot if prev_round else {}, data_snapshot)

        new_round = ApprovalRound.objects.create(
            instance=locked_inst,
            round_number=new_round_number,
            submitted_by=actor,
            submitted_at=now,
            data_snapshot=data_snapshot,
            attachments_manifest=attachments_manifest,
            diff_from_previous=diffs,
            snapshot_sha256=snapshot_sha256,
        )

        old_status = locked_inst.status
        locked_inst.status = ApprovalInstanceStatus.PENDING
        locked_inst.current_round_number = new_round_number
        locked_inst.is_data_locked = True
        locked_inst.latest_snapshot_sha256 = snapshot_sha256
        locked_inst.save()

        comment = str(payload.get("comment") or "").strip()
        append_audit_log(
            instance=locked_inst,
            round_number=new_round_number,
            actor=actor,
            event_type="ROUND_RESUBMITTED",
            payload={
                "round_number": new_round_number,
                "snapshot_sha256": snapshot_sha256,
                "changed_fields": [d["field"] for d in diffs],
                "comment": comment,
            },
        )

        _build_round_stages_and_activate(locked_inst, new_round, actor=actor, now=now)

        record_issue_approval_activity(
            instance=locked_inst,
            actor=actor,
            verb="resubmitted_for_approval",
            old_value=old_status,
            new_value=locked_inst.status,
            comment=comment or f"Trình ký lại [{locked_inst.reference_code}] (Vòng {new_round_number})",
        )
        schedule_workflow_notifications(
            instance=locked_inst,
            actor=actor,
            receivers=[locked_inst.submitted_by],
            title=f"Đã tiếp nhận phiếu trình lại [{locked_inst.reference_code}]",
            message_text=(
                f"Phiếu '{locked_inst.title}' đã được nộp lại ở vòng {new_round_number} "
                "và chuyển tới người xử lý bước đầu."
            ),
            event_type="ROUND_RESUBMITTED",
            preferred_workspace=locked_inst.origin_workspace,
            include_actor=True,
        )
        return locked_inst


def withdraw_approval_instance(
    *,
    instance: ApprovalInstance,
    actor: User,
    comment: str = "",
) -> ApprovalInstance:
    with transaction.atomic():
        locked_inst = (
            ApprovalInstance.objects.select_for_update(of=("self",))
            .select_related("issue")
            .get(pk=instance.pk)
        )
        if locked_inst.status in {
            ApprovalInstanceStatus.APPROVED,
            ApprovalInstanceStatus.REJECTED,
            ApprovalInstanceStatus.WITHDRAWN,
        }:
            raise WorkflowValidationError(
                "cannot_withdraw_finalized",
                "Không thể rút hồ sơ đã phê duyệt, từ chối hoặc đã thu hồi.",
            )
        if locked_inst.submitted_by_id != actor.id:
            raise WorkflowForbiddenError("not_submitter", "Chỉ người trình hồ sơ mới được phép rút hồ sơ.")

        now = timezone.now()
        if locked_inst.current_round_number > 0:
            curr_round = ApprovalRound.objects.filter(
                instance=locked_inst,
                round_number=locked_inst.current_round_number,
            ).first()
            if curr_round:
                ApprovalTask.objects.filter(
                    node__stage__round=curr_round,
                    decision=ApprovalDecision.PENDING,
                ).update(decision=ApprovalDecision.WITHDRAWN, decided_at=now, updated_at=now)
                ApprovalNodeInstance.objects.filter(
                    stage__round=curr_round,
                    status__in=[ApprovalStageStatus.ACTIVE, ApprovalStageStatus.UPCOMING],
                ).update(status=ApprovalStageStatus.SKIPPED, updated_at=now)
                ApprovalStageInstance.objects.filter(
                    round=curr_round,
                    status__in=[ApprovalStageStatus.ACTIVE, ApprovalStageStatus.UPCOMING],
                ).update(status=ApprovalStageStatus.SKIPPED, sla_paused_at=None, updated_at=now)

        old_status = locked_inst.status
        locked_inst.status = ApprovalInstanceStatus.WITHDRAWN
        locked_inst.is_data_locked = False
        locked_inst.save(update_fields=["status", "is_data_locked", "updated_at"])

        append_audit_log(
            instance=locked_inst,
            round_number=locked_inst.current_round_number,
            actor=actor,
            event_type="INSTANCE_WITHDRAWN",
            payload={"comment": (comment or "").strip()},
        )

        record_issue_approval_activity(
            instance=locked_inst,
            actor=actor,
            verb="withdrawn_approval",
            old_value=old_status,
            new_value=locked_inst.status,
            comment=comment or f"Rút hồ sơ trình ký [{locked_inst.reference_code}]",
        )
        return locked_inst


def clarify_approval_instance(
    *,
    instance: ApprovalInstance,
    actor: User,
    payload: dict[str, Any],
) -> ApprovalInstance:
    message = str(payload.get("message") or "").strip()
    if not message:
        raise WorkflowValidationError("empty_clarification", "Nội dung trao đổi giải trình không được để trống.")

    with transaction.atomic():
        locked_inst = (
            ApprovalInstance.objects.select_for_update(of=("self",))
            .select_related("origin_workspace", "submitted_by")
            .get(pk=instance.pk)
        )
        if locked_inst.status not in {
            ApprovalInstanceStatus.PENDING,
            ApprovalInstanceStatus.CLARIFICATION_NEEDED,
        }:
            raise WorkflowValidationError(
                "invalid_status_for_clarify",
                "Chỉ có thể gửi yêu cầu / phản hồi giải trình khi hồ sơ đang trình ký.",
            )

        curr_round = ApprovalRound.objects.filter(
            instance=locked_inst,
            round_number=locked_inst.current_round_number,
        ).first()
        if curr_round is None:
            raise WorkflowValidationError("missing_round", "Không tìm thấy vòng trình ký hiện tại.")

        is_response = payload.get("is_response")
        if is_response is None:
            is_response = (
                locked_inst.submitted_by_id == actor.id
                and locked_inst.status == ApprovalInstanceStatus.CLARIFICATION_NEEDED
            )
        elif not isinstance(is_response, bool):
            raise WorkflowValidationError("invalid_clarification_response", "Loại trao đổi giải trình không hợp lệ.")

        if is_response:
            if (
                locked_inst.submitted_by_id != actor.id
                or locked_inst.status != ApprovalInstanceStatus.CLARIFICATION_NEEDED
            ):
                raise WorkflowForbiddenError(
                    "cannot_respond_to_clarification", "Chỉ người trình mới được phản hồi yêu cầu giải trình đang chờ."
                )
        elif not ApprovalTask.objects.filter(
            node__stage__round=curr_round,
            node__stage__status=ApprovalStageStatus.ACTIVE,
            node__status=ApprovalStageStatus.ACTIVE,
            assigned_user=actor,
            decision=ApprovalDecision.PENDING,
        ).exists():
            raise WorkflowForbiddenError(
                "cannot_request_clarification", "Chỉ người đang được giao xử lý mới được yêu cầu giải trình."
            )

        now = timezone.now()
        clar_item = ApprovalClarification.objects.create(
            round=curr_round,
            author=actor,
            message=message,
            is_response=is_response,
        )

        active_stages = list(curr_round.stages.filter(status=ApprovalStageStatus.ACTIVE, deleted_at__isnull=True))

        if not is_response:
            locked_inst.status = ApprovalInstanceStatus.CLARIFICATION_NEEDED
            locked_inst.save(update_fields=["status", "updated_at"])
            for stage in active_stages:
                if stage.sla_paused_at is None:
                    stage.sla_paused_at = now
                    stage.save(update_fields=["sla_paused_at", "updated_at"])

            append_audit_log(
                instance=locked_inst,
                round_number=curr_round.round_number,
                actor=actor,
                event_type="CLARIFICATION_REQUESTED",
                payload={
                    "clarification_id": str(clar_item.id),
                    "message": message,
                    "sla_paused": True,
                },
            )
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[locked_inst.submitted_by],
                title=f"Yêu cầu giải trình [{locked_inst.reference_code}]: {locked_inst.title}",
                message_text=message,
                event_type="CLARIFICATION_REQUESTED",
                preferred_workspace=locked_inst.origin_workspace,
            )
        else:
            locked_inst.status = ApprovalInstanceStatus.PENDING
            locked_inst.save(update_fields=["status", "updated_at"])
            for stage in active_stages:
                if stage.sla_paused_at is not None:
                    paused_delta = max(now - stage.sla_paused_at, timedelta(0))
                    if stage.sla_due_at is not None:
                        stage.sla_due_at = stage.sla_due_at + paused_delta
                    stage.sla_paused_at = None
                    stage.save(update_fields=["sla_due_at", "sla_paused_at", "updated_at"])

            append_audit_log(
                instance=locked_inst,
                round_number=curr_round.round_number,
                actor=actor,
                event_type="CLARIFICATION_RESPONDED",
                payload={
                    "clarification_id": str(clar_item.id),
                    "message": message,
                    "sla_resumed": True,
                },
            )
            pending_tasks = ApprovalTask.objects.filter(
                node__stage__in=active_stages,
                decision=ApprovalDecision.PENDING,
                deleted_at__isnull=True,
            ).select_related("assigned_user")
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[t.assigned_user for t in pending_tasks],
                title=f"Đã phản hồi giải trình [{locked_inst.reference_code}]: {locked_inst.title}",
                message_text=message,
                event_type="CLARIFICATION_RESPONDED",
                preferred_workspace=locked_inst.origin_workspace,
            )

        return locked_inst


def consult_approval_task(
    *,
    instance: ApprovalInstance,
    task_id,
    actor: User,
    payload: dict[str, Any],
) -> ApprovalInstance:
    consultant_id = payload.get("consultant_user_id")
    if not consultant_id:
        raise WorkflowValidationError("missing_consultant", "Vui lòng chọn chuyên gia / người tham mưu.")

    consultant = User.objects.filter(pk=consultant_id, is_active=True, is_bot=False).first()
    if consultant is None:
        raise WorkflowValidationError("consultant_not_found", "Không tìm thấy người dùng tham mưu.")
    if consultant.id == actor.id:
        raise WorkflowValidationError("cannot_consult_self", "Không thể tự gửi yêu cầu tham mưu cho chính mình.")

    with transaction.atomic():
        locked_inst = ApprovalInstance.objects.select_for_update(of=("self",)).get(pk=instance.pk)
        task = (
            ApprovalTask.objects.select_related("node__stage__round", "node__department_workspace")
            .filter(pk=task_id, node__stage__round__instance=locked_inst, deleted_at__isnull=True)
            .first()
        )
        if task is None:
            raise WorkflowValidationError("task_not_found", "Không tìm thấy nhiệm vụ phê duyệt.")

        if task.assigned_user_id != actor.id:
            raise WorkflowForbiddenError("not_task_assignee", "Bạn không phải người được giao bước phê duyệt này.")
        if task.decision != ApprovalDecision.PENDING or task.node.status != ApprovalStageStatus.ACTIVE:
            raise WorkflowValidationError("task_not_actionable", "Bước phê duyệt không còn ở trạng thái chờ xử lý.")

        already_pending = ApprovalTask.objects.filter(
            node=task.node,
            assigned_user=consultant,
            task_role=ApprovalTaskRole.CONSULTANT,
            decision=ApprovalDecision.PENDING,
            deleted_at__isnull=True,
        ).exists()
        if already_pending:
            raise WorkflowValidationError("duplicate_consultant", "Người này đang có yêu cầu tham mưu chờ phản hồi.")

        note = str(payload.get("note") or "").strip()
        consult_task = ApprovalTask.objects.create(
            node=task.node,
            assigned_user=consultant,
            delegated_from_user=actor,
            task_role=ApprovalTaskRole.CONSULTANT,
            decision=ApprovalDecision.PENDING,
            comment=note,
        )

        append_audit_log(
            instance=locked_inst,
            round_number=locked_inst.current_round_number,
            actor=actor,
            event_type="TASK_CONSULT_REQUESTED",
            payload={
                "source_task_id": str(task.id),
                "consult_task_id": str(consult_task.id),
                "consultant_id": str(consultant.id),
                "note": note,
            },
        )
        schedule_workflow_notifications(
            instance=locked_inst,
            actor=actor,
            receivers=[consultant],
            title=f"Xin ý kiến tham mưu [{locked_inst.reference_code}]: {locked_inst.title}",
            message_text=note or f"Đề nghị cho ý kiến chuyên môn tại bước '{task.node.node_name}'.",
            event_type="TASK_CONSULT_REQUESTED",
            preferred_workspace=task.node.department_workspace,
        )
        return locked_inst


def _is_node_quorum_satisfied(node: ApprovalNodeInstance) -> bool:
    voting_tasks = list(
        node.tasks.filter(
            task_role__in=[ApprovalTaskRole.PRIMARY, ApprovalTaskRole.DELEGATE],
            deleted_at__isnull=True,
        )
    )
    positive_count = sum(1 for t in voting_tasks if t.decision in POSITIVE_DECISIONS)
    pending_count = sum(1 for t in voting_tasks if t.decision == ApprovalDecision.PENDING)
    pool_count = positive_count + pending_count
    if pool_count == 0:
        return True

    mode = node.quorum_mode
    if mode == "ALL":
        required = pool_count
    elif mode == "COUNT":
        required = min(max(int(node.quorum_required or 1), 1), pool_count)
    elif mode == "MAJORITY":
        required = (pool_count // 2) + 1
    else:  # ANY_ONE
        required = 1

    return positive_count >= required


def decide_approval_task(
    *,
    instance: ApprovalInstance,
    task_id,
    actor: User,
    payload: dict[str, Any],
    idempotency_key: str | None = None,
) -> ApprovalInstance:
    with transaction.atomic():
        locked_inst = (
            ApprovalInstance.objects.select_for_update(of=("self",))
            .select_related(
                "template",
                "template_version",
                "origin_workspace",
                "origin_project",
                "issue",
                "submitted_by",
            )
            .get(pk=instance.pk)
        )

        idem_store_key = (
            f"decide:{task_id}:{idempotency_key.strip()}"
            if idempotency_key and idempotency_key.strip()
            else None
        )
        if (
            idem_store_key
            and isinstance(locked_inst.idempotency_keys, dict)
            and idem_store_key in locked_inst.idempotency_keys
        ):
            return locked_inst

        task = (
            ApprovalTask.objects.select_for_update(of=("self",))
            .select_related("node__stage__round", "node__department_workspace")
            .filter(pk=task_id, node__stage__round__instance=locked_inst, deleted_at__isnull=True)
            .first()
        )
        if task is None:
            raise WorkflowValidationError("task_not_found", "Không tìm thấy nhiệm vụ phê duyệt.")

        actor_hr_name = (
            HrEmployeeProfile.objects.filter(user_id=actor.id, deleted_at__isnull=True)
            .values_list("full_name", flat=True)
            .first()
        )
        actor_name = (
            (actor_hr_name or "").strip()
            or actor.full_name.strip()
            or (actor.display_name or "").strip()
            or actor.email
            or str(actor.id)
        )

        node = task.node
        stage = node.stage
        curr_round = stage.round

        if locked_inst.status not in {
            ApprovalInstanceStatus.PENDING,
            ApprovalInstanceStatus.CLARIFICATION_NEEDED,
        }:
            raise WorkflowValidationError("instance_not_pending", "Hồ sơ không ở trạng thái chờ phê duyệt.")

        if curr_round.round_number != locked_inst.current_round_number:
            raise WorkflowValidationError("stale_round", "Nhiệm vụ thuộc vòng trình ký cũ.")

        if task.assigned_user_id != actor.id:
            raise WorkflowForbiddenError(
                "not_task_assignee",
                "Bạn không có quyền thực hiện quyết định trên nhiệm vụ này.",
            )

        if (
            task.decision != ApprovalDecision.PENDING
            or node.status != ApprovalStageStatus.ACTIVE
            or stage.status != ApprovalStageStatus.ACTIVE
        ):
            raise WorkflowValidationError(
                "task_not_actionable",
                "Nhiệm vụ này đã được xử lý hoặc bước duyệt chưa kích hoạt.",
            )

        expected_hash = str(payload.get("expected_snapshot_hash") or "").strip()
        if not expected_hash or expected_hash != curr_round.snapshot_sha256:
            raise WorkflowConflictError(
                "snapshot_hash_mismatch",
                "Dữ liệu hồ sơ đã thay đổi so với bản chụp đang xem. Vui lòng tải lại trước khi ký.",
                extra={"latest_snapshot_sha256": curr_round.snapshot_sha256},
            )

        decision = str(payload.get("decision") or "").strip().upper()
        if decision not in VALID_TASK_DECISIONS:
            raise WorkflowValidationError("invalid_decision", "Quyết định phê duyệt không hợp lệ.")

        raw_signature_image = payload.get("signature_image_data_url")
        if raw_signature_image and decision not in POSITIVE_DECISIONS:
            raise WorkflowValidationError("signature_not_allowed", "Chỉ quyết định phê duyệt mới được lưu ảnh chữ ký.")
        try:
            drawn_signature_image = validate_signature_png_data_url(raw_signature_image)
        except ValueError as exc:
            raise WorkflowValidationError("invalid_signature_image", str(exc)) from exc

        if task.task_role == ApprovalTaskRole.CONSULTANT and decision not in POSITIVE_DECISIONS:
            raise WorkflowValidationError(
                "consultant_advisory_only",
                "Vai trò tham mưu chỉ được phép ghi nhận ý kiến chuyên môn (ADVISORY_NOTED).",
            )

        if node.is_advisory_only and not node.is_mandatory_veto and decision == ApprovalDecision.REJECTED:
            raise WorkflowValidationError(
                "advisory_node_cannot_reject",
                (
                    "Bước hội thiêm tham mưu không có quyền từ chối dứt điểm; "
                    "vui lòng ghi nhận ý kiến tham mưu hoặc yêu cầu chỉnh sửa."
                ),
            )

        step_up_method = str(payload.get("step_up_method") or "NONE").strip().upper()
        step_up_code = payload.get("step_up_code")
        profile = UserSignatureProfile.objects.filter(user=actor, deleted_at__isnull=True).first()
        ok, auth_err = verify_step_up_auth(
            user=actor,
            profile=profile,
            method=step_up_method,
            code=step_up_code,
            node=node,
            decision=decision,
        )
        if not ok:
            raise WorkflowForbiddenError("step_up_auth_failed", auth_err)

        now = timezone.now()
        # Check SLA breach before finalizing stage
        if (
            stage.sla_paused_at is None
            and stage.sla_due_at
            and now > stage.sla_due_at
            and stage.sla_breached_at is None
        ):
            stage.sla_breached_at = stage.sla_due_at
            stage.save(update_fields=["sla_breached_at", "updated_at"])

        doc_num = str(payload.get("document_number") or "").strip()
        if doc_num:
            locked_inst.document_number = doc_num[:64]

        sig_url = ""
        if profile is not None and decision in POSITIVE_DECISIONS:
            if decision == ApprovalDecision.INITIALED or node.action_type in {"REVIEW_INITIAL", "CO_SIGN_ADVISORY"}:
                sig_url = profile.initials_data_url or profile.signature_data_url or ""
            else:
                sig_url = profile.signature_data_url or profile.initials_data_url or ""
        if drawn_signature_image:
            sig_url = drawn_signature_image

        comment = str(payload.get("comment") or "").strip()
        if task.task_role == ApprovalTaskRole.CONSULTANT and decision in POSITIVE_DECISIONS:
            decision = ApprovalDecision.ADVISORY_NOTED

        task.acted_by_user = actor
        task.decision = decision
        task.comment = comment
        task.step_up_method = step_up_method
        task.signed_snapshot_sha256 = curr_round.snapshot_sha256
        task.signature_image_data_url = sig_url
        task.decided_at = now
        task.save()

        append_audit_log(
            instance=locked_inst,
            round_number=curr_round.round_number,
            actor=actor,
            event_type="TASK_DECIDED",
            payload={
                "task_id": str(task.id),
                "stage_order": stage.sequence_order,
                "stage_name": stage.name,
                "node_key": node.node_key,
                "decision": decision,
                "step_up_method": step_up_method,
                "signature_source": (
                    "DRAWN_FOR_DECISION" if drawn_signature_image else ("SAVED_PROFILE" if sig_url else None)
                ),
                "signature_image_sha256": hashlib.sha256(sig_url.encode("utf-8")).hexdigest() if sig_url else None,
                "signed_snapshot_sha256": curr_round.snapshot_sha256,
                "comment": comment,
                "delegated_from_user_id": str(task.delegated_from_user_id) if task.delegated_from_user_id else None,
            },
        )

        # Consultant note does not advance or reject primary stage workflow
        if task.task_role == ApprovalTaskRole.CONSULTANT:
            primary_assignees = [
                t.assigned_user
                for t in node.tasks.filter(
                    task_role__in=[ApprovalTaskRole.PRIMARY, ApprovalTaskRole.DELEGATE],
                    decision=ApprovalDecision.PENDING,
                    deleted_at__isnull=True,
                ).select_related("assigned_user")
            ]
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=primary_assignees,
                title=f"Đã có ý kiến tham mưu [{locked_inst.reference_code}]",
                message_text=comment or "Chuyên gia đã gửi ý kiến tham mưu.",
                event_type="TASK_CONSULT_RESPONDED",
                preferred_workspace=node.department_workspace,
            )
        elif decision == ApprovalDecision.REJECTED:
            ApprovalTask.objects.filter(
                node__stage__round=curr_round,
                decision=ApprovalDecision.PENDING,
            ).exclude(pk=task.pk).update(decision=ApprovalDecision.SUPERSEDED, updated_at=now)
            node.status = ApprovalStageStatus.REJECTED
            node.save(update_fields=["status", "updated_at"])
            stage.status = ApprovalStageStatus.REJECTED
            stage.sla_paused_at = None
            stage.save(update_fields=["status", "sla_paused_at", "updated_at"])

            old_status = locked_inst.status
            locked_inst.status = ApprovalInstanceStatus.REJECTED
            locked_inst.is_data_locked = False
            append_audit_log(
                instance=locked_inst,
                round_number=curr_round.round_number,
                actor=actor,
                event_type="INSTANCE_REJECTED",
                payload={"stage_order": stage.sequence_order, "node_key": node.node_key, "comment": comment},
            )
            record_issue_approval_activity(
                instance=locked_inst,
                actor=actor,
                verb="rejected_approval",
                old_value=old_status,
                new_value=locked_inst.status,
                comment=comment or f"Từ chối hồ sơ [{locked_inst.reference_code}]",
            )
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[locked_inst.submitted_by],
                title=f"Hồ sơ bị từ chối [{locked_inst.reference_code}]: {locked_inst.title}",
                message_text=comment or f"Từ chối tại bước '{stage.name}'.",
                event_type="INSTANCE_REJECTED",
                preferred_workspace=locked_inst.origin_workspace,
            )

        elif decision == ApprovalDecision.CHANGES_REQUESTED:
            ApprovalTask.objects.filter(
                node__stage__round=curr_round,
                decision=ApprovalDecision.PENDING,
            ).exclude(pk=task.pk).update(decision=ApprovalDecision.SUPERSEDED, updated_at=now)
            node.status = ApprovalStageStatus.RETURNED
            node.save(update_fields=["status", "updated_at"])
            stage.status = ApprovalStageStatus.RETURNED
            stage.sla_paused_at = None
            stage.save(update_fields=["status", "sla_paused_at", "updated_at"])

            old_status = locked_inst.status
            locked_inst.status = ApprovalInstanceStatus.CHANGES_REQUESTED
            locked_inst.is_data_locked = False
            append_audit_log(
                instance=locked_inst,
                round_number=curr_round.round_number,
                actor=actor,
                event_type="CHANGES_REQUESTED",
                payload={"stage_order": stage.sequence_order, "node_key": node.node_key, "comment": comment},
            )
            record_issue_approval_activity(
                instance=locked_inst,
                actor=actor,
                verb="requested_approval_changes",
                old_value=old_status,
                new_value=locked_inst.status,
                comment=comment or f"Yêu cầu chỉnh sửa hồ sơ [{locked_inst.reference_code}]",
            )
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[locked_inst.submitted_by],
                title=f"Yêu cầu chỉnh sửa [{locked_inst.reference_code}]: {locked_inst.title}",
                message_text=comment or f"Đề nghị hiệu chỉnh hồ sơ từ bước '{stage.name}'.",
                event_type="CHANGES_REQUESTED",
                preferred_workspace=locked_inst.origin_workspace,
            )

        elif decision == ApprovalDecision.RETURNED_PREV_STEP:
            prev_stage = (
                curr_round.stages.filter(
                    sequence_order__lt=stage.sequence_order,
                    deleted_at__isnull=True,
                )
                .exclude(status=ApprovalStageStatus.SKIPPED)
                .order_by("-sequence_order")
                .first()
            )
            if prev_stage is None:
                raise WorkflowValidationError(
                    "cannot_return_prev_step",
                    "Bước đầu tiên không thể trả về bước trước; vui lòng chọn Yêu cầu chỉnh sửa (CHANGES_REQUESTED).",
                )

            ApprovalTask.objects.filter(
                node__stage=stage,
                decision=ApprovalDecision.PENDING,
            ).exclude(pk=task.pk).update(decision=ApprovalDecision.SUPERSEDED, updated_at=now)
            stage.nodes.exclude(status=ApprovalStageStatus.SKIPPED).update(
                status=ApprovalStageStatus.RETURNED,
                updated_at=now,
            )
            stage.status = ApprovalStageStatus.RETURNED
            stage.sla_paused_at = None
            stage.save(update_fields=["status", "sla_paused_at", "updated_at"])

            locked_inst.status = ApprovalInstanceStatus.PENDING
            append_audit_log(
                instance=locked_inst,
                round_number=curr_round.round_number,
                actor=actor,
                event_type="STAGE_RETURNED_PREV_STEP",
                payload={
                    "from_stage_order": stage.sequence_order,
                    "to_stage_order": prev_stage.sequence_order,
                    "comment": comment,
                },
            )
            _activate_stage(locked_inst, prev_stage, actor=actor, now=now)

        elif decision in POSITIVE_DECISIONS:
            # Ensure clarification pause is cleared if approver decides directly
            if locked_inst.status == ApprovalInstanceStatus.CLARIFICATION_NEEDED:
                locked_inst.status = ApprovalInstanceStatus.PENDING

            if _is_node_quorum_satisfied(node):
                superseded_tasks = list(
                    node.tasks.filter(
                        decision=ApprovalDecision.PENDING,
                        deleted_at__isnull=True,
                    ).select_related("assigned_user")
                )
                ApprovalTask.objects.filter(pk__in=[pending_task.pk for pending_task in superseded_tasks]).update(
                    decision=ApprovalDecision.SUPERSEDED,
                    updated_at=now,
                )
                if superseded_tasks:
                    schedule_workflow_notifications(
                        instance=locked_inst,
                        actor=actor,
                        receivers=[pending_task.assigned_user for pending_task in superseded_tasks],
                        title=f"Bước ký đã được xử lý [{locked_inst.reference_code}]",
                        message_text=(
                            f"Bước '{stage.name}' đã đủ ý kiến cần thiết sau quyết định của {actor_name}. "
                            "Bạn không cần ký thêm ở lượt này."
                        ),
                        event_type="TASK_SUPERSEDED",
                        preferred_workspace=node.department_workspace,
                    )
                node.status = ApprovalStageStatus.COMPLETED
                node.save(update_fields=["status", "updated_at"])

                remaining_active_nodes = stage.nodes.filter(
                    status__in=[ApprovalStageStatus.ACTIVE, ApprovalStageStatus.UPCOMING],
                    deleted_at__isnull=True,
                ).exists()
                if not remaining_active_nodes:
                    stage.status = ApprovalStageStatus.COMPLETED
                    stage.sla_paused_at = None
                    stage.save(update_fields=["status", "sla_paused_at", "updated_at"])

                    next_stage = (
                        curr_round.stages.filter(
                            sequence_order__gt=stage.sequence_order,
                            status__in=[ApprovalStageStatus.UPCOMING, ApprovalStageStatus.RETURNED],
                            deleted_at__isnull=True,
                        )
                        .order_by("sequence_order")
                        .first()
                    )
                    if next_stage is not None:
                        _activate_stage(locked_inst, next_stage, actor=actor, now=now)
                    else:
                        old_status = locked_inst.status
                        locked_inst.status = ApprovalInstanceStatus.APPROVED
                        locked_inst.is_data_locked = True
                        append_audit_log(
                            instance=locked_inst,
                            round_number=curr_round.round_number,
                            actor=actor,
                            event_type="INSTANCE_APPROVED",
                            payload={
                                "round_number": curr_round.round_number,
                                "snapshot_sha256": curr_round.snapshot_sha256,
                                "document_number": locked_inst.document_number,
                            },
                        )
                        record_issue_approval_activity(
                            instance=locked_inst,
                            actor=actor,
                            verb="approved_workflow",
                            old_value=old_status,
                            new_value=locked_inst.status,
                            comment=f"Phê duyệt hoàn tất hồ sơ [{locked_inst.reference_code}]",
                        )
                        schedule_workflow_notifications(
                            instance=locked_inst,
                            actor=actor,
                            receivers=[locked_inst.submitted_by],
                            title=f"Đã phê duyệt hoàn tất [{locked_inst.reference_code}]: {locked_inst.title}",
                            message_text="Hồ sơ trình ký đã hoàn tất toàn bộ các bước phê duyệt.",
                            event_type="INSTANCE_APPROVED",
                            preferred_workspace=locked_inst.origin_workspace,
                        )

        if (
            decision in POSITIVE_DECISIONS
            and task.task_role != ApprovalTaskRole.CONSULTANT
            and locked_inst.status == ApprovalInstanceStatus.PENDING
        ):
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[locked_inst.submitted_by],
                title=f"Một bước trình ký đã hoàn tất [{locked_inst.reference_code}]",
                message_text=(
                    f"{actor_name} đã xử lý '{node.node_name}' tại bước '{stage.name}'. "
                    "Mở hồ sơ để xem tiến độ tiếp theo."
                ),
                event_type="TASK_DECIDED",
                preferred_workspace=locked_inst.origin_workspace,
            )

        if decision == ApprovalDecision.RETURNED_PREV_STEP:
            schedule_workflow_notifications(
                instance=locked_inst,
                actor=actor,
                receivers=[locked_inst.submitted_by],
                title=f"Hồ sơ được trả về bước trước [{locked_inst.reference_code}]",
                message_text=(
                    f"{actor_name} đã trả hồ sơ '{locked_inst.title}' về bước '{prev_stage.name}'. "
                    "Vui lòng theo dõi ý kiến trên hồ sơ."
                ),
                event_type="STAGE_RETURNED_PREV_STEP",
                preferred_workspace=locked_inst.origin_workspace,
            )

        if idem_store_key:
            idem_map = dict(locked_inst.idempotency_keys or {})
            idem_map[idem_store_key] = now.isoformat()
            locked_inst.idempotency_keys = idem_map

        locked_inst.save()
        return locked_inst
