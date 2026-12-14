# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.bgtasks.deletion_task import hard_delete
from plane.db.models import (
    ApprovalAuditLog,
    ApprovalInstance,
    ApprovalStageInstance,
    HrDivision,
    HrEmployeeProfile,
    HrOrgUnit,
    Issue,
    IssueActivity,
    Notification,
    Page,
    Project,
    ProjectMember,
    ProjectPage,
    State,
    User,
    UserSignatureProfile,
    WorkflowTemplate,
    Workspace,
    WorkspaceMember,
)
from plane.license.models import Instance, InstanceAdmin
from plane.workflow.crypto import GENESIS_HASH, compute_audit_entry_hash, generate_totp_code, verify_audit_chain

pytestmark = [pytest.mark.contract, pytest.mark.django_db]

SAMPLE_INITIALS_URL = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4="
SAMPLE_SIGNATURE_URL = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def make_user(email_prefix: str, display_name: str, password: str = "Pass@123456") -> User:
    suffix = uuid4().hex[:6]
    user = User.objects.create(
        email=f"{email_prefix}.{suffix}@company.vn",
        username=f"{email_prefix}_{suffix}",
        display_name=display_name,
        first_name=display_name.split()[0],
        last_name=" ".join(display_name.split()[1:]),
        is_active=True,
        is_email_verified=True,
    )
    user.set_password(password)
    user.save()
    return user


