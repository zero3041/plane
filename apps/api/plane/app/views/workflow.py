# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from django.contrib.auth.hashers import make_password
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Q
from django.http import FileResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import (
    ApprovalDecision,
    ApprovalDelegation,
    ApprovalInstance,
    ApprovalInstanceStatus,
    FileAsset,
    ApprovalNodeInstance,
    ApprovalStageStatus,
    ApprovalTask,
    ApprovalTaskRole,
    CaProvider,
    HrEmployeeProfile,
    HrOrgUnit,
    User,
    UserSignatureProfile,
    WorkflowEntityScope,
    WorkflowTemplate,
    WorkflowTemplateVersion,
    Workspace,
    WorkspaceMember,
)
from plane.license.models import InstanceAdmin
from plane.hr.sync_service import vmhrm_global_admin_emails, strip_vietnamese_accents
from plane.settings.storage import S3Storage
from plane.workflow.access import can_manage_workflow_scope_grants as _is_instance_admin, visible_approval_instances
from plane.workflow.crypto import build_totp_uri, canonical_json, generate_totp_secret
from plane.workflow.engine import (
    WorkflowConflictError,
    WorkflowForbiddenError,
    WorkflowValidationError,
    check_circular_delegation,
    clarify_approval_instance,
    consult_approval_task,
    create_approval_instance,
    decide_approval_task,
    normalize_and_validate_stages,
    resolve_department_workspace,
    resubmit_approval_instance,
    submit_approval_instance,
    withdraw_approval_instance,
)
from plane.workflow.serializers import (
    _collect_instance_user_ids,
    build_profile_map,
    get_instance_detail_queryset,
    serialize_delegation,
    serialize_instance_detail,
    serialize_instance_summary,
    serialize_signature_profile,
    serialize_user_summary,
    serialize_voucher,
    serialize_workflow_template,
    serialize_workspace_summary,
    user_display_name,
)
from plane.workflow.templates_seed import SYSTEM_TEMPLATE_DISPLAY_ORDER, ensure_default_workflow_templates

_PIN_RE = re.compile(r"^\d{6}$")

DEPARTMENT_WORKSPACE_DISPLAY_ORDER: tuple[str, ...] = (
    "ban-giam-doc",
    "van-tai",
    "chuyen-phat-nhanh",
    "he-thong-phong-ve",
    "tong-dai",
    "du-hoc",
    "ke-toan",
    "nhan-su",
    "hanh-chinh",
    "muahang",
    "marketing",
    "cntt1",
)


def _can_manage_templates(user: User) -> bool:
    if _is_instance_admin(user):
        return True
    if WorkspaceMember.objects.filter(
        member=user,
        role__gte=20,
        is_active=True,
        deleted_at__isnull=True,
    ).exists():
        return True
    # Allow standalone authenticated user when no workspace memberships or instance admins exist yet
    has_any_membership = WorkspaceMember.objects.filter(member=user, is_active=True, deleted_at__isnull=True).exists()
    has_any_inst_admin = InstanceAdmin.objects.exists()
    return not has_any_membership and not has_any_inst_admin


def _visible_instances_queryset(user: User):
    return visible_approval_instances(user, get_instance_detail_queryset())


def _get_accessible_instance_or_error(user: User, pk) -> ApprovalInstance:
    exists_any = ApprovalInstance.objects.filter(pk=pk, deleted_at__isnull=True).exists()
    if not exists_any:
        from django.http import Http404

        raise Http404
    inst = _visible_instances_queryset(user).filter(pk=pk).first()
    if inst is None:
        raise WorkflowForbiddenError("forbidden", "Bạn không có quyền truy cập hồ sơ trình ký này.")
    return inst


def _canonicalize_related_approval_documents(
    user: User, form_data: dict[str, Any], existing: ApprovalInstance | None = None
) -> dict[str, Any]:
    field = "related_approval_instance_ids"
    documents_field = "related_approval_documents"
    if existing is not None and field not in form_data:
        return {key: value for key, value in form_data.items() if key != documents_field}

    raw_ids = form_data.get(field, [])
    if raw_ids in (None, ""):
        raw_ids = []
    if not isinstance(raw_ids, list) or len(raw_ids) > 10:
        raise WorkflowValidationError("invalid_related_approvals", "Danh sách hồ sơ liên quan không hợp lệ.")

    instance_ids: list[str] = []
    for raw_id in raw_ids:
        try:
            instance_ids.append(str(UUID(str(raw_id).strip())))
        except (ValueError, TypeError, AttributeError) as exc:
            raise WorkflowValidationError("invalid_related_approval_id", "Mã hồ sơ liên quan không hợp lệ.") from exc
    instance_ids = list(dict.fromkeys(instance_ids))
    prior_form = existing.form_data if existing and isinstance(existing.form_data, dict) else {}
    prior_docs = prior_form.get(documents_field)
    stored = {}
    if isinstance(prior_docs, list):
        for entry in prior_docs:
            if not isinstance(entry, dict):
                continue
            try:
                stored[str(UUID(str(entry.get("instance_id"))))] = entry
            except (ValueError, TypeError, AttributeError):
                continue

    accessible_approved = (
        visible_approval_instances(user)
        .filter(pk__in=[*instance_ids, *stored], status=ApprovalInstanceStatus.APPROVED)
        .select_related("template", "origin_workspace")
    )
    approved_by_id = {str(instance.id): instance for instance in accessible_approved}
    if not set(instance_ids).issubset(approved_by_id):
        raise WorkflowValidationError(
            "related_approval_not_available",
            "Chỉ có thể liên kết hồ sơ đã được phê duyệt mà bạn có quyền xem.",
        )

    # Keep previously linked records that the editor can no longer see.
    hidden_documents = {
        instance_id: document for instance_id, document in stored.items() if instance_id not in approved_by_id
    }
    if len(instance_ids) + len(hidden_documents) > 10:
        raise WorkflowValidationError(
            "invalid_related_approvals", "Chỉ được liên kết tối đa 10 hồ sơ, kể cả liên kết đã lưu."
        )
    related_documents = []
    for instance_id in instance_ids:
        instance = approved_by_id[instance_id]
        related_documents.append(
            {
                "instance_id": str(instance.id),
                "reference_code": instance.reference_code,
                "title": instance.title,
                "document_number": instance.document_number or "",
                "template_name": instance.template.name,
                "origin_department": instance.origin_workspace.name if instance.origin_workspace else "Độc lập",
                "approved_at": instance.updated_at.isoformat(),
                "snapshot_sha256": instance.latest_snapshot_sha256 or "",
                "verification_token": instance.verification_token,
            }
        )
    return {
        **form_data,
        field: [*instance_ids, *hidden_documents],
        documents_field: [*related_documents, *hidden_documents.values()],
    }


