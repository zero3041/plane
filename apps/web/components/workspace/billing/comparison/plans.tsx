/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { ChatOutline, MailOutline } from "@makeplane/propel/icons";
// plane imports
import { useTranslation } from "@plane/i18n";
import type { TTranslationStore } from "@plane/i18n";
import { EProductSubscriptionEnum } from "@plane/types";
import { cn } from "@plane/utils";

export type TPlanFeatureData = React.ReactNode | boolean | null;

// TODO: we should change this type and use TProductSubscriptionType instead. Need changes in common constants.
export type TPlanePlans = "free" | "one" | "pro" | "business" | "enterprise";

export type TPlanDetail = {
  id: EProductSubscriptionEnum;
  name: React.ReactNode;
  monthlyPrice?: number;
  yearlyPrice?: number;
  monthlyPriceSecondaryDescription?: React.ReactNode;
  yearlyPriceSecondaryDescription?: React.ReactNode;
  buttonCTA?: React.ReactNode;
  isActive: boolean;
};

type TPlanFeatureDetails = {
  title: React.ReactNode;
  description?: React.ReactNode;
  selfHostedDescription?: React.ReactNode;
  comingSoon?: boolean;
  selfHostedOnly?: boolean;
  cloud: Record<TPlanePlans, TPlanFeatureData>;
  "self-hosted"?: Record<TPlanePlans, TPlanFeatureData>;
};

type TPlansComparisonDetails = {
  id: string;
  title: React.ReactNode;
  comingSoon?: boolean;
  cloudOnly?: boolean;
  selfHostedOnly?: boolean;
  features: TPlanFeatureDetails[];
};

type TTranslate = TTranslationStore["t"];

type PlanePlans = {
  planDetails: Record<TPlanePlans, TPlanDetail>;
  planHighlights: Record<TPlanePlans, string[]>;
  planComparison: TPlansComparisonDetails[];
};

function ForumIcon({ className }: { className?: string }) {
  return <ChatOutline className={cn(className, "size-5 text-secondary")} />;
}

export function ComingSoonBadge({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "w-fit rounded-sm bg-accent-primary px-1.5 py-0.5 text-9 font-semibold whitespace-nowrap text-on-color uppercase",
        className
      )}
    >
      {t("common.coming_soon")}
    </span>
  );
}

export const PLANS_LIST: TPlanePlans[] = ["free", "one", "pro", "business", "enterprise"];