def client_for(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def org_setup(db):
    """Set up 3 department workspaces (Đề xuất/Dự án, CNTT, Kế toán, Ban Giám Đốc), users, project & issue."""
    requester = make_user("requester", "Nguyễn Văn Đề Xuất")
    dept_head = make_user("depthead", "Trần Trưởng Bộ Phận")
    it_lead = make_user("itlead", "Lê Trưởng Phòng CNTT")
    finance_head = make_user("finance", "Phạm Kế Toán Trưởng")
    ceo = make_user("ceo", "Hoàng Tổng Giám Đốc")
    specialist = make_user("sec", "Đỗ Chuyên Gia Bảo Mật")

    ws_biz = Workspace.objects.create(name="Khối Nghiệp Vụ", slug=f"nghiep-vu-{uuid4().hex[:4]}", owner=dept_head)
    ws_it = Workspace.objects.create(name="Phòng CNTT", slug="cntt", owner=it_lead)
    ws_fin = Workspace.objects.create(name="Phòng Tài Chính Kế Toán", slug="ke-toan", owner=finance_head)
    ws_bgd = Workspace.objects.create(name="Ban Giám Đốc", slug="ban-giam-doc", owner=ceo)

    WorkspaceMember.objects.create(workspace=ws_biz, member=dept_head, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_biz, member=requester, role=15, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_it, member=it_lead, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_it, member=specialist, role=15, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_fin, member=finance_head, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_bgd, member=ceo, role=20, is_active=True)

    project = Project.objects.create(
        name="Dự Án Core ERP",
        identifier="ERP",
        workspace=ws_biz,
        project_lead=dept_head,
        created_by=dept_head,
    )
    ProjectMember.objects.create(workspace=ws_biz, project=project, member=dept_head, role=20, is_active=True)
    ProjectMember.objects.create(workspace=ws_biz, project=project, member=requester, role=15, is_active=True)

    state = State.objects.create(
        name="In Progress",
        color="#3b82f6",
        group="started",
        default=True,
        project=project,
        workspace=ws_biz,
    )
    issue = Issue.objects.create(
        name="Đầu tư cụm máy chủ Kubernetes Production",
        description_html="<p>Trang bị 3 node HA cho hệ thống ERP</p>",
        priority="high",
        project=project,
        workspace=ws_biz,
        state=state,
        created_by=requester,
    )

    return {
        "requester": requester,
        "dept_head": dept_head,
        "it_lead": it_lead,
        "finance_head": finance_head,
        "ceo": ceo,
        "specialist": specialist,
        "ws_biz": ws_biz,
        "ws_it": ws_it,
        "ws_fin": ws_fin,
        "ws_bgd": ws_bgd,
        "project": project,
        "issue": issue,
    }


def _route_node(key, action="REVIEW_INITIAL", department=None, **overrides):
    return {
        "key": key,
        "name": key.replace("_", " "),
        "action_type": action,
        "department_workspace_slug": department,
        "resolver_type": "TARGET_WORKSPACE_ADMIN" if department else "ORIGIN_WORKSPACE_ADMIN",
        **overrides,
    }


def _route_stage(order, *nodes, **overrides):
    return {"sequence_order": order, "name": f"Bước {order}", "nodes": list(nodes), **overrides}


def _create_route_template(org_setup, route):
    """Create scenario templates explicitly, independently of the company-wide starter."""
    initial = _route_node("dept_head_initial")
    finance = _route_node("accounting_budget_control", department="ke-toan", is_mandatory_veto=True)
    board = _route_node(
        "board_final_approve", "FINAL_APPROVE", "ban-giam-doc", is_mandatory_veto=True, signing_level="L2_PDF_STAMP"
    )
    locked_finance = {**finance, "is_locked_governance": True}
    routes = {
        "IT": (
            "ISSUE",
            [
                _route_stage(1, initial, sla_hours=24),
                _route_stage(
                    2,
                    _route_node("it_tech_advisory", "CO_SIGN_ADVISORY", "cntt", is_advisory_only=True),
                    {**finance, "min_amount": 1},
                    sla_hours=36,
                ),
                _route_stage(3, board, sla_hours=48, min_amount=20_000_000, require_executive=True),
            ],
        ),
        "FLEX": (
            "STANDALONE",
            [_route_stage(1, {**initial, "resolver_type": "DIRECT_MANAGER"}), _route_stage(2, board)],
        ),
        "PROCUREMENT": (
            "STANDALONE",
            [
                _route_stage(1, initial),
                _route_stage(2, _route_node("procurement_quote_review", department="muahang"), locked_finance),
                _route_stage(3, board, min_amount=10_000_000, require_executive=True),
            ],
        ),
        "PAYMENT": ("DNTT", [_route_stage(1, initial), _route_stage(2, locked_finance), _route_stage(3, board)]),
    }
    scope, stages = routes[route]
    response = client_for(org_setup["dept_head"]).post(
        "/api/workflows/templates/",
        {
            "code": f"TEST_{route}_{uuid4().hex[:8].upper()}",
            "name": f"Test {route}",
            "entity_scope": scope,
            "stages": stages,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    return response.json()


def _create_trash_candidate(org_setup, *, submit_immediately=False, routed_workspace_slug=""):
    approver = org_setup["dept_head"]
    template_response = client_for(approver).post(
        "/api/workflows/templates/",
        {
            "code": f"WORKFLOW_TEST_{uuid4().hex[:8].upper()}",
            "name": "Quy trình kiểm tra thùng rác",
            "entity_scope": "ISSUE",
            "stages": [
                {
                    "sequence_order": 1,
                    "name": "Duyệt tờ trình",
                    "nodes": [
                        {
                            "key": "approve",
                            "name": "Trưởng đơn vị",
                            "action_type": "FINAL_APPROVE",
                            "quorum_mode": "ANY_ONE",
                            "signing_level": "L1_INTERNAL",
                            "resolver_type": "EXPLICIT_USERS",
                            "explicit_user_ids": [str(approver.id)],
                            "department_workspace_slug": routed_workspace_slug,
                        }
                    ],
                }
            ],
        },
        format="json",
    )
    assert template_response.status_code == 201, template_response.data
    client = client_for(org_setup["requester"])
    response = client.post(
        "/api/workflows/instances/",
        {
            "template_id": template_response.json()["id"],
            "title": "Tờ trình mua máy chủ",
            "issue_id": str(org_setup["issue"].id),
            "submit_immediately": submit_immediately,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    return client, response.json()["id"]


def _workflow_result_ids(response):
    assert response.status_code == 200
    return {item["id"] for item in response.json()["results"]}


def test_workflow_trash_hides_draft_and_restores_it(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup)
    instance_url = f"/api/workflows/instances/{instance_id}/"
    trash_url = f"/api/workflows/trash/{instance_id}/"
    inbox_url = f"/api/workflows/inbox/?tab=submitted&instance_id={instance_id}"

    active_inbox = owner.get(inbox_url)
    assert instance_id in _workflow_result_ids(active_inbox)
    assert next(item for item in active_inbox.json()["results"] if item["id"] == instance_id)["can_trash"] is True
    assert owner.post(f"{instance_url}trash/").status_code == 204
    assert owner.get(instance_url).status_code == 404
    assert owner.post(f"{instance_url}submit/").status_code == 404
    inbox = owner.get(inbox_url)
    assert instance_id not in _workflow_result_ids(inbox)
    assert inbox.json()["selected_instance_detail"] is None
    trash = owner.get("/api/workflows/trash/", {"workspace_slug": org_setup["ws_biz"].slug})
    assert instance_id in _workflow_result_ids(trash)
    trashed_item = next(item for item in trash.json()["results"] if item["id"] == instance_id)
    assert trashed_item["can_trash"] is False
    assert trashed_item["trashed_at"]
    other_workspace_trash = owner.get("/api/workflows/trash/", {"workspace_slug": org_setup["ws_fin"].slug})
    assert instance_id not in _workflow_result_ids(other_workspace_trash)

    assert owner.post(f"{trash_url}restore/").status_code == 204
    assert owner.get(instance_url).json()["status"] == "DRAFT"
    assert instance_id in _workflow_result_ids(owner.get(inbox_url))
    assert instance_id not in _workflow_result_ids(owner.get("/api/workflows/trash/"))


def test_workflow_trash_is_private_to_submitter(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup)
    colleague = client_for(org_setup["dept_head"])
    instance_url = f"/api/workflows/instances/{instance_id}/"
    trash_url = f"/api/workflows/trash/{instance_id}/"

    assert colleague.post(f"{instance_url}trash/").status_code == 404
    assert owner.get(instance_url).status_code == 200
    assert owner.post(f"{instance_url}trash/").status_code == 204
    assert instance_id not in _workflow_result_ids(colleague.get("/api/workflows/trash/"))
    assert colleague.post(f"{trash_url}restore/").status_code == 404
    assert colleague.delete(trash_url).status_code == 404
    assert instance_id in _workflow_result_ids(owner.get("/api/workflows/trash/"))


def test_workflow_trash_requires_csrf_for_browser_sessions(org_setup):
    _, instance_id = _create_trash_candidate(org_setup)
    instance_url = f"/api/workflows/instances/{instance_id}/"
    browser = APIClient(enforce_csrf_checks=True)
    browser.force_login(org_setup["requester"])

    assert browser.get(instance_url).status_code == 200
    assert browser.post(f"{instance_url}trash/").status_code == 403
    assert browser.get(instance_url).status_code == 200

    token_response = browser.get("/auth/get-csrf-token/")
    assert token_response.status_code == 200
    token = token_response.json()["csrf_token"]
    assert browser.post(f"{instance_url}trash/", HTTP_X_CSRFTOKEN=token).status_code == 204


def test_workflow_trash_rejects_submitted_instances(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup, submit_immediately=True)
    instance_url = f"/api/workflows/instances/{instance_id}/"
    assert owner.get(instance_url).json()["status"] == "PENDING"
    assert owner.post(f"{instance_url}trash/").status_code == 409
    assert owner.get(instance_url).json()["status"] == "PENDING"
    assert instance_id not in _workflow_result_ids(owner.get("/api/workflows/trash/"))


def test_workflow_purge_requires_trash_and_preserves_existing_audit_entries(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup)
    instance_url = f"/api/workflows/instances/{instance_id}/"
    trash_url = f"/api/workflows/trash/{instance_id}/"
    event_fields = (
        "id",
        "event_type",
        "actor_id",
        "round_number",
        "payload",
        "prev_entry_hash",
        "entry_hash",
        "created_at",
    )
    audit_entries = list(ApprovalAuditLog.objects.filter(instance_id=instance_id).values(*event_fields))
    assert audit_entries

    assert owner.delete(trash_url).status_code == 404
    assert owner.get(instance_url).status_code == 200
    assert owner.post(f"{instance_url}trash/").status_code == 204
    assert owner.delete(trash_url).status_code == 204
    assert not ApprovalInstance._base_manager.filter(pk=instance_id).exists()
    assert instance_id not in _workflow_result_ids(owner.get("/api/workflows/trash/"))
    assert owner.post(f"{trash_url}restore/").status_code == 404

    retained = ApprovalAuditLog.objects.filter(instance__isnull=True, purged_instance_id=instance_id)
    assert list(retained.filter(id__in=[event["id"] for event in audit_entries]).values(*event_fields)) == audit_entries

    previous_hash = GENESIS_HASH
    for entry in retained.order_by("id"):
        assert entry.prev_entry_hash == previous_hash
        assert entry.entry_hash == compute_audit_entry_hash(
            instance_id=entry.purged_instance_id,
            round_number=entry.round_number,
            actor_id=entry.actor_id,
            event_type=entry.event_type,
            payload=entry.payload,
            prev_entry_hash=previous_hash,
        )
        previous_hash = entry.entry_hash


def test_workflow_purge_does_not_reuse_the_reference_code(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup)
    instance_url = f"/api/workflows/instances/{instance_id}/"
    instance = ApprovalInstance.objects.get(pk=instance_id)

    assert owner.post(f"{instance_url}trash/").status_code == 204
    assert owner.delete(f"/api/workflows/trash/{instance_id}/").status_code == 204

    response = owner.post(
        "/api/workflows/instances/",
        {
            "template_id": str(instance.template_id),
            "title": "Tờ trình tiếp theo",
            "issue_id": str(org_setup["issue"].id),
            "submit_immediately": False,
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    assert response.json()["reference_code"] != instance.reference_code


def test_workflow_trash_remains_restorable_after_generic_cleanup(org_setup, settings):
    owner, instance_id = _create_trash_candidate(org_setup)
    assert owner.post(f"/api/workflows/instances/{instance_id}/trash/").status_code == 204

    expired_at = timezone.now() - timedelta(days=settings.HARD_DELETE_AFTER_DAYS + 1)
    ApprovalInstance.all_objects.filter(pk=instance_id).update(deleted_at=expired_at)

    hard_delete.run()

    assert instance_id in _workflow_result_ids(owner.get("/api/workflows/trash/"))
    assert owner.post(f"/api/workflows/trash/{instance_id}/restore/").status_code == 204


@pytest.fixture
def workflow_access_admin(db):
    admin = make_user("access_admin", "Quản Trị Hệ Thống")
    instance = Instance.objects.create(
        instance_name="Workflow Access Test",
        instance_id=uuid4().hex,
        current_version="1.0.0",
        last_checked_at=timezone.now(),
    )
    InstanceAdmin.objects.create(instance=instance, user=admin, role=20)
    return client_for(admin)


def _assert_workflow_access(client, instance_id, *, visible):
    detail = client.get(f"/api/workflows/instances/{instance_id}/")
    inbox = client.get("/api/workflows/inbox/", {"tab": "all", "instance_id": instance_id})
    if visible:
        assert detail.status_code == 200
        assert instance_id in _workflow_result_ids(inbox)
        assert inbox.json()["selected_instance_detail"]["id"] == instance_id
    else:
        assert detail.status_code in (403, 404)
        assert instance_id not in _workflow_result_ids(inbox)
        assert inbox.json()["selected_instance_detail"] is None


def test_workflow_access_create_rejects_issue_in_unrelated_project(org_setup):
    _, instance_id = _create_trash_candidate(org_setup)
    candidate = ApprovalInstance.objects.get(pk=instance_id)
    issue = org_setup["issue"]
    Project.objects.filter(pk=org_setup["project"].pk).update(network=0)
    peer = make_user("unrelated_project", "Người Ngoài Dự Án")
    WorkspaceMember.objects.create(workspace=org_setup["ws_biz"], member=peer, role=15, is_active=True)

    response = client_for(peer).post(
        "/api/workflows/instances/",
        {
            "template_id": str(candidate.template_id),
            "title": "Tờ trình liên kết dự án riêng tư",
            "issue_id": str(issue.id),
            "submit_immediately": True,
        },
        format="json",
    )

    assert response.status_code == 403
    assert not ApprovalInstance.objects.filter(submitted_by=peer, issue=issue).exists()


def test_workflow_access_create_rejects_another_owners_private_page(org_setup):
    requester_client, instance_id = _create_trash_candidate(org_setup)
    candidate = ApprovalInstance.objects.get(pk=instance_id)
    workspace = org_setup["ws_biz"]
    page = Page.objects.create(
        workspace=workspace,
        owned_by=org_setup["dept_head"],
        access=Page.PRIVATE_ACCESS,
        name="Tài liệu của trưởng phòng",
    )
    ProjectPage.objects.create(workspace=workspace, project=org_setup["project"], page=page)

    response = requester_client.post(
        "/api/workflows/instances/",
        {
            "template_id": str(candidate.template_id),
            "title": "Tờ trình liên kết tài liệu riêng tư",
            "issue_id": str(org_setup["issue"].id),
            "page_id": str(page.id),
            "submit_immediately": True,
        },
        format="json",
    )

    assert response.status_code == 403
    assert not ApprovalInstance.objects.filter(page=page).exists()


def test_workflow_access_requires_a_personal_relation(org_setup, workflow_access_admin):
    owner, instance_id = _create_trash_candidate(
        org_setup, submit_immediately=True, routed_workspace_slug=org_setup["ws_fin"].slug
    )
    peer = make_user("origin_peer", "Đồng Nghiệp")
    WorkspaceMember.objects.create(workspace=org_setup["ws_biz"], member=peer, role=15, is_active=True)

    _assert_workflow_access(owner, instance_id, visible=True)
    _assert_workflow_access(client_for(org_setup["dept_head"]), instance_id, visible=True)
    _assert_workflow_access(client_for(peer), instance_id, visible=False)
    _assert_workflow_access(client_for(org_setup["finance_head"]), instance_id, visible=False)
    _assert_workflow_access(workflow_access_admin, instance_id, visible=False)


def test_workflow_access_document_share_is_owner_managed_and_revocable(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup, submit_immediately=True)
    other_owner, other_instance_id = _create_trash_candidate(org_setup, submit_immediately=True)
    recipient = client_for(org_setup["specialist"])
    approver = client_for(org_setup["dept_head"])
    url = f"/api/workflows/instances/{instance_id}/access/"
    payload = {"user_id": str(org_setup["specialist"].id)}

    assert approver.post(url, payload, format="json").status_code in (403, 404)
    grant = owner.post(url, payload, format="json")
    assert grant.status_code == 201
    grant_id = grant.json()["id"]
    assert owner.post(url, payload, format="json").status_code == 200
    grants = owner.get(url)
    assert grants.status_code == 200
    assert [item["id"] for item in grants.json()["grants"]] == [grant_id]
    assert recipient.delete(f"{url}{grant_id}/").status_code in (403, 404)
    _assert_workflow_access(recipient, instance_id, visible=True)
    _assert_workflow_access(recipient, other_instance_id, visible=False)
    _assert_workflow_access(other_owner, other_instance_id, visible=True)

    instance_url = f"/api/workflows/instances/{instance_id}/"
    clarify_url = f"{instance_url}clarify/"
    ask = {"message": "Có cần bổ sung kinh phí?", "is_response": False}
    answer = {"message": "Kinh phí đã được xác nhận.", "is_response": True}
    assert recipient.post(f"{instance_url}withdraw/", {}, format="json").status_code in (403, 404)
    assert recipient.post(clarify_url, ask, format="json").status_code in (403, 404)
    assert approver.post(clarify_url, ask, format="json").status_code == 200
    assert recipient.post(clarify_url, answer, format="json").status_code in (403, 404)
    assert owner.post(clarify_url, answer, format="json").status_code == 200

    assert owner.delete(f"{url}{grant_id}/").status_code == 204
    _assert_workflow_access(recipient, instance_id, visible=False)


def test_workflow_access_company_scope_requires_admin_and_excludes_drafts(org_setup, workflow_access_admin):
    owner, instance_id = _create_trash_candidate(org_setup, submit_immediately=True)
    _, draft_id = _create_trash_candidate(org_setup)
    recipient = client_for(org_setup["specialist"])
    url = "/api/workflows/access/"
    payload = {"scope": "company", "user_id": str(org_setup["specialist"].id)}

    assert owner.post(url, payload, format="json").status_code in (403, 404)
    grant = workflow_access_admin.post(url, payload, format="json")
    assert grant.status_code == 201
    grant_id = grant.json()["id"]
    grants = workflow_access_admin.get(url)
    assert grants.status_code == 200
    assert grants.json()["can_manage_scopes"] is True
    assert [item["id"] for item in grants.json()["grants"]] == [grant_id]
    _assert_workflow_access(recipient, instance_id, visible=True)
    _assert_workflow_access(recipient, draft_id, visible=False)
    _assert_workflow_access(workflow_access_admin, instance_id, visible=False)

    assert recipient.delete(f"{url}{grant_id}/").status_code in (403, 404)
    assert workflow_access_admin.delete(f"{url}{grant_id}/").status_code == 204
    _assert_workflow_access(recipient, instance_id, visible=False)


def test_workflow_access_department_scope_checks_current_admin_role_and_origin(org_setup, workflow_access_admin):
    _, instance_id = _create_trash_candidate(
        org_setup, submit_immediately=True, routed_workspace_slug=org_setup["ws_fin"].slug
    )
    _, draft_id = _create_trash_candidate(org_setup)
    origin_admin = make_user("origin_admin", "Quản Trị Phòng Ban")
    member = WorkspaceMember.objects.create(workspace=org_setup["ws_biz"], member=origin_admin, role=15, is_active=True)
    origin_viewer = client_for(origin_admin)
    routed_viewer = client_for(org_setup["finance_head"])
    url = "/api/workflows/access/"
    origin_grant_payload = {
        "scope": "department",
        "user_id": str(origin_admin.id),
        "workspace_id": str(org_setup["ws_biz"].id),
    }
    routed_grant_payload = {
        "scope": "department",
        "user_id": str(org_setup["finance_head"].id),
        "workspace_id": str(org_setup["ws_fin"].id),
    }

    assert workflow_access_admin.post(url, origin_grant_payload, format="json").status_code in (400, 403)
    WorkspaceMember.objects.filter(pk=member.pk).update(role=20)
    origin_grant = workflow_access_admin.post(url, origin_grant_payload, format="json")
    assert origin_grant.status_code == 201
    assert workflow_access_admin.post(url, routed_grant_payload, format="json").status_code == 201
    _assert_workflow_access(origin_viewer, instance_id, visible=True)
    _assert_workflow_access(origin_viewer, draft_id, visible=False)
    _assert_workflow_access(routed_viewer, instance_id, visible=False)

    WorkspaceMember.objects.filter(pk=member.pk).update(role=15)
    _assert_workflow_access(origin_viewer, instance_id, visible=False)
    assert workflow_access_admin.delete(f"{url}{origin_grant.json()['id']}/").status_code == 204


def test_workflow_access_resubmit_preserves_hidden_previous_links(org_setup):
    owner, instance_id = _create_trash_candidate(org_setup, submit_immediately=True)
    _, related_id = _create_trash_candidate(org_setup)
    ApprovalInstance.objects.filter(pk=related_id).update(
        submitted_by=org_setup["finance_head"], status="APPROVED", current_round_number=1
    )
    related_documents = [{"instance_id": related_id, "title": "Thông tin giới hạn"}]
    ApprovalInstance.objects.filter(pk=instance_id).update(
        status="CHANGES_REQUESTED",
        form_data={"related_approval_instance_ids": [related_id], "related_approval_documents": related_documents},
    )

    response = owner.post(
        f"/api/workflows/instances/{instance_id}/resubmit/",
        {"form_data": {"related_approval_instance_ids": []}},
        format="json",
    )

    assert response.status_code == 200, response.data
    assert response.json()["form_data"]["related_approval_instance_ids"] == []
    saved = ApprovalInstance.objects.get(pk=instance_id)
    assert saved.form_data["related_approval_instance_ids"] == [related_id]
    assert saved.form_data["related_approval_documents"] == related_documents


def test_default_templates_seeded_and_custom_template_versioning(org_setup):
    admin_client = client_for(org_setup["dept_head"])
    resp = admin_client.get("/api/workflows/templates/")
    assert resp.status_code == 200
    templates = resp.json()
    codes = {t["code"] for t in templates}
    assert codes == {"TO_TRINH_NOI_BO_VAN_MINH"}

    to_trinh = templates[0]
    assert len(to_trinh["stages"]) == 2
    assert len(to_trinh["form_schema"]) >= 4

    # Directory endpoint returns workspaces and users
    dir_resp = admin_client.get("/api/workflows/directory/")
    assert dir_resp.status_code == 200
    assert len(dir_resp.json()["workspaces"]) >= 4
    assert len(dir_resp.json()["users"]) >= 5

    # Non-admin member cannot create template
    member_resp = client_for(org_setup["requester"]).post(
        "/api/workflows/templates/",
        {"code": "CUSTOM_TPL", "name": "Quy trình tùy chỉnh", "entity_scope": "ISSUE", "stages": to_trinh["stages"]},
        format="json",
    )
    assert member_resp.status_code == 403

    # Admin creates v1 and updates stages -> becomes v2 cleanly
    created = admin_client.post(
        "/api/workflows/templates/",
        {
            "code": "CUSTOM_TPL",
            "name": "Quy trình Mua sắm Nhanh",
            "entity_scope": "STANDALONE",
            "stages": [to_trinh["stages"][0]],
            "form_schema": [{"key": "vendor", "label": "Nhà cung cấp", "type": "text", "required": True}],
        },
        format="json",
    )
    assert created.status_code == 201
    tpl_data = created.json()
    assert tpl_data["latest_version_number"] == 1

    patched = admin_client.patch(
        f"/api/workflows/templates/{tpl_data['id']}/",
        {"stages": to_trinh["stages"]},
        format="json",
    )
    assert patched.status_code == 200
    assert patched.json()["latest_version_number"] == 2
    assert patched.json()["active_version_id"] != tpl_data["active_version_id"]


@pytest.mark.django_db(transaction=True)
def test_multi_department_issue_approval_flow_across_three_workspaces(org_setup):
    tpl = _create_route_template(org_setup, "IT")

    req_client = client_for(org_setup["requester"])
    create_resp = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Tờ trình đầu tư cụm Kubernetes Production",
            "summary": "Đầu tư 3 máy chủ vật lý phục vụ triển khai ERP giai đoạn 2",
            "issue_id": str(org_setup["issue"].id),
            "total_amount": "45000000",
            "form_data": {
                "justification": "Đảm bảo SLA 99.95%",
                "technical_scope": "3x Server 64 vCPU, 256GB RAM",
                "budget_source": "CAPEX - Đầu tư hạ tầng / Bản quyền",
            },
            "submit_immediately": True,
        },
        format="json",
    )
    assert create_resp.status_code == 201
    inst = create_resp.json()
    inst_id = inst["id"]
    assert inst["reference_code"].startswith("TK-")
    assert inst["status"] == "PENDING"
    assert inst["is_data_locked"] is True
    assert inst["current_round_number"] == 1
    snap_hash = inst["latest_snapshot_sha256"]
    assert len(snap_hash) == 64

    # Verify cross-workspace Notification and IssueActivity were recorded
    assert Notification.objects.filter(receiver=org_setup["dept_head"], entity_identifier=inst_id).exists()
    assert IssueActivity.objects.filter(issue=org_setup["issue"], field="workflow_approval").exists()

    # Check Stage 1 inbox for Dept Head
    dh_client = client_for(org_setup["dept_head"])
    dh_inbox = dh_client.get("/api/workflows/inbox/?tab=actionable").json()
    assert dh_inbox["counts"]["actionable"] == 1
    stage1_task_id = dh_inbox["results"][0]["my_actionable_task_id"]
    assert stage1_task_id is not None

    # Stage 1 signs REVIEW_INITIAL
    s1_resp = dh_client.post(
        f"/api/workflows/instances/{inst_id}/tasks/{stage1_task_id}/decide/",
        {"decision": "INITIALED", "comment": "Đồng ý chủ trương từ đơn vị", "expected_snapshot_hash": snap_hash},
        format="json",
    )
    assert s1_resp.status_code == 200
    assert s1_resp.json()["rounds"][0]["stages"][0]["status"] == "COMPLETED"
    assert s1_resp.json()["rounds"][0]["stages"][1]["status"] == "ACTIVE"

    # Stage 2 Parallel: CNTT (CO_SIGN_ADVISORY) + Kế toán (REVIEW_INITIAL)
    it_client = client_for(org_setup["it_lead"])
    fin_client = client_for(org_setup["finance_head"])

    it_inbox = it_client.get("/api/workflows/inbox/?tab=actionable").json()
    fin_inbox = fin_client.get("/api/workflows/inbox/?tab=actionable").json()
    assert it_inbox["counts"]["actionable"] == 1
    assert fin_inbox["counts"]["actionable"] == 1

    it_task_id = it_inbox["results"][0]["my_actionable_task_id"]
    fin_task_id = fin_inbox["results"][0]["my_actionable_task_id"]

    # CNTT records advisory co-sign note -> Stage 2 stays ACTIVE waiting for Finance!
    it_dec = it_client.post(
        f"/api/workflows/instances/{inst_id}/tasks/{it_task_id}/decide/",
        {
            "decision": "ADVISORY_NOTED",
            "comment": "Kiến nghị cấu hình bọc bảo mật VLAN riêng và bật mTLS.",
            "expected_snapshot_hash": snap_hash,
        },
        format="json",
    )
    assert it_dec.status_code == 200
    assert it_dec.json()["status"] == "PENDING"
    assert it_dec.json()["has_advisory_notes"] is True
    assert it_dec.json()["rounds"][0]["stages"][1]["status"] == "ACTIVE"

    # Finance completes budget control -> Stage 2 COMPLETED, Stage 3 (BGĐ >= 20M) activates!
    fin_dec = fin_client.post(
        f"/api/workflows/instances/{inst_id}/tasks/{fin_task_id}/decide/",
        {
            "decision": "INITIALED",
            "comment": "Ngân sách CAPEX Q4 còn đủ hạn mức.",
            "expected_snapshot_hash": snap_hash,
        },
        format="json",
    )
    assert fin_dec.status_code == 200
    assert fin_dec.json()["rounds"][0]["stages"][1]["status"] == "COMPLETED"
    assert fin_dec.json()["rounds"][0]["stages"][2]["status"] == "ACTIVE"

    # Stage 3 BGĐ sees advisory note badge and gives FINAL_APPROVE with document_number
    ceo_client = client_for(org_setup["ceo"])
    ceo_inbox = ceo_client.get("/api/workflows/inbox/?tab=actionable").json()
    assert ceo_inbox["counts"]["actionable"] == 1
    assert ceo_inbox["results"][0]["has_advisory_notes"] is True
    ceo_task_id = ceo_inbox["results"][0]["my_actionable_task_id"]

    final_resp = ceo_client.post(
        f"/api/workflows/instances/{inst_id}/tasks/{ceo_task_id}/decide/",
        {
            "decision": "APPROVED",
            "document_number": "QĐ-2026/088-BGĐ",
            "comment": "Phê duyệt đầu tư, giao CNTT triển khai.",
            "expected_snapshot_hash": snap_hash,
        },
        format="json",
    )
    assert final_resp.status_code == 200
    final_data = final_resp.json()
    assert final_data["status"] == "APPROVED"
    assert final_data["is_data_locked"] is True
    assert final_data["document_number"] == "QĐ-2026/088-BGĐ"
    assert final_data["audit_chain_valid"] is True


def test_conditional_stage_skip_below_threshold_and_executive_override(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    req_client = client_for(org_setup["requester"])

    # Case 1: 8,000,000 VND (< 20,000,000) and require_executive=False -> Stage 3 is SKIPPED
    r1 = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Gia hạn SSL Wildcard hàng năm",
            "issue_id": str(org_setup["issue"].id),
            "total_amount": "8000000",
            "require_executive": False,
            "submit_immediately": True,
        },
        format="json",
    ).json()
    assert r1["rounds"][0]["stages"][2]["status"] == "SKIPPED"

    # Case 2: 5,000,000 VND (< 20,000,000) WITH require_executive=True -> Stage 3 is UPCOMING
    r2 = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Thay đổi chính sách truy cập VPN đối tác",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "5000000",
            "require_executive": True,
            "submit_immediately": True,
        },
        format="json",
    ).json()
    assert r2["rounds"][0]["stages"][2]["status"] == "UPCOMING"


def test_issue_data_freeze_guard_blocks_patch_and_delete_while_locked(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    req_client = client_for(org_setup["requester"])
    admin_client = client_for(org_setup["dept_head"])
    issue = org_setup["issue"]
    issue_url = f"/api/workspaces/{org_setup['ws_biz'].slug}/projects/{org_setup['project'].id}/issues/{issue.id}/"

    # Create and submit approval -> locks issue
    inst = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Khóa dữ liệu Issue khi đang trình ký",
            "issue_id": str(issue.id),
            "total_amount": "12000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()
    assert inst["is_data_locked"] is True

    # PATCH on locked Issue returns 409 Conflict
    patch_resp = req_client.patch(issue_url, {"name": "Sửa lén tên công việc"}, format="json")
    assert patch_resp.status_code == 409
    assert patch_resp.json()["error"] == "issue_locked_by_approval"

    # DELETE on locked Issue returns 409 Conflict
    del_resp = admin_client.delete(issue_url)
    assert del_resp.status_code == 409
    assert del_resp.json()["error"] == "issue_locked_by_approval"


def test_expected_snapshot_hash_mismatch_409_and_idempotency_key(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Kiểm tra chống ký mù",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "10000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )

    dh_client = client_for(org_setup["dept_head"])
    task_id = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]

    # Wrong expected_snapshot_hash -> 409 Conflict
    bad_resp = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{task_id}/decide/",
        {"decision": "INITIALED", "expected_snapshot_hash": "f" * 64},
        format="json",
    )
    assert bad_resp.status_code == 409
    assert bad_resp.json()["error"] == "snapshot_hash_mismatch"

    # Valid hash + Idempotency-Key -> 200, and replay with same key -> 200 without error
    idem_key = f"idem-{uuid4().hex}"
    ok_resp_1 = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{task_id}/decide/",
        {"decision": "INITIALED", "expected_snapshot_hash": inst["latest_snapshot_sha256"]},
        format="json",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert ok_resp_1.status_code == 200
    audit_count_after_first = len(ok_resp_1.json()["audit_logs"])

    ok_resp_2 = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{task_id}/decide/",
        {"decision": "INITIALED", "expected_snapshot_hash": inst["latest_snapshot_sha256"]},
        format="json",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert ok_resp_2.status_code == 200
    assert len(ok_resp_2.json()["audit_logs"]) == audit_count_after_first


def test_quorum_majority_superseded_and_advisory_cannot_reject(org_setup):
    u1 = make_user("council1", "Ủy viên 1")
    u2 = make_user("council2", "Ủy viên 2")
    u3 = make_user("council3", "Ủy viên 3")

    admin_client = client_for(org_setup["dept_head"])
    tpl = admin_client.post(
        "/api/workflows/templates/",
        {
            "code": f"HOI_DONG_{uuid4().hex[:4].upper()}",
            "name": "Hội đồng Thẩm định Đa số",
            "entity_scope": "STANDALONE",
            "stages": [
                {
                    "sequence_order": 1,
                    "name": "Hội đồng biểu quyết đa số",
                    "sla_hours": 24,
                    "nodes": [
                        {
                            "key": "advisory_gate",
                            "name": "Tham mưu Pháp chế",
                            "action_type": "CO_SIGN_ADVISORY",
                            "quorum_mode": "ANY_ONE",
                            "is_advisory_only": True,
                            "is_mandatory_veto": False,
                            "signing_level": "L1_INTERNAL",
                            "resolver_type": "EXPLICIT_USERS",
                            "explicit_user_ids": [str(org_setup["specialist"].id)],
                        },
                        {
                            "key": "council_vote",
                            "name": "Hội đồng đầu tư",
                            "action_type": "FINAL_APPROVE",
                            "quorum_mode": "MAJORITY",
                            "quorum_required": 2,
                            "is_advisory_only": False,
                            "is_mandatory_veto": True,
                            "signing_level": "L1_INTERNAL",
                            "resolver_type": "EXPLICIT_USERS",
                            "explicit_user_ids": [str(u1.id), str(u2.id), str(u3.id)],
                        },
                    ],
                }
            ],
        },
        format="json",
    ).json()

    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {"template_id": tpl["id"], "title": "Đề án M&A", "submit_immediately": True},
            format="json",
        )
        .json()
    )
    snap = inst["latest_snapshot_sha256"]
    nodes = inst["rounds"][0]["stages"][0]["nodes"]
    adv_task_id = nodes[0]["tasks"][0]["id"]
    council_tasks = {t["assigned_user"]["id"]: t["id"] for t in nodes[1]["tasks"]}

    # Advisory-only node cannot REJECTED -> 400
    rej_attempt = client_for(org_setup["specialist"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{adv_task_id}/decide/",
        {"decision": "REJECTED", "expected_snapshot_hash": snap},
        format="json",
    )
    assert rej_attempt.status_code == 400

    # Advisory notes properly
    adv_ok = client_for(org_setup["specialist"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{adv_task_id}/decide/",
        {"decision": "ADVISORY_NOTED", "comment": "Cần rà soát điều khoản phạt", "expected_snapshot_hash": snap},
        format="json",
    )
    assert adv_ok.status_code == 200

    # Council vote 1 of 3 -> still ACTIVE
    v1 = (
        client_for(u1)
        .post(
            f"/api/workflows/instances/{inst['id']}/tasks/{council_tasks[str(u1.id)]}/decide/",
            {"decision": "APPROVED", "expected_snapshot_hash": snap},
            format="json",
        )
        .json()
    )
    assert v1["status"] == "PENDING"

    # Council vote 2 of 3 -> MAJORITY reached -> u3 task marked SUPERSEDED & instance APPROVED!
    v2 = (
        client_for(u2)
        .post(
            f"/api/workflows/instances/{inst['id']}/tasks/{council_tasks[str(u2.id)]}/decide/",
            {"decision": "APPROVED", "expected_snapshot_hash": snap},
            format="json",
        )
        .json()
    )
    assert v2["status"] == "APPROVED"
    u3_task = next(
        t for t in v2["rounds"][0]["stages"][0]["nodes"][1]["tasks"] if t["assigned_user"]["id"] == str(u3.id)
    )
    assert u3_task["decision"] == "SUPERSEDED"


def test_changes_requested_unlocks_issue_and_resubmit_computes_round_diff(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    req_client = client_for(org_setup["requester"])
    issue = org_setup["issue"]
    issue_url = f"/api/workspaces/{org_setup['ws_biz'].slug}/projects/{org_setup['project'].id}/issues/{issue.id}/"

    inst = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Mua bản quyền phần mềm thiết kế",
            "issue_id": str(issue.id),
            "total_amount": "18000000",
            "form_data": {"justification": "Cho 5 nhân sự thiết kế"},
            "submit_immediately": True,
        },
        format="json",
    ).json()

    task_id = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]
    ret_resp = client_for(org_setup["dept_head"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{task_id}/decide/",
        {
            "decision": "CHANGES_REQUESTED",
            "comment": "Giảm số lượng license xuống 3 và cập nhật báo giá.",
            "expected_snapshot_hash": inst["latest_snapshot_sha256"],
        },
        format="json",
    )
    assert ret_resp.status_code == 200
    assert ret_resp.json()["status"] == "CHANGES_REQUESTED"
    assert ret_resp.json()["is_data_locked"] is False

    # Issue is now unlocked -> PATCH succeeds!
    with (
        patch("plane.app.views.issue.base.issue_activity.delay"),
        patch("plane.app.views.issue.base.model_activity.delay"),
        patch("plane.app.views.issue.base.issue_description_version_task.delay"),
    ):
        patch_issue = req_client.patch(issue_url, {"name": "Mua 3 bản quyền phần mềm thiết kế"}, format="json")
    assert patch_issue.status_code == 204

    # Resubmit Round 2 -> re-locks Issue and computes structured field diff
    resub = req_client.post(
        f"/api/workflows/instances/{inst['id']}/resubmit/",
        {
            "total_amount": "11000000",
            "form_data": {"justification": "Đã tối ưu xuống 3 nhân sự thiết kế chính"},
            "comment": "Đã điều chỉnh theo yêu cầu của Trưởng bộ phận.",
        },
        format="json",
    )
    assert resub.status_code == 200
    r2_data = resub.json()
    assert r2_data["status"] == "PENDING"
    assert r2_data["is_data_locked"] is True
    assert r2_data["current_round_number"] == 2

    diffs = {d["field"]: d for d in r2_data["rounds"][1]["diff_from_previous"]}
    assert diffs["total_amount"] == {"field": "total_amount", "old_value": "18000000", "new_value": "11000000"}
    assert diffs["form_data.justification"]["new_value"] == "Đã tối ưu xuống 3 nhân sự thiết kế chính"
    assert diffs["issue_name"]["new_value"] == "Mua 3 bản quyền phần mềm thiết kế"


def test_returned_prev_step_resets_previous_stage_and_reprogresses(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Nâng cấp đường truyền Leased Line",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "12000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )
    snap = inst["latest_snapshot_sha256"]
    dh_client = client_for(org_setup["dept_head"])
    s1_task_id = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]

    # Stage 1 cannot return to previous step -> 400
    bad_ret = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{s1_task_id}/decide/",
        {"decision": "RETURNED_PREV_STEP", "expected_snapshot_hash": snap},
        format="json",
    )
    assert bad_ret.status_code == 400

    # Stage 1 approves -> Stage 2 active
    after_s1 = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{s1_task_id}/decide/",
        {"decision": "INITIALED", "expected_snapshot_hash": snap},
        format="json",
    ).json()

    fin_task_id = next(
        t["id"]
        for n in after_s1["rounds"][0]["stages"][1]["nodes"]
        if n["node_key"] == "accounting_budget_control"
        for t in n["tasks"]
    )

    # Finance on Stage 2 returns to Stage 1 -> Stage 2 = RETURNED, Stage 1 = ACTIVE with fresh PENDING task
    after_ret = (
        client_for(org_setup["finance_head"])
        .post(
            f"/api/workflows/instances/{inst['id']}/tasks/{fin_task_id}/decide/",
            {
                "decision": "RETURNED_PREV_STEP",
                "comment": "Đề nghị Trưởng bộ phận xác nhận lại mã trung tâm chi phí.",
                "expected_snapshot_hash": snap,
            },
            format="json",
        )
        .json()
    )
    assert after_ret["status"] == "PENDING"
    assert after_ret["rounds"][0]["stages"][0]["status"] == "ACTIVE"
    assert after_ret["rounds"][0]["stages"][1]["status"] == "RETURNED"

    fresh_s1_task = next(
        t for t in after_ret["rounds"][0]["stages"][0]["nodes"][0]["tasks"] if t["decision"] == "PENDING"
    )
    re_s1 = dh_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{fresh_s1_task['id']}/decide/",
        {"decision": "INITIALED", "comment": "Đã xác nhận Cost Center CC-102", "expected_snapshot_hash": snap},
        format="json",
    ).json()
    assert re_s1["rounds"][0]["stages"][0]["status"] == "COMPLETED"
    assert re_s1["rounds"][0]["stages"][1]["status"] == "ACTIVE"


