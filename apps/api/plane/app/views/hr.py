# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import math
import re
import uuid
from importlib import import_module
from typing import Any

from django.conf import settings
from django.contrib.auth import (
    BACKEND_SESSION_KEY,
    HASH_SESSION_KEY,
    SESSION_KEY,
    load_backend,
)
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.core.validators import validate_email, validate_slug
from django.db import transaction
from django.db.models import Count, Exists, F, OuterRef, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.authentication.session import BaseSessionAuthentication
from plane.db.models import (
    HrEmployeeProfile,
    Profile,
    Session,
    User,
    UserNotificationPreference,
    UserSignatureProfile,
    Workspace,
    WorkspaceMember,
)
from plane.db.models.workspace import slug_validator
from plane.hr.sync_service import (
    CORPORATE_TEMP_EMAIL_DOMAIN,
    _full_mobile_onboarding_step,
    _full_onboarding_step,
    generate_temp_corporate_email,
    sanitize_employee_phones,
    split_vietnamese_full_name,
    strip_vietnamese_accents,
)
from plane.license.api.permissions.instance import InstanceAdminPermission
from plane.license.models import InstanceAdmin
from plane.utils.constants import RESTRICTED_WORKSPACE_SLUGS

VALID_WORKSPACE_ROLES = {20, 15, 5}
_EMP_CODE_NUM_RE = re.compile(r"^VM(\d+)$", re.IGNORECASE)
_CLEAN_SLUG_RE = re.compile(r"^[a-z0-9]+(?:[-_][a-z0-9]+)*$")


def _resolve_user_from_session_key(session_key: str | None) -> User | None:
    if not session_key:
        return None
    try:
        engine = import_module(settings.SESSION_ENGINE)
        store = engine.SessionStore(session_key)
        user_id = store.get(SESSION_KEY)
        backend_path = store.get(BACKEND_SESSION_KEY)
        if not user_id or not backend_path or backend_path not in settings.AUTHENTICATION_BACKENDS:
            return None
        backend = load_backend(backend_path)
        user = backend.get_user(user_id)
        if user is None or not user.is_authenticated or not user.is_active:
            return None
        if hasattr(user, "get_session_auth_hash"):
            session_hash = store.get(HASH_SESSION_KEY)
            if not session_hash or not constant_time_compare(str(session_hash), user.get_session_auth_hash()):
                return None
        return user
    except Exception:
        return None


class HrDualSessionAuthentication(BaseSessionAuthentication):
    """
    Authenticate seamlessly for BOTH:
    - `apps/web` Instance Admin session (`session-id` cookie)
    - `apps/admin` God Mode session (`admin-session-id` cookie on `/god-mode/` or port 3011)
    """

    def authenticate(self, request):
        django_request = getattr(request, "_request", request)
        referer = (django_request.META.get("HTTP_REFERER") or "").lower()
        origin = (django_request.META.get("HTTP_ORIGIN") or "").lower()
        is_god_mode_origin = ("/god-mode" in referer) or (":3011" in referer) or (":3011" in origin)

        admin_cookie = django_request.COOKIES.get(getattr(settings, "ADMIN_SESSION_COOKIE_NAME", "admin-session-id"))

        if is_god_mode_origin and admin_cookie:
            admin_user = _resolve_user_from_session_key(admin_cookie)
            if admin_user is not None:
                return (admin_user, None)

        web_auth = super().authenticate(request)
        if web_auth is not None:
            return web_auth

        if admin_cookie:
            admin_user = _resolve_user_from_session_key(admin_cookie)
            if admin_user is not None:
                return (admin_user, None)

        return None


def is_user_instance_admin(user: User | None) -> bool:
    if not user or user.is_anonymous or not user.is_active:
        return False
    if user.is_superuser:
        return True
    return InstanceAdmin.objects.filter(user=user, role__gte=15, deleted_at__isnull=True).exists()


class HrInstanceAdminPermission(InstanceAdminPermission):
    def has_permission(self, request, view):
        return is_user_instance_admin(request.user)


