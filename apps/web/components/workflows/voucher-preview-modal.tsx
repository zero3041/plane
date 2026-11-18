/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { AlertTriangle, CheckCircle2, ExternalLink, Printer, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { useTranslation } from "@plane/i18n";
import { workflowService } from "@/services/workflow.service";
import {
  buildVerificationUrl,
  formatDateTimeVi,
  formatDiffValue,
  formatFileSize,
  formatVndAmount,
  getActionTypeLabel,
  getDecisionMeta,
  getFieldDisplayLabel,
  getInstanceStatusMeta,
  getStepUpBadgeLabel,
  withStableKeys,
} from "./workflow-helpers";

interface VoucherPreviewModalProps {
  instanceId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export function VoucherPreviewModal({ instanceId, isOpen, onClose }: VoucherPreviewModalProps) {
  const { t } = useTranslation();
  const {
    data: voucher,
    error,
    isLoading,
  } = useSWR(isOpen && instanceId ? ["WORKFLOW_VOUCHER", instanceId] : null, () =>
    workflowService.getVoucher(instanceId!)
  );

  const verificationHref = voucher
    ? buildVerificationUrl(voucher.verification_path || voucher.verification_token, voucher.snapshot_sha256)
    : "";

  const qrImageSrc = voucher?.qr_svg ? `data:image/svg+xml;utf8,${encodeURIComponent(voucher.qr_svg)}` : null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogMain>
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
              <DialogHeading>
                <DialogTitle>{t("home.workflows.actions.view_voucher")}</DialogTitle>
              </DialogHeading>
              <div className="flex items-center gap-2">
                {voucher && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3 text-body-xs-medium text-white transition-opacity hover:opacity-90"
                  >
                    <Printer className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("home.workflows.actions.print_pdf")}</span>
                  </button>
                )}
                <Button variant="tertiary" size="sm" stretch="auto" label="Đóng" onClick={onClose} />
              </div>
            </div>
          </DialogHeader>

          <DialogBody tabIndex={0}>
            {isLoading && (
              <div className="py-16 text-center text-body-sm-regular text-secondary">
                Đang dựng Phiếu trình điện tử chuẩn A4 & kiểm tra chữ ký...
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="border-danger-primary/30 rounded-lg border bg-danger-subtle p-4 text-body-sm-regular text-danger-primary"
              >
                Không tải được Phiếu trình điện tử. Vui lòng thử lại sau.
              </div>
            )}

            {voucher && (
              <article
                id="electronic-approval-voucher-a4"
                className="border-neutral-300 text-neutral-900 shadow-sm mx-auto max-w-[210mm] space-y-6 rounded-lg border bg-white p-6 sm:p-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none"
              >
                {/* Administrative Header */}
                <header className="border-neutral-300 grid grid-cols-1 gap-4 border-b pb-5 sm:grid-cols-2">
                  <div className="space-y-1 text-center sm:text-left">
                    <p className="text-xs text-neutral-800 font-bold tracking-wide uppercase">
                      {voucher.origin_department || "KHỐI PHÒNG BAN CHỨC NĂNG"}
                    </p>
                    <p className="text-xs text-neutral-700">
                      Số tham chiếu: <span className="font-semibold">{voucher.reference_code}</span>
                    </p>
                    {voucher.document_number && (
                      <p className="text-xs text-neutral-700">
                        Số văn bản ban hành: <span className="font-semibold">{voucher.document_number}</span>
                      </p>
                    )}
                    <p className="text-xs text-neutral-600">
                      Lần trình: <span className="font-medium">{voucher.round_number}</span> · Mẫu:{" "}
                      {voucher.template_code}
                    </p>
                  </div>

                  <div className="space-y-1 text-center">
                    <p className="text-xs text-neutral-900 font-bold tracking-wide uppercase">
                      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                    </p>
                    <p className="text-xs font-semibold underline underline-offset-4">Độc lập - Tự do - Hạnh phúc</p>
                    <p className="text-xs text-neutral-600 pt-1 italic">
                      Ngày lập phiếu: {formatDateTimeVi(voucher.submitted_at || voucher.generated_at)}
                    </p>
                  </div>
                </header>

                {/* Document Title */}
                <div className="space-y-1.5 text-center">
                  <p className="text-xs tracking-widest text-neutral-500 font-semibold uppercase">
                    PHIẾU TRÌNH PHÊ DUYỆT ĐIỆN TỬ LIÊN PHÒNG BAN
                  </p>
                  <h1 className="text-lg text-neutral-900 font-bold uppercase">{voucher.title}</h1>
                  <div className="inline-flex items-center gap-2 pt-1">
                    <span className="border-neutral-300 bg-neutral-100 text-xs text-neutral-800 rounded border px-2.5 py-0.5 font-semibold">
                      Trạng thái: {getInstanceStatusMeta(voucher.status).label}
                    </span>
                  </div>
                </div>

                {/* Metadata Summary Table */}
                <section className="border-neutral-300 overflow-hidden rounded border">
                  <table className="text-xs w-full border-collapse text-left">
                    <tbody className="divide-neutral-200 divide-y">
                      <tr>
                        <th className="bg-neutral-50 text-neutral-700 w-44 px-3 py-2 font-semibold">Đơn vị khởi tạo</th>
                        <td className="text-neutral-900 px-3 py-2">{voucher.origin_department || "—"}</td>
                        <th className="bg-neutral-50 text-neutral-700 w-40 px-3 py-2 font-semibold">Người trình ký</th>
                        <td className="text-neutral-900 px-3 py-2">
                          {voucher.submitted_by.display_name} ({voucher.submitted_by.email})
                        </td>
                      </tr>
                      <tr>
                        <th className="bg-neutral-50 text-neutral-700 px-3 py-2 font-semibold">Loại quy trình</th>
                        <td className="text-neutral-900 px-3 py-2">{voucher.template_name}</td>
                        <th className="bg-neutral-50 text-neutral-700 px-3 py-2 font-semibold">Tổng giá trị đề xuất</th>
                        <td className="text-neutral-900 px-3 py-2 font-bold">
                          {formatVndAmount(voucher.total_amount, voucher.currency)}
                        </td>
                      </tr>
                      {(voucher.issue_identifier || voucher.dntt_reference_number) && (
                        <tr>
                          <th className="bg-neutral-50 text-neutral-700 px-3 py-2 font-semibold">Hạng mục công việc</th>
                          <td className="text-neutral-900 px-3 py-2">{voucher.issue_identifier || "—"}</td>
                          <th className="bg-neutral-50 text-neutral-700 px-3 py-2 font-semibold">Mã hồ sơ ĐNTT</th>
                          <td className="text-neutral-900 px-3 py-2">{voucher.dntt_reference_number || "—"}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>

                {/* Summary */}
                {voucher.summary && (
                  <section className="space-y-1.5">
                    <h2 className="text-xs text-neutral-800 font-bold tracking-wide uppercase">
                      I. Tóm tắt nội dung tờ trình
                    </h2>
                    <p className="border-neutral-200 bg-neutral-50 text-xs text-neutral-800 rounded border p-3 leading-relaxed whitespace-pre-wrap">
                      {voucher.summary}
                    </p>
                  </section>
                )}

                {/* Frozen Form Data */}
                {Object.keys(voucher.form_data ?? {}).length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs text-neutral-800 font-bold tracking-wide uppercase">
                      II. Chi tiết nội dung & chỉ tiêu phê duyệt
                    </h2>
                    <div className="border-neutral-300 overflow-hidden rounded border">
                      <table className="text-xs w-full border-collapse text-left">
                        <tbody className="divide-neutral-200 divide-y">
                          {Object.entries(voucher.form_data).map(([fieldKey, val]) => (
                            <tr key={fieldKey}>
                              <th className="bg-neutral-50 text-neutral-700 w-56 px-3 py-2 font-semibold">
                                {getFieldDisplayLabel(fieldKey)}
                              </th>
                              <td className="text-neutral-900 px-3 py-2 whitespace-pre-wrap">{formatDiffValue(val)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* Attachments SHA-256 */}
                {voucher.attachments_manifest.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs text-neutral-800 font-bold tracking-wide uppercase">
                      III. Hồ sơ đính kèm đã niêm phong mã băm SHA-256
                    </h2>
                    <div className="border-neutral-300 overflow-hidden rounded border">
                      <table className="text-xs w-full border-collapse text-left">
                        <thead className="bg-neutral-100 text-neutral-700">
                          <tr>
                            <th className="px-3 py-1.5">Tên tệp đính kèm</th>
                            <th className="px-3 py-1.5">Dung lượng</th>
                            <th className="px-3 py-1.5">Mã băm SHA-256</th>
                          </tr>
                        </thead>
                        <tbody className="divide-neutral-200 divide-y">
                          {voucher.attachments_manifest.map((att) => (
                            <tr key={att.asset_id}>
                              <td className="text-neutral-900 px-3 py-1.5 font-medium">{att.filename}</td>
                              <td className="text-neutral-600 px-3 py-1.5">{formatFileSize(att.size)}</td>
                              <td className="font-mono text-neutral-600 px-3 py-1.5 text-[10px] break-all">
                                {att.sha256}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* Advisory Notes Callout */}
                {voucher.advisory_notes.length > 0 && (
                  <section className="border-amber-400 bg-amber-50 rounded border p-3.5">
                    <div className="text-xs text-amber-900 flex items-center gap-1.5 font-bold uppercase">
                      <AlertTriangle className="text-amber-700 size-4 shrink-0" aria-hidden="true" />
                      <span>Ý kiến hội thiêm / Tham mưu lưu ý</span>
                    </div>
                    <ul className="text-xs text-amber-950 mt-2 space-y-1.5">
                      {withStableKeys(
                        voucher.advisory_notes,
                        (note) => `${note.department}-${note.author_name}-${note.created_at ?? ""}`
                      ).map(({ item: note, key }) => (
                        <li key={key}>
                          <strong>{note.department}</strong> ({note.author_name}): “{note.comment}”
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Signature Matrix Grid */}
                <section className="space-y-2.5">
                  <h2 className="text-xs text-neutral-800 font-bold tracking-wide uppercase">
                    IV. Bảng xác nhận chữ ký điện tử liên phòng ban
                  </h2>
                  {voucher.signatures.length === 0 ? (
                    <p className="border-neutral-300 text-xs text-neutral-500 rounded border border-dashed p-4 text-center">
                      Chưa có chữ ký nào được ghi nhận trên vòng trình hiện tại.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {withStableKeys(
                        voucher.signatures,
                        (cell) => `${cell.stage_order}-${cell.node_name}-${cell.signer_email}-${cell.signed_at ?? ""}`
                      ).map(({ item: cell, key }) => {
                        const stepUpBadge = getStepUpBadgeLabel(cell.step_up_method);
                        const decisionInfo = getDecisionMeta(cell.decision);
                        return (
                          <div
                            key={key}
                            className="border-neutral-300 bg-neutral-50/50 flex flex-col justify-between rounded border p-3 text-center"
                          >
                            <div className="border-neutral-200 space-y-0.5 border-b pb-2">
                              <p className="text-neutral-800 text-[11px] font-bold uppercase">
                                Bước {cell.stage_order} · {cell.department_name || cell.node_name}
                              </p>
                              <p className="text-neutral-600 text-[11px]">{getActionTypeLabel(cell.action_type)}</p>
                            </div>

                            <div className="my-3 flex min-h-20 flex-col items-center justify-center">
                              {cell.signature_data_url ? (
                                <img
                                  src={cell.signature_data_url}
                                  alt={`Chữ ký ${cell.signer_name}`}
                                  className="max-h-16 max-w-full object-contain"
                                />
                              ) : (
                                <div className="border-emerald-600/40 bg-emerald-50 text-emerald-800 rounded border px-2.5 py-1.5 text-[11px] font-semibold">
                                  <CheckCircle2 className="mr-1 inline size-3.5" aria-hidden="true" />
                                  {decisionInfo.label}
                                </div>
                              )}
                            </div>

                            <div className="border-neutral-200 space-y-0.5 border-t pt-2 text-[11px]">
                              <p className="text-neutral-900 font-bold">{cell.signer_name}</p>
                              {cell.signer_job_title && <p className="text-neutral-600">{cell.signer_job_title}</p>}
                              {cell.delegated_from_name && (
                                <p className="text-blue-700 font-medium">
                                  (Ký thay theo ủy quyền của {cell.delegated_from_name})
                                </p>
                              )}
                              <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
                                <span className="bg-neutral-200 text-neutral-800 rounded px-1.5 py-0.5 text-[10px] font-medium">
                                  {decisionInfo.label}
                                </span>
                                {stepUpBadge && (
                                  <span className="bg-emerald-100 text-emerald-800 rounded px-1.5 py-0.5 text-[10px] font-semibold">
                                    {stepUpBadge}
                                  </span>
                                )}
                              </div>
                              {cell.comment && <p className="text-neutral-600 pt-1 italic">“{cell.comment}”</p>}
                              {cell.signed_at && (
                                <p className="text-neutral-500 pt-0.5 text-[10px]">
                                  {formatDateTimeVi(cell.signed_at)}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Cryptographic Seal Footer */}
                <footer className="border-neutral-300 bg-neutral-50 mt-6 rounded border p-4">
                  <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="text-neutral-700 min-w-0 flex-1 space-y-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        {voucher.audit_chain_valid ? (
                          <span className="bg-emerald-100 text-emerald-800 inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold">
                            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                            Sổ cái kiểm toán bất biến hợp lệ (Hash-Chained Ledger Verified)
                          </span>
                        ) : (
                          <span className="bg-red-100 text-red-800 inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold">
                            <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
                            Cảnh báo sai lệch chuỗi băm sổ cái!
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[10px] break-all">
                        <strong>Snapshot SHA-256:</strong> {voucher.snapshot_sha256}
                      </p>
                      <p className="font-mono text-[10px] break-all">
                        <strong>Ledger Head Hash:</strong> {voucher.ledger_head_hash}
                      </p>
                      {voucher.seal_hmac && (
                        <p className="font-mono text-[10px] break-all">
                          <strong>Server HMAC Seal:</strong> {voucher.seal_hmac}
                        </p>
                      )}
                      {verificationHref && (
                        <p className="pt-0.5 print:hidden">
                          <a
                            href={verificationHref}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-700 inline-flex items-center gap-1 font-medium hover:underline"
                          >
                            <span>Tra cứu xác thực độc lập</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        </p>
                      )}
                    </div>

                    {qrImageSrc && (
                      <div className="border-neutral-200 flex shrink-0 flex-col items-center gap-1 rounded border bg-white p-2">
                        <img src={qrImageSrc} alt="Mã QR xác thực độc lập" className="size-24 object-contain" />
                        <span className="text-neutral-600 text-[10px] font-medium">Quét QR đối chiếu</span>
                      </div>
                    )}
                  </div>
                </footer>
              </article>
            )}
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
