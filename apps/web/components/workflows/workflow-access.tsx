/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Eye, UserPlus, X } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeading,
  DialogMain,
  DialogTitle,
  DialogTrigger,
} from "@makeplane/propel/components/dialog";
import { setToast } from "@plane/blocks/toast";
import type { IApprovalAccessGrant, IApprovalAccessList } from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import { getWorkflowErrorMessage } from "./workflow-helpers";

export const WORKFLOW_SCOPE_ACCESS_KEY = "WORKFLOW_SCOPE_ACCESS";

export function WorkflowAccessManager() {
  return (
    <section aria-labelledby="workflow-scope-access-title">
      <header className="space-y-2 border-b border-subtle p-4 sm:p-5">
        <h2 id="workflow-scope-access-title" className="flex items-center gap-2 text-h5-semibold text-primary">
          <Eye className="size-5 text-accent-primary" aria-hidden="true" />
          Quyền xem
        </h2>
        <p className="max-w-prose text-body-sm-regular text-secondary">
          Cấp quyền chỉ xem hồ sơ đã gửi trong toàn công ty hoặc trong phạm vi một phòng ban.
        </p>
      </header>
      <div className="p-4 sm:p-5">
        <WorkflowAccessPanel />
      </div>
    </section>
  );
}

interface ShareWorkflowAccessProps {
  instanceId: string;
  referenceCode: string;
}

export function ShareWorkflowAccess({ instanceId, referenceCode }: ShareWorkflowAccessProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger
        render={
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle px-3 text-caption-md-medium text-secondary hover:bg-layer-1"
          >
            <Eye className="size-3.5" aria-hidden="true" />
            Chia sẻ quyền xem
          </button>
        }
      />
      <DialogContent size="lg">
        <DialogMain>
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-subtle pb-3">
            <DialogHeading>
              <DialogTitle>Chia sẻ quyền xem</DialogTitle>
              <DialogDescription>
                Chọn người được xem hồ sơ <strong>{referenceCode}</strong>. Quyền xem không bao gồm chỉnh sửa hoặc ký
                duyệt.
              </DialogDescription>
            </DialogHeading>
            <DialogClose
              render={
                <button
                  type="button"
                  aria-label="Đóng chia sẻ quyền xem"
                  className="grid size-8 shrink-0 place-items-center rounded-md text-secondary hover:bg-layer-1 hover:text-primary"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              }
            />
          </header>
          <DialogBody tabIndex={0}>{isOpen && <WorkflowAccessPanel instanceId={instanceId} />}</DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}

function grantScopeLabel(grant: IApprovalAccessGrant): string {
  if (grant.scope === "company") return "Toàn công ty";
  if (grant.scope === "department") return grant.workspace?.name || "Phòng ban";
  return "Hồ sơ này";
}

