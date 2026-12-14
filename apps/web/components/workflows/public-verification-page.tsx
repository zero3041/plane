/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { AlertTriangle, CheckCircle2, CircleX, FileCheck2, LoaderCircle, ShieldCheck } from "lucide-react";
import { PlaneLockup } from "@plane/blocks/icons";
import type { IPublicApprovalVerificationResponse } from "@plane/types";
import { formatDateTimeVi, formatVndAmount, getInstanceStatusMeta } from "./workflow-helpers";
import { workflowService } from "@/services/workflow.service";

interface Props {
  token: string;
  hashQuery: string | null;
}

function getErrorMessage(error: unknown): string {
  const responseError = error as { response?: { data?: { detail?: string } } };
  return responseError.response?.data?.detail ?? "Không thể kết nối tới dịch vụ xác minh. Vui lòng thử lại sau.";
}

function HashRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-body-xs-medium text-secondary">{label}</p>
      <p className="break-all rounded-md border border-subtle bg-layer-1 px-3 py-2 font-mono text-body-xs-regular text-primary">
        {value || "—"}
      </p>
    </div>
  );
}

function VerificationResult({ data }: { data: IPublicApprovalVerificationResponse }) {
  const statusMeta = getInstanceStatusMeta(data.status);
  const statusMessage = data.verified
    ? "Chữ ký và chuỗi kiểm toán hợp lệ."
    : data.hash_matches_query === false
      ? "Mã xác minh trên đường dẫn không khớp với chứng từ."
      : !data.audit_chain_valid
        ? "Chuỗi kiểm toán có dấu hiệu không hợp lệ."
        : "Chứng từ chưa đủ điều kiện để xác minh.";

  return (
    <div className="space-y-5">
      <section
        aria-live="polite"
        className={`flex items-start gap-4 rounded-xl border p-5 ${
          data.verified ? "border-success-primary/30 bg-success-subtle" : "border-danger-primary/30 bg-danger-subtle"
        }`}
      >
        <div
          className={`mt-0.5 grid size-11 shrink-0 place-items-center rounded-full ${
            data.verified ? "bg-success-primary/10 text-success-primary" : "bg-danger-primary/10 text-danger-primary"
          }`}
        >
          {data.verified ? <CheckCircle2 className="size-6" /> : <CircleX className="size-6" />}
        </div>
        <div>
          <h2 className="text-heading-sm-semibold text-primary">
            {data.verified ? "Chứng từ hợp lệ" : "Không thể xác minh chứng từ"}
          </h2>
          <p className="mt-1 text-body-sm-regular text-secondary">{statusMessage}</p>
        </div>
      </section>

      <section className="rounded-xl border border-subtle bg-surface-1 p-5 sm:p-6">
        <div className="flex items-start gap-3 border-b border-subtle pb-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-subtle text-accent-primary">
            <FileCheck2 className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-body-xs-medium text-secondary">{data.document_number || data.reference_code}</p>
            <h3 className="mt-1 text-heading-sm-semibold text-primary">{data.title}</h3>
            <p className="mt-1 text-body-sm-regular text-secondary">{data.template_name}</p>
          </div>
        </div>

        <dl className="grid gap-4 py-5 sm:grid-cols-2">
          <div>
            <dt className="text-body-xs-medium text-secondary">Đơn vị trình</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">{data.origin_department || "—"}</dd>
          </div>
          <div>
            <dt className="text-body-xs-medium text-secondary">Trạng thái hồ sơ</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">{statusMeta.label}</dd>
          </div>
          <div>
            <dt className="text-body-xs-medium text-secondary">Giá trị</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">
              {formatVndAmount(data.total_amount, data.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-body-xs-medium text-secondary">Người trình</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">{data.submitted_by_name || "—"}</dd>
          </div>
          <div>
            <dt className="text-body-xs-medium text-secondary">Thời điểm trình</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">{formatDateTimeVi(data.submitted_at)}</dd>
          </div>
          <div>
            <dt className="text-body-xs-medium text-secondary">Vòng phê duyệt</dt>
            <dd className="mt-1 text-body-sm-medium text-primary">Vòng {data.round_number}</dd>
          </div>
        </dl>

        <div className="grid gap-4 border-t border-subtle pt-5">
          <HashRow label="Mã băm SHA-256 của bản chụp hồ sơ" value={data.snapshot_sha256} />
          <HashRow label="Mã băm đầu sổ kiểm toán" value={data.ledger_head_hash} />
        </div>
      </section>

      <section className="rounded-xl border border-subtle bg-surface-1 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-accent-primary" />
          <h3 className="text-heading-xs-semibold text-primary">Kiểm tra toàn vẹn</h3>
        </div>
        <div className="mt-4 divide-y divide-subtle">
          <VerificationCheck label="Chuỗi kiểm toán" valid={data.audit_chain_valid} />
          {data.hash_matches_query !== null && (
            <VerificationCheck label="Mã xác minh trên đường dẫn" valid={data.hash_matches_query} />
          )}
          <div className="flex items-center justify-between gap-3 py-3 text-body-sm-regular">
            <span className="text-secondary">Số bản ghi kiểm toán</span>
            <span className="font-medium text-primary">{data.audit_entries_count}</span>
          </div>
        </div>
      </section>

      {data.signatures.length > 0 && (
        <section className="rounded-xl border border-subtle bg-surface-1 p-5 sm:p-6">
          <h3 className="text-heading-xs-semibold text-primary">Người ký</h3>
          <div className="mt-3 divide-y divide-subtle">
            {data.signatures.map((signature, index) => (
              <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between" key={`${signature.stage_name}-${signature.signer_name}-${index}`}>
                <div>
                  <p className="text-body-sm-medium text-primary">{signature.signer_name}</p>
                  <p className="text-body-xs-regular text-secondary">
                    {signature.signer_job_title || signature.department_name} · {signature.stage_name}
                  </p>
                </div>
                <p className="text-body-xs-regular text-secondary">{formatDateTimeVi(signature.signed_at)}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function VerificationCheck({ label, valid }: { label: string; valid: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-body-sm-regular">
      <span className="text-secondary">{label}</span>
      <span className={`inline-flex items-center gap-1.5 font-medium ${valid ? "text-success-primary" : "text-danger-primary"}`}>
        {valid ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
        {valid ? "Hợp lệ" : "Không hợp lệ"}
      </span>
    </div>
  );
}

export function PublicWorkflowVerificationPage({ token, hashQuery }: Props) {
  const { data, error, isLoading } = useSWR<IPublicApprovalVerificationResponse>(
    token ? ["WORKFLOW_PUBLIC_VERIFICATION", token, hashQuery] : null,
    () => workflowService.getPublicVerification(token, hashQuery ?? undefined),
    { shouldRetryOnError: false }
  );

  return (
    <div className="h-full overflow-y-auto bg-surface-2 px-4 py-8 sm:px-6">
      <main className="mx-auto w-full max-w-3xl space-y-6">
        <header className="flex items-center justify-between border-b border-subtle pb-5">
          <PlaneLockup className="h-6 w-auto text-primary" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-surface-1 px-3 py-1.5 text-body-xs-medium text-secondary">
            <ShieldCheck className="size-4 text-accent-primary" />
            Tra cứu công khai
          </span>
        </header>

        <div>
          <p className="text-body-xs-semibold uppercase tracking-wide text-accent-primary">Xác minh chứng từ</p>
          <h1 className="mt-2 text-heading-lg-semibold text-primary">Kết quả xác thực hồ sơ điện tử</h1>
          <p className="mt-2 text-body-sm-regular text-secondary">
            Kết quả được đối chiếu với chữ ký số, bản chụp hồ sơ và chuỗi kiểm toán của hồ sơ.
          </p>
        </div>

        {isLoading && (
          <div className="flex items-center gap-3 rounded-xl border border-subtle bg-surface-1 p-6 text-body-sm-medium text-secondary">
            <LoaderCircle className="size-5 animate-spin text-accent-primary" />
            Đang kiểm tra tính toàn vẹn của chứng từ…
          </div>
        )}

        {!token && (
          <div className="rounded-xl border border-danger-primary/30 bg-danger-subtle p-5 text-body-sm-regular text-danger-primary">
            Link xác minh thiếu mã chứng từ.
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger-primary/30 bg-danger-subtle p-5">
            <CircleX className="mt-0.5 size-5 shrink-0 text-danger-primary" />
            <div>
              <p className="text-body-sm-semibold text-danger-primary">Không tìm thấy chứng từ xác minh</p>
              <p className="mt-1 text-body-sm-regular text-secondary">{getErrorMessage(error)}</p>
            </div>
          </div>
        )}

        {data && <VerificationResult data={data} />}

        <footer className="border-t border-subtle pt-4 text-center text-body-xs-regular text-tertiary">
          Trang xác minh công khai · Không yêu cầu đăng nhập
        </footer>
      </main>
    </div>
  );
}