def test_clarification_pauses_and_resumes_stage_sla(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Làm rõ cấu hình Firewall",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "15000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )

    stage_id = inst["rounds"][0]["stages"][0]["id"]
    orig_stage = ApprovalStageInstance.objects.get(pk=stage_id)
    original_due = orig_stage.sla_due_at
    assert original_due is not None

    # Approver asks clarification -> status CLARIFICATION_NEEDED & sla_paused_at set
    ask_resp = client_for(org_setup["dept_head"]).post(
        f"/api/workflows/instances/{inst['id']}/clarify/",
        {"message": "Throughput tối thiểu yêu cầu bao nhiêu Gbps?", "is_response": False},
        format="json",
    )
    assert ask_resp.status_code == 200
    assert ask_resp.json()["status"] == "CLARIFICATION_NEEDED"

    orig_stage.refresh_from_db()
    assert orig_stage.sla_paused_at is not None
    # Simulate 2 hours elapsed while paused
    ApprovalStageInstance.objects.filter(pk=stage_id).update(
        sla_paused_at=orig_stage.sla_paused_at - timedelta(hours=2)
    )

    # Submitter responds -> status resumes PENDING & sla_due_at extended by ~2 hours
    ans_resp = client_for(org_setup["requester"]).post(
        f"/api/workflows/instances/{inst['id']}/clarify/",
        {"message": "Yêu cầu tối thiểu 10 Gbps NGFW.", "is_response": True},
        format="json",
    )
    assert ans_resp.status_code == 200
    assert ans_resp.json()["status"] == "PENDING"
    assert len(ans_resp.json()["rounds"][0]["clarifications"]) == 2

    orig_stage.refresh_from_db()
    assert orig_stage.sla_paused_at is None
    assert orig_stage.sla_due_at >= original_due + timedelta(hours=1, minutes=59)


