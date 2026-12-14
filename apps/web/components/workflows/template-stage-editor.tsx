/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { ChevronDown, Plus, Trash2 } from "lucide-react";
import type {
  IApprovalUserSummary,
  IApprovalWorkspaceSummary,
  IWorkflowNodeDefinition,
  IWorkflowStageDefinition,
  TApprovalQuorumMode,
  TApprovalResolverType,
  TApprovalSigningLevel,
  TApprovalStepActionType,
} from "@plane/types";
import { getActionTypeLabel, getResolverTypeLabel, getSigningLevelLabel } from "./workflow-helpers";

type DraftNode = IWorkflowNodeDefinition & { localNodeId: string };

export interface DraftStage extends IWorkflowStageDefinition {
  localId: string;
  nodes: DraftNode[];
}

type UpdateNode = <K extends keyof IWorkflowNodeDefinition>(
  localNodeId: string,
  field: K,
  value: IWorkflowNodeDefinition[K]
) => void;

interface TemplateStageEditorProps {
  stage: DraftStage;
  index: number;
  workspaces: IApprovalWorkspaceSummary[];
  users: IApprovalUserSummary[];
  onUpdateStage: <K extends keyof DraftStage>(field: K, value: DraftStage[K]) => void;
  onUpdateNode: UpdateNode;
  onAddNode: () => void;
  onRemoveNode: (localNodeId: string) => void;
  onRemoveStage?: () => void;
}

const fieldLabel = "block min-w-0 space-y-1.5 text-caption-md-medium text-secondary";
const fieldControl =
  "h-9 w-full min-w-0 rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none";
const detailSummary =
  "flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-caption-md-medium text-secondary group-open:text-primary hover:bg-layer-1 [&::-webkit-details-marker]:hidden";

const actionTypes: TApprovalStepActionType[] = ["REVIEW_INITIAL", "CO_SIGN_ADVISORY", "FINAL_APPROVE", "CLERICAL_SEAL"];
const resolverTypes: TApprovalResolverType[] = [
  "DIRECT_MANAGER",
  "ORIGIN_WORKSPACE_ADMIN",
  "TARGET_WORKSPACE_ADMIN",
  "TARGET_WORKSPACE_MEMBER",
  "PROJECT_LEAD",
  "EXPLICIT_USERS",
];
const signingLevels: TApprovalSigningLevel[] = ["L1_INTERNAL", "L2_PDF_STAMP", "L3_CA_DIGITAL"];

interface ParticipantEditorProps {
  node: DraftNode;
  workspaces: IApprovalWorkspaceSummary[];
  users: IApprovalUserSummary[];
  onUpdateNode: UpdateNode;
  onRemove?: () => void;
}

