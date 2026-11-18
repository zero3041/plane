/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import useSWR from "swr";
import {
  AlertTriangle,
  Building2,
  Check,
  Clock,
  Copy,
  FileText,
  Fingerprint,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { PlaneLockup } from "@plane/blocks/icons";
import type { IPublicApprovalVerificationResponse } from "@plane/types";
import { useParams, useSearchParams } from "next/navigation";
import type { Route } from "./+types/page";
import {
  PublicVerificationError,
  compareManualHashDigest,
  fetchPublicApprovalVerification,
  formatVerificationCurrency,
  formatVerificationDateTime,
  getActionTypeBadge,
  getApprovalStatusBadge,
  getDecisionBadge,
  getStepUpMethodBadge,
} from "../helpers";

type TSignatureItem = IPublicApprovalVerificationResponse["signatures"][number];

interface ISignatureRow {
  rowKey: string;
  sequenceNumber: number;
  signature: TSignatureItem;
}

export const meta: Route.MetaFunction = () => [
  { title: "Cổng Xác Thực Chứng Từ & Chữ Ký Điện Tử Nội Bộ" },
  {
    name: "description",
    content: "Xác thực tính toàn vẹn mật mã SHA-256 và chữ ký phê duyệt liên phòng ban trên chứng từ điện tử.",
  },
  { name: "robots", content: "noindex, nofollow" },
];

export const headers: Route.HeadersFunction = () => ({
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
});

export default function PublicApprovalVerifyPage() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const token = params.token ?? "";
  const hashQuery = searchParams.get("h");

  const [manualHashInput, setManualHashInput] = useState<string>(() => hashQuery ?? "");
  const [copiedField, setCopiedField] = useState<"snapshot" | "ledger" | null>(null);

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    token ? ["PUBLIC_WORKFLOW_VERIFY", token, hashQuery ?? ""] : null,
    () => fetchPublicApprovalVerification(token, hashQuery),
    { revalidateOnFocus: false }
  );

  const signatureRows = useMemo<ISignatureRow[]>(() => {
    if (!data?.signatures) return [];
    const seenKeys = new Map<string, number>();
    return data.signatures.map((signature, idx) => {
      const baseKey = `${signature.stage_name}|${signature.department_name}|${signature.action_type}|${signature.signer_name}|${signature.signed_at ?? "pending"}`;
      const occurrence = (seenKeys.get(baseKey) ?? 0) + 1;
      seenKeys.set(baseKey, occurrence);
      return {
        rowKey: `${baseKey}#${occurrence}`,
        sequenceNumber: idx + 1,
        signature,
      };
    });
  }, [data?.signatures]);

  const manualComparison = useMemo(() => {
    if (!data) return { state: "idle" as const };
    return compareManualHashDigest(manualHashInput, data.snapshot_sha256, data.ledger_head_hash);
  }, [data, manualHashInput]);

  const handleCopyDigest = async (value: string, field: "snapshot" | "ledger") => {
    if (!value || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current));
      }, 2000);
    } catch {
      // Clipboard write may be blocked by strict browser permissions; ignore gracefully.
    }
  };

  if (!token || (error instanceof PublicVerificationError && error.status === 404)) {
    return (
      <VerificationStateScreen
        tone="danger"
        title="Không tìm thấy chứng từ cần xác thực"
        description="Mã QR hoặc đường dẫn xác thực không tồn tại, đã bị thu hồi, hoặc không đúng định dạng. Vui lòng kiểm tra lại bản in chứng từ gốc."
      />
    );
  }

  if (error && !data) {
    return (
      <VerificationStateScreen
        tone="warning"
        title="Không thể kết nối máy chủ xác thực"
        description="Hệ thống tạm thời chưa phản hồi yêu cầu kiểm tra sổ cái mật mã. Vui lòng thử tải lại sau giây lát."
        onRetry={() => {
          void mutate();
        }}
      />
    );
  }

  return (
    <main className="min-h-screen bg-surface-1 text-primary">
      <header className="border-b border-subtle bg-surface-1">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-8">
          <div className="flex items-center gap-3">
            <PlaneLockup className="h-6 w-auto" />
            <span className="bg-subtle hidden h-4 w-px sm:inline-block" aria-hidden="true" />
            <span className="hidden text-body-xs-medium text-secondary sm:inline-block">
              Cổng Xác Thực Chứng Từ &amp; Chữ Ký Điện Tử Nội Bộ
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-layer-1 px-3 py-1 text-caption-md-medium text-secondary">
              <Fingerprint className="h-3.5 w-3.5 text-accent-primary" aria-hidden="true" />
              SHA-256 Audit Ledger
            </span>
            <button
              type="button"
              onClick={() => {
                void mutate();
              }}
              disabled={isValidating}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-caption-md-medium text-secondary transition-colors hover:bg-layer-1 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isValidating ? "animate-spin" : ""}`} aria-hidden="true" />
              Làm mới
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-9">
        <section className="space-y-1.5">
          <p className="tracking-wider text-caption-md-medium text-accent-primary uppercase">
            Xác Thực Chứng Từ Đa Phòng Ban · A4 Voucher Verification
          </p>
          <h1 className="text-h3-semibold text-primary">Cổng Xác Thực Chứng Từ &amp; Chữ Ký Điện Tử Nội Bộ</h1>
          <p className="text-body-sm-regular text-tertiary">
            Đối chiếu trực tiếp dữ liệu chứng từ gốc, chuỗi băm sổ cái kiểm toán bất biến (SHA-256) và lịch sử ký duyệt
            điện tử liên phòng ban.
          </p>
        </section>

        {isLoading && !data ? (
          <div className="space-y-4" aria-busy="true" aria-live="polite">
            <div className="rounded-xl border border-subtle bg-surface-1 px-6 py-10 text-center text-body-sm-regular text-tertiary">
              Đang kiểm tra chuỗi băm mật mã SHA-256 và chữ ký điện tử trên sổ cái…
            </div>
          </div>
        ) : data ? (
          <>
            <CryptographicStatusBanner data={data} hashQuery={hashQuery} />

            <div className="grid gap-6 lg:grid-cols-12">
              <section
                aria-labelledby="voucher-summary-heading"
                className="space-y-5 rounded-xl border border-subtle bg-surface-1 p-5 md:p-6 lg:col-span-7"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-caption-md-medium text-tertiary uppercase">
                      <FileText className="h-4 w-4 text-accent-primary" aria-hidden="true" />
                      <h2 id="voucher-summary-heading">Thông tin định danh chứng từ</h2>
                    </div>
                    <p className="text-h5-semibold text-primary">{data.title || "—"}</p>
                  </div>
                  <StatusPill className={getApprovalStatusBadge(data.status).className}>
                    {getApprovalStatusBadge(data.status).label}
                  </StatusPill>
                </div>

                <dl className="grid gap-4 sm:grid-cols-2">
                  <MetadataItem label="Mã tham chiếu hồ sơ" value={data.reference_code || "—"} mono />
                  <MetadataItem label="Số hiệu văn bản / chứng từ" value={data.document_number || "Chưa cấp số"} mono />
                  <MetadataItem label="Biểu mẫu / Quy trình" value={data.template_name || "—"} />
                  <MetadataItem
                    label="Đơn vị khởi tạo"
                    value={data.origin_department || "—"}
                    icon={<Building2 className="h-3.5 w-3.5 text-tertiary" aria-hidden="true" />}
                  />
                  <MetadataItem
                    label="Tổng giá trị chứng từ"
                    value={formatVerificationCurrency(data.total_amount, data.currency)}
                    highlight
                  />
                  <MetadataItem label="Vòng trình duyệt" value={`Vòng phê duyệt #${data.round_number}`} />
                  <MetadataItem label="Người trình ký" value={data.submitted_by_name || "—"} />
                  <MetadataItem
                    label="Thời điểm trình ký"
                    value={formatVerificationDateTime(data.submitted_at)}
                    icon={<Clock className="h-3.5 w-3.5 text-tertiary" aria-hidden="true" />}
                  />
                </dl>
              </section>

              <section
                aria-labelledby="crypto-proof-heading"
                className="space-y-5 rounded-xl border border-subtle bg-surface-1 p-5 md:p-6 lg:col-span-5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-subtle pb-4">
                  <div className="flex items-center gap-2 text-caption-md-medium text-tertiary uppercase">
                    <Fingerprint className="h-4 w-4 text-accent-primary" aria-hidden="true" />
                    <h2 id="crypto-proof-heading">Bằng chứng mật mã học (SHA-256)</h2>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption-md-medium ${
                      data.audit_chain_valid
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                    }`}
                  >
                    {data.audit_entries_count.toLocaleString("vi-VN")} bản ghi sổ cái
                  </span>
                </div>

                <div className="space-y-3">
                  <DigestDisplayBox
                    label="Mã băm dữ liệu chứng từ (Snapshot SHA-256)"
                    digest={data.snapshot_sha256}
                    copied={copiedField === "snapshot"}
                    onCopy={() => {
                      void handleCopyDigest(data.snapshot_sha256, "snapshot");
                    }}
                    matchedPrefixLength={
                      manualComparison.state === "matched" && manualComparison.target === "snapshot_sha256"
                        ? manualComparison.matchedLength
                        : 0
                    }
                  />

                  <DigestDisplayBox
                    label="Mã băm đỉnh chuỗi kiểm toán (Ledger Head Hash)"
                    digest={data.ledger_head_hash}
                    copied={copiedField === "ledger"}
                    onCopy={() => {
                      void handleCopyDigest(data.ledger_head_hash, "ledger");
                    }}
                    matchedPrefixLength={
                      manualComparison.state === "matched" && manualComparison.target === "ledger_head_hash"
                        ? manualComparison.matchedLength
                        : 0
                    }
                  />
                </div>

                <div className="space-y-2.5 rounded-lg border border-subtle bg-layer-1 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auditor-hash-checker" className="text-caption-md-medium text-primary">
                      Công cụ kiểm toán viên: Đối chiếu mã SHA-256 trên bản giấy
                    </label>
                    {manualHashInput && (
                      <button
                        type="button"
                        onClick={() => setManualHashInput("")}
                        className="text-caption-md-medium text-accent-primary hover:underline"
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                  <input
                    id="auditor-hash-checker"
                    type="text"
                    spellCheck={false}
                    autoComplete="off"
                    value={manualHashInput}
                    onChange={(event) => setManualHashInput(event.target.value)}
                    placeholder="Dán mã băm hoặc cụm ký tự đầu SHA-256 in trên góc phiếu A4…"
                    className="font-mono placeholder:font-sans h-10 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary placeholder:text-placeholder focus-visible:outline-2 focus-visible:outline-accent-strong"
                  />
                  <ManualHashFeedback result={manualComparison} />
                </div>
              </section>
            </div>

            <section
              aria-labelledby="signatures-ledger-heading"
              className="overflow-hidden rounded-xl border border-subtle bg-surface-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-layer-1 px-5 py-4 md:px-6">
                <div>
                  <h2 id="signatures-ledger-heading" className="text-body-md-medium text-primary">
                    Bảng đối chiếu chữ ký phê duyệt liên phòng ban theo trình tự thời gian
                  </h2>
                  <p className="mt-0.5 text-body-xs-regular text-tertiary">
                    Ghi nhận toàn bộ thao tác ký nháy, hội thiêm tham mưu, ký duyệt chính thức và đóng dấu văn thư tại
                    vòng #{data.round_number}.
                  </p>
                </div>
                <span className="rounded-full border border-subtle bg-surface-1 px-3 py-1 text-caption-md-medium text-secondary">
                  {signatureRows.length} lượt ký ghi nhận
                </span>
              </div>

              {signatureRows.length === 0 ? (
                <div className="px-6 py-12 text-center text-body-sm-regular text-tertiary">
                  Chưa có chữ ký hoàn tất nào được ghi nhận trong vòng trình duyệt hiện tại.
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[920px] border-collapse text-left">
                      <thead className="border-b border-subtle bg-surface-1 text-caption-md-medium text-tertiary">
                        <tr>
                          <th scope="col" className="px-4 py-3">
                            #
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Giai đoạn
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Phòng ban / Đơn vị
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Người ký &amp; Chức danh
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Vai trò ký
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Phương thức xác thực
                          </th>
                          <th scope="col" className="px-4 py-3">
                            Quyết định
                          </th>
                          <th scope="col" className="px-4 py-3 text-right">
                            Thời điểm ký
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle">
                        {signatureRows.map((row) => (
                          <SignatureTableRow key={row.rowKey} row={row} />
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="divide-y divide-subtle md:hidden">
                    {signatureRows.map((row) => (
                      <SignatureMobileCard key={row.rowKey} row={row} />
                    ))}
                  </div>
                </>
              )}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}

function CryptographicStatusBanner({
  data,
  hashQuery,
}: {
  data: IPublicApprovalVerificationResponse;
  hashQuery: string | null;
}) {
  const isSecurityAlert = !data.audit_chain_valid || data.hash_matches_query === false;
  const isFullyVerified = data.verified && data.audit_chain_valid && data.hash_matches_query !== false;

  if (isSecurityAlert) {
    return (
      <section
        role="alert"
        className="border-red-500/50 bg-red-500/10 text-red-900 dark:text-red-200 rounded-xl border-2 p-4 md:p-5"
      >
        <div className="flex items-start gap-3.5">
          <ShieldAlert className="text-red-600 dark:text-red-400 mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div className="space-y-1.5">
            <h2 className="text-body-md-semibold">
              CẢNH BÁO AN NINH — Mã kiểm tra hoặc chuỗi băm sổ cái không khớp với bản gốc!
            </h2>
            <p className="text-body-xs-regular opacity-90">
              {!data.audit_chain_valid && data.hash_matches_query === false
                ? "Phát hiện đồng thời sai lệch trong chuỗi liên kết sổ cái kiểm toán VÀ mã băm đính kèm trên QR không khớp với dữ liệu gốc."
                : !data.audit_chain_valid
                  ? "Chuỗi liên kết băm sổ cái kiểm toán (Audit Hash Chain) có dấu hiệu bị can thiệp hoặc đứt gãy tính toàn vẹn."
                  : `Tham số mã băm trên QR (${hashQuery ?? "h"}) không khớp với mã băm dữ liệu chứng từ hiện hành trên hệ thống. Không sử dụng bản in này để thanh toán hoặc hạch toán!`}
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (isFullyVerified) {
    return (
      <section
        role="status"
        className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 rounded-xl border-2 p-4 md:p-5"
      >
        <div className="flex items-start gap-3.5">
          <ShieldCheck className="text-emerald-600 dark:text-emerald-400 mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div className="space-y-1.5">
            <h2 className="text-body-md-semibold">
              CHỨNG TỪ ĐIỆN TỬ HỢP LỆ — Chuỗi băm kiểm toán SHA-256 nguyên vẹn, không phát hiện chỉnh sửa.
            </h2>
            <p className="text-body-xs-regular opacity-90">
              Toàn bộ {data.audit_entries_count.toLocaleString("vi-VN")} mắt xích trong sổ cái mật mã đã được kiểm chứng
              liên tục từ lúc khởi tạo đến chữ ký cuối cùng.
              {data.hash_matches_query === true ? " Mã đối chiếu từ QR khớp chính xác với bản gốc." : ""}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const statusMeta = getApprovalStatusBadge(data.status);
  return (
    <section
      role="status"
      className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200 rounded-xl border p-4 md:p-5"
    >
      <div className="flex items-start gap-3.5">
        <AlertTriangle className="text-amber-600 dark:text-amber-400 mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <div className="space-y-1.5">
          <h2 className="text-body-md-semibold">
            CHỨNG TỪ CHƯA HOÀN TẤT HIỆU LỰC — Trạng thái hiện tại: {statusMeta.label}
          </h2>
          <p className="text-body-xs-regular opacity-90">
            Chuỗi băm sổ cái SHA-256 hoàn toàn nguyên vẹn ({data.audit_entries_count.toLocaleString("vi-VN")} bản ghi),
            tuy nhiên hồ sơ chưa ở trạng thái phê duyệt hoàn tất cuối cùng để làm căn cứ giải ngân/thi hành.
          </p>
        </div>
      </div>
    </section>
  );
}

function MetadataItem({
  label,
  value,
  mono = false,
  highlight = false,
  icon,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-subtle bg-layer-1 p-3">
      <dt className="flex items-center gap-1.5 text-caption-md-regular text-tertiary">
        {icon}
        <span>{label}</span>
      </dt>
      <dd
        className={`mt-1 break-words ${mono ? "font-mono text-body-xs-medium" : "text-body-sm-medium"} ${
          highlight ? "text-accent-primary tabular-nums" : "text-primary"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function DigestDisplayBox({
  label,
  digest,
  copied,
  onCopy,
  matchedPrefixLength,
}: {
  label: string;
  digest: string;
  copied: boolean;
  onCopy: () => void;
  matchedPrefixLength: number;
}) {
  const safeDigest = digest || "—";
  const highlightedPart = matchedPrefixLength > 0 ? safeDigest.slice(0, matchedPrefixLength) : "";
  const remainingPart = matchedPrefixLength > 0 ? safeDigest.slice(matchedPrefixLength) : safeDigest;

  return (
    <div className="rounded-lg border border-subtle bg-layer-1 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption-md-medium text-tertiary">{label}</span>
        {digest && (
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-caption-md-medium text-secondary transition-colors hover:bg-surface-1 hover:text-primary"
          >
            {copied ? (
              <>
                <Check className="text-emerald-600 h-3 w-3" aria-hidden="true" />
                Đã sao chép
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                Sao chép
              </>
            )}
          </button>
        )}
      </div>
      <p className="font-mono mt-1.5 text-caption-md-regular leading-relaxed break-all text-primary select-all">
        {highlightedPart && (
          <mark className="bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 rounded px-0.5 font-semibold">
            {highlightedPart}
          </mark>
        )}
        {remainingPart}
      </p>
    </div>
  );
}

function ManualHashFeedback({ result }: { result: ReturnType<typeof compareManualHashDigest> }) {
  if (result.state === "idle") {
    return (
      <p className="text-caption-md-regular text-tertiary">
        Nhập tối thiểu 6 ký tự hệ thập lục phân (0-9, a-f) in trên phiếu giấy để kiểm tra trực tiếp không cần tải lại
        trang.
      </p>
    );
  }

  if (result.state === "invalid_format") {
    return (
      <p className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 rounded-md border px-2.5 py-2 text-caption-md-medium">
        Định dạng chưa hợp lệ: Mã băm SHA-256 chỉ gồm các ký tự 0-9 và a-f (tối đa 64 ký tự).
      </p>
    );
  }

  if (result.state === "too_short") {
    return (
      <p className="text-caption-md-regular text-tertiary">
        Đã nhập {result.normalizedLength}/6 ký tự tối thiểu — tiếp tục nhập thêm ký tự trên bản in để đối chiếu chính
        xác.
      </p>
    );
  }

  if (result.state === "matched") {
    const targetLabel =
      result.target === "snapshot_sha256"
        ? "Mã băm dữ liệu gốc (Snapshot SHA-256)"
        : "Mã băm đỉnh sổ cái (Ledger Head Hash)";
    return (
      <div className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 flex items-start gap-2 rounded-md border px-3 py-2 text-caption-md-medium">
        <Check className="text-emerald-600 dark:text-emerald-400 mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          TRÙNG KHỚP ({result.isFullMatch ? "Toàn bộ 64/64 ký tự" : `${result.matchedLength} ký tự đầu`}) với{" "}
          <strong>{targetLabel}</strong>.
        </span>
      </div>
    );
  }

  return (
    <div className="border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-200 flex items-start gap-2 rounded-md border px-3 py-2 text-caption-md-medium">
      <ShieldAlert className="text-red-600 dark:text-red-400 mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        KHÔNG KHỚP! Chuỗi mã <code className="font-mono">{result.normalizedInput.slice(0, 16)}</code> không trùng với mã
        băm chứng từ gốc lẫn sổ cái kiểm toán.
      </span>
    </div>
  );
}

function SignatureTableRow({ row }: { row: ISignatureRow }) {
  const { sequenceNumber, signature } = row;
  const roleBadge = getActionTypeBadge(signature.action_type);
  const decisionBadge = getDecisionBadge(signature.decision);
  const stepUpBadge = getStepUpMethodBadge(signature.step_up_method);

  return (
    <tr className="align-top transition-colors hover:bg-layer-1">
      <td className="font-mono px-4 py-3.5 text-caption-md-medium whitespace-nowrap text-tertiary">
        {String(sequenceNumber).padStart(2, "0")}
      </td>
      <td className="px-4 py-3.5 text-body-xs-medium text-primary">{signature.stage_name || "—"}</td>
      <td className="px-4 py-3.5 text-body-xs-regular text-secondary">{signature.department_name || "—"}</td>
      <td className="px-4 py-3.5">
        <p className="text-body-xs-medium text-primary">{signature.signer_name || "—"}</p>
        {signature.signer_job_title && (
          <p className="mt-0.5 text-caption-md-regular text-tertiary">{signature.signer_job_title}</p>
        )}
        {signature.delegated_from_name && (
          <p className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 mt-1 inline-flex rounded border px-2 py-0.5 text-caption-md-medium">
            Ký thay theo ủy quyền của {signature.delegated_from_name}
          </p>
        )}
      </td>
      <td className="px-4 py-3.5">
        <StatusPill className={roleBadge.className}>{roleBadge.label}</StatusPill>
      </td>
      <td className="px-4 py-3.5">
        <div className="space-y-1">
          <StatusPill className={stepUpBadge.className}>{stepUpBadge.codeLabel}</StatusPill>
          <p className="text-caption-md-regular text-tertiary">{stepUpBadge.label}</p>
        </div>
      </td>
      <td className="px-4 py-3.5">
        <StatusPill className={decisionBadge.className}>{decisionBadge.label}</StatusPill>
      </td>
      <td className="font-mono px-4 py-3.5 text-right text-caption-md-regular whitespace-nowrap text-secondary tabular-nums">
        {formatVerificationDateTime(signature.signed_at)}
      </td>
    </tr>
  );
}

function SignatureMobileCard({ row }: { row: ISignatureRow }) {
  const { sequenceNumber, signature } = row;
  const roleBadge = getActionTypeBadge(signature.action_type);
  const decisionBadge = getDecisionBadge(signature.decision);
  const stepUpBadge = getStepUpMethodBadge(signature.step_up_method);

  return (
    <article className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-caption-md-medium text-tertiary">
            #{String(sequenceNumber).padStart(2, "0")} · {signature.stage_name || "—"}
          </p>
          <p className="mt-0.5 text-body-sm-medium text-primary">{signature.signer_name || "—"}</p>
          {signature.signer_job_title && (
            <p className="text-caption-md-regular text-secondary">{signature.signer_job_title}</p>
          )}
        </div>
        <StatusPill className={decisionBadge.className}>{decisionBadge.label}</StatusPill>
      </div>

      {signature.delegated_from_name && (
        <p className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 rounded border px-2.5 py-1 text-caption-md-medium">
          Ký thay theo ủy quyền của {signature.delegated_from_name}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <StatusPill className={roleBadge.className}>{roleBadge.label}</StatusPill>
        <StatusPill className={stepUpBadge.className}>
          {stepUpBadge.codeLabel} · {stepUpBadge.label}
        </StatusPill>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-caption-md-regular text-tertiary">
        <span>{signature.department_name || "—"}</span>
        <span className="font-mono tabular-nums">{formatVerificationDateTime(signature.signed_at)}</span>
      </div>
    </article>
  );
}

function StatusPill({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption-md-medium ${className}`}>
      {children}
    </span>
  );
}

function VerificationStateScreen({
  tone,
  title,
  description,
  onRetry,
}: {
  tone: "danger" | "warning";
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-1 px-4 text-primary">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-subtle bg-surface-1 p-7 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-subtle bg-layer-1">
          {tone === "danger" ? (
            <ShieldAlert className="text-red-600 dark:text-red-400 h-6 w-6" aria-hidden="true" />
          ) : (
            <AlertTriangle className="text-amber-600 dark:text-amber-400 h-6 w-6" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-1.5">
          <h1 className="text-body-md-semibold text-primary">{title}</h1>
          <p className="text-body-sm-regular text-secondary">{description}</p>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent-primary px-4 text-body-xs-medium text-on-color transition-opacity hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Thử kiểm tra lại
          </button>
        )}
      </div>
    </main>
  );
}