def test_consult_specialist_adds_consultant_opinion_without_completing_stage(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Tích hợp cổng SSO đối tác",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "9000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )
    snap = inst["latest_snapshot_sha256"]
    primary_task_id = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]

    # Primary approver invites security specialist as consultant
    consult_resp = client_for(org_setup["dept_head"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{primary_task_id}/consult/",
        {"consultant_user_id": str(org_setup["specialist"].id), "note": "Nhờ anh kiểm tra tiêu chuẩn OAuth2/OIDC."},
        format="json",
    )
    assert consult_resp.status_code == 200
    tasks = consult_resp.json()["rounds"][0]["stages"][0]["nodes"][0]["tasks"]
    consult_task = next(t for t in tasks if t["task_role"] == "CONSULTANT")

    # Consultant cannot REJECTED -> 400
    sec_client = client_for(org_setup["specialist"])
    bad_consult = sec_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{consult_task['id']}/decide/",
        {"decision": "REJECTED", "expected_snapshot_hash": snap},
        format="json",
    )
    assert bad_consult.status_code == 400

    # Consultant submits advisory opinion -> stage remains ACTIVE for primary approver!
    ok_consult = sec_client.post(
        f"/api/workflows/instances/{inst['id']}/tasks/{consult_task['id']}/decide/",
        {"decision": "ADVISORY_NOTED", "comment": "Đạt chuẩn PKCE S256.", "expected_snapshot_hash": snap},
        format="json",
    ).json()
    assert ok_consult["has_advisory_notes"] is True
    assert ok_consult["rounds"][0]["stages"][0]["status"] == "ACTIVE"


