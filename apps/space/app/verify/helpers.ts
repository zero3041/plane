/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type {
  IPublicApprovalVerificationResponse,
  TApprovalDecision,
  TApprovalInstanceStatus,
  TApprovalStepActionType,
  TStepUpAuthMethod,
} from "@plane/types";

export type TBadgeTone = "success" | "danger" | "warning" | "info" | "neutral";

export interface IBadgeMeta {
  label: string;
  tone: TBadgeTone;
  className: string;
}

export type THashComparisonResult =
  | { state: "idle" }
  | { state: "invalid_format" }
  | { state: "too_short"; normalizedLength: number }
  | {
      state: "matched";
      target: "snapshot_sha256" | "ledger_head_hash";
      isFullMatch: boolean;
      matchedLength: number;
    }
  | { state: "mismatch"; normalizedInput: string };

const TONE_CLASS_MAP: Record<TBadgeTone, string> = {
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  danger: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  neutral: "border-subtle bg-layer-1 text-secondary",
};

const STATUS_META: Record<TApprovalInstanceStatus, { label: string; tone: TBadgeTone }> = {
  DRAFT: { label: "Bản nháp", tone: "neutral" },
  PENDING: { label: "Đang trình ký", tone: "info" },
  CLARIFICATION_NEEDED: { label: "Cần giải trình", tone: "warning" },
  CHANGES_REQUESTED: { label: "Yêu cầu chỉnh sửa", tone: "warning" },
  APPROVED: { label: "Đã phê duyệt", tone: "success" },
  REJECTED: { label: "Đã từ chối", tone: "danger" },
  WITHDRAWN: { label: "Đã thu hồi", tone: "neutral" },
};

const ACTION_TYPE_META: Record<TApprovalStepActionType, { label: string; tone: TBadgeTone }> = {
  REVIEW_INITIAL: { label: "Ký nháy thẩm định", tone: "info" },
  CO_SIGN_ADVISORY: { label: "Hội thiêm / Tham mưu", tone: "warning" },
  FINAL_APPROVE: { label: "Ký duyệt chính thức", tone: "success" },
  CLERICAL_SEAL: { label: "Văn thư đóng dấu", tone: "neutral" },
};

const DECISION_META: Record<TApprovalDecision, { label: string; tone: TBadgeTone }> = {
  PENDING: { label: "Chờ xử lý", tone: "neutral" },
  INITIALED: { label: "Đã ký nháy", tone: "info" },
  APPROVED: { label: "Đã ký duyệt", tone: "success" },
  ADVISORY_NOTED: { label: "Đã tham mưu", tone: "info" },
  CHANGES_REQUESTED: { label: "Yêu cầu sửa đổi", tone: "warning" },
  RETURNED_PREV_STEP: { label: "Trả về bước trước", tone: "warning" },
  REJECTED: { label: "Từ chối", tone: "danger" },
  SUPERSEDED: { label: "Đã thay thế", tone: "neutral" },
  WITHDRAWN: { label: "Đã thu hồi", tone: "neutral" },
};

const STEP_UP_META: Record<TStepUpAuthMethod, { label: string; codeLabel: string; tone: TBadgeTone }> = {
  NONE: { label: "Xác thực phiên nội bộ", codeLabel: "SESSION", tone: "neutral" },
  PASSWORD: { label: "Mật khẩu xác nhận", codeLabel: "PASSWORD", tone: "info" },
  PIN: { label: "Mã PIN ký duyệt", codeLabel: "PIN", tone: "info" },
  TOTP: { label: "Xác thực 2 lớp (OTP)", codeLabel: "TOTP", tone: "success" },
  SMARTCA: { label: "Chữ ký số VNPT SmartCA", codeLabel: "SMARTCA", tone: "success" },
  MYSIGN: { label: "Chữ ký số Viettel MySign", codeLabel: "MYSIGN", tone: "success" },
  USB_TOKEN: { label: "Chữ ký số USB Token", codeLabel: "USB_TOKEN", tone: "success" },
};

export class PublicVerificationError extends Error {
  status: number;

  constructor(status: number) {
    super(status === 404 ? "invalid-verification-link" : "verification-fetch-error");
    this.status = status;
  }
}

