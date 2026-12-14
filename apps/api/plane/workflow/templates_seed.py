# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.utils import timezone

from plane.db.models import WorkflowTemplate, WorkflowTemplateVersion

SYSTEM_TEMPLATE_DISPLAY_ORDER: tuple[str, ...] = (
    "TO_TRINH_NOI_BO_VAN_MINH",
)

DEFAULT_WORKFLOW_TEMPLATES: list[dict[str, Any]] = [
    {
        "code": "TRINH_KY_TU_CHON",
        "name": "Phiếu Trình Ký Đa Phòng Ban Tự Chọn (Linh hoạt)",
        "description": (
            "Mẫu trình ký đa năng dành cho toàn bộ 12 phòng ban chủ động thiết kế lộ trình ký nháy, "
            "lấy ý kiến thẩm định liên phòng ban song song hoặc tuần tự và trình Lãnh đạo phê duyệt."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "document_category",
                "label": "Phân loại văn bản trình ký",
                "type": "select",
                "required": True,
                "options": [
                    "Tờ trình / Đề xuất công việc",
                    "Phương án vận hành / kinh doanh",
                    "Công văn / Thông báo nội bộ",
                    "Biên bản xác nhận liên phòng ban",
                    "Hồ sơ khác",
                ],
            },
            {
                "key": "proposal_content",
                "label": "Nội dung đề xuất & Kiến nghị phê duyệt",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "expected_effective_date",
                "label": "Thời hạn áp dụng / hoàn thành mong muốn",
                "type": "date",
                "required": False,
            },
            {
                "key": "related_departments_note",
                "label": "Ghi chú phối hợp các phòng ban liên quan",
                "type": "textarea",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Quản lý trực tiếp / Trưởng bộ phận Ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "direct_manager_initial",
                        "name": "Quản lý trực tiếp / Trưởng bộ phận Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận Đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "DIRECT_MANAGER",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Ban Giám Đốc / Lãnh đạo Phê duyệt",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "board_final_approve",
                        "name": "Ban Giám Đốc / Lãnh đạo Phê duyệt",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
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
        "code": "TO_TRINH_CHU_TRUONG",
        "name": "Tờ trình Chủ trương & Đề xuất Liên Phòng Ban",
        "description": (
            "Quy trình trình xin chủ trương triển khai kế hoạch, chương trình kinh doanh - vận hành, "
            "đổi mới quy trình có lấy ý kiến của Hành chính Tổng hợp, kiểm soát ngân sách Kế toán và phê duyệt BGĐ."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "necessity_and_goal",
                "label": "Căn cứ thực tiễn & Mục tiêu đề xuất",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "execution_plan",
                "label": "Phương án triển khai & Phân công thực hiện",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "budget_source",
                "label": "Nguồn kinh phí thực hiện",
                "type": "select",
                "required": True,
                "options": [
                    "Chi phí vận hành định kỳ",
                    "Chi phí đầu tư phát triển / mở rộng",
                    "Ngân sách chiến dịch / Chương trình chuyên đề",
                    "Không phát sinh chi phí",
                ],
            },
            {
                "key": "expected_start_date",
                "label": "Thời gian dự kiến triển khai",
                "type": "date",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng bộ phận đề xuất Ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "proposing_manager_initial",
                        "name": "Trưởng bộ phận đề xuất Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận Đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "DIRECT_MANAGER",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Thẩm định Hành chính & Kiểm soát Ngân sách",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "admin_general_advisory",
                        "name": "Phòng Hành chính Tổng hợp thẩm định",
                        "department_workspace_slug": "hanh-chinh",
                        "department_label": "Phòng Hành chính Tổng hợp",
                        "action_type": "CO_SIGN_ADVISORY",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": True,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "accounting_budget_control",
                        "name": "Phòng Tài chính - Kế toán kiểm soát ngân sách",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
        "code": "PHIEU_DE_XUAT_MUA_SAM",
        "name": "Phiếu đề xuất mua sắm và cung ứng",
        "description": (
            "Quy trình đề xuất mua sắm vật tư, phụ tùng phương tiện, trang thiết bị văn phòng, dịch vụ "
            "cho toàn bộ các khối Vận tải, CPN, Phòng vé, Du học và Khối Văn phòng."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "items_list",
                "label": "Danh mục hàng hóa / dịch vụ & Số lượng đề xuất",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "purpose",
                "label": "Mục đích sử dụng & Đơn vị thụ hưởng",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "needed_by_date",
                "label": "Thời hạn cần cung ứng",
                "type": "date",
                "required": True,
            },
            {
                "key": "preferred_vendor",
                "label": "Nhà cung cấp đề xuất / Báo giá tham khảo (nếu có)",
                "type": "text",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng đơn vị đề xuất Ký nháy",
                "sla_hours": 16,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "requester_unit_initial",
                        "name": "Trưởng đơn vị đề xuất Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Đơn vị Đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Thẩm định Mua hàng & Kiểm soát Dự toán",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "procurement_quote_review",
                        "name": "Phòng Mua hàng thẩm định báo giá & NCC",
                        "department_workspace_slug": "muahang",
                        "department_label": "Phòng Mua hàng",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "accounting_budget_control",
                        "name": "Phòng Tài chính - Kế toán kiểm soát dự toán",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                ],
            },
            {
                "sequence_order": 3,
                "name": "Ban Giám Đốc Phê duyệt mua sắm",
                "sla_hours": 36,
                "min_amount": 10000000,
                "require_executive": True,
                "nodes": [
                    {
                        "key": "board_procurement_approve",
                        "name": "Ban Giám Đốc Phê duyệt mua sắm",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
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
        "code": "TRINH_KY_HOP_DONG",
        "name": "Trình ký Hợp đồng / Phụ lục Hợp đồng (HĐKT / PLHĐ)",
        "description": (
            "Quy trình rà soát điều khoản pháp lý, kiểm soát điều khoản thanh toán, "
            "trình Ban Giám Đốc ký kết hợp đồng và Văn thư Hành chính cấp số đóng dấu ban hành."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "partner_name",
                "label": "Tên Đối tác / Nhà cung cấp / Khách hàng",
                "type": "text",
                "required": True,
            },
            {
                "key": "contract_number_draft",
                "label": "Số Hợp đồng / Phụ lục dự kiến",
                "type": "text",
                "required": False,
            },
            {
                "key": "contract_term",
                "label": "Thời hạn hiệu lực hợp đồng",
                "type": "text",
                "required": True,
            },
            {
                "key": "payment_terms",
                "label": "Điều khoản thanh toán & Bảo lãnh",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "key_obligations",
                "label": "Quyền lợi, nghĩa vụ chính & Điều khoản phạt vi phạm",
                "type": "textarea",
                "required": True,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng đơn vị chủ trì Ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "lead_unit_initial",
                        "name": "Trưởng đơn vị chủ trì Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Đơn vị Chủ trì",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Rà soát Pháp lý Hành chính & Kiểm soát Tài chính",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "admin_legal_review",
                        "name": "Phòng Hành chính Tổng hợp rà soát pháp lý",
                        "department_workspace_slug": "hanh-chinh",
                        "department_label": "Phòng Hành chính Tổng hợp",
                        "action_type": "CO_SIGN_ADVISORY",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": True,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "accounting_payment_terms_control",
                        "name": "Phòng Tài chính - Kế toán kiểm soát điều khoản thanh toán",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                ],
            },
            {
                "sequence_order": 3,
                "name": "Ban Giám Đốc Ký duyệt Hợp đồng",
                "sla_hours": 48,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "board_contract_approve",
                        "name": "Ban Giám Đốc Ký duyệt Hợp đồng",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
                        "signing_level": "L3_CA_DIGITAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 4,
                "name": "Văn thư HCTH Cấp số & Ban hành",
                "sla_hours": 16,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "clerical_seal_issue",
                        "name": "Văn thư HCTH Cấp số & Ban hành",
                        "department_workspace_slug": "hanh-chinh",
                        "department_label": "Phòng Hành chính Tổng hợp",
                        "action_type": "CLERICAL_SEAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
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
        "code": "TO_TRINH_NHAN_SU_HANH_CHINH",
        "name": "Tờ trình Nhân sự / Điều động / Chế độ Chính sách",
        "description": (
            "Quy trình đề xuất tuyển dụng bổ sung định biên, điều chuyển nhân sự liên khu vực, "
            "bổ nhiệm, chế độ đãi ngộ và khen thưởng - kỷ luật."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {
                "key": "proposal_category",
                "label": "Loại đề xuất nhân sự",
                "type": "select",
                "required": True,
                "options": [
                    "Tuyển dụng bổ sung",
                    "Điều chuyển nội bộ",
                    "Bổ nhiệm - Đề bạt",
                    "Chế độ đãi ngộ",
                    "Kỷ luật - Khen thưởng",
                ],
            },
            {
                "key": "target_personnel",
                "label": "Nhân sự / Vị trí chức danh áp dụng",
                "type": "text",
                "required": True,
            },
            {
                "key": "effective_date",
                "label": "Ngày đề xuất áp dụng",
                "type": "date",
                "required": True,
            },
            {
                "key": "reason_detail",
                "label": "Lý do chi tiết & Đánh giá của đơn vị",
                "type": "textarea",
                "required": True,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng đơn vị đề xuất Ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "requester_unit_initial",
                        "name": "Trưởng đơn vị đề xuất Ký nháy",
                        "department_workspace_slug": None,
                        "department_label": "Đơn vị Đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "ORIGIN_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Thẩm định Nhân sự & Quỹ lương Tài chính",
                "sla_hours": 36,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "hr_policy_headcount_control",
                        "name": "Phòng Nhân sự thẩm định định biên & quy chế",
                        "department_workspace_slug": "nhan-su",
                        "department_label": "Phòng Nhân sự",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": True,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    },
                    {
                        "key": "finance_payroll_advisory",
                        "name": "Phòng Tài chính - Kế toán thẩm định quỹ lương",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "CO_SIGN_ADVISORY",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": True,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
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
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "board_hr_approve",
                        "name": "Ban Giám Đốc Phê duyệt",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "key": "accounting_budget_control",
                        "name": "Kế toán Trưởng Kiểm soát Ngân sách",
                        "department_workspace_slug": "ke-toan",
                        "department_label": "Phòng Tài chính - Kế toán",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": True,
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
                        "is_locked_governance": False,
                        "signing_level": "L3_CA_DIGITAL",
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
        "name": "Biên bản nghiệm thu và bàn giao",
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
                        "name": "Xác nhận chất lượng và kỹ thuật",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận đảm bảo chất lượng / Kỹ thuật",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                    "Chi phí vận hành CNTT định kỳ",
                    "Chi phí đầu tư hạ tầng / bản quyền",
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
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
                        "is_locked_governance": False,
                        "signing_level": "L2_PDF_STAMP",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
        ],
    },
]

LEGACY_SYSTEM_TEMPLATE_CODES = tuple(spec["code"] for spec in DEFAULT_WORKFLOW_TEMPLATES)

# One company-wide starter form based on VM.KD-QT.03-01 / 06.10.26 TT - CNTT.
# Keep the former built-in rows in the database for historical instances, but stop
# offering them for new proposals so creators learn one simple workflow.
DEFAULT_WORKFLOW_TEMPLATES = [
    {
        "code": "TO_TRINH_NOI_BO_VAN_MINH",
        "name": "Tờ trình nội bộ Văn Minh",
        "description": (
            "Mẫu VM.KD-QT.03-01 theo hồ sơ tham khảo: khổ A4, nội dung cỡ chữ 12, bốn mục I–IV, "
            "phần nội dung và ý kiến phê duyệt bố trí hai cột, có chữ ký Phó Trưởng bộ phận và Người đề xuất."
        ),
        "entity_scope": "STANDALONE",
        "is_system": True,
        "is_active": True,
        "form_schema": [
            {"key": "purpose", "label": "I. Mục đích", "type": "textarea", "required": True},
            {"key": "proposal_content", "label": "II. Nội dung", "type": "textarea", "required": True},
            {
                "key": "proposal_plan",
                "label": "III. Phương án đề xuất",
                "type": "textarea",
                "required": True,
            },
            {
                "key": "effective_date",
                "label": "IV. Hiệu lực áp dụng",
                "type": "text",
                "required": False,
            },
        ],
        "stages": [
            {
                "sequence_order": 1,
                "name": "Trưởng bộ phận trình ký nháy",
                "sla_hours": 24,
                "min_amount": None,
                "require_executive": False,
                "nodes": [
                    {
                        "key": "direct_manager_initial",
                        "name": "Quản lý trực tiếp / Trưởng bộ phận",
                        "department_workspace_slug": None,
                        "department_label": "Bộ phận đề xuất",
                        "action_type": "REVIEW_INITIAL",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": False,
                        "is_locked_governance": False,
                        "signing_level": "L1_INTERNAL",
                        "resolver_type": "DIRECT_MANAGER",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
            {
                "sequence_order": 2,
                "name": "Tổng Giám đốc phê duyệt",
                "sla_hours": 48,
                "min_amount": None,
                "require_executive": True,
                "nodes": [
                    {
                        "key": "board_final_approve",
                        "name": "Tổng Giám đốc",
                        "department_workspace_slug": "ban-giam-doc",
                        "department_label": "Ban Giám Đốc",
                        "action_type": "FINAL_APPROVE",
                        "quorum_mode": "ANY_ONE",
                        "quorum_required": 1,
                        "is_advisory_only": False,
                        "is_mandatory_veto": True,
                        "is_locked_governance": True,
                        "signing_level": "L2_PDF_STAMP",
                        "resolver_type": "TARGET_WORKSPACE_ADMIN",
                        "explicit_user_ids": [],
                        "min_amount": None,
                    }
                ],
            },
        ],
    }
]


def ensure_default_workflow_templates() -> list[WorkflowTemplate]:
    """Idempotently seed the single company-wide starter form."""
    WorkflowTemplate.objects.filter(code__in=LEGACY_SYSTEM_TEMPLATE_CODES, is_active=True).update(is_active=False)
    seeded: list[WorkflowTemplate] = []
    for spec in DEFAULT_WORKFLOW_TEMPLATES:
        existing = WorkflowTemplate.all_objects.select_related("active_version").filter(code=spec["code"]).first()
        if existing is not None:
            dirty_fields: list[str] = []
            if existing.deleted_at is not None:
                existing.deleted_at = None
                dirty_fields.append("deleted_at")
            if existing.is_system:
                for field in ("name", "description"):
                    if getattr(existing, field) != spec[field]:
                        setattr(existing, field, spec[field])
                        dirty_fields.append(field)

            version = existing.active_version or existing.versions.order_by("-version_number").first()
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
                dirty_fields.extend(["active_version", "latest_version_number"])
            elif int(existing.latest_version_number or 1) == 1 and version.version_number == 1:
                # Refresh unedited v1 system seed definitions (e.g., governance flags on DE_NGHI_THANH_TOAN)
                if version.stages != spec["stages"] or version.form_schema != spec["form_schema"]:
                    version.stages = spec["stages"]
                    version.form_schema = spec["form_schema"]
                    version.save(update_fields=["stages", "form_schema", "updated_at"])
                if existing.active_version_id is None:
                    existing.active_version = version
                    dirty_fields.append("active_version")

            if dirty_fields:
                dirty_fields.append("updated_at")
                existing.save(update_fields=list(dict.fromkeys(dirty_fields)))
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
