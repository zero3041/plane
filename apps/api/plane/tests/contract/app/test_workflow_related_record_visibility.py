# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import (
    ApprovalInstance,
    ApprovalInstanceStatus,
    ApprovalRound,
    ApprovalViewGrant,
    ApprovalViewScope,
    User,
    WorkflowTemplate,
    WorkflowTemplateVersion,
)
from plane.workflow.crypto import append_audit_log, compute_round_diff, compute_snapshot_sha256

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def test_sharing_workflow_does_not_share_distinct_linked_records():
    owner = User.objects.create(email="workflow-owner@example.test", username="workflow-owner", is_active=True)
    viewer = User.objects.create(email="workflow-reader@example.test", username="workflow-reader", is_active=True)
    template = WorkflowTemplate.objects.create(
        code="LINKED_APPROVAL", name="Linked approval", entity_scope="STANDALONE"
    )
    version = WorkflowTemplateVersion.objects.create(template=template, version_number=1)

    def create_instance(title, **fields):
        return ApprovalInstance.objects.create(
            title=title,
            reference_code=uuid4().hex,
            verification_token=uuid4().hex,
            template=template,
            template_version=version,
            entity_scope="STANDALONE",
            submitted_by=owner,
            **fields,
        )

    visible_link = create_instance("Visible linked record", status=ApprovalInstanceStatus.APPROVED)
    hidden_link = create_instance("Confidential linked record", status=ApprovalInstanceStatus.APPROVED)

    def linked_document(instance):
        return {
            "instance_id": str(instance.id),
            "title": instance.title,
            "verification_token": instance.verification_token,
        }

    visible_document = linked_document(visible_link)
    hidden_document = linked_document(hidden_link)
    form_data = {
        "related_approval_instance_ids": [str(visible_link.id), str(hidden_link.id)],
        "related_approval_documents": [visible_document, hidden_document],
        "ordinary": "current form value",
    }
    snapshot = {"title": "Current title", "form_data": form_data}
    current_digest = compute_snapshot_sha256(snapshot, [])
    previous_snapshot = {
        "title": "Previous title",
        "form_data": {
            "related_approval_instance_ids": [str(hidden_link.id)],
            "related_approval_documents": [hidden_document],
        },
    }
    source = create_instance(
        "Containing workflow",
        status=ApprovalInstanceStatus.PENDING,
        current_round_number=2,
        form_data=form_data,
    )
    for number, data, previous in [(1, previous_snapshot, None), (2, snapshot, previous_snapshot)]:
        ApprovalRound.objects.create(
            instance=source,
            submitted_by=owner,
            round_number=number,
            data_snapshot=data,
            snapshot_sha256=compute_snapshot_sha256(data, []),
            diff_from_previous=compute_round_diff(previous, data),
        )
    append_audit_log(source, 2, owner, "LINKS_UPDATED", {"changes": compute_round_diff(previous_snapshot, snapshot)})

    for instance in (source, visible_link):
        ApprovalViewGrant.objects.create(scope=ApprovalViewScope.INSTANCE, user=viewer, instance=instance)

    api = APIClient()
    api.force_authenticate(viewer)
    response = api.get(f"/api/workflows/instances/{source.id}/")
    assert response.status_code == 200
    detail = response.json()
    assert detail["form_data"]["related_approval_documents"] == [visible_document]
    assert detail["form_data"]["related_approval_instance_ids"] == [str(visible_link.id)]
    assert detail["rounds"][0]["data_snapshot"]["form_data"]["related_approval_documents"] == []
    assert detail["rounds"][0]["diff_from_previous"] == [
        {"field": "title", "old_value": None, "new_value": "Previous title"}
    ]
    assert detail["rounds"][1]["data_snapshot"]["form_data"]["ordinary"] == "current form value"
    assert detail["rounds"][1]["snapshot_sha256"] == current_digest
    assert detail["audit_chain_valid"]
    for forbidden in (str(hidden_link.id), hidden_link.title, hidden_link.verification_token):
        assert forbidden.encode() not in response.content

    voucher = api.get(f"/api/workflows/instances/{source.id}/voucher/")
    assert voucher.status_code == 200
    assert voucher.json()["form_data"]["related_approval_documents"] == [visible_document]
    assert voucher.json()["snapshot_sha256"] == current_digest
    inbox = api.get("/api/workflows/inbox/", {"tab": "all", "instance_id": source.id})
    assert inbox.status_code == 200
    assert inbox.json()["selected_instance_voucher"]["form_data"]["related_approval_documents"] == [visible_document]

    ApprovalViewGrant.objects.filter(user=viewer, instance=visible_link).delete()
    revoked = api.get(f"/api/workflows/instances/{source.id}/")
    assert revoked.status_code == 200
    assert revoked.json()["form_data"]["related_approval_documents"] == []

    api.force_authenticate(owner)
    owner_detail = api.get(f"/api/workflows/instances/{source.id}/")
    assert owner_detail.status_code == 200
    assert owner_detail.json()["form_data"] == form_data
    source.refresh_from_db()
    assert source.form_data == form_data
