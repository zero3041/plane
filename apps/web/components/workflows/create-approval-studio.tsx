/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { observer } from "mobx-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import useSWR from "swr";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  Lightbulb,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { Switch } from "@makeplane/propel/components/switch";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { PlaneLockup } from "@plane/blocks/icons";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import type {
  IApprovalAttachmentDigest,
  IApprovalInstanceDetail,
  IApprovalRelatedDocument,
  ICreateApprovalInstancePayload,
  IWorkflowFormFieldSchema,
  IWorkflowStageDefinition,
  IWorkflowTemplate,
} from "@plane/types";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { FileService } from "@/services/file.service";
import { RelatedApprovalPicker } from "./related-approval-picker";
import { WorkflowAttachmentPreview } from "./workflow-attachment-preview";
import { workflowService } from "@/services/workflow.service";
import { RouteComposer } from "./route-composer";
import { GuidedApprovalWizard } from "./guided-approval-wizard";
import {
  applySmartRouteSuggestion,
  cloneTemplateStages,
  computeSmartRouteSuggestions,
  formatUserPreviewChip,
  formatFileSize,
  formatVndAmount,
  getTemplateCategoryKey,
  getWorkflowErrorMessage,
  isHighlightedTemplateForCreator,
  prioritizeTemplatesForCreator,
  reconstructStagesForResubmit,
} from "./workflow-helpers";
import type { ISmartRouteSuggestion, TTemplateCategoryKey } from "./workflow-helpers";

export interface CreateApprovalStudioProps {
  workspaceSlug?: string;
}

const TEMPLATE_CATEGORY_TABS: ReadonlyArray<{ key: TTemplateCategoryKey; label: string }> = [
  { key: "all", label: "Tất cả" },
  { key: "multi_dept", label: "Đa phòng ban" },
  { key: "finance_procurement", label: "Tài chính & Mua sắm" },
  { key: "hr_admin", label: "Nhân sự & HCTH" },
  { key: "operations_it", label: "Nghiệp vụ & CNTT" },
];

const VND_QUICK_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: "Không kinh phí", value: "0" },
  { label: "5 triệu", value: "5000000" },
  { label: "15 triệu", value: "15000000" },
  { label: "25 triệu", value: "25000000" },
  { label: "50 triệu", value: "50000000" },
  { label: "100 triệu", value: "100000000" },
];

const MAX_APPROVAL_ATTACHMENT_COUNT = 20;
const MAX_APPROVAL_ATTACHMENT_SIZE = 5 * 1024 * 1024;
const APPROVAL_ATTACHMENT_ACCEPT =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.webp,.tif,.tiff,.bmp,.txt,.md,.rtf,.odt,.ods,.odp,.svg";

interface ApprovalAttachmentDraft {
  key: string;
  assetId?: string;
  file?: File;
  filename: string;
  size: number;
  content_type?: string;
  download_url?: string;
}

function makeApprovalAttachmentKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `approval-attachment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
        className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
      />
    </label>
  );
}

export const CreateApprovalStudio = observer(function CreateApprovalStudio({
  workspaceSlug,
}: CreateApprovalStudioProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const issueIdParam = searchParams.get("issueId") ?? "";
  const projectIdParam = searchParams.get("projectId") ?? "";
  const titleParam = searchParams.get("title") ?? "";
  const resubmitId = searchParams.get("resubmitId") ?? "";
  const isResubmitMode = Boolean(resubmitId);

  const {
    data: templates = [],
    isLoading: templatesLoading,
    mutate: mutateTemplates,
  } = useSWR("WORKFLOW_TEMPLATES", () => workflowService.getTemplates());
  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());

  const {
    data: resubmitInstance,
    isLoading: resubmitLoading,
    error: resubmitError,
  } = useSWR(resubmitId ? ["WORKFLOW_INSTANCE_RESUBMIT", resubmitId] : null, () =>
    workflowService.getInstance(resubmitId)
  );

  const [originWorkspaceSlug, setOriginWorkspaceSlug] = useState(workspaceSlug ?? "");
  const [hasTouchedOriginWorkspace, setHasTouchedOriginWorkspace] = useState(false);

  const hasLinkedIssue = Boolean(issueIdParam || resubmitInstance?.issue_id);
  const prioritizedTemplates = useMemo(
    () =>
      prioritizeTemplatesForCreator(
        templates.filter((tpl) => tpl.is_active && tpl.code === "TO_TRINH_NOI_BO_VAN_MINH"),
        hasLinkedIssue,
        originWorkspaceSlug || workspaceSlug || ""
      ),
    [templates, hasLinkedIssue, originWorkspaceSlug, workspaceSlug]
  );

  const [categoryTab, setCategoryTab] = useState<TTemplateCategoryKey>("all");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [hasUserPickedTemplate, setHasUserPickedTemplate] = useState(false);
  const [customStages, setCustomStages] = useState<IWorkflowStageDefinition[]>([]);
  const [loadedStagesKey, setLoadedStagesKey] = useState("");
  const [hydratedResubmitId, setHydratedResubmitId] = useState("");

  const [title, setTitle] = useState(titleParam);
  const [summary, setSummary] = useState("");
  const [totalAmount, setTotalAmount] = useState("0");
  const [dnttReferenceNumber, setDnttReferenceNumber] = useState("");
  const [requireExecutive, setRequireExecutive] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [approvalAttachments, setApprovalAttachments] = useState<ApprovalAttachmentDraft[]>([]);
  const [uploadingAttachmentName, setUploadingAttachmentName] = useState("");
  const [relatedApprovals, setRelatedApprovals] = useState<IApprovalRelatedDocument[]>([]);
  const [previewAttachment, setPreviewAttachment] = useState<ApprovalAttachmentDraft | null>(null);
  const [resubmitComment, setResubmitComment] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<"draft" | "submit">("submit");
  const [errorMessage, setErrorMessage] = useState("");

  // Sync default originWorkspaceSlug from URL or user's primary HR workspace
  useEffect(() => {
    if (isResubmitMode) return;
    if (!hasTouchedOriginWorkspace && !originWorkspaceSlug) {
      const fallback = workspaceSlug || directory?.my_primary_workspace_slug || "";
      if (fallback) {
        setOriginWorkspaceSlug(fallback);
      }
    }
  }, [
    isResubmitMode,
    hasTouchedOriginWorkspace,
    originWorkspaceSlug,
    workspaceSlug,
    directory?.my_primary_workspace_slug,
  ]);

  // Pre-populate state when resubmitInstance arrives
  useEffect(() => {
    if (!isResubmitMode || !resubmitInstance || hydratedResubmitId === resubmitInstance.id) return;
    const extendedInst = resubmitInstance as IApprovalInstanceDetail & {
      custom_stages?: IWorkflowStageDefinition[];
      require_executive?: boolean;
    };
    const latestSnap = resubmitInstance.rounds[resubmitInstance.rounds.length - 1]?.data_snapshot ?? {};
    const snapRequireExec =
      typeof extendedInst.require_executive === "boolean"
        ? extendedInst.require_executive
        : Boolean(latestSnap.require_executive);

    setTitle(resubmitInstance.title);
    setSummary(resubmitInstance.summary ?? "");
    setTotalAmount(String(Math.round(Number(resubmitInstance.total_amount || "0") || 0)));
    setDnttReferenceNumber(resubmitInstance.dntt_reference_number ?? "");
    setRequireExecutive(snapRequireExec);
    setFormData({ ...(resubmitInstance.form_data ?? {}) });
    const rawAttachmentIds = resubmitInstance.form_data?.approval_attachment_asset_ids;
    const attachmentIds = Array.isArray(rawAttachmentIds)
      ? rawAttachmentIds.filter((assetId): assetId is string => typeof assetId === "string")
      : [];
    const latestRound = resubmitInstance.rounds.find(
      (round) => round.round_number === resubmitInstance.current_round_number
    );
    const attachmentMetadata = new Map<string, IApprovalAttachmentDigest>(
      (latestRound?.attachments_manifest ?? []).map((attachment) => [attachment.asset_id, attachment] as const)
    );
    setApprovalAttachments(
      attachmentIds.map((assetId) => {
        const metadata = attachmentMetadata.get(assetId);
        return {
          key: assetId,
          assetId,
          filename: metadata?.filename || "Tệp đã đính kèm",
          size: metadata?.size || 0,
          content_type: metadata?.content_type,
          download_url: metadata?.download_url,
        };
      })
    );
    const savedRelatedApprovals = resubmitInstance.form_data?.related_approval_documents;
    setRelatedApprovals(
      Array.isArray(savedRelatedApprovals)
        ? savedRelatedApprovals.filter(
            (document): document is IApprovalRelatedDocument =>
              typeof document === "object" &&
              document !== null &&
              "instance_id" in document &&
              typeof document.instance_id === "string" &&
              "reference_code" in document &&
              typeof document.reference_code === "string"
          )
        : []
    );
    if (resubmitInstance.origin_workspace?.slug) {
      setOriginWorkspaceSlug(resubmitInstance.origin_workspace.slug);
    }
    setSelectedTemplateId(resubmitInstance.template_id);

    const matchedTpl = templates.find((tpl) => tpl.id === resubmitInstance.template_id);
    if (templates.length > 0 || (extendedInst.custom_stages?.length ?? 0) > 0) {
      setCustomStages(reconstructStagesForResubmit(extendedInst, matchedTpl));
      setLoadedStagesKey(`resubmit-${resubmitInstance.id}`);
      setHydratedResubmitId(resubmitInstance.id);
    }
  }, [isResubmitMode, resubmitInstance, hydratedResubmitId, templates]);

  // Auto-select top recommended template in create mode
  useEffect(() => {
    if (isResubmitMode || prioritizedTemplates.length === 0) return;
    const stillExists = prioritizedTemplates.some((tpl) => tpl.id === selectedTemplateId);
    if (!selectedTemplateId || !stillExists || !hasUserPickedTemplate) {
      const topTpl = prioritizedTemplates[0];
      if (topTpl && topTpl.id !== selectedTemplateId) {
        setSelectedTemplateId(topTpl.id);
      }
    }
  }, [isResubmitMode, prioritizedTemplates, selectedTemplateId, hasUserPickedTemplate]);

  const selectedTemplate: IWorkflowTemplate | undefined = useMemo(() => {
    if (selectedTemplateId) {
      const found = templates.find((tpl) => tpl.id === selectedTemplateId);
      if (found) return found;
    }
    return prioritizedTemplates[0];
  }, [selectedTemplateId, templates, prioritizedTemplates]);
  const guidedTemplate =
    isResubmitMode && resubmitInstance
      ? (templates.find((tpl) => tpl.id === resubmitInstance.template_id) ?? selectedTemplate)
      : selectedTemplate;

  // Load default stages when template changes in create mode
  useEffect(() => {
    if (isResubmitMode || !selectedTemplate) return;
    const key = `tpl-${selectedTemplate.id}`;
    if (loadedStagesKey !== key) {
      setCustomStages(cloneTemplateStages(selectedTemplate.stages));
      setLoadedStagesKey(key);
    }
  }, [isResubmitMode, selectedTemplate, loadedStagesKey]);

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

  // Smart Route Advisor (Real-time analyzer)
  const smartSuggestions = useMemo(
    () =>
      computeSmartRouteSuggestions({
        title,
        summary,
        numericAmount,
        stages: customStages,
        originWorkspaceSlug,
      }),
    [title, summary, numericAmount, customStages, originWorkspaceSlug]
  );

  const handleApplySmartSuggestion = (suggestion: ISmartRouteSuggestion) => {
    const updated = applySmartRouteSuggestion(customStages, suggestion, directory?.workspaces ?? []);
    setCustomStages(updated);
    if (suggestion.targetSlug === "ban-giam-doc") {
      setRequireExecutive(true);
    }
  };

  const handleSelectTemplate = (tpl: IWorkflowTemplate) => {
    if (isResubmitMode) return;
    setHasUserPickedTemplate(true);
    setSelectedTemplateId(tpl.id);
    setCustomStages(cloneTemplateStages(tpl.stages));
    setLoadedStagesKey(`tpl-${tpl.id}`);
    setFormData({});
    setErrorMessage("");
  };

  const handleResetStagesToDefault = () => {
    if (!selectedTemplate) return;
    setCustomStages(cloneTemplateStages(selectedTemplate.stages));
  };

  const validateCustomStages = (): string | null => {
    if (!title.trim()) {
      return "Vui lòng nhập tiêu đề tờ trình / hồ sơ phê duyệt.";
    }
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

  const addApprovalAttachments = (files: FileList | null) => {
    if (!files?.length) return;
    setErrorMessage("");
    const selectedFiles = Array.from(files);
    const oversizedFile = selectedFiles.find((file) => file.size > MAX_APPROVAL_ATTACHMENT_SIZE);
    if (oversizedFile) {
      setErrorMessage(`Tệp “${oversizedFile.name}” vượt quá giới hạn 5 MB.`);
      return;
    }
    if (approvalAttachments.length + selectedFiles.length > MAX_APPROVAL_ATTACHMENT_COUNT) {
      setErrorMessage(`Mỗi hồ sơ được đính kèm tối đa ${MAX_APPROVAL_ATTACHMENT_COUNT} tệp.`);
      return;
    }
    setApprovalAttachments((current) => [
      ...current,
      ...selectedFiles.map((file) => ({
        key: makeApprovalAttachmentKey(),
        file,
        filename: file.name,
        size: file.size,
        content_type: file.type,
      })),
    ]);
  };

  const executeSaveOrSubmit = async (submitNow: boolean) => {
    if (isSubmitting) return;
    const validationErr = validateCustomStages();
    if (validationErr) {
      setErrorMessage(validationErr);
      return;
    }

    setIsSubmitting(true);
    setSubmittingMode(submitNow ? "submit" : "draft");
    setErrorMessage("");

    const targetWs = workspaceSlug || originWorkspaceSlug || directory?.my_primary_workspace_slug || "";

    try {
      const uploadWorkspaceSlug = resubmitInstance?.origin_workspace?.slug || originWorkspaceSlug || targetWs;
      const fileService = new FileService();
      const attachmentAssetIds: string[] = [];
      for (const attachment of approvalAttachments) {
        if (attachment.assetId) {
          attachmentAssetIds.push(attachment.assetId);
          continue;
        }
        if (!attachment.file || !uploadWorkspaceSlug) {
          throw new Error("Chọn phòng ban khởi tạo trước khi tải tệp đính kèm lên.");
        }
        setUploadingAttachmentName(attachment.filename);
        const uploaded = await fileService.uploadWorkflowAttachment(uploadWorkspaceSlug, attachment.file);
        attachmentAssetIds.push(uploaded.asset_id);
        setApprovalAttachments((current) =>
          current.map((item) =>
            item.key === attachment.key
              ? { ...item, assetId: uploaded.asset_id, content_type: uploaded.content_type }
              : item
          )
        );
      }
      const nextFormData = {
        ...formData,
        approval_attachment_asset_ids: attachmentAssetIds,
        related_approval_instance_ids: relatedApprovals.map((document) => document.instance_id),
        related_approval_documents: relatedApprovals,
      };
      setFormData(nextFormData);

      if (isResubmitMode && resubmitId) {
        await workflowService.resubmitInstance(resubmitId, {
          title: title.trim(),
          summary: summary.trim(),
          total_amount: totalAmount.trim() || "0",
          dntt_reference_number: dnttReferenceNumber.trim(),
          require_executive: requireExecutive,
          form_data: nextFormData,
          custom_stages: cloneTemplateStages(customStages),
          comment: resubmitComment.trim() || undefined,
        });
        const dest = targetWs
          ? `/${targetWs}/workflows/${encodeURIComponent(resubmitId)}/`
          : `/workflows/${encodeURIComponent(resubmitId)}/`;
        navigate(dest);
        return;
      }

      if (!selectedTemplate) return;

      const payload: ICreateApprovalInstancePayload = {
        template_id: selectedTemplate.id,
        title: title.trim(),
        summary: summary.trim(),
        origin_workspace_slug: originWorkspaceSlug || workspaceSlug || directory?.my_primary_workspace_slug || null,
        origin_project_id: projectIdParam || null,
        issue_id: issueIdParam || null,
        dntt_reference_number: dnttReferenceNumber.trim(),
        total_amount: totalAmount.trim() || "0",
        require_executive: requireExecutive,
        form_data: nextFormData,
        custom_stages: cloneTemplateStages(customStages),
        submit_immediately: submitNow,
      };

      const created = await workflowService.createInstance(payload);
      const destWs = workspaceSlug || created.origin_workspace?.slug || originWorkspaceSlug || "";
      const dest = destWs
        ? `/${destWs}/workflows/${encodeURIComponent(created.id)}/`
        : `/workflows/${encodeURIComponent(created.id)}/`;
      navigate(dest);
    } catch (error) {
      setErrorMessage(
        getWorkflowErrorMessage(error, "Không thể lưu hoặc gửi hồ sơ trình ký. Vui lòng kiểm tra lại thông tin.")
      );
    } finally {
      setUploadingAttachmentName("");
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void executeSaveOrSubmit(true);
  };

  const backToWorkflowsHref = useMemo(() => {
    if (isResubmitMode && resubmitId) {
      return workspaceSlug
        ? `/${workspaceSlug}/workflows/${encodeURIComponent(resubmitId)}/`
        : `/workflows/${encodeURIComponent(resubmitId)}/`;
    }
    return workspaceSlug ? `/${workspaceSlug}/workflows/` : "/workflows/";
  }, [isResubmitMode, resubmitId, workspaceSlug]);

  const linkedIssueHref = useMemo(() => {
    const ws = workspaceSlug || originWorkspaceSlug;
    if (ws && projectIdParam && issueIdParam) {
      return `/${ws}/projects/${projectIdParam}/issues/${issueIdParam}`;
    }
    if (resubmitInstance?.origin_workspace?.slug && resubmitInstance.origin_project_id && resubmitInstance.issue_id) {
      return `/${resubmitInstance.origin_workspace.slug}/projects/${resubmitInstance.origin_project_id}/issues/${resubmitInstance.issue_id}`;
    }
    return null;
  }, [workspaceSlug, originWorkspaceSlug, projectIdParam, issueIdParam, resubmitInstance]);

  const directManager = directory?.my_direct_manager ?? null;
  const workspaceDisplayName = selectedOriginWorkspace?.name || workspaceSlug || "Toàn hệ thống";
  const studioHeading = isResubmitMode
    ? `Chỉnh sửa & trình lại${resubmitInstance ? ` (Vòng ${resubmitInstance.current_round_number + 1}) · ${resubmitInstance.reference_code}` : ""}`
    : "Lập phiếu trình ký mới";

  const studioActionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        to={backToWorkflowsHref}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
      >
        <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Quay lại</span>
      </Link>

      {!isResubmitMode && (
        <button
          type="button"
          disabled={isSubmitting || !title.trim() || !selectedTemplate}
          onClick={() => void executeSaveOrSubmit(false)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-semibold text-primary transition-colors hover:bg-layer-1 disabled:opacity-50"
        >
          <Save className="size-3.5 shrink-0 text-secondary" aria-hidden="true" />
          <span>{isSubmitting && submittingMode === "draft" ? "Đang lưu nháp..." : "Lưu bản nháp"}</span>
        </button>
      )}

      <button
        type="button"
        disabled={isSubmitting || !title.trim() || (!isResubmitMode && !selectedTemplate)}
        onClick={() => void executeSaveOrSubmit(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3.5 text-body-xs-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {isResubmitMode ? (
          <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Send className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {isSubmitting && submittingMode === "submit"
            ? "Đang kích hoạt..."
            : isResubmitMode
              ? `Nộp lại Vòng ${(resubmitInstance?.current_round_number ?? 1) + 1}`
              : "Nộp & Kích hoạt luồng trình ký"}
        </span>
      </button>
    </div>
  );

  const studioMainBody = (
    <div className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
      {/* Sticky Studio Sub-Header Bar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1/95 px-4 py-3 backdrop-blur">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-caption-sm-medium text-tertiary">
            <span>{workspaceDisplayName}</span>
            <span>/</span>
            <Link to={backToWorkflowsHref} className="hover:text-primary hover:underline">
              Trình ký &amp; Phê duyệt
            </Link>
            <span>/</span>
            <span className="font-semibold text-accent-primary">{studioHeading}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-h5-semibold text-primary">
              {isResubmitMode
                ? `Cập nhật hồ sơ & Điều chỉnh luồng ký · ${resubmitInstance?.reference_code ?? ""}`
                : "Studio Thiết Kế Tờ Trình & Luồng Ký Đa Phòng Ban"}
            </h1>
            {linkedIssueHref && (
              <Link
                to={linkedIssueHref}
                className="inline-flex items-center gap-1 rounded-full border border-accent-strong/30 bg-accent-subtle px-2.5 py-0.5 text-caption-sm-semibold text-accent-primary hover:underline"
              >
                <span>Liên kết từ Hạng mục công việc</span>
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>

        {isResubmitMode && studioActionButtons}
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="border-danger-primary/40 rounded-xl border bg-danger-subtle px-4 py-3 text-body-xs-semibold text-danger-primary"
        >
          {errorMessage}
        </div>
      )}

      {/* Resubmit Round N+1 Banner */}
      {isResubmitMode && resubmitInstance && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-accent-strong/40 bg-accent-subtle/40 p-4">
          <div className="space-y-1">
            <p className="text-body-xs-semibold text-accent-primary">
              <CheckCircle2 className="mr-1.5 inline size-4" aria-hidden="true" />
              Chế độ chỉnh sửa & trình Vòng {resubmitInstance.current_round_number + 1} (từ hồ sơ{" "}
              {resubmitInstance.reference_code})
            </p>
            <p className="text-caption-md-regular text-secondary">
              {resubmitInstance.status === "REJECTED"
                ? "Quyết định từ chối và nội dung vòng cũ sẽ được giữ nguyên trong lịch sử. "
                : "Hệ thống giữ lại lịch sử vòng cũ. "}
              Hệ thống sẽ tự động trích xuất bảng so sánh thay đổi giữa Lần {resubmitInstance.current_round_number} và
              Lần {resubmitInstance.current_round_number + 1}, đồng thời cho phép bạn bổ sung hoặc sắp xếp lại các phòng
              ban phối hợp trên sơ đồ bên phải.
            </p>
          </div>
        </div>
      )}

      {templatesLoading || (isResubmitMode && resubmitLoading) ? (
        <div className="rounded-2xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
          Đang tải danh mục mẫu quy trình, cơ cấu 12 phòng ban &amp; danh bạ ký duyệt...
        </div>
      ) : Boolean(resubmitError) ? (
        <div
          role="alert"
          className="border-danger-primary/30 rounded-2xl border bg-danger-subtle p-6 text-body-sm-regular text-danger-primary"
        >
          Không tải được hồ sơ cần trình lại. Vui lòng quay lại trung tâm trình ký và thử lại.
        </div>
      ) : (
        <form onSubmit={handleFormSubmit} className="grid items-start gap-6 xl:grid-cols-12">
          {/* LEFT COLUMN (xl:col-span-5): Request Metadata, Smart Dept Templates & Smart Route Advisor */}
          <div className="space-y-5 xl:col-span-5">
            {/* Section 1: Origin Department + Live Org Hierarchy Badges */}
            <section className="space-y-3 rounded-2xl border border-subtle bg-surface-1 p-4">
              <div className="flex items-center gap-2">
                <Building2 className="size-4 text-accent-primary" aria-hidden="true" />
                <h2 className="text-body-sm-semibold text-primary">1. Đơn vị khởi tạo tờ trình</h2>
              </div>

              <label className="block space-y-1 text-caption-md-medium text-secondary">
                <span>Phòng ban / Khối nghiệp vụ trình ký</span>
                <select
                  disabled={isResubmitMode}
                  value={originWorkspaceSlug}
                  onChange={(e) => {
                    setOriginWorkspaceSlug(e.target.value);
                    setHasTouchedOriginWorkspace(true);
                  }}
                  className="h-9 w-full rounded-md border border-subtle bg-surface-2 px-3 text-body-xs-regular text-primary disabled:opacity-65"
                >
                  <option value="">— Chọn đơn vị khởi tạo —</option>
                  {(directory?.workspaces ?? []).map((ws) => (
                    <option key={ws.id} value={ws.slug}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5">
                {directManager && (
                  <div className="border-success-primary/30 flex items-center gap-2 rounded-lg border bg-success-subtle px-3 py-2 text-caption-sm-medium text-success-primary">
                    <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Quản lý trực tiếp: <strong>{directManager.display_name}</strong>
                      {directManager.job_title ? ` (${directManager.job_title})` : ""}
                    </span>
                  </div>
                )}

                {selectedOriginWorkspace?.managers && selectedOriginWorkspace.managers.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-subtle bg-surface-2 px-3 py-2 text-caption-sm-regular text-secondary">
                    <Users className="mt-0.5 size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
                    <span>
                      Ban lãnh đạo {selectedOriginWorkspace.name}:{" "}
                      <strong className="font-medium text-primary">
                        {selectedOriginWorkspace.managers.map((m) => formatUserPreviewChip(m)).join(", ")}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: Smart Department-Prioritized Templates */}
            {!isResubmitMode && (
              <section className="space-y-3 rounded-2xl border border-subtle bg-surface-1 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-body-sm-semibold text-primary">
                    2. Mẫu nghiệp vụ theo phòng ban ({prioritizedTemplates.length})
                  </h2>
                </div>

                <div className="flex flex-wrap gap-1">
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

                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {visibleTemplates.map((tpl) => {
                    const isSelected = tpl.id === selectedTemplate?.id;
                    const isRecommended = isHighlightedTemplateForCreator(
                      tpl.code,
                      hasLinkedIssue,
                      originWorkspaceSlug
                    );
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(tpl)}
                        className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition-colors ${
                          isSelected
                            ? "border-accent-strong bg-accent-subtle/45 ring-1 ring-accent-strong"
                            : "border-subtle bg-surface-2 hover:bg-layer-1"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono truncate rounded bg-surface-1 px-1.5 py-0.5 text-[10px] font-medium text-tertiary">
                              {tpl.code}
                            </span>
                            {isRecommended && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent-subtle px-1.5 py-0.5 text-[10px] font-semibold text-accent-primary">
                                <Sparkles className="size-2.5" aria-hidden="true" />
                                <span>Đề xuất</span>
                              </span>
                            )}
                          </div>
                          <p className="line-clamp-2 text-caption-md-semibold text-primary">{tpl.name}</p>
                        </div>
                        <p className="mt-1.5 text-[11px] font-medium text-accent-primary">
                          {tpl.stages.length} bước chuẩn · tùy biến tự do
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 3: Request Information & VND Amount Presets */}
            <section className="space-y-3.5 rounded-2xl border border-subtle bg-surface-1 p-4">
              <h2 className="text-body-sm-semibold text-primary">3. Nội dung tờ trình &amp; Kinh phí (VNĐ)</h2>

              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Tiêu đề tờ trình / hồ sơ phê duyệt *</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Tờ trình mua sắm thiết bị máy chủ & ký hợp đồng nhà cung cấp..."
                  className="h-9 w-full rounded-md border border-subtle bg-surface-2 px-3 text-body-sm-regular text-primary"
                />
              </label>

              <div className="space-y-2 rounded-xl border border-subtle bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="studio-vnd-amount" className="text-body-xs-medium text-secondary">
                    Tổng giá trị đề xuất (VNĐ)
                  </label>
                  <span className="text-body-xs-semibold text-accent-primary tabular-nums">
                    {formatVndAmount(totalAmount)}
                  </span>
                </div>

                <input
                  id="studio-vnd-amount"
                  type="number"
                  min="0"
                  step="1000"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-semibold text-primary tabular-nums"
                />

                <div className="flex flex-wrap gap-1.5">
                  {VND_QUICK_PRESETS.map((preset) => {
                    const isCurrent = String(numericAmount) === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setTotalAmount(preset.value)}
                        className={`rounded-full border px-2.5 py-0.5 text-caption-sm-medium transition-colors ${
                          isCurrent
                            ? "border-accent-strong bg-accent-primary text-white"
                            : "border-subtle bg-surface-1 text-secondary hover:border-accent-strong hover:text-primary"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Mã tham chiếu ĐNTT (nếu liên kết Đề nghị thanh toán)</span>
                <input
                  type="text"
                  value={dnttReferenceNumber}
                  onChange={(e) => setDnttReferenceNumber(e.target.value)}
                  placeholder="VD: DNTT-2026-11-042"
                  className="h-9 w-full rounded-md border border-subtle bg-surface-2 px-3 text-body-sm-regular text-primary"
                />
              </label>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-2 px-3 py-2.5">
                <div>
                  <p className="text-body-xs-medium text-primary">Trình Ban Giám Đốc phê duyệt</p>
                  <p className="text-caption-sm-regular text-tertiary">
                    Bắt buộc kích hoạt bước Ban Giám Đốc kể cả khi dưới ngưỡng tiền tự động
                  </p>
                </div>
                <Switch
                  size="sm"
                  checked={requireExecutive}
                  onCheckedChange={(checked) => setRequireExecutive(checked)}
                  aria-label="Yêu cầu trình lên Ban Giám Đốc"
                />
              </div>

              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Tóm tắt căn cứ &amp; nội dung đề xuất</span>
                <textarea
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Nêu rõ căn cứ, phạm vi phối hợp các phòng ban, dự toán ngân sách và kiến nghị phê duyệt..."
                  className="w-full rounded-md border border-subtle bg-surface-2 p-3 text-body-sm-regular text-primary"
                />
              </label>

              <section className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
                <div>
                  <h3 className="flex items-center gap-2 text-body-xs-semibold text-primary">
                    <Paperclip className="size-4 text-accent-primary" aria-hidden="true" />
                    Tài liệu đính kèm
                  </h3>
                  <p className="mt-1 text-caption-md-regular text-secondary">
                    Tối đa {MAX_APPROVAL_ATTACHMENT_COUNT} tệp, 5 MB mỗi tệp. Danh sách tệp được chốt vào vòng trình và
                    liệt kê trên Phiếu A4; nội dung từng tệp được tải hoặc in riêng.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-subtle bg-surface-1 px-3 py-2 text-body-xs-medium text-secondary hover:bg-layer-1">
                  <Paperclip className="size-4" aria-hidden="true" />
                  <span>Chọn tài liệu</span>
                  <input
                    type="file"
                    multiple
                    disabled={isSubmitting}
                    accept={APPROVAL_ATTACHMENT_ACCEPT}
                    onChange={(event) => {
                      addApprovalAttachments(event.currentTarget.files);
                      event.currentTarget.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
                {approvalAttachments.length > 0 && (
                  <ul className="divide-y divide-subtle rounded-lg border border-subtle bg-surface-1">
                    {approvalAttachments.map((attachment) => (
                      <li key={attachment.key} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-body-xs-medium text-primary">{attachment.filename}</p>
                          <p className="text-caption-sm-regular text-tertiary">
                            {formatFileSize(attachment.size)}
                            {attachment.assetId ? " · Đã tải lên" : " · Chờ tải lên"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {(attachment.file || attachment.download_url) && (
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(attachment)}
                              className="rounded px-2 py-1 text-caption-sm-medium text-accent-primary hover:bg-accent-subtle"
                            >
                              <Eye className="mr-1 inline size-3.5" aria-hidden="true" />Xem trước
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isSubmitting}
                            aria-label={`Bỏ tệp ${attachment.filename}`}
                            onClick={() =>
                              setApprovalAttachments((current) => current.filter((item) => item.key !== attachment.key))
                            }
                            className="rounded p-1 text-tertiary hover:bg-layer-1 hover:text-danger-primary disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {uploadingAttachmentName && (
                  <p role="status" className="text-caption-sm-regular text-accent-primary">
                    Đang tải lên: {uploadingAttachmentName}
                  </p>
                )}
              </section>
              <RelatedApprovalPicker
                selected={relatedApprovals}
                onChange={setRelatedApprovals}
                excludeInstanceId={resubmitInstance?.id}
              />

              {isResubmitMode && (
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Ghi chú giải trình cho lần trình lại (hiển thị nổi bật cho người duyệt)</span>
                  <textarea
                    rows={2}
                    value={resubmitComment}
                    onChange={(e) => setResubmitComment(e.target.value)}
                    placeholder="VD: Đã cập nhật lại báo giá 3 nhà cung cấp và bổ sung Phòng Mua hàng thẩm định..."
                    className="w-full rounded-md border border-accent-strong/40 bg-accent-subtle/20 p-2.5 text-body-sm-regular text-primary"
                  />
                </label>
              )}

              {/* Dynamic Form Schema Fields */}
              {selectedTemplate && selectedTemplate.form_schema.length > 0 && (
                <div className="space-y-3 border-t border-subtle pt-3">
                  <p className="text-body-xs-semibold text-primary">Chỉ tiêu chuyên môn ({selectedTemplate.name})</p>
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
            </section>

            {/* Section 4: Smart Auto-Route Advisor */}
            <section className="space-y-3 rounded-2xl border border-accent-strong/35 bg-accent-subtle/25 p-4">
              <div className="flex items-center gap-2">
                <Lightbulb className="size-4 text-accent-primary" aria-hidden="true" />
                <h2 className="text-body-sm-semibold text-primary">4. Cố Vấn Luồng Ký Tự Động</h2>
              </div>

              {smartSuggestions.length === 0 ? (
                <p className="flex items-center gap-1.5 text-caption-md-regular text-secondary">
                  <CheckCircle2 className="size-4 shrink-0 text-success-primary" aria-hidden="true" />
                  <span>
                    Luồng ký hiện tại đã bao phủ đầy đủ các chốt kiểm soát phù hợp với nội dung &amp; giá trị tờ trình.
                  </span>
                </p>
              ) : (
                <div className="space-y-2">
                  {smartSuggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-subtle bg-surface-1 p-3 sm:flex-row sm:items-center"
                    >
                      <p className="text-caption-md-regular text-primary">{sug.reason}</p>
                      <button
                        type="button"
                        onClick={() => handleApplySmartSuggestion(sug)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent-primary px-2.5 py-1.5 text-caption-sm-semibold text-white transition-opacity hover:opacity-90"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                        <span>{sug.ctaLabel.replace(/^\+\s*/, "")}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN (xl:col-span-7): Visual Pipeline & Multi-Mode Insertion Studio */}
          <div className="space-y-4 xl:col-span-7">
            <RouteComposer
              stages={customStages}
              onChange={setCustomStages}
              directory={directory}
              originWorkspaceSlug={originWorkspaceSlug}
              numericAmount={numericAmount}
              requireExecutive={requireExecutive}
              templateName={selectedTemplate?.name}
              templateEntityScope={selectedTemplate?.entity_scope}
              baseTemplateStages={selectedTemplate?.stages}
              isModifiedFromDefault={isRouteModified}
              onResetToDefault={handleResetStagesToDefault}
              onTemplateSaved={async (createdTpl) => {
                await mutateTemplates();
                if (!isResubmitMode) {
                  setHasUserPickedTemplate(true);
                  setSelectedTemplateId(createdTpl.id);
                  setLoadedStagesKey(`tpl-${createdTpl.id}`);
                }
              }}
            />

            {/* Bottom Submit Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface-1 p-4">
              <div className="text-caption-md-regular text-secondary">
                Hồ sơ khi nộp sẽ tự động băm niêm phong <strong>SHA-256</strong> và chuyển ngay tới Bước 1 trên sơ đồ.
              </div>
              {studioActionButtons}
            </div>
          </div>
        </form>
      )}
    </div>
  );

  if (workspaceSlug) {
    const createContent = isResubmitMode ? (
      templatesLoading || resubmitLoading ? (
        <div className="rounded-2xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
          Đang nạp tờ trình và luồng của vòng trước...
        </div>
      ) : resubmitError || !resubmitInstance ? (
        <div
          role="alert"
          className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
        >
          Không tải được hồ sơ cần trình lại. Vui lòng quay lại danh sách và mở lại phiếu.
        </div>
      ) : guidedTemplate ? (
        <GuidedApprovalWizard
          template={guidedTemplate}
          directory={directory}
          workspaceSlug={workspaceSlug}
          originWorkspaceSlug={resubmitInstance.origin_workspace?.slug || originWorkspaceSlug || ""}
          linkedIssueId={resubmitInstance.issue_id || undefined}
          linkedProjectId={resubmitInstance.origin_project_id || undefined}
          titleParam={resubmitInstance.title}
          backHref={backToWorkflowsHref}
          resubmitInstance={resubmitInstance}
        />
      ) : (
        <div
          role="alert"
          className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
        >
          Không tìm thấy phiên bản mẫu gốc của hồ sơ này.
        </div>
      )
    ) : templatesLoading ? (
      <div className="rounded-2xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
        Đang tải mẫu tờ trình và danh bạ nhân sự...
      </div>
    ) : guidedTemplate ? (
      <GuidedApprovalWizard
        template={guidedTemplate}
        directory={directory}
        workspaceSlug={workspaceSlug}
        originWorkspaceSlug={originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
        linkedIssueId={issueIdParam || undefined}
        linkedProjectId={projectIdParam || undefined}
        titleParam={titleParam}
        backHref={backToWorkflowsHref}
      />
    ) : (
      <div
        role="alert"
        className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
      >
        Chưa có mẫu “Tờ trình nội bộ Văn Minh”. Tải lại trang hoặc liên hệ quản trị viên.
      </div>
    );
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-surface-2">
        <PageHead title={`${studioHeading} · ${t("home.workflows.page_title")}`} />
        <Header>
          <Header.LeftItem>
            <Breadcrumbs>
              <Breadcrumbs.Item
                component={
                  <BreadcrumbLink
                    href={`/${workspaceSlug}/workflows/`}
                    label={t("sidebar.workflows")}
                    icon={<FileCheck2 className="size-4 text-tertiary" />}
                  />
                }
              />
              <Breadcrumbs.Item component={<BreadcrumbLink label={studioHeading} isLast />} />
            </Breadcrumbs>
          </Header.LeftItem>
        </Header>
        <div className="h-full w-full overflow-y-auto">{createContent}</div>
      </div>
    );
  }

  const createContent = isResubmitMode ? (
    templatesLoading || resubmitLoading ? (
      <div className="rounded-2xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
        Đang nạp tờ trình và luồng của vòng trước...
      </div>
    ) : resubmitError || !resubmitInstance ? (
      <div
        role="alert"
        className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
      >
        Không tải được hồ sơ cần trình lại. Vui lòng quay lại danh sách và mở lại phiếu.
      </div>
    ) : guidedTemplate ? (
      <GuidedApprovalWizard
        template={guidedTemplate}
        directory={directory}
        workspaceSlug={workspaceSlug}
        originWorkspaceSlug={resubmitInstance.origin_workspace?.slug || originWorkspaceSlug || ""}
        linkedIssueId={resubmitInstance.issue_id || undefined}
        linkedProjectId={resubmitInstance.origin_project_id || undefined}
        titleParam={resubmitInstance.title}
        backHref={backToWorkflowsHref}
        resubmitInstance={resubmitInstance}
      />
    ) : (
      <div
        role="alert"
        className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
      >
        Không tìm thấy phiên bản mẫu gốc của hồ sơ này.
      </div>
    )
  ) : templatesLoading ? (
    <div className="rounded-2xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
      Đang tải mẫu tờ trình và danh bạ nhân sự...
    </div>
  ) : guidedTemplate ? (
    <GuidedApprovalWizard
      template={guidedTemplate}
      directory={directory}
      workspaceSlug={workspaceSlug}
      originWorkspaceSlug={originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
      linkedIssueId={issueIdParam || undefined}
      linkedProjectId={projectIdParam || undefined}
      titleParam={titleParam}
      backHref={backToWorkflowsHref}
    />
  ) : (
    <div
      role="alert"
      className="border-danger-primary/30 m-6 rounded-xl border bg-danger-subtle p-4 text-body-xs-medium text-danger-primary"
    >
      Chưa có mẫu “Tờ trình nội bộ Văn Minh”. Tải lại trang hoặc liên hệ quản trị viên.
    </div>
  );

  return (
    <div className="h-screen overflow-y-auto bg-surface-2 text-primary">
      <PageHead title={`${studioHeading} · ${t("home.workflows.page_title")}`} />
      <header className="border-b border-subtle bg-surface-1">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              aria-label="Trang chủ"
              className="rounded focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <PlaneLockup className="h-6 w-auto" />
            </Link>
            <span className="text-tertiary">/</span>
            <Link to="/workflows/" className="text-body-xs-medium text-secondary hover:text-primary">
              Trình ký &amp; Phê duyệt
            </Link>
            <span className="text-tertiary">/</span>
            <span className="text-body-xs-semibold text-primary">{studioHeading}</span>
          </div>
          <Link
            to={backToWorkflowsHref}
            className="rounded-md px-3 py-1.5 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
          >
            ← Trung tâm trình ký
          </Link>
        </div>
      </header>
      {createContent}
      <WorkflowAttachmentPreview attachment={previewAttachment} onClose={() => setPreviewAttachment(null)} />
    </div>
  );
});
