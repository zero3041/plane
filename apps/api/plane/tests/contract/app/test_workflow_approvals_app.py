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

from plane.db.models import (
    ApprovalAuditLog,
    ApprovalInstance,
    ApprovalStageInstance,
    Issue,
    IssueActivity,
    Notification,
    Project,
    ProjectMember,
    State,
    User,
    UserSignatureProfile,
    Workspace,
    WorkspaceMember,
)
from plane.workflow.crypto import generate_totp_code, verify_audit_chain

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


def _get_template_by_code(user: User, code: str) -> dict:
    resp = client_for(user).get("/api/workflows/templates/")
    assert resp.status_code == 200
    for tpl in resp.json():
        if tpl["code"] == code:
            return tpl
    raise AssertionError(f"Template {code} not found")


def test_default_templates_seeded_and_custom_template_versioning(org_setup):
    admin_client = client_for(org_setup["dept_head"])
    resp = admin_client.get("/api/workflows/templates/")
    assert resp.status_code == 200
    templates = resp.json()
    codes = {t["code"] for t in templates}
    assert {"TO_TRINH_CNTT", "BIEN_BAN_NGHIEM_THU", "DE_NGHI_THANH_TOAN"}.issubset(codes)

    to_trinh = next(t for t in templates if t["code"] == "TO_TRINH_CNTT")
    assert len(to_trinh["stages"]) == 3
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
        {"stages": [to_trinh["stages"][0], to_trinh["stages"][2]]},
        format="json",
    )
    assert patched.status_code == 200
    assert patched.json()["latest_version_number"] == 2
    assert patched.json()["active_version_id"] != tpl_data["active_version_id"]


@pytest.mark.django_db(transaction=True)
def test_multi_department_issue_approval_flow_across_three_workspaces(org_setup):
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")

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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Kiểm tra chống ký mù",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "10000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()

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

    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {"template_id": tpl["id"], "title": "Đề án M&A", "submit_immediately": True},
        format="json",
    ).json()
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
    v1 = client_for(u1).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{council_tasks[str(u1.id)]}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap},
        format="json",
    ).json()
    assert v1["status"] == "PENDING"

    # Council vote 2 of 3 -> MAJORITY reached -> u3 task marked SUPERSEDED & instance APPROVED!
    v2 = client_for(u2).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{council_tasks[str(u2.id)]}/decide/",
        {"decision": "APPROVED", "expected_snapshot_hash": snap},
        format="json",
    ).json()
    assert v2["status"] == "APPROVED"
    u3_task = next(
        t for t in v2["rounds"][0]["stages"][0]["nodes"][1]["tasks"] if t["assigned_user"]["id"] == str(u3.id)
    )
    assert u3_task["decision"] == "SUPERSEDED"


def test_changes_requested_unlocks_issue_and_resubmit_computes_round_diff(org_setup):
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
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
    with patch("plane.app.views.issue.base.issue_activity.delay"), patch(
        "plane.app.views.issue.base.model_activity.delay"
    ), patch("plane.app.views.issue.base.issue_description_version_task.delay"):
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Nâng cấp đường truyền Leased Line",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "12000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()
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
    after_ret = client_for(org_setup["finance_head"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{fin_task_id}/decide/",
        {
            "decision": "RETURNED_PREV_STEP",
            "comment": "Đề nghị Trưởng bộ phận xác nhận lại mã trung tâm chi phí.",
            "expected_snapshot_hash": snap,
        },
        format="json",
    ).json()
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Làm rõ cấu hình Firewall",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "15000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()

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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Tích hợp cổng SSO đối tác",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "9000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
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
    tpl = client_for(org_setup["dept_head"]).post(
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
    ).json()

    # Instance 1: test NONE rejected, wrong PIN rejected, valid PIN succeeds
    inst1 = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {"template_id": tpl["id"], "title": "Quyết định bổ nhiệm", "submit_immediately": True},
        format="json",
    ).json()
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
    inst2 = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {"template_id": tpl["id"], "title": "Phê duyệt ngân sách khẩn", "submit_immediately": True},
        format="json",
    ).json()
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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Mua thiết bị hội nghị truyền hình",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "14000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()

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
    tpl = _get_template_by_code(org_setup["requester"], "TO_TRINH_CNTT")
    inst_json = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Kiểm định tính bất biến sổ cái kiểm toán",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "total_amount": "10000000",
            "submit_immediately": True,
        },
        format="json",
    ).json()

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

    detail_after_tamper = client_for(org_setup["requester"]).get(
        f"/api/workflows/instances/{inst_obj.id}/"
    ).json()
    assert detail_after_tamper["audit_chain_valid"] is False


def test_a4_voucher_and_public_qr_verification_endpoint(org_setup, api_client):
    tpl = _get_template_by_code(org_setup["requester"], "DE_NGHI_THANH_TOAN")
    inst = client_for(org_setup["requester"]).post(
        "/api/workflows/instances/",
        {
            "template_id": tpl["id"],
            "title": "Thanh toán đợt 1 Hợp đồng Bản quyền Cloud",
            "origin_workspace_slug": org_setup["ws_biz"].slug,
            "dntt_reference_number": "DNTT-2026-10-009",
            "total_amount": "32000000",
            "form_data": {
                "beneficiary_name": "Công ty TNHH Hạ Tầng Số Việt",
                "bank_account_info": "19038889999018 - Techcombank CN Hà Nội",
                "payment_method": "Chuyển khoản ngân hàng (UNC)",
            },
            "submit_immediately": True,
        },
        format="json",
    ).json()

    # Sign Stage 1 so voucher has at least 1 signature row
    s1_task_id = inst["rounds"][0]["stages"][0]["nodes"][0]["tasks"][0]["id"]
    client_for(org_setup["dept_head"]).post(
        f"/api/workflows/instances/{inst['id']}/tasks/{s1_task_id}/decide/",
        {
            "decision": "INITIALED",
            "comment": "Xác nhận khối lượng thanh toán",
            "expected_snapshot_hash": inst["latest_snapshot_sha256"],
        },
        format="json",
    )

    # Fetch A4 Voucher
    voucher_resp = client_for(org_setup["requester"]).get(f"/api/workflows/instances/{inst['id']}/voucher/")
    assert voucher_resp.status_code == 200
    voucher = voucher_resp.json()
    assert voucher["reference_code"] == inst["reference_code"]
    assert voucher["dntt_reference_number"] == "DNTT-2026-10-009"
    assert voucher["audit_chain_valid"] is True
    assert voucher["qr_svg"].startswith("<svg ")
    assert len(voucher["seal_hmac"]) == 64
    assert len(voucher["signatures"]) == 1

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
    assert len(pub_data["signatures"]) == 1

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