export const getPlansComparisonList = (t: TTranslate): TPlansComparisonDetails[] => [
  {
    id: "project-work-tracking",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.project_work_tracking"),
    features: [
      {
        title: t("common.projects"),
        description: "Tạo dự án để quản lý mục công việc, chu kỳ và mô-đun.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.work_items"),
        description: "Tạo mục công việc, đặt thuộc tính để theo dõi và thêm vào chu kỳ hoặc mô-đun.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.comments"),
        description: "Phản hồi mục công việc, nhắc tên thành viên và thảo luận ngay trong Plane.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.cycles"),
        description: "Theo dõi công việc theo các chu kỳ có độ dài khác nhau.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.modules"),
        description: "Nhóm các công việc liên quan vào mô-đun và chỉ định người phụ trách riêng.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Intake",
        description: "Xem đề xuất và phản hồi từ người xem hoặc khách trong Intake trước khi đưa vào dự án.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.estimates"),
        description: "Ước lượng công sức bằng điểm theo hệ thống phù hợp với bạn.",
        cloud: {
          free: t("workspace_settings.settings.billing_and_plans.comparison.values.basic"),
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.basic"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.advanced"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.advanced"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.advanced"),
        },
      },
    ],
  },
  {
    id: "project-work-management",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.project_work_management"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.bulk_ops"),
        description: "Thêm nhiều mục vào chu kỳ hoặc mô-đun, chuyển chúng hoặc sửa thuộc tính cùng lúc.",
        cloud: {
          free: false,
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.limited_props"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.all_props"),
          business: (
            <span className="flex flex-col items-end gap-1 lg:items-center">
              <ComingSoonBadge />
              {t("workspace_settings.settings.billing_and_plans.comparison.values.work_item_transfers_conversions")}
            </span>
          ),
          enterprise: (
            <span className="flex flex-col items-end gap-1 lg:items-center">
              <ComingSoonBadge />
              {t("workspace_settings.settings.billing_and_plans.comparison.values.work_item_transfers_conversions")}
            </span>
          ),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.time_tracking_worklogs"),
        description: "Ghi thời gian cho từng mục công việc, xem báo cáo tổng hợp và lọc theo nhu cầu.",
        cloud: {
          free: false,
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.basic"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.historical_timesheets"),
          business: t(
            "workspace_settings.settings.billing_and_plans.comparison.values.historical_timesheets_approvals"
          ),
          enterprise: t(
            "workspace_settings.settings.billing_and_plans.comparison.values.historical_timesheets_approvals"
          ),
        },
      },
      {
        title: "Active Cycles",
        description: "Xem mọi chu kỳ đang chạy trong tất cả dự án hoặc trong một dự án.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("work_item_types.label"),
        description: "Tạo loại mục công việc và thuộc tính riêng.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.custom_properties"),
        description: "Tạo thuộc tính riêng và áp dụng cho không gian làm việc hoặc dự án.",
        cloud: {
          free: false,
          one: false,
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.project_level_custom_properties"),
          business: t(
            "workspace_settings.settings.billing_and_plans.comparison.values.workspace_level_properties_rollups"
          ),
          enterprise: t(
            "workspace_settings.settings.billing_and_plans.comparison.values.workspace_level_properties_rollups"
          ),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.dependencies_in_gantt"),
        description: "Điều chỉnh trực quan mốc thời gian của các mục phụ thuộc trên biểu đồ Gantt.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.work_item_transfers"),
        description: "Chuyển mục công việc sang dự án hoặc chu kỳ khác.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.auto_transfer_cycle_work_items"),
        description: "Chuyển mục chưa hoàn thành sang chu kỳ tiếp theo hoặc trạng thái mặc định của dự án.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.epics"),
        description: "Tổ chức công việc dài hạn trong các Epic gồm mục công việc, chu kỳ và mô-đun.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.initiatives"),
        description: "Tạo sáng kiến để tập hợp nhiều Epic.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.checkpoints"),
        description: "Đặt mốc cho dự án, Epic và sáng kiến để theo dõi tiến độ.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.module_overview"),
        description: "Xem chi tiết và biểu đồ tiến độ của từng mô-đun.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.auto_assignment_in_modules"),
        description: "Chọn quy tắc giao việc trong mô-đun: tuần tự, luân phiên hoặc theo năng lực.",
        cloud: {
          free: false,
          one: false,
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.linear"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.round_robin_capacity"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.round_robin_capacity"),
        },
      },
      // {
      //   title: "Tổng quan dự án",
      //   description: "Xem nhanh dự án cùng các chỉ số quan trọng.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: true,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.project_visibility"),
        description:
          "Dự án công khai cho mọi người truy cập. Dự án riêng tư cần được duyệt để tham gia. Dự án bí mật không hiển thị với người ngoài.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.state_of_projects"),
        description: "Xem dự án theo trạng thái để nhận biết dự án cần chú ý và dự án đúng tiến độ.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Cập nhật dự án",
      //   description:
      //     "Keep stakeholders in the loop with a dedicated\nspace for updates that everyone in the project can\nsee.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: true,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.predefined_work_item_templates"),
        description: "Chọn mẫu mục công việc có sẵn với loại và thuộc tính phù hợp từng nhu cầu.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.teamspace_cycles"),
        description: "Xem nhiều chu kỳ của nhiều dự án cùng lúc.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("templates.settings.options.project.label"),
        description: "Lưu trạng thái, quy trình, tự động hóa và cài đặt dự án thành mẫu.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.baselines_and_deviations"),
        description: "Đặt kế hoạch gốc cho tiến độ dự án và theo dõi sai lệch.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.scheduled_comms"),
        description: "Lên lịch gửi báo cáo, thông báo và tin nhắn đến công cụ bên ngoài.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.intake_assignees"),
        description: "Tự động giao mục Intake đã duyệt cho thành viên mặc định.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.custom_slas"),
        description: "Đặt cam kết thời gian xử lý cho các mục công việc cần gấp.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.intake_forms"),
        description: "Nhận mục công việc vào Intake từ biểu mẫu web bên ngoài.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.emails_for_intake"),
        description: "Dùng địa chỉ email để gửi mục công việc trực tiếp vào Intake của dự án.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "visualization",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.visualization"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.layouts"),
        description: "Chọn bố cục danh sách, bảng, lịch, Gantt hoặc bảng tính cho mục công việc.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("common.views"),
        description: "Lưu cách sắp xếp, bộ lọc và hiển thị thành một chế độ xem.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.shared_views"),
        description: "Chọn thành viên để chia sẻ chế độ xem.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.publish_views"),
        description: "Đưa chế độ xem lên Internet để khách hàng tương tác.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.dashboards_and_widgets"),
        description: "Tạo bảng điều khiển riêng với tiện ích và loại dữ liệu tùy chỉnh.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "analytics-reports",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.analytics_reports"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.progress_charts"),
        description: "Theo dõi tiến độ chu kỳ và mô-đun ngay trong Plane mà không cần mở bảng phân tích.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.cycle_reports"),
        description: "Xem báo cáo trong và sau chu kỳ; mở lại bất kỳ lúc nào qua liên kết cố định.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.insights"),
        description: "Phân tích quá khứ, theo yêu cầu và dự báo.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Dòng thời gian dự án",
      //   description: "Quay lại dòng thời gian để xem trạng thái dự án tại từng thời điểm.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: false,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.advanced_pages_analytics"),
        description: "Xem ai đã đọc, chia sẻ và bình luận trên trang cùng các thông tin hữu ích khác.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.custom_reports"),
        description: "Tạo báo cáo theo mọi chiều dữ liệu và chỉ số của dự án hoặc không gian làm việc.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "navigation",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.navigation"),
    features: [
      {
        title: "Power K",
        description: "Dùng bàn phím để truy cập nhanh hầu hết chức năng trong Plane.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Tìm kiếm",
      //   description: "Tìm kiếm bằng ngôn ngữ tự nhiên, toán tử hoặc PQL",
      //   cloud: {
      //     free: "Basic text search",
      //     one: "Basic text search",
      //     pro: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //     business: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //     enterprise: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //   },
      // },
      {
        title: "PQL",
        description: "Viết truy vấn Plane với các toán tử logic; sắp tới hỗ trợ ngôn ngữ tự nhiên.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "workspace-user-management",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.workspace_user_management"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.member_limit"),
        description: "Số người có thể dùng tính năng quản lý dự án và công việc",
        selfHostedDescription: "Số người dùng mà hạ tầng tiêu chuẩn hỗ trợ\nMở rộng hạ tầng để có thêm người dùng",
        cloud: {
          free: "12",
          one: "",
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
        },
        "self-hosted": {
          free: "~50",
          one: "~50",
          pro: "~200",
          business: "~200",
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.roles"),
        description: "Chọn một trong bốn vai trò có sẵn hoặc tạo vai trò riêng với phân quyền RBAC.",
        cloud: {
          free: t("workspace_settings.settings.billing_and_plans.comparison.values.basic"),
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.basic"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.predefined_roles"),
          business: "RBAC",
          enterprise: "GAC",
        },
      },
      {
        title: t("common.guests"),
        description: "Cho phép một số người xem toàn bộ dự án hoặc chỉ mục công việc của họ.",
        cloud: {
          free: false,
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.five_per_paid_member"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.five_per_paid_member"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.five_per_paid_member"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.five_per_paid_member"),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.approvals"),
        description: "Chỉ định quản trị viên phê duyệt không gian làm việc, dự án và loại mục công việc.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.admin_interface"),
        description: "Xem tổng quan quản trị để quản lý cài đặt không gian làm việc và dự án.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.workspace_activity_logs"),
        description: "Xem và lọc nhật ký hoạt động của toàn bộ không gian làm việc.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.api_audit_logs"),
        description: "Xem nhật ký kiểm toán toàn bộ không gian làm việc và dùng API cho hệ thống tuân thủ.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "automations-workflows",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.automations_workflows"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.trigger_and_action"),
        description: "Chọn điều kiện kích hoạt và hành động cho mỗi luồng tự động hóa.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.decisions_and_loops"),
        description: "Dùng hành động làm điều kiện kích hoạt tiếp theo trong luồng tự động hóa.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.number_of_automations"),
        description: "Tổng số luồng tự động hóa trong không gian làm việc",
        cloud: {
          free: false,
          one: false,
          pro: "5,000",
          business: "10,000",
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
        },
      },
    ],
  },
  {
    id: "knowledge-management",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.knowledge_management"),
    features: [
      {
        title: t("common.pages"),
        description: "Xây dựng kho tri thức dễ truy cập và chia sẻ cho nhóm.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.realtime_collab"),
        description: "Cùng thành viên trong dự án, nhóm hoặc không gian làm việc chỉnh sửa trang.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.work_item_embeds"),
        description: "Nhúng mục công việc từ dự án mà bạn là thành viên.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.link_to_work_items"),
        description: "Liên kết trang vào phần riêng trong chi tiết mục công việc.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("publish"),
        description: "Xuất bản trang cho người ngoài xem và bình luận mà không cần đăng nhập.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Wiki",
        description: "Tạo wiki hoặc kho tri thức toàn công ty mà không cần tạo dự án.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.exports.title"),
        description: "Xuất nội dung trang thành PDF hoặc tài liệu tương thích Word.",
        cloud: {
          free: false,
          one: false,
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.one_download_at_a_time"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.queued_downloads"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.queued_downloads"),
        },
      },
      {
        title: t("common.templates"),
        description: "Dùng trang làm mẫu cho dự án, nhóm hoặc không gian làm việc.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.versions"),
        description: "Xem và khôi phục các phiên bản đã chỉnh sửa của trang.",
        cloud: {
          free: false,
          one: false,
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.two_days"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.three_months"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.unlimited"),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.databases_formulas"),
        description: "Thêm cơ sở dữ liệu và công thức vào trang cùng văn bản, hình ảnh và nội dung khác.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("wiki.upgrade_flow.tabs.nested_pages"),
        description: "Tổ chức các trang con trong trang cha để hiển thị thông tin theo từng lớp.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.word_compatible_other_formats"),
          enterprise: t(
            "workspace_settings.settings.billing_and_plans.comparison.values.word_compatible_other_formats"
          ),
        },
      },
    ],
  },
  {
    id: "importers",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.importers"),
    features: [
      {
        title: "Jira",
        description: "Nhập mục công việc và thành viên từ Jira.",
        cloud: {
          free: t("workspace_settings.settings.billing_and_plans.comparison.values.without_custom_props"),
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.without_custom_props"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
        },
      },
      {
        title: "GitHub",
        description: "Nhập mục công việc và thành viên từ GitHub.",
        cloud: {
          free: t("workspace_settings.settings.billing_and_plans.comparison.values.without_custom_props"),
          one: t("workspace_settings.settings.billing_and_plans.comparison.values.without_custom_props"),
          pro: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.with_custom_props"),
        },
      },
    ],
  },
  {
    id: "integrations",
    title: t("integrations.integrations"),
    comingSoon: true,
    features: [
      {
        title: "GitHub",
        description: "Đồng bộ mục công việc và trạng thái giữa Plane và GitHub theo cả hai chiều.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Slack",
        description: "Nhận hoạt động Plane trong Slack và dùng lệnh / để thao tác với Plane.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Zapier",
        description: "Tạo quy tắc tự động hóa nếu–thì bằng Zapier.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Zendesk",
        description: "Tạo mục công việc Plane từ ticket Zendesk.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Freshdesk",
        description: "Tạo mục công việc Plane từ ticket Freshdesk.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "storage",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.storage"),
    cloudOnly: true,
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.space"),
        description: "Tổng dung lượng lưu trữ cho mỗi không gian làm việc",
        cloud: {
          free: "5GB",
          one: false,
          pro: "1 TB",
          business: "5 TB",
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.custom"),
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.max_file_size"),
        description: "Giới hạn tải tệp lên không gian làm việc",
        cloud: {
          free: "5 MB",
          one: false,
          pro: "100 MB",
          business: "200 MB",
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.custom"),
        },
      },
    ],
  },
  {
    id: "security",
    title: t("security"),
    features: [
      {
        title: "SAML",
        description: "Dùng tích hợp SAML chính thức để bảo mật Plane với mọi nhà cung cấp danh tính.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "OIDC",
        description: "Dùng tích hợp OIDC chính thức để bảo mật Plane với mọi nhà cung cấp danh tính.",
        selfHostedOnly: true,
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.domain_security"),
        description: "Chọn các tên miền được phép đăng nhập vào Plane hoặc chỉ cho phép một tên miền.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.two_factor_and_passkeys"),
        description: "Bảo vệ không gian làm việc bằng xác thực hai yếu tố và khóa truy cập.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.password_policy"),
        description: "Đặt chính sách mật khẩu phù hợp yêu cầu tuân thủ.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "LDAP",
        description: "Dùng tích hợp LDAP chính thức để bảo mật Plane bằng máy chủ LDAP của bạn.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: false,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "self-hosted",
    title: t("workspace_settings.settings.billing_and_plans.comparison.sections.self_hosted"),
    selfHostedOnly: true,
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.god_mode"),
        description: "Quản lý máy chủ Plane tự lưu trữ qua giao diện quản trị.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.one_click_deployment"),
        description: "Cài đặt và triển khai Plane trên đám mây riêng bằng một lệnh.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.digital_ocean_app"),
        description: "Cài ứng dụng Plane tương thích DigitalOcean từ Marketplace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.heroku_app"),
        description: "Cài ứng dụng Plane tương thích Heroku và triển khai dễ dàng.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "AWS AMI",
        description: "Cài ứng dụng tương thích AMI từ AWS Marketplace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.private_deployments"),
        description: "Sử dụng Plane Cloud trên đám mây riêng do Plane quản lý.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: false,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "support",
    title: t("support"),
    features: [
      {
        title: t("workspace_settings.settings.billing_and_plans.comparison.features.channels"),
        description: "Truy cập các kênh hỗ trợ theo gói của bạn.",
        cloud: {
          free: (
            <>
              <ForumIcon className="size-4" />
            </>
          ),
          one: (
            <div className="flex items-center gap-1">
              <MailOutline className="size-4 flex-shrink-0" />
              <ForumIcon className="size-4 flex-shrink-0" />
            </div>
          ),
          pro: (
            <div className="flex items-center gap-1">
              <MailOutline className="size-4 flex-shrink-0" />
              <ForumIcon className="size-4 flex-shrink-0" />
              <ChatOutline className="size-4 flex-shrink-0" />
            </div>
          ),
          business: t("workspace_settings.settings.billing_and_plans.comparison.values.full_suite_services"),
          enterprise: t("workspace_settings.settings.billing_and_plans.comparison.values.full_suite_services"),
        },
      },
      {
        title: "SLA",
        description: (
          <>
            Nhận SLA phù hợp cho doanh nghiệp với các gói cao hơn. SLA được áp dụng theo mức ưu tiên của mục công việc
            và cấp gói, có thể{" "}
            <a href="https://plane.so/talk-to-sales" target="_blank" rel="noopener noreferrer" className="underline">
              gửi yêu cầu
            </a>
            .
          </>
        ),
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
];

export const getPlanePlans = (t: TTranslate): PlanePlans => ({
  planDetails: {
    free: {
      id: EProductSubscriptionEnum.FREE,
      name: "Free",
      monthlyPrice: 0,
      yearlyPrice: 0,
      isActive: true,
    },
    one: {
      id: EProductSubscriptionEnum.ONE,
      name: "One",
      monthlyPrice: 799,
      yearlyPrice: 799,
      monthlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.per_workspace"),
      yearlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.per_workspace"),
      buttonCTA: t("common.upgrade"),
      isActive: false,
    },
    pro: {
      id: EProductSubscriptionEnum.PRO,
      name: "Pro",
      monthlyPrice: 8,
      yearlyPrice: 6,
      monthlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_monthly"),
      yearlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_yearly"),
      buttonCTA: t("common.upgrade"),
      isActive: true,
    },
    business: {
      id: EProductSubscriptionEnum.BUSINESS,
      name: "Business",
      monthlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_monthly"),
      yearlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_yearly"),
      buttonCTA: t("common.upgrade_cta.talk_to_sales"),
      isActive: false,
    },
    enterprise: {
      id: EProductSubscriptionEnum.ENTERPRISE,
      name: "Enterprise",
      monthlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_monthly"),
      yearlyPriceSecondaryDescription: t("workspace_settings.settings.billing_and_plans.comparison.billed_yearly"),
      buttonCTA: t("common.upgrade_cta.talk_to_sales"),
      isActive: false,
    },
  },
  planHighlights: {
    free: [
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.up_to_users", { count: 12 }),
      t("common.pages"),
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.unlimited_projects"),
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.unlimited_cycles_modules"),
    ],
    one: [
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.up_to_users", { count: 50 }),
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.oidc_saml"),
      "Active Cycles",
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.limited_time_tracking"),
    ],
    pro: [
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.unlimited_users"),
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.custom_work_items_properties"),
      t("templates.settings.options.work_item.label"),
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.full_time_tracking"),
    ],
    business: [
      "RBAC",
      t("templates.settings.options.project.label"),
      t("workspace_settings.settings.billing_and_plans.comparison.features.baselines_and_deviations"),
      t("workspace_settings.settings.billing_and_plans.comparison.features.custom_reports"),
    ],
    enterprise: [
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.private_managed_deployments"),
      "GAC",
      t("workspace_settings.settings.billing_and_plans.comparison.highlights.ldap_support"),
      t("workspace_settings.settings.billing_and_plans.comparison.features.databases_formulas"),
    ],
  },
  planComparison: getPlansComparisonList(t),
});
