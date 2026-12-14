/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import VanMinhLogo from "@/app/assets/logos/van-minh-logo-ttr.png?url";
import { API_BASE_URL } from "@plane/constants";
import type {
  IApprovalRelatedDocument,
  IApprovalVoucherResponse,
  IApprovalVoucherRouteNode,
  IApprovalVoucherRouteStage,
} from "@plane/types";
import { A4PageFrame } from "./a4-page-frame";
import { ApprovalDecisionRow, ApprovalWriteInLine } from "./approval-opinion-fields";
import { isWorkflowRichTextField } from "./workflow-markdown";
import { WorkflowDocumentContent } from "./workflow-document-content";
import {
  formatDiffValue,
  formatFileSize,
  formatVndAmount,
  buildVerificationUrl,
  getDecisionMeta,
  getFieldDisplayLabel,
  getInstanceStatusMeta,
} from "./workflow-helpers";

const INTERNAL_FIELD_PATTERN = /(^|[_\s-])(demo|seed|internal|debug)([_\s-]|$)/i;
const NON_PRINTABLE_FORM_FIELDS = new Set([
  "submitter_signature_data_url",
  "approval_attachment_asset_ids",
  "related_approval_instance_ids",
  "related_approval_documents",
]);

function getRelatedApprovalDocuments(formData: Record<string, unknown>): IApprovalRelatedDocument[] {
  const rawDocuments = formData.related_approval_documents;
  if (!Array.isArray(rawDocuments)) return [];
  return rawDocuments.filter(
    (document): document is IApprovalRelatedDocument =>
      typeof document === "object" &&
      document !== null &&
      "instance_id" in document &&
      typeof document.instance_id === "string" &&
      "reference_code" in document &&
      typeof document.reference_code === "string" &&
      "title" in document &&
      typeof document.title === "string"
  );
}

function formatFormalDate(value: string | null | undefined): string {
  if (!value) return "Ngày …… tháng …… năm ……";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Ngày …… tháng …… năm ……";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(date);
}

function formatVinhPhuDate(value: string | null | undefined): string {
  if (!value) return "ngày …… tháng …… năm ……";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "ngày …… tháng …… năm ……";
  const parts = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `ngày ${values.day} tháng ${values.month} năm ${values.year}`;
}

function getPrintableFormEntries(formData: Record<string, unknown>) {
  return Object.entries(formData).filter(([key, value]) => {
    const normalized = key.toLowerCase();
    return (
      !INTERNAL_FIELD_PATTERN.test(normalized) &&
      !NON_PRINTABLE_FORM_FIELDS.has(normalized) &&
      !normalized.endsWith("_html") &&
      value !== null &&
      value !== undefined &&
      value !== ""
    );
  });
}

function getItProposalSections(voucher: IApprovalVoucherResponse) {
  const data = voucher.form_data ?? {};
  const purpose = data.purpose ?? data.justification;
  const proposalPlan = data.proposal_plan ?? data.technical_scope;
  const effectiveDate = data.effective_date || data.expected_go_live || "Sau khi được TGĐ phê duyệt.";
  const sections = [
    {
      heading: "I. Mục đích",
      items: [{ label: "Mục đích / sự cần thiết", value: purpose, html: data.purpose_html, richText: true }],
    },
    {
      heading: "II. Nội dung",
      items: [
        {
          label: "Nội dung trình",
          value: voucher.summary,
          html: data.proposal_content_html,
          richText: true,
        },
      ],
    },
    {
      heading: "III. Phương án đề xuất",
      items: [
        { label: "Phương án / phạm vi đề xuất", value: proposalPlan, html: data.proposal_plan_html, richText: true },
        { label: "Nguồn ngân sách", value: data.budget_source, html: undefined, richText: false },
        { label: "Mức độ ảnh hưởng hệ thống", value: data.risk_level, html: undefined, richText: false },
      ],
    },
    {
      heading: "IV. Hiệu lực áp dụng",
      items: [
        {
          label: "Thời hạn / ngày áp dụng",
          value: `- ${effectiveDate || "Sau khi được TGĐ phê duyệt."}`,
          html: undefined,
          richText: true,
        },
      ],
    },
  ];
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => item.value !== null && item.value !== undefined && item.value !== ""),
    }))
    .filter((section) => section.items.length > 0);
}

