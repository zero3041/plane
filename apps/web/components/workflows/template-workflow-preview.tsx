/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Clock3, Pencil, ShieldCheck } from "lucide-react";
import type { IApprovalWorkspaceSummary, IWorkflowTemplate, TWorkflowEntityScope } from "@plane/types";
import {
  formatVndAmount,
  getActionTypeLabel,
  getQuorumShortLabel,
  getResolverTypeLabel,
  getSigningLevelLabel,
  sortByNumber,
} from "./workflow-helpers";

export const workflowScopeLabels: Record<TWorkflowEntityScope, string> = {
  ISSUE: "Công việc",
  DNTT: "Đề nghị thanh toán",
  PAGE: "Tài liệu / Trang",
  STANDALONE: "Tờ trình độc lập",
};

export function WorkflowTemplateStatus({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-caption-md-medium ${isActive ? "text-success-primary" : "text-tertiary"}`}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      {isActive ? "Đang dùng" : "Tạm ngưng"}
    </span>
  );
}

interface TemplateWorkflowPreviewProps {
  template: IWorkflowTemplate;
  workspaces: readonly IApprovalWorkspaceSummary[];
  onEdit: () => void;
}

export function TemplateWorkflowPreview({ template, workspaces, onEdit }: TemplateWorkflowPreviewProps) {
  const stages = sortByNumber(template.stages, (stage) => stage.sequence_order);
  const departmentNames = new Map(workspaces.map(({ slug, name }) => [slug, name]));
  return (
    <section aria-label="Luồng duyệt của mẫu" className="template-inspector min-w-0">
      <header className="space-y-3 border-b border-subtle px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono mb-1 text-caption-md-regular break-all text-tertiary">{template.code}</p>
            <h3 className="text-h5-semibold break-words text-primary">{template.name}</h3>
          </div>
          <button type="button" className="approval-desk-control inline-flex items-center gap-1.5" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Chỉnh sửa mẫu
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption-md-regular text-secondary">
          <WorkflowTemplateStatus isActive={template.is_active} />
          <span>{workflowScopeLabels[template.entity_scope]}</span>
          <span>Phiên bản {template.latest_version_number}</span>
        </div>
        {template.description && (
          <p className="text-body-xs-regular leading-5 break-words text-secondary">{template.description}</p>
        )}
      </header>

      <div className="px-4 py-4 sm:px-5">
        <h4 className="mb-3 text-body-sm-semibold text-primary">Luồng duyệt · {stages.length} bước</h4>
        {stages.length === 0 ? (
          <p className="text-body-xs-regular text-secondary">Mẫu này chưa có bước duyệt.</p>
        ) : (
          <ol className="template-timeline">
            {stages.map((stage, index) => (
              <li key={stage.sequence_order} className="template-timeline-step">
                <span className="template-step-number" aria-label={`Bước ${index + 1}`}>
                  {index + 1}
                </span>
                <div className="min-w-0 rounded-lg border border-subtle bg-surface-1">
                  <div className="space-y-1 px-3 py-3">
                    <h5 className="text-body-sm-semibold break-words text-primary">{stage.name}</h5>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-md-regular text-secondary">
                      {stage.sla_hours != null && (
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="size-3.5" aria-hidden="true" /> {stage.sla_hours} giờ
                        </span>
                      )}
                      {stage.min_amount != null && <span>Từ {formatVndAmount(stage.min_amount)}</span>}
                      {stage.require_executive && <span>Khi cần Ban Giám đốc duyệt</span>}
                      {stage.nodes.length > 1 && <span>{stage.nodes.length} nhánh xử lý song song</span>}
                    </div>
                  </div>
                  <ul aria-label="Vai trò xử lý" className="divide-y divide-subtle border-t border-subtle">
                    {stage.nodes.map((node) => {
                      const department = node.department_workspace_slug
                        ? departmentNames.get(node.department_workspace_slug) || node.department_workspace_slug
                        : "";
                      const displayDepartment = node.department_label || department;
                      return (
                        <li key={node.key} className="px-3 py-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-caption-md-medium">
                            <span className="break-words text-primary">{node.name}</span>
                            <span className="text-accent-primary">{getActionTypeLabel(node.action_type)}</span>
                          </div>
                          {displayDepartment && displayDepartment !== node.name && (
                            <p className="mt-0.5 text-caption-md-regular break-words text-secondary">
                              {displayDepartment}
                            </p>
                          )}
                          <details className="mt-1 text-caption-md-regular text-secondary">
                            <summary className="w-fit cursor-pointer rounded text-tertiary hover:text-primary">
                              Quy tắc duyệt
                            </summary>
                            <ul className="mt-1 space-y-0.5 pl-3">
                              <li>{getResolverTypeLabel(node.resolver_type)}</li>
                              <li>{getQuorumShortLabel(node.quorum_mode, node.quorum_required)}</li>
                              <li>{getSigningLevelLabel(node.signing_level)}</li>
                              {node.min_amount != null && <li>Từ {formatVndAmount(node.min_amount)}</li>}
                              {node.is_advisory_only && <li>Vai trò tham mưu</li>}
                              {node.is_mandatory_veto && <li>Có quyền phủ quyết</li>}
                              {node.is_locked_governance && (
                                <li className="flex items-center gap-1">
                                  <ShieldCheck className="size-3.5" aria-hidden="true" /> Bắt buộc theo quy chế
                                </li>
                              )}
                            </ul>
                          </details>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