def test_withdraw_cancels_pending_tasks_and_unlocks_issue(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    req_client = client_for(org_setup["requester"])
    inst = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Hồ sơ cần thu hồi",
            "issue_id": str(org_setup["issue"].id),
            "total_amount": "5000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()
    assert inst["is_data_locked"] is True

    wd_resp = req_client.post(
        f"/api/workflows/instances/{inst['id']}/withdraw/",
        {"comment": "Tạm dừng mua sắm sang quý tới."},
        format="json",
    )
    assert wd_resp.status_code == 200
    wd_data = wd_resp.json()
    assert wd_data["status"] == "WITHDRAWN"
    assert wd_data["is_data_locked"] is False
    assert wd_data["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["decision"] == "WITHDRAWN"


def test_step_up_pin_and_rfc6238_totp_authentication(org_setup):
    ceo = org_setup["ceo"]
    ceo_client = client_for(ceo)

    # Configure CEO Signature Profile with 6-digit PIN + TOTP + Signature SVG/PNG
    prof_resp = ceo_client.put(
        "/api/users/me/signature-profile/",
        {
            "job_title": "Tổng Giám Đốc",
            "department_name": "Ban Giám Đốc",
            "initials_data_url": SAMPLE_INITIALS_URL,
            "signature_data_url": SAMPLE_SIGNATURE_URL,
            "new_pin": "246810",
            "enable_new_totp": True,
            "ca_provider": "VNPT_SMARTCA",
        },
        format="json",
    )
    assert prof_resp.status_code == 200
    prof_json = prof_resp.json()
    assert prof_json["has_pin"] is True
    assert prof_json["has_totp"] is True
    assert prof_json["totp_provisioning_uri"].startswith("otpauth://totp/")

    # Subsequent GET hides raw provisioning URI
    get_prof = ceo_client.get("/api/users/me/signature-profile/").json()
    assert get_prof["totp_provisioning_uri"] is None

    # Create single-stage FINAL_APPROVE template assigned to CEO
    tpl = (
        client_for(org_setup["dept_head"])
        .post(
            "/api/workflows/templates/",
            {
                "code": f"EXEC_ONLY_{uuid4().hex[:4].upper()}",
                "name": "Trình ký Trực tiếp Tổng Giám Đốc",
                "entity_scope": "STANDALONE",
                "stages": [
                    {
                        "sequence_order": 1,
                        "name": "Tổng Giám Đốc Ký duyệt",
                        "sla_hours": 12,
                        "nodes": [
                            {
                                "key": "ceo_sign",
                                "name": "Phê duyệt chính thức",
                                "action_type": "FINAL_APPROVE",
                                "quorum_mode": "ANY_ONE",
                                "signing_level": "L2_PDF_STAMP",
                                "resolver_type": "EXPLICIT_USERS",
                                "explicit_user_ids": [str(ceo.id)],
                            }
                        ],
                    }
                ],
            },
            format="json",
        )
        .json()
    )

    # Instance 1: test NONE rejected, wrong PIN rejected, valid PIN succeeds
    inst1 = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {"template_id": tpl["id"], "title": "Quyết định bổ nhiệm", "submit_immediately": True},
            format="json",
        )
        .json()
    )
    t1_id = inst1["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]
    snap1 = inst1["latest_snapshot_sha256"]

    none_attempt = ceo_client.post(
        f"/api/workflows/instances/{inst1['id']}/tasks/{t1_id}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap1, "step_up_method": "NONE"},
        format="json",
    )
    assert none_attempt.status_code == 403

    wrong_pin = ceo_client.post(
        f"/api/workflows/instances/{inst1['id']}/tasks/{t1_id}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap1, "step_up_method": "PIN", "step_up_code": "000000"},
        format="json",
    )
    assert wrong_pin.status_code == 403

    right_pin = ceo_client.post(
        f"/api/workflows/instances/{inst1['id']}/tasks/{t1_id}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap1, "step_up_method": "PIN", "step_up_code": "246810"},
        format="json",
    )
    assert right_pin.status_code == 200
    assert right_pin.json()["status"] == "APPROVED"
    signed_task = right_pin.json()["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]
    assert signed_task["signature_image_data_url"] == SAMPLE_SIGNATURE_URL

    # Instance 2: test wrong TOTP rejected, valid RFC 6238 TOTP succeeds
    inst2 = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {"template_id": tpl["id"], "title": "Phê duyệt ngân sách khẩn", "submit_immediately": True},
            format="json",
        )
        .json()
    )
    t2_id = inst2["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]
    snap2 = inst2["latest_snapshot_sha256"]

    wrong_totp = ceo_client.post(
        f"/api/workflows/instances/{inst2['id']}/tasks/{t2_id}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap2, "step_up_method": "TOTP", "step_up_code": "111111"},
        format="json",
    )
    assert wrong_totp.status_code == 403

    secret = UserSignatureProfile.objects.get(user=ceo).totp_secret
    valid_otp = generate_totp_code(secret)
    right_totp = ceo_client.post(
        f"/api/workflows/instances/{inst2['id']}/tasks/{t2_id}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap2, "step_up_method": "TOTP", "step_up_code": valid_otp},
        format="json",
    )
    assert right_totp.status_code == 200
    assert right_totp.json()["status"] == "APPROVED"


def test_ooo_delegation_auto_routing_and_circular_delegation_prevention(org_setup):
    dept_head = org_setup["dept_head"]
    deputy = make_user("deputy", "Phó Phòng Nghiệp Vụ")
    WorkspaceMember.objects.create(workspace=org_setup["ws_biz"], member=deputy, role=15, is_active=True)

    now = timezone.now()
    valid_from = (now - timedelta(hours=1)).isoformat()
    valid_until = (now + timedelta(days=5)).isoformat()

    # Dept Head delegates to Deputy
    del_resp = client_for(dept_head).post(
        "/api/users/me/approval-delegations/",
        {
            "delegatee_id": str(deputy.id),
            "valid_from": valid_from,
            "valid_until": valid_until,
            "reason": "Đi công tác nước ngoài",
        },
        format="json",
    )
    assert del_resp.status_code == 201
    delegation_id = del_resp.json()["id"]

    # Circular delegation (Deputy -> Dept Head in overlapping window) MUST fail with 400!
    circ_resp = client_for(deputy).post(
        "/api/users/me/approval-delegations/",
        {
            "delegatee_id": str(dept_head.id),
            "valid_from": valid_from,
            "valid_until": valid_until,
            "reason": "Ủy quyền ngược gây vòng lặp",
        },
        format="json",
    )
    assert circ_resp.status_code == 400
    assert circ_resp.json()["error"] == "circular_delegation"

    # Submitting workflow routes Stage 1 task automatically to Deputy as DELEGATE
    tpl = _create_route_template(org_setup, "IT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Mua thiết bị hội nghị truyền hình",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "14000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )

    s1_task = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]
    assert s1_task["assigned_user"]["id"] == str(deputy.id)
    assert s1_task["delegated_from_user"]["id"] == str(dept_head.id)
    assert s1_task["task_role"] == "DELEGATE"

    # Both Delegator and Delegatee see it in "delegated" inbox tab
    assert client_for(deputy).get("/api/workflows/inbox/?tab=delegated").json()["counts"]["delegated"] == 1
    assert client_for(dept_head).get("/api/workflows/inbox/?tab=delegated").json()["counts"]["delegated"] == 1

    # Revoke delegation cleanly
    rev_resp = client_for(dept_head).delete(f"/api/users/me/approval-delegations/{delegation_id}/")
    assert rev_resp.status_code == 204


def test_append_only_audit_log_guards_and_tamper_detection(org_setup):
    tpl = _create_route_template(org_setup, "IT")
    inst_json = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Kiểm định tính bất biến sổ cái kiểm toán",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "total_amount": "10000000",
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )

    inst_obj = ApprovalInstance.objects.get(pk=inst_json["id"])
    assert verify_audit_chain(inst_obj) is True

    first_entry = ApprovalAuditLog.objects.filter(instance=inst_obj).order_by("id").first()
    assert first_entry is not None

    # Model-level guards forbid .save() on existing row and .delete()
    first_entry.event_type = "TAMPERED"
    with pytest.raises(ValueError, match="append-only"):
        first_entry.save()

    with pytest.raises(ValueError, match="append-only"):
        first_entry.delete()

    # Simulate rogue DB-level SQL mutation bypassing ORM .save() -> hash chain catches tampering!
    ApprovalAuditLog.objects.filter(pk=first_entry.pk).update(payload={"rogue_dba_edit": "999999999"})
    assert verify_audit_chain(inst_obj) is False

    detail_after_tamper = client_for(org_setup["requester"]).get(f"/api/workflows/instances/{inst_obj.id}/").json()
    assert detail_after_tamper["audit_chain_valid"] is False


