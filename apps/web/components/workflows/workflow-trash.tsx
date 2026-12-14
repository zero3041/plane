/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import useSWR, { useSWRConfig } from "swr";
import { FileText, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@plane/blocks/dialog";
import { setToast } from "@plane/blocks/toast";
import type { IApprovalInstanceSummary, IApprovalTrashResponse, ITrashedApprovalDraft } from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import { formatDateTimeVi, getWorkflowErrorMessage } from "./workflow-helpers";

interface MoveDraftToTrashProps {
  draft: Pick<IApprovalInstanceSummary, "id" | "reference_code" | "title">;
  onMoved: (id: string) => void;
}

export function MoveDraftToTrashButton({ draft, onMoved }: MoveDraftToTrashProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [error, setError] = useState("");

  const handleMove = async () => {
    if (isMoving) return;
    setIsMoving(true);
    setError("");
    try {
      await workflowService.moveDraftToTrash(draft.id);
      setIsOpen(false);
      setToast({ type: "success", title: "Đã chuyển bản nháp vào thùng rác" });
      onMoved(draft.id);
    } catch (requestError) {
      setError(getWorkflowErrorMessage(requestError, "Không thể chuyển bản nháp vào thùng rác. Vui lòng thử lại."));
    } finally {
      setIsMoving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError("");
          setIsOpen(true);
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle px-3 text-caption-md-medium text-danger-primary hover:bg-layer-1"
      >
        <Trash2 className="size-3.5" aria-hidden="true" />
        Chuyển vào thùng rác
      </button>
      <ConfirmDialog
        isOpen={isOpen}
        handleClose={() => setIsOpen(false)}
        handleSubmit={handleMove}
        isSubmitting={isMoving}
        variant="warning"
        title="Chuyển bản nháp vào thùng rác?"
        content={
          <>
            <span>
              Bạn có thể khôi phục bản nháp <strong>{draft.title}</strong> ({draft.reference_code}) từ Thùng rác.
            </span>
            {error && (
              <span role="alert" className="mt-2 block text-danger-primary">
                {error}
              </span>
            )}
          </>
        }
        primaryButtonText={{ default: "Chuyển vào thùng rác", loading: "Đang chuyển…" }}
        secondaryButtonText="Hủy"
      />
    </>
  );
}

interface WorkflowTrashProps {
  workspaceSlug: string;
  workspaceFilter: ReactNode;
}

type TrashAction = "restore" | "delete";

export function WorkflowTrash({ workspaceSlug, workspaceFilter }: WorkflowTrashProps) {
  const {
    data,
    error,
    isLoading,
    mutate: mutateTrash,
  } = useSWR(["WORKFLOW_TRASH", workspaceSlug], () => workflowService.getTrash(workspaceSlug));
  const { mutate } = useSWRConfig();
  const [deleteTarget, setDeleteTarget] = useState<ITrashedApprovalDraft | null>(null);
  const [pending, setPending] = useState<{ id: string; action: TrashAction } | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const items = data?.results ?? [];

  const handleAction = async (item: ITrashedApprovalDraft, action: TrashAction) => {
    if (pending) return;
    setPending({ id: item.id, action });
    setDeleteError("");
    try {
      if (action === "restore") {
        await workflowService.restoreDraft(item.id);
        void mutate(["WORKFLOW_INSTANCE", item.id], undefined);
        void mutate((key) => Array.isArray(key) && key[0] === "WORKFLOW_INBOX");
        setToast({ type: "success", title: "Đã khôi phục bản nháp" });
      } else {
        await workflowService.deleteDraftPermanently(item.id);
        setDeleteTarget(null);
        setToast({ type: "success", title: "Đã xóa vĩnh viễn bản nháp" });
      }
      void mutate<IApprovalTrashResponse>(
        (key) => Array.isArray(key) && key[0] === "WORKFLOW_TRASH",
        (current) => current && { ...current, results: current.results.filter(({ id }) => id !== item.id) }
      );
      headingRef.current?.focus();
    } catch (requestError) {
      const fallback = action === "restore" ? "Không thể khôi phục bản nháp." : "Không thể xóa vĩnh viễn bản nháp.";
      const message = getWorkflowErrorMessage(requestError, `${fallback} Vui lòng thử lại.`);
      if (action === "restore") {
        setToast({ type: "error", title: fallback, message });
      } else {
        setDeleteError(message);
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <section aria-labelledby="approval-trash-heading" aria-busy={isLoading}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle p-4 pb-3">
        <div className="space-y-1">
          <h2
            ref={headingRef}
            id="approval-trash-heading"
            tabIndex={-1}
            className="flex items-center gap-2 text-h5-semibold text-primary"
          >
            <Trash2 className="size-5 text-accent-primary" aria-hidden="true" />
            Thùng rác
          </h2>
          <p className="text-body-xs-regular text-secondary">
            Quản lý các bản nháp chưa gửi bạn đã chuyển vào thùng rác.
          </p>
        </div>
        {workspaceFilter}
      </header>

      {isLoading ? (
        <p role="status" className="approval-inbox-empty text-body-xs-regular text-secondary">
          Đang tải thùng rác…
        </p>
      ) : error && !data ? (
        <div role="alert" className="approval-inbox-empty">
          <p className="text-body-sm-semibold text-danger-primary">Không tải được thùng rác.</p>
          <button type="button" onClick={() => void mutateTrash()} className="approval-desk-control">
            Thử tải lại
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="approval-inbox-empty">
          <Trash2 className="size-6 text-tertiary" aria-hidden="true" />
          <p className="font-semibold text-primary">Thùng rác trống</p>
        </div>
      ) : (
        <ul aria-label="Bản nháp trong thùng rác" className="divide-y divide-subtle">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="approval-inbox-file-icon shrink-0">
                  <FileText className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <span className="approval-inbox-code">{item.reference_code}</span>
                  <p className="approval-inbox-title break-words">{item.title}</p>
                  <p className="text-caption-md-regular text-secondary">
                    {item.origin_workspace && `${item.origin_workspace.name} · `}
                    Đã chuyển vào thùng rác <time dateTime={item.trashed_at}>{formatDateTimeVi(item.trashed_at)}</time>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-label={`Khôi phục ${item.reference_code}`}
                  disabled={Boolean(pending)}
                  onClick={() => void handleAction(item, "restore")}
                  className="approval-desk-control inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  {pending?.id === item.id && pending.action === "restore" ? "Đang khôi phục…" : "Khôi phục"}
                </button>
                <button
                  type="button"
                  aria-label={`Xóa vĩnh viễn ${item.reference_code}`}
                  disabled={Boolean(pending)}
                  onClick={() => {
                    setDeleteError("");
                    setDeleteTarget(item);
                  }}
                  className="approval-desk-control inline-flex items-center gap-1.5 text-danger-primary hover:bg-layer-1 disabled:opacity-60"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  Xóa vĩnh viễn
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {deleteTarget && (
        <ConfirmDialog
          isOpen
          handleClose={() => setDeleteTarget(null)}
          handleSubmit={() => handleAction(deleteTarget, "delete")}
          isSubmitting={pending?.action === "delete"}
          variant="danger"
          title="Xóa vĩnh viễn bản nháp?"
          content={
            <>
              <span>
                Bản nháp <strong>{deleteTarget.title}</strong> ({deleteTarget.reference_code}) sẽ bị xóa vĩnh viễn. Sau
                khi xóa, bạn sẽ mất quyền khôi phục bản nháp này.
              </span>
              {deleteError && (
                <span role="alert" className="mt-2 block text-danger-primary">
                  {deleteError}
                </span>
              )}
            </>
          }
          primaryButtonText={{ default: "Xóa vĩnh viễn", loading: "Đang xóa…" }}
          secondaryButtonText="Hủy"
        />
      )}
    </section>
  );
}
