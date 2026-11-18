/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { FormEvent } from "react";
import useSWR from "swr";
import { Building2, Edit3, Layers, Plus, Trash2 } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { Switch } from "@makeplane/propel/components/switch";
import type {
  IWorkflowNodeDefinition,
  IWorkflowStageDefinition,
  IWorkflowTemplate,
  IWorkflowTemplatePayload,
  TApprovalQuorumMode,
  TApprovalResolverType,
  TApprovalSigningLevel,
  TApprovalStepActionType,
  TWorkflowEntityScope,
} from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import {
  formatVndAmount,
  getActionTypeLabel,
  getQuorumBadgeInfo,
  getSigningLevelLabel,
  getWorkflowErrorMessage,
  sortByNumber,
} from "./workflow-helpers";

interface DraftStage extends IWorkflowStageDefinition {
  localId: string;
  nodes: Array<IWorkflowNodeDefinition & { localNodeId: string }>;
}

function createDefaultNode(index: number): IWorkflowNodeDefinition & { localNodeId: string } {
  return {
    localNodeId: `node-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    key: `dept_node_${index}`,
    name: `Phòng ban thẩm định ${index}`,
    department_workspace_slug: "",
    department_label: "",
    action_type: "REVIEW_INITIAL",
    quorum_mode: "ANY_ONE",
    quorum_required: 1,
    is_advisory_only: false,
    is_mandatory_veto: true,
    signing_level: "L2_PDF_STAMP",
    resolver_type: "TARGET_WORKSPACE_ADMIN",
    min_amount: null,
  };
}

function createDefaultStage(seq: number): DraftStage {
  return {
    localId: `stage-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 6)}`,
    sequence_order: seq,
    name: seq === 1 ? "Thẩm định & Hội thiêm liên phòng" : "Phê duyệt chính thức",
    sla_hours: 24,
    min_amount: null,
    require_executive: false,
    nodes: [createDefaultNode(1)],
  };
}

export function TemplateManager() {
  const {
    data: templates = [],
    isLoading,
    mutate: mutateTemplates,
  } = useSWR("WORKFLOW_TEMPLATES", () => workflowService.getTemplates());
  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());

  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [entityScope, setEntityScope] = useState<TWorkflowEntityScope>("ISSUE");
  const [isActive, setIsActive] = useState(true);
  const [stages, setStages] = useState<DraftStage[]>(() => [createDefaultStage(1)]);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const startCreateNew = () => {
    setEditingTemplateId(null);
    setCode("");
    setName("");
    setDescription("");
    setEntityScope("ISSUE");
    setIsActive(true);
    setStages([createDefaultStage(1), createDefaultStage(2)]);
    setErrorMessage("");
    setNotice("");
    setIsFormOpen(true);
  };

  const startEditTemplate = (tpl: IWorkflowTemplate) => {
    setEditingTemplateId(tpl.id);
    setCode(tpl.code);
    setName(tpl.name);
    setDescription(tpl.description);
    setEntityScope(tpl.entity_scope);
    setIsActive(tpl.is_active);
    setStages(
      sortByNumber(tpl.stages, (s) => s.sequence_order).map((st, sIdx) => ({
        localId: `edit-stage-${sIdx}-${st.sequence_order}`,
        sequence_order: st.sequence_order,
        name: st.name,
        sla_hours: st.sla_hours ?? 24,
        min_amount: st.min_amount ?? null,
        require_executive: Boolean(st.require_executive),
        nodes: st.nodes.map((nd, nIdx) => ({
          localNodeId: `edit-node-${sIdx}-${nIdx}-${nd.key}`,
          key: nd.key,
          name: nd.name,
          department_workspace_slug: nd.department_workspace_slug ?? "",
          department_label: nd.department_label ?? "",
          action_type: nd.action_type,
          quorum_mode: nd.quorum_mode,
          quorum_required: nd.quorum_required ?? 1,
          is_advisory_only: Boolean(nd.is_advisory_only),
          is_mandatory_veto: Boolean(nd.is_mandatory_veto),
          signing_level: nd.signing_level,
          resolver_type: nd.resolver_type,
          explicit_user_ids: nd.explicit_user_ids,
          min_amount: nd.min_amount ?? null,
        })),
      }))
    );
    setErrorMessage("");
    setNotice("");
    setIsFormOpen(true);
  };

  const addStage = () => {
    setStages((prev) => [...prev, createDefaultStage(prev.length + 1)]);
  };

  const removeStage = (localId: string) => {
    setStages((prev) =>
      prev
        .filter((s) => s.localId !== localId)
        .map((s, idx) => ({
          localId: s.localId,
          sequence_order: idx + 1,
          name: s.name,
          sla_hours: s.sla_hours,
          min_amount: s.min_amount,
          require_executive: s.require_executive,
          nodes: s.nodes,
        }))
    );
  };

  const updateStageField = <K extends keyof DraftStage>(localId: string, field: K, value: DraftStage[K]) => {
    setStages((prev) =>
      prev.map((st) => {
        if (st.localId !== localId) return st;
        return {
          ...st,
          [field]: value,
        };
      })
    );
  };

  const addNodeToStage = (stageLocalId: string) => {
    setStages((prev) =>
      prev.map((st) => {
        if (st.localId !== stageLocalId) return st;
        return {
          ...st,
          nodes: [...st.nodes, createDefaultNode(st.nodes.length + 1)],
        };
      })
    );
  };

  const removeNodeFromStage = (stageLocalId: string, localNodeId: string) => {
    setStages((prev) =>
      prev.map((st) => {
        if (st.localId !== stageLocalId || st.nodes.length <= 1) return st;
        return {
          ...st,
          nodes: st.nodes.filter((n) => n.localNodeId !== localNodeId),
        };
      })
    );
  };

  const updateNodeField = <K extends keyof IWorkflowNodeDefinition>(
    stageLocalId: string,
    localNodeId: string,
    field: K,
    value: IWorkflowNodeDefinition[K]
  ) => {
    setStages((prev) =>
      prev.map((st) => {
        if (st.localId !== stageLocalId) return st;
        return {
          ...st,
          nodes: st.nodes.map((nd) => {
            if (nd.localNodeId !== localNodeId) return nd;
            return {
              ...nd,
              [field]: value,
            };
          }),
        };
      })
    );
  };

  const handleSaveTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!code.trim() || !name.trim() || stages.length === 0 || isSaving) return;

    setIsSaving(true);
    setErrorMessage("");
    setNotice("");

    try {
      const payload: IWorkflowTemplatePayload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim(),
        entity_scope: entityScope,
        is_active: isActive,
        stages: stages.map((st, sIdx) => ({
          sequence_order: sIdx + 1,
          name: st.name.trim() || `Bước ${sIdx + 1}`,
          sla_hours: Number(st.sla_hours) || 24,
          min_amount: st.min_amount ? Number(st.min_amount) : null,
          require_executive: Boolean(st.require_executive),
          nodes: st.nodes.map((nd, nIdx) => ({
            key: nd.key.trim() || `stage_${sIdx + 1}_node_${nIdx + 1}`,
            name: nd.name.trim() || `Điểm duyệt ${nIdx + 1}`,
            department_workspace_slug: nd.department_workspace_slug || null,
            department_label: nd.department_label?.trim() || "",
            action_type: nd.action_type,
            quorum_mode: nd.quorum_mode,
            quorum_required: Number(nd.quorum_required) || 1,
            is_advisory_only: Boolean(nd.is_advisory_only),
            is_mandatory_veto: Boolean(nd.is_mandatory_veto),
            signing_level: nd.signing_level,
            resolver_type: nd.resolver_type,
            min_amount: nd.min_amount ? Number(nd.min_amount) : null,
          })),
        })),
      };

      if (editingTemplateId) {
        await workflowService.updateTemplate(editingTemplateId, payload);
        setNotice("Đã phát hành phiên bản mới của mẫu quy trình (các phiếu cũ đang chạy vẫn giữ nguyên phiên bản cũ).");
      } else {
        await workflowService.createTemplate(payload);
        setNotice("Đã tạo mẫu quy trình trình ký liên phòng ban mới.");
      }

      setIsFormOpen(false);
      await mutateTemplates();
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không lưu được mẫu quy trình."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-body-md-semibold text-primary">Danh mục Mẫu Quy trình Trình ký Liên Phòng Ban</h2>
          <p className="text-body-xs-regular text-tertiary">
            Thiết kế luồng DAG tuần tự kết hợp hội thiêm song song nhiều phòng ban, tự động định tuyến theo ngưỡng giá
            trị.
          </p>
        </div>
        <Button variant="primary" size="sm" stretch="auto" label="Tạo mẫu quy trình mới" onClick={startCreateNew} />
      </div>

      {notice && (
        <div
          role="status"
          className="border-success-primary/30 rounded-lg border bg-success-subtle px-4 py-3 text-body-xs-regular text-success-primary"
        >
          {notice}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="border-danger-primary/30 rounded-lg border bg-danger-subtle px-4 py-3 text-body-xs-regular text-danger-primary"
        >
          {errorMessage}
        </div>
      )}

      {isFormOpen && (
        <form
          onSubmit={(e) => void handleSaveTemplate(e)}
          className="space-y-5 rounded-xl border border-accent-strong/50 bg-surface-1 p-5"
        >
          <div className="flex items-center justify-between border-b border-subtle pb-3">
            <h3 className="text-body-md-semibold text-primary">
              {editingTemplateId ? "Cập nhật mẫu & Phát hành Version mới" : "Thiết kế Mẫu Quy trình Mới"}
            </h3>
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              stretch="auto"
              label="Đóng trình thiết kế"
              onClick={() => setIsFormOpen(false)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1 text-body-xs-medium text-secondary">
              <span>Mã quy trình (Code) *</span>
              <input
                type="text"
                required
                disabled={Boolean(editingTemplateId)}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="VD: TO_TRINH_MUA_SAM"
                className="font-mono h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary disabled:opacity-60"
              />
            </label>
            <label className="block space-y-1 text-body-xs-medium text-secondary">
              <span>Tên mẫu quy trình *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Tờ trình mua sắm thiết bị liên phòng"
                className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
              />
            </label>
            <label className="block space-y-1 text-body-xs-medium text-secondary">
              <span>Phạm vi áp dụng</span>
              <select
                value={entityScope}
                onChange={(e) => setEntityScope(e.target.value as TWorkflowEntityScope)}
                className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
              >
                <option value="ISSUE">Mục công việc (Work Item / Issue)</option>
                <option value="DNTT">Đề nghị thanh toán (ĐNTT)</option>
                <option value="PAGE">Tài liệu / Trang (Page)</option>
                <option value="STANDALONE">Tờ trình độc lập</option>
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <label className="block space-y-1 text-body-xs-medium text-secondary">
              <span>Mô tả quy trình</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả điều kiện áp dụng và các phòng ban tham gia..."
                className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
              />
            </label>
            <div className="flex items-center gap-2 pt-4">
              <span className="text-body-xs-medium text-secondary">Đang kích hoạt</span>
              <Switch size="sm" checked={isActive} onCheckedChange={setIsActive} aria-label="Đang kích hoạt" />
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-body-sm-semibold text-primary">
                <Layers className="size-4 text-accent-primary" aria-hidden="true" />
                <span>Cấu hình các Bước tuần tự & Phòng ban song song ({stages.length} bước)</span>
              </h4>
              <button
                type="button"
                onClick={addStage}
                className="inline-flex items-center gap-1 rounded-md border border-subtle bg-layer-1 px-2.5 py-1.5 text-caption-md-medium text-primary hover:bg-surface-2"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Thêm bước tuần tự</span>
              </button>
            </div>

            {stages.map((stage, sIdx) => (
              <div key={stage.localId} className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-body-xs-semibold text-accent-primary uppercase">Bước {sIdx + 1}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addNodeToStage(stage.localId)}
                      className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-1 px-2 py-1 text-caption-sm-medium text-primary hover:bg-layer-1"
                    >
                      <Plus className="size-3" aria-hidden="true" />
                      <span>Thêm phòng ban song song</span>
                    </button>
                    {stages.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeStage(stage.localId)}
                        className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-1 px-2 py-1 text-caption-sm-medium text-danger-primary hover:bg-danger-subtle"
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                        <span>Xóa bước</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block space-y-1 text-caption-md-medium text-secondary">
                    <span>Tên bước</span>
                    <input
                      type="text"
                      required
                      value={stage.name}
                      onChange={(e) => updateStageField(stage.localId, "name", e.target.value)}
                      className="h-8 w-full rounded border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                    />
                  </label>
                  <label className="block space-y-1 text-caption-md-medium text-secondary">
                    <span>SLA định mức (giờ)</span>
                    <input
                      type="number"
                      min="1"
                      value={stage.sla_hours ?? 24}
                      onChange={(e) => updateStageField(stage.localId, "sla_hours", Number(e.target.value))}
                      className="h-8 w-full rounded border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                    />
                  </label>
                  <label className="block space-y-1 text-caption-md-medium text-secondary">
                    <span>Ngưỡng tiền tối thiểu kích hoạt (VNĐ)</span>
                    <input
                      type="number"
                      min="0"
                      value={stage.min_amount ?? ""}
                      onChange={(e) =>
                        updateStageField(stage.localId, "min_amount", e.target.value ? Number(e.target.value) : null)
                      }
                      placeholder="Áp dụng mọi mệnh giá"
                      className="h-8 w-full rounded border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                    />
                  </label>
                </div>

                <div className="space-y-2.5">
                  {stage.nodes.map((node) => (
                    <div
                      key={node.localNodeId}
                      className="space-y-2.5 rounded-lg border border-subtle bg-surface-1 p-3"
                    >
                      <div className="grid gap-2.5 sm:grid-cols-4">
                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Tên vai trò / nút duyệt</span>
                          <input
                            type="text"
                            required
                            value={node.name}
                            onChange={(e) => updateNodeField(stage.localId, node.localNodeId, "name", e.target.value)}
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          />
                        </label>
                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Workspace Phòng ban</span>
                          <select
                            value={node.department_workspace_slug ?? ""}
                            onChange={(e) =>
                              updateNodeField(
                                stage.localId,
                                node.localNodeId,
                                "department_workspace_slug",
                                e.target.value
                              )
                            }
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          >
                            <option value="">Theo phòng ban người trình / Nhãn tùy chỉnh</option>
                            {(directory?.workspaces ?? []).map((ws) => (
                              <option key={ws.id} value={ws.slug}>
                                {ws.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Nhãn phòng ban hiển thị</span>
                          <input
                            type="text"
                            value={node.department_label ?? ""}
                            onChange={(e) =>
                              updateNodeField(stage.localId, node.localNodeId, "department_label", e.target.value)
                            }
                            placeholder="VD: Phòng Tài chính Kế toán"
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          />
                        </label>
                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Loại thao tác ký</span>
                          <select
                            value={node.action_type}
                            onChange={(e) =>
                              updateNodeField(
                                stage.localId,
                                node.localNodeId,
                                "action_type",
                                e.target.value as TApprovalStepActionType
                              )
                            }
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          >
                            <option value="REVIEW_INITIAL">Ký nháy xác nhận</option>
                            <option value="CO_SIGN_ADVISORY">Hội thiêm / Cho ý kiến lưu ý</option>
                            <option value="FINAL_APPROVE">Ký duyệt chính thức</option>
                            <option value="CLERICAL_SEAL">Cấp số & Ban hành</option>
                          </select>
                        </label>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-4">
                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Cơ chế Quorum</span>
                          <select
                            value={node.quorum_mode}
                            onChange={(e) =>
                              updateNodeField(
                                stage.localId,
                                node.localNodeId,
                                "quorum_mode",
                                e.target.value as TApprovalQuorumMode
                              )
                            }
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          >
                            <option value="ANY_ONE">1 người đại diện</option>
                            <option value="ALL">Tất cả cùng duyệt</option>
                            <option value="MAJORITY">Đa số (&gt;50%)</option>
                            <option value="COUNT">Số lượng cụ thể</option>
                          </select>
                        </label>

                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Cơ chế định tuyến nhân sự</span>
                          <select
                            value={node.resolver_type}
                            onChange={(e) =>
                              updateNodeField(
                                stage.localId,
                                node.localNodeId,
                                "resolver_type",
                                e.target.value as TApprovalResolverType
                              )
                            }
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          >
                            <option value="ORIGIN_WORKSPACE_ADMIN">Trưởng phòng khởi tạo (Origin Admin)</option>
                            <option value="TARGET_WORKSPACE_ADMIN">Trưởng phòng đích (Target Admin)</option>
                            <option value="TARGET_WORKSPACE_MEMBER">Chuyên viên phòng đích</option>
                            <option value="PROJECT_LEAD">Quản trị dự án (Project Lead)</option>
                            <option value="EXPLICIT_USERS">Chỉ định nhân sự cụ thể</option>
                          </select>
                        </label>

                        <label className="block space-y-1 text-caption-sm-medium text-secondary">
                          <span>Cấp độ chữ ký</span>
                          <select
                            value={node.signing_level}
                            onChange={(e) =>
                              updateNodeField(
                                stage.localId,
                                node.localNodeId,
                                "signing_level",
                                e.target.value as TApprovalSigningLevel
                              )
                            }
                            className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary"
                          >
                            <option value="L1_INTERNAL">Mức 1 · Nội bộ</option>
                            <option value="L2_PDF_STAMP">Mức 2 · Đóng dấu PDF/A4</option>
                            <option value="L3_CA_DIGITAL">Mức 3 · Chữ ký số CA</option>
                          </select>
                        </label>

                        <div className="flex flex-wrap items-end justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 text-caption-sm-regular text-secondary">
                            <input
                              type="checkbox"
                              checked={Boolean(node.is_advisory_only)}
                              onChange={(e) =>
                                updateNodeField(stage.localId, node.localNodeId, "is_advisory_only", e.target.checked)
                              }
                            />
                            <span>Tham mưu</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-caption-sm-regular text-secondary">
                            <input
                              type="checkbox"
                              checked={Boolean(node.is_mandatory_veto)}
                              onChange={(e) =>
                                updateNodeField(stage.localId, node.localNodeId, "is_mandatory_veto", e.target.checked)
                              }
                            />
                            <span>Có quyền Veto</span>
                          </label>
                          {stage.nodes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeNodeFromStage(stage.localId, node.localNodeId)}
                              className="text-caption-sm-medium text-danger-primary hover:underline"
                            >
                              Xóa nút
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-subtle pt-3">
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              stretch="auto"
              label="Hủy"
              onClick={() => setIsFormOpen(false)}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              stretch="auto"
              label={isSaving ? "Đang lưu..." : editingTemplateId ? "Lưu & Phát hành Version mới" : "Tạo mẫu quy trình"}
              disabled={isSaving || !code.trim() || !name.trim()}
            />
          </div>
        </form>
      )}

      {isLoading ? (
        <p className="py-8 text-center text-body-sm-regular text-secondary">Đang tải danh sách mẫu quy trình...</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {templates.map((tpl) => (
            <article key={tpl.id} className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono rounded bg-layer-1 px-2 py-0.5 text-caption-sm-medium text-secondary">
                      {tpl.code}
                    </span>
                    <span className="rounded bg-accent-subtle px-2 py-0.5 text-caption-sm-medium text-accent-primary">
                      Phiên bản v{tpl.latest_version_number}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-caption-sm-medium ${
                        tpl.is_active ? "bg-success-subtle text-success-primary" : "bg-layer-1 text-tertiary"
                      }`}
                    >
                      {tpl.is_active ? "Đang hoạt động" : "Tạm ngưng"}
                    </span>
                  </div>
                  <h3 className="text-body-md-semibold text-primary">{tpl.name}</h3>
                  {tpl.description && <p className="text-body-xs-regular text-secondary">{tpl.description}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => startEditTemplate(tpl)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-subtle bg-surface-2 px-2.5 py-1.5 text-caption-md-medium text-primary hover:bg-layer-1"
                >
                  <Edit3 className="size-3.5" aria-hidden="true" />
                  <span>Cấu hình</span>
                </button>
              </div>

              <div className="space-y-2 pt-1">
                {sortByNumber(tpl.stages, (s) => s.sequence_order).map((stage) => (
                  <div
                    key={`${tpl.id}-s-${stage.sequence_order}`}
                    className="rounded-lg border border-subtle bg-surface-2 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-caption-md-semibold text-primary">
                        Bước {stage.sequence_order}: {stage.name}
                      </span>
                      <div className="flex items-center gap-2 text-caption-sm-regular text-tertiary">
                        {stage.min_amount ? <span>Từ {formatVndAmount(stage.min_amount)}</span> : null}
                        {stage.sla_hours ? <span>SLA {stage.sla_hours}h</span> : null}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {stage.nodes.map((node) => {
                        const quorum = getQuorumBadgeInfo(
                          node.quorum_mode,
                          node.quorum_required,
                          node.is_advisory_only,
                          node.is_mandatory_veto
                        );
                        return (
                          <span
                            key={node.key}
                            className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-1 px-2 py-1 text-caption-sm-regular text-secondary"
                            title={getSigningLevelLabel(node.signing_level)}
                          >
                            <Building2 className="size-3 text-accent-primary" aria-hidden="true" />
                            <strong className="text-primary">
                              {node.department_label || node.department_workspace_slug || node.name}
                            </strong>
                            <span>· {getActionTypeLabel(node.action_type)}</span>
                            <span className="text-tertiary">({quorum.label})</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