def test_a4_voucher_and_public_qr_verification_endpoint(org_setup, api_client):
    tpl = _create_route_template(org_setup, "PAYMENT")
    inst = (
        client_for(org_setup["requester"])
        .post(
            "/api/workflows/instances/",
            {
                "template_id": tpl["id"],
                "title": "Thanh toán đợt 1 Hợp đồng Bản quyền Cloud",
                "origin_workspace_slug": org_setup["ws_biz"].slug,
                "dntt_reference_number": "DNTT-2026-10-009",
                "total_amount": "32000000",
                "form_data": {
                    "beneficiary_name": "Công ty TNHH Hạ Tầng Số Việt",
                    "bank_account_info": "Tài khoản mẫu – không dùng để chuyển tiền",
                    "payment_method": "Chuyển khoản ngân hàng (UNC)",
                },
                "submit_immediately": True,
            },
            format="json",
        )
        .json()
    )

    for stage_index, actor_key, decision in (
        (0, "dept_head", "INITIALED"),
        (1, "finance_head", "INITIALED"),
        (2, "ceo", "APPROVED"),
    ):
        current_stage = inst["rounds"][0]["stages"][stage_index]
        task_id = current_stage["nodes"][0]["tasks"][0]["id"]
        response = client_for(org_setup[actor_key]).post(
            f"/api/workflows/instances/{inst['id']}/tasks/{task_id}/decide/",
            {"decision": decision, "expected_snapshot_hash": inst["latest_snapshot_sha256"]},
            format="json",
        )
        assert response.status_code == 200, response.data
        inst = response.json()

        if stage_index == 0:
            pending = client_for(org_setup["requester"]).get(f"/api/workflows/instances/{inst['id']}/voucher/")
            assert pending.status_code == 200
            assert pending.json()["verification_token"] == ""
            assert pending.json()["qr_svg"] == ""
            pending_token = ApprovalInstance.objects.get(id=inst["id"]).verification_token
            assert api_client.get(f"/api/public/workflows/verify/{pending_token}/").status_code == 404

    assert inst["status"] == "APPROVED"
    voucher_resp = client_for(org_setup["requester"]).get(f"/api/workflows/instances/{inst['id']}/voucher/")
    assert voucher_resp.status_code == 200
    voucher = voucher_resp.json()
    assert voucher["reference_code"] == inst["reference_code"]
    assert voucher["dntt_reference_number"] == "DNTT-2026-10-009"
    assert voucher["audit_chain_valid"] is True
    assert voucher["qr_svg"].startswith("<svg ")
    assert len(voucher["seal_hmac"]) == 64
    assert len(voucher["signatures"]) == 3

    token = voucher["verification_token"]
    short_hash = voucher["snapshot_sha256"][:12]

    # Public AllowAny verification without hash query
    pub_resp = api_client.get(f"/api/public/workflows/verify/{token}/")
    assert pub_resp.status_code == 200
    assert pub_resp["Cache-Control"] == "no-store"
    assert pub_resp["X-Robots-Tag"] == "noindex, nofollow"
    pub_data = pub_resp.json()
    assert pub_data["verified"] is True
    assert pub_data["hash_matches_query"] is None
    assert pub_data["audit_chain_valid"] is True
    assert len(pub_data["signatures"]) == 3
    assert all("signature_data_url" not in sig for sig in pub_data["signatures"])

    # Public verification with matching short hash
    pub_match = api_client.get(f"/api/public/workflows/verify/{token}/?h={short_hash}").json()
    assert pub_match["verified"] is True
    assert pub_match["hash_matches_query"] is True

    # Public verification with mismatched hash -> verified=False, hash_matches_query=False
    pub_mismatch = api_client.get(f"/api/public/workflows/verify/{token}/?h=deadbeef0000").json()
    assert pub_mismatch["verified"] is False
    assert pub_mismatch["hash_matches_query"] is False

    # Unknown token -> JSON 404
    not_found = api_client.get("/api/public/workflows/verify/nonexistent_token_1234567890/")
    assert not_found.status_code == 404
    assert not_found["Content-Type"].startswith("application/json")


