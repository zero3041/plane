# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import json
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    DnttUploaderPermission,
    HrDivision,
    HrEmployeeProfile,
    HrOrgUnit,
    HrRegion,
    Issue,
    Profile,
    Project,
    ProjectMember,
    User,
    UserNotificationPreference,
    UserSignatureProfile,
    Workspace,
    WorkspaceMember,
)
from plane.hr.sync_service import (
    generate_temp_corporate_email,
    sanitize_employee_phones,
    split_vietnamese_full_name,
    strip_vietnamese_accents,
    sync_vmhrm_data,
)
from plane.license.models import Instance, InstanceAdmin
from plane.workflow.engine import resolve_department_workspace

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def client_for(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _build_sample_vmhrm_dataset() -> dict:
    div_bdh = str(uuid4())
    div_vp = str(uuid4())
    div_vthk = str(uuid4())

    reg_ht = str(uuid4())

    unit_bdh = str(uuid4())
    unit_vp_bgd = str(uuid4())
    unit_cntt = str(uuid4())
    unit_ketoan = str(uuid4())
    unit_nhansu = str(uuid4())
    unit_vthk_bgd = str(uuid4())
    unit_pv_ht = str(uuid4())

    pl_1a = str(uuid4())
    pl_2a = str(uuid4())
    pl_2b = str(uuid4())
    pl_3a = str(uuid4())
    pl_3b = str(uuid4())
    pl_5a = str(uuid4())

    jt_ceo = str(uuid4())
    jt_cfo = str(uuid4())
    jt_hrd = str(uuid4())
    jt_vthk_dir = str(uuid4())
    jt_deputy = str(uuid4())
    jt_head = str(uuid4())
    jt_it = str(uuid4())

    emp_ceo_id = str(uuid4())
    emp_cfo_id = str(uuid4())
    emp_hrd_id = str(uuid4())
    emp_kt_head_id = str(uuid4())
    emp_it_head_id = str(uuid4())
    emp_it_but_id = str(uuid4())
    emp_it_huynh_id = str(uuid4())
    emp_vthk_dir_id = str(uuid4())
    emp_pv_head_id = str(uuid4())

    return {
        "divisions": [
            {"id": div_vthk, "code": "VTHK", "name": "Vận tải hành khách", "description": "", "display_order": 1},
            {"id": div_vp, "code": "VP", "name": "Văn phòng", "description": "Khối Văn phòng", "display_order": 3},
            {"id": div_bdh, "code": "BDH", "name": "Ban Điều hành", "description": "", "display_order": 5},
        ],
        "regions": [
            {"id": reg_ht, "code": "KV_HT", "name": "Khu vực Hà Tĩnh", "description": ""},
        ],
        "position_levels": [
            {"id": pl_1a, "code": "1A", "name": "Tổng Giám đốc", "level_order": 1, "is_management": True},
            {"id": pl_2a, "code": "2A", "name": "Giám đốc khối", "level_order": 2, "is_management": True},
            {"id": pl_2b, "code": "2B", "name": "Giám đốc điều hành", "level_order": 3, "is_management": True},
            {"id": pl_3a, "code": "3A", "name": "Trưởng phòng", "level_order": 5, "is_management": True},
            {"id": pl_3b, "code": "3B", "name": "Phó phòng", "level_order": 6, "is_management": True},
            {
                "id": pl_5a,
                "code": "5A",
                "name": "Chuyên viên / Nhân viên bậc cao",
                "level_order": 9,
                "is_management": False,
            },
        ],
        "job_titles": [
            {"id": jt_ceo, "code": "JT_CEO", "name": "Tổng Giám Đốc"},
            {"id": jt_cfo, "code": "JT_CFO", "name": "Giám đốc Tài chính"},
            {"id": jt_hrd, "code": "JT_HRD", "name": "Giám đốc Nhân sự"},
            {"id": jt_vthk_dir, "code": "JT_VTHK", "name": "Giám đốc điều hành Vận tải"},
            {"id": jt_deputy, "code": "JT_DEP", "name": "Phó phòng"},
            {"id": jt_head, "code": "JT_HEAD", "name": "Trưởng phòng"},
            {"id": jt_it, "code": "JT_IT", "name": "Chuyên viên Công nghệ thông tin"},
        ],
        "organization_units": [
            {
                "id": unit_bdh,
                "division_id": div_bdh,
                "region_id": None,
                "parent_unit_id": None,
                "unit_type": "DEPARTMENT",
                "code": "BDH_BAN_GIAM_DOC",
                "name": "Ban Giám đốc",
                "manager_employee_id": emp_ceo_id,
                "display_order": 0,
            },
            {
                "id": unit_vp_bgd,
                "division_id": div_vp,
                "region_id": None,
                "parent_unit_id": unit_bdh,
                "unit_type": "DEPARTMENT",
                "code": "VP_BAN_GIAM_DOC",
                "name": "Ban Giám đốc Khối VP",
                "manager_employee_id": emp_cfo_id,
                "display_order": 1,
            },
            {
                "id": unit_cntt,
                "division_id": div_vp,
                "region_id": None,
                "parent_unit_id": unit_vp_bgd,
                "unit_type": "DEPARTMENT",
                "code": "VP_PHONG_CONG_NGHE_THONG_TIN",
                "name": "Phòng Công nghệ thông tin",
                "manager_employee_id": emp_it_head_id,
                "display_order": 2,
            },
            {
                "id": unit_ketoan,
                "division_id": div_vp,
                "region_id": None,
                "parent_unit_id": unit_vp_bgd,
                "unit_type": "DEPARTMENT",
                "code": "VP_PHONG_TAI_CHINH_KE_TOAN",
                "name": "Phòng Tài chính kế toán",
                "manager_employee_id": emp_kt_head_id,
                "display_order": 3,
            },
            {
                "id": unit_nhansu,
                "division_id": div_vp,
                "region_id": None,
                "parent_unit_id": unit_vp_bgd,
                "unit_type": "DEPARTMENT",
                "code": "VP_PHONG_NHAN_SU",
                "name": "Phòng Nhân sự",
                "manager_employee_id": emp_hrd_id,
                "display_order": 4,
            },
            {
                "id": unit_vthk_bgd,
                "division_id": div_vthk,
                "region_id": None,
                "parent_unit_id": unit_bdh,
                "unit_type": "DEPARTMENT",
                "code": "VTHK_BAN_GIAM_DOC",
                "name": "Ban Giám đốc Vận tải",
                "manager_employee_id": emp_vthk_dir_id,
                "display_order": 1,
            },
            {
                "id": unit_pv_ht,
                "division_id": div_vthk,
                "region_id": reg_ht,
                "parent_unit_id": unit_vthk_bgd,
                "unit_type": "OPERATION_SEGMENT",
                "code": "VTHK_PHONG_VE_HA_TINH_QUANG_TR",
                "name": "Phòng Vé Hà Tĩnh - Quảng Trị",
                "manager_employee_id": emp_pv_head_id,
                "display_order": 5,
            },
        ],
        "employees": [
            {
                "id": emp_ceo_id,
                "employee_code": "VM10001",
                "full_name": "Lâm Gia An",
                "date_of_birth": "1978-08-28",
                "gender": "MALE",
                "national_id": "180000001",
                "id_issue_date": "2021-05-01",
                "id_issue_place": "Cục CS QLHC",
                "origin_place": "Nghệ An",
                "permanent_address": "X. Sơn Thành, H. Yên Thành, Nghệ An",
                "education_level": "Đại học",
                "is_party_member": True,
                "phone": None,
                "raw_phone": "",
                "email": None,
                "unit_id": unit_bdh,
                "position_level_id": pl_1a,
                "job_title_id": jt_ceo,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE", "UNIT_ADMIN"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_cfo_id,
                "employee_code": "VM11212",
                "full_name": "Lý Minh Châu",
                "date_of_birth": "1985-04-12",
                "gender": "FEMALE",
                "national_id": "040185001212",
                "permanent_address": "TP. Vinh, Nghệ An",
                "education_level": "Thạc sĩ",
                "is_party_member": False,
                "phone": "0970000002",
                "raw_phone": "970000002",
                "email": None,
                "unit_id": unit_vp_bgd,
                "position_level_id": pl_2a,
                "job_title_id": jt_cfo,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE", "UNIT_ADMIN"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_hrd_id,
                "employee_code": "VM12061",
                "full_name": "Dương Ngọc Hà My",
                "gender": "FEMALE",
                "national_id": "040188002061",
                "permanent_address": "TP. Vinh, Nghệ An",
                "phone": None,
                "raw_phone": "980000003",
                "email": None,
                "unit_id": unit_vp_bgd,
                "position_level_id": pl_2a,
                "job_title_id": jt_hrd,
                "direct_manager_id": emp_ceo_id,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_kt_head_id,
                "employee_code": "VM10029",
                "full_name": "Đỗ Hải Sơn",
                "gender": "FEMALE",
                "national_id": "040186000029",
                "permanent_address": "Hưng Dũng, Vinh, Nghệ An",
                "phone": "0970000004",
                "raw_phone": "970000004",
                "email": None,
                "unit_id": unit_ketoan,
                "position_level_id": pl_3b,
                "job_title_id": jt_deputy,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_it_head_id,
                "employee_code": "VM12442",
                "full_name": "Vũ Anh Kiệt",
                "gender": "MALE",
                "national_id": "040098002442",
                "permanent_address": "TP. Vinh, Nghệ An",
                "phone": "0360000005",
                "raw_phone": "360000005",
                "email": None,
                "unit_id": unit_cntt,
                "position_level_id": pl_3b,
                "job_title_id": jt_deputy,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_it_but_id,
                "employee_code": "VM13433",
                "full_name": "Trần Bảo Khang",
                "gender": "MALE",
                "national_id": "040099003433",
                "permanent_address": "Nghệ An",
                "phone": "0860000006",
                "raw_phone": "860000006",
                "email": None,
                "unit_id": unit_cntt,
                "position_level_id": pl_5a,
                "job_title_id": jt_it,
                "direct_manager_id": emp_it_head_id,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": False,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_it_huynh_id,
                "employee_code": "VM12469",
                "full_name": "Lê Quốc Duy",
                "gender": "MALE",
                "national_id": "040097002469",
                "permanent_address": "Nghệ An",
                "phone": "0350000007",
                "raw_phone": "350000007",
                "email": None,
                "unit_id": unit_cntt,
                "position_level_id": pl_5a,
                "job_title_id": jt_it,
                "direct_manager_id": emp_it_head_id,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": False,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TNHH",
            },
            {
                "id": emp_vthk_dir_id,
                "employee_code": "VM11711",
                "full_name": "Phạm Thanh Sơn",
                "gender": "FEMALE",
                "national_id": "040182001711",
                "permanent_address": "Vinh, Nghệ An",
                "phone": "0970000008",
                "raw_phone": "970000008",
                "email": None,
                "unit_id": unit_vthk_bgd,
                "position_level_id": pl_2b,
                "job_title_id": jt_vthk_dir,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TM&DV",
            },
            {
                "id": emp_pv_head_id,
                "employee_code": "VM10592",
                "full_name": "Ngô Hoài Phúc",
                "gender": "FEMALE",
                "national_id": "042189000592",
                "permanent_address": "Hà Tĩnh",
                "phone": "09100000090320000010",
                "raw_phone": "0910000009/0320000010",
                "email": None,
                "unit_id": unit_pv_ht,
                "position_level_id": pl_3a,
                "job_title_id": jt_head,
                "direct_manager_id": None,
                "employment_type": "FULL_TIME",
                "employment_stage": "CHINH_THUC",
                "status": "ACTIVE",
                "is_unit_admin": True,
                "role_codes": ["EMPLOYEE"],
                "company_entity": "TM&DV",
            },
        ],
    }


def test_vietnamese_name_email_and_phone_sanitization_helpers():
    assert strip_vietnamese_accents("Lâm Gia An") == "lam gia an"
    assert strip_vietnamese_accents("Đặng Khắc Hùng") == "dang khac hung"

    first_name, last_name, display_name = split_vietnamese_full_name("  Lâm   Gia  An ")
    assert first_name == "An"
    assert last_name == "Lâm Gia"
    assert display_name == "Lâm Gia An"

    assert generate_temp_corporate_email("Lâm Gia An", "VM10001") == "anlg.vm10001@staff.example.invalid"
    assert generate_temp_corporate_email("Lý Minh Châu", "VM11212") == "chaulm.vm11212@staff.example.invalid"
    assert generate_temp_corporate_email("Dương Ngọc Hà My", "VM12061") == "mydnh.vm12061@staff.example.invalid"

    # Dual phone splitting (slash-delimited & 20-digit concatenated) and 9-digit leading-zero normalization
    assert sanitize_employee_phones("09100000090320000010", "0910000009/0320000010") == (
        "0910000009",
        "0320000010",
    )
    assert sanitize_employee_phones("09100000090320000010", "") == ("0910000009", "0320000010")
    assert sanitize_employee_phones(None, "910000011") == ("0910000011", "")
    assert sanitize_employee_phones(None, "") == ("", "")


def test_vmhrm_sync_links_existing_it_users_is_idempotent_and_builds_hierarchy(db, settings):
    instance = Instance.objects.create(
        instance_name="Van Minh QLDA",
        instance_id=uuid4().hex,
        current_version="1.0.0",
        last_checked_at=timezone.now(),
    )

    but_user = User.objects.create(
        email="vmhrm-fixture-1@example.test",
        username="existing_but_username",
        display_name="vmhrm-fixture-1",
        is_active=True,
        is_email_verified=True,
    )
    but_user.set_password("KeepButSecret!99")
    but_user.save()
    InstanceAdmin.objects.create(instance=instance, user=but_user, role=20)

    huynh_user = User.objects.create(
        email="vmhrm-fixture-2@example.test",
        username="existing_huynh_username",
        display_name="vmhrm-fixture-2",
        is_active=True,
        is_email_verified=True,
    )
    huynh_user.set_password("KeepHuynhSecret!88")
    huynh_user.save()

    duc_user = User.objects.create(
        email="vmhrm-fixture-3@example.test",
        username="existing_duc_username",
        display_name="vmhrm-fixture-3",
        is_active=True,
        is_email_verified=True,
    )
    duc_user.set_password("KeepDucSecret!77")
    duc_user.save()

    ws_cntt1 = Workspace.objects.create(name="CNTT", slug="cntt1", owner=but_user)
    ws_cntt = Workspace.objects.create(name="CNTT Legacy", slug="cntt", owner=but_user)
    proj_cpn = Project.objects.create(name="CPN", identifier="CPN", workspace=ws_cntt1, created_by=but_user)
    proj_cntt = Project.objects.create(name="CNTT", identifier="CNTT", workspace=ws_cntt, created_by=but_user)

    settings.VMHRM_SYNC_POLICY = json.dumps(
        {
            "existing_user_emails": {
                "VM13433": but_user.email,
                "VM12469": huynh_user.email,
                "VM12442": duc_user.email,
            },
            "workspace_owners": {"ban-giam-doc": "VM10001", "ke-toan": "VM11212"},
            "workspace_cross_admins": {"ban-giam-doc": ["VM11711"]},
            "global_admin_emails": [but_user.email],
            "dntt_uploader_codes": ["VM11212", "VM10029"],
        }
    )
    dataset = _build_sample_vmhrm_dataset()
    res1 = sync_vmhrm_data(dataset)

    assert res1["divisions_synced"] == 3
    assert res1["regions_synced"] == 1
    assert res1["org_units_synced"] == 7
    assert res1["employees_synced"] == 9
    assert res1["users_created"] == 6
    assert res1["users_updated"] == 3

    but_user.refresh_from_db()
    assert but_user.email == "vmhrm-fixture-1@example.test"
    assert but_user.username == "existing_but_username"
    assert but_user.first_name == "Khang"
    assert but_user.last_name == "Trần Bảo"
    assert but_user.display_name == "Trần Bảo Khang"
    assert but_user.mobile_number == "0860000006"
    assert but_user.check_password("KeepButSecret!99") is True
    assert but_user.hr_profile.employee_code == "VM13433"
    assert but_user.hr_profile.is_temp_email is False
    assert InstanceAdmin.objects.filter(user=but_user, role=20).exists()

    huynh_user.refresh_from_db()
    assert huynh_user.check_password("KeepHuynhSecret!88") is True
    assert huynh_user.first_name == "Duy"
    assert huynh_user.last_name == "Lê Quốc"
    assert huynh_user.hr_profile.is_temp_email is False

    duc_user.refresh_from_db()
    assert duc_user.check_password("KeepDucSecret!77") is True
    assert duc_user.first_name == "Kiệt"
    assert duc_user.last_name == "Vũ Anh"
    assert duc_user.hr_profile.is_temp_email is False

    for it_u in (but_user, huynh_user, duc_user):
        assert WorkspaceMember.objects.filter(workspace=ws_cntt, member=it_u, is_active=True).exists()
        assert ProjectMember.objects.filter(project=proj_cpn, member=it_u, is_active=True).exists()
        assert ProjectMember.objects.filter(project=proj_cntt, member=it_u, is_active=True).exists()

    ceo_hp = HrEmployeeProfile.objects.select_related("user").get(employee_code="VM10001")
    assert ceo_hp.user.email == "anlg.vm10001@staff.example.invalid"
    assert ceo_hp.is_temp_email is True
    assert not ceo_hp.user.has_usable_password()
    assert Profile.objects.get(user=ceo_hp.user).is_onboarded is True
    assert UserNotificationPreference.objects.filter(user=ceo_hp.user).exists()
    assert UserSignatureProfile.objects.get(user=ceo_hp.user).job_title == "Tổng Giám Đốc"

    kt_hp = HrEmployeeProfile.objects.get(employee_code="VM10029")
    cfo_hp = HrEmployeeProfile.objects.get(employee_code="VM11212")
    assert kt_hp.direct_manager_id == cfo_hp.user_id
    assert cfo_hp.direct_manager_id == ceo_hp.user_id
    assert ceo_hp.direct_manager_id is None

    pv_hp = HrEmployeeProfile.objects.get(employee_code="VM10592")
    assert pv_hp.phone == "0910000009"
    assert pv_hp.secondary_phone == "0320000010"

    assert WorkspaceMember.objects.filter(
        workspace__slug="ban-giam-doc",
        member__hr_profile__employee_code="VM11711",
        role=20,
    ).exists()
    assert WorkspaceMember.objects.filter(
        workspace__slug="ke-toan",
        member=cfo_hp.user,
        role=20,
    ).exists()
    assert DnttUploaderPermission.objects.filter(email="chaulm.vm11212@staff.example.invalid", is_active=True).exists()
    assert DnttUploaderPermission.objects.filter(email="sondh.vm10029@staff.example.invalid", is_active=True).exists()
    assert DnttUploaderPermission.objects.filter(email="vmhrm-fixture-1@example.test", is_active=True).exists()

    res2 = sync_vmhrm_data(dataset)
    assert res2["users_created"] == 0
    assert res2["workspace_memberships_created"] == 0
    assert HrDivision.objects.count() == 3
    assert HrRegion.objects.count() == 1
    assert HrOrgUnit.objects.count() == 7
    assert HrEmployeeProfile.objects.count() == 9
    but_user.refresh_from_db()
    assert but_user.check_password("KeepButSecret!99") is True


def test_non_instance_admin_blocked_from_hr_user_and_workspace_endpoints(db):
    instance = Instance.objects.create(
        instance_name="Van Minh QLDA",
        instance_id=uuid4().hex,
        current_version="1.0.0",
        last_checked_at=timezone.now(),
    )
    dataset = _build_sample_vmhrm_dataset()
    sync_vmhrm_data(dataset)

    ceo_user = HrEmployeeProfile.objects.get(employee_code="VM10001").user
    hr_dir_user = HrEmployeeProfile.objects.get(employee_code="VM12061").user
    kt_head_user = HrEmployeeProfile.objects.get(employee_code="VM10029").user

    # Public HR directory endpoints no longer exist for regular users
    assert client_for(ceo_user).get("/api/hr/overview/").status_code == 404
    assert client_for(ceo_user).get("/api/hr/employees/").status_code == 404

    # Even CEO / HR Director / Finance Head (workspace role=20, NOT InstanceAdmin) get is_instance_admin=False & 403
    for regular_user in (ceo_user, hr_dir_user, kt_head_user):
        access_resp = client_for(regular_user).get("/api/hr/access/")
        assert access_resp.status_code == 200
        assert access_resp.json() == {"is_instance_admin": False}

        assert client_for(regular_user).get("/api/hr/users/").status_code == 403
        assert (
            client_for(regular_user)
            .post("/api/hr/users/", {"full_name": "Người Dùng Thử"}, format="json")
            .status_code
            == 403
        )
        assert (
            client_for(regular_user)
            .patch(f"/api/hr/users/{ceo_user.id}/", {"job_title": "Test"}, format="json")
            .status_code
            == 403
        )
        assert (
            client_for(regular_user)
            .post("/api/hr/workspaces/", {"name": "Phòng Thử", "slug": "phong-thu"}, format="json")
            .status_code
            == 403
        )

    # Workflow approver directory & department alias resolution continue working normally
    dir_all = client_for(kt_head_user).get("/api/workflows/directory/").json()
    users_ordered = dir_all["users"]
    assert users_ordered[0]["email"] == "anlg.vm10001@staff.example.invalid"
    assert users_ordered[0]["job_title"] == "VM10001 · Tổng Giám Đốc"

    Workspace.objects.get_or_create(
        slug="hanh-chinh",
        defaults={"name": "Phòng Hành chính Tổng hợp", "owner": ceo_user},
    )
    Workspace.objects.get_or_create(slug="muahang", defaults={"name": "Phòng Mua hàng", "owner": ceo_user})
    Workspace.objects.get_or_create(slug="marketing", defaults={"name": "Phòng Marketing", "owner": ceo_user})
    Workspace.objects.get_or_create(slug="du-hoc", defaults={"name": "Trung tâm Du học Văn Minh", "owner": ceo_user})
    Workspace.objects.get_or_create(slug="tong-dai", defaults={"name": "Phòng Tổng đài & CSKH", "owner": ceo_user})
    Workspace.objects.get_or_create(
        slug="chuyen-phat-nhanh",
        defaults={"name": "Khối Chuyển phát Hàng hóa - CPN", "owner": ceo_user},
    )
    assert resolve_department_workspace("hcth").slug == "hanh-chinh"
    assert resolve_department_workspace("hr").slug == "nhan-su"
    assert resolve_department_workspace("cpn").slug == "chuyen-phat-nhanh"
    assert instance.pk is not None


def test_instance_admin_full_user_and_department_management_lifecycle(db, settings):
    instance = Instance.objects.create(
        instance_name="Van Minh QLDA",
        instance_id=uuid4().hex,
        current_version="1.0.0",
        last_checked_at=timezone.now(),
        is_setup_done=True,
    )

    admin_user = User.objects.create(
        email="vmhrm-fixture-1@example.test",
        username="admin_tong_but",
        display_name="Trần Bảo Khang",
        is_active=True,
        is_email_verified=True,
    )
    admin_user.set_password("AdminSecret!2026")
    admin_user.save()
    InstanceAdmin.objects.create(instance=instance, user=admin_user, role=20)
    settings.VMHRM_SYNC_POLICY = json.dumps(
        {
            "existing_user_emails": {"VM13433": admin_user.email},
            "workspace_owners": {"ke-toan": "VM11212"},
        }
    )

    dataset = _build_sample_vmhrm_dataset()
    sync_vmhrm_data(dataset)

    admin_client = client_for(admin_user)

    # 1. Access check for InstanceAdmin
    acc_resp = admin_client.get("/api/hr/access/")
    assert acc_resp.status_code == 200
    assert acc_resp.json() == {"is_instance_admin": True}

    # Also verify God Mode `admin-session-id` cookie authentication works seamlessly on /api/hr/...
    god_mode_client = APIClient()
    sign_in_resp = god_mode_client.post(
        "/api/instances/admins/sign-in/",
        {"email": "vmhrm-fixture-1@example.test", "password": "AdminSecret!2026"},
        HTTP_USER_AGENT="pytest-admin-browser",
    )
    assert sign_in_resp.status_code == 302
    assert settings.ADMIN_SESSION_COOKIE_NAME in god_mode_client.cookies
    god_acc = god_mode_client.get("/api/hr/access/", HTTP_REFERER="http://localhost:3011/god-mode/users/")
    assert god_acc.status_code == 200
    assert god_acc.json() == {"is_instance_admin": True}
    god_list = god_mode_client.get("/api/hr/users/", HTTP_REFERER="http://localhost:3011/god-mode/users/")
    assert god_list.status_code == 200
    assert god_list.json()["total_count"] == 9

    # 2. List, search (with Vietnamese accent-stripping on name & job_title), and filter synced VMHRM users
    list_resp = admin_client.get("/api/hr/users/")
    assert list_resp.status_code == 200
    body = list_resp.json()
    assert body["total_count"] == 9
    assert body["active_count"] == 9
    assert body["locked_count"] == 0
    assert body["page"] == 1
    assert body["per_page"] == 25
    assert body["total_pages"] == 1
    assert body["workspaces_count"] == len(body["departments"])
    assert body["workspaces_count"] >= 5

    first_user = body["results"][0]
    expected_user_keys = {
        "id",
        "employee_code",
        "display_name",
        "first_name",
        "last_name",
        "email",
        "is_temp_email",
        "phone",
        "job_title",
        "org_unit_name",
        "division_name",
        "company_entity",
        "position_level_code",
        "is_active",
        "is_instance_admin",
        "workspaces",
        "created_at",
    }
    assert set(first_user.keys()) == expected_user_keys
    assert first_user["employee_code"] == "VM10001"
    assert first_user["is_temp_email"] is True

    # Search by unaccented full name & unaccented job_title
    q_name = admin_client.get("/api/hr/users/?q=Lam+Gia+An").json()
    assert q_name["total_count"] == 1
    assert q_name["results"][0]["employee_code"] == "VM10001"

    q_title = admin_client.get("/api/hr/users/?q=Giam+doc+Tai+chinh").json()
    assert q_title["total_count"] == 1
    assert q_title["results"][0]["employee_code"] == "VM11212"

    # Filter by workspace_slug
    ws_kt_resp = admin_client.get("/api/hr/users/?workspace_slug=ke-toan").json()
    kt_codes = {u["employee_code"] for u in ws_kt_resp["results"]}
    assert "VM10029" in kt_codes
    assert "VM11212" in kt_codes

    # 3. Create new department workspace (`POST /api/hr/workspaces/`) + slug validations
    bad_restricted = admin_client.post(
        "/api/hr/workspaces/",
        {"name": "God Mode Fake", "slug": "god-mode"},
        format="json",
    )
    assert bad_restricted.status_code == 400

    bad_dup_ws = admin_client.post(
        "/api/hr/workspaces/",
        {"name": "Trùng Kế toán", "slug": "ke-toan"},
        format="json",
    )
    assert bad_dup_ws.status_code == 400

    bad_long_slug = admin_client.post(
        "/api/hr/workspaces/",
        {"name": "Slug Quá Dài", "slug": "a" * 49},
        format="json",
    )
    assert bad_long_slug.status_code == 400

    cfo_user = HrEmployeeProfile.objects.get(employee_code="VM11212").user
    create_ws_resp = admin_client.post(
        "/api/hr/workspaces/",
        {
            "name": "Phòng Pháp chế & Kiểm soát nội bộ",
            "slug": "phap-che",
            "owner_id": str(cfo_user.id),
        },
        format="json",
    )
    assert create_ws_resp.status_code == 201
    new_dept = create_ws_resp.json()
    assert set(new_dept.keys()) == {"id", "name", "slug", "members_count", "owner_name"}
    assert new_dept["name"] == "Phòng Pháp chế & Kiểm soát nội bộ"
    assert new_dept["slug"] == "phap-che"
    assert new_dept["owner_name"] == "Lý Minh Châu"
    # Both owner (VM11212) and request.user (admin_user) added as role=20, zero junk demo issues created
    assert new_dept["members_count"] == 2
    assert Issue.objects.filter(workspace_id=new_dept["id"]).count() == 0

    ws_cntt1 = Workspace.objects.get(slug="cntt1")

    # 4. Create new user with auto temp-email + department assignment (`POST /api/hr/users/`)
    create_user_resp = admin_client.post(
        "/api/hr/users/",
        {
            "full_name": "Đặng Quốc Bảo",
            "phone": "910000012",
            "job_title": "Chuyên viên Pháp chế",
            "workspace_memberships": [
                {"workspace_id": new_dept["id"], "role": 15},
                {"workspace_id": str(ws_cntt1.id), "role": 5},
            ],
        },
        format="json",
    )
    assert create_user_resp.status_code == 201
    created_u = create_user_resp.json()
    assert set(created_u.keys()) == expected_user_keys
    assert created_u["display_name"] == "Đặng Quốc Bảo"
    assert created_u["first_name"] == "Bảo"
    assert created_u["last_name"] == "Đặng Quốc"
    assert created_u["employee_code"] == "VM13434"
    assert created_u["email"] == "baodq.vm13434@staff.example.invalid"
    assert created_u["is_temp_email"] is True
    assert created_u["phone"] == "0910000012"
    assert created_u["job_title"] == "Chuyên viên Pháp chế"
    assert created_u["is_active"] is True
    assert len(created_u["workspaces"]) == 2

    db_created_user = User.objects.get(pk=created_u["id"])
    assert not db_created_user.has_usable_password()
    assert db_created_user.is_password_autoset is True
    assert db_created_user.is_email_verified is True
    assert db_created_user.user_timezone == "Asia/Ho_Chi_Minh"
    created_prof = Profile.objects.get(user=db_created_user)
    assert created_prof.is_onboarded is True
    assert all(created_prof.onboarding_step.values()) is True
    assert created_prof.language == "vi-VN"
    assert str(created_prof.last_workspace_id) == new_dept["id"]
    assert UserNotificationPreference.objects.filter(user=db_created_user).exists()
    assert UserSignatureProfile.objects.get(user=db_created_user).job_title == "Chuyên viên Pháp chế"

    # Duplicate email returns 400
    dup_email_resp = admin_client.post(
        "/api/hr/users/",
        {"full_name": "Trùng Email", "email": "baodq.vm13434@staff.example.invalid"},
        format="json",
    )
    assert dup_email_resp.status_code == 400

    # Unaccented search finds manually created user too
    q_manual = admin_client.get("/api/hr/users/?q=Dang+Quoc+Bao").json()
    assert q_manual["total_count"] == 1
    assert q_manual["results"][0]["id"] == created_u["id"]

    # 5. Update user (`PATCH /api/hr/users/<id>/`): department/role/password/email/lock status + cannot lock self
    self_lock_resp = admin_client.patch(
        f"/api/hr/users/{admin_user.id}/",
        {"is_active": False},
        format="json",
    )
    assert self_lock_resp.status_code == 400
    admin_user.refresh_from_db()
    assert admin_user.is_active is True

    patch_resp = admin_client.patch(
        f"/api/hr/users/{created_u['id']}/",
        {
            "full_name": "Đặng Quốc Bảo Mới",
            "email": "bao.dang@vanminh.vn",
            "new_password": "NewStrongPassword!2026",
            "job_title": "Trưởng phòng Pháp chế",
            "is_active": False,
            "workspace_memberships": [
                {"workspace_id": new_dept["id"], "role": 20},
            ],
        },
        format="json",
    )
    assert patch_resp.status_code == 200
    patched_u = patch_resp.json()
    assert patched_u["display_name"] == "Đặng Quốc Bảo Mới"
    assert patched_u["email"] == "bao.dang@vanminh.vn"
    assert patched_u["is_temp_email"] is False
    assert patched_u["job_title"] == "Trưởng phòng Pháp chế"
    assert patched_u["is_active"] is False
    assert len(patched_u["workspaces"]) == 1
    assert patched_u["workspaces"][0]["workspace_slug"] == "phap-che"
    assert patched_u["workspaces"][0]["role"] == 20

    db_created_user.refresh_from_db()
    assert db_created_user.check_password("NewStrongPassword!2026") is True
    assert db_created_user.is_active is False
    assert UserSignatureProfile.objects.get(user=db_created_user).job_title == "Trưởng phòng Pháp chế"
    assert Profile.objects.get(user=db_created_user).role == "Trưởng phòng Pháp chế"

    # Locked filter shows the locked user while active_count & locked_count remain accurate
    locked_list = admin_client.get("/api/hr/users/?status=locked").json()
    assert locked_list["total_count"] == 1
    assert locked_list["locked_count"] == 1
    assert locked_list["active_count"] == 9
    assert locked_list["results"][0]["id"] == created_u["id"]

    # Also test updating a VMHRM-synced user syncs HrEmployeeProfile fields & re-activating workspace membership
    kt_user = HrEmployeeProfile.objects.get(employee_code="VM10029").user
    patch_vmhrm = admin_client.patch(
        f"/api/hr/users/{kt_user.id}/",
        {
            "job_title": "Kế toán trưởng",
            "phone": "0980000013",
        },
        format="json",
    )
    assert patch_vmhrm.status_code == 200
    assert patch_vmhrm.json()["job_title"] == "Kế toán trưởng"
    kt_hp = HrEmployeeProfile.objects.get(user=kt_user)
    assert kt_hp.job_title_name == "Kế toán trưởng"
    assert kt_hp.phone == "0980000013"
