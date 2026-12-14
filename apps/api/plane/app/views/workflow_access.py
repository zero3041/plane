# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import ApprovalInstance, ApprovalViewGrant, ApprovalViewScope, User, Workspace
from plane.workflow.access import can_manage_workflow_scope_grants, workflow_department_admin_memberships
from plane.workflow.serializers import user_display_name


class ApprovalShareInput(serializers.Serializer):
    user_id = serializers.UUIDField()


class ApprovalScopeGrantInput(ApprovalShareInput):
    scope = serializers.ChoiceField(choices=[ApprovalViewScope.COMPANY, ApprovalViewScope.DEPARTMENT])
    workspace_id = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs):
        workspace_required = attrs["scope"] == ApprovalViewScope.DEPARTMENT
        if workspace_required and not attrs.get("workspace_id"):
            raise ValidationError({"workspace_id": "Chọn phòng ban được phép xem."})
        if not workspace_required and attrs.get("workspace_id"):
            raise ValidationError({"workspace_id": "Quyền toàn công ty không gắn với phòng ban."})
        return attrs


def _serialize_grant(grant):
    workspace = grant.workspace
    return {
        "id": str(grant.id),
        "scope": grant.scope,
        "user": {
            "id": str(grant.user_id),
            "display_name": user_display_name(grant.user),
            "email": grant.user.email,
        },
        "workspace": ({"id": str(workspace.id), "slug": workspace.slug, "name": workspace.name} if workspace else None),
    }


def _serialize_grants(grants):
    return [
        _serialize_grant(grant)
        for grant in grants.select_related("workspace", "user", "user__hr_profile").order_by("-created_at")
    ]


def _active_recipient(user_id):
    return get_object_or_404(User.objects.filter(is_active=True, is_bot=False), pk=user_id)


def _grant_response(actor, *, user, scope, instance=None, workspace=None):
    grant, created = ApprovalViewGrant.objects.get_or_create(
        user=user, scope=scope, instance=instance, workspace=workspace
    )
    if created:
        ApprovalViewGrant.objects.filter(pk=grant.pk).update(created_by=actor)
    return Response(_serialize_grant(grant), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


def _revoke_grant(grants, grant_id, actor):
    grant = get_object_or_404(grants, pk=grant_id)
    now = timezone.now()
    grants.filter(pk=grant.pk).update(deleted_at=now, updated_at=now, updated_by=actor)
    return Response(status=status.HTTP_204_NO_CONTENT)


class WorkflowViewGrantEndpoint(BaseAPIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]


class WorkflowScopeGrantEndpoint(WorkflowViewGrantEndpoint):
    def get(self, request):
        can_manage = can_manage_workflow_scope_grants(request.user)
        grants = _scope_grants()
        return Response({"can_manage_scopes": can_manage, "grants": _serialize_grants(grants) if can_manage else []})

    @transaction.atomic
    def post(self, request):
        if not can_manage_workflow_scope_grants(request.user):
            raise PermissionDenied("Bạn không có quyền cấp phạm vi xem hồ sơ.")
        payload = ApprovalScopeGrantInput(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        user = _active_recipient(data["user_id"])
        workspace = None
        if data["scope"] == ApprovalViewScope.DEPARTMENT:
            workspace = get_object_or_404(Workspace.objects.all(), pk=data["workspace_id"])
            if not workflow_department_admin_memberships(user).filter(workspace=workspace).exists():
                raise ValidationError({"user_id": "Người nhận phải là Admin đang hoạt động của phòng ban này."})
        return _grant_response(request.user, user=user, scope=data["scope"], workspace=workspace)


class WorkflowScopeGrantDetailEndpoint(WorkflowViewGrantEndpoint):
    def delete(self, request, grant_id):
        if not can_manage_workflow_scope_grants(request.user):
            raise PermissionDenied("Bạn không có quyền thu hồi phạm vi xem hồ sơ.")
        return _revoke_grant(_scope_grants(), grant_id, request.user)


def _scope_grants():
    return ApprovalViewGrant.objects.filter(scope__in=[ApprovalViewScope.COMPANY, ApprovalViewScope.DEPARTMENT])


def _owned_instance(user, pk, *, lock=False):
    instances = ApprovalInstance.objects.all()
    if lock:
        instances = instances.select_for_update()
    return get_object_or_404(instances, pk=pk, submitted_by=user)


class WorkflowInstanceShareEndpoint(WorkflowViewGrantEndpoint):
    def get(self, request, pk):
        instance = _owned_instance(request.user, pk)
        return Response({"grants": _serialize_grants(instance.view_grants.all())})

    @transaction.atomic
    def post(self, request, pk):
        instance = _owned_instance(request.user, pk, lock=True)
        payload = ApprovalShareInput(data=request.data)
        payload.is_valid(raise_exception=True)
        user = _active_recipient(payload.validated_data["user_id"])
        if user.id == request.user.id:
            raise ValidationError({"user_id": "Bạn đã có quyền xem với tư cách người trình hồ sơ."})
        return _grant_response(request.user, user=user, scope=ApprovalViewScope.INSTANCE, instance=instance)


class WorkflowInstanceShareDetailEndpoint(WorkflowViewGrantEndpoint):
    @transaction.atomic
    def delete(self, request, pk, grant_id):
        instance = _owned_instance(request.user, pk, lock=True)
        return _revoke_grant(instance.view_grants.all(), grant_id, request.user)