def _bad_request(message: str) -> Response:
    return Response({"error": message, "detail": message}, status=status.HTTP_400_BAD_REQUEST)


def _parse_int_param(raw_val: str | None, default: int, min_val: int, max_val: int | None = None) -> int:
    if raw_val is None or str(raw_val).strip() == "":
        return default
    try:
        parsed = int(str(raw_val).strip())
    except ValueError:
        return default
    parsed = max(parsed, min_val)
    if max_val is not None:
        parsed = min(parsed, max_val)
    return parsed


def _format_owner_name(owner: User | None) -> str:
    if owner is None:
        return ""
    full = f"{owner.last_name} {owner.first_name}".strip() if (owner.first_name or owner.last_name) else ""
    return owner.display_name or full or owner.email or ""


def _serialize_department_option(ws: Workspace, members_count: int) -> dict[str, Any]:
    return {
        "id": str(ws.id),
        "name": ws.name,
        "slug": ws.slug,
        "members_count": int(members_count),
        "owner_name": _format_owner_name(ws.owner),
    }


def _fetch_all_department_options() -> list[dict[str, Any]]:
    workspaces = (
        Workspace.objects.filter(deleted_at__isnull=True)
        .select_related("owner")
        .annotate(
            active_members_count=Count(
                "workspace_member",
                filter=Q(
                    workspace_member__is_active=True,
                    workspace_member__deleted_at__isnull=True,
                    workspace_member__member__is_bot=False,
                ),
                distinct=True,
            )
        )
        .order_by("name", "slug")
    )
    return [_serialize_department_option(ws, int(ws.active_members_count or 0)) for ws in workspaces]


def _safe_related(instance: Any, attr_name: str, check_deleted: bool = False) -> Any:
    try:
        rel = getattr(instance, attr_name, None)
    except ObjectDoesNotExist:
        return None
    if rel is not None and check_deleted and getattr(rel, "deleted_at", None) is not None:
        return None
    return rel


def _serialize_managed_user(
    user: User,
    memberships: list[WorkspaceMember],
    instance_admin_user_ids: set[uuid.UUID],
) -> dict[str, Any]:
    hp: HrEmployeeProfile | None = _safe_related(user, "hr_profile", check_deleted=True)
    sig: UserSignatureProfile | None = _safe_related(user, "signature_profile", check_deleted=True)
    prof: Profile | None = _safe_related(user, "profile", check_deleted=False)
    prof_goals = (prof.goals if prof and isinstance(prof.goals, dict) else {}) or {}

    employee_code = ""
    if hp and hp.employee_code:
        employee_code = hp.employee_code
    elif prof_goals.get("employee_code"):
        employee_code = str(prof_goals["employee_code"])

    email_str = user.email or ""
    if hp is not None:
        is_temp_email = bool(hp.is_temp_email)
    elif "is_temp_email" in prof_goals:
        is_temp_email = bool(prof_goals["is_temp_email"])
    else:
        is_temp_email = email_str.lower().endswith(f"@{CORPORATE_TEMP_EMAIL_DOMAIN}")

    phone_str = user.mobile_number or (hp.phone if hp else "") or ""
    job_title_str = (
        (hp.job_title_name if hp and hp.job_title_name else "")
        or (sig.job_title if sig and sig.job_title else "")
        or (prof.role if prof and prof.role else "")
    )
    display_name = (
        user.display_name
        or (hp.full_name if hp and hp.full_name else "")
        or f"{user.last_name} {user.first_name}".strip()
        or email_str
    )

    ws_items: list[dict[str, Any]] = []
    for wm in memberships:
        role_num = int(wm.role) if int(wm.role) in VALID_WORKSPACE_ROLES else 15
        ws_items.append(
            {
                "workspace_id": str(wm.workspace_id),
                "workspace_name": wm.workspace.name,
                "workspace_slug": wm.workspace.slug,
                "role": role_num,
                "company_role": wm.company_role or "",
            }
        )

    return {
        "id": str(user.id),
        "employee_code": employee_code,
        "display_name": display_name,
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "email": email_str,
        "is_temp_email": is_temp_email,
        "phone": phone_str,
        "job_title": job_title_str,
        "org_unit_name": hp.org_unit.name if (hp and hp.org_unit_id) else "",
        "division_name": hp.division.name if (hp and hp.division_id) else "",
        "company_entity": (hp.company_entity or "") if hp else "",
        "position_level_code": (hp.position_level_code or "") if hp else "",
        "is_active": bool(user.is_active),
        "is_instance_admin": bool(user.is_superuser or user.id in instance_admin_user_ids),
        "workspaces": ws_items,
        "created_at": user.created_at.isoformat() if user.created_at else "",
    }


