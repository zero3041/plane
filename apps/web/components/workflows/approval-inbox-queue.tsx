/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { Maximize2, Clock3, FileText, Inbox, Lock } from "lucide-react";
import type { IApprovalInstanceSummary } from "@plane/types";
import { formatDateTimeVi, formatVndAmount, getActionTypeLabel, getInstanceStatusMeta } from "./workflow-helpers";

interface ApprovalInboxQueueProps {
  items: readonly IApprovalInstanceSummary[];
  selectedId: string;
  onSelect: (id: string) => void;
  emptyAction?: ReactNode;
}

export function ApprovalInboxQueue({ items, selectedId, onSelect, emptyAction }: ApprovalInboxQueueProps) {
  if (!items.length) {
    return (
      <div className="approval-inbox-empty">
        <Inbox className="size-6 text-tertiary" aria-hidden="true" />
        <p className="font-semibold text-primary">Không có hồ sơ phù hợp</p>
        {emptyAction}
      </div>
    );
  }

  return (
    <table className="approval-inbox-table">
      <caption className="sr-only">Danh sách hồ sơ trình ký</caption>
      <thead>
        <tr>
          <th scope="col">Hồ sơ</th>
          <th scope="col" className="approval-inbox-stage">
            Bước xử lý
          </th>
          <th scope="col">Trạng thái</th>
          <th scope="col" className="approval-inbox-deadline">
            Hạn xử lý
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const status = getInstanceStatusMeta(item.status);
          return (
            <tr key={item.id} data-selected={item.id === selectedId}>
              <td>
                <button
                  id={`approval-inbox-row-${item.id}`}
                  type="button"
                  className="approval-inbox-file"
                  aria-haspopup="dialog"
                  aria-expanded={item.id === selectedId}
                  onClick={() => onSelect(item.id)}
                >
                  <span className="approval-inbox-file-icon">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="approval-inbox-code">
                      {item.reference_code}
                      {item.is_data_locked && <Lock className="size-3" aria-label="Đang khóa dữ liệu" />}
                    </span>
                    <span className="approval-inbox-title">{item.title}</span>
                    <span className="approval-inbox-origin">
                      {[item.submitted_by.display_name, item.origin_workspace?.name].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <Maximize2 className="approval-inbox-row-arrow size-4" aria-hidden="true" />
                </button>
              </td>
              <td className="approval-inbox-stage">
                <span className="approval-inbox-cell-primary">{item.current_stage_name || "—"}</span>
                {item.my_action_type && (
                  <span className="approval-inbox-cell-note">{getActionTypeLabel(item.my_action_type)}</span>
                )}
                {item.has_advisory_notes && <span className="block text-warning-primary">Có lưu ý tham mưu</span>}
              </td>
              <td>
                <span className={`approval-inbox-status ${status.badgeClass}`}>{status.label}</span>
                {item.total_amount && (
                  <span className="approval-inbox-cell-note">{formatVndAmount(item.total_amount, item.currency)}</span>
                )}
                {(item.sla_due_at || item.is_sla_breached) && (
                  <span className="approval-inbox-mobile-deadline">
                    {item.is_sla_breached ? (
                      <span className="font-semibold text-danger-primary">Quá hạn</span>
                    ) : (
                      formatDateTimeVi(item.sla_due_at)
                    )}
                  </span>
                )}
              </td>
              <td className="approval-inbox-deadline">
                {item.is_sla_breached && (
                  <span className="mb-1 flex items-center gap-1 font-semibold text-danger-primary">
                    <Clock3 className="size-3" aria-hidden="true" /> Quá hạn
                  </span>
                )}
                <span className="approval-inbox-date">{formatDateTimeVi(item.sla_due_at)}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
