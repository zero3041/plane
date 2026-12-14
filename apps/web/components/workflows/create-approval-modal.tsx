/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import useSWR from "swr";
import { Building2, CheckCircle2, Sparkles, UserCheck, Users } from "lucide-react";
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
  IWorkflowStageDefinition,
  IWorkflowTemplate,
} from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import { RouteComposer } from "./route-composer";
import {
  cloneTemplateStages,
  formatUserPreviewChip,
  formatVndAmount,
  getTemplateCategoryKey,
  getWorkflowErrorMessage,
  prioritizeTemplatesForCreator,
} from "./workflow-helpers";
import type { TTemplateCategoryKey } from "./workflow-helpers";

export interface CreateApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: (instance: IApprovalInstanceDetail) => void | Promise<void>;
  defaultWorkspaceSlug?: string;
  defaultProjectId?: string;
  defaultIssueId?: string;
  defaultTitle?: string;
}

const TEMPLATE_CATEGORY_TABS: Array<{ key: TTemplateCategoryKey; label: string }> = [
  { key: "all", label: "Tất cả mẫu" },
  { key: "multi_dept", label: "Đa phòng ban & Chủ trương" },
  { key: "finance_procurement", label: "Tài chính & Mua sắm" },
  { key: "hr_admin", label: "Nhân sự & Hành chính" },
  { key: "operations_it", label: "Nghiệp vụ & CNTT" },
];

