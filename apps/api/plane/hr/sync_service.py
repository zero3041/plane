# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import json
import re
import unicodedata
import uuid
from dataclasses import dataclass, field
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_date

from plane.db.models import (
    DnttUploaderPermission,
    HrDivision,
    HrEmployeeProfile,
    HrOrgUnit,
    HrRegion,
    Profile,
    Project,
    ProjectMember,
    User,
    UserNotificationPreference,
    UserSignatureProfile,
    Workspace,
    WorkspaceMember,
)

CORPORATE_TEMP_EMAIL_DOMAIN = settings.VMHRM_TEMP_EMAIL_DOMAIN


@dataclass(frozen=True)
class DepartmentWorkspaceSpec:
    slug: str
    name: str
    unit_codes: tuple[str, ...]
    preserve_existing_owner: bool = False
    cross_admin_unit_codes: tuple[str, ...] = field(default_factory=tuple)
    cross_member_unit_codes: tuple[str, ...] = field(default_factory=tuple)


DEPARTMENT_WORKSPACE_SPECS: tuple[DepartmentWorkspaceSpec, ...] = (
    DepartmentWorkspaceSpec(
        slug="ban-giam-doc",
        name="Ban Giám Đốc",
        unit_codes=(
            "BDH_BAN_GIAM_DOC",
            "VP_BAN_GIAM_DOC",
            "VTHK_BAN_TRO_LY",
            "CPHH_BAN_TRO_LY",
            "DUHOC_BAN_TRO_LY",
        ),
        cross_admin_unit_codes=(
            "VTHK_BAN_GIAM_DOC",
            "CPHH_BAN_GIAM_DOC",
            "DUHOC_BAN_GIAM_DOC",
        ),
    ),
    DepartmentWorkspaceSpec(
        slug="cntt1",
        name="Phòng Công nghệ thông tin",
        preserve_existing_owner=True,
        unit_codes=("VP_PHONG_CONG_NGHE_THONG_TIN",),
    ),
    DepartmentWorkspaceSpec(
        slug="ke-toan",
        name="Phòng Tài chính - Kế toán",
        unit_codes=("VP_PHONG_TAI_CHINH_KE_TOAN",),
    ),
    DepartmentWorkspaceSpec(
        slug="nhan-su",
        name="Phòng Nhân sự",
        unit_codes=("VP_PHONG_NHAN_SU", "VP_CONG_DOAN"),
    ),
    DepartmentWorkspaceSpec(
        slug="hanh-chinh",
        name="Phòng Hành chính Tổng hợp",
        unit_codes=("VP_PHONG_HANH_CHINH_TONG_HOP",),
    ),
    DepartmentWorkspaceSpec(
        slug="muahang",
        name="Phòng Mua hàng",
        preserve_existing_owner=True,
        unit_codes=("VP_PHONG_MUA_HANG",),
    ),
    DepartmentWorkspaceSpec(
        slug="marketing",
        name="Phòng Marketing",
        unit_codes=("VP_PHONG_MARKETING",),
    ),
    DepartmentWorkspaceSpec(
        slug="du-hoc",
        name="Trung tâm Du học Văn Minh",
        unit_codes=(
            "DUHOC_BAN_GIAM_DOC",
            "DUHOC_PHONG_DAO_TAO_HOP_TAC_QU",
            "DUHOC_PHONG_TU_VAN_TUYEN_SINH",
        ),
        cross_member_unit_codes=("DUHOC_BAN_TRO_LY",),
    ),
    DepartmentWorkspaceSpec(
        slug="van-tai",
        name="Phòng Vận tải & Điều độ",
        unit_codes=(
            "VTHK_BAN_GIAM_DOC",
            "VTHK_PHONG_VAN_TAI",
            "VTHK_PHONG_DIEU_DO",
        ),
        cross_member_unit_codes=("VTHK_BAN_TRO_LY",),
    ),
    DepartmentWorkspaceSpec(
        slug="tong-dai",
        name="Phòng Tổng đài & CSKH",
        unit_codes=("VTHK_PHONG_TONG_DAI",),
    ),
    DepartmentWorkspaceSpec(
        slug="he-thong-phong-ve",
        name="Hệ thống Phòng Vé Khu vực",
        unit_codes=(
            "VTHK_PHONG_VE_BAC_NGHE_AN",
            "VTHK_PHONG_VE_DA_NANG",
            "VTHK_PHONG_VE_HA_NOI",
            "VTHK_PHONG_VE_HA_TINH",
            "VTHK_PHONG_VE_HA_TINH_QUANG_TR",
            "VTHK_PHONG_VE_QUANG_BINH",
            "VTHK_PHONG_VE_VINH",
        ),
    ),
    DepartmentWorkspaceSpec(
        slug="chuyen-phat-nhanh",
        name="Khối Chuyển phát Hàng hóa - CPN",
        unit_codes=(
            "CPHH_BAN_GIAM_DOC",
            "CPHH_PHONG_HANG_BAC_NGHE_AN",
            "CPHH_PHONG_HANG_DA_NANG",
            "CPHH_PHONG_HANG_HA_NOI",
            "CPHH_PHONG_HANG_HA_TINH",
            "CPHH_PHONG_HANG_QUANG_BINH",
            "CPHH_PHONG_HANG_THANH_HOA",
            "CPHH_PHONG_HANG_VINH",
        ),
        cross_member_unit_codes=("CPHH_BAN_TRO_LY",),
    ),
)

@dataclass(frozen=True)
class VmhrmSyncPolicy:
    existing_user_emails: dict[str, str] = field(default_factory=dict)
    workspace_owners: dict[str, str] = field(default_factory=dict)
    workspace_cross_admins: dict[str, tuple[str, ...]] = field(default_factory=dict)
    global_admin_emails: tuple[str, ...] = ()
    dntt_uploader_codes: tuple[str, ...] = ()


