/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type {
  IApprovalDecisionPayload,
  IApprovalFieldDiffItem,
  IApprovalInstanceDetail,
  IApprovalRound,
  IApprovalUserSummary,
  IApprovalWorkspaceSummary,
  IWorkflowDirectoryResponse,
  IWorkflowNodeDefinition,
  IWorkflowStageDefinition,
  IWorkflowTemplate,
  TApprovalDecision,
  TApprovalInstanceStatus,
  TApprovalQuorumMode,
  TApprovalResolverType,
  TApprovalSigningLevel,
  TApprovalStageStatus,
  TApprovalStepActionType,
  TStepUpAuthMethod,
} from "@plane/types";

export interface IDecisionButtonSpec {
  decision: IApprovalDecisionPayload["decision"];
  label: string;
  tone: "primary" | "advisory" | "warning" | "danger";
  usesInitialsPreview: boolean;
  allowsDocumentNumber: boolean;
  requiresComment: boolean;
}

export interface IAdvisoryCallout {
  taskId: string;
  departmentName: string;
  actorName: string;
  comment: string;
  decidedAt: string | null;
}

export interface IFormattedDiffRow {
  key: string;
  field: string;
  fieldLabel: string;
  oldText: string;
  newText: string;
}

const FIELD_LABELS: Record<string, string> = {
  title: "Tiêu đề tờ trình",
  summary: "Tóm tắt nội dung",
  total_amount: "Tổng giá trị (VNĐ)",
  dntt_reference_number: "Mã tham chiếu ĐNTT",
  submitter_full_name: "Người trình ký",
  require_executive: "Trình Ban Giám Đốc",
  document_number: "Số văn bản ban hành",
  document_category: "Phân loại văn bản",
  proposal_content: "Nội dung đề xuất",
  proposal_plan: "Phương án đề xuất",
  effective_date: "Hiệu lực áp dụng",
  expected_effective_date: "Thời hạn áp dụng",
  related_departments_note: "Đơn vị phối hợp",
  necessity_and_goal: "Căn cứ thực tiễn & mục tiêu",
  execution_plan: "Phương án triển khai",
  expected_start_date: "Thời gian dự kiến triển khai",
  items_list: "Danh sách hàng hóa / dịch vụ",
  purpose: "Mục đích trình ký / sử dụng",
  needed_by_date: "Ngày cần hàng hóa / dịch vụ",
  preferred_vendor: "Nhà cung cấp đề xuất",
  partner_name: "Đối tác",
  contract_number_draft: "Số hợp đồng dự thảo",
  contract_term: "Thời hạn hợp đồng",
  payment_terms: "Điều khoản thanh toán",
  key_obligations: "Nghĩa vụ chính",
  proposal_category: "Loại đề xuất nhân sự",
  target_personnel: "Nhân sự liên quan",
  reason_detail: "Lý do / căn cứ",
  beneficiary_name: "Đơn vị thụ hưởng",
  bank_account_info: "Thông tin tài khoản nhận tiền",
  payment_method: "Phương thức thanh toán",
  invoice_number: "Số hóa đơn",
  payment_due_date: "Hạn thanh toán",
  contract_reference: "Hợp đồng liên quan",
  handover_date: "Ngày bàn giao",
  acceptance_result: "Kết quả nghiệm thu",
  deliverables_summary: "Hạng mục bàn giao",
  warranty_months: "Thời hạn bảo hành (tháng)",
  justification: "Sự cần thiết & mục tiêu đầu tư",
  technical_scope: "Phạm vi giải pháp kỹ thuật",
  budget_source: "Nguồn ngân sách",
  expected_go_live: "Thời gian triển khai dự kiến",
  risk_level: "Mức độ ảnh hưởng hệ thống",
};

