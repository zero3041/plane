# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from unittest.mock import patch
from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.api.serializers.issue import IssueActivitySerializer as PublicIssueActivitySerializer
from plane.app.serializers.issue import IssueActivitySerializer as AppIssueActivitySerializer
from plane.db.models import (
    ApprovalInstance,
    ApprovalInstanceStatus,
    FileAsset,
    IssueActivity,
    Notification,
    User,
    WorkflowTemplate,
    WorkspaceMember,
)
from plane.workflow.crypto import append_audit_log
from plane.workflow.templates_seed import ensure_default_workflow_templates


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def make_approval(owner, approval_status):
    ensure_default_workflow_templates()
    template = WorkflowTemplate.objects.filter(active_version__isnull=False).first()
    return ApprovalInstance.objects.create(
        reference_code=f"TK-{uuid4().hex[:12]}",
        template=template,
        template_version=template.active_version,
        title="Private approval title",
        submitted_by=owner,
        status=approval_status,
        verification_token=uuid4().hex,
    )


@pytest.mark.parametrize("approval_status", [ApprovalInstanceStatus.DRAFT, ApprovalInstanceStatus.PENDING])
def test_public_verification_hides_unapproved_records(api_client, create_user, approval_status):
    instance = make_approval(create_user, approval_status)
    response = api_client.get(f"/api/public/workflows/verify/{instance.verification_token}/")

    assert response.status_code == 404
    assert response["Cache-Control"] == "no-store"
    assert instance.title not in response.content.decode()


def test_pending_voucher_does_not_publish_verification_token(session_client, create_user):
    instance = make_approval(create_user, ApprovalInstanceStatus.PENDING)
    instance_url = f"/api/workflows/instances/{instance.pk}/"
    detail = session_client.get(instance_url)
    voucher = session_client.get(f"{instance_url}voucher/")

    assert detail.status_code == voucher.status_code == 200
    assert detail.json()["verification_token"] == ""
    assert {key: voucher.json()[key] for key in ("verification_token", "verification_path", "qr_svg")} == {
        "verification_token": "",
        "verification_path": "",
        "qr_svg": "",
    }


def test_approved_voucher_preserves_public_verification(session_client, create_user):
    instance = make_approval(create_user, ApprovalInstanceStatus.APPROVED)
    instance.latest_snapshot_sha256 = "a" * 64
    instance.save(update_fields=["latest_snapshot_sha256"])
    append_audit_log(instance, 0, create_user, "INSTANCE_APPROVED")
    voucher = session_client.get(f"/api/workflows/instances/{instance.pk}/voucher/")
    verify_url = f"/api/public/workflows/verify/{instance.verification_token}/"
    public_client = APIClient()
    matches = public_client.get(verify_url, data={"h": "a" * 16})
    mismatch = public_client.get(verify_url, data={"h": "b" * 16})

    assert voucher.status_code == matches.status_code == mismatch.status_code == 200
    assert instance.verification_token in voucher.json()["verification_path"]
    assert "<svg" in voucher.json()["qr_svg"]
    assert matches.json()["verified"] is True
    assert matches.json()["title"] == instance.title
    assert mismatch.json()["verified"] is False


@pytest.mark.parametrize("serializer", [AppIssueActivitySerializer, PublicIssueActivitySerializer])
def test_regular_activity_serializers_redact_historical_workflow_details(serializer):
    activity = IssueActivity(
        field="workflow_approval",
        verb="rejected_after_review",
        comment="Private review comment",
        old_value="PENDING",
        new_value="REJECTED",
    )

    data = serializer(activity).data

    assert data["verb"] == "updated"
    assert data["field"] == "workflow_approval"
    assert data["comment"] == ""
    assert data["old_value"] is None
    assert data["new_value"] is None
    assert activity.comment == "Private review comment"


@pytest.mark.parametrize(
    "endpoint",
    ["/api/assets/v2/workspaces/{slug}/{asset_id}/", "/api/assets/v2/workspaces/{slug}/download/{asset_id}/"],
)
def test_generic_workspace_download_preserves_uploader_and_protects_unbound_attachment(
    session_client, create_user, workspace, endpoint
):
    username = f"colleague-{uuid4().hex}"
    colleague = User.objects.create(username=username, email=f"{username}@example.com")
    WorkspaceMember.objects.create(workspace=workspace, member=colleague, role=15, is_active=True)
    colleague_client = APIClient()
    colleague_client.force_authenticate(colleague)
    asset = FileAsset(
        workspace=workspace,
        asset=f"{workspace.id}/private.pdf",
        attributes={"name": "private.pdf", "type": "application/pdf"},
        entity_type=FileAsset.EntityTypeContext.ISSUE_ATTACHMENT,
        is_uploaded=True,
    )
    asset.save(created_by_id=create_user.pk)
    url = endpoint.format(slug=workspace.slug, asset_id=asset.id)

    with patch("plane.app.views.asset.v2.S3Storage") as storage:
        sign_url = storage.return_value.generate_presigned_url
        sign_url.return_value = "https://example.com/private.pdf"
        assert colleague_client.get(url).status_code == 404
        sign_url.assert_not_called()
        assert session_client.get(url).status_code == 302
        sign_url.assert_called_once()


def test_old_notification_respects_current_approval_visibility(session_client, create_user, workspace):
    username = f"other-owner-{uuid4().hex}"
    other_owner = User.objects.create(username=username, email=f"{username}@example.com")
    own_approval = make_approval(create_user, ApprovalInstanceStatus.PENDING)
    other_approval = make_approval(other_owner, ApprovalInstanceStatus.PENDING)
    base_url = f"/api/workspaces/{workspace.slug}/users/notifications/"

    notifications = {
        approval.pk: Notification.objects.create(
            workspace=workspace,
            entity_name="approval_instance",
            entity_identifier=approval.pk,
            receiver=create_user,
            title=approval.title,
            sender="in_app:workflow_approval",
        )
        for approval in (own_approval, other_approval)
    }
    issue_notification = Notification.objects.create(
        workspace=workspace,
        entity_name="issue",
        entity_identifier=uuid4(),
        receiver=create_user,
        title="Regular issue notification",
        sender="in_app:issue_activities:assigned",
    )

    listing = session_client.get(base_url)
    assert listing.status_code == 200
    assert {entry["id"] for entry in listing.json()} == {
        str(notifications[own_approval.pk].pk),
        str(issue_notification.pk),
    }
    assert session_client.get(f"{base_url}{notifications[other_approval.pk].pk}/").status_code == 404
    assert session_client.get(f"{base_url}unread/").json()["total_unread_notifications_count"] == 2
