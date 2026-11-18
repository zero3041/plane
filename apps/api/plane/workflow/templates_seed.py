# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.utils import timezone

from plane.db.models import WorkflowTemplate, WorkflowTemplateVersion

DEFAULT_WORKFLOW_TEMPLATES: list[dict[str, Any]] = [
    {
        "code": "TO_TRINH_CNTT",
        "name": "Tờ trình Chủ trương & Giải pháp CNTT",
        "description": (
            "Quy trình trình ký liên phòng ban cho đề xuất chủ trương, mua sắm hạ tầng, "
            "phần mềm và giải pháp kỹ thuật CNTT."
        ),
        "entity_scope": "ISSUE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "justification",
                "label": "Sự cần thiết & Mục tiêu đầu tư",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "technical_scope",
                "label": "Phạm vi giải pháp kỹ thuật",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "budget_source",
                "label": "Nguồn ngân sách dự kiến",
                "type": "select",
                "required": True,
                "options": [
                    "OPEX - Vận hành CNTT định kỳ",
                    "CAPEX - Đầu tư hạ tầng / Bản quyền",
                    "Ngân sách Dự án chuyển đổi số",
                    "Không phát sinh chi phí",
                ],
            },
            {
                "key": "expected_go_live",
                "label": "Thời gian triển khai dự kiến",
                "type": "date",
                "required": False,
            },
            {
                "key": "risk_level",
                "label": "Mức độ ảnh hưởng hệ thống",
                "type": "select",
                "required": False,
                "options": ["Thấp", "Trung bình", "Cao", "Trọng yếu (Critical)"],
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng bộ phận đề xuất - Ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "dept_head_initial",
                        "name": "Trưởng bộ phận đề xuất - Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận Đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Thẩm định Kỹ thuật CNTT & Kiểm soát Ngân sách",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "it_tech_advisory",
                        "name": "Thẩm định Kỹ thuật CNTT",
                        "department_workspace_slug": "cntt",
                        "department_label": "Phòng CNTT",
                        "action_type": "CO_SIGN_ADVISORY",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": True,
                        "is_mandatory_veto": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "accounting_budget_control",
                        "name": "Kiểm soát Ngân sách Kế toán",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": 1,
                    },
                ],
            },
            {
                "sequence_order": 3,
                "name": "Ban Giám Đốc Phê duyệt",
                "sla_hours": 48,
                "min_amount": 20000000,
                "require_executive": True,
                "nodes": [
                    {
                        "key": "board_final_approve",
                        "name": "Ban Giám Đốc Phê duyệt",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L2_PDF_STAMP",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
        ],
    },
    {
        "code": "BIEN_BAN_NGHIEM_THU",
        "name": "Biên bản Nghiệm thu Bàn giao (UAT / BKNT)",
        "description": (
            "Quy trình ký xác nhận nghiệm thu chất lượng kỹ thuật, xác nhận của đơn vị thụ hưởng "
            "và phê duyệt bàn giao đưa vào vận hành chính thức."
        ),
        "entity_scope": "ISSUE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "contract_reference",
                "label": "Số Hợp đồng / Tờ trình gốc",
                "type": "text",
                "required": True,
            },
            {
                "key": "handover_date",
                "label": "Ngày nghiệm thu bàn giao",
                "type": "date",
                "required": True,
            },
            {
                "key": "acceptance_result",
                "label": "Kết luận nghiệm thu",
                "type": "select",
                "required": True,
                "options": [
                    "Đạt 100% yêu cầu - Đủ điều kiện Go-Live",
                    "Đạt có điều kiện - Khắc phục tồn đọng nhỏ trong bảo hành",
                    "Nghiệm thu từng phần theo giai đoạn",
                ],
            },
            {
                "key": "deliverables_summary",
                "label": "Danh mục hạng mục bàn giao",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "warranty_months",
                "label": "Thời hạn bảo hành / hỗ trợ (tháng)",
                "type": "number",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Xác nhận Chất lượng & Đơn vị Thụ hưởng",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "qa_tech_verify",
                        "name": "Xác nhận Chất lượng QA/Kỹ thuật",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận QA / Kỹ thuật",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "PROJECT_LEAD",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "beneficiary_unit_confirm",
                        "name": "Đơn vị Thụ hưởng Xác nhận",
                        "department_workspace_slug": None,
                        "department_label": "Đơn vị Thụ hưởng",
                        "action_type": "CO_SIGN_ADVISORY",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": True,
                        "is_mandatory_veto": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                ],
            },
            {
                "sequence_order": 2,
                "name": "Trưởng phòng CNTT Thẩm định",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "it_director_review",
                        "name": "Trưởng phòng CNTT Thẩm định",
                        "department_workspace_slug": "cntt",
                        "department_label": "Phòng CNTT",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 3,
                "name": "Lãnh đạo Phụ trách Ký duyệt Bàn giao",
                "sla_hours": 48,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "executive_handover_approve",
                        "name": "Lãnh đạo Phụ trách Ký duyệt Bàn giao",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L2_PDF_STAMP",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
        ],
    },
    {
        "code": "DE_NGHI_THANH_TOAN",
        "name": "Phiếu Đề Nghị Thanh Toán (ĐNTT)",
        "description": (
            "Quy trình kiểm soát chứng từ kế toán, phê duyệt ngân sách Kế toán trưởng "
            "và ký duyệt chi của Ban Giám Đốc."
        ),
        "entity_scope": "DNTT",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "beneficiary_name",
                "label": "Đơn vị / Cá nhân thụ hưởng",
                "type": "text",
                "required": True,
            },
            {
                "key": "bank_account_info",
                "label": "Số tài khoản & Ngân hàng thụ hưởng",
                "type": "text",
                "required": True,
            },
            {
                "key": "payment_method",
                "label": "Hình thức thanh toán",
                "type": "select",
                "required": True,
                "options": [
                    "Chuyển khoản ngân hàng (UNC)",
                    "Tạm ứng / Hoàn ứng công tác",
                    "Tiền mặt tại quỹ",
                ],
            },
            {
                "key": "invoice_number",
                "label": "Số Hóa đơn GTGT / Chứng từ gốc",
                "type": "text",
                "required": False,
            },
            {
                "key": "payment_due_date",
                "label": "Hạn thanh toán theo hợp đồng",
                "type": "date",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng Bộ phận Đề nghị Ký nháy",
                "sla_hours": 16,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "requester_dept_initial",
                        "name": "Trưởng Bộ phận Đề nghị Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận Đề nghị",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Kế toán Thanh toán Kiểm tra Chứng từ",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "ap_accountant_check",
                        "name": "Kế toán Thanh toán Kiểm tra Chứng từ",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Kế toán Thanh toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_MEMBER",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 3,
                "name": "Kế toán Trưởng Kiểm soát Ngân sách",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "chief_accountant_control",
                        "name": "Kế toán Trưởng Kiểm soát Ngân sách",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L2_PDF_STAMP",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 4,
                "name": "Ban Giám Đốc Ký duyệt Chi",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "board_disbursement_approve",
                        "name": "Ban Giám Đốc Ký duyệt Chi",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "signing_level": "L3_CA_DIGITAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
        ],
    },
]