def test_only_current_company_template_is_active_and_legacy_rows_are_kept(org_setup):
    legacy = WorkflowTemplate.objects.create(
        code="TO_TRINH_CNTT", name="Mẫu cũ", entity_scope="ISSUE", is_system=True, is_active=True
    )
    requester = client_for(org_setup["requester"])
    response = requester.get("/api/workflows/templates/?is_active=true")
    assert response.status_code == 200
    [current] = response.json()
    assert current["code"] == "TO_TRINH_NOI_BO_VAN_MINH"
    assert current["entity_scope"] == "STANDALONE"
    assert {f["key"] for f in current["form_schema"]} == {
        "purpose",
        "proposal_content",
        "proposal_plan",
        "effective_date",
    }
    assert current["stages"][0]["nodes"][0]["resolver_type"] == "DIRECT_MANAGER"
    final = current["stages"][1]["nodes"][0]
    assert final["department_workspace_slug"] == "ban-giam-doc"
    assert final["action_type"] == "FINAL_APPROVE"
    assert final["is_locked_governance"] is True

    legacy.refresh_from_db()
    assert legacy.is_active is False
    response = requester.get("/api/workflows/templates/?is_active=false")
    assert {item["code"] for item in response.json()} == {legacy.code}


def test_proactive_custom_stages_across_four_departments_and_direct_manager(org_setup):
    """Creator in Vận tải submits custom_stages spanning van-tai -> parallel muahang + hanh-chinh -> ban-giam-doc."""
    vt_creator = make_user("vt_creator", "Lê Điều Độ Vận Tải")
    vt_direct_mgr = make_user("vt_mgr", "Trần Giám Đốc Vận Tải")
    mh_head = make_user("mh_head", "Nguyễn Phụ Trách Mua Hàng")
    hc_head = make_user("hc_head", "Hoàng Trưởng Phòng Hành Chính")
    ceo = org_setup["ceo"]

    ws_vantai = Workspace.objects.create(name="Phòng Vận tải & Điều độ", slug="van-tai", owner=vt_direct_mgr)
    ws_muahang = Workspace.objects.create(name="Phòng Mua hàng", slug="muahang", owner=mh_head)
    ws_hanhchinh = Workspace.objects.create(name="Phòng Hành chính Tổng hợp", slug="hanh-chinh", owner=hc_head)

    WorkspaceMember.objects.create(workspace=ws_vantai, member=vt_direct_mgr, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_vantai, member=vt_creator, role=15, is_active=True)
    # Also add creator to another workspace to prove hr_profile.primary_workspace takes priority
    WorkspaceMember.objects.create(workspace=org_setup["ws_biz"], member=vt_creator, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_muahang, member=mh_head, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_hanhchinh, member=hc_head, role=20, is_active=True)

    div = HrDivision.objects.create(code="VTHK_TEST", name="Khối Vận tải")
    unit_vt = HrOrgUnit.objects.create(
        code="VTHK_DIEU_DO_TEST",
        name="Phòng Điều độ",
        division=div,
        mapped_workspace=ws_vantai,
        manager_user=vt_direct_mgr,
    )
    HrEmployeeProfile.objects.create(
        user=vt_direct_mgr,
        employee_code="VM9001",
        full_name="Trần Giám Đốc Vận Tải",
        full_name_unaccent="tran giam doc van tai",
        division=div,
        org_unit=unit_vt,
        primary_workspace=ws_vantai,
        position_level_code="2B",
        position_level_name="Giám đốc điều hành",
        level_order=3,
        is_management=True,
        job_title_name="Giám đốc điều hành Vận tải",
    )
    HrEmployeeProfile.objects.create(
        user=vt_creator,
        employee_code="VM9002",
        full_name="Lê Điều Độ Vận Tải",
        full_name_unaccent="le dieu do van tai",
        division=div,
        org_unit=unit_vt,
        primary_workspace=ws_vantai,
        position_level_code="5A",
        position_level_name="Chuyên viên",
        level_order=9,
        is_management=False,
        job_title_name="Chuyên viên điều độ",
        direct_manager=vt_direct_mgr,
    )

    tpl = _create_route_template(org_setup, "FLEX")
    custom_stages = [
        {
            "sequence_order": 99,  # Engine must normalize to 1, 2, 3
            "name": "Quản lý trực tiếp Vận tải Ký nháy",
            "sla_hours": 12,
            "nodes": [
                {
                    "key": "vt_direct_mgr_sign",
                    "name": "Quản lý trực tiếp Vận tải Ký nháy",
                    "department_workspace_slug": "van-tai",
                    "action_type": "REVIEW_INITIAL",
                    "quorum_mode": "ANY_ONE",
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "DIRECT_MANAGER",
                }
            ],
        },
        {
            "sequence_order": 100,
            "name": "Hội thiêm Mua hàng & Hành chính",
            "sla_hours": 24,
            "nodes": [
                {
                    "key": "muahang_quote_check",
                    "name": "Phòng Mua hàng thẩm định nhà cung cấp lốp xe",
                    "department_workspace_slug": "muahang",
                    "action_type": "REVIEW_INITIAL",
                    "quorum_mode": "ANY_ONE",
                    "is_mandatory_veto": True,
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "TARGET_WORKSPACE_ADMIN",
                },
                {
                    "key": "hanhchinh_advisory",
                    "name": "Phòng Hành chính thẩm định định mức",
                    "department_workspace_slug": "hanh-chinh",
                    "action_type": "CO_SIGN_ADVISORY",
                    "quorum_mode": "ANY_ONE",
                    "is_advisory_only": True,
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "TARGET_WORKSPACE_ADMIN",
                },
            ],
        },
        {
            "sequence_order": 101,
            "name": "Ban Giám Đốc Phê duyệt",
            "sla_hours": 36,
            "nodes": [
                {
                    "key": "bgd_explicit_ceo",
                    "name": "Tổng Giám Đốc Phê duyệt",
                    "department_workspace_slug": "ban-giam-doc",
                    "action_type": "FINAL_APPROVE",
                    "quorum_mode": "ANY_ONE",
                    "is_mandatory_veto": True,
                    "signing_level": "L2_PDF_STAMP",
                    "resolver_type": "EXPLICIT_USERS",
                    "explicit_user_ids": [str(ceo.id)],
                }
            ],
        },
    ]

    # Omit origin_workspace_slug -> auto-defaults to hr_profile.primary_workspace ('van-tai')
    create_resp = client_for(vt_creator).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Đề xuất thay thế 40 bộ lốp xe giường nằm tuyến Vinh - Hà Nội",
            "total_amount": "185000000",
            "form_data": {
                "document_category": "Phương án vận hành / kinh doanh",
                "proposal_content": "Đặt mua 40 bộ lốp Michelin trước cao điểm lễ",
            },
            "custom_stages": custom_stages,
            "submit_immediately": True,
        },
        format="json",
    )
    assert create_resp.status_code == 201
    inst = create_resp.json()
    inst_id = inst["id"]
    snap_hash = inst["latest_snapshot_sha256"]

    assert inst["origin_workspace"]["slug"] == "van-tai"
    assert [s["sequence_order"] for s in inst["custom_stages"]] == [1, 2, 3]
    # Exact effective_stages frozen inside round data_snapshot
    assert len(inst["rounds"][0]["data_snapshot"]["effective_stages"]) == 3

    # Stage 1 resolved via DIRECT_MANAGER directly to vt_direct_mgr
    s1_tasks = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"]
    assert len(s1_tasks) == 1
    assert s1_tasks[0]["assigned_user"]["id"] == str(vt_direct_mgr.id)

    # Stage 1 signs -> activates Stage 2 parallel across muahang + hanh-chinh
    r_s1 = client_for(vt_direct_mgr).post(
        f"/api/workflows/instances/{inst_id}/tasks/{s1_tasks[0]['id']}/decide/",
        {"decision": "INITIALED", "comment": "Đồng ý đề xuất đội xe", "expected_snapshot_hash": snap_hash},
        format="json",
    )
    assert r_s1.status_code == 200
    s2_nodes = r_s1.json()["rounds"][0]["stages"][1]["nodes"]
    assert s2_nodes[0]["department_workspace"]["slug"] == "muahang"
    assert s2_nodes[0]["tasks"][0]["assigned_user"]["id"] == str(mh_head.id)
    assert s2_nodes[1]["department_workspace"]["slug"] == "hanh-chinh"
    assert s2_nodes[1]["tasks"][0]["assigned_user"]["id"] == str(hc_head.id)

    # Parallel Stage 2: Mua hàng + Hành chính both sign -> activates Stage 3 (Ban Giám Đốc)
    client_for(mh_head).post(
        f"/api/workflows/instances/{inst_id}/tasks/{s2_nodes[0]['tasks'][0]['id']}/decide/",
        {"decision": "INITIALED", "comment": "Đã đối chiếu 3 báo giá cạnh tranh", "expected_snapshot_hash": snap_hash},
        format="json",
    )
    r_s2 = client_for(hc_head).post(
        f"/api/workflows/instances/{inst_id}/tasks/{s2_nodes[1]['tasks'][0]['id']}/decide/",
        {
            "decision": "ADVISORY_NOTED",
            "comment": "Đúng định mức thay lốp theo km",
            "expected_snapshot_hash": snap_hash,
        },
        format="json",
    )
    assert r_s2.status_code == 200
    s3_task = r_s2.json()["rounds"][0]["stages"][2]["nodes"][0]["tasks"][0]
    assert s3_task["assigned_user"]["id"] == str(ceo.id)

    # Stage 3: Ban Giám Đốc approves -> APPROVED with intact hash chain
    r_s3 = client_for(ceo).post(
        f"/api/workflows/instances/{inst_id}/tasks/{s3_task['id']}/decide/",
        {"decision": "APPROVED", "comment": "Duyệt triển khai mua sắm", "expected_snapshot_hash": snap_hash},
        format="json",
    )
    assert r_s3.status_code == 200
    assert r_s3.json()["status"] == "APPROVED"
    assert r_s3.json()["audit_chain_valid"] is True


