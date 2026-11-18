# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import re

from django.contrib.auth.hashers import make_password
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import (
    ApprovalClarification,
    ApprovalDecision,
    ApprovalDelegation,
    ApprovalInstance,
    ApprovalInstanceStatus,
    ApprovalNodeInstance,
    ApprovalStageStatus,
    ApprovalTask,
    ApprovalTaskRole,
    CaProvider,
    User,
    UserSignatureProfile,
    WorkflowEntityScope,
    WorkflowTemplate,
    WorkflowTemplateVersion,
    Workspace,
    WorkspaceMember,
)
from plane.license.models import Instance, InstanceAdmin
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
)
from plane.workflow.templates_seed import ensure_default_workflow_templates

_PIN_RE = re.compile(r"^\d{6}$")


def _is_instance_admin(user: User) -> bool:
    if not user or user.is_anonymous:
        return False
    if user.is_superuser:
        return True
    inst = Instance.objects.first()
    if inst is None:
        return False
    return InstanceAdmin.objects.filter(instance=inst, user=user, role__gte=15).exists()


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
    base = get_instance_detail_queryset()
    if _is_instance_admin(user):
        return base

    my_ws_ids = list(
        WorkspaceMember.objects.filter(
            member=user,
            is_active=True,
            deleted_at__isnull=True,
        ).values_list("workspace_id", flat=True)
    )

    task_subq = ApprovalTask.objects.filter(
        node__stage__round__instance_id=OuterRef("pk"),
        deleted_at__isnull=True,
    ).filter(Q(assigned_user=user) | Q(delegated_from_user=user) | Q(acted_by_user=user))

    dept_subq = ApprovalNodeInstance.objects.filter(
        stage__round__instance_id=OuterRef("pk"),
        department_workspace_id__in=my_ws_ids,
        deleted_at__isnull=True,
    )

    clar_subq = ApprovalClarification.objects.filter(
        round__instance_id=OuterRef("pk"),
        author=user,
        deleted_at__isnull=True,
    )

    return base.filter(
        Q(submitted_by=user)
        | Q(origin_workspace_id__in=my_ws_ids)
        | Exists(task_subq)
        | Exists(dept_subq)
        | Exists(clar_subq)
    )


def _get_accessible_instance_or_error(user: User, pk) -> ApprovalInstance:
    exists_any = ApprovalInstance.objects.filter(pk=pk, deleted_at__isnull=True).exists()
    if not exists_any:
        from django.http import Http404

        raise Http404
    inst = _visible_instances_queryset(user).filter(pk=pk).first()
    if inst is None:
        raise WorkflowForbiddenError("forbidden", "Bạn không có quyền truy cập hồ sơ trình ký này.")
    return inst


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
    if not isinstance(stages, list) or not stages:
        raise WorkflowValidationError("invalid_stages", "Quy trình phải có ít nhất 1 bước phê duyệt.")
    cleaned_stages: list[dict] = []
    for idx, stg in enumerate(stages, start=1):
        if not isinstance(stg, dict):
            raise WorkflowValidationError("invalid_stage_item", "Cấu trúc bước phê duyệt không hợp lệ.")
        nodes = stg.get("nodes")
        if not isinstance(nodes, list) or not nodes:
            raise WorkflowValidationError("empty_stage_nodes", f"Bước {idx} phải có ít nhất 1 nhánh xử lý.")
        cleaned_nodes: list[dict] = []
        for n_idx, nd in enumerate(nodes, start=1):
            if not isinstance(nd, dict):
                raise WorkflowValidationError("invalid_node_item", "Cấu trúc nhánh phê duyệt không hợp lệ.")
            key = str(nd.get("key") or f"stage_{idx}_node_{n_idx}").strip()[:64]
            name = str(nd.get("name") or f"Nhánh {n_idx}").strip()[:255]
            cleaned_nodes.append(
                {
                    "key": key,
                    "name": name,
                    "department_workspace_slug": nd.get("department_workspace_slug") or None,
                    "department_label": str(nd.get("department_label") or "").strip()[:120],
                    "action_type": str(nd.get("action_type") or "REVIEW_INITIAL"),
                    "quorum_mode": str(nd.get("quorum_mode") or "ANY_ONE"),
                    "quorum_required": max(int(nd.get("quorum_required") or 1), 1),
                    "is_advisory_only": bool(nd.get("is_advisory_only", False)),
                    "is_mandatory_veto": bool(nd.get("is_mandatory_veto", False)),
                    "signing_level": str(nd.get("signing_level") or "L1_INTERNAL"),
                    "resolver_type": str(nd.get("resolver_type") or "ORIGIN_WORKSPACE_ADMIN"),
                    "explicit_user_ids": [str(uid) for uid in (nd.get("explicit_user_ids") or [])],
                    "min_amount": nd.get("min_amount"),
                }
            )
        cleaned_stages.append(
            {
                "sequence_order": int(stg.get("sequence_order") or idx),
                "name": str(stg.get("name") or f"Bước {idx}").strip()[:255],
                "sla_hours": max(int(stg.get("sla_hours") or 24), 1),
                "min_amount": stg.get("min_amount"),
                "require_executive": bool(stg.get("require_executive", False)),
                "nodes": cleaned_nodes,
            }
        )
    return cleaned_stages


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
        return Response([serialize_workflow_template(t) for t in qs], status=status.HTTP_200_OK)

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
        workspaces_qs = Workspace.objects.filter(deleted_at__isnull=True).order_by("name")
        users_qs = User.objects.filter(is_active=True, is_bot=False).order_by("display_name", "email")
        if search:
            users_qs = users_qs.filter(
                Q(display_name__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(email__icontains=search)
            )
        users_list = list(users_qs[:200])
        profile_map = build_profile_map({u.id for u in users_list})
        return Response(
            {
                "workspaces": [serialize_workspace_summary(ws) for ws in workspaces_qs[:100]],
                "users": [serialize_user_summary(u, profile_map) for u in users_list],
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
            created = create_approval_instance(user=request.user, payload=request.data)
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
            resubmit_approval_instance(instance=instance, actor=request.user, payload=request.data or {})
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
            return Response(serialize_voucher(instance), status=status.HTTP_200_OK)
        except (WorkflowValidationError, WorkflowForbiddenError, WorkflowConflictError) as exc:
            return _workflow_error_response(exc)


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