@lru_cache(maxsize=4)
def _parse_sync_policy(raw_policy: str) -> VmhrmSyncPolicy:
    def require_text(value):
        if not isinstance(value, str) or not value.strip():
            raise ValueError("expected a non-empty string")
        return value.strip()

    def employee_code(value):
        return require_text(value).upper()

    def email_address(value):
        result = require_text(value).lower()
        validate_email(result)
        return result

    def values_tuple(value, parse):
        if not isinstance(value, list):
            raise ValueError("expected an array")
        return tuple(parse(item) for item in value)

    def value_map(value, parse_key, parse_value):
        if not isinstance(value, dict):
            raise ValueError("expected an object")
        return {parse_key(key): parse_value(item) for key, item in value.items()}

    try:
        data = json.loads(raw_policy)
        if not isinstance(data, dict):
            raise ValueError("expected an object")
        fields = {
            "existing_user_emails",
            "workspace_owners",
            "workspace_cross_admins",
            "global_admin_emails",
            "dntt_uploader_codes",
        }
        if set(data) - fields:
            raise ValueError("unknown policy field")
        return VmhrmSyncPolicy(
            existing_user_emails=value_map(data.get("existing_user_emails", {}), employee_code, email_address),
            workspace_owners=value_map(data.get("workspace_owners", {}), require_text, employee_code),
            workspace_cross_admins=value_map(
                data.get("workspace_cross_admins", {}), require_text, lambda items: values_tuple(items, employee_code)
            ),
            global_admin_emails=values_tuple(data.get("global_admin_emails", []), email_address),
            dntt_uploader_codes=values_tuple(data.get("dntt_uploader_codes", []), employee_code),
        )
    except (TypeError, ValueError, ValidationError):
        raise ImproperlyConfigured("VMHRM_SYNC_POLICY must contain a valid VMHRM provisioning policy.") from None


def vmhrm_global_admin_emails() -> tuple[str, ...]:
    return _parse_sync_policy(settings.VMHRM_SYNC_POLICY).global_admin_emails


def strip_vietnamese_accents(text: str | None) -> str:
    """Replace đ/Đ, strip Unicode NFKD combining marks, and normalize to ASCII lowercase alphanumeric words."""
    if not text:
        return ""
    replaced = str(text).replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFKD", replaced)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[^a-zA-Z0-9]+", " ", stripped).strip().lower()


def split_vietnamese_full_name(full_name: str) -> tuple[str, str, str]:
    """
    Split a Vietnamese full name into (first_name, last_name, display_name).
    Example: "Lâm Gia An" -> ("An", "Lâm Gia", "Lâm Gia An").
    """
    parts = [p for p in str(full_name or "").strip().split() if p]
    if not parts:
        return ("", "", "")
    display_name = " ".join(parts)
    if len(parts) == 1:
        return (parts[0], "", display_name)
    return (parts[-1], " ".join(parts[:-1]), display_name)


def generate_temp_corporate_email(full_name: str, employee_code: str) -> str:
    """
    Generate unique Vietnamese corporate temp email:
    <given_unaccent><family_middle_initials>.<employee_code_lower>@<configured-domain>
    """
    tokens = [re.sub(r"[^a-z0-9]", "", t) for t in strip_vietnamese_accents(full_name).split() if t]
    tokens = [t for t in tokens if t]
    code_clean = re.sub(r"[^a-z0-9]", "", str(employee_code or "").lower())
    if not tokens:
        prefix = "nv"
    elif len(tokens) == 1:
        prefix = tokens[0]
    else:
        given = tokens[-1]
        initials = "".join(t[0] for t in tokens[:-1] if t)
        prefix = f"{given}{initials}"
    return f"{prefix}.{code_clean}@{CORPORATE_TEMP_EMAIL_DOMAIN}"


def _normalize_single_vn_phone(raw_val: str | None) -> str:
    if not raw_val:
        return ""
    digits = re.sub(r"\D", "", str(raw_val))
    if not digits:
        return ""
    if digits.startswith("84") and len(digits) == 11:
        digits = f"0{digits[2:]}"
    elif len(digits) == 9 and not digits.startswith("0"):
        digits = f"0{digits}"
    return digits[:32]


def sanitize_employee_phones(phone: str | None, raw_phone: str | None = None) -> tuple[str, str]:
    """
    Sanitize and split employee phone numbers into (primary_phone, secondary_phone).
    - Prefers `raw_phone` from CSV when `phone` in DB was nulled or concatenated.
    - Splits `/` (or `;`, `,`, `|`) separated numbers and 20-digit concatenated mobile pairs.
    - Restores missing leading `0` on 9-digit Vietnamese mobile numbers.
    """
    raw_clean = str(raw_phone or "").strip()
    db_clean = str(phone or "").strip()

    # Prefer raw_phone when available; fall back to phone when raw_phone is empty
    source = raw_clean if raw_clean else db_clean
    if not source:
        return ("", "")

    # Check explicit delimiters first.
    for candidate in (raw_clean, db_clean):
        if candidate and re.search(r"[\/;,|]", candidate):
            parts = [_normalize_single_vn_phone(p) for p in re.split(r"[\/;,|]+", candidate)]
            parts = [p for p in parts if p]
            if len(parts) >= 2:
                return (parts[0], parts[1])
            if len(parts) == 1:
                return (parts[0], "")

    digits = re.sub(r"\D", "", source)
    if not digits and db_clean:
        digits = re.sub(r"\D", "", db_clean)
    if not digits:
        return ("", "")

    # Handle a 20-digit concatenated pair.
    if len(digits) == 20 and digits[0] == "0" and digits[10] == "0":
        return (digits[:10], digits[10:20])
    if len(digits) == 19 and digits[0] != "0" and digits[9] == "0":
        return (f"0{digits[:9]}", digits[9:19])
    if len(digits) == 18 and digits[0] != "0":
        return (f"0{digits[:9]}", f"0{digits[9:18]}")

    return (_normalize_single_vn_phone(digits), "")


