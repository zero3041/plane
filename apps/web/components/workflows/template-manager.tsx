/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import useSWR from "swr";
import { ArrowLeft, ChevronRight, FileStack, Plus, Search } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { Switch } from "@makeplane/propel/components/switch";
import type {
  IWorkflowNodeDefinition,
  IWorkflowTemplate,
  IWorkflowTemplatePayload,
  TWorkflowEntityScope,
} from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import { filterWorkflowTemplates } from "./template-library";
import type { TemplateStatusFilter } from "./template-library";
// oxlint-disable-next-line import/no-unassigned-import -- Load the styles scoped to the template catalogue.
import "./template-manager.css";
import { TemplateStageEditor } from "./template-stage-editor";
import type { DraftStage } from "./template-stage-editor";
import { TemplateWorkflowPreview, WorkflowTemplateStatus, workflowScopeLabels } from "./template-workflow-preview";
import { getWorkflowErrorMessage, sortByNumber } from "./workflow-helpers";

function createDefaultNode(index: number): IWorkflowNodeDefinition & { localNodeId: string } {
  const localNodeId = `node-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 10)}`;
  return {
    localNodeId,
    key: localNodeId.replaceAll("-", "_"),
    name: `Phòng ban thẩm định ${index}`,
    department_workspace_slug: "",
    department_label: "",
    action_type: "REVIEW_INITIAL",
    quorum_mode: "ANY_ONE",
    quorum_required: 1,
    is_advisory_only: false,
    is_mandatory_veto: true,
    is_locked_governance: false,
    signing_level: "L2_PDF_STAMP",
    resolver_type: "TARGET_WORKSPACE_ADMIN",
    min_amount: null,
  };
}

function createDefaultStage(seq: number): DraftStage {
  return {
    localId: `stage-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 6)}`,
    sequence_order: seq,
    name: seq === 1 ? "Thẩm định và lấy ý kiến liên phòng ban" : "Phê duyệt chính thức",
    sla_hours: 24,
    min_amount: null,
    require_executive: false,
    nodes: [createDefaultNode(1)],
  };
}

function isInvalidAmount(amount: number | null | undefined): boolean {
  return amount != null && (!Number.isInteger(amount) || amount < 0);
}