def test_locked_governance_guard_blocks_dropping_mandatory_finance_control(org_setup):
    req_client = client_for(org_setup["requester"])
    pr_tpl = _create_route_template(org_setup, "PROCUREMENT")
    dntt_tpl = _create_route_template(org_setup, "PAYMENT")

    # 1. Attempting to drop `accounting_budget_control` on PHIEU_DE_XUAT_MUA_SAM -> 400
    bypass_stages = [
        {
            "sequence_order": 1,
            "name": "Trình thẳng Ban Giám Đốc bỏ qua Kế toán",
            "nodes": [
                {
                    "key": "board_only",
                    "name": "Ban Giám Đốc Phê duyệt",
                    "department_workspace_slug": "ban-giam-doc",
                    "action_type": "FINAL_APPROVE",
                    "quorum_mode": "ANY_ONE",
                    "signing_level": "L2_PDF_STAMP",
                    "resolver_type": "TARGET_WORKSPACE_ADMIN",
                }
            ],
        }
    ]
    bad_pr = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": pr_tpl["id"],
            "title": "Thử xóa bước Kế toán kiểm soát dự toán",
            "total_amount": "25000000",
            "custom_stages": bypass_stages,
        },
        format="json",
    )
    assert bad_pr.status_code == 400
    assert bad_pr.json()["error"] == "locked_governance_node_removed"
    assert "Không được xóa bước kiểm soát bắt buộc theo quy chế công ty" in bad_pr.json()["detail"]

    # 2. Attempting to drop `accounting_budget_control` on DE_NGHI_THANH_TOAN -> 400
    bad_dntt = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": dntt_tpl["id"],
            "title": "Thử xóa Kế toán trưởng trên ĐNTT",
            "total_amount": "15000000",
            "custom_stages": bypass_stages,
        },
        format="json",
    )
    assert bad_dntt.status_code == 400
    assert bad_dntt.json()["error"] == "locked_governance_node_removed"

    # 3. Attempting to keep the key `accounting_budget_control` but hijack its department away from ke-toan -> 400
    hijack_dept_stages = [
        {
            "sequence_order": 1,
            "name": "Giả mạo phòng ban kiểm soát",
            "nodes": [
                {
                    "key": "accounting_budget_control",
                    "name": "Đổi sang CNTT tự duyệt",
                    "department_workspace_slug": "cntt",
                    "action_type": "REVIEW_INITIAL",
                    "quorum_mode": "ANY_ONE",
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "TARGET_WORKSPACE_ADMIN",
                }
            ],
        }
    ]
    bad_hijack = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": dntt_tpl["id"],
            "title": "Thử đổi phòng ban kiểm soát của bước khóa",
            "total_amount": "15000000",
            "custom_stages": hijack_dept_stages,
        },
        format="json",
    )
    assert bad_hijack.status_code == 400
    assert bad_hijack.json()["error"] == "locked_governance_department_altered"

    # 4. Duplicate node keys in custom_stages -> 400
    dup_key_stages = [
        {
            "sequence_order": 1,
            "name": "Bước 1",
            "nodes": [
                {
                    "key": "dup_key",
                    "name": "Nhánh A",
                    "action_type": "REVIEW_INITIAL",
                    "quorum_mode": "ANY_ONE",
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                }
            ],
        },
        {
            "sequence_order": 2,
            "name": "Bước 2",
            "nodes": [
                {
                    "key": "dup_key",
                    "name": "Nhánh B",
                    "action_type": "FINAL_APPROVE",
                    "quorum_mode": "ANY_ONE",
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                }
            ],
        },
    ]
    tpl_flex = _create_route_template(org_setup, "FLEX")
    bad_dup = req_client.post(
        "/api/workflows/instances/",
        {"template_id": tpl_flex["id"], "title": "Trùng key", "custom_stages": dup_key_stages},
        format="json",
    )
    assert bad_dup.status_code == 400
    assert bad_dup.json()["error"] == "duplicate_node_key"

    # 5. Keeping `accounting_budget_control` on `ke-toan` while adding extra co-sign stages succeeds!
    valid_pr_stages = [
        pr_tpl["stages"][0],
        {
            "sequence_order": 2,
            "name": "Thẩm định Kỹ thuật CNTT + Mua hàng + Kế toán",
            "sla_hours": 24,
            "nodes": [
                *pr_tpl["stages"][1]["nodes"],
                {
                    "key": "extra_it_review",
                    "name": "Phòng CNTT hội thiêm cấu hình",
                    "department_workspace_slug": "cntt",
                    "action_type": "CO_SIGN_ADVISORY",
                    "quorum_mode": "ANY_ONE",
                    "is_advisory_only": True,
                    "signing_level": "L1_INTERNAL",
                    "resolver_type": "TARGET_WORKSPACE_ADMIN",
                },
            ],
        },
        pr_tpl["stages"][2],
    ]
    ok_pr = req_client.post(
        "/api/workflows/instances/",
        {
            "template_id": pr_tpl["id"],
            "title": "Đề xuất mua máy in mã vạch cho bưu cục",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "16000000",
            "custom_stages": valid_pr_stages,
            "submit_immediately": True,
        },
        format="json",
    )
    assert ok_pr.status_code == 201
    assert len(ok_pr.json()["rounds"][0]["stages"][1]["nodes"]) == 3


def test_workflow_directory_workspace_managers_filters_and_viewer_context(db):
    instance = Instance.objects.create(
        instance_name="Van Minh Directory Test",
        instance_id=uuid4().hex,
        current_version="1.0.0",
        last_checked_at=timezone.now(),
    )
    global_it_admin = make_user("itadmin", "Quản Trị Hệ Thống")
    InstanceAdmin.objects.create(instance=instance, user=global_it_admin, role=20)

    cfo = make_user("cfo_quy", "Lý Minh Châu")
    deputy_kt = make_user("dep_huong", "Đỗ Hải Sơn")
    staff_kt = make_user("staff_lan", "Phạm Thị Lan")

    ws_bgd = Workspace.objects.create(name="Ban Giám Đốc", slug="ban-giam-doc", owner=cfo)
    ws_kt = Workspace.objects.create(name="Phòng Tài chính - Kế toán", slug="ke-toan", owner=cfo)
    ws_cntt1 = Workspace.objects.create(name="Phòng Công nghệ thông tin", slug="cntt1", owner=global_it_admin)
    ws_huhu = Workspace.objects.create(name="huhu", slug="huhu", owner=global_it_admin)

    # Cross-add global IT admin as role=20 on ke-toan, plus real Finance managers
    WorkspaceMember.objects.create(
        workspace=ws_kt,
        member=global_it_admin,
        role=20,
        company_role="Quản trị hệ thống",
        is_active=True,
    )
    WorkspaceMember.objects.create(workspace=ws_kt, member=cfo, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_kt, member=deputy_kt, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_kt, member=staff_kt, role=15, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_bgd, member=cfo, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_cntt1, member=global_it_admin, role=20, is_active=True)
    WorkspaceMember.objects.create(workspace=ws_huhu, member=global_it_admin, role=20, is_active=True)

    div_vp = HrDivision.objects.create(code="VP_DIR", name="Khối Văn phòng")
    unit_kt = HrOrgUnit.objects.create(
        code="VP_PHONG_TAI_CHINH_KE_TOAN",
        name="Phòng Tài chính kế toán",
        division=div_vp,
        mapped_workspace=ws_kt,
        manager_user=deputy_kt,
    )
    unit_it = HrOrgUnit.objects.create(
        code="VP_PHONG_CONG_NGHE_THONG_TIN",
        name="Phòng Công nghệ thông tin",
        division=div_vp,
        mapped_workspace=ws_cntt1,
        manager_user=global_it_admin,
    )

    HrEmployeeProfile.objects.create(
        user=global_it_admin,
        employee_code="VM13433",
        full_name="Quản Trị Hệ Thống",
        full_name_unaccent="quan tri he thong",
        division=div_vp,
        org_unit=unit_it,
        primary_workspace=ws_cntt1,
        position_level_code="5A",
        position_level_name="Chuyên viên",
        level_order=9,
        is_management=False,
        job_title_name="Chuyên viên Công nghệ thông tin",
    )
    HrEmployeeProfile.objects.create(
        user=cfo,
        employee_code="VM11212",
        full_name="Lý Minh Châu",
        full_name_unaccent="ly minh chau",
        division=div_vp,
        org_unit=unit_kt,
        primary_workspace=ws_bgd,
        position_level_code="2A",
        position_level_name="Giám đốc khối",
        level_order=2,
        is_management=True,
        job_title_name="Giám đốc Tài chính",
    )
    HrEmployeeProfile.objects.create(
        user=deputy_kt,
        employee_code="VM10029",
        full_name="Đỗ Hải Sơn",
        full_name_unaccent="do hai son",
        division=div_vp,
        org_unit=unit_kt,
        primary_workspace=ws_kt,
        position_level_code="3B",
        position_level_name="Phó phòng",
        level_order=6,
        is_management=True,
        job_title_name="Phó phòng",
        direct_manager=cfo,
    )
    HrEmployeeProfile.objects.create(
        user=staff_kt,
        employee_code="VM2888",
        full_name="Phạm Thị Lan",
        full_name_unaccent="pham thi lan",
        division=div_vp,
        org_unit=unit_kt,
        primary_workspace=ws_kt,
        position_level_code="5B",
        position_level_name="Nhân viên",
        level_order=10,
        is_management=False,
        job_title_name="Kế toán thanh toán",
        direct_manager=deputy_kt,
    )

    resp = client_for(staff_kt).get("/api/workflows/directory/?workspace_slug=ke-toan&q=Giam+doc+Tai+chinh")
    assert resp.status_code == 200
    data = resp.json()

    # Viewer context fields
    assert data["my_primary_workspace_slug"] == "ke-toan"
    assert "ke-toan" in data["my_workspace_slugs"]
    assert data["my_direct_manager"]["id"] == str(deputy_kt.id)
    assert data["my_direct_manager"]["employee_code"] == "VM10029"

    # 1-person test workspace `huhu` hidden; `ke-toan` managers ordered by level_order without IT admin
    ws_slugs = [w["slug"] for w in data["workspaces"]]
    assert "huhu" not in ws_slugs
    kt_summary = next(w for w in data["workspaces"] if w["slug"] == "ke-toan")
    assert kt_summary["members_count"] == 3
    mgr_codes = [m["employee_code"] for m in kt_summary["managers"]]
    assert mgr_codes == ["VM11212", "VM10029"]

    # Filtered users by workspace_slug=ke-toan & accent-stripped q="Giam doc Tai chinh"
    assert len(data["users"]) == 1
    assert data["users"][0]["employee_code"] == "VM11212"
    assert data["users"][0]["is_management"] is True
    assert "ke-toan" in data["users"][0]["workspace_slugs"]