def _serialize_single_managed_user(user_id: uuid.UUID) -> dict[str, Any]:
    user = User.objects.select_related(
        "profile",
        "signature_profile",
        "hr_profile",
        "hr_profile__org_unit",
        "hr_profile__division",
    ).get(pk=user_id)
    memberships = list(
        WorkspaceMember.objects.filter(
            member_id=user.id,
            is_active=True,
            deleted_at__isnull=True,
            workspace__deleted_at__isnull=True,
        )
        .select_related("workspace")
        .order_by("workspace__name", "workspace__slug")
    )
    ia_ids: set[uuid.UUID] = set()
    if InstanceAdmin.objects.filter(user_id=user.id, role__gte=15, deleted_at__isnull=True).exists():
        ia_ids.add(user.id)
    return _serialize_managed_user(user, memberships, ia_ids)


def _employee_code_exists(code: str, exclude_user_id: uuid.UUID | None = None) -> bool:
    hp_qs = HrEmployeeProfile.all_objects.filter(employee_code__iexact=code)
    prof_qs = Profile.objects.filter(goals__employee_code__iexact=code)
    if exclude_user_id is not None:
        hp_qs = hp_qs.exclude(user_id=exclude_user_id)
        prof_qs = prof_qs.exclude(user_id=exclude_user_id)
    return hp_qs.exists() or prof_qs.exists()


def _generate_next_employee_code() -> str:
    max_num = 0
    for code in HrEmployeeProfile.all_objects.values_list("employee_code", flat=True):
        m = _EMP_CODE_NUM_RE.match(str(code or "").strip())
        if m:
            max_num = max(max_num, int(m.group(1)))
    for goals in Profile.objects.exclude(goals={}).values_list("goals", flat=True):
        if isinstance(goals, dict) and goals.get("employee_code"):
            m = _EMP_CODE_NUM_RE.match(str(goals["employee_code"]).strip())
            if m:
                max_num = max(max_num, int(m.group(1)))

    candidate_num = max_num + 1
    while True:
        candidate = f"VM{candidate_num:04d}"
        if not _employee_code_exists(candidate):
            return candidate
        candidate_num += 1


def _generate_unique_temp_email(full_name: str, employee_code: str) -> str:
    base_email = generate_temp_corporate_email(full_name, employee_code)
    if not User.objects.filter(email__iexact=base_email).exists():
        return base_email
    local_part, domain = base_email.split("@", 1)
    idx = 2
    while True:
        candidate = f"{local_part}.{idx}@{domain}"
        if not User.objects.filter(email__iexact=candidate).exists():
            return candidate
        idx += 1