function isHighlightedTemplate(code: string, hasLinkedIssue: boolean): boolean {
  const upper = code.toUpperCase();
  if (hasLinkedIssue) {
    return upper === "TO_TRINH_CHU_TRUONG" || upper === "TO_TRINH_CNTT";
  }
  return upper === "TRINH_KY_TU_CHON" || upper === "TO_TRINH_CHU_TRUONG";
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

  let inputType: "text" | "number" | "date" = "text";
  if (field.type === "number") {
    inputType = "number";
  } else if (field.type === "date") {
    inputType = "date";
  }

  return (
    <label className="block space-y-1.5 text-body-xs-medium text-secondary">
      <span>
        {field.label}
        {field.required ? " *" : ""}
      </span>
      <input
        type={inputType}
        required={field.required}
        value={stringVal}
        onChange={(e) => onChange(e.target.value)}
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
  const {
    data: templates = [],
    isLoading: templatesLoading,
    mutate: mutateTemplates,
  } = useSWR(isOpen ? "WORKFLOW_TEMPLATES" : null, () => workflowService.getTemplates());
  const { data: directory } = useSWR(isOpen ? "WORKFLOW_DIRECTORY" : null, () => workflowService.getDirectory());

  const hasLinkedIssue = Boolean(defaultIssueId);
  const prioritizedTemplates = useMemo(
    () =>
      prioritizeTemplatesForCreator(
        templates.filter((tpl) => tpl.is_active),
        hasLinkedIssue
      ),
    [templates, hasLinkedIssue]
  );

  const [categoryTab, setCategoryTab] = useState<TTemplateCategoryKey>("all");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [customStages, setCustomStages] = useState<IWorkflowStageDefinition[]>([]);
  const [loadedStagesForTemplateId, setLoadedStagesForTemplateId] = useState("");

  const [title, setTitle] = useState(defaultTitle ?? "");
  const [summary, setSummary] = useState("");
  const [originWorkspaceSlug, setOriginWorkspaceSlug] = useState(defaultWorkspaceSlug ?? "");
  const [hasTouchedOriginWorkspace, setHasTouchedOriginWorkspace] = useState(false);
  const [totalAmount, setTotalAmount] = useState("0");
  const [dnttReferenceNumber, setDnttReferenceNumber] = useState("");
  const [requireExecutive, setRequireExecutive] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [submitImmediately, setSubmitImmediately] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (isOpen) {
      setTitle(defaultTitle ?? "");
      setOriginWorkspaceSlug(defaultWorkspaceSlug || directory?.my_primary_workspace_slug || "");
      setHasTouchedOriginWorkspace(false);
      setCategoryTab("all");
      setErrorMessage("");
    }
  }, [isOpen, defaultTitle, defaultWorkspaceSlug, directory?.my_primary_workspace_slug]);

  useEffect(() => {
    if (
      isOpen &&
      !hasTouchedOriginWorkspace &&
      !originWorkspaceSlug &&
      (defaultWorkspaceSlug || directory?.my_primary_workspace_slug)
    ) {
      setOriginWorkspaceSlug(defaultWorkspaceSlug || directory?.my_primary_workspace_slug || "");
    }
  }, [
    isOpen,
    hasTouchedOriginWorkspace,
    originWorkspaceSlug,
    defaultWorkspaceSlug,
    directory?.my_primary_workspace_slug,
  ]);

  useEffect(() => {
    if (!isOpen || prioritizedTemplates.length === 0) return;
    const stillExists = prioritizedTemplates.some((tpl) => tpl.id === selectedTemplateId);
    if (!selectedTemplateId || !stillExists) {
      setSelectedTemplateId(prioritizedTemplates[0].id);
    }
  }, [isOpen, prioritizedTemplates, selectedTemplateId]);

  const selectedTemplate: IWorkflowTemplate | undefined =
    prioritizedTemplates.find((tpl) => tpl.id === selectedTemplateId) ?? prioritizedTemplates[0];

  useEffect(() => {
    if (!selectedTemplate) return;
    if (loadedStagesForTemplateId !== selectedTemplate.id) {
      setCustomStages(cloneTemplateStages(selectedTemplate.stages));
      setLoadedStagesForTemplateId(selectedTemplate.id);
    }
  }, [selectedTemplate, loadedStagesForTemplateId]);

  const visibleTemplates = useMemo(() => {
    if (categoryTab === "all") return prioritizedTemplates;
    return prioritizedTemplates.filter((tpl) => getTemplateCategoryKey(tpl) === categoryTab);
  }, [categoryTab, prioritizedTemplates]);

  const selectedOriginWorkspace = useMemo(
    () => (directory?.workspaces ?? []).find((ws) => ws.slug === originWorkspaceSlug),
    [directory?.workspaces, originWorkspaceSlug]
  );

  const isRouteModified = useMemo(() => {
    if (!selectedTemplate) return false;
    const defaultJson = JSON.stringify(cloneTemplateStages(selectedTemplate.stages));
    const currentJson = JSON.stringify(cloneTemplateStages(customStages));
    return defaultJson !== currentJson;
  }, [customStages, selectedTemplate]);

  const numericAmount = Number(totalAmount || "0") || 0;

  const handleSelectTemplate = (tpl: IWorkflowTemplate) => {
    setSelectedTemplateId(tpl.id);
    setCustomStages(cloneTemplateStages(tpl.stages));
    setLoadedStagesForTemplateId(tpl.id);
    setFormData({});
    setErrorMessage("");
  };

  const handleResetStagesToDefault = () => {
    if (!selectedTemplate) return;
    setCustomStages(cloneTemplateStages(selectedTemplate.stages));
  };

  const validateCustomStages = (): string | null => {
    if (customStages.length === 0) {
      return "Luồng phê duyệt cần có ít nhất 1 bước.";
    }
    for (const stage of customStages) {
      if (stage.nodes.length === 0) {
        return `Bước ${stage.sequence_order} chưa có phòng ban / người ký nào.`;
      }
      for (const node of stage.nodes) {
        if (
          node.resolver_type === "EXPLICIT_USERS" &&
          (!node.explicit_user_ids || node.explicit_user_ids.length === 0)
        ) {
          const nodeLabel = node.department_label || node.name || "Điểm ký";
          return `Bước ${stage.sequence_order} (${nodeLabel}): Vui lòng chọn ít nhất 1 cán bộ ký duyệt đích danh hoặc chuyển sang chế độ tự động.`;
        }
      }
    }
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTemplate || !title.trim() || isSubmitting) return;

    const stageValidationError = validateCustomStages();
    if (stageValidationError) {
      setErrorMessage(stageValidationError);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");
    try {
      const payload: ICreateApprovalInstancePayload = {
        template_id: selectedTemplate.id,
        title: title.trim(),
        summary: summary.trim(),
        origin_workspace_slug:
          originWorkspaceSlug || defaultWorkspaceSlug || directory?.my_primary_workspace_slug || null,
        origin_project_id: defaultProjectId || null,
        issue_id: defaultIssueId || null,
        dntt_reference_number: dnttReferenceNumber.trim(),
        total_amount: totalAmount.trim() || "0",
        require_executive: requireExecutive,
        form_data: formData,
        custom_stages: cloneTemplateStages(customStages),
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

  let submitButtonLabel = "Lưu bản nháp";
  if (isSubmitting) {
    submitButtonLabel = "Đang khởi tạo...";
  } else if (submitImmediately) {
    submitButtonLabel = "Tạo & Gửi trình ký ngay";
  }

  const directManager = directory?.my_direct_manager ?? null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent size="xl">
        <DialogMain>
          <DialogHeader>
            <DialogHeading>
              <DialogTitle>
                {hasLinkedIssue
                  ? "Trình ký liên phòng ban từ Mục công việc"
                  : "Tạo phiếu trình ký & Phối hợp đa phòng ban"}
              </DialogTitle>
            </DialogHeading>
          </DialogHeader>

          <DialogBody tabIndex={0}>
            {templatesLoading ? (
              <p className="py-10 text-center text-body-sm-regular text-secondary">
                Đang tải danh mục mẫu quy trình trình ký...
              </p>
            ) : prioritizedTemplates.length === 0 ? (
              <p className="py-10 text-center text-body-sm-regular text-secondary">
                Chưa có mẫu quy trình nào đang hoạt động. Vui lòng tạo mẫu trong tab Mẫu quy trình.
              </p>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
                {/* 1. Smart Origin Department Selector + Direct Manager Live Info Chip */}
                <div className="rounded-xl border border-subtle bg-surface-2 p-3.5">
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,18rem)_1fr] lg:items-end">
                    <label className="block space-y-1.5 text-body-xs-semibold text-primary">
                      <span className="inline-flex items-center gap-1.5">
                        <Building2 className="size-4 text-accent-primary" aria-hidden="true" />
                        <span>Đơn vị / Phòng ban trình ký</span>
                      </span>
                      <select
                        value={originWorkspaceSlug}
                        onChange={(e) => {
                          setOriginWorkspaceSlug(e.target.value);
                          setHasTouchedOriginWorkspace(true);
                        }}
                        className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                      >
                        <option value="">— Chọn đơn vị trình ký —</option>
                        {(directory?.workspaces ?? []).map((ws) => (
                          <option key={ws.id} value={ws.slug}>
                            {ws.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      {directManager && (
                        <div className="border-success-primary/30 inline-flex items-center gap-1.5 rounded-lg border bg-success-subtle px-3 py-2 text-caption-md-medium text-success-primary">
                          <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                          <span>
                            Quản lý trực tiếp của bạn: <strong>{directManager.display_name}</strong>
                            {directManager.job_title ? ` (${directManager.job_title})` : ""}
                          </span>
                        </div>
                      )}

                      {selectedOriginWorkspace?.managers && selectedOriginWorkspace.managers.length > 0 && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-1 px-3 py-2 text-caption-md-regular text-secondary">
                          <Users className="size-4 shrink-0 text-accent-primary" aria-hidden="true" />
                          <span>
                            Ban quản lý {selectedOriginWorkspace.name}:{" "}
                            <strong className="font-medium text-primary">
                              {selectedOriginWorkspace.managers.map((m) => formatUserPreviewChip(m)).join(", ")}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. Categorized 8-Template Selector */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body-xs-semibold text-primary">
                      1. Chọn mẫu quy trình nền ({prioritizedTemplates.length} mẫu)
                    </span>

                    {prioritizedTemplates.length >= 4 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {TEMPLATE_CATEGORY_TABS.map((tab) => {
                          const isTabActive = categoryTab === tab.key;
                          return (
                            <button
                              key={tab.key}
                              type="button"
                              onClick={() => setCategoryTab(tab.key)}
                              className={`rounded-full px-2.5 py-1 text-caption-sm-medium transition-colors ${
                                isTabActive
                                  ? "bg-accent-primary text-white"
                                  : "bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {visibleTemplates.map((tpl) => {
                      const isSelected = tpl.id === selectedTemplate?.id;
                      const isHighlighted = isHighlightedTemplate(tpl.code, hasLinkedIssue);
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl)}
                          className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition-colors ${
                            isSelected
                              ? "border-accent-strong bg-accent-subtle/40 ring-1 ring-accent-strong"
                              : "border-subtle bg-surface-1 hover:bg-layer-1"
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-mono truncate rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-medium text-secondary">
                                {tpl.code}
                              </span>
                              {isHighlighted ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent-subtle px-1.5 py-0.5 text-caption-sm-semibold text-accent-primary">
                                  <Sparkles className="size-2.5" aria-hidden="true" />
                                  <span>Đề xuất</span>
                                </span>
                              ) : (
                                <span className="shrink-0 text-caption-sm-regular text-tertiary">
                                  v{tpl.latest_version_number}
                                </span>
                              )}
                            </div>
                            <p className="line-clamp-2 text-body-xs-semibold text-primary">{tpl.name}</p>
                            {tpl.description && (
                              <p className="line-clamp-2 text-caption-sm-regular text-tertiary">{tpl.description}</p>
                            )}
                          </div>
                          <p className="mt-2 text-caption-sm-medium text-accent-primary">
                            {tpl.stages.length} bước mặc định · tùy biến tự do
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Interactive Multi-Department Route Composer */}
                {selectedTemplate && (
                  <RouteComposer
                    stages={customStages}
                    onChange={setCustomStages}
                    directory={directory}
                    originWorkspaceSlug={originWorkspaceSlug}
                    numericAmount={numericAmount}
                    requireExecutive={requireExecutive}
                    templateName={selectedTemplate.name}
                    templateEntityScope={selectedTemplate.entity_scope}
                    isModifiedFromDefault={isRouteModified}
                    onResetToDefault={handleResetStagesToDefault}
                    onTemplateSaved={async (createdTpl) => {
                      await mutateTemplates();
                      setSelectedTemplateId(createdTpl.id);
                      setLoadedStagesForTemplateId(createdTpl.id);
                    }}
                  />
                )}

                {/* 4. Core Request Information */}
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary sm:col-span-2">
                    <span>Tiêu đề tờ trình / hồ sơ phê duyệt *</span>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="VD: Tờ trình phối hợp Mua hàng - CNTT - Kế toán nâng cấp hạ tầng mạng..."
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>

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
                    <span>Tóm tắt căn cứ &amp; nội dung đề xuất</span>
                    <textarea
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="Nêu tóm tắt mục tiêu, phạm vi phối hợp các phòng ban, căn cứ hợp đồng/dự toán và đề xuất phê duyệt..."
                      className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                    />
                  </label>
                </div>

                {/* 5. Dynamic Template Form Schema */}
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
                    label={submitButtonLabel}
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