function ParticipantEditor({ node, workspaces, users, onUpdateNode, onRemove }: ParticipantEditorProps) {
  const set = <K extends keyof IWorkflowNodeDefinition>(field: K, value: IWorkflowNodeDefinition[K]) => {
    onUpdateNode(node.localNodeId, field, value);
  };
  const currentWorkspaceSlug = node.department_workspace_slug ?? "";
  const missingWorkspace =
    currentWorkspaceSlug && !workspaces.some((workspace) => workspace.slug === currentWorkspaceSlug);
  const selectedUserIds = node.explicit_user_ids ?? [];
  const missingUsers = selectedUserIds.filter((userId) => !users.some((user) => user.id === userId));

  return (
    <fieldset
      aria-label={node.name || "Vai trò xử lý"}
      className="min-w-0 rounded-lg border border-subtle bg-surface-1 p-3"
    >
      <div className="grid gap-3 lg:grid-cols-3">
        <label className={fieldLabel}>
          <span>Vai trò</span>
          <input
            type="text"
            required
            value={node.name}
            onChange={(event) => set("name", event.target.value)}
            className={fieldControl}
          />
        </label>
        <label className={fieldLabel}>
          <span>Phòng ban</span>
          <select
            value={currentWorkspaceSlug}
            onChange={(event) => set("department_workspace_slug", event.target.value)}
            className={fieldControl}
          >
            <option value="">Theo đơn vị người trình hoặc nhãn riêng</option>
            {missingWorkspace && <option value={currentWorkspaceSlug}>{currentWorkspaceSlug}</option>}
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.slug}>
                {workspace.name}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldLabel}>
          <span>Việc cần làm</span>
          <select
            value={node.action_type}
            onChange={(event) => set("action_type", event.target.value as TApprovalStepActionType)}
            className={fieldControl}
          >
            {actionTypes.map((action) => (
              <option key={action} value={action}>
                {getActionTypeLabel(action)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-2 flex flex-wrap items-start gap-x-2">
        <details
          className="group min-w-0 flex-1"
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
        >
          <summary className={detailSummary}>
            <ChevronDown size={14} aria-hidden="true" className="-rotate-90 transition-transform group-open:rotate-0" />
            Cài đặt vai trò
          </summary>
          <div className="mt-2 space-y-3 border-t border-subtle pt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={fieldLabel}>
                <span>Cách chọn người xử lý</span>
                <select
                  value={node.resolver_type}
                  onChange={(event) => set("resolver_type", event.target.value as TApprovalResolverType)}
                  className={fieldControl}
                >
                  {resolverTypes.map((resolver) => (
                    <option key={resolver} value={resolver}>
                      {getResolverTypeLabel(resolver)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={fieldLabel}>
                <span>Cấp độ chữ ký</span>
                <select
                  value={node.signing_level}
                  onChange={(event) => set("signing_level", event.target.value as TApprovalSigningLevel)}
                  className={fieldControl}
                >
                  {signingLevels.map((level) => (
                    <option key={level} value={level}>
                      {getSigningLevelLabel(level)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {(node.resolver_type === "EXPLICIT_USERS" || selectedUserIds.length > 0) && (
              <label className={fieldLabel}>
                <span>Người xử lý chỉ định</span>
                <select
                  multiple
                  value={selectedUserIds}
                  onChange={(event) =>
                    set(
                      "explicit_user_ids",
                      Array.from(event.target.selectedOptions, ({ value }) => value)
                    )
                  }
                  className={`${fieldControl} h-auto min-h-20 py-1.5`}
                >
                  {missingUsers.map((userId) => (
                    <option key={userId} value={userId}>
                      Ngoài danh bạ · {userId}
                    </option>
                  ))}
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.display_name || user.email}
                      {user.department_name ? ` · ${user.department_name}` : ""}
                    </option>
                  ))}
                </select>
                <span className="block text-caption-sm-regular text-tertiary">
                  Hệ thống ưu tiên người được chỉ định. Giữ Ctrl hoặc ⌘ để chọn nhiều người trên máy tính.
                </span>
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={fieldLabel}>
                <span>Điều kiện duyệt</span>
                <select
                  value={node.quorum_mode}
                  onChange={(event) => set("quorum_mode", event.target.value as TApprovalQuorumMode)}
                  className={fieldControl}
                >
                  <option value="ANY_ONE">Một người đại diện</option>
                  <option value="ALL">Tất cả cùng duyệt</option>
                  <option value="MAJORITY">Quá nửa số người</option>
                  <option value="COUNT">Đủ số người quy định</option>
                </select>
              </label>
              {node.quorum_mode === "COUNT" && (
                <label className={fieldLabel}>
                  <span>Số người cần duyệt</span>
                  <input
                    type="number"
                    min="1"
                    value={node.quorum_required ?? ""}
                    onChange={(event) =>
                      set("quorum_required", event.target.value ? Number(event.target.value) : undefined)
                    }
                    placeholder="1"
                    className={fieldControl}
                  />
                </label>
              )}
              <label className={fieldLabel}>
                <span>Nhãn phòng ban hiển thị</span>
                <input
                  type="text"
                  maxLength={120}
                  value={node.department_label ?? ""}
                  onChange={(event) => set("department_label", event.target.value)}
                  className={fieldControl}
                />
              </label>
              <label className={fieldLabel}>
                <span>Áp dụng từ số tiền (₫)</span>
                <input
                  type="number"
                  min="0"
                  value={node.min_amount ?? ""}
                  onChange={(event) => set("min_amount", event.target.value ? Number(event.target.value) : null)}
                  placeholder="Mọi giá trị"
                  className={fieldControl}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-caption-md-regular text-secondary">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={Boolean(node.is_advisory_only)}
                  onChange={(event) => set("is_advisory_only", event.target.checked)}
                />
                Chỉ tham mưu
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={Boolean(node.is_mandatory_veto)}
                  onChange={(event) => set("is_mandatory_veto", event.target.checked)}
                />
                Có quyền phủ quyết
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={Boolean(node.is_locked_governance)}
                  onChange={(event) => set("is_locked_governance", event.target.checked)}
                />
                Khóa theo quy chế
              </label>
            </div>
          </div>
        </details>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-caption-md-medium text-danger-primary hover:bg-danger-subtle"
          >
            <Trash2 size={14} aria-hidden="true" />
            Xóa vai trò
          </button>
        )}
      </div>
    </fieldset>
  );
}

export function TemplateStageEditor({
  stage,
  index,
  workspaces,
  users,
  onUpdateStage,
  onUpdateNode,
  onAddNode,
  onRemoveNode,
  onRemoveStage,
}: TemplateStageEditorProps) {
  return (
    <section aria-label={`Bước ${index + 1}`} className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body-sm-semibold text-primary">Bước {index + 1}</h4>
        {onRemoveStage && (
          <button
            type="button"
            onClick={onRemoveStage}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-caption-md-medium text-danger-primary hover:bg-danger-subtle"
          >
            <Trash2 size={14} aria-hidden="true" />
            Xóa bước
          </button>
        )}
      </header>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)]">
        <label className={fieldLabel}>
          <span>Tên bước</span>
          <input
            type="text"
            required
            value={stage.name}
            onChange={(event) => onUpdateStage("name", event.target.value)}
            className={fieldControl}
          />
        </label>
        <label className={fieldLabel}>
          <span>Thời hạn (giờ)</span>
          <input
            type="number"
            min="1"
            value={stage.sla_hours ?? ""}
            onChange={(event) =>
              onUpdateStage("sla_hours", event.target.value ? Number(event.target.value) : undefined)
            }
            placeholder="24"
            className={fieldControl}
          />
        </label>
      </div>
      <details
        className="group"
        onInvalid={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary className={detailSummary}>
          <ChevronDown size={14} aria-hidden="true" className="-rotate-90 transition-transform group-open:rotate-0" />
          Điều kiện áp dụng bước
        </summary>
        <div className="mt-2 grid gap-3 border-t border-subtle pt-3 sm:grid-cols-2">
          <label className={fieldLabel}>
            <span>Áp dụng từ số tiền (₫)</span>
            <input
              type="number"
              min="0"
              value={stage.min_amount ?? ""}
              onChange={(event) => onUpdateStage("min_amount", event.target.value ? Number(event.target.value) : null)}
              placeholder="Mọi giá trị"
              className={fieldControl}
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-caption-md-regular text-secondary">
            <input
              type="checkbox"
              checked={Boolean(stage.require_executive)}
              onChange={(event) => onUpdateStage("require_executive", event.target.checked)}
            />
            Chỉ áp dụng khi cần Ban Giám đốc duyệt
          </label>
        </div>
      </details>
      <div className="space-y-3 border-t border-subtle pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-body-xs-semibold text-primary">Vai trò xử lý</h5>
            {stage.nodes.length > 1 && (
              <p className="text-caption-md-regular text-tertiary">Các vai trò trong cùng bước xử lý song song.</p>
            )}
          </div>
          <button
            type="button"
            onClick={onAddNode}
            className="inline-flex items-center gap-1.5 rounded-md border border-subtle px-2.5 py-1.5 text-caption-md-medium text-primary hover:bg-layer-1"
          >
            <Plus size={14} aria-hidden="true" />
            Thêm vai trò
          </button>
        </div>
        {stage.nodes.map((node) => (
          <ParticipantEditor
            key={node.localNodeId}
            node={node}
            workspaces={workspaces}
            users={users}
            onUpdateNode={onUpdateNode}
            onRemove={stage.nodes.length > 1 ? () => onRemoveNode(node.localNodeId) : undefined}
          />
        ))}
      </div>
    </section>
  );
}