def _validate_workspace_memberships_payload(
    raw_memberships: Any,
) -> tuple[list[tuple[Workspace, int]] | None, str | None]:
    if not isinstance(raw_memberships, list):
        return (None, "Danh sách workspace_memberships phải là mảng hợp lệ.")

    ordered_ids: list[uuid.UUID] = []
    role_by_ws_id: dict[uuid.UUID, int] = {}

    for item in raw_memberships:
        if not isinstance(item, dict):
            return (None, "Mỗi phần tử workspace_memberships phải là object {workspace_id, role}.")
        raw_ws_id = item.get("workspace_id")
        try:
            ws_uuid = uuid.UUID(str(raw_ws_id))
        except (ValueError, TypeError):
            return (None, f"workspace_id '{raw_ws_id}' không hợp lệ.")

        try:
            role_val = int(item.get("role", 15))
        except (ValueError, TypeError):
            return (None, "Vai trò (role) trong phòng ban không hợp lệ.")
        if role_val not in VALID_WORKSPACE_ROLES:
            return (None, "Vai trò (role) chỉ chấp nhận 20 (Admin), 15 (Member), hoặc 5 (Guest).")

        if ws_uuid not in role_by_ws_id:
            ordered_ids.append(ws_uuid)
        role_by_ws_id[ws_uuid] = role_val

    if not ordered_ids:
        return ([], None)

    ws_map = {
        ws.id: ws
        for ws in Workspace.objects.filter(id__in=ordered_ids, deleted_at__isnull=True)
    }
    for ws_uuid in ordered_ids:
        if ws_uuid not in ws_map:
            return (None, f"Phòng ban '{ws_uuid}' không tồn tại hoặc đã bị xóa.")

    return ([(ws_map[ws_uuid], role_by_ws_id[ws_uuid]) for ws_uuid in ordered_ids], None)


class HrAccessEndpoint(BaseAPIView):
    authentication_classes = [HrDualSessionAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            {"is_instance_admin": is_user_instance_admin(request.user)},
            status=status.HTTP_200_OK,
        )


