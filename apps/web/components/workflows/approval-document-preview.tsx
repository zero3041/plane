/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import VanMinhLogo from "@/app/assets/logos/van-minh-logo-ttr.png?url";
import type { IWorkflowTemplate } from "@plane/types";
import { A4PageFrame } from "./a4-page-frame";
import { ApprovalDecisionRow, ApprovalWriteInLine } from "./approval-opinion-fields";
import { WorkflowDocumentContent } from "./workflow-document-content";
import { formatVndAmount } from "./workflow-helpers";

interface OpinionStepPreview {
  id: string;
  workspaceName: string;
  userNames: string[];
  quorumMode: "ANY_ONE" | "ALL";
}

interface Props {
  template: IWorkflowTemplate;
  title: string;
  departmentName: string;
  workspaceSlug: string;
  workspaceId: string;
  amount: string;
  purpose: string;
  purposeHtml: string;
  proposalContent: string;
  proposalContentHtml: string;
  proposalPlan: string;
  proposalPlanHtml: string;
  effectiveDate: string;
  submitterFullName: string;
  submitterSignatureDataUrl: string;
  manager: string;
  opinionSteps: OpinionStepPreview[];
}

function currentFormalDate(): string {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "Asia/Ho_Chi_Minh",
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value])
  );
  return `ngày ${values.day} tháng ${values.month} năm ${values.year}`;
}

function PreviewApprovalBox({ step, title }: { step: number; title: string }) {
  return (
    <section className="border-b border-black px-2.5 py-3 last:border-b-0">
      <h3 className="mb-2 text-[12pt] leading-[1.15] font-bold">
        {step}. Ý kiến của {title}
      </h3>
      <div className="space-y-1 text-[12pt] leading-[1.2]">
        <ApprovalDecisionRow label="Đồng ý" checked={false} />
        <ApprovalDecisionRow label="Không đồng ý" checked={false} />
        <ApprovalWriteInLine label="Ý kiến khác" rows={2} />
        <ApprovalWriteInLine label="Ký tên" rows={2} />
      </div>
    </section>
  );
}

