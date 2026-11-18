/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import useSWR from "swr";
import { ArrowRight, Building2, CheckCircle2, Layers, Users } from "lucide-react";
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
import { Switch } from "@makeplane/propel/components/switch";
import type {
  IApprovalInstanceDetail,
  ICreateApprovalInstancePayload,
  IWorkflowFormFieldSchema,
  IWorkflowTemplate,
} from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import {
  formatVndAmount,
  getActionTypeLabel,
  getQuorumBadgeInfo,
  getWorkflowErrorMessage,
  sortByNumber,
} from "./workflow-helpers";

export interface CreateApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: (instance: IApprovalInstanceDetail) => void | Promise<void>;
  defaultWorkspaceSlug?: string;
  defaultProjectId?: string;
  defaultIssueId?: string;
  defaultTitle?: string;
}

function FormSchemaFieldInput({
  field,
  value,
  onChange,
}: {
  field: IWorkflowFormFieldSchema;
  value: unknown;
  onChange: (nextVal: unknown) => void;
}) {
  const stringVal = value === null || value === undefined ? "" : String(value);

  if (field.type === "textarea") {
    return (
      <label className="block space-y-1.5 text-body-xs-medium text-secondary sm:col-span-2">
        <span>
          {field.label}
          {field.required ? " *" : ""}
        </span>
        <textarea
          rows={3}
          required={field.required}
          value={stringVal}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-subtle bg-surface-1 p-2.5 text-body-xs-regular text-primary"
        />
      </label>
    );
  }

  if (field.type === "select") {
    return (
      <label className="block space-y-1.5 text-body-xs-medium text-secondary">
        <span>
          {field.label}
          {field.required ? " *" : ""}
        </span>
        <select
          required={field.required}
          value={stringVal}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
        >
          <option value="">— Chọn —</option>
          {(field.options ?? []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label className="block space-y-1.5 text-body-xs-medium text-secondary">
      <span>
        {field.label}
        {field.required ? " *" : ""}
      </span>
      <input
        type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
        required={field.required}
        value={stringVal}
        onChange={(e) => onChange(field.type === "number" ? e.target.value : e.target.value)}
        className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
      />
    </label>
  );
}

export function CreateApprovalModal({
  isOpen,
  onClose,
  onCreated,
  defaultWorkspaceSlug,
  defaultProjectId,
  defaultIssueId,
  defaultTitle,
}: CreateApprovalModalProps) {
  const { data: templates = [], isLoading: templatesLoading } = useSWR(isOpen ? "WORKFLOW_TEMPLATES" : null, () =>
    workflowService.getTemplates()
  );
  const { data: directory } = useSWR(isOpen ? "WORKFLOW_DIRECTORY" : null, () => workflowService.getDirectory());

  const activeTemplates = templates.filter((tpl) => tpl.is_active);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [summary, setSummary] = useState("");
  const [originWorkspaceSlug, setOriginWorkspaceSlug] = useState(defaultWorkspaceSlug ?? "");
  const [totalAmount, setTotalAmount] = useState("0");
  const [dnttReferenceNumber, setDnttReferenceNumber] = useState("");
  const [requireExecutive, setRequireExecutive] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, string[]>>({});
  const [showApproverOverrides, setShowApproverOverrides] = useState(false);
  const [submitImmediately, setSubmitImmediately] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (isOpen) {
      setTitle(defaultTitle ?? "");
      setOriginWorkspaceSlug(defaultWorkspaceSlug ?? "");
      setErrorMessage("");
    }
  }, [isOpen, defaultTitle, defaultWorkspaceSlug]);

  useEffect(() => {
    if (isOpen && !selectedTemplateId && activeTemplates.length > 0) {
      setSelectedTemplateId(activeTemplates[0].id);
    }
  }, [isOpen, selectedTemplateId, activeTemplates]);

  const selectedTemplate: IWorkflowTemplate | undefined =
    activeTemplates.find((tpl) => tpl.id === selectedTemplateId) ?? activeTemplates[0];

  const numericAmount = Number(totalAmount || "0") || 0;

  const toggleNodeUserOverride = (nodeKey: string, userId: string) => {
    setNodeOverrides((prev) => {
      const current = prev[nodeKey] ?? [];
      const next = current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId];
      return {
        ...prev,
        [nodeKey]: next,
      };
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTemplate || !title.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage("");
    try {
      const cleanedOverrides: Record<string, string[]> = {};
      for (const [nodeKey, userIds] of Object.entries(nodeOverrides)) {
        if (userIds.length > 0) cleanedOverrides[nodeKey] = userIds;
      }

      const payload: ICreateApprovalInstancePayload = {
        template_id: selectedTemplate.id,
        title: title.trim(),
        summary: summary.trim(),
        origin_workspace_slug: originWorkspaceSlug || defaultWorkspaceSlug || null,
        origin_project_id: defaultProjectId || null,
        issue_id: defaultIssueId || null,
        dntt_reference_number: dnttReferenceNumber.trim(),
        total_amount: totalAmount.trim() || "0",
        require_executive: requireExecutive,
        form_data: formData,
        node_approver_overrides: Object.keys(cleanedOverrides).length > 0 ? cleanedOverrides : undefined,
        submit_immediately: submitImmediately,
      };

      const created = await workflowService.createInstance(payload);
      await onCreated?.(created);
      onClose();
    } catch (error) {
      setErrorMessage(
        getWorkflowErrorMessage(error, "Không tạo được phiếu trình ký. Vui lòng kiểm tra lại thông tin.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent size="xl">
        <DialogMain>
          <DialogHeader>
            <DialogHeading>
              <DialogTitle>
                {defaultIssueId ? "Trình ký liên phòng ban từ Mục công việc" : "Tạo phiếu trình ký liên phòng ban"}
              </DialogTitle>
            </DialogHeading>
          </DialogHeader>

          <DialogBody tabIndex={0}>
            {templatesLoading ? (
              <p className="py-10 text-center text-body-sm-regular text-secondary">
                Đang tải danh mục mẫu quy trình trình ký...
              </p>
            ) : activeTemplates.length === 0 ? (
              <p className="py-10 text-center text-body-sm-regular text-secondary">
                Chưa có mẫu quy trình nào đang hoạt động. Vui lòng tạo mẫu trong tab Mẫu quy trình.
              </p>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
                {/* Template Selector Cards */}
                <div className="space-y-2">
                  <span className="block text-body-xs-semibold text-primary">1. Chọn mẫu quy trình trình ký</span>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {activeTemplates.map((tpl) => {
                      const isSelected = tpl.id === selectedTemplate?.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId(tpl.id);
                            setFormData({});
                            setNodeOverrides({});
                          }}
                          className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-colors ${
                            isSelected
                              ? "border-accent-strong bg-accent-subtle/40 ring-1 ring-accent-strong"
                              : "border-subtle bg-surface-1 hover:bg-layer-1"
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-medium text-secondary">
                                {tpl.code}
                              </span>
                              <span className="text-caption-sm-regular text-tertiary">
                                v{tpl.latest_version_number}
                              </span>
                            </div>
                            <p className="text-body-xs-semibold text-primary">{tpl.name}</p>
                            {tpl.description && (
                              <p className="line-clamp-2 text-caption-sm-regular text-tertiary">{tpl.description}</p>
                            )}
                          </div>
                          <p className="mt-2 text-caption-sm-medium text-accent-primary">
                            {tpl.stages.length} bước luân chuyển
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Multi-Department Stage Preview */}
                {selectedTemplate && (
                  <div className="space-y-2.5 rounded-xl border border-subtle bg-surface-2 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-body-xs-semibold text-primary">
                        <Layers className="size-4 text-accent-primary" aria-hidden="true" />
                        <span>Sơ đồ luồng phòng ban dự kiến ({selectedTemplate.name})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowApproverOverrides((v) => !v)}
                        className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-1 px-2.5 py-1 text-caption-md-medium text-secondary hover:bg-layer-1 hover:text-primary"
                      >
                        <Users className="size-3.5" aria-hidden="true" />
                        <span>
                          {showApproverOverrides ? "Ẩn chọn người ký cụ thể" : "Chỉ định người ký từng phòng"}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch">
                      {sortByNumber(selectedTemplate.stages, (s) => s.sequence_order).map((stage, sIdx) => {
                        const stageSkippedByAmount =
                          stage.min_amount !== null &&
                          stage.min_amount !== undefined &&
                          numericAmount < stage.min_amount &&
                          !(stage.require_executive && requireExecutive);
                        const stageSkippedByExec =
                          Boolean(stage.require_executive) &&
                          !requireExecutive &&
                          (stage.min_amount === null ||
                            stage.min_amount === undefined ||
                            numericAmount < stage.min_amount);
                        const willSkip = stageSkippedByAmount || stageSkippedByExec;

                        return (
                          <div key={`stage-${stage.sequence_order}`} className="flex flex-1 items-center gap-2">
                            <div
                              className={`w-full rounded-lg border bg-surface-1 p-3 ${
                                willSkip ? "border-dashed border-subtle opacity-60" : "border-subtle"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-caption-sm-semibold text-accent-primary uppercase">
                                  Bước {stage.sequence_order}: {stage.name}
                                </span>
                                {willSkip && (
                                  <span className="rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-regular text-tertiary">
                                    Tự động bỏ qua theo ngưỡng
                                  </span>
                                )}
                              </div>
                              <div className="mt-2 space-y-2">
                                {stage.nodes.map((node) => {
                                  const quorum = getQuorumBadgeInfo(
                                    node.quorum_mode,
                                    node.quorum_required,
                                    node.is_advisory_only,
                                    node.is_mandatory_veto
                                  );
                                  const selectedIds = nodeOverrides[node.key] ?? [];

                                  return (
                                    <div
                                      key={node.key}
                                      className="rounded border border-subtle bg-surface-2 px-2.5 py-2 text-caption-md-regular"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-1">
                                        <span className="inline-flex items-center gap-1 font-medium text-primary">
                                          <Building2 className="size-3.5 text-secondary" aria-hidden="true" />
                                          {node.department_label || node.department_workspace_slug || node.name}
                                        </span>
                                        <span className="text-caption-sm-medium text-accent-primary">
                                          {getActionTypeLabel(node.action_type)}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-caption-sm-regular text-tertiary">{quorum.label}</p>

                                      {showApproverOverrides && (directory?.users?.length ?? 0) > 0 && (
                                        <div className="mt-2 max-h-28 space-y-1 overflow-y-auto rounded border border-subtle bg-surface-1 p-2">
                                          <p className="text-caption-sm-medium text-secondary">
                                            Chọn người duyệt ({selectedIds.length} đã chọn):
                                          </p>
                                          {(directory?.users ?? []).map((u) => (
                                            <label
                                              key={u.id}
                                              className="flex cursor-pointer items-center gap-1.5 text-caption-sm-regular text-primary"
                                            >
                                              <input
                                                type="checkbox"
                                                checked={selectedIds.includes(u.id)}
                                                onChange={() => toggleNodeUserOverride(node.key, u.id)}
                                              />
                                              <span className="truncate">
                                                {u.display_name} ({u.email})
                                              </span>
                                            </label>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                            {sIdx < selectedTemplate.stages.length - 1 && (
                              <ArrowRight
                                className="hidden size-4 shrink-0 text-tertiary lg:block"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Core Request Information */}
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary sm:col-span-2">
                    <span>Tiêu đề tờ trình / hồ sơ phê duyệt *</span>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="VD: Tờ trình phê duyệt nghiệm thu & thanh toán giai đoạn 1 Hệ thống Core..."
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>

                  {!defaultWorkspaceSlug && (
                    <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                      <span>Phòng ban / Workspace khởi tạo</span>
                      <select
                        value={originWorkspaceSlug}
                        onChange={(e) => setOriginWorkspaceSlug(e.target.value)}
                        className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                      >
                        <option value="">— Chọn đơn vị khởi tạo —</option>
                        {(directory?.workspaces ?? []).map((ws) => (
                          <option key={ws.id} value={ws.slug}>
                            {ws.name} ({ws.slug})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Tổng giá trị đề xuất (VNĐ) — {formatVndAmount(totalAmount)}</span>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Mã tham chiếu ĐNTT (nếu liên kết Đề nghị thanh toán)</span>
                    <input
                      type="text"
                      value={dnttReferenceNumber}
                      onChange={(e) => setDnttReferenceNumber(e.target.value)}
                      placeholder="VD: DNTT-2026-11-042"
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-surface-2 px-3 py-2 sm:col-span-2">
                    <div>
                      <p className="text-body-xs-medium text-primary">Yêu cầu trình lên Ban Giám Đốc phê duyệt</p>
                      <p className="text-caption-sm-regular text-tertiary">
                        Kích hoạt bước ký duyệt của Ban Giám Đốc ngay cả khi giá trị dưới ngưỡng định mức tự động.
                      </p>
                    </div>
                    <Switch
                      size="sm"
                      checked={requireExecutive}
                      onCheckedChange={(checked) => setRequireExecutive(checked)}
                      aria-label="Yêu cầu trình lên Ban Giám Đốc"
                    />
                  </div>

                  <label className="block space-y-1.5 text-body-xs-medium text-secondary sm:col-span-2">
                    <span>Tóm tắt căn cứ & nội dung đề xuất</span>
                    <textarea
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="Nêu tóm tắt mục tiêu, phạm vi, căn cứ hợp đồng/dự toán và đề xuất phê duyệt..."
                      className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                    />
                  </label>
                </div>

                {/* Dynamic Template Form Schema */}
                {selectedTemplate && selectedTemplate.form_schema.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
                    <p className="text-body-xs-semibold text-primary">
                      2. Chỉ tiêu chuyên môn theo mẫu ({selectedTemplate.name})
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {selectedTemplate.form_schema.map((field) => (
                        <FormSchemaFieldInput
                          key={field.key}
                          field={field}
                          value={formData[field.key]}
                          onChange={(nextVal) =>
                            setFormData((prev) => ({
                              ...prev,
                              [field.key]: nextVal,
                            }))
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-surface-1 px-3 py-2.5">
                  <div className="flex items-center gap-2 text-body-xs-regular text-secondary">
                    <CheckCircle2 className="size-4 text-success-primary" aria-hidden="true" />
                    <span>
                      {submitImmediately
                        ? "Gửi trình ký ngay sau khi tạo (Tự động niêm phong SHA-256 & kích hoạt Bước 1)"
                        : "Lưu ở trạng thái Bản nháp (Chưa khóa dữ liệu, gửi trình ký sau)"}
                    </span>
                  </div>
                  <Switch
                    size="sm"
                    checked={submitImmediately}
                    onCheckedChange={(checked) => setSubmitImmediately(checked)}
                    aria-label="Gửi trình ký ngay"
                  />
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="border-danger-primary/30 rounded-lg border bg-danger-subtle px-3 py-2 text-body-xs-regular text-danger-primary"
                  >
                    {errorMessage}
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-subtle pt-3">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Hủy"
                    disabled={isSubmitting}
                    onClick={onClose}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={
                      isSubmitting ? "Đang khởi tạo..." : submitImmediately ? "Tạo & Gửi trình ký ngay" : "Lưu bản nháp"
                    }
                    disabled={!title.trim() || !selectedTemplate || isSubmitting}
                  />
                </div>
              </form>
            )}
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