export function formatVndAmount(amount: string | number | null | undefined, currency = "VND"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const raw = typeof amount === "number" ? String(amount) : amount.trim();
  if (!raw) return "—";
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return raw;
  const formatted = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 0,
  }).format(Math.round(parsed));
  return currency === "VND" || !currency ? `${formatted} ₫` : `${formatted} ${currency}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function truncateHash(hash: string | null | undefined, length = 10): string {
  if (!hash) return "—";
  return hash.length <= length ? hash : hash.slice(0, length);
}

export function formatDateTimeVi(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getInstanceStatusMeta(status: TApprovalInstanceStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "DRAFT":
      return { label: "Bản nháp", badgeClass: "bg-layer-1 text-secondary border-subtle" };
    case "PENDING":
      return { label: "Đang trình ký", badgeClass: "bg-accent-subtle text-accent-primary border-accent-strong/30" };
    case "CLARIFICATION_NEEDED":
      return {
        label: "Chờ giải trình",
        badgeClass: "bg-warning-subtle text-warning-primary border-warning-primary/30",
      };
    case "CHANGES_REQUESTED":
      return {
        label: "Yêu cầu chỉnh sửa",
        badgeClass: "bg-warning-subtle text-warning-primary border-warning-primary/30",
      };
    case "APPROVED":
      return { label: "Đã phê duyệt", badgeClass: "bg-success-subtle text-success-primary border-success-primary/30" };
    case "REJECTED":
      return { label: "Đã từ chối", badgeClass: "bg-danger-subtle text-danger-primary border-danger-primary/30" };
    case "WITHDRAWN":
      return { label: "Đã rút hồ sơ", badgeClass: "bg-layer-1 text-tertiary border-subtle" };
  }
}

export function getStageStatusMeta(status: TApprovalStageStatus | "REJECTED"): {
  label: string;
  badgeClass: string;
  cardBorderClass: string;
} {
  switch (status) {
    case "ACTIVE":
      return {
        label: "Đang xử lý",
        badgeClass: "bg-accent-subtle text-accent-primary",
        cardBorderClass: "border-accent-strong ring-1 ring-accent-strong/30",
      };
    case "COMPLETED":
      return {
        label: "Hoàn thành",
        badgeClass: "bg-success-subtle text-success-primary",
        cardBorderClass: "border-success-primary/40",
      };
    case "RETURNED":
      return {
        label: "Đã trả về",
        badgeClass: "bg-warning-subtle text-warning-primary",
        cardBorderClass: "border-warning-primary/40",
      };
    case "REJECTED":
      return {
        label: "Từ chối",
        badgeClass: "bg-danger-subtle text-danger-primary",
        cardBorderClass: "border-danger-primary/40",
      };
    case "SKIPPED":
      return {
        label: "Bỏ qua theo ngưỡng",
        badgeClass: "bg-layer-1 text-tertiary",
        cardBorderClass: "border-subtle opacity-75",
      };
    case "UPCOMING":
      return {
        label: "Chờ đến lượt",
        badgeClass: "bg-layer-1 text-secondary",
        cardBorderClass: "border-subtle",
      };
  }
}

export function getDecisionMeta(decision: TApprovalDecision): {
  label: string;
  badgeClass: string;
} {
  switch (decision) {
    case "INITIALED":
      return { label: "Đã ký nháy", badgeClass: "bg-success-subtle text-success-primary" };
    case "APPROVED":
      return { label: "Đã ký duyệt", badgeClass: "bg-success-subtle text-success-primary" };
    case "ADVISORY_NOTED":
      return { label: "Thông qua kèm lưu ý", badgeClass: "bg-warning-subtle text-warning-primary" };
    case "CHANGES_REQUESTED":
      return { label: "Yêu cầu sửa", badgeClass: "bg-warning-subtle text-warning-primary" };
    case "RETURNED_PREV_STEP":
      return { label: "Trả về bước trước", badgeClass: "bg-warning-subtle text-warning-primary" };
    case "REJECTED":
      return { label: "Đã từ chối", badgeClass: "bg-danger-subtle text-danger-primary" };
    case "SUPERSEDED":
      return { label: "Hết hiệu lực", badgeClass: "bg-layer-1 text-tertiary" };
    case "WITHDRAWN":
      return { label: "Đã rút", badgeClass: "bg-layer-1 text-tertiary" };
    case "PENDING":
      return { label: "Chờ ký", badgeClass: "bg-accent-subtle text-accent-primary" };
  }
}

export function getActionTypeLabel(actionType: TApprovalStepActionType): string {
  switch (actionType) {
    case "REVIEW_INITIAL":
      return "Ký nháy xác nhận";
    case "CO_SIGN_ADVISORY":
      return "Tham gia ý kiến";
    case "FINAL_APPROVE":
      return "Ký duyệt chính thức";
    case "CLERICAL_SEAL":
      return "Cấp số & Ban hành";
  }
}

export function getQuorumShortLabel(quorumMode: TApprovalQuorumMode, quorumRequired = 1): string {
  switch (quorumMode) {
    case "ANY_ONE":
      return "1 đại diện";
    case "ALL":
      return "100% đồng thuận";
    case "MAJORITY":
      return "Quá bán >50%";
    case "COUNT":
      return `Tối thiểu ${Math.max(1, quorumRequired)} người`;
  }
}

export function getQuorumBadgeInfo(
  quorumMode: TApprovalQuorumMode,
  quorumRequired = 1,
  isAdvisoryOnly = false,
  isMandatoryVeto = false
): { label: string; badges: Array<{ text: string; className: string }> } {
  let baseLabel = "Tất cả cùng duyệt";
  switch (quorumMode) {
    case "ALL":
      baseLabel = "Tất cả cùng duyệt";
      break;
    case "ANY_ONE":
      baseLabel = "1 người đại diện";
      break;
    case "MAJORITY":
      baseLabel = "Đa số";
      break;
    case "COUNT":
      baseLabel = `Tối thiểu ${quorumRequired} người`;
      break;
  }

  const badges: Array<{ text: string; className: string }> = [
    { text: baseLabel, className: "bg-layer-1 text-secondary" },
  ];
  if (isAdvisoryOnly) {
    badges.push({ text: "Tham mưu", className: "bg-warning-subtle text-warning-primary" });
  }
  if (isMandatoryVeto) {
    badges.push({ text: "Quyền phủ quyết", className: "bg-danger-subtle text-danger-primary" });
  }
  return { label: baseLabel, badges };
}

export function getSigningLevelLabel(level: TApprovalSigningLevel): string {
  switch (level) {
    case "L1_INTERNAL":
      return "Mức 1 · Xác thực nội bộ";
    case "L2_PDF_STAMP":
      return "Mức 2 · Đóng dấu trên tệp PDF khổ A4";
    case "L3_CA_DIGITAL":
      return "Mức 3 · Chữ ký số bằng chứng thư số";
  }
}

export function getResolverTypeLabel(resolverType: TApprovalResolverType): string {
  switch (resolverType) {
    case "DIRECT_MANAGER":
      return "Quản lý trực tiếp của người trình";
    case "ORIGIN_WORKSPACE_ADMIN":
      return "Cấp quản lý đơn vị trình ký";
    case "TARGET_WORKSPACE_ADMIN":
      return "Cấp quản lý phòng ban nhận xử lý";
    case "TARGET_WORKSPACE_MEMBER":
      return "Chuyên viên phòng ban nhận xử lý";
    case "PROJECT_LEAD":
      return "Quản lý dự án";
    case "EXPLICIT_USERS":
      return "Chỉ định đích danh cán bộ";
  }
}

export function formatUserPreviewChip(user: IApprovalUserSummary): string {
  const details: string[] = [];
  if (user.employee_code) details.push(user.employee_code);
  if (user.job_title) details.push(user.job_title);
  if (details.length > 0) {
    return `${user.display_name} (${details.join(" · ")})`;
  }
  return user.display_name;
}

export function getStepUpBadgeLabel(method: TStepUpAuthMethod | undefined | null): string | null {
  switch (method) {
    case "PIN":
      return "Mã PIN";
    case "TOTP":
      return "Mã OTP";
    case "SMARTCA":
      return "Ký số từ xa · VNPT SmartCA";
    case "MYSIGN":
      return "Ký số từ xa · Viettel MySign";
    case "USB_TOKEN":
      return "Thiết bị ký số USB";
    case "PASSWORD":
      return "Mật khẩu";
    case "NONE":
    case null:
    case undefined:
      return null;
  }
}

export function getAvailableDecisionButtons(
  actionType: TApprovalStepActionType | null | undefined,
  currentStageSequence = 1
): IDecisionButtonSpec[] {
  if (!actionType) return [];

  let primarySpec: IDecisionButtonSpec;
  switch (actionType) {
    case "REVIEW_INITIAL":
      primarySpec = {
        decision: "INITIALED",
        label: "Ký nháy xác nhận",
        tone: "primary",
        usesInitialsPreview: true,
        allowsDocumentNumber: false,
        requiresComment: false,
      };
      break;
    case "CO_SIGN_ADVISORY":
      primarySpec = {
        decision: "APPROVED",
        label: "Tham gia ý kiến",
        tone: "primary",
        usesInitialsPreview: true,
        allowsDocumentNumber: false,
        requiresComment: false,
      };
      break;
    case "FINAL_APPROVE":
      primarySpec = {
        decision: "APPROVED",
        label: "Ký duyệt chính thức",
        tone: "primary",
        usesInitialsPreview: false,
        allowsDocumentNumber: true,
        requiresComment: false,
      };
      break;
    case "CLERICAL_SEAL":
      primarySpec = {
        decision: "APPROVED",
        label: "Cấp số & Ban hành",
        tone: "primary",
        usesInitialsPreview: false,
        allowsDocumentNumber: true,
        requiresComment: false,
      };
      break;
  }

  const buttons: IDecisionButtonSpec[] = [
    primarySpec,
    {
      decision: "ADVISORY_NOTED",
      label: "Thông qua kèm ý kiến lưu ý",
      tone: "advisory",
      usesInitialsPreview: actionType === "REVIEW_INITIAL" || actionType === "CO_SIGN_ADVISORY",
      allowsDocumentNumber: false,
      requiresComment: true,
    },
    {
      decision: "CHANGES_REQUESTED",
      label: "Trả về người trình sửa",
      tone: "warning",
      usesInitialsPreview: false,
      allowsDocumentNumber: false,
      requiresComment: true,
    },
  ];

  if (currentStageSequence > 1) {
    buttons.push({
      decision: "RETURNED_PREV_STEP",
      label: "Trả về bước trước",
      tone: "warning",
      usesInitialsPreview: false,
      allowsDocumentNumber: false,
      requiresComment: true,
    });
  }

  buttons.push({
    decision: "REJECTED",
    label: "Từ chối / Phủ quyết",
    tone: "danger",
    usesInitialsPreview: false,
    allowsDocumentNumber: false,
    requiresComment: true,
  });

  return buttons;
}

export function extractAdvisoryCallouts(round: IApprovalRound | undefined): IAdvisoryCallout[] {
  if (!round) return [];
  const callouts: IAdvisoryCallout[] = [];
  for (const stage of round.stages) {
    for (const node of stage.nodes) {
      const deptName = node.department_workspace?.name || node.department_label || node.node_name;
      for (const task of node.tasks) {
        if (task.decision === "ADVISORY_NOTED") {
          callouts.push({
            taskId: task.id,
            departmentName: deptName,
            actorName: task.acted_by_user?.display_name || task.assigned_user.display_name,
            comment: task.comment || "Đã ghi nhận ý kiến tham mưu lưu ý.",
            decidedAt: task.decided_at,
          });
        }
      }
    }
  }
  return callouts;
}

export function formatDiffValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "(trống)";
  if (typeof val === "boolean") return val ? "Có" : "Không";
  if (typeof val === "number") return val.toLocaleString("vi-VN");
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function getFieldDisplayLabel(fieldKey: string): string {
  const normalized = fieldKey.startsWith("form_data.") ? fieldKey.slice("form_data.".length) : fieldKey;
  return FIELD_LABELS[normalized] ?? normalized;
}

export function formatRoundDiffItems(items: IApprovalFieldDiffItem[] | undefined): IFormattedDiffRow[] {
  if (!items?.length) return [];
  return items.map((item, idx) => ({
    key: `${item.field}-${idx}`,
    field: item.field,
    fieldLabel: getFieldDisplayLabel(item.field),
    oldText:
      item.field === "total_amount" ? formatVndAmount(String(item.old_value ?? "")) : formatDiffValue(item.old_value),
    newText:
      item.field === "total_amount" ? formatVndAmount(String(item.new_value ?? "")) : formatDiffValue(item.new_value),
  }));
}

export function generateIdempotencyKey(prefix = "wf"): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildVerificationUrl(
  verificationPathOrToken: string,
  snapshotSha256?: string,
  origin?: string
): string {
  const trimmed = verificationPathOrToken.trim();
  if (!trimmed) return "";
  const baseOrigin = origin ?? (typeof window !== "undefined" && window.location?.origin ? window.location.origin : "");
  const hasHashQuery = /[?&](?:h|hash)=/i.test(trimmed);

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    if (!snapshotSha256 || hasHashQuery) return trimmed;
    const sep = trimmed.includes("?") ? "&" : "?";
    return `${trimmed}${sep}hash=${encodeURIComponent(snapshotSha256)}`;
  }

  const relativePath = trimmed.startsWith("/") ? trimmed : `/spaces/verify/${encodeURIComponent(trimmed)}/`;
  const withHash =
    snapshotSha256 && !/[?&](?:h|hash)=/i.test(relativePath)
      ? `${relativePath}${relativePath.includes("?") ? "&" : "?"}hash=${encodeURIComponent(snapshotSha256)}`
      : relativePath;
  return baseOrigin ? `${baseOrigin}${withHash}` : withHash;
}

export function formatSlaStatus(
  slaDueAt: string | null | undefined,
  slaBreachedAt: string | null | undefined,
  stageStatus?: string,
  nowMs = Date.now()
): { label: string; isBreached: boolean; badgeClass: string } | null {
  if (slaBreachedAt) {
    return {
      label: "Quá hạn xử lý",
      isBreached: true,
      badgeClass: "bg-danger-subtle text-danger-primary",
    };
  }
  if (!slaDueAt || stageStatus === "COMPLETED" || stageStatus === "SKIPPED") {
    return null;
  }
  const dueMs = new Date(slaDueAt).getTime();
  if (Number.isNaN(dueMs)) return null;
  const diffMs = dueMs - nowMs;
  if (diffMs <= 0) {
    const overdueHours = Math.max(1, Math.round(Math.abs(diffMs) / 3_600_000));
    return {
      label: `Quá hạn ${overdueHours} giờ`,
      isBreached: true,
      badgeClass: "bg-danger-subtle text-danger-primary",
    };
  }
  const remainingHours = Math.ceil(diffMs / 3_600_000);
  if (remainingHours <= 4) {
    return {
      label: `Còn ${remainingHours} giờ xử lý`,
      isBreached: false,
      badgeClass: "bg-warning-subtle text-warning-primary",
    };
  }
  return {
    label: `Còn ${remainingHours} giờ xử lý`,
    isBreached: false,
    badgeClass: "bg-layer-1 text-secondary",
  };
}

export function getActiveStageSequence(round: IApprovalRound | undefined): number {
  if (!round?.stages?.length) return 1;
  const activeStage = round.stages.find((stage) => stage.status === "ACTIVE");
  return activeStage?.sequence_order ?? 1;
}

export function sortByNumber<T>(items: readonly T[], getKey: (item: T) => number): T[] {
  const result: T[] = [];
  for (const item of items) {
    const itemVal = getKey(item);
    let insertIdx = result.length;
    while (insertIdx > 0 && getKey(result[insertIdx - 1]) > itemVal) {
      insertIdx -= 1;
    }
    result.splice(insertIdx, 0, item);
  }
  return result;
}

export function withStableKeys<T>(items: readonly T[], getKey: (item: T) => string): Array<{ item: T; key: string }> {
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const value = getKey(item);
    const occurrence = occurrences.get(value) ?? 0;
    occurrences.set(value, occurrence + 1);
    return { item, key: `${value}-${occurrence}` };
  });
}

export function getWorkflowErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const data = (error as { response?: { data?: Record<string, unknown> | string } }).response?.data;
    if (typeof data === "string" && data.trim()) return data;
    if (typeof data === "object" && data !== null) {
      if (typeof data.detail === "string" && data.detail) return data.detail;
      if (typeof data.error === "string" && data.error) return data.error;
      for (const val of Object.values(data)) {
        if (typeof val === "string" && val) return val;
        if (Array.isArray(val) && typeof val[0] === "string") return val[0];
      }
    }
  }
  return fallback;
}

export type TNodeSigningPreset =
  | "REVIEW_INITIAL"
  | "CO_SIGN_ADVISORY"
  | "MANDATORY_VETO"
  | "FINAL_APPROVE"
  | "CLERICAL_SEAL";

export function getNodeSigningPreset(node: IWorkflowNodeDefinition): TNodeSigningPreset {
  if (node.action_type === "CO_SIGN_ADVISORY") return "CO_SIGN_ADVISORY";
  if (node.action_type === "FINAL_APPROVE") return "FINAL_APPROVE";
  if (node.action_type === "CLERICAL_SEAL") return "CLERICAL_SEAL";
  if (node.is_mandatory_veto) return "MANDATORY_VETO";
  return "REVIEW_INITIAL";
}

export function getSigningPresetMeta(preset: TNodeSigningPreset): {
  label: string;
  shortLabel: string;
  badgeClass: string;
} {
  switch (preset) {
    case "REVIEW_INITIAL":
      return {
        label: "Ký nháy thẩm định",
        shortLabel: "Ký nháy",
        badgeClass: "border-accent-strong/30 bg-accent-subtle text-accent-primary",
      };
    case "CO_SIGN_ADVISORY":
      return {
        label: "Tham gia ý kiến",
        shortLabel: "Cho ý kiến",
        badgeClass: "border-warning-primary/30 bg-warning-subtle text-warning-primary",
      };
    case "MANDATORY_VETO":
      return {
        label: "Kiểm soát bắt buộc",
        shortLabel: "Kiểm soát bắt buộc",
        badgeClass: "border-danger-primary/30 bg-danger-subtle text-danger-primary",
      };
    case "FINAL_APPROVE":
      return {
        label: "Ký duyệt chính thức",
        shortLabel: "Ký duyệt",
        badgeClass: "border-success-primary/30 bg-success-subtle text-success-primary",
      };
    case "CLERICAL_SEAL":
      return {
        label: "Văn thư cấp số & ban hành",
        shortLabel: "Văn thư cấp số",
        badgeClass: "border-subtle bg-layer-1 text-primary",
      };
  }
}

export function applyNodeSigningPreset(
  node: IWorkflowNodeDefinition,
  preset: TNodeSigningPreset
): IWorkflowNodeDefinition {
  switch (preset) {
    case "REVIEW_INITIAL":
      return {
        ...node,
        action_type: "REVIEW_INITIAL",
        is_mandatory_veto: false,
        is_advisory_only: false,
      };
    case "CO_SIGN_ADVISORY":
      return {
        ...node,
        action_type: "CO_SIGN_ADVISORY",
        is_mandatory_veto: false,
      };
    case "MANDATORY_VETO":
      return {
        ...node,
        action_type: "REVIEW_INITIAL",
        is_mandatory_veto: true,
        is_advisory_only: false,
      };
    case "FINAL_APPROVE":
      return {
        ...node,
        action_type: "FINAL_APPROVE",
        is_mandatory_veto: true,
        is_advisory_only: false,
      };
    case "CLERICAL_SEAL":
      return {
        ...node,
        action_type: "CLERICAL_SEAL",
        is_mandatory_veto: false,
        is_advisory_only: false,
      };
  }
}

export function cloneNodeDefinition(node: IWorkflowNodeDefinition): IWorkflowNodeDefinition {
  return {
    key: node.key,
    name: node.name,
    department_workspace_slug: node.department_workspace_slug ?? "",
    department_label: node.department_label ?? "",
    action_type: node.action_type,
    quorum_mode: node.quorum_mode,
    quorum_required: node.quorum_required ?? 1,
    is_advisory_only: Boolean(node.is_advisory_only),
    is_mandatory_veto: Boolean(node.is_mandatory_veto),
    is_locked_governance: Boolean(node.is_locked_governance),
    signing_level: node.signing_level,
    resolver_type: node.resolver_type,
    explicit_user_ids: node.explicit_user_ids ? [...node.explicit_user_ids] : [],
    min_amount: node.min_amount ?? null,
  };
}

export function cloneTemplateStages(stages: readonly IWorkflowStageDefinition[]): IWorkflowStageDefinition[] {
  const ordered = sortByNumber(stages, (s) => s.sequence_order);
  return ordered.map((stage, idx) => ({
    sequence_order: idx + 1,
    name: stage.name,
    sla_hours: stage.sla_hours ?? 24,
    min_amount: stage.min_amount ?? null,
    require_executive: Boolean(stage.require_executive),
    nodes: stage.nodes.map((node) => cloneNodeDefinition(node)),
  }));
}

export function stageHasLockedGovernance(stage: IWorkflowStageDefinition | undefined): boolean {
  if (!stage) return false;
  return stage.nodes.some((node) => Boolean(node.is_locked_governance));
}

function buildUniqueNodeKey(stages: readonly IWorkflowStageDefinition[], baseSlugOrLabel: string): string {
  const usedKeys = new Set<string>();
  for (const stage of stages) {
    for (const node of stage.nodes) {
      usedKeys.add(node.key);
    }
  }
  const cleanFragment =
    baseSlugOrLabel
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "_")
      .replaceAll(/^_+|_+$/g, "") || "dept";

  let counter = 1;
  let candidate = `node_${cleanFragment}_${counter}`;
  while (usedKeys.has(candidate)) {
    counter += 1;
    candidate = `node_${cleanFragment}_${counter}`;
  }
  return candidate;
}

function reindexStages(stages: IWorkflowStageDefinition[]): IWorkflowStageDefinition[] {
  for (let i = 0; i < stages.length; i += 1) {
    stages[i].sequence_order = i + 1;
  }
  return stages;
}

export function findPreferredCoordinationStageIndex(stages: readonly IWorkflowStageDefinition[]): number {
  if (stages.length === 0) return 0;
  for (let i = 0; i < stages.length; i += 1) {
    const nodes = stages[i].nodes;
    const hasFinalOrSeal = nodes.some((n) => n.action_type === "FINAL_APPROVE" || n.action_type === "CLERICAL_SEAL");
    const isOnlyDirectManager = nodes.length === 1 && nodes[0].resolver_type === "DIRECT_MANAGER";
    if (!hasFinalOrSeal && !isOnlyDirectManager) {
      return i;
    }
  }
  for (let i = 0; i < stages.length; i += 1) {
    const hasFinalOrSeal = stages[i].nodes.some(
      (n) => n.action_type === "FINAL_APPROVE" || n.action_type === "CLERICAL_SEAL"
    );
    if (!hasFinalOrSeal) return i;
  }
  return 0;
}

export function findPreferredSequentialInsertIndex(stages: readonly IWorkflowStageDefinition[]): number {
  if (stages.length === 0) return -1;
  let insertAfter = stages.length - 1;
  while (insertAfter >= 0) {
    const st = stages[insertAfter];
    const isTrailingFinalOrSeal =
      st.nodes.length > 0 &&
      st.nodes.every((n) => n.action_type === "FINAL_APPROVE" || n.action_type === "CLERICAL_SEAL");
    if (!isTrailingFinalOrSeal) {
      return insertAfter;
    }
    insertAfter -= 1;
  }
  return stages.length - 1;
}

export function addParallelDepartmentToStage(
  stages: readonly IWorkflowStageDefinition[],
  stageIndex: number,
  workspace?: IApprovalWorkspaceSummary | null,
  options?: {
    actionType?: TApprovalStepActionType;
    isAdvisoryOnly?: boolean;
    isMandatoryVeto?: boolean;
  }
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  if (stageIndex < 0 || stageIndex >= nextStages.length) {
    return nextStages;
  }

  const slug = workspace?.slug ?? "";
  const label = workspace?.name ?? "";
  const isExec = slug === "ban-giam-doc";
  let defaultAction: TApprovalStepActionType = "REVIEW_INITIAL";
  if (isExec) {
    defaultAction = "FINAL_APPROVE";
  } else if (workspace) {
    defaultAction = "CO_SIGN_ADVISORY";
  }
  const actionType = options?.actionType ?? defaultAction;

  const newNode: IWorkflowNodeDefinition = {
    key: buildUniqueNodeKey(nextStages, slug || "parallel"),
    name: label || "Phòng ban phối hợp",
    department_workspace_slug: slug || null,
    department_label: label,
    action_type: actionType,
    quorum_mode: "ANY_ONE",
    quorum_required: 1,
    is_advisory_only: Boolean(options?.isAdvisoryOnly),
    is_mandatory_veto: Boolean(options?.isMandatoryVeto ?? isExec),
    is_locked_governance: false,
    signing_level: "L2_PDF_STAMP",
    resolver_type: slug ? "TARGET_WORKSPACE_ADMIN" : "ORIGIN_WORKSPACE_ADMIN",
    explicit_user_ids: [],
    min_amount: null,
  };

  nextStages[stageIndex] = {
    ...nextStages[stageIndex],
    nodes: [...nextStages[stageIndex].nodes, newNode],
  };
  return nextStages;
}

export function insertSequentialStage(
  stages: readonly IWorkflowStageDefinition[],
  afterStageIndex: number,
  workspace?: IApprovalWorkspaceSummary | null,
  stageName?: string
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  const insertAt = Math.min(Math.max(0, afterStageIndex + 1), nextStages.length);
  const slug = workspace?.slug ?? "";
  const label = workspace?.name ?? "";
  const isExec = slug === "ban-giam-doc";
  let defaultStageName = "Bước phê duyệt bổ sung";
  if (isExec) {
    defaultStageName = "Ban Giám Đốc phê duyệt";
  } else if (label) {
    defaultStageName = `Thẩm định · ${label}`;
  }
  const resolvedStageName = stageName?.trim() || defaultStageName;

  const newNode: IWorkflowNodeDefinition = {
    key: buildUniqueNodeKey(nextStages, slug || `step_${insertAt + 1}`),
    name: label || "Đơn vị thẩm định",
    department_workspace_slug: slug || null,
    department_label: label,
    action_type: isExec ? "FINAL_APPROVE" : "REVIEW_INITIAL",
    quorum_mode: "ANY_ONE",
    quorum_required: 1,
    is_advisory_only: false,
    is_mandatory_veto: isExec,
    is_locked_governance: false,
    signing_level: "L2_PDF_STAMP",
    resolver_type: slug ? "TARGET_WORKSPACE_ADMIN" : "ORIGIN_WORKSPACE_ADMIN",
    explicit_user_ids: [],
    min_amount: null,
  };

  const newStage: IWorkflowStageDefinition = {
    sequence_order: insertAt + 1,
    name: resolvedStageName,
    sla_hours: 24,
    min_amount: null,
    require_executive: isExec,
    nodes: [newNode],
  };

  nextStages.splice(insertAt, 0, newStage);
  return reindexStages(nextStages);
}

export type TInsertionSlotTarget =
  | { kind: "between_stages"; insertAtIndex: number }
  | { kind: "into_stage"; stageIndex: number };

export interface IBatchInsertDepartmentsOptions {
  layout: "parallel" | "sequential";
  slot: TInsertionSlotTarget;
  preset?: TNodeSigningPreset;
  quorumMode?: TApprovalQuorumMode;
  quorumRequired?: number;
}

export function insertBatchDepartments(
  stages: readonly IWorkflowStageDefinition[],
  workspaces: readonly IApprovalWorkspaceSummary[],
  options: IBatchInsertDepartmentsOptions
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  if (workspaces.length === 0) return nextStages;

  const preset = options.preset ?? "CO_SIGN_ADVISORY";
  const quorumMode = options.quorumMode ?? "ANY_ONE";
  const quorumRequired = Math.max(1, options.quorumRequired ?? 1);

  const buildDeptNode = (ws: IApprovalWorkspaceSummary): IWorkflowNodeDefinition => {
    const isExec = ws.slug === "ban-giam-doc";
    const baseNode: IWorkflowNodeDefinition = {
      key: buildUniqueNodeKey(nextStages, ws.slug || "dept"),
      name: ws.name,
      department_workspace_slug: ws.slug,
      department_label: ws.name,
      action_type: isExec ? "FINAL_APPROVE" : "CO_SIGN_ADVISORY",
      quorum_mode: quorumMode,
      quorum_required: quorumRequired,
      is_advisory_only: false,
      is_mandatory_veto: isExec,
      is_locked_governance: false,
      signing_level: "L2_PDF_STAMP",
      resolver_type: "TARGET_WORKSPACE_ADMIN",
      explicit_user_ids: [],
      min_amount: null,
    };
    return isExec && preset !== "CLERICAL_SEAL" ? baseNode : applyNodeSigningPreset(baseNode, preset);
  };

  if (options.layout === "parallel") {
    if (
      options.slot.kind === "into_stage" &&
      options.slot.stageIndex >= 0 &&
      options.slot.stageIndex < nextStages.length
    ) {
      const sIdx = options.slot.stageIndex;
      const addedNodes: IWorkflowNodeDefinition[] = [];
      for (const ws of workspaces) {
        const nd = buildDeptNode(ws);
        nextStages[sIdx] = {
          ...nextStages[sIdx],
          nodes: [...nextStages[sIdx].nodes, nd],
        };
        addedNodes.push(nd);
      }
      return nextStages;
    }

    const rawInsertAt =
      options.slot.kind === "between_stages" ? options.slot.insertAtIndex : options.slot.stageIndex + 1;
    const insertAt = Math.min(Math.max(0, rawInsertAt), nextStages.length);

    const tempStage: IWorkflowStageDefinition = {
      sequence_order: insertAt + 1,
      name:
        workspaces.length === 1
          ? `Thẩm định · ${workspaces[0].name}`
          : `Lấy ý kiến song song (${workspaces.length} phòng ban)`,
      sla_hours: 24,
      min_amount: null,
      require_executive: workspaces.some((w) => w.slug === "ban-giam-doc"),
      nodes: [],
    };
    nextStages.splice(insertAt, 0, tempStage);
    for (const ws of workspaces) {
      const nd = buildDeptNode(ws);
      nextStages[insertAt].nodes.push(nd);
    }
    return reindexStages(nextStages);
  }

  // Sequential stages insertion
  const rawStartAt = options.slot.kind === "between_stages" ? options.slot.insertAtIndex : options.slot.stageIndex + 1;
  let cursor = Math.min(Math.max(0, rawStartAt), nextStages.length);

  for (const ws of workspaces) {
    const isExec = ws.slug === "ban-giam-doc";
    const newStage: IWorkflowStageDefinition = {
      sequence_order: cursor + 1,
      name: isExec ? "Ban Giám Đốc phê duyệt" : `Thẩm định · ${ws.name}`,
      sla_hours: 24,
      min_amount: null,
      require_executive: isExec,
      nodes: [],
    };
    nextStages.splice(cursor, 0, newStage);
    const nd = buildDeptNode(ws);
    nextStages[cursor].nodes.push(nd);
    cursor += 1;
  }

  return reindexStages(nextStages);
}

export type TSmartOrgRolePresetKey =
  | "DIRECT_MANAGER"
  | "ORIGIN_WORKSPACE_ADMIN"
  | "ACCOUNTING_BUDGET_CONTROL"
  | "HCTH_LEGAL_REVIEW"
  | "CLERICAL_SEAL"
  | "EXECUTIVE_FINAL_APPROVE";

export function insertOrgRolePresetAtSlot(
  stages: readonly IWorkflowStageDefinition[],
  roleKey: TSmartOrgRolePresetKey,
  slot: TInsertionSlotTarget,
  workspaces: readonly IApprovalWorkspaceSummary[],
  originWorkspaceSlug = ""
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  const findWs = (slug: string) => workspaces.find((w) => w.slug === slug);
  const originWs = originWorkspaceSlug ? findWs(originWorkspaceSlug) : undefined;

  let stageTitle = "Bước phê duyệt bổ sung";
  let node: IWorkflowNodeDefinition;
  let requireExec = false;

  switch (roleKey) {
    case "DIRECT_MANAGER": {
      stageTitle = "Quản lý trực tiếp xác nhận";
      node = {
        key: buildUniqueNodeKey(nextStages, "direct_manager"),
        name: "Quản lý trực tiếp của tôi",
        department_workspace_slug: originWorkspaceSlug || null,
        department_label: originWs?.name ?? "Quản lý trực tiếp",
        action_type: "REVIEW_INITIAL",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: false,
        is_locked_governance: false,
        signing_level: "L1_INTERNAL",
        resolver_type: "DIRECT_MANAGER",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
    case "ORIGIN_WORKSPACE_ADMIN": {
      stageTitle = originWs ? `Trưởng đơn vị · ${originWs.name}` : "Trưởng đơn vị trình ký";
      node = {
        key: buildUniqueNodeKey(nextStages, originWorkspaceSlug || "origin_head"),
        name: originWs?.name ?? "Trưởng đơn vị trình",
        department_workspace_slug: originWorkspaceSlug || null,
        department_label: originWs?.name ?? "Đơn vị trình ký",
        action_type: "REVIEW_INITIAL",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: false,
        is_locked_governance: false,
        signing_level: "L2_PDF_STAMP",
        resolver_type: "ORIGIN_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
    case "ACCOUNTING_BUDGET_CONTROL": {
      const ktWs = findWs("ke-toan");
      stageTitle = "Kiểm soát ngân sách · Phòng Tài chính - Kế toán";
      node = {
        key: buildUniqueNodeKey(nextStages, "ke_toan_veto"),
        name: ktWs?.name ?? "Phòng Tài chính - Kế toán",
        department_workspace_slug: "ke-toan",
        department_label: ktWs?.name ?? "Phòng Tài chính - Kế toán",
        action_type: "REVIEW_INITIAL",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: true,
        is_locked_governance: false,
        signing_level: "L2_PDF_STAMP",
        resolver_type: "TARGET_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
    case "HCTH_LEGAL_REVIEW": {
      const hcWs = findWs("hanh-chinh");
      stageTitle = "Rà soát pháp lý & thể thức · Phòng Hành chính - Tổng hợp";
      node = {
        key: buildUniqueNodeKey(nextStages, "hanh_chinh_legal"),
        name: hcWs?.name ?? "Phòng Hành chính - Tổng hợp",
        department_workspace_slug: "hanh-chinh",
        department_label: hcWs?.name ?? "Phòng Hành chính - Tổng hợp",
        action_type: "CO_SIGN_ADVISORY",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: false,
        is_locked_governance: false,
        signing_level: "L2_PDF_STAMP",
        resolver_type: "TARGET_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
    case "CLERICAL_SEAL": {
      const hcWs = findWs("hanh-chinh");
      stageTitle = "Văn thư HCTH Cấp số & Ban hành";
      node = {
        key: buildUniqueNodeKey(nextStages, "clerical_seal"),
        name: "Văn thư HCTH Cấp số & Ban hành",
        department_workspace_slug: "hanh-chinh",
        department_label: hcWs?.name ?? "Phòng Hành chính - Tổng hợp",
        action_type: "CLERICAL_SEAL",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: false,
        is_locked_governance: false,
        signing_level: "L2_PDF_STAMP",
        resolver_type: "TARGET_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
    case "EXECUTIVE_FINAL_APPROVE": {
      const bgdWs = findWs("ban-giam-doc");
      stageTitle = "Ban Giám Đốc phê duyệt chính thức";
      requireExec = true;
      node = {
        key: buildUniqueNodeKey(nextStages, "ban_giam_doc_final"),
        name: bgdWs?.name ?? "Ban Giám Đốc",
        department_workspace_slug: "ban-giam-doc",
        department_label: bgdWs?.name ?? "Ban Giám Đốc",
        action_type: "FINAL_APPROVE",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
        is_advisory_only: false,
        is_mandatory_veto: true,
        is_locked_governance: false,
        signing_level: "L2_PDF_STAMP",
        resolver_type: "TARGET_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      };
      break;
    }
  }

  if (slot.kind === "into_stage" && slot.stageIndex >= 0 && slot.stageIndex < nextStages.length) {
    nextStages[slot.stageIndex] = {
      ...nextStages[slot.stageIndex],
      nodes: [...nextStages[slot.stageIndex].nodes, node],
    };
    return nextStages;
  }

  const rawInsertAt = slot.kind === "between_stages" ? slot.insertAtIndex : slot.stageIndex + 1;
  const insertAt = Math.min(Math.max(0, rawInsertAt), nextStages.length);
  nextStages.splice(insertAt, 0, {
    sequence_order: insertAt + 1,
    name: stageTitle,
    sla_hours: roleKey === "DIRECT_MANAGER" ? 12 : 24,
    min_amount: null,
    require_executive: requireExec,
    nodes: [node],
  });
  return reindexStages(nextStages);
}

export interface ICommitteeInsertSpec {
  nodeName: string;
  preset: TNodeSigningPreset;
  quorumMode: TApprovalQuorumMode;
  quorumRequired: number;
  explicitUserIds: string[];
  departmentSlug?: string | null;
  departmentLabel?: string;
}

export function insertCommitteeNodeAtSlot(
  stages: readonly IWorkflowStageDefinition[],
  spec: ICommitteeInsertSpec,
  slot: TInsertionSlotTarget
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  const cleanName = spec.nodeName.trim() || "Hội đồng Thẩm định Liên phòng";
  const baseNode: IWorkflowNodeDefinition = {
    key: buildUniqueNodeKey(nextStages, cleanName),
    name: cleanName,
    department_workspace_slug: spec.departmentSlug || null,
    department_label: spec.departmentLabel || cleanName,
    action_type: "REVIEW_INITIAL",
    quorum_mode: spec.quorumMode,
    quorum_required: Math.max(1, spec.quorumRequired),
    is_advisory_only: false,
    is_mandatory_veto: false,
    is_locked_governance: false,
    signing_level: "L2_PDF_STAMP",
    resolver_type: "EXPLICIT_USERS",
    explicit_user_ids: [...spec.explicitUserIds],
    min_amount: null,
  };
  const configuredNode = applyNodeSigningPreset(baseNode, spec.preset);

  if (slot.kind === "into_stage" && slot.stageIndex >= 0 && slot.stageIndex < nextStages.length) {
    nextStages[slot.stageIndex] = {
      ...nextStages[slot.stageIndex],
      nodes: [...nextStages[slot.stageIndex].nodes, configuredNode],
    };
    return nextStages;
  }

  const rawInsertAt = slot.kind === "between_stages" ? slot.insertAtIndex : slot.stageIndex + 1;
  const insertAt = Math.min(Math.max(0, rawInsertAt), nextStages.length);
  nextStages.splice(insertAt, 0, {
    sequence_order: insertAt + 1,
    name: cleanName,
    sla_hours: 24,
    min_amount: null,
    require_executive: spec.preset === "FINAL_APPROVE",
    nodes: [configuredNode],
  });
  return reindexStages(nextStages);
}

export type TQuickRouteRecipeKey =
  | "internal_to_bgd"
  | "cross_dept_to_bgd"
  | "procurement_budget"
  | "contract_clerical_seal"
  | "committee_voting"
  | "tiered_amount_matrix";

export interface IQuickRouteRecipeMeta {
  key: TQuickRouteRecipeKey;
  label: string;
  description: string;
}

export const QUICK_ROUTE_RECIPES: readonly IQuickRouteRecipeMeta[] = [
  {
    key: "internal_to_bgd",
    label: "Nội bộ Phòng → BGĐ",
    description: "Bước 1: Trưởng phòng trình · Bước 2: Ban Giám Đốc ký duyệt",
  },
  {
    key: "cross_dept_to_bgd",
    label: "Phối hợp Liên phòng → BGĐ",
    description: "Đơn vị trình → Lấy ý kiến song song của HCTH và Kế toán → Ban Giám Đốc",
  },
  {
    key: "procurement_budget",
    label: "Mua sắm & Ngân sách",
    description: "Quản lý trực tiếp → Mua hàng thẩm định và Kế toán kiểm soát bắt buộc → Ban Giám Đốc",
  },
  {
    key: "contract_clerical_seal",
    label: "Hợp đồng & Đóng dấu Văn thư",
    description: "Đơn vị trình → Pháp lý HCTH + Kế toán → BGĐ ký → Văn thư cấp số",
  },
  {
    key: "committee_voting",
    label: "Hội đồng Nghiệm thu Đa bên (Biểu quyết)",
    description: "Đơn vị chủ trì → Hội đồng CNTT + Mua hàng + Kế toán (Quá bán >50%) → BGĐ",
  },
  {
    key: "tiered_amount_matrix",
    label: "Phân cấp Tự động Theo Ngưỡng Tiền (<10tr / >=10tr / >=20tr)",
    description: "Dưới 10tr: Nội bộ phòng · Từ 10tr: + Kế toán · Từ 20tr: + Ban Giám Đốc",
  },
];

export function buildQuickRouteRecipe(
  recipeKey: TQuickRouteRecipeKey,
  workspaces: readonly IApprovalWorkspaceSummary[],
  originWorkspaceSlug = "",
  lockedTemplateStages?: readonly IWorkflowStageDefinition[]
): IWorkflowStageDefinition[] {
  const wsName = (slug: string, fallback: string) => workspaces.find((w) => w.slug === slug)?.name ?? fallback;
  const originName = originWorkspaceSlug ? wsName(originWorkspaceSlug, "Đơn vị khởi tạo") : "Đơn vị khởi tạo";

  let built: IWorkflowStageDefinition[] = [];

  switch (recipeKey) {
    case "internal_to_bgd":
      built = [
        {
          sequence_order: 1,
          name: `Lãnh đạo đơn vị xác nhận · ${originName}`,
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_origin_head",
              name: originName,
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "ORIGIN_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Ban Giám Đốc phê duyệt",
          sla_hours: 24,
          min_amount: null,
          require_executive: true,
          nodes: [
            {
              key: "recipe_bgd_approve",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
      ];
      break;

    case "cross_dept_to_bgd":
      built = [
        {
          sequence_order: 1,
          name: `Lãnh đạo đơn vị trình · ${originName}`,
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_origin_head",
              name: originName,
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "ORIGIN_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Lấy ý kiến phối hợp liên phòng ban",
          sla_hours: 24,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_hcth_cosign",
              name: wsName("hanh-chinh", "Phòng Hành chính - Tổng hợp"),
              department_workspace_slug: "hanh-chinh",
              department_label: wsName("hanh-chinh", "Phòng Hành chính - Tổng hợp"),
              action_type: "CO_SIGN_ADVISORY",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
            {
              key: "recipe_ketoan_cosign",
              name: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              department_workspace_slug: "ke-toan",
              department_label: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 3,
          name: "Ban Giám Đốc phê duyệt",
          sla_hours: 24,
          min_amount: null,
          require_executive: true,
          nodes: [
            {
              key: "recipe_bgd_approve",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
      ];
      break;

    case "procurement_budget":
      built = [
        {
          sequence_order: 1,
          name: "Quản lý trực tiếp xác nhận nhu cầu",
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_direct_mgr",
              name: "Quản lý trực tiếp",
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L1_INTERNAL",
              resolver_type: "DIRECT_MANAGER",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Thẩm định Mua sắm & Kiểm soát Ngân sách",
          sla_hours: 24,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_muahang_check",
              name: wsName("muahang", "Phòng Mua hàng"),
              department_workspace_slug: "muahang",
              department_label: wsName("muahang", "Phòng Mua hàng"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
            {
              key: "recipe_ketoan_budget",
              name: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              department_workspace_slug: "ke-toan",
              department_label: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 3,
          name: "Ban Giám Đốc phê duyệt mua sắm",
          sla_hours: 24,
          min_amount: null,
          require_executive: true,
          nodes: [
            {
              key: "recipe_bgd_approve",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
      ];
      break;

    case "contract_clerical_seal":
      built = [
        {
          sequence_order: 1,
          name: `Đơn vị đề xuất hợp đồng · ${originName}`,
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_origin_head",
              name: originName,
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "ORIGIN_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Rà soát Pháp lý HCTH & Điều khoản Thanh toán",
          sla_hours: 24,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_hcth_legal",
              name: wsName("hanh-chinh", "Phòng Hành chính - Tổng hợp"),
              department_workspace_slug: "hanh-chinh",
              department_label: wsName("hanh-chinh", "Phòng Hành chính - Tổng hợp"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
            {
              key: "recipe_ketoan_terms",
              name: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              department_workspace_slug: "ke-toan",
              department_label: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 3,
          name: "Ban Giám Đốc ký duyệt hợp đồng",
          sla_hours: 24,
          min_amount: null,
          require_executive: true,
          nodes: [
            {
              key: "recipe_bgd_sign",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 4,
          name: "Văn thư HCTH cấp số & đóng dấu ban hành",
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_clerical_seal",
              name: "Văn thư HCTH Cấp số & Ban hành",
              department_workspace_slug: "hanh-chinh",
              department_label: wsName("hanh-chinh", "Phòng Hành chính - Tổng hợp"),
              action_type: "CLERICAL_SEAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
      ];
      break;

    case "committee_voting":
      built = [
        {
          sequence_order: 1,
          name: `Đơn vị chủ trì lập biên bản · ${originName}`,
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_origin_lead",
              name: originName,
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "ORIGIN_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Hội đồng Nghiệm thu Đa bên (Biểu quyết đồng thuận)",
          sla_hours: 24,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_cntt_tech",
              name: wsName("cntt1", "Phòng CNTT"),
              department_workspace_slug: "cntt1",
              department_label: wsName("cntt1", "Phòng CNTT"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "MAJORITY",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
            {
              key: "recipe_muahang_accept",
              name: wsName("muahang", "Phòng Mua hàng"),
              department_workspace_slug: "muahang",
              department_label: wsName("muahang", "Phòng Mua hàng"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "MAJORITY",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: false,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
            {
              key: "recipe_ketoan_accept",
              name: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              department_workspace_slug: "ke-toan",
              department_label: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 3,
          name: "Ban Giám Đốc phê duyệt nghiệm thu",
          sla_hours: 24,
          min_amount: null,
          require_executive: true,
          nodes: [
            {
              key: "recipe_bgd_accept",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
      ];
      break;

    case "tiered_amount_matrix":
      built = [
        {
          sequence_order: 1,
          name: `Cấp 1 (Mọi mệnh giá) · Trưởng đơn vị ${originName}`,
          sla_hours: 12,
          min_amount: null,
          require_executive: false,
          nodes: [
            {
              key: "recipe_tier1_origin",
              name: originName,
              department_workspace_slug: originWorkspaceSlug || null,
              department_label: originName,
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "ORIGIN_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: null,
            },
          ],
        },
        {
          sequence_order: 2,
          name: "Cấp 2 (Từ 10 triệu VNĐ) · Kế toán Kiểm soát Ngân sách",
          sla_hours: 24,
          min_amount: 10_000_000,
          require_executive: false,
          nodes: [
            {
              key: "recipe_tier2_ketoan",
              name: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              department_workspace_slug: "ke-toan",
              department_label: wsName("ke-toan", "Phòng Tài chính - Kế toán"),
              action_type: "REVIEW_INITIAL",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: 10_000_000,
            },
          ],
        },
        {
          sequence_order: 3,
          name: "Cấp 3 (Từ 20 triệu VNĐ) · Ban Giám Đốc Phê duyệt",
          sla_hours: 24,
          min_amount: 20_000_000,
          require_executive: true,
          nodes: [
            {
              key: "recipe_tier3_bgd",
              name: wsName("ban-giam-doc", "Ban Giám Đốc"),
              department_workspace_slug: "ban-giam-doc",
              department_label: wsName("ban-giam-doc", "Ban Giám Đốc"),
              action_type: "FINAL_APPROVE",
              quorum_mode: "ANY_ONE",
              quorum_required: 1,
              is_advisory_only: false,
              is_mandatory_veto: true,
              is_locked_governance: false,
              signing_level: "L2_PDF_STAMP",
              resolver_type: "TARGET_WORKSPACE_ADMIN",
              explicit_user_ids: [],
              min_amount: 20_000_000,
            },
          ],
        },
      ];
      break;
  }

  // Preserve any mandatory governance-locked nodes from the base template so backend validation always passes
  if (lockedTemplateStages?.length) {
    const existingKeys = new Set<string>();
    for (const st of built) {
      for (const nd of st.nodes) {
        existingKeys.add(nd.key);
      }
    }
    const missingLockedNodes: IWorkflowNodeDefinition[] = [];
    for (const tplStage of lockedTemplateStages) {
      for (const tplNode of tplStage.nodes) {
        if (tplNode.is_locked_governance && !existingKeys.has(tplNode.key)) {
          missingLockedNodes.push(cloneNodeDefinition(tplNode));
        }
      }
    }
    if (missingLockedNodes.length > 0) {
      const insertAfter = findPreferredSequentialInsertIndex(built);
      const insertAt = Math.min(Math.max(0, insertAfter + 1), built.length);
      built.splice(insertAt, 0, {
        sequence_order: insertAt + 1,
        name: "Chốt kiểm soát bắt buộc theo quy chế",
        sla_hours: 24,
        min_amount: null,
        require_executive: false,
        nodes: missingLockedNodes,
      });
    }
  }

  return reindexStages(built);
}

export interface ISmartRouteAnalyzerInput {
  title: string;
  summary?: string;
  numericAmount: number;
  stages: readonly IWorkflowStageDefinition[];
  originWorkspaceSlug?: string;
}

export interface ISmartRouteSuggestion {
  id: string;
  targetSlug: string;
  departmentName: string;
  reason: string;
  ctaLabel: string;
  insertMode: "parallel_coord" | "sequential_end" | "sequential_before_final";
  preset: TNodeSigningPreset;
  stageName?: string;
}

function containsKeywordVi(haystack: string, keywords: readonly string[]): boolean {
  if (!haystack) return false;
  for (const kw of keywords) {
    const escaped = kw.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    const regex = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu");
    if (regex.test(haystack)) return true;
  }
  return false;
}

export function computeSmartRouteSuggestions(input: ISmartRouteAnalyzerInput): ISmartRouteSuggestion[] {
  const { title, summary = "", numericAmount, stages } = input;
  const slugsInStages = new Set<string>();
  let hasClericalSeal = false;

  for (const stage of stages) {
    for (const node of stage.nodes) {
      if (node.department_workspace_slug) {
        slugsInStages.add(node.department_workspace_slug.toLowerCase());
      }
      if (node.action_type === "CLERICAL_SEAL") {
        hasClericalSeal = true;
      }
    }
  }

  const combinedText = `${title} ${summary}`.trim().toLowerCase();
  const suggestions: ISmartRouteSuggestion[] = [];

  if (numericAmount > 0 && !slugsInStages.has("ke-toan")) {
    suggestions.push({
      id: "suggest_ke_toan",
      targetSlug: "ke-toan",
      departmentName: "Phòng Tài chính - Kế toán",
      reason: `Tờ trình có kinh phí (${formatVndAmount(numericAmount)}) nhưng chưa qua Phòng Tài chính - Kế toán`,
      ctaLabel: "+ Chèn Kế toán kiểm soát",
      insertMode: "sequential_before_final",
      preset: "MANDATORY_VETO",
      stageName: "Kiểm soát ngân sách · Phòng Tài chính - Kế toán",
    });
  }

  if (numericAmount >= 20_000_000 && !slugsInStages.has("ban-giam-doc")) {
    suggestions.push({
      id: "suggest_ban_giam_doc",
      targetSlug: "ban-giam-doc",
      departmentName: "Ban Giám Đốc",
      reason: "Giá trị từ 20 triệu VNĐ trở lên — khuyến nghị trình Ban Giám Đốc",
      ctaLabel: "+ Chèn Bước Ban Giám Đốc cuối luồng",
      insertMode: "sequential_end",
      preset: "FINAL_APPROVE",
      stageName: "Ban Giám Đốc phê duyệt",
    });
  }

  if (
    containsKeywordVi(combinedText, ["mua", "báo giá", "vật tư", "thiết bị", "nhà cung cấp", "cung ứng"]) &&
    !slugsInStages.has("muahang") &&
    !slugsInStages.has("mua-hang")
  ) {
    suggestions.push({
      id: "suggest_muahang",
      targetSlug: "muahang",
      departmentName: "Phòng Mua hàng",
      reason: "Phát hiện nội dung mua sắm / báo giá / nhà cung cấp nhưng chưa có Phòng Mua hàng thẩm định",
      ctaLabel: "+ Chèn Phòng Mua hàng thẩm định",
      insertMode: "parallel_coord",
      preset: "REVIEW_INITIAL",
    });
  }

  if (
    containsKeywordVi(combinedText, ["hợp đồng", "phụ lục", "pháp lý", "biên bản", "công văn"]) &&
    !hasClericalSeal &&
    !slugsInStages.has("hanh-chinh")
  ) {
    suggestions.push({
      id: "suggest_hanh_chinh_seal",
      targetSlug: "hanh-chinh",
      departmentName: "Phòng Hành chính - Tổng hợp",
      reason: "Phát hiện nội dung hợp đồng / pháp lý / văn bản nhưng chưa có HCTH rà soát & cấp số",
      ctaLabel: "+ Chèn HCTH Pháp lý & Văn thư cấp số",
      insertMode: "sequential_end",
      preset: "CLERICAL_SEAL",
      stageName: "Văn thư HCTH Cấp số & Ban hành",
    });
  }

  if (
    containsKeywordVi(combinedText, ["nhân sự", "tuyển dụng", "điều động", "bổ nhiệm", "lương", "thưởng", "chế độ"]) &&
    !slugsInStages.has("nhan-su")
  ) {
    suggestions.push({
      id: "suggest_nhan_su",
      targetSlug: "nhan-su",
      departmentName: "Phòng Nhân sự",
      reason: "Phát hiện nội dung nhân sự / chế độ đãi ngộ nhưng chưa có Phòng Nhân sự thẩm định",
      ctaLabel: "+ Chèn Phòng Nhân sự thẩm định",
      insertMode: "parallel_coord",
      preset: "REVIEW_INITIAL",
    });
  }

  if (
    containsKeywordVi(combinedText, ["phần mềm", "máy chủ", "mạng", "api", "hệ thống", "dữ liệu", "cntt"]) &&
    !slugsInStages.has("cntt1") &&
    !slugsInStages.has("cntt")
  ) {
    suggestions.push({
      id: "suggest_cntt1",
      targetSlug: "cntt1",
      departmentName: "Phòng CNTT",
      reason: "Phát hiện hạng mục kỹ thuật / phần mềm / hạ tầng nhưng chưa có Phòng CNTT thẩm định",
      ctaLabel: "+ Chèn Phòng CNTT thẩm định kỹ thuật",
      insertMode: "parallel_coord",
      preset: "CO_SIGN_ADVISORY",
    });
  }

  if (
    containsKeywordVi(combinedText, ["vận tải", "xe", "tuyến", "lái xe", "điều độ"]) &&
    !slugsInStages.has("van-tai")
  ) {
    suggestions.push({
      id: "suggest_van_tai",
      targetSlug: "van-tai",
      departmentName: "Phòng Vận tải",
      reason: "Phát hiện nghiệp vụ đội xe / tuyến vận tải nhưng chưa có Phòng Vận tải phối hợp",
      ctaLabel: "+ Chèn Phòng Vận tải phối hợp",
      insertMode: "parallel_coord",
      preset: "CO_SIGN_ADVISORY",
    });
  }

  if (
    containsKeywordVi(combinedText, ["cpn", "hàng hóa", "bưu cục", "giao nhận", "kho"]) &&
    !slugsInStages.has("chuyen-phat-nhanh")
  ) {
    suggestions.push({
      id: "suggest_cpn",
      targetSlug: "chuyen-phat-nhanh",
      departmentName: "Khối Chuyển phát nhanh",
      reason: "Phát hiện nội dung bưu cục / hàng hóa / kho nhưng chưa có Khối CPN phối hợp",
      ctaLabel: "+ Chèn Khối CPN phối hợp",
      insertMode: "parallel_coord",
      preset: "CO_SIGN_ADVISORY",
    });
  }

  return suggestions;
}

export function applySmartRouteSuggestion(
  stages: readonly IWorkflowStageDefinition[],
  suggestion: ISmartRouteSuggestion,
  workspaces: readonly IApprovalWorkspaceSummary[]
): IWorkflowStageDefinition[] {
  const matchedWs = workspaces.find((w) => w.slug === suggestion.targetSlug) ?? {
    id: `ws_${suggestion.targetSlug}`,
    slug: suggestion.targetSlug,
    name: suggestion.departmentName,
  };

  if (suggestion.insertMode === "parallel_coord" && stages.length > 0) {
    const coordIdx = findPreferredCoordinationStageIndex(stages);
    return insertBatchDepartments(stages, [matchedWs], {
      layout: "parallel",
      slot: { kind: "into_stage", stageIndex: coordIdx },
      preset: suggestion.preset,
    });
  }

  if (suggestion.insertMode === "sequential_before_final") {
    const afterIdx = findPreferredSequentialInsertIndex(stages);
    const updated = insertBatchDepartments(stages, [matchedWs], {
      layout: "sequential",
      slot: { kind: "between_stages", insertAtIndex: afterIdx + 1 },
      preset: suggestion.preset,
    });
    if (suggestion.stageName && updated[afterIdx + 1]) {
      updated[afterIdx + 1] = {
        ...updated[afterIdx + 1],
        name: suggestion.stageName,
      };
    }
    return updated;
  }

  // sequential_end
  const updated = insertBatchDepartments(stages, [matchedWs], {
    layout: "sequential",
    slot: { kind: "between_stages", insertAtIndex: stages.length },
    preset: suggestion.preset,
  });
  const lastIdx = updated.length - 1;
  if (suggestion.stageName && lastIdx >= 0) {
    updated[lastIdx] = {
      ...updated[lastIdx],
      name: suggestion.stageName,
    };
  }
  return updated;
}

export function resolveNodeApproverPreview(
  node: IWorkflowNodeDefinition,
  directory: IWorkflowDirectoryResponse | undefined,
  originWorkspaceSlug: string,
  knownUsersMap: ReadonlyMap<string, IApprovalUserSummary>
): { summaryText: string; isWarning: boolean } {
  if (node.resolver_type === "DIRECT_MANAGER") {
    if (directory?.my_direct_manager) {
      return {
        summaryText: formatUserPreviewChip(directory.my_direct_manager),
        isWarning: false,
      };
    }
    const originWs = (directory?.workspaces ?? []).find((w) => w.slug === originWorkspaceSlug);
    if (originWs?.managers?.length) {
      return {
        summaryText: originWs.managers.map((m) => m.display_name).join(", "),
        isWarning: false,
      };
    }
    return {
      summaryText: "Quản lý trực tiếp của người trình",
      isWarning: false,
    };
  }

  if (node.resolver_type === "EXPLICIT_USERS") {
    const ids = node.explicit_user_ids ?? [];
    if (ids.length === 0) {
      return {
        summaryText: "Chưa chọn cán bộ đích danh!",
        isWarning: true,
      };
    }
    const names = ids.map((id) => knownUsersMap.get(id)?.display_name ?? id);
    return {
      summaryText: names.join(", "),
      isWarning: false,
    };
  }

  const effectiveSlug = node.department_workspace_slug || originWorkspaceSlug || "";
  const targetWs = (directory?.workspaces ?? []).find((w) => w.slug === effectiveSlug);
  if (targetWs?.managers?.length) {
    return {
      summaryText: targetWs.managers.map((m) => m.display_name).join(", "),
      isWarning: false,
    };
  }
  if (targetWs) {
    return {
      summaryText: `Ban quản lý ${targetWs.name}`,
      isWarning: false,
    };
  }
  return {
    summaryText: getResolverTypeLabel(node.resolver_type),
    isWarning: false,
  };
}

export function reconstructStagesForResubmit(
  instance: IApprovalInstanceDetail & { custom_stages?: IWorkflowStageDefinition[] },
  matchedTemplate?: IWorkflowTemplate
): IWorkflowStageDefinition[] {
  if (Array.isArray(instance.custom_stages) && instance.custom_stages.length > 0) {
    return cloneTemplateStages(instance.custom_stages);
  }
  if (matchedTemplate && matchedTemplate.stages.length > 0) {
    return cloneTemplateStages(matchedTemplate.stages);
  }
  const latestRound = instance.rounds[instance.rounds.length - 1];
  if (latestRound?.stages?.length) {
    return latestRound.stages.map((st, sIdx) => ({
      sequence_order: sIdx + 1,
      name: st.name,
      sla_hours: st.sla_hours || 24,
      min_amount: null,
      require_executive: false,
      nodes: st.nodes.map((nd) => ({
        key: nd.node_key,
        name: nd.node_name,
        department_workspace_slug: nd.department_workspace?.slug ?? null,
        department_label: nd.department_label || nd.department_workspace?.name || "",
        action_type: nd.action_type,
        quorum_mode: nd.quorum_mode,
        quorum_required: nd.quorum_required || 1,
        is_advisory_only: nd.is_advisory_only,
        is_mandatory_veto: nd.is_mandatory_veto,
        is_locked_governance: false,
        signing_level: nd.signing_level,
        resolver_type: nd.department_workspace?.slug ? "TARGET_WORKSPACE_ADMIN" : "ORIGIN_WORKSPACE_ADMIN",
        explicit_user_ids: [],
        min_amount: null,
      })),
    }));
  }
  return [];
}

export function removeNodeRespectingGovernance(
  stages: readonly IWorkflowStageDefinition[],
  stageIndex: number,
  nodeKey: string
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  if (stageIndex < 0 || stageIndex >= nextStages.length) {
    return nextStages;
  }

  const stage = nextStages[stageIndex];
  const targetNode = stage.nodes.find((n) => n.key === nodeKey);
  if (!targetNode || targetNode.is_locked_governance) {
    return nextStages;
  }

  if (nextStages.length === 1 && stage.nodes.length <= 1) {
    return nextStages;
  }

  const remainingNodes = stage.nodes.filter((n) => n.key !== nodeKey);
  if (remainingNodes.length === 0) {
    return reindexStages(nextStages.filter((_, idx) => idx !== stageIndex));
  }

  nextStages[stageIndex] = {
    ...stage,
    nodes: remainingNodes,
  };
  return nextStages;
}

export function removeStageRespectingGovernance(
  stages: readonly IWorkflowStageDefinition[],
  stageIndex: number
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  if (nextStages.length <= 1 || stageIndex < 0 || stageIndex >= nextStages.length) {
    return nextStages;
  }
  if (stageHasLockedGovernance(nextStages[stageIndex])) {
    return nextStages;
  }
  return reindexStages(nextStages.filter((_, idx) => idx !== stageIndex));
}

export function moveStageOrder(
  stages: readonly IWorkflowStageDefinition[],
  stageIndex: number,
  direction: "up" | "down"
): IWorkflowStageDefinition[] {
  const nextStages = cloneTemplateStages(stages);
  const targetIndex = direction === "up" ? stageIndex - 1 : stageIndex + 1;
  if (stageIndex < 0 || stageIndex >= nextStages.length || targetIndex < 0 || targetIndex >= nextStages.length) {
    return nextStages;
  }
  const current = nextStages[stageIndex];
  nextStages[stageIndex] = nextStages[targetIndex];
  nextStages[targetIndex] = current;
  return reindexStages(nextStages);
}

export type TTemplateCategoryKey = "all" | "multi_dept" | "finance_procurement" | "hr_admin" | "operations_it";

export function getTemplateCategoryKey(template: IWorkflowTemplate): Exclude<TTemplateCategoryKey, "all"> {
  const code = template.code.toUpperCase();
  if (code.includes("TU_CHON") || code.includes("CHU_TRUONG")) {
    return "multi_dept";
  }
  if (
    template.entity_scope === "DNTT" ||
    code.includes("THANH_TOAN") ||
    code.includes("DNTT") ||
    code.includes("MUA") ||
    code.includes("HOP_DONG") ||
    code.includes("TAI_CHINH")
  ) {
    return "finance_procurement";
  }
  if (
    code.includes("NHAN_SU") ||
    code.includes("TUYEN_DUNG") ||
    code.includes("HANH_CHINH") ||
    code.includes("CONG_TAC")
  ) {
    return "hr_admin";
  }
  return "operations_it";
}

function getPreferredTemplateCodesForDepartment(
  originWorkspaceSlug: string,
  hasLinkedIssue: boolean
): readonly string[] {
  const slug = originWorkspaceSlug.trim().toLowerCase();
  if (slug === "ke-toan") {
    return ["DE_NGHI_THANH_TOAN", "TRINH_KY_HOP_DONG", "PHIEU_DE_XUAT_MUA_SAM", "TRINH_KY_TU_CHON"];
  }
  if (slug === "muahang" || slug === "mua-hang") {
    return ["PHIEU_DE_XUAT_MUA_SAM", "TRINH_KY_HOP_DONG", "DE_NGHI_THANH_TOAN", "TRINH_KY_TU_CHON"];
  }
  if (slug === "nhan-su" || slug === "hanh-chinh") {
    return ["TO_TRINH_NHAN_SU_HANH_CHINH", "TRINH_KY_HOP_DONG", "TRINH_KY_TU_CHON", "TO_TRINH_CHU_TRUONG"];
  }
  if (slug === "cntt1" || slug === "cntt") {
    return ["TO_TRINH_CNTT", "BIEN_BAN_NGHIEM_THU", "TO_TRINH_CHU_TRUONG", "TRINH_KY_TU_CHON"];
  }
  if (hasLinkedIssue) {
    return ["TO_TRINH_CHU_TRUONG", "TO_TRINH_CNTT", "BIEN_BAN_NGHIEM_THU", "TRINH_KY_TU_CHON"];
  }
  return ["TRINH_KY_TU_CHON", "TO_TRINH_CHU_TRUONG", "PHIEU_DE_XUAT_MUA_SAM", "DE_NGHI_THANH_TOAN"];
}

export function isHighlightedTemplateForCreator(
  code: string,
  hasLinkedIssue = false,
  originWorkspaceSlug = ""
): boolean {
  const preferred = getPreferredTemplateCodesForDepartment(originWorkspaceSlug, hasLinkedIssue);
  const upper = code.toUpperCase();
  return upper === preferred[0] || upper === preferred[1];
}

export function prioritizeTemplatesForCreator(
  templates: readonly IWorkflowTemplate[],
  hasLinkedIssue = false,
  originWorkspaceSlug = ""
): IWorkflowTemplate[] {
  const preferred = getPreferredTemplateCodesForDepartment(originWorkspaceSlug, hasLinkedIssue);

  const getPriority = (tpl: IWorkflowTemplate, originalIndex: number): number => {
    const code = tpl.code.toUpperCase();
    const exactPos = preferred.indexOf(code);
    if (exactPos !== -1) {
      return (exactPos + 1) * 100 + originalIndex;
    }
    if (hasLinkedIssue && code.includes("CNTT")) {
      return 250 + originalIndex;
    }
    return 1000 + originalIndex;
  };

  const indexed = templates.map((tpl, idx) => ({ tpl, score: getPriority(tpl, idx) }));
  return sortByNumber(indexed, (entry) => entry.score).map((entry) => entry.tpl);
}

export function filterDirectoryUsers(
  users: readonly IApprovalUserSummary[],
  workspaceSlug?: string,
  query?: string
): IApprovalUserSummary[] {
  const normalizedSlug = (workspaceSlug ?? "").trim().toLowerCase();
  const normalizedQuery = (query ?? "").trim().toLowerCase();

  return users.filter((user) => {
    if (normalizedSlug && Array.isArray(user.workspace_slugs) && user.workspace_slugs.length > 0) {
      const inWorkspace = user.workspace_slugs.some((slug) => slug.toLowerCase() === normalizedSlug);
      if (!inWorkspace) return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [
      user.employee_code ?? "",
      user.display_name,
      user.job_title ?? "",
      user.department_name ?? "",
      user.email,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}