def ensure_default_workflow_templates() -> list[WorkflowTemplate]:
    """Idempotently seed the 3 built-in Vietnamese multi-department workflow templates."""
    seeded: list[WorkflowTemplate] = []
    for spec in DEFAULT_WORKFLOW_TEMPLATES:
        existing = WorkflowTemplate.all_objects.filter(code=spec["code"]).first()
        if existing is not None:
            if existing.deleted_at is not None:
                existing.deleted_at = None
                existing.save(update_fields=["deleted_at", "updated_at"])
            if existing.active_version_id is None:
                version = existing.versions.order_by("-version_number").first()
                if version is None:
                    version = WorkflowTemplateVersion.objects.create(
                        template=existing,
                        version_number=1,
                        stages=spec["stages"],
                        form_schema=spec["form_schema"],
                        published_at=timezone.now(),
                    )
                existing.active_version = version
                existing.latest_version_number = version.version_number
                existing.save(update_fields=["active_version", "latest_version_number", "updated_at"])
            seeded.append(existing)
            continue

        with transaction.atomic():
            template = WorkflowTemplate.objects.create(
                code=spec["code"],
                name=spec["name"],
                description=spec["description"],
                entity_scope=spec["entity_scope"],
                is_system=spec["is_system"],
                is_active=spec["is_active"],
                latest_version_number=1,
            )
            version = WorkflowTemplateVersion.objects.create(
                template=template,
                version_number=1,
                stages=spec["stages"],
                form_schema=spec["form_schema"],
                published_at=timezone.now(),
            )
            template.active_version = version
            template.save(update_fields=["active_version", "updated_at"])
            seeded.append(template)

    return seeded