export async function fetchPublicApprovalVerification(
  token: string,
  hashQuery?: string | null
): Promise<IPublicApprovalVerificationResponse> {
  const trimmedHash = hashQuery?.trim();
  const apiBaseUrl = API_BASE_URL.replace(/\/+$/, "");
  const endpoint = `${apiBaseUrl}/api/public/workflows/verify/${encodeURIComponent(token)}/${
    trimmedHash ? `?h=${encodeURIComponent(trimmedHash)}` : ""
  }`;

  const response = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    credentials: "omit",
  });

  if (!response.ok) {
    throw new PublicVerificationError(response.status);
  }

  return response.json() as Promise<IPublicApprovalVerificationResponse>;
}

export function getApprovalStatusBadge(status: TApprovalInstanceStatus): IBadgeMeta {
  const meta = STATUS_META[status] ?? { label: status, tone: "neutral" as const };
  return {
    label: meta.label,
    tone: meta.tone,
    className: TONE_CLASS_MAP[meta.tone],
  };
}

export function getActionTypeBadge(actionType: TApprovalStepActionType): IBadgeMeta {
  const meta = ACTION_TYPE_META[actionType] ?? { label: actionType, tone: "neutral" as const };
  return {
    label: meta.label,
    tone: meta.tone,
    className: TONE_CLASS_MAP[meta.tone],
  };
}

export function getDecisionBadge(decision: TApprovalDecision): IBadgeMeta {
  const meta = DECISION_META[decision] ?? { label: decision, tone: "neutral" as const };
  return {
    label: meta.label,
    tone: meta.tone,
    className: TONE_CLASS_MAP[meta.tone],
  };
}

export function getStepUpMethodBadge(method: TStepUpAuthMethod): IBadgeMeta & { codeLabel: string } {
  const meta = STEP_UP_META[method] ?? { label: method, codeLabel: method, tone: "neutral" as const };
  return {
    label: meta.label,
    codeLabel: meta.codeLabel,
    tone: meta.tone,
    className: TONE_CLASS_MAP[meta.tone],
  };
}

export function formatVerificationCurrency(
  amount: string | number | null | undefined,
  currency = "VND",
  locale = "vi-VN"
): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const normalizedCurrency = (currency || "VND").trim().toUpperCase();
  const isZeroDecimalCurrency = normalizedCurrency === "VND" || normalizedCurrency === "JPY";

  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: normalizedCurrency,
      maximumFractionDigits: isZeroDecimalCurrency ? 0 : 2,
    });
  } catch {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    });
  }

  if (typeof amount === "string") {
    const integerMatch = /^(-?\d+)(?:\.0+)?$/.exec(amount.trim());
    if (integerMatch) {
      return formatter.format(BigInt(integerMatch[1]));
    }
  }

  const numericAmount = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(numericAmount)) return "—";
  return formatter.format(numericAmount);
}

export function formatVerificationDateTime(value: string | null | undefined, locale = "vi-VN"): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
}

export function normalizeHexDigestInput(raw: string): string {
  return raw
    .trim()
    .replace(/^sha-?256\s*:\s*/i, "")
    .replace(/[\s-]+/g, "")
    .toLowerCase();
}

export function compareManualHashDigest(
  rawInput: string,
  snapshotSha256: string,
  ledgerHeadHash: string
): THashComparisonResult {
  const cleaned = normalizeHexDigestInput(rawInput);
  if (!cleaned) {
    return { state: "idle" };
  }

  if (!/^[0-9a-f]+$/.test(cleaned) || cleaned.length > 64) {
    return { state: "invalid_format" };
  }

  if (cleaned.length < 6) {
    return { state: "too_short", normalizedLength: cleaned.length };
  }

  const normalizedSnapshot = snapshotSha256.trim().toLowerCase();
  if (normalizedSnapshot && normalizedSnapshot.startsWith(cleaned)) {
    return {
      state: "matched",
      target: "snapshot_sha256",
      isFullMatch: cleaned.length === normalizedSnapshot.length,
      matchedLength: cleaned.length,
    };
  }

  const normalizedLedger = ledgerHeadHash.trim().toLowerCase();
  if (normalizedLedger && normalizedLedger.startsWith(cleaned)) {
    return {
      state: "matched",
      target: "ledger_head_hash",
      isFullMatch: cleaned.length === normalizedLedger.length,
      matchedLength: cleaned.length,
    };
  }

  return {
    state: "mismatch",
    normalizedInput: cleaned,
  };
}