export function ApprovalDocumentPreview({
  template,
  title,
  departmentName,
  workspaceSlug,
  workspaceId,
  amount,
  purpose,
  purposeHtml,
  proposalContent,
  proposalContentHtml,
  proposalPlan,
  proposalPlanHtml,
  effectiveDate,
  submitterFullName,
  submitterSignatureDataUrl,
  manager,
  opinionSteps,
}: Props) {
  const printCode = template.code === "TO_TRINH_NOI_BO_VAN_MINH" ? "VM.KD-QT.03-01" : template.code;
  const sections = [
    { heading: "I. Mục đích", key: "purpose", value: purpose, html: purposeHtml },
    { heading: "II. Nội dung", key: "proposal-content", value: proposalContent, html: proposalContentHtml },
    { heading: "III. Phương án đề xuất", key: "proposal-plan", value: proposalPlan, html: proposalPlanHtml },
    { heading: "IV. Hiệu lực áp dụng", key: "effective-date", value: effectiveDate, html: "" },
  ];
  const visibleOpinionSteps = [
    ...opinionSteps.map((item) => ({ id: item.id, title: item.workspaceName })),
    { id: "final-approval", title: "Tổng Giám đốc" },
  ];

  return (
    <div className="space-y-3 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1 px-4 py-3">
        <div>
          <p className="text-body-xs-semibold text-primary">Bản xem trước bản in</p>
          <p className="text-caption-md-regular text-secondary">Theo mẫu VM.KD-QT.03-01 · A4</p>
        </div>
        <span className="rounded-full bg-accent-subtle px-2.5 py-1 text-caption-sm-medium text-accent-primary">A4</span>
      </div>

      <A4PageFrame>
        <article className="ttr-gis-serif shadow-sm mx-auto flex min-h-[277mm] w-[190mm] flex-col bg-white text-black">
          <header className="mx-auto max-w-[165mm] pt-1">
            <div className="grid h-[18mm] grid-cols-[15%_61%_24%] border border-black text-[12pt]">
              <div className="flex items-center justify-center border-r border-black p-1">
                <img src={VanMinhLogo} alt="Logo Văn Minh" className="h-[16mm] w-[18mm] object-contain" />
              </div>
              <div className="border-r border-black" aria-hidden="true" />
              <div className="flex items-center justify-center px-1 text-center">{printCode}</div>
            </div>

            <div className="mt-3 grid grid-cols-[0.92fr_1fr] gap-2 text-center">
              <div>
                <p className="text-[12pt] leading-[1.15] font-bold">CÔNG TY TNHH VĂN MINH</p>
                <p className="mt-1 text-[11pt] leading-[1.15] font-bold uppercase">{departmentName}</p>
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
            <h1 className="text-[13pt] leading-[1.2] font-bold">TỜ TRÌNH NỘI BỘ</h1>
            <p className="text-[12pt] leading-[1.2] font-bold italic">({title || "Về việc …………………………………………"})</p>
            <p className="text-[12pt] leading-[1.2]">
              <span className="font-bold underline underline-offset-2">Kính gửi:</span> Ban Giám đốc Công ty
            </p>
          </section>

          <div className="ttr-gis-sans grid flex-1 grid-cols-[minmax(0,2.13fr)_minmax(0,1fr)] border border-black">
            <main className="min-w-0 border-r border-black text-[12pt] leading-[1.2]">
              <div className="space-y-2 px-2 py-1 text-justify">
                {sections.map((section) => (
                  <section key={section.heading} className="break-inside-avoid">
                    <h2 className="mb-1 text-[12pt] leading-[1.2] font-bold">{section.heading}</h2>
                    {section.heading === "IV. Hiệu lực áp dụng" ? (
                      <p className="pl-7 whitespace-pre-wrap">− {section.value || "Sau khi được TGĐ phê duyệt."}</p>
                    ) : section.value.trim() ? (
                      <div className="pl-7">
                        <WorkflowDocumentContent
                          id={`preview-${section.key}`}
                          content={section.value}
                          html={section.html}
                          workspaceSlug={workspaceSlug}
                          workspaceId={workspaceId}
                        />
                      </div>
                    ) : (
                      <p className="pl-7">− ………………………………………………………………</p>
                    )}
                    {section.heading === "III. Phương án đề xuất" && amount !== "0" && (
                      <p className="mt-1 pl-7">− Chi phí thực hiện: {formatVndAmount(amount)}</p>
                    )}
                  </section>
                ))}

                <div className="space-y-1 pt-1 font-bold">
                  <p>Kính trình Ban Giám đốc phê duyệt!</p>
                  <p>Trân trọng cảm ơn!</p>
                </div>

                <p className="pt-2 text-right italic">Vinh Phú, {currentFormalDate()}.</p>

                <div className="grid grid-cols-2 gap-2 pt-3 text-center">
                  <div>
                    <p className="font-bold">P.Trưởng Bộ phận</p>
                    <p className="mt-[18mm] font-bold">{manager || ""}</p>
                  </div>
                  <div>
                    <p className="font-bold">Người đề xuất</p>
                    <div className="mt-1 flex h-[17mm] items-center justify-center">
                      {submitterSignatureDataUrl && (
                        <img
                          src={submitterSignatureDataUrl}
                          alt={`Chữ ký của ${submitterFullName || "người đề xuất"}`}
                          className="max-h-full max-w-[42mm] object-contain"
                        />
                      )}
                    </div>
                    <p className="font-bold">{submitterFullName || "……………………………"}</p>
                  </div>
                </div>
              </div>
            </main>

            <aside className="min-w-0 divide-y divide-black">
              {visibleOpinionSteps.map((item, index) => (
                <PreviewApprovalBox key={item.id} step={index + 1} title={item.title} />
              ))}
            </aside>
          </div>

          <footer className="ttr-gis-serif mt-auto flex justify-between px-1 pt-1 text-[12pt]">
            <span>Ngày ban hành: 20/06/2025</span>
            <span>Trang: 1/1</span>
          </footer>
        </article>
      </A4PageFrame>
    </div>
  );
}
