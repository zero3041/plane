/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react";
import { Link, useNavigate } from "react-router";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, Check, Eye, FileText, Paperclip, Plus, Trash2, Users } from "lucide-react";
import type {
  IApprovalAttachmentDigest,
  IApprovalInstanceDetail,
  IApprovalRelatedDocument,
  IApprovalUserSummary,
  IWorkflowDirectoryResponse,
  IWorkflowStageDefinition,
  IWorkflowTemplate,
} from "@plane/types";
import { isCommentEmpty } from "@plane/utils";
import { FileService } from "@/services/file.service";
import { workflowService } from "@/services/workflow.service";
import { ApprovalDocumentPreview } from "./approval-document-preview";
import { RelatedApprovalPicker } from "./related-approval-picker";
import { SignatureCanvasPad } from "./signature-delegation-settings";
import { WorkflowAttachmentPreview } from "./workflow-attachment-preview";
import { WorkflowRichTextEditor } from "./workflow-rich-text-editor";
import { formatFileSize, formatVndAmount, getWorkflowErrorMessage } from "./workflow-helpers";

interface OpinionStep {
  id: string;
  workspaceSlug: string;
  userIds: string[];
  selectedUsers: IApprovalUserSummary[];
  quorumMode: "ANY_ONE" | "ALL";
}

interface GuidedApprovalWizardProps {
  template: IWorkflowTemplate;
  directory?: IWorkflowDirectoryResponse;
  workspaceSlug?: string;
  originWorkspaceSlug: string;
  linkedIssueId?: string;
  linkedProjectId?: string;
  titleParam?: string;
  backHref: string;
  resubmitInstance?: IApprovalInstanceDetail;
}

const inputClass = "h-10 w-full rounded-lg border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary";
const textareaClass = "w-full rounded-lg border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary";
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