function WorkflowAccessPanel({ instanceId }: { instanceId?: string }) {
  const {
    data: directory,
    error: directoryError,
    isLoading: directoryLoading,
    mutate: mutateDirectory,
  } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());
  const {
    data,
    error: grantsError,
    isLoading,
    mutate: mutateGrants,
  } = useSWR<IApprovalAccessList>(
    instanceId ? ["WORKFLOW_INSTANCE_ACCESS", instanceId] : WORKFLOW_SCOPE_ACCESS_KEY,
    () => (instanceId ? workflowService.getInstanceAccess(instanceId) : workflowService.getWorkflowAccess())
  );
  const { mutate } = useSWRConfig();
  const [scope, setScope] = useState<"" | "company" | "department">("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [userId, setUserId] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [requestError, setRequestError] = useState("");
  const grantsHeadingRef = useRef<HTMLHeadingElement>(null);
  const departmentHelpId = useId();
  const trimmedSearch = search.trim();
  const department = !instanceId && scope === "department";

  useEffect(() => {
    const timeout = window.setTimeout(() => setSearchQuery(trimmedSearch), 250);
    return () => window.clearTimeout(timeout);
  }, [trimmedSearch]);

  const {
    data: searchResults,
    error: searchError,
    isLoading: searchLoading,
    mutate: retrySearch,
  } = useSWR(searchQuery ? ["WORKFLOW_ACCESS_DIRECTORY_SEARCH", searchQuery] : null, () =>
    workflowService.getDirectory({ q: searchQuery })
  );
  const isSearching = trimmedSearch !== searchQuery || searchLoading;
  const grants = data?.grants ?? [];
  const formScope = instanceId ? "instance" : scope;
  const users = (searchQuery ? searchResults?.users : directory?.users) ?? [];
  const grantRecipients = new Set(
    grants
      .filter((grant) => grant.scope === formScope && (!department || grant.workspace?.id === workspaceId))
      .map((grant) => grant.user.id)
  );
  const availableUsers = users.filter((candidate) => !grantRecipients.has(candidate.id));
  const canGrant =
    !pending &&
    !isSearching &&
    Boolean(instanceId || scope) &&
    availableUsers.some((candidate) => candidate.id === userId) &&
    (!department || Boolean(workspaceId));

  const handleGrant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canGrant) return;
    setPending("new");
    setRequestError("");
    try {
      const grant = instanceId
        ? await workflowService.grantInstanceAccess(instanceId, userId)
        : await workflowService.grantWorkflowAccess(
            department ? { scope, user_id: userId, workspace_id: workspaceId } : { scope: "company", user_id: userId }
          );
      void mutateGrants(
        (current) =>
          current && {
            ...current,
            grants: [grant, ...current.grants.filter((existing) => existing.id !== grant.id)],
          }
      );
      if (!instanceId) void mutate((key) => Array.isArray(key) && key[0] === "WORKFLOW_INBOX");
      setUserId("");
      setToast({ type: "success", title: "Đã cấp quyền xem" });
    } catch (error) {
      setRequestError(getWorkflowErrorMessage(error, "Không thể cấp quyền xem. Vui lòng thử lại."));
    } finally {
      setPending(null);
    }
  };

  const handleRevoke = async (grantId: string) => {
    if (pending) return;
    setPending(grantId);
    setRequestError("");
    try {
      if (instanceId) await workflowService.revokeInstanceAccess(instanceId, grantId);
      else await workflowService.revokeWorkflowAccess(grantId);
      void mutateGrants(
        (current) =>
          current && {
            ...current,
            grants: current.grants.filter((grant) => grant.id !== grantId),
          }
      );
      if (!instanceId) void mutate((key) => Array.isArray(key) && key[0] === "WORKFLOW_INBOX");
      setToast({ type: "success", title: "Đã thu hồi quyền xem" });
      grantsHeadingRef.current?.focus();
    } catch (error) {
      setRequestError(getWorkflowErrorMessage(error, "Không thể thu hồi quyền xem. Vui lòng thử lại."));
    } finally {
      setPending(null);
    }
  };

  if (isLoading)
    return (
      <p role="status" className="text-body-sm-regular text-secondary">
        Đang tải quyền xem…
      </p>
    );
  if (grantsError && !data) {
    return (
      <div role="alert" className="space-y-2">
        <p className="text-body-sm-regular text-danger-primary">
          {getWorkflowErrorMessage(grantsError, "Không tải được danh sách quyền xem.")}
        </p>
        <Button variant="secondary" size="sm" stretch="auto" label="Thử tải lại" onClick={() => void mutateGrants()} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <form
        onSubmit={(event) => void handleGrant(event)}
        className="space-y-3 rounded-xl border border-subtle bg-surface-2 p-4"
      >
        {!instanceId && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-body-xs-medium text-secondary">
              <span>Phạm vi xem</span>
              <select
                value={scope}
                required
                disabled={Boolean(pending)}
                onChange={(event) => {
                  const value = event.target.value;
                  setScope(value === "department" || value === "company" ? value : "");
                  setUserId("");
                }}
                className="w-full rounded-md border border-subtle bg-surface-1 p-2 text-primary"
              >
                <option value="">Chọn phạm vi</option>
                <option value="company">Toàn công ty</option>
                <option value="department">Theo phòng ban</option>
              </select>
            </label>
            {department && (
              <label className="block space-y-1 text-body-xs-medium text-secondary">
                <span>Phòng ban</span>
                <select
                  value={workspaceId}
                  required
                  disabled={Boolean(pending)}
                  aria-describedby={departmentHelpId}
                  onChange={(event) => {
                    setWorkspaceId(event.target.value);
                    setUserId("");
                  }}
                  className="w-full rounded-md border border-subtle bg-surface-1 p-2 text-primary"
                >
                  <option value="">Chọn phòng ban</option>
                  {directory?.workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {department && (
              <p id={departmentHelpId} className="text-caption-md-regular text-secondary sm:col-span-2">
                Người được cấp quyền theo phòng ban phải là quản trị viên của không gian làm việc tương ứng.
              </p>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-body-xs-medium text-secondary">
            <span>Tìm người theo tên hoặc email</span>
            <input
              type="search"
              value={search}
              disabled={Boolean(pending)}
              onChange={(event) => {
                setSearch(event.target.value);
                setUserId("");
              }}
              className="w-full rounded-md border border-subtle bg-surface-1 p-2 text-primary"
            />
          </label>
          <label className="block space-y-1 text-body-xs-medium text-secondary">
            <span>Người được cấp quyền</span>
            <select
              value={userId}
              required
              disabled={Boolean(pending) || isSearching || directoryLoading}
              onChange={(event) => setUserId(event.target.value)}
              className="w-full rounded-md border border-subtle bg-surface-1 p-2 text-primary"
            >
              <option value="">
                {isSearching ? "Đang tìm…" : availableUsers.length ? "Chọn người dùng" : "Không có người phù hợp"}
              </option>
              {availableUsers.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.display_name} · {candidate.email}
                </option>
              ))}
            </select>
          </label>
        </div>
        {((directoryError && !directory) || (searchError && !searchResults)) && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-body-xs-regular text-danger-primary">
            Không tải được danh bạ người dùng.
            <Button
              type="button"
              variant="secondary"
              size="sm"
              stretch="auto"
              label="Thử tải lại"
              onClick={() => void (searchError ? retrySearch() : mutateDirectory())}
            />
          </div>
        )}
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            stretch="auto"
            icon={<UserPlus className="size-4" aria-hidden="true" />}
            label="Cấp quyền xem"
            disabled={!canGrant}
            loading={pending === "new"}
          />
        </div>
      </form>

      {requestError && (
        <p role="alert" className="text-body-sm-regular text-danger-primary">
          {requestError}
        </p>
      )}
      <section aria-label="Quyền đã cấp" className="space-y-2">
        <h3 ref={grantsHeadingRef} tabIndex={-1} className="text-body-sm-semibold text-primary">
          Quyền đã cấp
        </h3>
        {grants.length === 0 ? (
          <p className="rounded-lg border border-subtle p-3 text-body-xs-regular text-secondary">
            Chưa cấp quyền xem nào.
          </p>
        ) : (
          <ul className="divide-y divide-subtle rounded-lg border border-subtle">
            {grants.map((grant) => (
              <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0 text-body-xs-regular text-secondary">
                  <p className="font-semibold break-words text-primary">{grant.user.display_name}</p>
                  <p className="break-words">{grant.user.email}</p>
                  {!instanceId && <p>{grantScopeLabel(grant)}</p>}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  label="Thu hồi"
                  aria-label={`Thu hồi quyền của ${grant.user.display_name} · ${grantScopeLabel(grant)}`}
                  disabled={Boolean(pending)}
                  loading={pending === grant.id}
                  onClick={() => void handleRevoke(grant.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
