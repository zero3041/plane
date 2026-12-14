# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import html
from typing import Iterable

from django.db import transaction
from django.utils import timezone

from plane.db.models import IssueActivity, Notification, Workspace, WorkspaceMember

WORKFLOW_ACTIVITY_FIELD = "workflow_approval"


class WorkflowIssueActivityPrivacyMixin:
    """Keep approval-specific activity details in the workflow audit trail."""

    def to_representation(self, instance):
        activity = super().to_representation(instance)
        if instance.field != WORKFLOW_ACTIVITY_FIELD:
            return activity

        redacted = {"verb": "updated", "comment": "", "old_value": None, "new_value": None}
        return {**activity, **{field: value for field, value in redacted.items() if field in activity}}


def _resolve_receiver_workspace(
    receiver_id,
    preferred_workspace: Workspace | None,
    origin_workspace: Workspace | None,
) -> Workspace | None:
    """
    Resolve a valid Workspace FK for Notification creation:
    1) preferred_workspace (e.g. node.department_workspace) if receiver is an active member
    2) origin_workspace if receiver is an active member
    3) any active WorkspaceMember workspace of receiver
    4) None if user belongs to zero workspaces
    """
    if preferred_workspace is not None:
        if WorkspaceMember.objects.filter(
            workspace=preferred_workspace,
            member_id=receiver_id,
            is_active=True,
            deleted_at__isnull=True,
        ).exists():
            return preferred_workspace

    if origin_workspace is not None:
        if WorkspaceMember.objects.filter(
            workspace=origin_workspace,
            member_id=receiver_id,
            is_active=True,
            deleted_at__isnull=True,
        ).exists():
            return origin_workspace

    membership = (
        WorkspaceMember.objects.filter(
            member_id=receiver_id,
            is_active=True,
            deleted_at__isnull=True,
            workspace__deleted_at__isnull=True,
        )
        .select_related("workspace")
        .order_by("-role", "created_at")
        .first()
    )
    return membership.workspace if membership else None


def schedule_workflow_notifications(
    *,
    instance,
    actor,
    receivers: Iterable,
    title: str,
    message_text: str,
    event_type: str,
    preferred_workspace: Workspace | None = None,
    include_actor: bool = False,
) -> None:
    """Schedule cross-workspace in-app Notification rows via transaction.on_commit."""
    instance_id = instance.id
    reference_code = instance.reference_code
    instance_title = instance.title
    origin_workspace_id = instance.origin_workspace_id
    origin_project_id = instance.origin_project_id
    preferred_workspace_id = preferred_workspace.id if preferred_workspace else None
    actor_id = actor.id if actor else None
    receiver_ids = list(
        {
            u.id
            for u in receivers
            if u is not None and (include_actor or actor_id is None or u.id != actor_id)
        }
    )

    if not receiver_ids:
        return

    def _emit():
        pref_ws = Workspace.objects.filter(pk=preferred_workspace_id).first() if preferred_workspace_id else None
        orig_ws = Workspace.objects.filter(pk=origin_workspace_id).first() if origin_workspace_id else None
        escaped_msg = html.escape(message_text or "")
        rows_to_create: list[Notification] = []
        for r_id in receiver_ids:
            target_ws = _resolve_receiver_workspace(r_id, pref_ws, orig_ws)
            if target_ws is None:
                continue
            project_fk_id = origin_project_id if (orig_ws and target_ws.id == orig_ws.id) else None
            rows_to_create.append(
                Notification(
                    workspace=target_ws,
                    project_id=project_fk_id,
                    data={
                        "approval_instance_id": str(instance_id),
                        "reference_code": reference_code,
                        "instance_title": instance_title,
                        "event_type": event_type,
                    },
                    entity_identifier=instance_id,
                    entity_name="approval_instance",
                    title=title,
                    message={"text": message_text, "event_type": event_type},
                    message_html=f"<p>{escaped_msg}</p>",
                    message_stripped=message_text,
                    sender="in_app:workflow_approval",
                    triggered_by_id=actor_id,
                    receiver_id=r_id,
                )
            )
        if rows_to_create:
            Notification.objects.bulk_create(rows_to_create)

    transaction.on_commit(_emit)


def record_issue_approval_activity(
    *,
    instance,
    actor,
    verb: str,
    old_value: str | None,
    new_value: str | None,
    comment: str = "",
) -> None:
    """Create an IssueActivity record when ApprovalInstance is linked to an Issue."""
    if not instance.issue_id:
        return
    issue = instance.issue
    if issue is None or not issue.project_id or not issue.workspace_id:
        return

    IssueActivity.objects.create(
        issue=issue,
        project_id=issue.project_id,
        workspace_id=issue.workspace_id,
        verb="updated",
        field=WORKFLOW_ACTIVITY_FIELD,
        actor=actor,
        created_by=actor,
        updated_by=actor,
        epoch=timezone.now().timestamp(),
    )
