/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { FormEvent } from "react";
import { FileCheck2, GitCompare, Lock, MessageSquare, Paperclip } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { API_BASE_URL } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { IApprovalInstanceDetail, IApprovalRound } from "@plane/types";
import { isWorkflowRichTextField } from "./workflow-markdown";
import { WorkflowDocumentContent } from "./workflow-document-content";
import {
  formatDateTimeVi,
  formatDiffValue,
  formatFileSize,
  formatRoundDiffItems,
  getFieldDisplayLabel,
  sortByNumber,
  truncateHash,
} from "./workflow-helpers";

interface ApprovalDiffViewerProps {
  instance: IApprovalInstanceDetail;
  selectedRoundNumber?: number;
  onSelectRound?: (roundNumber: number) => void;
  onSendClarification?: (message: string, isResponse: boolean) => Promise<void>;
}

export function ApprovalDiffViewer({
  instance,
  selectedRoundNumber,
  onSelectRound,
  onSendClarification,
}: ApprovalDiffViewerProps) {
  const { t } = useTranslation();
  const orderedRounds = sortByNumber(instance.rounds, (r) => r.round_number);
  const latestRound = orderedRounds[orderedRounds.length - 1];
  const [internalRoundNumber, setInternalRoundNumber] = useState<number>(
    selectedRoundNumber ?? instance.current_round_number
  );
  const [clarifyMessage, setClarifyMessage] = useState("");
  const [isResponseMode, setIsResponseMode] = useState(instance.status === "CLARIFICATION_NEEDED");
  const [isSendingClarify, setIsSendingClarify] = useState(false);

  const effectiveRoundNumber = selectedRoundNumber ?? internalRoundNumber;
  const activeRound: IApprovalRound | undefined =
    orderedRounds.find((r) => r.round_number === effectiveRoundNumber) ?? latestRound;

  const handleRoundClick = (roundNumber: number) => {
    setInternalRoundNumber(roundNumber);
    onSelectRound?.(roundNumber);
  };

  const handleSubmitClarify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = clarifyMessage.trim();
    if (!trimmed || !onSendClarification || isSendingClarify) return;
    setIsSendingClarify(true);
    try {
      await onSendClarification(trimmed, isResponseMode);
      setClarifyMessage("");
    } finally {
      setIsSendingClarify(false);
    }
  };

  const previousRound = activeRound
    ? orderedRounds.find((round) => round.round_number === activeRound.round_number - 1)
    : undefined;
  const diffRows = formatRoundDiffItems(activeRound?.diff_from_previous).filter(
    (row) => !row.field.replace(/^form_data\./, "").endsWith("_html")
  );
  const snapshotFormData: Record<string, unknown> = (() => {
    const snap = activeRound?.data_snapshot;
    if (snap && typeof snap.form_data === "object" && snap.form_data !== null) {
      return snap.form_data as Record<string, unknown>;
    }
    return instance.form_data ?? {};
  })();
  const previousSnapshotFormData = ((): Record<string, unknown> => {
    const formData = previousRound?.data_snapshot.form_data;
    return formData && typeof formData === "object" ? (formData as Record<string, unknown>) : {};
  })();
  const formEntries = Object.entries(snapshotFormData).filter(([key]) => !key.endsWith("_html"));
  const attachments = activeRound?.attachments_manifest ?? [];
  const clarifications = activeRound?.clarifications ?? [];

  return (
    <div className="space-y-5">
      {instance.is_data_locked && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-accent-strong/40 bg-accent-subtle p-4"
        >
          <Lock className="mt-0.5 size-4 shrink-0 text-accent-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-body-sm-medium text-accent-primary">
              {t("home.workflows.data_locked_banner", {
                round: instance.current_round_number,
                hash: truncateHash(instance.latest_snapshot_sha256, 12),
              })}
            </p>
            <p className="font-mono text-caption-sm-regular break-all text-secondary">
              Mã băm SHA-256: {instance.latest_snapshot_sha256 || "—"}
            </p>
          </div>
        </div>
      )}

      {orderedRounds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1 p-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Các lần trình ký">
            {orderedRounds.map((round) => {
              const isSelected = round.round_number === activeRound?.round_number;
              return (
                <button
                  key={round.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleRoundClick(round.round_number)}
                  className={`rounded-lg border px-3 py-1.5 text-body-xs-medium transition-colors ${
                    isSelected
                      ? "border-accent-strong bg-accent-subtle text-accent-primary"
                      : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1"
                  }`}
                >
                  Lần trình {round.round_number}
                </button>
              );
            })}
          </div>
          {activeRound && (
            <div className="text-caption-md-regular text-tertiary">
              Người trình: <span className="font-medium text-secondary">{activeRound.submitted_by.display_name}</span> ·{" "}
              {formatDateTimeVi(activeRound.submitted_at)} ·{" "}
              <span className="font-mono">Mã băm #{truncateHash(activeRound.snapshot_sha256, 10)}</span>
            </div>
          )}
        </div>
      )}

      {activeRound && activeRound.round_number > 1 && (
        <section className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-4">
          <div className="flex items-center gap-2">
            <GitCompare className="size-4 text-accent-primary" aria-hidden="true" />
            <h3 className="text-body-sm-semibold text-primary">
              Đối chiếu thay đổi so với Lần trình {activeRound.round_number - 1}
            </h3>
          </div>

          {diffRows.length === 0 ? (
            <p className="text-body-xs-regular text-tertiary">
              Không có trường dữ liệu nào thay đổi so với vòng trình trước.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-subtle">
              <table className="w-full min-w-[560px] border-collapse text-left">
                <thead className="bg-layer-1 text-caption-md-medium text-tertiary">
                  <tr>
                    <th className="px-3 py-2">Trường thông tin</th>
                    <th className="px-3 py-2">Giá trị cũ (Lần {activeRound.round_number - 1})</th>
                    <th className="px-3 py-2">Giá trị mới (Lần {activeRound.round_number})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {diffRows.map((row) => (
                    <tr key={row.key} className="align-top text-body-xs-regular">
                      <td className="px-3 py-2.5 font-medium text-primary">{row.fieldLabel}</td>
                      <td className="bg-danger-subtle/60 px-3 py-2.5 text-danger-primary line-through">
                        {isWorkflowRichTextField(row.field) ? (
                          <WorkflowDocumentContent
                            id={`workflow-diff-old-${row.key}`}
                            content={row.oldText}
                            html={
                              typeof previousSnapshotFormData[`${row.field.replace(/^form_data\./, "")}_html`] ===
                              "string"
                                ? (previousSnapshotFormData[`${row.field.replace(/^form_data\./, "")}_html`] as string)
                                : undefined
                            }
                            workspaceSlug={instance.origin_workspace?.slug ?? ""}
                            workspaceId={instance.origin_workspace?.id ?? ""}
                          />
                        ) : (
                          row.oldText
                        )}
                      </td>
                      <td className="bg-success-subtle/60 px-3 py-2.5 font-medium text-success-primary">
                        {isWorkflowRichTextField(row.field) ? (
                          <WorkflowDocumentContent
                            id={`workflow-diff-new-${row.key}`}
                            content={row.newText}
                            html={
                              typeof snapshotFormData[`${row.field.replace(/^form_data\./, "")}_html`] === "string"
                                ? (snapshotFormData[`${row.field.replace(/^form_data\./, "")}_html`] as string)
                                : undefined
                            }
                            workspaceSlug={instance.origin_workspace?.slug ?? ""}
                            workspaceId={instance.origin_workspace?.id ?? ""}
                          />
                        ) : (
                          row.newText
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-4">
          <div className="flex items-center gap-2">
            <FileCheck2 className="size-4 text-secondary" aria-hidden="true" />
            <h3 className="text-body-sm-semibold text-primary">Dữ liệu biểu mẫu đóng băng (Frozen Form Data)</h3>
          </div>
          {formEntries.length === 0 ? (
            <p className="text-body-xs-regular text-tertiary">Không có trường biểu mẫu bổ sung.</p>
          ) : (
            <dl className="divide-y divide-subtle rounded-lg border border-subtle">
              {formEntries.map(([fieldKey, fieldValue]) => (
                <div key={fieldKey} className="grid grid-cols-1 gap-1 px-3 py-2.5 sm:grid-cols-3 sm:gap-3">
                  <dt className="text-caption-md-medium text-secondary">{getFieldDisplayLabel(fieldKey)}</dt>
                  <dd className="text-body-xs-regular break-words text-primary sm:col-span-2">
                    {isWorkflowRichTextField(fieldKey) && typeof fieldValue === "string" ? (
                      <WorkflowDocumentContent
                        id={`workflow-snapshot-${activeRound?.round_number ?? "current"}-${fieldKey}`}
                        content={fieldValue}
                        html={
                          typeof snapshotFormData[`${fieldKey}_html`] === "string"
                            ? (snapshotFormData[`${fieldKey}_html`] as string)
                            : undefined
                        }
                        workspaceSlug={instance.origin_workspace?.slug ?? ""}
                        workspaceId={instance.origin_workspace?.id ?? ""}
                      />
                    ) : (
                      formatDiffValue(fieldValue)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-4">
          <div className="flex items-center gap-2">
            <Paperclip className="size-4 text-secondary" aria-hidden="true" />
            <h3 className="text-body-sm-semibold text-primary">
              Tệp đính kèm & Mã băm toàn vẹn ({attachments.length})
            </h3>
          </div>
          {attachments.length === 0 ? (
            <p className="text-body-xs-regular text-tertiary">
              Không có tệp đính kèm nào được niêm phong trong lần trình này.
            </p>
          ) : (
            <ul className="divide-y divide-subtle rounded-lg border border-subtle">
              {attachments.map((att) => (
                <li key={att.asset_id} className="space-y-1 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    {att.download_url ? (
                      <a
                        href={`${API_BASE_URL}${att.download_url}${
                          att.content_type === "application/pdf" ||
                          (att.content_type?.startsWith("image/") && att.content_type !== "image/svg+xml")
                            ? "?preview=1"
                            : ""
                        }`}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-body-xs-medium text-accent-primary hover:underline"
                      >
                        {att.filename}
                      </a>
                    ) : (
                      <span className="truncate text-body-xs-medium text-primary">{att.filename}</span>
                    )}
                    <span className="shrink-0 text-caption-sm-regular text-tertiary">{formatFileSize(att.size)}</span>
                  </div>
                  <p className="font-mono text-caption-sm-regular break-all text-tertiary">Mã băm SHA-256: {att.sha256}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-secondary" aria-hidden="true" />
            <h3 className="text-body-sm-semibold text-primary">
              Trao đổi & Giải trình làm rõ ({clarifications.length})
            </h3>
          </div>
        </div>

        {clarifications.length === 0 ? (
          <p className="text-body-xs-regular text-tertiary">
            Chưa có câu hỏi làm rõ nào trong vòng trình ký này (không làm reset tiến độ ký).
          </p>
        ) : (
          <ul className="space-y-2">
            {clarifications.map((item) => (
              <li
                key={item.id}
                className={`rounded-lg border p-3 ${
                  item.is_response ? "border-success-primary/30 bg-success-subtle/30" : "border-subtle bg-surface-2"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-body-xs-semibold text-primary">{item.author.display_name}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-caption-sm-medium ${
                        item.is_response
                          ? "bg-success-subtle text-success-primary"
                          : "bg-warning-subtle text-warning-primary"
                      }`}
                    >
                      {item.is_response ? "Giải trình bổ sung" : "Yêu cầu làm rõ"}
                    </span>
                  </div>
                  <span className="text-caption-sm-regular text-tertiary">{formatDateTimeVi(item.created_at)}</span>
                </div>
                <p className="mt-1.5 text-body-xs-regular whitespace-pre-wrap text-secondary">{item.message}</p>
              </li>
            ))}
          </ul>
        )}

        {onSendClarification && (
          <form onSubmit={(e) => void handleSubmitClarify(e)} className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-caption-md-medium text-secondary">
                <input
                  type="radio"
                  name="clarify-mode"
                  checked={!isResponseMode}
                  onChange={() => setIsResponseMode(false)}
                />
                <span>Đặt câu hỏi làm rõ</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-caption-md-medium text-secondary">
                <input
                  type="radio"
                  name="clarify-mode"
                  checked={isResponseMode}
                  onChange={() => setIsResponseMode(true)}
                />
                <span>Phản hồi / Giải trình (mở tiếp luồng duyệt)</span>
              </label>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor={`clarify-input-${instance.id}`} className="sr-only">
                Nội dung trao đổi làm rõ
              </label>
              <input
                id={`clarify-input-${instance.id}`}
                type="text"
                value={clarifyMessage}
                onChange={(e) => setClarifyMessage(e.target.value)}
                placeholder="Nhập câu hỏi làm rõ hoặc nội dung giải trình (giữ nguyên các chữ ký đã có)..."
                className="h-9 min-w-0 flex-1 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary placeholder:text-placeholder"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                stretch="auto"
                label={isResponseMode ? "Gửi giải trình" : "Gửi câu hỏi"}
                disabled={!clarifyMessage.trim() || isSendingClarify}
              />
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