function userLabel(user: IApprovalUserSummary): string {
  const parts = [user.employee_code, user.job_title].filter(Boolean);
  return `${user.display_name}${parts.length ? ` · ${parts.join(" · ")}` : ""}`;
}

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `opinion-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function normalizeSignatureToPng(dataUrl: string): Promise<string> {
  if (dataUrl.length > 1_000_000) throw new Error("Ảnh chữ ký vượt quá dung lượng cho phép.");
  if (dataUrl.startsWith("data:image/png;base64,")) return dataUrl;
  if (!/^data:image\/(?:jpeg|webp);base64,/i.test(dataUrl)) {
    throw new Error("Mẫu chữ ký phải là ảnh PNG, JPG hoặc WebP hợp lệ.");
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 2_000_000) {
        reject(new Error("Kích thước ảnh chữ ký không hợp lệ."));
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Không thể xử lý ảnh chữ ký trên thiết bị này."));
        return;
      }
      context.drawImage(image, 0, 0);
      const png = canvas.toDataURL("image/png");
      if (png.length > 1_000_000) {
        reject(new Error("Ảnh chữ ký sau khi chuyển đổi vượt quá dung lượng cho phép."));
        return;
      }
      resolve(png);
    };
    image.onerror = () => reject(new Error("Không thể đọc mẫu chữ ký đã lưu."));
    image.src = dataUrl;
  });
}

export const GuidedApprovalWizard = observer(function GuidedApprovalWizard({
  template,
  directory,
  workspaceSlug,
  originWorkspaceSlug,
  linkedIssueId,
  linkedProjectId,
  titleParam = "",
  backHref,
  resubmitInstance,
}: GuidedApprovalWizardProps) {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [mobilePanel, setMobilePanel] = useState<"edit" | "preview">("edit");
  const [departmentSlug, setDepartmentSlug] = useState(
    originWorkspaceSlug || directory?.my_primary_workspace_slug || ""
  );
  const [submitterFullName, setSubmitterFullName] = useState(directory?.my_full_name ?? "");
  const { data: signatureProfile } = useSWR("WORKFLOW_MY_SIGNATURE_PROFILE", () =>
    workflowService.getSignatureProfile()
  );
  const [submitterSignatureMode, setSubmitterSignatureMode] = useState<"draw" | "saved">("draw");
  const [drawnSubmitterSignature, setDrawnSubmitterSignature] = useState("");
  const signatureModeTouchedRef = useRef(false);
  const [title, setTitle] = useState(titleParam);
  const [purpose, setPurpose] = useState("");
  const [purposeHtml, setPurposeHtml] = useState("");
  const [proposalContent, setProposalContent] = useState("");
  const [proposalContentHtml, setProposalContentHtml] = useState("");
  const [proposalPlan, setProposalPlan] = useState("");
  const [proposalPlanHtml, setProposalPlanHtml] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [resubmitComment, setResubmitComment] = useState("");
  const [approvalAttachments, setApprovalAttachments] = useState<ApprovalAttachmentDraft[]>([]);
  const [uploadingAttachmentName, setUploadingAttachmentName] = useState("");
  const [relatedApprovals, setRelatedApprovals] = useState<IApprovalRelatedDocument[]>([]);
  const [previewAttachment, setPreviewAttachment] = useState<ApprovalAttachmentDraft | null>(null);
  const [amount, setAmount] = useState("0");
  const [opinionSteps, setOpinionSteps] = useState<OpinionStep[]>([]);
  const [finalApproverId, setFinalApproverId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [hydratedResubmitId, setHydratedResubmitId] = useState("");
  const previousSubmitterSignature =
    typeof resubmitInstance?.form_data?.submitter_signature_data_url === "string"
      ? resubmitInstance.form_data.submitter_signature_data_url
      : "";
  const savedSubmitterSignature = previousSubmitterSignature || signatureProfile?.signature_data_url || "";
  const selectedSubmitterSignature =
    submitterSignatureMode === "saved" ? savedSubmitterSignature : drawnSubmitterSignature;
  const signatureSettingsWorkspace = workspaceSlug || departmentSlug || originWorkspaceSlug;
  const signatureSettingsHref = signatureSettingsWorkspace
    ? `/${signatureSettingsWorkspace}/workflows/?tab=signature_settings`
    : "/workflows/?tab=signature_settings";
  const richTextEditorHydrationKey = resubmitInstance
    ? hydratedResubmitId === resubmitInstance.id
      ? resubmitInstance.id
      : `${resubmitInstance.id}-loading`
    : "new-request";

  const workspaces = directory?.workspaces ?? [];
  const selectedDepartment = workspaces.find((workspace) => workspace.slug === departmentSlug);
  const boardWorkspace = workspaces.find((workspace) => workspace.slug === "ban-giam-doc");
  const boardManagers = boardWorkspace?.managers ?? [];
  const selectedFinalApprover = [...boardManagers, ...(directory?.users ?? [])].find(
    (manager, index, all) => manager.id === finalApproverId && all.findIndex((user) => user.id === manager.id) === index
  );
  const finalApproverOptions = [...boardManagers, ...(directory?.users ?? [])].filter(
    (manager, index, all) => all.findIndex((user) => user.id === manager.id) === index
  );

  useEffect(() => {
    if (!departmentSlug && directory?.my_primary_workspace_slug) setDepartmentSlug(directory.my_primary_workspace_slug);
  }, [departmentSlug, directory?.my_primary_workspace_slug]);

  useEffect(() => {
    if (directory?.my_full_name) setSubmitterFullName(directory.my_full_name);
  }, [directory?.my_full_name]);

  useEffect(() => {
    if (!signatureModeTouchedRef.current && savedSubmitterSignature) setSubmitterSignatureMode("saved");
  }, [savedSubmitterSignature]);

  useEffect(() => {
    if (!finalApproverId && boardManagers.length > 0) setFinalApproverId(boardManagers[0].id);
  }, [boardManagers, finalApproverId]);

  useEffect(() => {
    if (!resubmitInstance || !directory || hydratedResubmitId === resubmitInstance.id) return;

    const saved = resubmitInstance.form_data ?? {};
    const readText = (...keys: string[]) => {
      for (const key of keys) {
        const value = saved[key];
        if (typeof value === "string" && value.trim()) return value;
      }
      return "";
    };
    const asHtml = (htmlKeys: string[], textKeys: string[]) => {
      const html = readText(...htmlKeys);
      if (html) return html;
      const text = readText(...textKeys);
      if (!text) return "";
      return text
        .split(/\n{2,}/)
        .map((paragraph) => `<p>${paragraph.split("\n").map(escapeHtml).join("<br>")}</p>`)
        .join("");
    };

    setTitle(resubmitInstance.title);
    setDepartmentSlug(resubmitInstance.origin_workspace?.slug || originWorkspaceSlug);
    setSubmitterFullName(readText("submitter_full_name") || directory.my_full_name || "");
    if (readText("submitter_signature_data_url")) {
      signatureModeTouchedRef.current = false;
      setSubmitterSignatureMode("saved");
    }
    setPurpose(readText("purpose", "justification"));
    setPurposeHtml(asHtml(["purpose_html"], ["purpose", "justification"]));
    setProposalContent(readText("proposal_content", "") || resubmitInstance.summary || "");
    setProposalContentHtml(asHtml(["proposal_content_html"], ["proposal_content", "summary"]));
    setProposalPlan(readText("proposal_plan", "technical_scope"));
    setProposalPlanHtml(asHtml(["proposal_plan_html"], ["proposal_plan", "technical_scope"]));
    setEffectiveDate(readText("effective_date", "expected_go_live"));
    setAmount(String(Math.round(Number(resubmitInstance.total_amount || "0") || 0)));

    const rawAttachmentIds = saved.approval_attachment_asset_ids;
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
    const savedRelatedApprovals = saved.related_approval_documents;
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

    const savedStages = resubmitInstance.custom_stages?.length ? resubmitInstance.custom_stages : template.stages;
    const finalIndex = savedStages.findIndex((stage) =>
      stage.nodes.some((node) => node.key === "board_final_approve" || node.action_type === "FINAL_APPROVE")
    );
    const resolvedFinalIndex = finalIndex > 0 ? finalIndex : Math.max(savedStages.length - 1, 0);
    const finalStage = savedStages[resolvedFinalIndex] ?? template.stages.at(-1);
    const previousRound = resubmitInstance.rounds.at(-1);
    const taskUsersByNodeKey = new Map<string, IApprovalUserSummary[]>();
    for (const stage of previousRound?.stages ?? []) {
      for (const node of stage.nodes) {
        taskUsersByNodeKey.set(
          node.node_key,
          node.tasks
            .filter((task) => task.task_role === "PRIMARY" || task.task_role === "DELEGATE")
            .map((task) => task.assigned_user)
        );
      }
    }

    const opinionStages = savedStages.slice(1, resolvedFinalIndex);
    const restoredOpinionSteps: OpinionStep[] = opinionStages.flatMap((stage) =>
      stage.nodes
        .filter((node) => !node.is_locked_governance && node.action_type !== "FINAL_APPROVE")
        .map((node) => {
          const savedUsers = (node.explicit_user_ids ?? [])
            .map((id) => directory.users.find((person) => person.id === id))
            .filter((person): person is IApprovalUserSummary => Boolean(person));
          const assignedUsers = taskUsersByNodeKey.get(node.key) ?? [];
          const people = savedUsers.length > 0 ? savedUsers : assignedUsers;
          return {
            id: makeId(),
            workspaceSlug: node.department_workspace_slug || "",
            userIds: people.map((person) => person.id),
            selectedUsers: people,
            quorumMode: node.quorum_mode === "ALL" ? "ALL" : "ANY_ONE",
          };
        })
    );
    setOpinionSteps(restoredOpinionSteps);

    const finalNode = finalStage?.nodes.find((node) => node.key === "board_final_approve") ?? finalStage?.nodes[0];
    const savedFinalUser = finalNode?.explicit_user_ids?.[0];
    const finalTaskUser = finalNode ? taskUsersByNodeKey.get(finalNode.key)?.[0]?.id : undefined;
    const validSavedFinal = savedFinalUser && directory.users.some((person) => person.id === savedFinalUser);
    const resolvedFinalUser = validSavedFinal ? savedFinalUser : finalTaskUser;
    if (resolvedFinalUser) setFinalApproverId(resolvedFinalUser);

    const previousClarification = previousRound?.clarifications.filter((item) => !item.is_response).at(-1);
    const previousDecision = [...resubmitInstance.audit_logs]
      .reverse()
      .find((entry) => ["CHANGES_REQUESTED", "INSTANCE_REJECTED", "INSTANCE_WITHDRAWN"].includes(entry.event_type));
    const priorReason = previousDecision?.payload?.comment ?? previousDecision?.payload?.message;
    setResubmitComment(previousClarification?.message ?? (typeof priorReason === "string" ? priorReason : ""));
    setHydratedResubmitId(resubmitInstance.id);
  }, [resubmitInstance, directory, hydratedResubmitId, originWorkspaceSlug, template.stages]);

  const allFieldsReady = Boolean(
    title.trim() &&
    !isCommentEmpty(purposeHtml) &&
    !isCommentEmpty(proposalContentHtml) &&
    !isCommentEmpty(proposalPlanHtml)
  );
  const routeReady =
    opinionSteps.every((item) => item.workspaceSlug && item.userIds.length > 0) && Boolean(finalApproverId);

  const orderedOpinionUsers = useMemo(
    () =>
      opinionSteps.map((item) => {
        const workspace = workspaces.find((ws) => ws.slug === item.workspaceSlug);
        return { ...item, workspace };
      }),
    [opinionSteps, workspaces]
  );

  const addOpinionStep = () => {
    const initialWorkspace = workspaces.find((workspace) => workspace.slug === departmentSlug) ?? workspaces[0];
    setOpinionSteps((current) => [
      ...current,
      {
        id: makeId(),
        workspaceSlug: initialWorkspace?.slug ?? "",
        userIds: [],
        selectedUsers: [],
        quorumMode: "ANY_ONE",
      },
    ]);
    setErrorMessage("");
  };

  const updateOpinionStep = (id: string, update: Partial<OpinionStep>) => {
    setOpinionSteps((current) => current.map((item) => (item.id === id ? { ...item, ...update } : item)));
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
    const added = selectedFiles.map((file) => ({
      key: makeId(),
      file,
      filename: file.name,
      size: file.size,
      content_type: file.type,
    }));
    setApprovalAttachments((current) => [...current, ...added]);
  };

  const buildStages = (): IWorkflowStageDefinition[] => {
    const savedStages = resubmitInstance?.custom_stages?.length ? resubmitInstance.custom_stages : template.stages;
    const managerStage = savedStages[0] ?? template.stages[0];
    const boardIndex = savedStages.findIndex((stage) =>
      stage.nodes.some((node) => node.key === "board_final_approve" || node.action_type === "FINAL_APPROVE")
    );
    const finalIndex = boardIndex > 0 ? boardIndex : Math.max(savedStages.length - 1, 0);
    const boardStage = savedStages[finalIndex] ?? template.stages.at(-1);
    if (!managerStage || !boardStage) return [];

    const opinions: IWorkflowStageDefinition[] = orderedOpinionUsers.map((item, index) => ({
      sequence_order: index + 2,
      name: `Xin ý kiến ${item.workspace?.name ?? "phòng ban phối hợp"}`,
      sla_hours: 24,
      nodes: [
        {
          key: `opinion_${index + 1}`,
          name: `Người tham gia ý kiến · ${item.workspace?.name ?? "Phòng ban"}`,
          department_workspace_slug: item.workspaceSlug,
          department_label: item.workspace?.name ?? "",
          action_type: "CO_SIGN_ADVISORY",
          quorum_mode: item.quorumMode,
          quorum_required: 1,
          is_advisory_only: true,
          is_mandatory_veto: false,
          is_locked_governance: false,
          signing_level: "L1_INTERNAL",
          resolver_type: "EXPLICIT_USERS",
          explicit_user_ids: item.userIds,
        },
      ],
    }));

    const boardNode = boardStage.nodes[0];
    const finalStage: IWorkflowStageDefinition = {
      ...boardStage,
      sequence_order: opinions.length + 2,
      nodes: boardNode
        ? [
            {
              ...boardNode,
              resolver_type: "EXPLICIT_USERS",
              explicit_user_ids: [finalApproverId],
            },
          ]
        : [],
    };

    const lockedNodes = savedStages
      .slice(1, finalIndex)
      .flatMap((stage) => stage.nodes.filter((node) => node.is_locked_governance));
    const preservedGovernanceStages: IWorkflowStageDefinition[] = lockedNodes.map((node, index) => ({
      sequence_order: opinions.length + index + 2,
      name: `Kiểm soát bắt buộc · ${node.department_label || node.name}`,
      sla_hours: 24,
      require_executive: false,
      nodes: [{ ...node }],
    }));

    return [
      { ...managerStage, sequence_order: 1 },
      ...opinions,
      ...preservedGovernanceStages,
      { ...finalStage, sequence_order: opinions.length + preservedGovernanceStages.length + 2 },
    ];
  };

  const validateStep = (target: number): boolean => {
    setErrorMessage("");
    if (target > 1 && !allFieldsReady) {
      setErrorMessage("Hoàn thành tiêu đề, mục đích, nội dung và phương án đề xuất trước.");
      setStep(1);
      return false;
    }
    if (target > 1 && !selectedSubmitterSignature) {
      setErrorMessage("Hãy vẽ chữ ký người đề xuất hoặc chọn mẫu chữ ký đã lưu trước khi tiếp tục.");
      setStep(1);
      return false;
    }
    if (target > 2 && !routeReady) {
      setErrorMessage("Mỗi bước lấy ý kiến cần chọn phòng ban và ít nhất một người; đồng thời chọn người duyệt cuối.");
      setStep(2);
      return false;
    }
    setStep(target);
    return true;
  };

  const submit = async (submitImmediately: boolean) => {
    if (isSaving) return;
    if (!allFieldsReady || !routeReady) {
      setErrorMessage("Vui lòng hoàn thành nội dung tờ trình và người tham gia từng bước.");
      return;
    }
    if (!selectedSubmitterSignature) {
      setErrorMessage("Hãy vẽ chữ ký người đề xuất hoặc chọn mẫu chữ ký đã lưu trước khi gửi.");
      setStep(1);
      return;
    }
    setIsSaving(true);
    setErrorMessage("");
    try {
      const routeStages = buildStages();
      const submitterSignatureDataUrl = await normalizeSignatureToPng(selectedSubmitterSignature);
      const uploadWorkspaceSlug =
        resubmitInstance?.origin_workspace?.slug ||
        departmentSlug ||
        originWorkspaceSlug ||
        directory?.my_primary_workspace_slug ||
        "";
      const fileService = new FileService();
      const attachmentAssetIds: string[] = [];
      for (const attachment of approvalAttachments) {
        if (attachment.assetId) {
          attachmentAssetIds.push(attachment.assetId);
          continue;
        }
        if (!attachment.file || !uploadWorkspaceSlug) {
          throw new Error("Chọn phòng ban trình trước khi tải tệp đính kèm lên.");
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
      const formData = {
        approval_attachment_asset_ids: attachmentAssetIds,
        related_approval_instance_ids: relatedApprovals.map((document) => document.instance_id),
        related_approval_documents: relatedApprovals,
        submitter_full_name: submitterFullName,
        submitter_signature_data_url: submitterSignatureDataUrl,
        purpose: purpose.trim(),
        purpose_html: purposeHtml,
        proposal_content: proposalContent.trim(),
        proposal_content_html: proposalContentHtml,
        proposal_plan: proposalPlan.trim(),
        proposal_plan_html: proposalPlanHtml,
        effective_date: effectiveDate.trim(),
      };
      let instanceId: string;
      let destinationOriginWorkspace = departmentSlug;

      if (resubmitInstance) {
        const updated = await workflowService.resubmitInstance(resubmitInstance.id, {
          title: title.trim(),
          summary: proposalContent.trim(),
          total_amount: amount || "0",
          require_executive: true,
          form_data: formData,
          custom_stages: routeStages,
          comment: resubmitComment.trim() || undefined,
        });
        instanceId = updated.id;
        destinationOriginWorkspace =
          updated.origin_workspace?.slug || resubmitInstance.origin_workspace?.slug || departmentSlug;
      } else {
        const created = await workflowService.createInstance({
          template_id: template.id,
          title: title.trim(),
          summary: proposalContent.trim(),
          origin_workspace_slug: departmentSlug || originWorkspaceSlug || null,
          origin_project_id: linkedProjectId || null,
          issue_id: linkedIssueId || null,
          total_amount: amount || "0",
          require_executive: true,
          form_data: formData,
          custom_stages: routeStages,
          submit_immediately: submitImmediately,
        });
        instanceId = created.id;
        destinationOriginWorkspace = created.origin_workspace?.slug || departmentSlug;
      }

      const destinationWorkspace = workspaceSlug || destinationOriginWorkspace;
      navigate(
        destinationWorkspace ? `/${destinationWorkspace}/workflows/${instanceId}/` : `/workflows/${instanceId}/`
      );
    } catch (error) {
      setErrorMessage(
        getWorkflowErrorMessage(
          error,
          resubmitInstance
            ? "Không trình lại được hồ sơ. Kiểm tra dữ liệu và thử lại."
            : "Không lưu được tờ trình. Kiểm tra dữ liệu và thử lại."
        )
      );
    } finally {
      setUploadingAttachmentName("");
      setIsSaving(false);
    }
  };

  const previewOpinionSteps = orderedOpinionUsers.map((item) => ({
    id: item.id,
    workspaceName: item.workspace?.name ?? "Phòng ban phối hợp",
    userNames: item.selectedUsers.map((user) => user.display_name),
    quorumMode: item.quorumMode,
  }));
  const resubmitManager = resubmitInstance?.rounds
    .at(-1)
    ?.stages[0]?.nodes.flatMap((node) => node.tasks)
    .find((task) => task.task_role === "PRIMARY" || task.task_role === "DELEGATE")?.assigned_user;
  const managerPreview = resubmitManager
    ? userLabel(resubmitManager)
    : directory?.my_direct_manager
      ? userLabel(directory.my_direct_manager)
      : `Tự nhận diện theo ${selectedDepartment?.name ?? "đơn vị trình"}`;

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface-1 p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-accent-subtle text-accent-primary">
            <FileText className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-caption-md-medium text-tertiary">
              {resubmitInstance
                ? `${resubmitInstance.reference_code} · Vòng ${resubmitInstance.current_round_number + 1}`
                : "Mẫu duy nhất · VM.KD-QT.03-01"}
            </p>
            <h1 className="text-h5-semibold text-primary">
              {resubmitInstance ? "Chỉnh sửa & trình lại tờ trình" : "Tạo tờ trình nội bộ"}
            </h1>
          </div>
        </div>
        <Link to={backHref} className="text-body-xs-medium text-secondary hover:text-primary">
          <ArrowLeft className="mr-1 inline size-4" aria-hidden="true" /> Quay lại
        </Link>
      </header>

      <nav aria-label="Các bước tạo tờ trình" className="grid grid-cols-3 gap-2">
        {["Nội dung tờ trình", "Người tham gia", "Kiểm tra & gửi"].map((label, index) => {
          const number = index + 1;
          const active = step === number;
          const completed = step > number;
          return (
            <div
              key={label}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${
                active
                  ? "border-accent-strong bg-accent-subtle"
                  : completed
                    ? "border-success-primary/40 bg-success-subtle"
                    : "border-subtle bg-surface-1"
              }`}
            >
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-caption-sm-semibold ${active ? "bg-accent-primary text-white" : completed ? "bg-success-primary text-white" : "bg-layer-1 text-tertiary"}`}
              >
                {completed ? <Check className="size-3.5" aria-hidden="true" /> : number}
              </span>
              <span className="truncate text-caption-md-medium text-primary">{label}</span>
            </div>
          );
        })}
      </nav>

      <div className="grid grid-cols-2 rounded-xl border border-subtle bg-layer-1 p-1 xl:hidden">
        <button
          type="button"
          aria-pressed={mobilePanel === "edit"}
          onClick={() => setMobilePanel("edit")}
          className={`rounded-lg px-3 py-2 text-body-xs-medium transition-colors ${
            mobilePanel === "edit" ? "shadow-sm bg-surface-1 text-primary" : "text-secondary"
          }`}
        >
          Soạn nội dung
        </button>
        <button
          type="button"
          aria-pressed={mobilePanel === "preview"}
          onClick={() => setMobilePanel("preview")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-body-xs-medium transition-colors ${
            mobilePanel === "preview" ? "shadow-sm bg-surface-1 text-primary" : "text-secondary"
          }`}
        >
          <Eye className="size-4" aria-hidden="true" /> Xem trước
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="border-danger-primary/30 rounded-xl border bg-danger-subtle px-4 py-3 text-body-xs-medium text-danger-primary"
        >
          {errorMessage}
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]">
        <div className={mobilePanel === "edit" ? "min-w-0" : "hidden xl:block"}>
          {step === 1 && (
            <section className="space-y-4 rounded-2xl border border-subtle bg-surface-1 p-5">
              <div>
                <h2 className="text-body-md-semibold text-primary">
                  {resubmitInstance ? "Bước 1 · Chỉnh sửa nội dung tờ trình" : "Bước 1 · Nhập nội dung tờ trình"}
                </h2>
                <p className="mt-1 text-body-xs-regular text-secondary">
                  {resubmitInstance
                    ? `Nội dung phiếu ${resubmitInstance.reference_code} đã được nạp từ vòng trước; lịch sử ký cũ vẫn được giữ.`
                    : "Đi theo đúng bốn mục của mẫu tham khảo."}
                </p>
              </div>
              {resubmitInstance && (
                <div className="border-warning-primary/30 rounded-xl border bg-warning-subtle p-3 text-body-xs-regular text-secondary">
                  <p className="font-semibold text-warning-primary">
                    {resubmitInstance.status === "REJECTED"
                      ? "Vòng trước bị từ chối. Bạn có thể chỉnh nội dung rồi trình thành vòng mới."
                      : resubmitInstance.status === "WITHDRAWN"
                        ? "Phiếu đã thu hồi. Bạn có thể chỉnh nội dung rồi trình thành vòng mới."
                        : "Phiếu được yêu cầu chỉnh sửa. Cập nhật nội dung rồi trình thành vòng mới."}
                  </p>
                  {resubmitComment && <p className="mt-1 whitespace-pre-wrap">Ý kiến vòng trước: {resubmitComment}</p>}
                </div>
              )}
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Phòng ban trình</span>
                <select
                  value={departmentSlug}
                  onChange={(event) => setDepartmentSlug(event.target.value)}
                  className={inputClass}
                >
                  <option value="">Chọn phòng ban</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.slug}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Tiêu đề / việc trình ký *</span>
                <input
                  required
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Về việc thực hiện chuyển đổi dữ liệu hồ sơ quy hoạch GIS..."
                  className={inputClass}
                />
              </label>
              {resubmitInstance && (
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Giải trình nội dung đã chỉnh sửa</span>
                  <textarea
                    rows={3}
                    value={resubmitComment}
                    onChange={(event) => setResubmitComment(event.target.value)}
                    placeholder="Ghi rõ nội dung đã cập nhật để người duyệt đối chiếu với vòng trước..."
                    className={textareaClass}
                  />
                </label>
              )}
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Người trình ký (họ và tên theo hồ sơ nhân sự)</span>
                <input
                  value={submitterFullName || "Đang lấy họ tên từ hồ sơ nhân sự..."}
                  readOnly
                  aria-readonly="true"
                  className={`${inputClass} bg-layer-1`}
                />
                <span className="text-caption-md-regular text-tertiary">
                  Tự điền theo hồ sơ nhân sự, không lấy tên hiển thị tài khoản.
                </span>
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
                    disabled={isSaving}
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
                              Xem trước
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isSaving}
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
              <section className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
                <div>
                  <h3 className="text-body-xs-semibold text-primary">Chữ ký người đề xuất *</h3>
                  <p className="mt-1 text-caption-md-regular text-secondary">
                    Chữ ký sẽ được lưu cùng hồ sơ và hiển thị cạnh họ tên người đề xuất trên bản A4.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn cách ký tên người đề xuất">
                  <button
                    type="button"
                    aria-pressed={submitterSignatureMode === "draw"}
                    onClick={() => {
                      signatureModeTouchedRef.current = true;
                      setSubmitterSignatureMode("draw");
                    }}
                    className={`rounded-md border px-3 py-1.5 text-caption-md-medium ${
                      submitterSignatureMode === "draw"
                        ? "border-accent-strong bg-accent-subtle text-accent-primary"
                        : "border-subtle bg-surface-1 text-secondary"
                    }`}
                  >
                    Vẽ ký trực tiếp
                  </button>
                  <button
                    type="button"
                    disabled={!savedSubmitterSignature}
                    aria-pressed={submitterSignatureMode === "saved"}
                    onClick={() => {
                      signatureModeTouchedRef.current = true;
                      setSubmitterSignatureMode("saved");
                    }}
                    className={`rounded-md border px-3 py-1.5 text-caption-md-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                      submitterSignatureMode === "saved"
                        ? "border-accent-strong bg-accent-subtle text-accent-primary"
                        : "border-subtle bg-surface-1 text-secondary"
                    }`}
                  >
                    Dùng chữ ký đã lưu
                  </button>
                </div>
                {submitterSignatureMode === "draw" ? (
                  <SignatureCanvasPad
                    label="Chữ ký cho tờ trình này"
                    description="Vẽ bằng chuột, trackpad hoặc màn hình cảm ứng."
                    value={drawnSubmitterSignature}
                    onChange={(value) => {
                      signatureModeTouchedRef.current = true;
                      setDrawnSubmitterSignature(value);
                    }}
                    allowUpload={false}
                    sampleLabel="Chữ ký vừa vẽ"
                  />
                ) : (
                  <div className="flex min-h-24 items-center justify-center rounded-lg border border-subtle bg-white p-3">
                    {savedSubmitterSignature ? (
                      <img
                        src={savedSubmitterSignature}
                        alt="Xem trước chữ ký người đề xuất"
                        className="max-h-20 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-caption-sm-regular text-tertiary">Chưa có mẫu chữ ký đã lưu.</span>
                    )}
                  </div>
                )}
                <Link to={signatureSettingsHref} className="text-caption-sm-medium text-accent-primary hover:underline">
                  Thiết lập mẫu chữ ký đã lưu
                </Link>
              </section>
              <div className="space-y-1.5 text-body-xs-medium text-secondary">
                <p id="purpose-label">I. Mục đích *</p>
                <div aria-labelledby="purpose-label">
                  <WorkflowRichTextEditor
                    key={`${richTextEditorHydrationKey}-purpose`}
                    id="workflow-purpose"
                    workspaceSlug={departmentSlug || originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
                    workspaceId={selectedDepartment?.id ?? ""}
                    initialHtml={purposeHtml}
                    placeholder="Nêu mục tiêu, lợi ích và vấn đề cần giải quyết..."
                    onChange={(html, markdown) => {
                      setPurposeHtml(html);
                      setPurpose(markdown);
                    }}
                  />
                </div>
              </div>
              <div className="space-y-1.5 text-body-xs-medium text-secondary">
                <p id="proposal-content-label">II. Nội dung *</p>
                <div aria-labelledby="proposal-content-label">
                  <WorkflowRichTextEditor
                    key={`${richTextEditorHydrationKey}-proposal-content`}
                    id="workflow-proposal-content"
                    workspaceSlug={departmentSlug || originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
                    workspaceId={selectedDepartment?.id ?? ""}
                    initialHtml={proposalContentHtml}
                    placeholder="Mô tả nội dung, căn cứ, hạng mục và chi phí dự kiến..."
                    onChange={(html, markdown) => {
                      setProposalContentHtml(html);
                      setProposalContent(markdown);
                    }}
                  />
                </div>
              </div>
              <div className="space-y-1.5 text-body-xs-medium text-secondary">
                <p id="proposal-plan-label">III. Phương án đề xuất *</p>
                <div aria-labelledby="proposal-plan-label">
                  <WorkflowRichTextEditor
                    key={`${richTextEditorHydrationKey}-proposal-plan`}
                    id="workflow-proposal-plan"
                    workspaceSlug={departmentSlug || originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
                    workspaceId={selectedDepartment?.id ?? ""}
                    initialHtml={proposalPlanHtml}
                    placeholder="Nêu phương án, nhà cung cấp và địa chỉ, sản phẩm bàn giao và tiến độ..."
                    onChange={(html, markdown) => {
                      setProposalPlanHtml(html);
                      setProposalPlan(markdown);
                    }}
                  />
                </div>
                <span className="text-caption-md-regular text-tertiary">
                  Có thể chèn bảng, tiêu đề, danh sách lồng, căn lề và màu chữ. Chi phí nhập riêng sẽ được in trong mục
                  III.
                </span>
              </div>
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Chi phí thực hiện (VNĐ)</span>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className={inputClass}
                />
                <span className="text-caption-md-regular text-tertiary">{formatVndAmount(amount)}</span>
              </label>
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>IV. Hiệu lực áp dụng</span>
                <input
                  value={effectiveDate}
                  onChange={(event) => setEffectiveDate(event.target.value)}
                  placeholder="Sau khi được TGĐ phê duyệt."
                  className={inputClass}
                />
              </label>
              <div className="flex justify-end border-t border-subtle pt-4">
                <button
                  type="button"
                  onClick={() => validateStep(2)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent-primary px-4 text-body-xs-semibold text-white hover:opacity-90"
                >
                  Tiếp: chọn người tham gia <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-4 rounded-2xl border border-subtle bg-surface-1 p-5">
              <div>
                <h2 className="text-body-md-semibold text-primary">Bước 2 · Chọn người tham gia ý kiến</h2>
                <p className="mt-1 text-body-xs-regular text-secondary">
                  Mỗi phòng ban được thêm thành một bước nối tiếp. Quản lý trực tiếp và Tổng Giám đốc được giữ sẵn.
                </p>
              </div>
              <RoutePersonCard
                number={1}
                title="Quản lý trực tiếp / Trưởng bộ phận"
                subtitle={
                  directory?.my_direct_manager
                    ? `Tự nhận diện: ${userLabel(directory.my_direct_manager)}`
                    : `Tự lấy quản lý của ${selectedDepartment?.name ?? "đơn vị trình"}`
                }
                locked
              />

              {orderedOpinionUsers.map((item, index) => (
                <OpinionStepCard
                  key={item.id}
                  item={item}
                  stepNumber={index + 2}
                  workspaces={workspaces}
                  onRemove={() => setOpinionSteps((current) => current.filter((entry) => entry.id !== item.id))}
                  onChange={(update) => updateOpinionStep(item.id, update)}
                />
              ))}

              <button
                type="button"
                onClick={addOpinionStep}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-dashed border-accent-strong px-3 text-body-xs-semibold text-accent-primary hover:bg-accent-subtle"
              >
                <Plus className="size-4" aria-hidden="true" /> Thêm bước lấy ý kiến phòng ban
              </button>

              <div className="space-y-3 rounded-xl border border-[#145c3b]/30 bg-[#f4f8f3] p-4">
                <div>
                  <p className="text-caption-md-semibold text-[#145c3b]">Bước cuối · Tổng Giám đốc phê duyệt</p>
                  <p className="text-caption-md-regular text-secondary">Chọn người ký cuối theo mẫu tham khảo.</p>
                </div>
                <select
                  value={finalApproverId}
                  onChange={(event) => setFinalApproverId(event.target.value)}
                  className={inputClass}
                >
                  <option value="">Chọn người duyệt cuối</option>
                  {finalApproverOptions.map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {userLabel(manager)}
                    </option>
                  ))}
                </select>
                <p className="text-caption-sm-regular text-tertiary">Phê duyệt cuối luôn được giữ trong quy trình.</p>
              </div>

              <div className="flex justify-between border-t border-subtle pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage("");
                    setStep(1);
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-subtle px-4 text-body-xs-medium text-secondary hover:bg-layer-1"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" /> Quay lại
                </button>
                <button
                  type="button"
                  onClick={() => validateStep(3)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent-primary px-4 text-body-xs-semibold text-white hover:opacity-90"
                >
                  Tiếp: kiểm tra tờ trình <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="space-y-4 rounded-2xl border border-subtle bg-surface-1 p-5">
              <div>
                <h2 className="text-body-md-semibold text-primary">Bước 3 · Kiểm tra trước khi gửi</h2>
                <p className="mt-1 text-body-xs-regular text-secondary">
                  Phiếu sẽ đi lần lượt theo danh sách dưới đây.
                </p>
              </div>
              <div className="rounded-xl border border-subtle bg-surface-2 p-4">
                <p className="font-mono text-caption-md-semibold text-accent-primary">{title}</p>
                <p className="mt-1 text-body-xs-medium text-primary">
                  {selectedDepartment?.name} · {formatVndAmount(amount)}
                </p>
                <p className="mt-2 text-body-xs-regular whitespace-pre-wrap text-secondary">{proposalContent}</p>
                {approvalAttachments.length > 0 && (
                  <div className="mt-3 border-t border-subtle pt-2">
                    <p className="text-body-xs-semibold text-primary">
                      Tài liệu đính kèm ({approvalAttachments.length})
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-body-xs-regular text-secondary">
                      {approvalAttachments.map((attachment) => (
                        <li key={attachment.key}>
                          {attachment.filename} ({formatFileSize(attachment.size)})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <ol className="space-y-2">
                <li>
                  <RoutePersonCard
                    number={1}
                    title="Quản lý trực tiếp / Trưởng bộ phận"
                    subtitle={
                      directory?.my_direct_manager
                        ? userLabel(directory.my_direct_manager)
                        : "Tự nhận diện theo đơn vị trình"
                    }
                    locked
                  />
                </li>
                {orderedOpinionUsers.map((item, index) => (
                  <li key={item.id}>
                    <RoutePersonCard
                      number={index + 2}
                      title={`Ý kiến · ${item.workspace?.name ?? "Phòng ban"}`}
                      subtitle={`${item.selectedUsers.map((user) => user.display_name).join(", ")} · ${item.quorumMode === "ALL" ? "Tất cả cùng ý kiến" : "Một người đại diện"}`}
                    />
                  </li>
                ))}
                <li>
                  <RoutePersonCard
                    number={orderedOpinionUsers.length + 2}
                    title="Tổng Giám đốc phê duyệt"
                    subtitle={selectedFinalApprover ? userLabel(selectedFinalApprover) : "Chưa chọn người duyệt"}
                    locked
                  />
                </li>
              </ol>
              <div className="flex flex-wrap justify-between gap-3 border-t border-subtle pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage("");
                    setStep(2);
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-subtle px-4 text-body-xs-medium text-secondary hover:bg-layer-1"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" /> Chỉnh luồng
                </button>
                <div className="flex gap-2">
                  {!resubmitInstance && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void submit(false)}
                      className="inline-flex h-10 items-center rounded-lg border border-subtle px-4 text-body-xs-medium text-secondary hover:bg-layer-1 disabled:opacity-50"
                    >
                      Lưu bản nháp
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void submit(true)}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent-primary px-4 text-body-xs-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {isSaving
                      ? resubmitInstance
                        ? "Đang trình lại..."
                        : "Đang gửi..."
                      : resubmitInstance
                        ? `Nộp lại vòng ${resubmitInstance.current_round_number + 1}`
                        : "Nộp & kích hoạt luồng"}{" "}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>

        <aside className={mobilePanel === "preview" ? "block min-w-0" : "hidden min-w-0 xl:block"}>
          <ApprovalDocumentPreview
            template={template}
            title={title}
            departmentName={selectedDepartment?.name ?? "Đơn vị trình"}
            workspaceSlug={departmentSlug || originWorkspaceSlug || directory?.my_primary_workspace_slug || ""}
            workspaceId={selectedDepartment?.id ?? ""}
            amount={amount}
            purpose={purpose}
            purposeHtml={purposeHtml}
            proposalContent={proposalContent}
            proposalContentHtml={proposalContentHtml}
            proposalPlan={proposalPlan}
            proposalPlanHtml={proposalPlanHtml}
            effectiveDate={effectiveDate}
            submitterFullName={submitterFullName}
            manager={managerPreview}
            submitterSignatureDataUrl={selectedSubmitterSignature}
            opinionSteps={previewOpinionSteps}
          />
        </aside>
      </div>
      <WorkflowAttachmentPreview attachment={previewAttachment} onClose={() => setPreviewAttachment(null)} />
    </div>
  );
});

function RoutePersonCard({
  number,
  title,
  subtitle,
  locked = false,
}: {
  number: number;
  title: string;
  subtitle: string;
  locked?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-subtle bg-surface-1 p-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption-md-semibold text-accent-primary">
        {number}
      </span>
      <div className="min-w-0">
        <p className="text-body-xs-semibold text-primary">
          {title}
          {locked ? " · Bắt buộc" : ""}
        </p>
        <p className="mt-0.5 text-caption-md-regular text-secondary">{subtitle}</p>
      </div>
      <Users className="ml-auto size-4 shrink-0 text-tertiary" aria-hidden="true" />
    </div>
  );
}

function OpinionStepCard({
  item,
  stepNumber,
  workspaces,
  onRemove,
  onChange,
}: {
  item: OpinionStep;
  stepNumber: number;
  workspaces: IWorkflowDirectoryResponse["workspaces"];
  onRemove: () => void;
  onChange: (update: Partial<OpinionStep>) => void;
}) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isLoading } = useSWR(
    item.workspaceSlug ? ["WORKFLOW_WIZARD_DEPARTMENT_USERS", item.workspaceSlug, debouncedSearch] : null,
    () => workflowService.getDirectory({ workspace_slug: item.workspaceSlug, q: debouncedSearch || undefined }),
    { keepPreviousData: true, shouldRetryOnError: false }
  );
  const users = data?.users ?? [];

  const toggleUser = (user: IApprovalUserSummary, checked: boolean) => {
    const currentUsers = item.selectedUsers ?? [];
    const selectedUsers = checked
      ? [...currentUsers.filter((selected) => selected.id !== user.id), user]
      : currentUsers.filter((selected) => selected.id !== user.id);
    onChange({ userIds: selectedUsers.map((selected) => selected.id), selectedUsers });
  };

  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-caption-md-semibold text-accent-primary">Bước {stepNumber} · Xin ý kiến</p>
          <p className="text-body-xs-regular text-secondary">Chọn phòng ban, sau đó tìm và tích người tham gia.</p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-caption-md-medium text-danger-primary hover:bg-danger-subtle"
        >
          <Trash2 className="size-3.5" aria-hidden="true" /> Xóa bước
        </button>
      </div>

      <label className="block space-y-1 text-caption-md-medium text-secondary">
        <span>Phòng ban</span>
        <select
          value={item.workspaceSlug}
          onChange={(event) => {
            setSearch("");
            setDebouncedSearch("");
            onChange({ workspaceSlug: event.target.value, userIds: [], selectedUsers: [] });
          }}
          className={inputClass}
        >
          <option value="">Chọn phòng ban phối hợp</option>
          {workspaces
            .filter((workspace) => workspace.slug !== "ban-giam-doc")
            .map((workspace) => (
              <option key={workspace.id} value={workspace.slug}>
                {workspace.name}
              </option>
            ))}
        </select>
      </label>

      {item.workspaceSlug && (
        <>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm theo tên, mã NV hoặc chức danh"
            className={inputClass}
          />
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-2">
            {isLoading ? (
              <p className="p-2 text-caption-md-regular text-tertiary">Đang tìm nhân sự trong phòng ban...</p>
            ) : users.length > 0 ? (
              users.slice(0, 60).map((user) => (
                <label
                  key={user.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-layer-1"
                >
                  <input
                    type="checkbox"
                    checked={item.userIds.includes(user.id)}
                    onChange={(event) => toggleUser(user, event.target.checked)}
                    className="accent-emerald-700 mt-0.5"
                  />
                  <span className="text-body-xs-regular text-primary">{userLabel(user)}</span>
                </label>
              ))
            ) : (
              <p className="p-2 text-caption-md-regular text-tertiary">
                {debouncedSearch ? "Không tìm thấy nhân sự phù hợp." : "Phòng ban này chưa có nhân sự khả dụng."}
              </p>
            )}
            {users.length >= 250 && (
              <p className="p-2 text-caption-sm-regular text-tertiary">
                Đang hiển thị tối đa 60 kết quả. Nhập tên hoặc mã NV để tìm thêm.
              </p>
            )}
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-surface-1 px-3 py-2 text-caption-md-medium text-secondary">
            <span>{item.userIds.length} người được chọn</span>
            <select
              value={item.quorumMode}
              onChange={(event) => onChange({ quorumMode: event.target.value as OpinionStep["quorumMode"] })}
              className="h-8 rounded-md border border-subtle bg-surface-1 px-2 text-caption-md-medium text-primary"
            >
              <option value="ANY_ONE">Một người đại diện cho ý kiến</option>
              <option value="ALL">Tất cả người đã chọn cùng cho ý kiến</option>
            </select>
          </label>
        </>
      )}
    </div>
  );
}