def _parse_optional_uuid(val: Any) -> uuid.UUID | None:
    if not val:
        return None
    if isinstance(val, uuid.UUID):
        return val
    try:
        return uuid.UUID(str(val))
    except (ValueError, TypeError):
        return None


def _parse_optional_date(val: Any) -> date | None:
    if not val:
        return None
    if isinstance(val, date):
        return val
    return parse_date(str(val).strip())


def _full_onboarding_step() -> dict[str, bool]:
    return {
        "profile_complete": True,
        "workspace_create": True,
        "workspace_invite": True,
        "workspace_join": True,
    }


def _full_mobile_onboarding_step() -> dict[str, bool]:
    return {
        "profile_complete": True,
        "workspace_create": True,
        "workspace_join": True,
    }


def _resolve_unit_to_spec_map() -> dict[str, DepartmentWorkspaceSpec]:
    mapping: dict[str, DepartmentWorkspaceSpec] = {}
    for spec in DEPARTMENT_WORKSPACE_SPECS:
        for unit_code in spec.unit_codes:
            mapping[unit_code] = spec
    return mapping


def sync_vmhrm_data(data: dict[str, Any]) -> dict[str, Any]:
    """
    Idempotently synchronize VMHRM HR master data into Plane,
    including 12 department Workspaces, memberships, reporting hierarchy, profiles,
    signature titles, IT project memberships, and DNTT uploader permissions.
    """
    now = timezone.now()
    policy = _parse_sync_policy(settings.VMHRM_SYNC_POLICY)

    raw_divisions = data.get("divisions") or []
    raw_regions = data.get("regions") or []
    raw_units = data.get("organization_units") or []
    raw_levels = data.get("position_levels") or []
    raw_titles = data.get("job_titles") or []
    raw_employees = data.get("employees") or []

    level_by_id = {str(item["id"]): item for item in raw_levels if item.get("id")}
    title_by_id = {str(item["id"]): item for item in raw_titles if item.get("id")}
    unit_to_ws_spec = _resolve_unit_to_spec_map()

    with transaction.atomic():
        # 1. Sync HrDivision
        existing_divs_by_code = {d.code: d for d in HrDivision.all_objects.all()}
        existing_divs_by_vmhrm = {str(d.vmhrm_id): d for d in existing_divs_by_code.values() if d.vmhrm_id}
        div_by_vmhrm_id: dict[str, HrDivision] = {}
        div_by_code: dict[str, HrDivision] = {}

        for item in raw_divisions:
            vm_id = _parse_optional_uuid(item.get("id"))
            code = str(item["code"]).strip()
            div_obj = (existing_divs_by_vmhrm.get(str(vm_id)) if vm_id else None) or existing_divs_by_code.get(code)
            if div_obj is None:
                div_obj = HrDivision.objects.create(
                    vmhrm_id=vm_id,
                    code=code,
                    name=str(item.get("name") or code).strip()[:150],
                    description=str(item.get("description") or "").strip(),
                    display_order=int(item.get("display_order") or 0),
                )
            else:
                div_obj.vmhrm_id = vm_id
                div_obj.code = code
                div_obj.name = str(item.get("name") or code).strip()[:150]
                div_obj.description = str(item.get("description") or "").strip()
                div_obj.display_order = int(item.get("display_order") or 0)
                div_obj.deleted_at = None
                div_obj.save()
            if vm_id:
                div_by_vmhrm_id[str(vm_id)] = div_obj
            div_by_code[code] = div_obj

        # 2. Sync HrRegion
        existing_regs_by_code = {r.code: r for r in HrRegion.all_objects.all()}
        existing_regs_by_vmhrm = {str(r.vmhrm_id): r for r in existing_regs_by_code.values() if r.vmhrm_id}
        reg_by_vmhrm_id: dict[str, HrRegion] = {}
        reg_by_code: dict[str, HrRegion] = {}

        for item in raw_regions:
            vm_id = _parse_optional_uuid(item.get("id"))
            code = str(item["code"]).strip()
            reg_obj = (existing_regs_by_vmhrm.get(str(vm_id)) if vm_id else None) or existing_regs_by_code.get(code)
            if reg_obj is None:
                reg_obj = HrRegion.objects.create(
                    vmhrm_id=vm_id,
                    code=code,
                    name=str(item.get("name") or code).strip()[:150],
                    description=str(item.get("description") or "").strip(),
                )
            else:
                reg_obj.vmhrm_id = vm_id
                reg_obj.code = code
                reg_obj.name = str(item.get("name") or code).strip()[:150]
                reg_obj.description = str(item.get("description") or "").strip()
                reg_obj.deleted_at = None
                reg_obj.save()
            if vm_id:
                reg_by_vmhrm_id[str(vm_id)] = reg_obj
            reg_by_code[code] = reg_obj

        # 3. Sync HrOrgUnit (Pass 1: base fields; Pass 2: parent_unit)
        existing_units_by_code = {u.code: u for u in HrOrgUnit.all_objects.all()}
        existing_units_by_vmhrm = {str(u.vmhrm_id): u for u in existing_units_by_code.values() if u.vmhrm_id}
        unit_by_vmhrm_id: dict[str, HrOrgUnit] = {}
        unit_by_code: dict[str, HrOrgUnit] = {}

        for item in raw_units:
            vm_id = _parse_optional_uuid(item.get("id"))
            code = str(item["code"]).strip()
            div_obj = div_by_vmhrm_id.get(str(item.get("division_id"))) or div_by_code.get(
                str(item.get("division_code") or "")
            )
            if div_obj is None:
                raise ValueError(f"Division not found for org unit {code}")
            reg_obj = (
                reg_by_vmhrm_id.get(str(item.get("region_id")))
                if item.get("region_id")
                else reg_by_code.get(str(item.get("region_code") or ""))
            )
            unit_obj = (existing_units_by_vmhrm.get(str(vm_id)) if vm_id else None) or existing_units_by_code.get(code)
            if unit_obj is None:
                unit_obj = HrOrgUnit.objects.create(
                    vmhrm_id=vm_id,
                    code=code,
                    name=str(item.get("name") or code).strip()[:150],
                    description=str(item.get("description") or "").strip(),
                    unit_type=str(item.get("unit_type") or "DEPARTMENT").strip()[:32],
                    division=div_obj,
                    region=reg_obj,
                    hotline=str(item.get("hotline") or "").strip()[:32],
                    display_order=int(item.get("display_order") or 0),
                )
            else:
                unit_obj.vmhrm_id = vm_id
                unit_obj.code = code
                unit_obj.name = str(item.get("name") or code).strip()[:150]
                unit_obj.description = str(item.get("description") or "").strip()
                unit_obj.unit_type = str(item.get("unit_type") or "DEPARTMENT").strip()[:32]
                unit_obj.division = div_obj
                unit_obj.region = reg_obj
                unit_obj.hotline = str(item.get("hotline") or "").strip()[:32]
                unit_obj.display_order = int(item.get("display_order") or 0)
                unit_obj.deleted_at = None
                unit_obj.save()
            if vm_id:
                unit_by_vmhrm_id[str(vm_id)] = unit_obj
            unit_by_code[code] = unit_obj

        units_parent_dirty: list[HrOrgUnit] = []
        for item in raw_units:
            code = str(item["code"]).strip()
            unit_obj = unit_by_code[code]
            parent_vm_id = item.get("parent_unit_id")
            parent_obj = unit_by_vmhrm_id.get(str(parent_vm_id)) if parent_vm_id else None
            if unit_obj.parent_unit_id != (parent_obj.id if parent_obj else None):
                unit_obj.parent_unit = parent_obj
                unit_obj.updated_at = now
                units_parent_dirty.append(unit_obj)
        if units_parent_dirty:
            HrOrgUnit.objects.bulk_update(units_parent_dirty, ["parent_unit", "updated_at"], batch_size=200)

        # 4. Sync Users for all employees (batched)
        all_users = list(User.objects.all())
        users_by_email: dict[str, User] = {
            (u.email or "").strip().lower(): u for u in all_users if u.email
        }
        existing_hr_profiles = list(HrEmployeeProfile.all_objects.select_related("user").all())
        hr_by_code: dict[str, HrEmployeeProfile] = {hp.employee_code.upper(): hp for hp in existing_hr_profiles}
        hr_by_vmhrm: dict[str, HrEmployeeProfile] = {
            str(hp.vmhrm_id): hp for hp in existing_hr_profiles if hp.vmhrm_id
        }

        users_to_create: list[User] = []
        users_to_update: list[User] = []
        updated_user_ids: set[uuid.UUID] = set()

        emp_user_by_code: dict[str, User] = {}
        emp_user_by_vmhrm_id: dict[str, User] = {}
        emp_is_temp_email_by_code: dict[str, bool] = {}
        emp_phones_by_code: dict[str, tuple[str, str]] = {}

        for emp in raw_employees:
            code = str(emp["employee_code"]).strip().upper()
            vm_emp_id = _parse_optional_uuid(emp.get("id"))
            full_name = str(emp.get("full_name") or "").strip()
            first_name, last_name, display_name = split_vietnamese_full_name(full_name)
            primary_phone, secondary_phone = sanitize_employee_phones(emp.get("phone"), emp.get("raw_phone"))
            emp_phones_by_code[code] = (primary_phone, secondary_phone)

            mapped_it_email = policy.existing_user_emails.get(code)
            existing_it_user = users_by_email.get(mapped_it_email.lower()) if mapped_it_email else None

            existing_hr = (hr_by_vmhrm.get(str(vm_emp_id)) if vm_emp_id else None) or hr_by_code.get(code)

            user_obj: User | None = None
            is_temp_email = True

            if existing_it_user is not None:
                # Link existing IT account without altering email, username, password, or InstanceAdmin
                user_obj = existing_it_user
                is_temp_email = False
                user_obj.first_name = first_name
                user_obj.last_name = last_name
                user_obj.display_name = display_name
                if primary_phone:
                    user_obj.mobile_number = primary_phone
                user_obj.is_active = True
                user_obj.updated_at = now
                if user_obj.id not in updated_user_ids:
                    users_to_update.append(user_obj)
                    updated_user_ids.add(user_obj.id)
            else:
                raw_real_email = str(emp.get("email") or "").strip().lower()
                if raw_real_email and not raw_real_email.endswith(f"@{CORPORATE_TEMP_EMAIL_DOMAIN}"):
                    target_email = raw_real_email
                    is_temp_email = False
                else:
                    target_email = generate_temp_corporate_email(full_name, code)
                    is_temp_email = True

                if existing_hr is not None and existing_hr.user is not None:
                    user_obj = existing_hr.user
                    # Only update email if this account was using a temp email or has none
                    if not user_obj.email or user_obj.email.endswith(f"@{CORPORATE_TEMP_EMAIL_DOMAIN}"):
                        old_email = (user_obj.email or "").lower()
                        user_obj.email = target_email
                        is_temp_email = True
                        if old_email in users_by_email and users_by_email[old_email].id == user_obj.id:
                            del users_by_email[old_email]
                        users_by_email[target_email] = user_obj
                    else:
                        is_temp_email = False
                    user_obj.first_name = first_name
                    user_obj.last_name = last_name
                    user_obj.display_name = display_name
                    if primary_phone:
                        user_obj.mobile_number = primary_phone
                    user_obj.is_active = True
                    user_obj.updated_at = now
                    if user_obj.id not in updated_user_ids:
                        users_to_update.append(user_obj)
                        updated_user_ids.add(user_obj.id)
                elif target_email in users_by_email:
                    user_obj = users_by_email[target_email]
                    user_obj.first_name = first_name
                    user_obj.last_name = last_name
                    user_obj.display_name = display_name
                    if primary_phone:
                        user_obj.mobile_number = primary_phone
                    user_obj.is_active = True
                    user_obj.updated_at = now
                    if user_obj.id not in updated_user_ids:
                        users_to_update.append(user_obj)
                        updated_user_ids.add(user_obj.id)
                else:
                    user_obj = User(
                        id=uuid.uuid4(),
                        username=uuid.uuid4().hex,
                        email=target_email,
                        password=make_password(None),
                        display_name=display_name,
                        first_name=first_name,
                        last_name=last_name,
                        mobile_number=primary_phone or None,
                        is_active=True,
                        is_email_verified=True,
                        is_email_valid=True,
                        is_password_autoset=True,
                        user_timezone="Asia/Ho_Chi_Minh",
                        last_active=now,
                    )
                    users_to_create.append(user_obj)
                    users_by_email[target_email] = user_obj

            emp_user_by_code[code] = user_obj
            if vm_emp_id:
                emp_user_by_vmhrm_id[str(vm_emp_id)] = user_obj
            emp_is_temp_email_by_code[code] = is_temp_email

        if users_to_create:
            User.objects.bulk_create(users_to_create, batch_size=500)
        if users_to_update:
            User.objects.bulk_update(
                users_to_update,
                ["email", "first_name", "last_name", "display_name", "mobile_number", "is_active", "updated_at"],
                batch_size=500,
            )

        # 5. Update HrOrgUnit.manager_user now that all employee Users exist
        units_mgr_dirty: list[HrOrgUnit] = []
        for item in raw_units:
            code = str(item["code"]).strip()
            unit_obj = unit_by_code[code]
            mgr_vm_id = item.get("manager_employee_id")
            mgr_user = emp_user_by_vmhrm_id.get(str(mgr_vm_id)) if mgr_vm_id else None
            if unit_obj.manager_user_id != (mgr_user.id if mgr_user else None):
                unit_obj.manager_user = mgr_user
                unit_obj.updated_at = now
                units_mgr_dirty.append(unit_obj)
        if units_mgr_dirty:
            HrOrgUnit.objects.bulk_update(units_mgr_dirty, ["manager_user", "updated_at"], batch_size=200)

        # 6. Sync 12 Department Workspaces & map all 34 HrOrgUnits
        existing_workspaces = {
            ws.slug: ws for ws in Workspace.objects.filter(deleted_at__isnull=True)
        }
        fallback_owner = (
            User.objects.filter(is_active=True, is_bot=False, is_superuser=True).order_by("id").first()
        )
        ws_by_slug: dict[str, Workspace] = {}
        units_ws_dirty: list[HrOrgUnit] = []

        for spec in DEPARTMENT_WORKSPACE_SPECS:
            matched_units = [unit_by_code[uc] for uc in spec.unit_codes if uc in unit_by_code]
            existing_ws = existing_workspaces.get(spec.slug)
            if not matched_units and existing_ws is None:
                continue

            preferred_owner = emp_user_by_code.get(policy.workspace_owners.get(spec.slug, ""))
            if preferred_owner is None:
                for u_obj in matched_units:
                    if u_obj.manager_user is not None:
                        preferred_owner = u_obj.manager_user
                        break
            target_owner = preferred_owner or fallback_owner

            if existing_ws is None:
                if target_owner is None:
                    raise ImproperlyConfigured(f"VMHRM workspace {spec.slug!r} requires a configured owner or unit manager.")
                ws_obj = Workspace.objects.create(
                    slug=spec.slug,
                    name=spec.name,
                    owner=target_owner,
                    timezone="Asia/Ho_Chi_Minh",
                )
            else:
                ws_obj = existing_ws
                ws_dirty_fields: list[str] = []
                if ws_obj.name != spec.name:
                    ws_obj.name = spec.name
                    ws_dirty_fields.append("name")
                if not spec.preserve_existing_owner and preferred_owner and ws_obj.owner_id != preferred_owner.id:
                    ws_obj.owner = preferred_owner
                    ws_dirty_fields.append("owner")
                if ws_dirty_fields:
                    ws_dirty_fields.append("updated_at")
                    ws_obj.save(update_fields=ws_dirty_fields)

            ws_by_slug[spec.slug] = ws_obj
            for u_obj in matched_units:
                if u_obj.mapped_workspace_id != ws_obj.id:
                    u_obj.mapped_workspace = ws_obj
                    u_obj.updated_at = now
                    units_ws_dirty.append(u_obj)

        if units_ws_dirty:
            HrOrgUnit.objects.bulk_update(units_ws_dirty, ["mapped_workspace", "updated_at"], batch_size=200)

        # 7. Sync HrEmployeeProfile (with continuous reporting hierarchy)
        hr_to_create: list[HrEmployeeProfile] = []
        hr_to_update: list[HrEmployeeProfile] = []
        hr_update_fields = [
            "user",
            "vmhrm_id",
            "employee_code",
            "full_name",
            "full_name_unaccent",
            "gender",
            "date_of_birth",
            "company_entity",
            "division",
            "region",
            "org_unit",
            "primary_workspace",
            "position_level_code",
            "position_level_name",
            "level_order",
            "is_management",
            "is_unit_admin",
            "job_title_code",
            "job_title_name",
            "direct_manager",
            "phone",
            "secondary_phone",
            "is_temp_email",
            "national_id",
            "id_issue_date",
            "id_issue_place",
            "origin_place",
            "permanent_address",
            "education_level",
            "is_party_member",
            "employment_type",
            "employment_stage",
            "employment_status",
            "join_date",
            "resign_date",
            "vmhrm_roles",
            "deleted_at",
            "updated_at",
        ]

        synced_hr_by_code: dict[str, HrEmployeeProfile] = {}

        for emp in raw_employees:
            code = str(emp["employee_code"]).strip().upper()
            vm_emp_id = _parse_optional_uuid(emp.get("id"))
            user_obj = emp_user_by_code[code]
            unit_obj = unit_by_vmhrm_id.get(str(emp.get("unit_id"))) or unit_by_code.get(
                str(emp.get("unit_code") or "")
            )
            if unit_obj is None:
                raise ValueError(f"OrgUnit not found for employee {code}")

            pl_info = level_by_id.get(str(emp.get("position_level_id") or "")) or {}
            jt_info = title_by_id.get(str(emp.get("job_title_id") or "")) or {}

            pl_code = str(pl_info.get("code") or emp.get("position_level_code") or "5B").strip()[:16]
            pl_name = str(pl_info.get("name") or emp.get("position_level_name") or "Nhân viên").strip()[:100]
            level_order = int(pl_info.get("level_order") or emp.get("level_order") or 10)
            is_mgmt = bool(pl_info.get("is_management", emp.get("is_management", False)))

            jt_code = str(jt_info.get("code") or emp.get("job_title_code") or "").strip()[:32]
            jt_name = str(jt_info.get("name") or emp.get("job_title_name") or "").strip()[:150]

            # Continuous Reporting Hierarchy
            raw_dm_id = emp.get("direct_manager_id")
            direct_mgr_user: User | None = emp_user_by_vmhrm_id.get(str(raw_dm_id)) if raw_dm_id else None
            if direct_mgr_user is None or direct_mgr_user.id == user_obj.id:
                direct_mgr_user = None
                if unit_obj.manager_user_id and unit_obj.manager_user_id != user_obj.id:
                    direct_mgr_user = unit_obj.manager_user
                elif unit_obj.parent_unit_id and unit_obj.parent_unit and unit_obj.parent_unit.manager_user_id:
                    if unit_obj.parent_unit.manager_user_id != user_obj.id:
                        direct_mgr_user = unit_obj.parent_unit.manager_user

            primary_phone, secondary_phone = emp_phones_by_code[code]
            full_name = " ".join(str(emp.get("full_name") or "").strip().split())[:150]
            full_name_unaccent = strip_vietnamese_accents(full_name)[:150]
            ws_spec = unit_to_ws_spec.get(unit_obj.code)
            primary_ws = ws_by_slug.get(ws_spec.slug) if ws_spec else unit_obj.mapped_workspace

            attrs = {
                "user": user_obj,
                "vmhrm_id": vm_emp_id,
                "employee_code": code,
                "full_name": full_name,
                "full_name_unaccent": full_name_unaccent,
                "gender": str(emp.get("gender") or "").strip()[:16],
                "date_of_birth": _parse_optional_date(emp.get("date_of_birth")),
                "company_entity": str(emp.get("company_entity") or "").strip()[:32],
                "division": unit_obj.division,
                "region": unit_obj.region,
                "org_unit": unit_obj,
                "primary_workspace": primary_ws,
                "position_level_code": pl_code,
                "position_level_name": pl_name,
                "level_order": level_order,
                "is_management": is_mgmt,
                "is_unit_admin": bool(emp.get("is_unit_admin", False)),
                "job_title_code": jt_code,
                "job_title_name": jt_name,
                "direct_manager": direct_mgr_user,
                "phone": primary_phone,
                "secondary_phone": secondary_phone,
                "is_temp_email": emp_is_temp_email_by_code[code],
                "national_id": str(emp.get("national_id") or "").strip()[:32],
                "id_issue_date": _parse_optional_date(emp.get("id_issue_date")),
                "id_issue_place": str(emp.get("id_issue_place") or "").strip()[:150],
                "origin_place": str(emp.get("origin_place") or "").strip()[:255],
                "permanent_address": str(emp.get("permanent_address") or "").strip()[:255],
                "education_level": str(emp.get("education_level") or "").strip()[:64],
                "is_party_member": bool(emp.get("is_party_member", False)),
                "employment_type": str(emp.get("employment_type") or "FULL_TIME").strip()[:32],
                "employment_stage": str(emp.get("employment_stage") or "").strip()[:32],
                "employment_status": str(emp.get("status") or emp.get("employment_status") or "ACTIVE").strip()[:32],
                "join_date": _parse_optional_date(emp.get("join_date")),
                "resign_date": _parse_optional_date(emp.get("resign_date")),
                "vmhrm_roles": list(emp.get("role_codes") or emp.get("vmhrm_roles") or []),
                "deleted_at": None,
            }

            existing_hp = (hr_by_vmhrm.get(str(vm_emp_id)) if vm_emp_id else None) or hr_by_code.get(code)
            if existing_hp is None:
                hp_obj = HrEmployeeProfile(id=uuid.uuid4(), **attrs)
                hr_to_create.append(hp_obj)
            else:
                hp_obj = existing_hp
                for k, v in attrs.items():
                    setattr(hp_obj, k, v)
                hp_obj.updated_at = now
                hr_to_update.append(hp_obj)

            synced_hr_by_code[code] = hp_obj

        if hr_to_create:
            HrEmployeeProfile.objects.bulk_create(hr_to_create, batch_size=500)
        if hr_to_update:
            HrEmployeeProfile.objects.bulk_update(hr_to_update, hr_update_fields, batch_size=500)

        # 8. Bulk ensure Profile, UserNotificationPreference, and UserSignatureProfile
        synced_user_ids = [u.id for u in emp_user_by_code.values()]

        existing_profiles = {
            p.user_id: p for p in Profile.objects.filter(user_id__in=synced_user_ids)
        }
        profiles_to_create: list[Profile] = []
        profiles_to_update: list[Profile] = []
        onboard_step = _full_onboarding_step()
        mobile_step = _full_mobile_onboarding_step()

        for code, hp in synced_hr_by_code.items():
            uid = hp.user_id
            ws_id = hp.primary_workspace_id
            role_label = (hp.job_title_name or hp.position_level_name)[:300]
            prof = existing_profiles.get(uid)
            if prof is None:
                profiles_to_create.append(
                    Profile(
                        id=uuid.uuid4(),
                        user_id=uid,
                        is_onboarded=True,
                        onboarding_step=onboard_step,
                        is_mobile_onboarded=True,
                        mobile_onboarding_step=mobile_step,
                        is_tour_completed=True,
                        is_navigation_tour_completed=True,
                        language="vi-VN",
                        role=role_label,
                        company_name="Công ty Văn Minh",
                        last_workspace_id=ws_id,
                    )
                )
            else:
                prof.is_onboarded = True
                prof.onboarding_step = onboard_step
                prof.is_mobile_onboarded = True
                prof.mobile_onboarding_step = mobile_step
                prof.is_tour_completed = True
                prof.is_navigation_tour_completed = True
                prof.language = "vi-VN"
                prof.role = role_label
                if ws_id and not prof.last_workspace_id:
                    prof.last_workspace_id = ws_id
                prof.updated_at = now
                profiles_to_update.append(prof)

        if profiles_to_create:
            Profile.objects.bulk_create(profiles_to_create, batch_size=500)
        if profiles_to_update:
            Profile.objects.bulk_update(
                profiles_to_update,
                [
                    "is_onboarded",
                    "onboarding_step",
                    "is_mobile_onboarded",
                    "mobile_onboarding_step",
                    "is_tour_completed",
                    "is_navigation_tour_completed",
                    "language",
                    "role",
                    "last_workspace_id",
                    "updated_at",
                ],
                batch_size=500,
            )

        existing_notif_user_ids = set(
            UserNotificationPreference.objects.filter(
                user_id__in=synced_user_ids,
                workspace__isnull=True,
                project__isnull=True,
            ).values_list("user_id", flat=True)
        )
        notifs_to_create = [
            UserNotificationPreference(
                id=uuid.uuid4(),
                user_id=uid,
                property_change=True,
                state_change=True,
                comment=True,
                mention=True,
                issue_completed=True,
            )
            for uid in synced_user_ids
            if uid not in existing_notif_user_ids
        ]
        if notifs_to_create:
            UserNotificationPreference.objects.bulk_create(notifs_to_create, batch_size=500)

        existing_sig_profiles = {
            sp.user_id: sp for sp in UserSignatureProfile.all_objects.filter(user_id__in=synced_user_ids)
        }
        sigs_to_create: list[UserSignatureProfile] = []
        sigs_to_update: list[UserSignatureProfile] = []

        for code, hp in synced_hr_by_code.items():
            uid = hp.user_id
            sig_title = (hp.job_title_name or hp.position_level_name)[:150]
            sig_dept = hp.org_unit.name[:150]
            sp = existing_sig_profiles.get(uid)
            if sp is None:
                sigs_to_create.append(
                    UserSignatureProfile(
                        id=uuid.uuid4(),
                        user_id=uid,
                        job_title=sig_title,
                        department_name=sig_dept,
                    )
                )
            else:
                sp.job_title = sig_title
                sp.department_name = sig_dept
                sp.deleted_at = None
                sp.updated_at = now
                sigs_to_update.append(sp)

        if sigs_to_create:
            UserSignatureProfile.objects.bulk_create(sigs_to_create, batch_size=500)
        if sigs_to_update:
            UserSignatureProfile.objects.bulk_update(
                sigs_to_update,
                ["job_title", "department_name", "deleted_at", "updated_at"],
                batch_size=500,
            )

        # 9. Sync WorkspaceMembers (primary + cross-memberships + global admins + legacy cntt)
        # Map: (workspace_id, user_id) -> (role, company_role)
        desired_memberships: dict[tuple[uuid.UUID, uuid.UUID], tuple[int, str]] = {}

        def _register_membership(ws_id: uuid.UUID, u_id: uuid.UUID, role: int, company_role: str = "") -> None:
            key = (ws_id, u_id)
            prev = desired_memberships.get(key)
            if prev is None or role > prev[0]:
                desired_memberships[key] = (role, company_role or (prev[1] if prev else ""))

        hps_by_unit_code: dict[str, list[HrEmployeeProfile]] = {}
        for hp in synced_hr_by_code.values():
            hps_by_unit_code.setdefault(hp.org_unit.code, []).append(hp)

        for spec in DEPARTMENT_WORKSPACE_SPECS:
            ws_obj = ws_by_slug.get(spec.slug)
            if ws_obj is None:
                continue
            if ws_obj.owner_id:
                _register_membership(ws_obj.id, ws_obj.owner_id, 20, "Owner")

            unit_mgr_user_ids = {
                unit_by_code[uc].manager_user_id
                for uc in spec.unit_codes
                if uc in unit_by_code and unit_by_code[uc].manager_user_id
            }

            for uc in spec.unit_codes:
                for hp in hps_by_unit_code.get(uc, []):
                    if spec.slug == "ban-giam-doc":
                        # Board & VP executive units get Admin (20); Assistant units (BAN_TRO_LY) get Member (15)
                        role = 20 if uc in {"BDH_BAN_GIAM_DOC", "VP_BAN_GIAM_DOC"} else 15
                    else:
                        is_ws_admin = (
                            hp.user_id in unit_mgr_user_ids
                            or hp.user_id == ws_obj.owner_id
                            or hp.level_order <= 6
                        )
                        role = 20 if is_ws_admin else 15
                    _register_membership(
                        ws_obj.id,
                        hp.user_id,
                        role,
                        hp.job_title_name or hp.position_level_name,
                    )

            for cross_admin_uc in spec.cross_admin_unit_codes:
                for hp in hps_by_unit_code.get(cross_admin_uc, []):
                    _register_membership(
                        ws_obj.id,
                        hp.user_id,
                        20,
                        hp.job_title_name or hp.position_level_name,
                    )

            for cross_emp_code in policy.workspace_cross_admins.get(spec.slug, ()):
                cross_hp = synced_hr_by_code.get(cross_emp_code)
                if cross_hp is not None:
                    _register_membership(
                        ws_obj.id,
                        cross_hp.user_id,
                        20,
                        cross_hp.job_title_name or cross_hp.position_level_name,
                    )

            for cross_mem_uc in spec.cross_member_unit_codes:
                for hp in hps_by_unit_code.get(cross_mem_uc, []):
                    _register_membership(
                        ws_obj.id,
                        hp.user_id,
                        15,
                        hp.job_title_name or hp.position_level_name,
                    )

            # Ensure global IT admin accounts have Admin (role=20) visibility across all 12 workspaces
            for admin_email in policy.global_admin_emails:
                adm_user = users_by_email.get(admin_email.lower())
                if adm_user is not None:
                    _register_membership(ws_obj.id, adm_user.id, 20, "Quản trị hệ thống")

        # Also cross-add all IT staff into existing `cntt` workspace (if present) + CPN/CNTT projects
        it_hps = hps_by_unit_code.get("VP_PHONG_CONG_NGHE_THONG_TIN", [])
        legacy_cntt_ws = existing_workspaces.get("cntt")
        if legacy_cntt_ws is not None:
            for hp in it_hps:
                _register_membership(
                    legacy_cntt_ws.id,
                    hp.user_id,
                    20,
                    hp.job_title_name or hp.position_level_name,
                )

        target_ws_ids = {ws_id for (ws_id, _) in desired_memberships.keys()}
        existing_wms = {
            (wm.workspace_id, wm.member_id): wm
            for wm in WorkspaceMember.objects.filter(workspace_id__in=target_ws_ids, deleted_at__isnull=True)
        }
        wms_to_create: list[WorkspaceMember] = []
        wms_to_update: list[WorkspaceMember] = []

        for (ws_id, u_id), (role, company_role) in desired_memberships.items():
            wm = existing_wms.get((ws_id, u_id))
            if wm is None:
                wms_to_create.append(
                    WorkspaceMember(
                        id=uuid.uuid4(),
                        workspace_id=ws_id,
                        member_id=u_id,
                        role=role,
                        company_role=company_role[:255] if company_role else "",
                        is_active=True,
                    )
                )
            else:
                new_role = max(int(wm.role or 5), role)
                if wm.role != new_role or not wm.is_active or (company_role and not wm.company_role):
                    wm.role = new_role
                    wm.is_active = True
                    if company_role:
                        wm.company_role = company_role[:255]
                    wm.updated_at = now
                    wms_to_update.append(wm)

        if wms_to_create:
            WorkspaceMember.objects.bulk_create(wms_to_create, batch_size=500)
        if wms_to_update:
            WorkspaceMember.objects.bulk_update(
                wms_to_update,
                ["role", "company_role", "is_active", "updated_at"],
                batch_size=500,
            )

        # Add all IT staff to CPN and CNTT projects in cntt1 / cntt workspaces
        it_ws_ids = [ws.id for ws in (ws_by_slug.get("cntt1"), legacy_cntt_ws) if ws is not None]
        if it_hps and it_ws_ids:
            it_projects = list(
                Project.objects.filter(
                    workspace_id__in=it_ws_ids,
                    identifier__in=["CPN", "CNTT"],
                    deleted_at__isnull=True,
                )
            )
            for proj in it_projects:
                for hp in it_hps:
                    pm = ProjectMember.objects.filter(
                        project=proj,
                        member_id=hp.user_id,
                        deleted_at__isnull=True,
                    ).first()
                    if pm is None:
                        ProjectMember.objects.create(
                            project=proj,
                            workspace_id=proj.workspace_id,
                            member_id=hp.user_id,
                            role=20,
                            is_active=True,
                        )
                    elif not pm.is_active or pm.role < 20:
                        pm.is_active = True
                        pm.role = 20
                        pm.save(update_fields=["is_active", "role", "updated_at"])

        # 10. Ensure DnttUploaderPermission for CFO/Finance leads + IT admins
        dntt_emails: set[str] = {em.lower() for em in policy.global_admin_emails}
        for emp_code in policy.dntt_uploader_codes:
            hp = synced_hr_by_code.get(emp_code)
            if hp is not None and hp.user.email:
                dntt_emails.add(hp.user.email.strip().lower())

        for email_addr in sorted(dntt_emails):
            perm = DnttUploaderPermission.all_objects.filter(email__iexact=email_addr).first()
            if perm is None:
                DnttUploaderPermission.objects.create(email=email_addr, is_active=True)
            else:
                perm.email = email_addr
                perm.is_active = True
                perm.revoked_at = None
                perm.revoked_by = None
                perm.deleted_at = None
                perm.save()

    return {
        "divisions_synced": len(div_by_code),
        "regions_synced": len(reg_by_code),
        "org_units_synced": len(unit_by_code),
        "employees_synced": len(synced_hr_by_code),
        "users_created": len(users_to_create),
        "users_updated": len(users_to_update),
        "workspaces_synced": len(ws_by_slug),
        "workspace_memberships_created": len(wms_to_create),
    }


def sync_vmhrm_from_file(json_path: str | Path) -> dict[str, Any]:
    path = Path(json_path)
    with path.open("r", encoding="utf-8") as fp:
        payload = json.load(fp)
    return sync_vmhrm_data(payload)