class HrAdminUsersEndpoint(BaseAPIView):
    authentication_classes = [HrDualSessionAuthentication]
    permission_classes = [HrInstanceAdminPermission]
    parser_classes = [JSONParser, FormParser]

    def get(self, request):
        qs = User.objects.filter(is_bot=False)

        search = (request.query_params.get("q") or "").strip()
        if search:
            search_unaccent = strip_vietnamese_accents(search)
            q_cond = (
                Q(display_name__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(email__icontains=search)
                | Q(mobile_number__icontains=search)
                | Q(hr_profile__employee_code__icontains=search)
                | Q(hr_profile__full_name__icontains=search)
                | Q(hr_profile__phone__icontains=search)
                | Q(hr_profile__secondary_phone__icontains=search)
                | Q(hr_profile__job_title_name__icontains=search)
                | Q(signature_profile__job_title__icontains=search)
                | Q(profile__goals__employee_code__icontains=search)
            )
            if search_unaccent:
                q_cond = (
                    q_cond
                    | Q(hr_profile__full_name_unaccent__icontains=search_unaccent)
                    | Q(profile__goals__full_name_unaccent__icontains=search_unaccent)
                )
                matched_unaccent_ids: list[uuid.UUID] = []
                for uid, dn, fn, ln, hr_jt, sig_jt, prof_role in User.objects.filter(is_bot=False).values_list(
                    "id",
                    "display_name",
                    "first_name",
                    "last_name",
                    "hr_profile__job_title_name",
                    "signature_profile__job_title",
                    "profile__role",
                ):
                    combined = " ".join(p for p in (dn, fn, ln, hr_jt, sig_jt, prof_role) if p)
                    if combined and search_unaccent in strip_vietnamese_accents(combined):
                        matched_unaccent_ids.append(uid)
                if matched_unaccent_ids:
                    q_cond = q_cond | Q(id__in=matched_unaccent_ids)

            qs = qs.filter(q_cond)

        workspace_slug = (request.query_params.get("workspace_slug") or "").strip()
        if workspace_slug:
            ws_member_subq = WorkspaceMember.objects.filter(
                member_id=OuterRef("pk"),
                workspace__slug__iexact=workspace_slug,
                workspace__deleted_at__isnull=True,
                is_active=True,
                deleted_at__isnull=True,
            )
            qs = qs.filter(Exists(ws_member_subq))

        counts = qs.aggregate(
            active_count=Count("id", filter=Q(is_active=True)),
            locked_count=Count("id", filter=Q(is_active=False)),
        )
        active_count = int(counts["active_count"] or 0)
        locked_count = int(counts["locked_count"] or 0)

        status_param = (request.query_params.get("status") or "").strip().lower()
        if status_param == "active":
            qs = qs.filter(is_active=True)
            total_count = active_count
        elif status_param == "locked":
            qs = qs.filter(is_active=False)
            total_count = locked_count
        else:
            total_count = active_count + locked_count

        qs = qs.select_related(
            "profile",
            "signature_profile",
            "hr_profile",
            "hr_profile__org_unit",
            "hr_profile__division",
        ).order_by(
            F("hr_profile__level_order").asc(nulls_last=True),
            F("hr_profile__employee_code").asc(nulls_last=True),
            "-created_at",
        )

        page = _parse_int_param(request.query_params.get("page"), default=1, min_val=1)
        per_page = _parse_int_param(request.query_params.get("per_page"), default=25, min_val=1, max_val=100)
        total_pages = math.ceil(total_count / per_page) if total_count > 0 else 0
        offset = (page - 1) * per_page

        rows = list(qs[offset : offset + per_page])
        page_user_ids = [u.id for u in rows]

        memberships_by_user: dict[uuid.UUID, list[WorkspaceMember]] = {}
        ia_user_ids: set[uuid.UUID] = set()
        if page_user_ids:
            for wm in (
                WorkspaceMember.objects.filter(
                    member_id__in=page_user_ids,
                    is_active=True,
                    deleted_at__isnull=True,
                    workspace__deleted_at__isnull=True,
                )
                .select_related("workspace")
                .order_by("workspace__name", "workspace__slug")
            ):
                memberships_by_user.setdefault(wm.member_id, []).append(wm)

            ia_user_ids = set(
                InstanceAdmin.objects.filter(
                    user_id__in=page_user_ids,
                    role__gte=15,
                    deleted_at__isnull=True,
                ).values_list("user_id", flat=True)
            )

        departments = _fetch_all_department_options()
        results = [
            _serialize_managed_user(u, memberships_by_user.get(u.id, []), ia_user_ids)
            for u in rows
        ]

        return Response(
            {
                "total_count": total_count,
                "active_count": active_count,
                "locked_count": locked_count,
                "workspaces_count": len(departments),
                "page": page,
                "per_page": per_page,
                "total_pages": total_pages,
                "departments": departments,
                "results": results,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        full_name = str(request.data.get("full_name") or "").strip()
        if not full_name:
            return _bad_request("Họ và tên nhân sự không được để trống.")

        first_name, last_name, display_name = split_vietnamese_full_name(full_name)

        raw_code = str(request.data.get("employee_code") or "").strip().upper()
        if raw_code:
            if len(raw_code) > 32:
                return _bad_request("Mã nhân viên tối đa 32 ký tự.")
            if _employee_code_exists(raw_code):
                return _bad_request(f"Mã nhân viên '{raw_code}' đã tồn tại.")
            employee_code = raw_code
        else:
            employee_code = _generate_next_employee_code()

        raw_email = str(request.data.get("email") or "").strip().lower()
        if raw_email:
            try:
                validate_email(raw_email)
            except ValidationError:
                return _bad_request("Địa chỉ email không hợp lệ.")
            if User.objects.filter(email__iexact=raw_email).exists():
                return _bad_request(f"Email '{raw_email}' đã được sử dụng.")
            target_email = raw_email
            is_temp_email = target_email.endswith(f"@{CORPORATE_TEMP_EMAIL_DOMAIN}")
        else:
            target_email = _generate_unique_temp_email(display_name, employee_code)
            is_temp_email = True

        raw_password = str(request.data.get("password") or "")
        target_password = raw_password if raw_password.strip() else None

        raw_phone = str(request.data.get("phone") or "").strip()
        norm_phone = sanitize_employee_phones(raw_phone)[0] if raw_phone else ""
        final_phone = (norm_phone or raw_phone)[:32]

        job_title = str(request.data.get("job_title") or "").strip()[:150]

        raw_memberships = request.data.get("workspace_memberships")
        validated_memberships: list[tuple[Workspace, int]] = []
        if raw_memberships is not None:
            parsed_ws, err_msg = _validate_workspace_memberships_payload(raw_memberships)
            if err_msg is not None or parsed_ws is None:
                return _bad_request(err_msg or "workspace_memberships không hợp lệ.")
            validated_memberships = parsed_ws

        with transaction.atomic():
            now = timezone.now()
            user = User(
                id=uuid.uuid4(),
                username=uuid.uuid4().hex,
                email=target_email,
                display_name=display_name[:255],
                first_name=first_name[:255],
                last_name=last_name[:255],
                mobile_number=final_phone or None,
                is_active=True,
                is_email_verified=True,
                is_email_valid=True,
                is_password_autoset=target_password is None,
                user_timezone="Asia/Ho_Chi_Minh",
                last_active=now,
            )
            user.set_password(target_password)
            user.save()

            first_ws = validated_memberships[0][0] if validated_memberships else None

            Profile.objects.update_or_create(
                user=user,
                defaults={
                    "is_onboarded": True,
                    "onboarding_step": _full_onboarding_step(),
                    "is_mobile_onboarded": True,
                    "mobile_onboarding_step": _full_mobile_onboarding_step(),
                    "is_tour_completed": True,
                    "is_navigation_tour_completed": True,
                    "language": "vi-VN",
                    "role": job_title[:300] if job_title else "",
                    "company_name": "Công ty Văn Minh",
                    "last_workspace_id": first_ws.id if first_ws else None,
                    "goals": {
                        "employee_code": employee_code,
                        "full_name_unaccent": strip_vietnamese_accents(display_name)[:150],
                        "is_temp_email": is_temp_email,
                    },
                },
            )

            UserNotificationPreference.objects.get_or_create(
                user=user,
                workspace=None,
                project=None,
                defaults={
                    "property_change": True,
                    "state_change": True,
                    "comment": True,
                    "mention": True,
                    "issue_completed": True,
                },
            )

            UserSignatureProfile.objects.update_or_create(
                user=user,
                defaults={
                    "job_title": job_title[:150],
                    "department_name": first_ws.name[:150] if first_ws else "",
                    "deleted_at": None,
                },
            )

            for ws_obj, role_val in validated_memberships:
                WorkspaceMember.objects.create(
                    workspace=ws_obj,
                    member=user,
                    role=role_val,
                    company_role=job_title[:255] if job_title else "",
                    is_active=True,
                )

        return Response(_serialize_single_managed_user(user.id), status=status.HTTP_201_CREATED)


class HrAdminUserDetailEndpoint(BaseAPIView):
    authentication_classes = [HrDualSessionAuthentication]
    permission_classes = [HrInstanceAdminPermission]
    parser_classes = [JSONParser, FormParser]

    def patch(self, request, user_id: uuid.UUID):
        user = get_object_or_404(User, pk=user_id, is_bot=False)

        if "is_active" in request.data and request.data.get("is_active") is not None:
            new_is_active = bool(request.data.get("is_active"))
            if not new_is_active and user.id == request.user.id:
                return _bad_request("Bạn không thể tự khóa tài khoản của chính mình.")
        else:
            new_is_active = None

        parsed_memberships: list[tuple[Workspace, int]] | None = None
        if "workspace_memberships" in request.data and request.data.get("workspace_memberships") is not None:
            parsed_memberships, err_msg = _validate_workspace_memberships_payload(
                request.data.get("workspace_memberships")
            )
            if err_msg is not None or parsed_memberships is None:
                return _bad_request(err_msg or "workspace_memberships không hợp lệ.")

        with transaction.atomic():
            now = timezone.now()
            hp = (
                HrEmployeeProfile.objects.select_for_update()
                .filter(user=user, deleted_at__isnull=True)
                .first()
            )
            profile, _ = Profile.objects.get_or_create(
                user=user,
                defaults={
                    "is_onboarded": True,
                    "onboarding_step": _full_onboarding_step(),
                    "is_mobile_onboarded": True,
                    "mobile_onboarding_step": _full_mobile_onboarding_step(),
                    "language": "vi-VN",
                },
            )
            goals_dict = dict(profile.goals) if isinstance(profile.goals, dict) else {}
            hp_dirty = False

            if "full_name" in request.data:
                raw_name = str(request.data.get("full_name") or "").strip()
                if not raw_name:
                    return _bad_request("Họ và tên nhân sự không được để trống.")
                first_name, last_name, display_name = split_vietnamese_full_name(raw_name)
                user.first_name = first_name[:255]
                user.last_name = last_name[:255]
                user.display_name = display_name[:255]
                unaccent_name = strip_vietnamese_accents(display_name)[:150]
                goals_dict["full_name_unaccent"] = unaccent_name
                if hp is not None:
                    hp.full_name = display_name[:150]
                    hp.full_name_unaccent = unaccent_name
                    hp_dirty = True

            if "employee_code" in request.data:
                new_code = str(request.data.get("employee_code") or "").strip().upper()
                if len(new_code) > 32:
                    return _bad_request("Mã nhân viên tối đa 32 ký tự.")
                if new_code and _employee_code_exists(new_code, exclude_user_id=user.id):
                    return _bad_request(f"Mã nhân viên '{new_code}' đã tồn tại.")
                if new_code:
                    goals_dict["employee_code"] = new_code
                    if hp is not None:
                        hp.employee_code = new_code
                        hp_dirty = True
                elif hp is None:
                    goals_dict.pop("employee_code", None)

            if "email" in request.data:
                new_email = str(request.data.get("email") or "").strip().lower()
                if not new_email:
                    return _bad_request("Địa chỉ email không được để trống.")
                try:
                    validate_email(new_email)
                except ValidationError:
                    return _bad_request("Địa chỉ email không hợp lệ.")
                if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
                    return _bad_request(f"Email '{new_email}' đã được sử dụng.")
                user.email = new_email
                new_temp_flag = new_email.endswith(f"@{CORPORATE_TEMP_EMAIL_DOMAIN}")
                goals_dict["is_temp_email"] = new_temp_flag
                if hp is not None:
                    hp.is_temp_email = new_temp_flag
                    hp_dirty = True

            if "phone" in request.data:
                raw_phone = str(request.data.get("phone") or "").strip()
                norm_phone = sanitize_employee_phones(raw_phone)[0] if raw_phone else ""
                final_phone = (norm_phone or raw_phone)[:32]
                user.mobile_number = final_phone or None
                if hp is not None:
                    hp.phone = final_phone
                    hp_dirty = True

            if new_is_active is not None:
                user.is_active = new_is_active
                if not new_is_active:
                    Session.objects.filter(user_id=str(user.id)).delete()

            if "new_password" in request.data:
                new_pw = str(request.data.get("new_password") or "")
                if new_pw.strip():
                    user.set_password(new_pw)
                    user.is_password_autoset = False
                    user.token_updated_at = now

            effective_job_title: str | None = None
            if "job_title" in request.data:
                effective_job_title = str(request.data.get("job_title") or "").strip()[:150]
                profile.role = effective_job_title[:300]
                sig_prof = UserSignatureProfile.all_objects.filter(user=user).first()
                if sig_prof is None:
                    UserSignatureProfile.objects.create(user=user, job_title=effective_job_title)
                else:
                    sig_prof.job_title = effective_job_title
                    sig_prof.deleted_at = None
                    sig_prof.save(update_fields=["job_title", "deleted_at", "updated_at"])
                if hp is not None:
                    hp.job_title_name = effective_job_title
                    hp_dirty = True

            user.save()

            if parsed_memberships is not None:
                desired_ws_ids = {ws_obj.id for ws_obj, _ in parsed_memberships}
                existing_non_deleted = {
                    wm.workspace_id: wm
                    for wm in WorkspaceMember.objects.filter(member=user, deleted_at__isnull=True)
                }

                for ws_obj, role_val in parsed_memberships:
                    wm = existing_non_deleted.get(ws_obj.id)
                    if wm is None:
                        WorkspaceMember.objects.create(
                            workspace=ws_obj,
                            member=user,
                            role=role_val,
                            company_role=(
                                effective_job_title[:255]
                                if effective_job_title is not None
                                else (hp.job_title_name[:255] if hp and hp.job_title_name else "")
                            ),
                            is_active=True,
                        )
                    else:
                        wm.role = role_val
                        wm.is_active = True
                        if effective_job_title is not None:
                            wm.company_role = effective_job_title[:255]
                        wm.save(update_fields=["role", "company_role", "is_active", "updated_at"])

                for ws_id, wm in existing_non_deleted.items():
                    if ws_id not in desired_ws_ids:
                        wm.is_active = False
                        wm.deleted_at = now
                        wm.save(update_fields=["is_active", "deleted_at", "updated_at"])

                if parsed_memberships:
                    first_ws = parsed_memberships[0][0]
                    if profile.last_workspace_id not in desired_ws_ids:
                        profile.last_workspace_id = first_ws.id
                    if hp is not None and hp.primary_workspace_id not in desired_ws_ids:
                        hp.primary_workspace = first_ws
                        hp_dirty = True
                else:
                    profile.last_workspace_id = None

            profile.goals = goals_dict
            profile.save(update_fields=["role", "last_workspace_id", "goals", "updated_at"])

            if hp is not None and hp_dirty:
                hp.save()

        return Response(_serialize_single_managed_user(user.id), status=status.HTTP_200_OK)


class HrAdminWorkspacesEndpoint(BaseAPIView):
    authentication_classes = [HrDualSessionAuthentication]
    permission_classes = [HrInstanceAdminPermission]
    parser_classes = [JSONParser, FormParser]

    def post(self, request):
        name = str(request.data.get("name") or "").strip()
        raw_slug = str(request.data.get("slug") or "").strip()

        if not name or not raw_slug:
            return _bad_request("Tên phòng ban và đường dẫn (slug) là bắt buộc.")
        if len(name) > 80:
            return _bad_request("Tên phòng ban tối đa 80 ký tự.")

        slug = raw_slug.lower()
        if len(slug) > 48:
            return _bad_request("Slug phòng ban tối đa 48 ký tự.")
        if not _CLEAN_SLUG_RE.fullmatch(slug):
            return _bad_request("Slug phòng ban chỉ được chứa chữ thường không dấu, chữ số và dấu gạch ngang.")

        try:
            validate_slug(slug)
            slug_validator(slug)
        except ValidationError:
            return _bad_request(f"Slug '{slug}' không được phép sử dụng.")

        if slug in RESTRICTED_WORKSPACE_SLUGS:
            return _bad_request(f"Slug '{slug}' nằm trong danh sách từ khóa hệ thống bị giới hạn.")

        if Workspace.all_objects.filter(slug__iexact=slug).exists():
            return _bad_request(f"Phòng ban với slug '{slug}' đã tồn tại.")

        raw_owner_id = request.data.get("owner_id")
        if raw_owner_id is not None and str(raw_owner_id).strip() != "":
            try:
                owner_uuid = uuid.UUID(str(raw_owner_id).strip())
            except (ValueError, TypeError):
                return _bad_request("owner_id không hợp lệ.")
            owner = User.objects.filter(pk=owner_uuid, is_bot=False).first()
            if owner is None:
                return _bad_request("Người phụ trách phòng ban không tồn tại.")
        else:
            owner = request.user

        with transaction.atomic():
            ws = Workspace.objects.create(
                name=name,
                slug=slug,
                owner=owner,
                timezone="Asia/Ho_Chi_Minh",
            )
            members_to_ensure = [owner]
            if request.user.id != owner.id:
                members_to_ensure.append(request.user)

            for m_user in members_to_ensure:
                if m_user.is_bot:
                    continue
                WorkspaceMember.objects.update_or_create(
                    workspace=ws,
                    member=m_user,
                    deleted_at=None,
                    defaults={
                        "role": 20,
                        "company_role": "Trưởng đơn vị" if m_user.id == owner.id else "Quản trị hệ thống",
                        "is_active": True,
                    },
                )

            members_count = WorkspaceMember.objects.filter(
                workspace=ws,
                is_active=True,
                deleted_at__isnull=True,
                member__is_bot=False,
            ).count()

        return Response(_serialize_department_option(ws, members_count), status=status.HTTP_201_CREATED)