function getDecisionOutcome(
  decision: string,
  stageStatus: string
): { label: string; className: string; checked: boolean } {
  if (["INITIALED", "APPROVED", "ADVISORY_NOTED"].includes(decision)) {
    return { label: "Đồng ý", className: "text-black", checked: true };
  }
  if (decision === "REJECTED") return { label: "Không đồng ý", className: "text-black", checked: true };
  if (decision === "CHANGES_REQUESTED") {
    return { label: "Yêu cầu chỉnh sửa", className: "text-black", checked: true };
  }
  if (decision === "RETURNED_PREV_STEP") {
    return { label: "Trả về bước trước", className: "text-black", checked: true };
  }
  if (decision === "SUPERSEDED") return { label: "Đã thay thế", className: "text-black", checked: false };
  if (decision === "WITHDRAWN") return { label: "Đã rút", className: "text-black", checked: false };
  return {
    label: stageStatus === "UPCOMING" ? "Chờ đến lượt" : "Chờ ký",
    className: "text-black",
    checked: false,
  };
}

function ApprovalOpinionBox({ stage, node }: { stage: IApprovalVoucherRouteStage; node: IApprovalVoucherRouteNode }) {
  return (
    <section className="break-inside-avoid border-b border-black px-2.5 py-3 last:border-b-0">
      <header className="px-0.5 pb-1">
        <h3 className="text-[12pt] leading-[1.15] font-bold text-black">
          {stage.stage_order}. Ý kiến của {node.department_name || node.node_name}
        </h3>
      </header>
      <div className="space-y-1 px-1 text-[12pt] leading-[1.2]">
        {node.tasks.length === 0 ? (
          <div className="space-y-1">
            <ApprovalDecisionRow label="Đồng ý" checked={false} />
            <ApprovalDecisionRow label="Không đồng ý" checked={false} />
            <ApprovalWriteInLine label="Ý kiến khác" rows={2} />
            <ApprovalWriteInLine label="Ký tên" rows={2} />
          </div>
        ) : (
          node.tasks.map((task, index) => {
            const outcome = getDecisionOutcome(task.decision, stage.status);
            const decisionMeta = getDecisionMeta(task.decision);
            const pending = task.decision === "PENDING";
            const agrees = ["INITIALED", "APPROVED", "ADVISORY_NOTED"].includes(task.decision);
            const declines = ["REJECTED", "CHANGES_REQUESTED", "RETURNED_PREV_STEP"].includes(task.decision);
            return (
              <div
                key={`${task.signer_name}-${index}`}
                className={index > 0 ? "border-neutral-300 border-t border-dashed pt-1.5" : ""}
              >
                {pending ? (
                  <>
                    <ApprovalDecisionRow label="Đồng ý" checked={false} />
                    <ApprovalDecisionRow label="Không đồng ý" checked={false} />
                  </>
                ) : (
                  <>
                    <div className={outcome.className}>
                      <ApprovalDecisionRow label="Đồng ý" checked={agrees} />
                    </div>
                    <div className={outcome.className}>
                      <ApprovalDecisionRow label="Không đồng ý" checked={declines} />
                    </div>
                    {!agrees && !declines && <p className="font-semibold">− {outcome.label}</p>}
                  </>
                )}
                {node.is_mandatory_veto && <p>· Phủ quyết</p>}
                {task.comment ? (
                  <p className="mt-1 whitespace-pre-wrap">− Ý kiến khác: {task.comment}</p>
                ) : (
                  <ApprovalWriteInLine label="Ý kiến khác" rows={2} />
                )}
                <div className="mt-1 flex min-h-8 items-end justify-between gap-1">
                  {task.signature_data_url ? (
                    <img
                      src={task.signature_data_url}
                      alt={`Chữ ký ${task.signer_name}`}
                      className="max-h-8 max-w-[45mm] object-contain"
                    />
                  ) : (
                    <ApprovalWriteInLine label="Ký tên" rows={2} />
                  )}
                  {task.signed_at && (
                    <span className="text-neutral-600 shrink-0">{formatFormalDate(task.signed_at)}</span>
                  )}
                </div>
                <p className="text-neutral-800 mt-0.5 font-semibold">{task.signer_name || "Chưa phân công"}</p>
                {task.signer_job_title && <p className="text-neutral-600">{task.signer_job_title}</p>}
                {task.delegated_from_name && <p className="text-neutral-600">Ký thay {task.delegated_from_name}</p>}
                {task.decision !== "PENDING" && <p className="text-neutral-500">{decisionMeta.label}</p>}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

export function ElectronicApprovalVoucherSheet({
  voucher,
  verificationHref,
  printDocument = false,
}: {
  voucher: IApprovalVoucherResponse;
  verificationHref?: string;
  printDocument?: boolean;
}) {
  const resolvedVerificationHref =
    verificationHref ||
    buildVerificationUrl(voucher.verification_path || voucher.verification_token, voucher.snapshot_sha256);
  const printableFields = getPrintableFormEntries(voucher.form_data ?? {});
  const relatedApprovalDocuments = getRelatedApprovalDocuments(voucher.form_data ?? {});
  const submitterSignatureDataUrl =
    typeof voucher.form_data?.submitter_signature_data_url === "string"
      ? voucher.form_data.submitter_signature_data_url
      : "";
  const submitterFullName =
    typeof voucher.form_data?.submitter_full_name === "string" && voucher.form_data.submitter_full_name.trim()
      ? voucher.form_data.submitter_full_name
      : voucher.submitted_by.display_name;
  const isReferenceProposal = ["TO_TRINH_NOI_BO_VAN_MINH", "TO_TRINH_CNTT"].includes(voucher.template_code);
  const itSections = isReferenceProposal ? getItProposalSections(voucher) : [];
  const allApprovalNodes = (voucher.approval_route ?? []).flatMap((stage) =>
    stage.nodes.map((node) => ({ stage, node }))
  );
  const managerApprovalNode = allApprovalNodes.find(({ node }) => node.action_type === "REVIEW_INITIAL");
  const approvalNodes = allApprovalNodes.filter(({ node }) => node.action_type !== "REVIEW_INITIAL");
  const signatureApprovals = voucher.signatures.filter((signature) => signature.action_type !== "REVIEW_INITIAL");

  const voucherPage = (
    <article
      id={printDocument ? "electronic-approval-voucher-print" : "electronic-approval-voucher-a4"}
      className="ttr-gis-serif border-neutral-300 mx-auto flex min-h-[277mm] w-[190mm] max-w-[190mm] min-w-[190mm] flex-col border bg-white text-black print:mx-0 print:min-h-0 print:w-full print:max-w-none print:min-w-0 print:border-0"
    >
      <header className="mx-auto max-w-[165mm] pt-1">
        <div className="grid h-[18mm] grid-cols-[15%_61%_24%] border border-black text-[12pt]">
          <div className="flex items-center justify-center border-r border-black p-1">
            <img src={VanMinhLogo} alt="Logo Văn Minh" className="h-[16mm] w-[18mm] object-contain" />
          </div>
          <div className="border-r border-black" aria-hidden="true" />
          <div className="flex items-center justify-center px-1 text-center">
            {isReferenceProposal ? "VM.KD-QT.03-01" : voucher.template_code}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-[0.92fr_1fr] gap-2 text-center">
          <div>
            <p className="text-[12pt] leading-[1.15] font-bold">CÔNG TY TNHH VĂN MINH</p>
            <p className="mt-1 text-[11pt] leading-[1.15] font-bold uppercase">{voucher.origin_department}</p>
          </div>
          <div>
            <p className="text-[12pt] leading-[1.15] font-bold">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
            <p className="mt-1 text-[12pt] leading-[1.15] font-bold underline underline-offset-2">
              Độc lập – Tự do – Hạnh phúc
            </p>
          </div>
        </div>
      </header>

      <section className="ttr-gis-serif mx-auto max-w-[165mm] space-y-1 pt-5 pb-3 text-center">
        <h1 className="text-[13pt] leading-[1.2] font-bold">
          {isReferenceProposal ? "TỜ TRÌNH NỘI BỘ" : getPrintableDocumentTitle(voucher.template_code)}
        </h1>
        <p className="text-[12pt] leading-[1.2] font-bold italic">({voucher.title})</p>
        <p className="text-[12pt] leading-[1.2]">
          <span className="font-bold underline underline-offset-2">Kính gửi:</span> Ban Giám đốc Công ty
        </p>
      </section>

      <div className="ttr-gis-sans grid flex-1 grid-cols-[minmax(0,2.13fr)_minmax(0,1fr)] border border-black">
        <main className="min-w-0 border-r border-black text-[12pt] leading-[1.2]">
          {isReferenceProposal ? (
            <div className="space-y-2 px-2 py-1 text-justify">
              {itSections.map((section) => (
                <section key={section.heading} className="break-inside-avoid">
                  <h2 className="mb-1 text-[12pt] leading-[1.2] font-bold">{section.heading}</h2>
                  {section.items.map((item) => (
                    <div key={item.label}>
                      {item.richText && typeof item.value === "string" ? (
                        <WorkflowDocumentContent
                          id={`voucher-${voucher.reference_code}-${section.heading}-${item.label}`}
                          content={item.value}
                          html={typeof item.html === "string" ? item.html : undefined}
                        />
                      ) : (
                        <p className="whitespace-pre-wrap">
                          − {item.label}: {formatDiffValue(item.value)}
                        </p>
                      )}
                    </div>
                  ))}
                  {section.heading === "III. Phương án đề xuất" && voucher.total_amount !== "0" && (
                    <p className="mt-1">
                      − Chi phí thực hiện: {formatVndAmount(voucher.total_amount, voucher.currency)}
                    </p>
                  )}
                </section>
              ))}
              <div className="space-y-1 pt-1 font-bold">
                <p>Kính trình Ban Giám đốc phê duyệt!</p>
                <p>Trân trọng cảm ơn!</p>
              </div>
              <p className="pt-2 text-right italic">Vinh Phú, {formatVinhPhuDate(voucher.submitted_at)}.</p>
              <section className="grid grid-cols-2 gap-2 pt-3 text-center">
                <div>
                  <p className="font-bold">P.Trưởng Bộ phận</p>
                  <p className="mt-[18mm] font-bold">{managerApprovalNode?.node.tasks[0]?.signer_name || ""}</p>
                </div>
                <div>
                  <p className="font-bold">Người đề xuất</p>
                  <div className="mt-1 flex h-[17mm] items-center justify-center">
                    {submitterSignatureDataUrl && (
                      <img
                        src={submitterSignatureDataUrl}
                        alt={`Chữ ký của ${submitterFullName}`}
                        className="max-h-full max-w-[42mm] object-contain"
                      />
                    )}
                  </div>
                  <p className="font-bold">{submitterFullName}</p>
                </div>
              </section>
            </div>
          ) : (
            <div className="space-y-2 px-2 py-1 text-justify">
              {voucher.summary && (
                <section className="break-inside-avoid space-y-1">
                  <h2 className="text-[12pt] font-bold">I. Nội dung trình</h2>
                  <WorkflowDocumentContent
                    id={`voucher-summary-${voucher.reference_code}`}
                    content={voucher.summary}
                    html={
                      typeof voucher.form_data.proposal_content_html === "string"
                        ? voucher.form_data.proposal_content_html
                        : undefined
                    }
                  />
                </section>
              )}
              {printableFields.map(([fieldKey, value], index) => (
                <section key={fieldKey} className="break-inside-avoid space-y-1">
                  <h2 className="text-[12pt] font-bold">
                    {index + 1}. {getFieldDisplayLabel(fieldKey)}
                  </h2>
                  {isWorkflowRichTextField(fieldKey) && typeof value === "string" ? (
                    <WorkflowDocumentContent
                      id={`voucher-${voucher.reference_code}-${fieldKey}`}
                      content={value}
                      html={
                        typeof voucher.form_data[`${fieldKey}_html`] === "string"
                          ? (voucher.form_data[`${fieldKey}_html`] as string)
                          : undefined
                      }
                    />
                  ) : (
                    <p className="whitespace-pre-wrap">{formatDiffValue(value)}</p>
                  )}
                </section>
              ))}
              {voucher.total_amount !== "0" && (
                <p>
                  <strong>Tổng giá trị đề nghị:</strong> {formatVndAmount(voucher.total_amount, voucher.currency)}
                </p>
              )}
            </div>
          )}

          {voucher.attachments_manifest.length > 0 && (
            <section className="break-inside-avoid space-y-1 border-t border-[#9ab5a5] pt-2">
              <h2 className="text-[12pt] font-bold">Hồ sơ gửi kèm</h2>
              <ul className="list-disc space-y-0.5 pl-4">
                {voucher.attachments_manifest.map((attachment) => (
                  <li key={attachment.asset_id}>
                      {attachment.download_url ? (
                        <a
                          href={`${API_BASE_URL}${attachment.download_url}${
                            attachment.content_type === "application/pdf" ||
                            (attachment.content_type?.startsWith("image/") && attachment.content_type !== "image/svg+xml")
                              ? "?preview=1"
                              : ""
                          }`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2 print:text-black print:no-underline"
                        >
                          {attachment.filename}
                        </a>
                      ) : (
                        attachment.filename
                      )} ({formatFileSize(attachment.size)})
                  </li>
                ))}
              </ul>
            </section>
          )}

          {relatedApprovalDocuments.length > 0 && (
            <section className="break-inside-avoid space-y-1 border-t border-[#9ab5a5] pt-2">
              <h2 className="text-[12pt] font-bold">Tờ trình / hồ sơ liên quan đã được phê duyệt</h2>
              <ol className="list-decimal space-y-1 pl-4">
                {relatedApprovalDocuments.map((document) => (
                  <li key={document.instance_id}>
                    <strong>{document.reference_code}</strong> — {document.title}
                    <div className="text-[10pt]">
                      {document.origin_department || "Độc lập"}
                      {document.document_number ? ` · Số ${document.document_number}` : ""}
                      {document.approved_at ? ` · Phê duyệt ${formatFormalDate(document.approved_at)}` : ""}
                    </div>
                    <a
                      href={buildVerificationUrl(document.verification_token, document.snapshot_sha256)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[9pt] underline underline-offset-2 print:hidden"
                    >
                      Tra cứu hồ sơ liên quan
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {!isReferenceProposal && (
            <section className="mt-5 grid grid-cols-2 gap-3 border-t border-black pt-2 text-center">
              <div>
                <p className="font-bold">P.Trưởng Bộ phận</p>
                <p className="mt-8 font-semibold">{managerApprovalNode?.node.tasks[0]?.signer_name || ""}</p>
              </div>
              <div>
                <p className="font-bold">Người đề xuất</p>
                <div className="mt-1 flex h-[17mm] items-center justify-center">
                  {submitterSignatureDataUrl && (
                    <img
                      src={submitterSignatureDataUrl}
                      alt={`Chữ ký của ${submitterFullName}`}
                      className="max-h-full max-w-[42mm] object-contain"
                    />
                  )}
                </div>
                <p className="font-semibold">{submitterFullName}</p>
              </div>
            </section>
          )}
        </main>

        <aside className="min-w-0 divide-y divide-black">
          {approvalNodes.length > 0
            ? approvalNodes.map(({ stage, node }, index) => (
                <ApprovalOpinionBox
                  key={`${stage.stage_order}-${node.node_name}-${index}`}
                  stage={{ ...stage, stage_order: index + 1 }}
                  node={node}
                />
              ))
            : signatureApprovals.map((signature, index) => (
                <section
                  key={`${signature.stage_order}-${signature.signer_name}-${index}`}
                  className="break-inside-avoid border-b border-black px-2.5 py-3"
                >
                  <h3 className="text-[12pt] leading-[1.15] font-bold">
                    {index + 1}. Ý kiến của {signature.department_name}
                  </h3>
                  <p className="mt-1 text-[12pt]">
                    {getDecisionMeta(signature.decision).label}: {signature.signer_name}
                  </p>
                  {signature.signature_data_url && (
                    <img
                      src={signature.signature_data_url}
                      alt={`Chữ ký ${signature.signer_name}`}
                      className="my-1 max-h-8 max-w-full object-contain"
                    />
                  )}
                  <p className="mt-1 text-[12pt]">
                    − Ý kiến khác: {signature.comment || "...................................."}
                  </p>
                  <p className="mt-1 text-[12pt]">− Ký tên: {signature.signer_name}</p>
                </section>
              ))}
        </aside>
      </div>

      {voucher.advisory_notes.length > 0 && (
        <section className="mt-2 border border-black p-2 text-[12pt] leading-[1.2]">
          <h2 className="font-bold">Ý kiến tham mưu / lưu ý</h2>
          {voucher.advisory_notes.map((note, index) => (
            <p key={`${note.department}-${note.author_name}-${index}`} className="mt-1">
              <strong>{note.department}</strong> ({note.author_name}): {note.comment}
            </p>
          ))}
        </section>
      )}

      <footer className="ttr-gis-serif mt-auto flex justify-between border-t border-black px-1 pt-1 text-[12pt] print:hidden">
        <span>Ngày ban hành: 20/06/2025</span>
        <span>Trang: 1/1</span>
      </footer>

      <div className="ttr-gis-sans border-neutral-300 text-neutral-700 mt-2 border-t pt-1 text-[7pt] leading-snug">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p>
              <strong>Mã phiếu:</strong> {voucher.reference_code} · <strong>Trạng thái:</strong>{" "}
              {getInstanceStatusMeta(voucher.status).label}
            </p>
            <p className="break-all">
              <strong>Mã băm SHA-256 của bản chụp hồ sơ:</strong> {voucher.snapshot_sha256}
            </p>
            <p>
              <strong>Sổ kiểm toán:</strong> {voucher.audit_chain_valid ? "Chuỗi mã băm hợp lệ" : "Cảnh báo sai lệch"} ·{" "}
              {voucher.audit_entries_count} sự kiện
            </p>
            {resolvedVerificationHref ? (
              <>
                <p className="print:hidden">
                  <a href={resolvedVerificationHref} target="_blank" rel="noreferrer" className="text-[#145c3b] underline">
                    Mở trang xác minh hồ sơ
                  </a>
                </p>
                <p className="hidden break-all print:block">
                  <strong>Liên kết xác minh:</strong> {resolvedVerificationHref}
                </p>
              </>
            ) : (
              <p>Liên kết xác minh có sau khi hồ sơ được phê duyệt.</p>
            )}
          </div>
          <div className="border-neutral-300 shrink-0 border px-2 py-1 text-center">
            <p className="font-semibold">VĂN MINH</p>
            <p>Lần trình {voucher.round_number}</p>
          </div>
        </div>
        <div className="border-neutral-300 mt-1 flex justify-between border-t border-dotted pt-1">
          <span>Ngày trình: {formatFormalDate(voucher.submitted_at)}</span>
          <span>
            {voucher.template_code} · Lần {voucher.round_number}
          </span>
        </div>
      </div>
    </article>
  );

  return printDocument ? <>{voucherPage}</> : <A4PageFrame>{voucherPage}</A4PageFrame>;
}

function getPrintableDocumentTitle(templateCode: string): string {
  const titles: Record<string, string> = {
    TO_TRINH_NOI_BO_VAN_MINH: "TỜ TRÌNH NỘI BỘ",
    TRINH_KY_TU_CHON: "PHIẾU TRÌNH KÝ NỘI BỘ",
    TO_TRINH_CHU_TRUONG: "TỜ TRÌNH CHỦ TRƯƠNG",
    PHIEU_DE_XUAT_MUA_SAM: "PHIẾU ĐỀ XUẤT MUA SẮM",
    TRINH_KY_HOP_DONG: "TỜ TRÌNH HỢP ĐỒNG",
    TO_TRINH_NHAN_SU_HANH_CHINH: "TỜ TRÌNH NHÂN SỰ",
    DE_NGHI_THANH_TOAN: "ĐỀ NGHỊ THANH TOÁN",
    BIEN_BAN_NGHIEM_THU: "BIÊN BẢN NGHIỆM THU",
  };
  return titles[templateCode] || "PHIẾU TRÌNH KÝ NỘI BỘ";
}
