# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.db.models import OuterRef, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import ApprovalAuditLog, ApprovalInstance, ApprovalInstanceStatus, ApprovalRound
from plane.workflow.crypto import append_audit_log
from plane.workflow.serializers import build_profile_map, serialize_instance_summary


def _owned_trashed_drafts(user):
    latest_event = ApprovalAuditLog.objects.filter(instance_id=OuterRef("pk")).order_by("-id").values("event_type")
    return ApprovalInstance.all_objects.alias(latest_audit_event=Subquery(latest_event[:1])).filter(
        submitted_by=user,
        status=ApprovalInstanceStatus.DRAFT,
        current_round_number=0,
        is_data_locked=False,
        deleted_at__isnull=False,
        latest_audit_event="INSTANCE_TRASHED",
    )


def _locked_trashed_draft(user, pk):
    return get_object_or_404(_owned_trashed_drafts(user).select_for_update(), pk=pk)


class WorkflowTrashEndpoint(BaseAPIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        drafts = _owned_trashed_drafts(request.user)
        workspace_slug = request.query_params.get("workspace_slug", "").strip()
        if workspace_slug:
            drafts = drafts.filter(origin_workspace__slug=workspace_slug)
        drafts = (
            drafts.select_related(
                "template", "template_version", "origin_workspace", "origin_project", "issue", "submitted_by"
            )
            .prefetch_related("rounds")
            .order_by("-deleted_at", "-created_at")
        )
        profile_map = build_profile_map({request.user.id})
        return Response(
            {
                "results": [
                    {
                        **serialize_instance_summary(draft, request.user, profile_map),
                        "trashed_at": draft.deleted_at.isoformat(),
                    }
                    for draft in drafts
                ]
            }
        )


class WorkflowTrashMutationEndpoint(BaseAPIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]


class WorkflowMoveDraftToTrashEndpoint(WorkflowTrashMutationEndpoint):
    @transaction.atomic
    def post(self, request, pk):
        instance = get_object_or_404(
            ApprovalInstance.objects.select_for_update(),
            pk=pk,
            submitted_by=request.user,
        )
        if not instance.is_unsubmitted_draft():
            return Response(
                {
                    "error": "workflow_draft_required",
                    "detail": "Chỉ có thể chuyển bản nháp chưa gửi trình ký vào thùng rác.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        instance.deleted_at = timezone.now()
        instance.save(update_fields=["deleted_at", "updated_at"])
        append_audit_log(instance, 0, request.user, "INSTANCE_TRASHED")
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkflowRestoreDraftEndpoint(WorkflowTrashMutationEndpoint):
    @transaction.atomic
    def post(self, request, pk):
        instance = _locked_trashed_draft(request.user, pk)
        instance.deleted_at = None
        instance.save(update_fields=["deleted_at", "updated_at"])
        append_audit_log(instance, 0, request.user, "INSTANCE_RESTORED")
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkflowPurgeDraftEndpoint(WorkflowTrashMutationEndpoint):
    @transaction.atomic
    def delete(self, request, pk):
        instance = _locked_trashed_draft(request.user, pk)
        if ApprovalRound.all_objects.filter(instance=instance).exists():
            return Response(
                {"error": "workflow_draft_required", "detail": "Hồ sơ đã có lịch sử trình ký và không thể xóa."},
                status=status.HTTP_409_CONFLICT,
            )
        append_audit_log(instance, 0, request.user, "INSTANCE_PURGED")
        # Keep each event and its hash intact while preserving its original UUID.
        ApprovalAuditLog.objects.filter(instance=instance).update(instance=None, purged_instance_id=instance.id)
        instance.delete(soft=False)
        return Response(status=status.HTTP_204_NO_CONTENT)