export function TemplateManager() {
  const {
    data: templates = [],
    isLoading,
    error: templatesError,
    mutate: mutateTemplates,
  } = useSWR("WORKFLOW_TEMPLATES", () => workflowService.getTemplates());
  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<TemplateStatusFilter>("all");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [activeStageId, setActiveStageId] = useState<string | null>(null);
  const editorHeadingRef = useRef<HTMLHeadingElement>(null);
  const catalogueHeadingRef = useRef<HTMLHeadingElement>(null);
  const hasOpenedEditor = useRef(false);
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

  const visibleTemplates = filterWorkflowTemplates(templates, query, statusFilter);
  const selectedTemplate = visibleTemplates.find(({ id }) => id === selectedTemplateId) ?? visibleTemplates[0];
  const activeStage = stages.find(({ localId }) => localId === activeStageId) ?? stages[0];
  const activeStageIndex = activeStage ? stages.indexOf(activeStage) : -1;

  useEffect(() => {
    if (isFormOpen) {
      hasOpenedEditor.current = true;
      editorHeadingRef.current?.focus();
    } else if (hasOpenedEditor.current) {
      catalogueHeadingRef.current?.focus();
    }
  }, [isFormOpen]);

  const startCreateNew = () => {
    setEditingTemplateId(null);
    setCode("");
    setName("");
    setDescription("");
    setEntityScope("ISSUE");
    setIsActive(true);
    setStages([createDefaultStage(1), createDefaultStage(2)]);
    setActiveStageId(null);
    setErrorMessage("");
    setNotice("");
    setIsFormOpen(true);
  };

  const startEditTemplate = (tpl: IWorkflowTemplate) => {
    setSelectedTemplateId(tpl.id);
    setEditingTemplateId(tpl.id);
    setActiveStageId(null);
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
          is_locked_governance: Boolean(nd.is_locked_governance),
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
    const stage = createDefaultStage(stages.length + 1);
    setStages((prev) => [...prev, stage]);
    setActiveStageId(stage.localId);
    setErrorMessage("");
  };

  const removeStage = (localId: string) => {
    const index = stages.findIndex((stage) => stage.localId === localId);
    const nextStages = stages.filter((stage) => stage.localId !== localId);
    setStages(nextStages);
    setActiveStageId(nextStages[Math.min(index, nextStages.length - 1)]?.localId ?? null);
    setErrorMessage("");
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
    if (isSaving) return;
    if (!code.trim() || !name.trim()) {
      setErrorMessage("Vui lòng nhập tên và mã mẫu quy trình.");
      return;
    }
    if (!stages.length) {
      setErrorMessage("Thêm ít nhất một bước duyệt trước khi lưu.");
      return;
    }
    const invalidAmountIndex = stages.findIndex(
      (stage) => isInvalidAmount(stage.min_amount) || stage.nodes.some((node) => isInvalidAmount(node.min_amount))
    );
    if (invalidAmountIndex >= 0) {
      setActiveStageId(stages[invalidAmountIndex].localId);
      setErrorMessage(`Số tiền áp dụng tại bước ${invalidAmountIndex + 1} phải là số nguyên không âm.`);
      return;
    }
    const invalidStageIndex = stages.findIndex(
      (stage) =>
        !stage.name.trim() ||
        !Number.isInteger(stage.sla_hours ?? 24) ||
        (stage.sla_hours ?? 24) < 1 ||
        stage.nodes.some(
          (node) =>
            !node.name.trim() ||
            (node.quorum_mode === "COUNT" &&
              (!Number.isInteger(node.quorum_required ?? 1) || (node.quorum_required ?? 1) < 1))
        )
    );
    if (invalidStageIndex >= 0) {
      setActiveStageId(stages[invalidStageIndex].localId);
      setErrorMessage(`Kiểm tra tên vai trò, thời hạn và các giá trị số ở bước ${invalidStageIndex + 1}.`);
      return;
    }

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
            is_locked_governance: Boolean(nd.is_locked_governance),
            signing_level: nd.signing_level,
            resolver_type: nd.resolver_type,
            explicit_user_ids: nd.explicit_user_ids,
            min_amount: nd.min_amount ? Number(nd.min_amount) : null,
          })),
        })),
      };

      const previousVersion = templates.find(({ id }) => id === editingTemplateId)?.latest_version_number;
      const savedTemplate = editingTemplateId
        ? await workflowService.updateTemplate(editingTemplateId, payload)
        : await workflowService.createTemplate(payload);

      if (!editingTemplateId) setNotice("Đã tạo mẫu quy trình.");
      else if (previousVersion !== undefined && savedTemplate.latest_version_number > previousVersion) {
        setNotice(`Đã phát hành phiên bản ${savedTemplate.latest_version_number}.`);
      } else setNotice("Đã lưu thông tin mẫu quy trình.");

      setQuery("");
      setStatusFilter("all");
      setSelectedTemplateId(savedTemplate.id);
      await mutateTemplates(
        (current = []) =>
          current.some(({ id }) => id === savedTemplate.id)
            ? current.map((template) => (template.id === savedTemplate.id ? savedTemplate : template))
            : [...current, savedTemplate],
        { revalidate: false }
      );
      setIsFormOpen(false);
      void mutateTemplates();
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không lưu được mẫu quy trình."));
    } finally {
      setIsSaving(false);
    }
  };

  if (isFormOpen) {
    return (
      <form
        onSubmit={(event) => void handleSaveTemplate(event)}
        className="template-manager space-y-4"
        aria-busy={isSaving}
      >
        <button
          type="button"
          onClick={() => setIsFormOpen(false)}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded px-1 py-1 text-body-xs-medium text-secondary hover:text-primary"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Danh sách mẫu
        </button>
        <div>
          <h2 ref={editorHeadingRef} tabIndex={-1} className="text-h5-semibold text-primary">
            {editingTemplateId ? "Chỉnh sửa mẫu quy trình" : "Tạo mẫu quy trình"}
          </h2>
          {editingTemplateId && <p className="mt-1 text-body-xs-regular text-secondary">{name}</p>}
        </div>

        <details
          open={!editingTemplateId}
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
          className="group min-w-0 rounded-lg border border-subtle"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-3 text-body-sm-semibold text-primary sm:px-4">
            <ChevronRight className="size-4 shrink-0 text-tertiary group-open:rotate-90" aria-hidden="true" />
            Thông tin mẫu
          </summary>
          <div className="grid gap-3 border-t border-subtle p-3 sm:grid-cols-2 sm:px-4">
            <label className="grid gap-1 text-body-xs-medium text-secondary">
              Tên mẫu{" "}
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="approval-desk-control"
              />
            </label>
            <label className="grid gap-1 text-body-xs-medium text-secondary">
              Mã mẫu
              <input
                required
                disabled={Boolean(editingTemplateId)}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="VD: TO_TRINH_MUA_SAM"
                className="approval-desk-control font-mono disabled:opacity-65"
              />
            </label>
            <label className="grid gap-1 text-body-xs-medium text-secondary">
              Phạm vi áp dụng
              <select
                value={entityScope}
                onChange={(event) => setEntityScope(event.target.value as TWorkflowEntityScope)}
                className="approval-desk-control"
              >
                {Object.entries(workflowScopeLabels).map(([scope, label]) => (
                  <option key={scope} value={scope}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2 self-end py-2 text-body-xs-medium text-secondary">
              <Switch size="sm" checked={isActive} onCheckedChange={setIsActive} aria-label="Cho phép sử dụng mẫu" />
              <span>Cho phép sử dụng mẫu</span>
            </div>
            <label className="grid gap-1 text-body-xs-medium text-secondary sm:col-span-2">
              Mô tả
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="approval-desk-control"
              />
            </label>
          </div>
        </details>

        <section aria-labelledby="template-stages-title" className="overflow-hidden rounded-lg border border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-3 py-3 sm:px-4">
            <div>
              <h3 id="template-stages-title" className="text-body-sm-semibold text-primary">
                Luồng duyệt · {stages.length} bước
              </h3>
              <p className="mt-1 text-caption-md-regular text-secondary">Các bước chạy theo thứ tự.</p>
            </div>
            <button type="button" onClick={addStage} className="approval-desk-control inline-flex items-center gap-1.5">
              <Plus className="size-4" aria-hidden="true" />
              Thêm bước
            </button>
          </div>
          {activeStage ? (
            <div className="template-stage-layout">
              <ol aria-label="Các bước duyệt" className="divide-y divide-subtle border-b border-subtle bg-surface-2">
                {stages.map((stage, index) => (
                  <li key={stage.localId}>
                    <button
                      type="button"
                      aria-pressed={stage.localId === activeStage.localId}
                      onClick={() => setActiveStageId(stage.localId)}
                      className="template-row flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-layer-1"
                    >
                      <span className="template-step-number shrink-0">{index + 1}</span>
                      <span className="min-w-0 flex-1 text-body-xs-medium break-words text-primary">
                        {stage.name || `Bước ${index + 1}`}
                      </span>
                      <ChevronRight className="size-3.5 shrink-0 text-tertiary" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
              <div className="min-w-0 p-3 sm:p-4">
                <TemplateStageEditor
                  key={activeStage.localId}
                  stage={activeStage}
                  index={activeStageIndex}
                  workspaces={directory?.workspaces ?? []}
                  users={directory?.users ?? []}
                  onUpdateStage={(field, value) => updateStageField(activeStage.localId, field, value)}
                  onUpdateNode={(localNodeId, field, value) =>
                    updateNodeField(activeStage.localId, localNodeId, field, value)
                  }
                  onAddNode={() => addNodeToStage(activeStage.localId)}
                  onRemoveNode={(localNodeId) => removeNodeFromStage(activeStage.localId, localNodeId)}
                  onRemoveStage={stages.length > 1 ? () => removeStage(activeStage.localId) : undefined}
                />
              </div>
            </div>
          ) : (
            <p className="p-4 text-body-xs-regular text-secondary">Thêm một bước để bắt đầu cấu hình luồng duyệt.</p>
          )}
        </section>

        <div className="template-edit-footer space-y-2 border-t border-subtle pt-3 pb-2">
          {errorMessage && (
            <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-body-xs-medium text-danger-primary">
              {errorMessage}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              stretch="auto"
              label="Hủy"
              disabled={isSaving}
              onClick={() => setIsFormOpen(false)}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              stretch="auto"
              label={isSaving ? "Đang lưu…" : editingTemplateId ? "Lưu thay đổi" : "Tạo mẫu quy trình"}
              disabled={isSaving}
            />
          </div>
        </div>
      </form>
    );
  }

  return (
    <div className="template-manager space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={catalogueHeadingRef} tabIndex={-1} className="flex items-center gap-2 text-h5-semibold text-primary">
          <FileStack className="size-5 text-accent-primary" aria-hidden="true" />
          Mẫu quy trình
        </h2>
        <Button variant="primary" size="sm" stretch="auto" label="Tạo mẫu" onClick={startCreateNew} />
      </header>

      {notice && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-body-xs-regular text-success-primary">
          {notice}
        </p>
      )}

      <section aria-label="Danh mục mẫu" className="overflow-hidden rounded-lg border border-subtle">
        <div className="flex flex-wrap items-center gap-2 border-b border-subtle px-3 py-3 sm:px-4">
          <label className="relative min-w-40 flex-1">
            <span className="sr-only">Tìm mẫu</span>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tertiary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo tên hoặc mã mẫu"
              className="approval-desk-control approval-desk-search w-full"
            />
          </label>
          <select
            aria-label="Lọc theo trạng thái mẫu"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as TemplateStatusFilter)}
            className="approval-desk-control"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="active">Đang dùng</option>
            <option value="inactive">Tạm ngưng</option>
          </select>
          {!isLoading && !templatesError && (
            <span role="status" className="text-caption-md-regular text-secondary tabular-nums">
              {visibleTemplates.length} mẫu
            </span>
          )}
        </div>

        {isLoading ? (
          <p role="status" className="approval-inbox-empty text-body-xs-regular text-secondary">
            Đang tải danh sách mẫu…
          </p>
        ) : templatesError && !templates.length ? (
          <div role="alert" className="approval-inbox-empty">
            <p className="text-body-sm-semibold text-danger-primary">Không tải được danh sách mẫu.</p>
            <button type="button" onClick={() => void mutateTemplates()} className="approval-desk-control">
              Thử tải lại
            </button>
          </div>
        ) : !selectedTemplate ? (
          <div className="approval-inbox-empty">
            <p className="text-body-sm-semibold text-primary">
              {templates.length ? "Không có mẫu phù hợp." : "Chưa có mẫu quy trình."}
            </p>
            {templates.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("all");
                }}
                className="approval-desk-control"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="template-library-grid">
            <ul aria-label="Danh sách mẫu quy trình" className="template-catalogue-list divide-y divide-subtle">
              {visibleTemplates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    aria-pressed={selectedTemplate.id === template.id}
                    onClick={() => setSelectedTemplateId(template.id)}
                    className="template-row flex w-full items-start gap-2 px-3 py-3 text-left hover:bg-layer-1 sm:px-4"
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block text-body-sm-semibold break-words text-primary">{template.name}</span>
                      <span className="font-mono block text-caption-sm-regular break-all text-tertiary">
                        {template.code}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-md-regular text-secondary">
                        <span>{template.stages.length} bước</span>
                        <WorkflowTemplateStatus isActive={template.is_active} />
                      </span>
                    </span>
                    <ChevronRight className="mt-1 size-4 shrink-0 text-tertiary" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <TemplateWorkflowPreview
              key={selectedTemplate.id}
              template={selectedTemplate}
              workspaces={directory?.workspaces ?? []}
              onEdit={() => startEditTemplate(selectedTemplate)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