def _workflow_error_response(exc: Exception) -> Response:
    if isinstance(exc, WorkflowValidationError):
        return Response({"error": exc.code, "detail": exc.detail}, status=status.HTTP_400_BAD_REQUEST)
    if isinstance(exc, WorkflowForbiddenError):
        return Response({"error": exc.code, "detail": exc.detail}, status=status.HTTP_403_FORBIDDEN)
    if isinstance(exc, WorkflowConflictError):
        return Response(
            {"error": exc.code, "detail": exc.detail, **exc.extra},
            status=status.HTTP_409_CONFLICT,
        )
    raise exc


def _validate_stages_payload(stages) -> list[dict]:
    return normalize_and_validate_stages(stages)


class WorkflowTemplatesEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        ensure_default_workflow_templates()
        qs = (
            WorkflowTemplate.objects.filter(deleted_at__isnull=True)
            .select_related("active_version")
            .order_by("-is_system", "code")
        )
        entity_scope = request.query_params.get("entity_scope")
        if entity_scope:
            qs = qs.filter(entity_scope=entity_scope.strip().upper())
        is_active_param = request.query_params.get("is_active")
        if is_active_param is not None and is_active_param != "":
            qs = qs.filter(is_active=str(is_active_param).lower() in {"true", "1", "yes"})
        sys_order = {code: idx for idx, code in enumerate(SYSTEM_TEMPLATE_DISPLAY_ORDER)}
        templates_list = sorted(
            list(qs),
            key=lambda tpl: (0 if tpl.is_system else 1, sys_order.get(tpl.code, 999), tpl.code),
        )
        return Response([serialize_workflow_template(t) for t in templates_list], status=status.HTTP_200_OK)

    def post(self, request):
        if not _can_manage_templates(request.user):
            return Response(
                {
                    "error": "permission_denied",
                    "detail": "Chỉ Quản trị viên mới được phép tạo mẫu quy trình trình ký.",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            code = str(request.data.get("code") or "").strip().upper()
            name = str(request.data.get("name") or "").strip()
            if not code or not re.fullmatch(r"[A-Z0-9_-]{2,64}", code):
                raise WorkflowValidationError(
                    "invalid_code",
                    "Mã quy trình phải gồm 2-64 ký tự chữ hoa, số, gạch dưới hoặc gạch ngang.",
                )
            if not name:
                raise WorkflowValidationError("missing_name", "Tên mẫu quy trình không được để trống.")
            if WorkflowTemplate.all_objects.filter(code=code).exists():
                raise WorkflowValidationError("duplicate_code", f"Mã quy trình '{code}' đã tồn tại.")

            entity_scope = str(request.data.get("entity_scope") or "ISSUE").strip().upper()
            if entity_scope not in set(WorkflowEntityScope.values):
                raise WorkflowValidationError("invalid_entity_scope", "Phạm vi áp dụng không hợp lệ.")

            stages = _validate_stages_payload(request.data.get("stages"))
            form_schema = request.data.get("form_schema") if isinstance(request.data.get("form_schema"), list) else []

            with transaction.atomic():
                template = WorkflowTemplate.objects.create(
                    code=code,
                    name=name[:255],
                    description=str(request.data.get("description") or "").strip(),
                    entity_scope=entity_scope,
                    is_system=False,
                    is_active=bool(request.data.get("is_active", True)),
                    latest_version_number=1,
                )
                version = WorkflowTemplateVersion.objects.create(
                    template=template,
                    version_number=1,
                    stages=stages,
                    form_schema=form_schema,
                    published_at=timezone.now(),
                )
                template.active_version = version
                template.save(update_fields=["active_version", "updated_at"])

            return Response(serialize_workflow_template(template), status=status.HTTP_201_CREATED)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowTemplateDetailEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        template = get_object_or_404(
            WorkflowTemplate.objects.select_related("active_version").filter(deleted_at__isnull=True),
            pk=pk,
        )
        return Response(serialize_workflow_template(template), status=status.HTTP_200_OK)

    def patch(self, request, pk):
        if not _can_manage_templates(request.user):
            return Response(
                {
                    "error": "permission_denied",
                    "detail": "Chỉ Quản trị viên mới được phép cập nhật mẫu quy trình trình ký.",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        template = get_object_or_404(
            WorkflowTemplate.objects.select_related("active_version").filter(deleted_at__isnull=True),
            pk=pk,
        )
        try:
            with transaction.atomic():
                if "name" in request.data and request.data["name"] is not None:
                    name = str(request.data["name"]).strip()
                    if not name:
                        raise WorkflowValidationError("missing_name", "Tên mẫu quy trình không được để trống.")
                    template.name = name[:255]

                if "description" in request.data and request.data["description"] is not None:
                    template.description = str(request.data["description"]).strip()

                if "entity_scope" in request.data and request.data["entity_scope"] is not None:
                    scope = str(request.data["entity_scope"]).strip().upper()
                    if scope not in set(WorkflowEntityScope.values):
                        raise WorkflowValidationError("invalid_entity_scope", "Phạm vi áp dụng không hợp lệ.")
                    template.entity_scope = scope

                if "is_active" in request.data and request.data["is_active"] is not None:
                    template.is_active = bool(request.data["is_active"])

                curr_ver = template.active_version or template.versions.order_by("-version_number").first()
                new_stages = (
                    _validate_stages_payload(request.data["stages"])
                    if "stages" in request.data and request.data["stages"] is not None
                    else (curr_ver.stages if curr_ver else [])
                )
                new_schema = (
                    request.data["form_schema"]
                    if "form_schema" in request.data and isinstance(request.data["form_schema"], list)
                    else (curr_ver.form_schema if curr_ver else [])
                )

                version_changed = curr_ver is None or (
                    canonical_json(new_stages) != canonical_json(curr_ver.stages)
                    or canonical_json(new_schema) != canonical_json(curr_ver.form_schema)
                )
                if version_changed:
                    next_ver_num = int(template.latest_version_number or 0) + 1
                    new_ver = WorkflowTemplateVersion.objects.create(
                        template=template,
                        version_number=next_ver_num,
                        stages=new_stages,
                        form_schema=new_schema,
                        published_at=timezone.now(),
                    )
                    template.latest_version_number = next_ver_num
                    template.active_version = new_ver

                template.save()
            return Response(serialize_workflow_template(template), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowDirectoryEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        search = (request.query_params.get("q") or "").strip()
        workspace_slug = (request.query_params.get("workspace_slug") or "").strip()

        all_workspaces = list(Workspace.objects.filter(deleted_at__isnull=True).only("id", "name", "slug", "owner_id"))

        global_admin_ids = set(
            InstanceAdmin.objects.filter(role__gte=15, deleted_at__isnull=True).values_list("user_id", flat=True)
        )
        global_emails_lower = set(vmhrm_global_admin_emails())
        hr_mapped_ws_ids = set(
            HrOrgUnit.objects.filter(
                deleted_at__isnull=True,
                mapped_workspace_id__isnull=False,
            ).values_list("mapped_workspace_id", flat=True)
        )

        wm_rows = list(
            WorkspaceMember.objects.filter(
                workspace__deleted_at__isnull=True,
                is_active=True,
                deleted_at__isnull=True,
                member__is_active=True,
                member__is_bot=False,
            )
            .order_by("-role", "created_at")
            .values_list(
                "workspace_id",
                "workspace__slug",
                "member_id",
                "role",
                "company_role",
                "member__email",
                "member__is_superuser",
                "member__hr_profile__primary_workspace_id",
                "member__hr_profile__org_unit__mapped_workspace_id",
                "member__hr_profile__org_unit__code",
                "member__hr_profile__deleted_at",
            )
        )

        ws_all_member_ids: dict = {}
        ws_cross_global_ids: dict = {}
        ws_role20_member_ids: dict = {}
        ws_dept_role20_member_ids: dict = {}
        workspace_slugs_map: dict[str, list[str]] = {}

        for (
            ws_id,
            ws_slug,
            mem_id,
            role_val,
            comp_role,
            mem_email,
            mem_is_super,
            hp_prim_ws_id,
            hp_mapped_ws_id,
            hp_unit_code,
            hp_deleted_at,
        ) in wm_rows:
            ws_all_member_ids.setdefault(ws_id, set()).add(mem_id)

            has_active_hp = hp_deleted_at is None and (
                hp_prim_ws_id is not None or hp_mapped_ws_id is not None or hp_unit_code is not None
            )
            belongs_to_dept = False
            if has_active_hp:
                if hp_prim_ws_id == ws_id or hp_mapped_ws_id == ws_id:
                    belongs_to_dept = True
                elif ws_slug in {"cntt", "cntt1"} and hp_unit_code == "VP_PHONG_CONG_NGHE_THONG_TIN":
                    belongs_to_dept = True

            is_cross_global = bool(
                not belongs_to_dept
                and (
                    mem_is_super
                    or mem_id in global_admin_ids
                    or (mem_email or "").strip().lower() in global_emails_lower
                    or (comp_role or "").strip() == "Quản trị hệ thống"
                )
            )
            if is_cross_global and ws_slug not in {"cntt", "cntt1"}:
                ws_cross_global_ids.setdefault(ws_id, set()).add(mem_id)

            uid_str = str(mem_id)
            if not is_cross_global or mem_id == request.user.id:
                slug_list = workspace_slugs_map.setdefault(uid_str, [])
                if ws_slug not in slug_list:
                    slug_list.append(ws_slug)

            if int(role_val or 0) >= 20:
                r20_list = ws_role20_member_ids.setdefault(ws_id, [])
                if mem_id not in r20_list:
                    r20_list.append(mem_id)
                if not is_cross_global:
                    dept_r20 = ws_dept_role20_member_ids.setdefault(ws_id, [])
                    if mem_id not in dept_r20:
                        dept_r20.append(mem_id)

        def _effective_member_count(ws: Workspace) -> int:
            all_ids = ws_all_member_ids.get(ws.id, set())
            cross_ids = ws_cross_global_ids.get(ws.id, set())
            real_count = len(all_ids - cross_ids)
            return real_count if real_count > 0 else len(all_ids)

        dept_order_idx = {slug: idx for idx, slug in enumerate(DEPARTMENT_WORKSPACE_DISPLAY_ORDER)}

        def _ws_sort_key(ws: Workspace):
            mc = _effective_member_count(ws)
            if ws.slug in dept_order_idx:
                return (0, dept_order_idx[ws.slug], ws.name)
            if ws.id in hr_mapped_ws_ids:
                return (1, -mc, ws.name)
            if mc >= 2:
                return (2, -mc, ws.name)
            return (3, -mc, ws.name)

        ordered_workspaces: list[Workspace] = []
        for ws in sorted(all_workspaces, key=_ws_sort_key):
            mc = len(ws_all_member_ids.get(ws.id, set()))
            if hr_mapped_ws_ids and ws.slug in {"huhu", "huynhpt"} and mc <= 1:
                continue
            ordered_workspaces.append(ws)
        ordered_workspaces = ordered_workspaces[:100]

        candidate_mgr_ids: set = set()
        for ws in ordered_workspaces:
            chosen_ids = ws_dept_role20_member_ids.get(ws.id) or ws_role20_member_ids.get(ws.id) or []
            candidate_mgr_ids.update(chosen_ids)

        mgr_user_map = {
            u.id: u
            for u in User.objects.filter(id__in=candidate_mgr_ids, is_active=True, is_bot=False).select_related(
                "hr_profile",
                "hr_profile__org_unit",
            )
        }

        def _safe_hr(u: User) -> HrEmployeeProfile | None:
            hp = u._state.fields_cache.get("hr_profile") if "hr_profile" in u._state.fields_cache else None
            if hp is None and "hr_profile" not in u._state.fields_cache:
                try:
                    hp = u.hr_profile
                except HrEmployeeProfile.DoesNotExist:
                    hp = None
            if hp is not None and hp.deleted_at is not None:
                return None
            return hp

        ws_manager_users: dict = {}
        all_manager_user_ids: set = set()
        for ws in ordered_workspaces:
            chosen_ids = ws_dept_role20_member_ids.get(ws.id) or ws_role20_member_ids.get(ws.id) or []
            chosen_users = [mgr_user_map[uid] for uid in chosen_ids if uid in mgr_user_map]

            def _mgr_sort_key(u: User, _ws: Workspace = ws):
                hp = _safe_hr(u)
                lvl = int(hp.level_order) if hp is not None else 999
                emp_code = (hp.employee_code or "ZZZZ") if hp is not None else "ZZZZ"
                owner_rank = 0 if _ws.owner_id == u.id else 1
                return (lvl, owner_rank, emp_code, user_display_name(u))

            mgr_users = sorted(chosen_users, key=_mgr_sort_key)[:6]
            ws_manager_users[ws.id] = mgr_users
            for m in mgr_users:
                all_manager_user_ids.add(m.id)

        users_qs = (
            User.objects.filter(is_active=True, is_bot=False)
            .select_related("hr_profile", "hr_profile__org_unit")
        )

        if workspace_slug:
            target_ws = resolve_department_workspace(workspace_slug)
            if target_ws is not None:
                ws_member_subq = WorkspaceMember.objects.filter(
                    member_id=OuterRef("pk"),
                    workspace_id=target_ws.id,
                    is_active=True,
                    deleted_at__isnull=True,
                )
                users_qs = users_qs.filter(Exists(ws_member_subq))
                if target_ws.slug not in {"cntt", "cntt1"}:
                    cross_global_ids = ws_cross_global_ids.get(target_ws.id, set())
                    non_cross_count = len(ws_all_member_ids.get(target_ws.id, set()) - cross_global_ids)
                    if cross_global_ids and non_cross_count > 0:
                        users_qs = users_qs.exclude(id__in=cross_global_ids)
            else:
                ws_member_subq = WorkspaceMember.objects.filter(
                    member_id=OuterRef("pk"),
                    workspace__slug__iexact=workspace_slug,
                    workspace__deleted_at__isnull=True,
                    is_active=True,
                    deleted_at__isnull=True,
                )
                users_qs = users_qs.filter(Exists(ws_member_subq))

        if search:
            search_unaccent = strip_vietnamese_accents(search)
            q_cond = (
                Q(display_name__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(email__icontains=search)
                | Q(hr_profile__employee_code__icontains=search)
                | Q(hr_profile__job_title_name__icontains=search)
                | Q(hr_profile__org_unit__name__icontains=search)
            )
            if search_unaccent:
                q_cond = q_cond | Q(hr_profile__full_name_unaccent__icontains=search_unaccent)
                matched_unaccent_ids = []
                for uid, dn, fn, ln, em, emp_code, jt_name, ou_name in User.objects.filter(
                    is_active=True, is_bot=False
                ).values_list(
                    "id",
                    "display_name",
                    "first_name",
                    "last_name",
                    "email",
                    "hr_profile__employee_code",
                    "hr_profile__job_title_name",
                    "hr_profile__org_unit__name",
                ):
                    combined = " ".join(p for p in (dn, fn, ln, em, emp_code, jt_name, ou_name) if p)
                    if combined and search_unaccent in strip_vietnamese_accents(combined):
                        matched_unaccent_ids.append(uid)
                if matched_unaccent_ids:
                    q_cond = q_cond | Q(id__in=matched_unaccent_ids)
            users_qs = users_qs.filter(q_cond)

        users_qs = users_qs.order_by(
            F("hr_profile__level_order").asc(nulls_last=True),
            "display_name",
            "email",
        )
        users_list = list(users_qs[:250])

        viewer_hr = (
            HrEmployeeProfile.objects.select_related(
                "primary_workspace",
                "org_unit__mapped_workspace",
                "direct_manager",
                "direct_manager__hr_profile",
                "direct_manager__hr_profile__org_unit",
            )
            .filter(user=request.user, deleted_at__isnull=True)
            .first()
        )

        direct_mgr_user: User | None = None
        if (
            viewer_hr is not None
            and viewer_hr.direct_manager is not None
            and viewer_hr.direct_manager.is_active
            and not viewer_hr.direct_manager.is_bot
        ):
            direct_mgr_user = viewer_hr.direct_manager

        profile_lookup_ids = {u.id for u in users_list} | all_manager_user_ids
        if direct_mgr_user is not None:
            profile_lookup_ids.add(direct_mgr_user.id)
        profile_map = build_profile_map(profile_lookup_ids)

        my_ws_slugs = list(workspace_slugs_map.get(str(request.user.id), []))
        my_primary_ws_slug: str | None = None
        if viewer_hr is not None:
            if viewer_hr.primary_workspace and viewer_hr.primary_workspace.deleted_at is None:
                my_primary_ws_slug = viewer_hr.primary_workspace.slug
            elif (
                viewer_hr.org_unit
                and viewer_hr.org_unit.mapped_workspace
                and viewer_hr.org_unit.mapped_workspace.deleted_at is None
            ):
                my_primary_ws_slug = viewer_hr.org_unit.mapped_workspace.slug
        if my_primary_ws_slug is None and my_ws_slugs:
            my_primary_ws_slug = my_ws_slugs[0]

        if my_primary_ws_slug and my_primary_ws_slug in my_ws_slugs:
            my_ws_slugs = [my_primary_ws_slug] + [s for s in my_ws_slugs if s != my_primary_ws_slug]

        serialized_workspaces = []
        for ws in ordered_workspaces:
            mc = _effective_member_count(ws)
            mgrs = [
                serialize_user_summary(m, profile_map, workspace_slugs_map)
                for m in ws_manager_users.get(ws.id, [])
            ]
            serialized_workspaces.append(
                serialize_workspace_summary(
                    ws,
                    members_count=mc,
                    managers=mgrs,
                )
            )

        return Response(
            {
                "workspaces": serialized_workspaces,
                "users": [serialize_user_summary(u, profile_map, workspace_slugs_map) for u in users_list],
                "my_primary_workspace_slug": my_primary_ws_slug,
                "my_workspace_slugs": my_ws_slugs,
                "my_full_name": (
                    (viewer_hr.full_name or "").strip()
                    if viewer_hr is not None and viewer_hr.deleted_at is None
                    else f"{request.user.first_name or ''} {request.user.last_name or ''}".strip()
                )
                or f"{request.user.first_name or ''} {request.user.last_name or ''}".strip(),
                "my_direct_manager": (
                    serialize_user_summary(direct_mgr_user, profile_map, workspace_slugs_map)
                    if direct_mgr_user is not None
                    else None
                ),
            },
            status=status.HTTP_200_OK,
        )


class WorkflowInboxEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        base_qs = _visible_instances_queryset(user)

        workspace_slug = (request.query_params.get("workspace_slug") or "").strip()
        if workspace_slug:
            dept_ws_subq = ApprovalNodeInstance.objects.filter(
                stage__round__instance_id=OuterRef("pk"),
                department_workspace__slug=workspace_slug,
                deleted_at__isnull=True,
            )
            base_qs = base_qs.filter(Q(origin_workspace__slug=workspace_slug) | Exists(dept_ws_subq))

        issue_id = (request.query_params.get("issue_id") or "").strip()
        if issue_id:
            base_qs = base_qs.filter(issue_id=issue_id)

        page_id = (request.query_params.get("page_id") or "").strip()
        if page_id:
            base_qs = base_qs.filter(page_id=page_id)

        status_filter = (request.query_params.get("status") or "").strip().upper()
        if status_filter:
            base_qs = base_qs.filter(status=status_filter)

        search = (request.query_params.get("q") or "").strip()
        if search:
            base_qs = base_qs.filter(
                Q(reference_code__icontains=search)
                | Q(document_number__icontains=search)
                | Q(title__icontains=search)
                | Q(summary__icontains=search)
                | Q(dntt_reference_number__icontains=search)
            )

        selected_instance_id = (request.query_params.get("instance_id") or "").strip()
        try:
            selected_instance_uuid = UUID(selected_instance_id) if selected_instance_id else None
        except (ValueError, TypeError, AttributeError):
            selected_instance_uuid = None
        selected_instance = base_qs.filter(pk=selected_instance_uuid).first() if selected_instance_uuid else None

        my_ws_ids = list(
            WorkspaceMember.objects.filter(
                member=user,
                is_active=True,
                deleted_at__isnull=True,
            ).values_list("workspace_id", flat=True)
        )

        actionable_subq = ApprovalTask.objects.filter(
            node__stage__round__instance_id=OuterRef("pk"),
            node__stage__round__round_number=OuterRef("current_round_number"),
            node__stage__status=ApprovalStageStatus.ACTIVE,
            node__status=ApprovalStageStatus.ACTIVE,
            assigned_user=user,
            decision=ApprovalDecision.PENDING,
            deleted_at__isnull=True,
        )
        acted_curr_subq = ApprovalTask.objects.filter(
            node__stage__round__instance_id=OuterRef("pk"),
            node__stage__round__round_number=OuterRef("current_round_number"),
            acted_by_user=user,
            deleted_at__isnull=True,
        )
        upcoming_dept_subq = ApprovalNodeInstance.objects.filter(
            stage__round__instance_id=OuterRef("pk"),
            stage__round__round_number=OuterRef("current_round_number"),
            stage__status=ApprovalStageStatus.UPCOMING,
            department_workspace_id__in=my_ws_ids,
            deleted_at__isnull=True,
        )
        delegated_subq = ApprovalTask.objects.filter(
            node__stage__round__instance_id=OuterRef("pk"),
            deleted_at__isnull=True,
        ).filter(Q(delegated_from_user=user) | Q(assigned_user=user, task_role=ApprovalTaskRole.DELEGATE))
        acted_any_subq = (
            ApprovalTask.objects.filter(
                node__stage__round__instance_id=OuterRef("pk"),
                acted_by_user=user,
                deleted_at__isnull=True,
            )
            .exclude(decision=ApprovalDecision.PENDING)
        )

        pending_statuses = [
            ApprovalInstanceStatus.PENDING,
            ApprovalInstanceStatus.CLARIFICATION_NEEDED,
        ]
        actionable_qs = base_qs.filter(status__in=pending_statuses).filter(Exists(actionable_subq))
        waiting_qs = (
            base_qs.filter(status__in=pending_statuses)
            .exclude(Exists(actionable_subq))
            .filter(Q(submitted_by=user) | Exists(acted_curr_subq) | Exists(upcoming_dept_subq))
        )
        submitted_qs = base_qs.filter(submitted_by=user)
        delegated_qs = base_qs.filter(Exists(delegated_subq))
        completed_qs = base_qs.filter(
            Q(
                status__in=[
                    ApprovalInstanceStatus.APPROVED,
                    ApprovalInstanceStatus.REJECTED,
                    ApprovalInstanceStatus.WITHDRAWN,
                ]
            )
            | Exists(acted_any_subq)
        )
        all_qs = base_qs

        tab_map = {
            "actionable": actionable_qs,
            "waiting": waiting_qs,
            "submitted": submitted_qs,
            "delegated": delegated_qs,
            "completed": completed_qs,
            "all": all_qs,
        }
        default_tab = "all" if (issue_id or page_id) else "actionable"
        selected_tab = (request.query_params.get("tab") or default_tab).strip().lower()
        target_qs = tab_map.get(selected_tab, all_qs).order_by("-updated_at", "-created_at")

        instances = list(target_qs[:100])
        profile_map = build_profile_map(_collect_instance_user_ids(instances))

        return Response(
            {
                "counts": {
                    "actionable": actionable_qs.count(),
                    "waiting": waiting_qs.count(),
                    "submitted": submitted_qs.count(),
                    "delegated": delegated_qs.count(),
                    "completed": completed_qs.count(),
                    "all": all_qs.count(),
                },
                "results": [serialize_instance_summary(inst, user, profile_map) for inst in instances],
                "selected_instance_detail": (
                    serialize_instance_detail(selected_instance, user) if selected_instance is not None else None
                ),
                "selected_instance_voucher": (
                    serialize_voucher(selected_instance, user) if selected_instance is not None else None
                ),
            },
            status=status.HTTP_200_OK,
        )


class WorkflowInstancesEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = _visible_instances_queryset(request.user)
        issue_id = (request.query_params.get("issue_id") or "").strip()
        if issue_id:
            qs = qs.filter(issue_id=issue_id)
        page_id = (request.query_params.get("page_id") or "").strip()
        if page_id:
            qs = qs.filter(page_id=page_id)
        dntt_ref = (request.query_params.get("dntt_reference_number") or "").strip()
        if dntt_ref:
            qs = qs.filter(dntt_reference_number=dntt_ref)
        instances = list(qs.order_by("-created_at")[:100])
        profile_map = build_profile_map(_collect_instance_user_ids(instances))
        return Response(
            [serialize_instance_summary(inst, request.user, profile_map) for inst in instances],
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        ensure_default_workflow_templates()
        try:
            payload = dict(request.data or {})
            form_data = payload.get("form_data")
            if isinstance(form_data, dict):
                payload["form_data"] = _canonicalize_related_approval_documents(request.user, form_data)
            created = create_approval_instance(user=request.user, payload=payload)
            reloaded = get_instance_detail_queryset().get(pk=created.pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_201_CREATED)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceDetailEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            return Response(serialize_instance_detail(instance, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceSubmitEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            submit_approval_instance(instance=instance, actor=request.user)
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceResubmitEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            payload = dict(request.data or {})
            form_data = payload.get("form_data")
            if isinstance(form_data, dict):
                payload["form_data"] = _canonicalize_related_approval_documents(request.user, form_data, existing=instance)
            resubmit_approval_instance(instance=instance, actor=request.user, payload=payload)
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceWithdrawEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            comment = str((request.data or {}).get("comment") or "")
            withdraw_approval_instance(instance=instance, actor=request.user, comment=comment)
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceClarifyEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            clarify_approval_instance(instance=instance, actor=request.user, payload=request.data or {})
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowTaskDecideEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk, task_id):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            idempotency_key = request.headers.get("Idempotency-Key") or (request.data or {}).get("idempotency_key")
            decide_approval_task(
                instance=instance,
                task_id=task_id,
                actor=request.user,
                payload=request.data or {},
                idempotency_key=idempotency_key,
            )
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowTaskConsultEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk, task_id):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            consult_approval_task(
                instance=instance,
                task_id=task_id,
                actor=request.user,
                payload=request.data or {},
            )
            reloaded = get_instance_detail_queryset().get(pk=pk)
            return Response(serialize_instance_detail(reloaded, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowInstanceVoucherEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
            return Response(serialize_voucher(instance, request.user), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


class WorkflowAttachmentDownloadEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk, asset_id):
        try:
            instance = _get_accessible_instance_or_error(request.user, pk)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)

        current_attachment_ids = (instance.form_data or {}).get("approval_attachment_asset_ids", [])
        allowed_asset_ids = (
            {str(selected_id) for selected_id in current_attachment_ids}
            if isinstance(current_attachment_ids, list)
            else set()
        )
        for round_obj in instance.rounds.all().only("attachments_manifest"):
            for attachment in round_obj.attachments_manifest or []:
                if isinstance(attachment, dict) and attachment.get("asset_id"):
                    allowed_asset_ids.add(str(attachment["asset_id"]))
        if str(asset_id) not in allowed_asset_ids:
            return Response({"error": "Attachment not found."}, status=status.HTTP_404_NOT_FOUND)

        asset = FileAsset.objects.filter(
            pk=asset_id,
            is_uploaded=True,
            is_deleted=False,
            deleted_at__isnull=True,
        ).first()
        if asset is None or asset.workspace_id != instance.origin_workspace_id:
            return Response({"error": "Attachment not found."}, status=status.HTTP_404_NOT_FOUND)

        attributes = asset.attributes if isinstance(asset.attributes, dict) else {}
        content_type = str(attributes.get("type") or "").split(";", 1)[0].strip().lower()
        if (
            request.query_params.get("raw") == "1"
            and content_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ):
            response = FileResponse(
                asset.asset.open("rb"),
                as_attachment=False,
                filename=attributes.get("name", "attachment.docx"),
                content_type=content_type,
            )
            response["Cache-Control"] = "private, no-store"
            response["X-Content-Type-Options"] = "nosniff"
            return response

        previewable_content_types = {
            "application/pdf",
            "image/jpeg",
            "image/png",
            "image/gif",
            "image/webp",
            "image/bmp",
            "image/tiff",
        }
        can_preview = request.query_params.get("preview") == "1" and content_type in previewable_content_types
        disposition = "inline" if can_preview else "attachment"
        storage = S3Storage(request=request, is_server=True)
        signed_url = storage.generate_presigned_url(
            object_name=asset.asset.name,
            filename=attributes.get("name", "attachment"),
            disposition=disposition,
        )
        return HttpResponseRedirect(signed_url)


class UserSignatureProfileEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = UserSignatureProfile.objects.filter(user=request.user, deleted_at__isnull=True).first()
        return Response(serialize_signature_profile(profile), status=status.HTTP_200_OK)

    def put(self, request):
        return self._upsert(request)

    def patch(self, request):
        return self._upsert(request)

    def _upsert(self, request):
        data = request.data or {}
        profile = UserSignatureProfile.all_objects.filter(user=request.user).first()
        if profile is None:
            profile = UserSignatureProfile(user=request.user)
        elif profile.deleted_at is not None:
            profile.deleted_at = None

        if "job_title" in data and data["job_title"] is not None:
            profile.job_title = str(data["job_title"]).strip()[:150]
        if "department_name" in data and data["department_name"] is not None:
            profile.department_name = str(data["department_name"]).strip()[:150]

        for img_field in ("initials_data_url", "signature_data_url"):
            if img_field in data and data[img_field] is not None:
                raw_url = str(data[img_field]).strip()
                if raw_url and not raw_url.startswith("data:image/"):
                    return Response(
                        {
                            "error": "invalid_signature_image",
                            "detail": "Ảnh chữ ký / chữ ký nháy phải có định dạng data:image/*.",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if len(raw_url) > 1_000_000:
                    return Response(
                        {"error": "signature_image_too_large", "detail": "Ảnh chữ ký vượt quá dung lượng cho phép."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                setattr(profile, img_field, raw_url)

        if "ca_provider" in data and data["ca_provider"] is not None:
            ca_prov = str(data["ca_provider"]).strip().upper()
            if ca_prov not in set(CaProvider.values):
                return Response(
                    {"error": "invalid_ca_provider", "detail": "Nhà cung cấp chữ ký số CA không hợp lệ."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            profile.ca_provider = ca_prov

        new_pin = data.get("new_pin")
        if new_pin is not None and str(new_pin).strip() != "":
            pin_str = str(new_pin).strip()
            if not _PIN_RE.fullmatch(pin_str):
                return Response(
                    {"error": "invalid_pin_format", "detail": "Mã PIN ký duyệt phải gồm đúng 6 chữ số (0-9)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            current_password = data.get("current_password")
            if current_password is not None and str(current_password) != "":
                if not request.user.check_password(str(current_password)):
                    return Response(
                        {"error": "invalid_current_password", "detail": "Mật khẩu hiện tại không chính xác."},
                        status=status.HTTP_403_FORBIDDEN,
                    )
            profile.pin_hash = make_password(pin_str)

        totp_uri: str | None = None
        if bool(data.get("enable_new_totp", False)):
            secret = generate_totp_secret()
            profile.totp_secret = secret
            totp_uri = build_totp_uri(request.user.email or request.user.username, secret)

        profile.save()
        return Response(serialize_signature_profile(profile, totp_provisioning_uri=totp_uri), status=status.HTTP_200_OK)


class UserApprovalDelegationsEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            ApprovalDelegation.objects.filter(
                deleted_at__isnull=True,
                is_active=True,
            )
            .filter(Q(delegator=request.user) | Q(delegatee=request.user))
            .select_related("delegator", "delegatee", "template")
            .order_by("-created_at")
        )
        rows = list(qs)
        uids = {r.delegator_id for r in rows} | {r.delegatee_id for r in rows}
        profile_map = build_profile_map(uids)
        return Response([serialize_delegation(r, profile_map) for r in rows], status=status.HTTP_200_OK)

    def post(self, request):
        data = request.data or {}
        delegatee_id = data.get("delegatee_id")
        if not delegatee_id:
            return Response(
                {"error": "missing_delegatee", "detail": "Vui lòng chọn người nhận ủy quyền."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        delegatee = User.objects.filter(pk=delegatee_id, is_active=True, is_bot=False).first()
        if delegatee is None:
            return Response(
                {"error": "delegatee_not_found", "detail": "Không tìm thấy người nhận ủy quyền."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if delegatee.id == request.user.id:
            return Response(
                {"error": "self_delegation", "detail": "Không thể tự ủy quyền cho chính mình."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_from = str(data.get("valid_from") or "").strip()
        raw_until = str(data.get("valid_until") or "").strip()
        valid_from = parse_datetime(raw_from) if raw_from else None
        valid_until = parse_datetime(raw_until) if raw_until else None
        if valid_from is None or valid_until is None:
            return Response(
                {"error": "invalid_dates", "detail": "Thời gian hiệu lực ủy quyền không hợp lệ."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if timezone.is_naive(valid_from):
            valid_from = timezone.make_aware(valid_from)
        if timezone.is_naive(valid_until):
            valid_until = timezone.make_aware(valid_until)
        if valid_until <= valid_from:
            return Response(
                {"error": "invalid_date_range", "detail": "Thời điểm kết thúc phải sau thời điểm bắt đầu."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reason = str(data.get("reason") or "").strip()
        if not reason:
            return Response(
                {"error": "missing_reason", "detail": "Vui lòng nhập lý do ủy quyền."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        template = None
        template_id = data.get("template_id")
        if template_id:
            template = WorkflowTemplate.objects.filter(pk=template_id, deleted_at__isnull=True).first()
            if template is None:
                return Response(
                    {"error": "template_not_found", "detail": "Mẫu quy trình áp dụng ủy quyền không tồn tại."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if check_circular_delegation(
            delegator_id=request.user.id,
            delegatee_id=delegatee.id,
            valid_from=valid_from,
            valid_until=valid_until,
            template_id=template.id if template else None,
        ):
            return Response(
                {
                    "error": "circular_delegation",
                    "detail": (
                        "Không thể thiết lập ủy quyền vòng lặp (circular delegation) "
                        "trong cùng khoảng thời gian."
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        delegation = ApprovalDelegation.objects.create(
            delegator=request.user,
            delegatee=delegatee,
            template=template,
            valid_from=valid_from,
            valid_until=valid_until,
            reason=reason[:255],
            is_active=True,
        )
        return Response(serialize_delegation(delegation), status=status.HTTP_201_CREATED)


class UserApprovalDelegationDetailEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        delegation = get_object_or_404(
            ApprovalDelegation.objects.filter(deleted_at__isnull=True),
            pk=pk,
        )
        if delegation.delegator_id != request.user.id and not _is_instance_admin(request.user):
            return Response(
                {"error": "forbidden", "detail": "Chỉ người ủy quyền mới được phép hủy ủy quyền này."},
                status=status.HTTP_403_FORBIDDEN,
            )
        delegation.is_active = False
        delegation.save(update_fields=["is_active", "updated_at"])
        delegation.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
