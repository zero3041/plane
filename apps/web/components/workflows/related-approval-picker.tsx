/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Search, X } from "lucide-react";
import type { IApprovalInstanceSummary, IApprovalRelatedDocument } from "@plane/types";
import { workflowService } from "@/services/workflow.service";

const MAX_RELATED_APPROVALS = 10;

function toRelatedDocument(instance: IApprovalInstanceSummary): IApprovalRelatedDocument {
  return {
    instance_id: instance.id,
    reference_code: instance.reference_code,
    title: instance.title,
    document_number: "",
    template_name: instance.template_name,
    origin_department: instance.origin_workspace?.name ?? "Độc lập",
    approved_at: instance.updated_at,
    snapshot_sha256: instance.latest_snapshot_sha256,
    verification_token: instance.verification_token,
  };
}

export function RelatedApprovalPicker({
  selected,
  onChange,
  excludeInstanceId,
}: {
  selected: IApprovalRelatedDocument[];
  onChange: (documents: IApprovalRelatedDocument[]) => void;
  excludeInstanceId?: string;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [query]);

  const { data, error, isLoading } = useSWR(["WORKFLOW_RELATED_APPROVALS", debouncedQuery], () =>
    workflowService.getInbox({ tab: "completed", q: debouncedQuery || undefined })
  );
  const approvedInstances = (data?.results ?? []).filter(
    (instance) => instance.status === "APPROVED" && instance.id !== excludeInstanceId
  );
  const selectedIds = new Set(selected.map((item) => item.instance_id));

  const toggleInstance = (instance: IApprovalInstanceSummary, checked: boolean) => {
    const next = new Map(selected.map((item) => [item.instance_id, item] as const));
    if (checked) {
      if (next.size >= MAX_RELATED_APPROVALS && !next.has(instance.id)) return;
      next.set(instance.id, toRelatedDocument(instance));
    } else {
      next.delete(instance.id);
    }
    onChange([...next.values()]);
  };

  return (
    <section className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4">
      <div>
        <h3 className="text-body-xs-semibold text-primary">Tờ trình / hồ sơ liên quan đã được phê duyệt</h3>
        <p className="mt-1 text-caption-md-regular text-secondary">
          Chọn tối đa {MAX_RELATED_APPROVALS} hồ sơ bạn có quyền xem. Đây là liên kết tham chiếu đến hồ sơ đã phê duyệt
          nội bộ, không khẳng định hồ sơ đã ký số CA.
        </p>
      </div>

      <label className="flex items-center gap-2 rounded-lg border border-subtle bg-surface-1 px-3">
        <Search className="size-4 shrink-0 text-tertiary" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Tìm theo mã hồ sơ, số văn bản hoặc tiêu đề..."
          className="h-10 min-w-0 flex-1 bg-transparent text-body-sm-regular text-primary outline-none"
        />
      </label>

      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {selected.map((document) => (
            <li
              key={document.instance_id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-accent-strong/30 bg-accent-subtle px-2.5 py-1 text-caption-sm-medium text-accent-primary"
            >
              <span className="truncate">{document.reference_code} · {document.title}</span>
              <button
                type="button"
                aria-label={`Bỏ liên kết ${document.reference_code}`}
                onClick={() => onChange(selected.filter((item) => item.instance_id !== document.instance_id))}
                className="shrink-0 rounded-full p-0.5 hover:bg-surface-1"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-2">
        {isLoading ? (
          <p className="px-2 py-3 text-caption-sm-regular text-tertiary">Đang tìm hồ sơ đã phê duyệt...</p>
        ) : error ? (
          <p role="alert" className="px-2 py-3 text-caption-sm-regular text-danger-primary">
            Không tải được danh sách hồ sơ liên quan.
          </p>
        ) : approvedInstances.length === 0 ? (
          <p className="px-2 py-3 text-caption-sm-regular text-tertiary">Không tìm thấy hồ sơ đã phê duyệt phù hợp.</p>
        ) : (
          approvedInstances.map((instance) => {
            const checked = selectedIds.has(instance.id);
            const disabled = !checked && selected.length >= MAX_RELATED_APPROVALS;
            return (
              <label
                key={instance.id}
                className={`flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 hover:bg-layer-1 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={(event) => toggleInstance(instance, event.currentTarget.checked)}
                  className="mt-1"
                />
                <span className="min-w-0">
                  <span className="block truncate text-body-xs-medium text-primary">
                    {instance.reference_code} · {instance.title}
                  </span>
                  <span className="block truncate text-caption-sm-regular text-tertiary">
                    {instance.template_name} · {instance.origin_workspace?.name ?? "Độc lập"}
                  </span>
                </span>
              </label>
            );
          })
        )}
      </div>
    </section>
  );
}
