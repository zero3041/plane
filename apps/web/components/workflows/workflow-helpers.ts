/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type {
  IApprovalDecisionPayload,
  IApprovalFieldDiffItem,
  IApprovalRound,
  TApprovalDecision,
  TApprovalInstanceStatus,
  TApprovalQuorumMode,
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
  require_executive: "Trình Ban Giám Đốc",
  document_number: "Số văn bản ban hành",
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
      return "Hội thiêm / Cho ý kiến lưu ý";
    case "FINAL_APPROVE":
      return "Ký duyệt chính thức";
    case "CLERICAL_SEAL":
      return "Cấp số & Ban hành";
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
    badges.push({ text: "Quyền phủ quyết Veto", className: "bg-danger-subtle text-danger-primary" });
  }
  return { label: baseLabel, badges };
}

export function getSigningLevelLabel(level: TApprovalSigningLevel): string {
  switch (level) {
    case "L1_INTERNAL":
      return "Mức 1 · Xác thực nội bộ";
    case "L2_PDF_STAMP":
      return "Mức 2 · Đóng dấu chữ ký PDF/A4";
    case "L3_CA_DIGITAL":
      return "Mức 3 · Chữ ký số CA";
  }
}

export function getStepUpBadgeLabel(method: TStepUpAuthMethod | undefined | null): string | null {
  switch (method) {
    case "PIN":
      return "PIN";
    case "TOTP":
      return "TOTP";
    case "SMARTCA":
      return "CA · VNPT SmartCA";
    case "MYSIGN":
      return "CA · Viettel MySign";
    case "USB_TOKEN":
      return "CA · USB Token";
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
        label: "Hội thiêm / Cho ý kiến lưu ý",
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

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    if (!snapshotSha256 || trimmed.includes("hash=")) return trimmed;
    const sep = trimmed.includes("?") ? "&" : "?";
    return `${trimmed}${sep}hash=${encodeURIComponent(snapshotSha256)}`;
  }

  const relativePath = trimmed.startsWith("/") ? trimmed : `/spaces/verify/${encodeURIComponent(trimmed)}/`;
  const withHash =
    snapshotSha256 && !relativePath.includes("hash=")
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
      label: "Quá hạn SLA",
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
      label: `Quá hạn ${overdueHours}h`,
      isBreached: true,
      badgeClass: "bg-danger-subtle text-danger-primary",
    };
  }
  const remainingHours = Math.ceil(diffMs / 3_600_000);
  if (remainingHours <= 4) {
    return {
      label: `Còn ${remainingHours}h SLA`,
      isBreached: false,
      badgeClass: "bg-warning-subtle text-warning-primary",
    };
  }
  return {
    label: `Còn ${remainingHours}h SLA`,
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
