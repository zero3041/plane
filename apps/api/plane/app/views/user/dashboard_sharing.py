# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Owner-only management of dashboard shares."""

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from plane.app.serializers.dashboard import DashboardShareCreateSerializer, DashboardShareSerializer
from plane.app.views.base import BaseAPIView
from plane.app.views.user.dashboard_access import ROLE_OWNER, active_workspace_ids, get_dashboard_for
from plane.db.models import DashboardShare, WorkspaceMember

INVALID_SHARE_TARGET = "This dashboard cannot be shared with the selected target."


def _validate_user_target(owner, user_id):
    """The target user must share at least one active workspace with the owner."""
    if user_id == owner.id:
        raise ValidationError({"user_id": INVALID_SHARE_TARGET})
    shares_workspace = WorkspaceMember.objects.filter(
        member_id=user_id,
        is_active=True,
        deleted_at__isnull=True,
        workspace_id__in=active_workspace_ids(owner),
    ).exists()
    if not shares_workspace:
        raise ValidationError({"user_id": INVALID_SHARE_TARGET})


def _validate_workspace_target(owner, workspace_id):
    """The owner must be an active member of the target workspace."""
    if not active_workspace_ids(owner).filter(workspace_id=workspace_id).exists():
        raise ValidationError({"workspace_id": INVALID_SHARE_TARGET})


def _upsert_share(dashboard, user, target, role):
    """Create the share, or update the role of the existing live share for the same target."""
    existing = DashboardShare.objects.filter(dashboard=dashboard, deleted_at__isnull=True, **target).first()
    if existing:
        existing.role = role
        existing.updated_by = user
        existing.save(update_fields=["role", "updated_by", "updated_at"])
        return existing, False
    share = DashboardShare.objects.create(dashboard=dashboard, role=role, created_by=user, updated_by=user, **target)
    return share, True


class UserDashboardSharesEndpoint(BaseAPIView):
    def get(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_OWNER)
        shares = dashboard.shares.filter(deleted_at__isnull=True).select_related("user", "workspace")
        return Response(DashboardShareSerializer(shares, many=True).data)

    def post(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_OWNER)
        payload = DashboardShareCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        user_id = payload.validated_data.get("user_id")
        workspace_id = payload.validated_data.get("workspace_id")
        if user_id is not None:
            _validate_user_target(request.user, user_id)
            target = {"user_id": user_id}
        else:
            _validate_workspace_target(request.user, workspace_id)
            target = {"workspace_id": workspace_id}
        share, created = _upsert_share(dashboard, request.user, target, payload.validated_data["role"])
        return Response(
            DashboardShareSerializer(share).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class UserDashboardShareDetailEndpoint(BaseAPIView):
    def delete(self, request, pk, share_id):
        dashboard = get_dashboard_for(request.user, pk, ROLE_OWNER)
        share = get_object_or_404(dashboard.shares.filter(deleted_at__isnull=True), pk=share_id)
        share.deleted_at = timezone.now()
        share.save(update_fields=["deleted_at", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
