/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { Link, useSearchParams } from "react-router";
import useSWR from "swr";
import {
  AlertTriangle,
  Building2,
  ExternalLink,
  FileCheck2,
  History,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { PlaneLockup } from "@plane/blocks/icons";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import type { IApprovalInstanceDetail, IApprovalInstanceSummary, TApprovalInboxTab } from "@plane/types";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { useUser } from "@/hooks/store/user";
import { workflowService } from "@/services/workflow.service";
import { ApprovalDecisionBar } from "./approval-decision-bar";
import { ApprovalDiffViewer } from "./approval-diff-viewer";
import { ApprovalStepper } from "./approval-stepper";
import { CreateApprovalModal } from "./create-approval-modal";
import { SignatureDelegationSettings } from "./signature-delegation-settings";
import { TemplateManager } from "./template-manager";
import { VoucherPreviewModal } from "./voucher-preview-modal";
import {
  formatDateTimeVi,
  formatVndAmount,
  getActionTypeLabel,
  getInstanceStatusMeta,
  truncateHash,
} from "./workflow-helpers";

type TWorkflowCenterTab = TApprovalInboxTab | "templates" | "signature_settings";
type TDetailSubTab = "stepper" | "diff" | "audit";

const INBOX_TABS: Array<{ key: TApprovalInboxTab; labelKey: string }> = [
  { key: "actionable", labelKey: "home.workflows.tabs.actionable" },
  { key: "waiting", labelKey: "home.workflows.tabs.waiting" },
  { key: "submitted", labelKey: "home.workflows.tabs.submitted" },
  { key: "delegated", labelKey: "home.workflows.tabs.delegated" },
  { key: "completed", labelKey: "home.workflows.tabs.completed" },
];

function isInboxTab(tab: TWorkflowCenterTab): tab is TApprovalInboxTab {
  return tab !== "templates" && tab !== "signature_settings";
}

function InboxItemCard({
  item,
  isSelected,
  onSelect,
}: {
  item: IApprovalInstanceSummary;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const statusMeta = getInstanceStatusMeta(item.status);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full space-y-2 rounded-xl border p-3.5 text-left transition-colors ${
        isSelected
          ? "border-accent-strong bg-accent-subtle/35 ring-1 ring-accent-strong"
          : "border-subtle bg-surface-1 hover:border-strong hover:bg-layer-1"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-semibold text-primary">
            {item.reference_code}
          </span>
          <span className="text-caption-sm-regular text-tertiary">Lần {item.current_round_number}</span>
          {item.is_data_locked && <Lock className="size-3 text-accent-primary" aria-label="Đang khóa dữ liệu" />}
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-caption-sm-medium ${statusMeta.badgeClass}`}>
          {statusMeta.label}
        </span>
      </div>

      <p className="line-clamp-2 text-body-sm-semibold text-primary">{item.title}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 text-caption-md-regular text-secondary">
        <span className="inline-flex items-center gap-1 truncate">
          <Building2 className="size-3.5 shrink-0 text-tertiary" aria-hidden="true" />
          <span>{item.origin_workspace?.name || item.template_name}</span>
        </span>
        <span className="font-semibold text-primary tabular-nums">
          {formatVndAmount(item.total_amount, item.currency)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {item.my_action_type && (
          <span className="rounded bg-accent-subtle px-2 py-0.5 text-caption-sm-semibold text-accent-primary">
            Cần bạn: {getActionTypeLabel(item.my_action_type)}
          </span>
        )}
        {item.current_stage_name && (
          <span className="rounded bg-layer-1 px-2 py-0.5 text-caption-sm-regular text-secondary">
            {item.current_stage_name}
          </span>
        )}
        {item.has_advisory_notes && (
          <span className="inline-flex items-center gap-1 rounded bg-warning-subtle px-1.5 py-0.5 text-caption-sm-medium text-warning-primary">
            <AlertTriangle className="size-3" aria-hidden="true" />
            Có lưu ý tham mưu
          </span>
        )}
        {item.is_sla_breached && (
          <span className="rounded bg-danger-subtle px-1.5 py-0.5 text-caption-sm-medium text-danger-primary">
            Quá hạn SLA
          </span>
        )}
      </div>
    </button>
  );
}

function AuditLedgerPanel({ instance }: { instance: IApprovalInstanceDetail }) {
  return (
    <div className="space-y-4">
      <div
        className={`flex items-start gap-3 rounded-xl border p-4 ${
          instance.audit_chain_valid
            ? "border-success-primary/40 bg-success-subtle"
            : "border-danger-primary/40 bg-danger-subtle"
        }`}
      >
        {instance.audit_chain_valid ? (
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success-primary" aria-hidden="true" />
        ) : (
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-danger-primary" aria-hidden="true" />
        )}
        <div className="space-y-1">
          <p
            className={`text-body-sm-semibold ${
              instance.audit_chain_valid ? "text-success-primary" : "text-danger-primary"
            }`}
          >
            {instance.audit_chain_valid
              ? "Chuỗi sổ cái kiểm toán bất biến hợp lệ 100% (Tamper-Evident Hash Chain Verified)"
              : "Cảnh báo: Phát hiện bất thường trên chuỗi băm kiểm toán!"}
          </p>
          <p className="text-caption-md-regular text-secondary">
            Mỗi sự kiện trình ký, ký nháy, hội thiêm, ủy quyền và cấp số đều được băm nối tiếp SHA-256 với bản ghi liền
            trước để chống chỉnh sửa lùi ngày hoặc xóa dấu vết.
          </p>
        </div>
      </div>

      {instance.audit_logs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-subtle p-6 text-center text-body-xs-regular text-tertiary">
          Chưa có bản ghi kiểm toán nào.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-subtle bg-surface-1">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead className="bg-layer-1 text-caption-md-medium text-tertiary">
              <tr>
                <th className="px-3 py-2.5">Thời gian</th>
                <th className="px-3 py-2.5">Vòng</th>
                <th className="px-3 py-2.5">Sự kiện</th>
                <th className="px-3 py-2.5">Tác nhân</th>
                <th className="px-3 py-2.5">Prev Hash → Entry Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle text-body-xs-regular">
              {instance.audit_logs.map((entry) => (
                <tr key={String(entry.id)} className="align-top">
                  <td className="px-3 py-2.5 whitespace-nowrap text-secondary">{formatDateTimeVi(entry.created_at)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-secondary">Lần {entry.round_number}</td>
                  <td className="px-3 py-2.5">
                    <span className="font-mono rounded bg-layer-1 px-2 py-0.5 text-caption-sm-semibold text-primary">
                      {entry.event_type}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-primary">{entry.actor?.display_name || "Hệ thống"}</td>
                  <td className="font-mono px-3 py-2.5 text-caption-sm-regular text-tertiary">
                    #{truncateHash(entry.prev_entry_hash || "GENESIS", 10)} → #
                    <span className="font-semibold text-primary">{truncateHash(entry.entry_hash, 12)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export interface WorkflowsRootProps {
  workspaceSlug?: string;
}

export const WorkflowsRoot = observer(function WorkflowsRoot({ workspaceSlug }: WorkflowsRootProps) {
  const { t } = useTranslation();
  const { data: user } = useUser();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlInstanceId = searchParams.get("instance") ?? "";
  const [activeTab, setActiveTab] = useState<TWorkflowCenterTab>("actionable");
  const [detailSubTab, setDetailSubTab] = useState<TDetailSubTab>("stepper");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterWorkspaceSlug, setFilterWorkspaceSlug] = useState(workspaceSlug ?? "");
  const [selectedInstanceId, setSelectedInstanceId] = useState(urlInstanceId);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isVoucherOpen, setIsVoucherOpen] = useState(false);

  useEffect(() => {
    setFilterWorkspaceSlug(workspaceSlug ?? "");
  }, [workspaceSlug]);

  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());

  const inboxTabParam: TApprovalInboxTab = isInboxTab(activeTab) ? activeTab : "actionable";
  const {
    data: inboxData,
    isLoading: inboxLoading,
    mutate: mutateInbox,
  } = useSWR(
    ["WORKFLOW_INBOX", inboxTabParam, filterWorkspaceSlug, searchQuery.trim()],
    () =>
      workflowService.getInbox({
        tab: inboxTabParam,
        workspace_slug: filterWorkspaceSlug || undefined,
        q: searchQuery.trim() || undefined,
      }),
    { revalidateOnFocus: true, keepPreviousData: true }
  );

  const inboxItems = useMemo(() => inboxData?.results ?? [], [inboxData?.results]);

  useEffect(() => {
    if (!isInboxTab(activeTab)) return;
    if (selectedInstanceId && inboxItems.some((i) => i.id === selectedInstanceId)) return;
    if (!urlInstanceId && inboxItems.length > 0) {
      setSelectedInstanceId(inboxItems[0].id);
    }
  }, [activeTab, inboxItems, selectedInstanceId, urlInstanceId]);

  const {
    data: instanceDetail,
    isLoading: detailLoading,
    mutate: mutateInstanceDetail,
  } = useSWR(
    selectedInstanceId && isInboxTab(activeTab) ? ["WORKFLOW_INSTANCE", selectedInstanceId] : null,
    () => workflowService.getInstance(selectedInstanceId),
    { revalidateOnFocus: true }
  );

  const selectInstance = (id: string) => {
    setSelectedInstanceId(id);
    const next = new URLSearchParams(searchParams);
    next.set("instance", id);
    setSearchParams(next, { replace: true });
  };

  const handleInstanceUpdated = async (updated: IApprovalInstanceDetail) => {
    await Promise.all([mutateInstanceDetail(updated, { revalidate: false }), mutateInbox()]);
  };

  const handleClarifyInline = async (message: string, isResponse: boolean) => {
    if (!instanceDetail) return;
    const updated = await workflowService.clarifyInstance(instanceDetail.id, {
      message,
      is_response: isResponse,
    });
    await handleInstanceUpdated(updated);
  };

  const latestRound = instanceDetail?.rounds[instanceDetail.rounds.length - 1];
  const linkedIssueUrl =
    instanceDetail?.origin_workspace?.slug && instanceDetail.origin_project_id && instanceDetail.issue_id
      ? `/${instanceDetail.origin_workspace.slug}/projects/${instanceDetail.origin_project_id}/issues/${instanceDetail.issue_id}`
      : null;

  const mainContent = (
    <div className="mx-auto max-w-7xl space-y-6 px-5 py-6 md:px-8">
      {/* Page Hero & Primary CTA */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-caption-md-semibold tracking-wide text-accent-primary uppercase">
            Cross-Workspace E-Approval & Digital Signing
          </p>
          <h1 className="text-h4-semibold text-primary">{t("home.workflows.page_title")}</h1>
          <p className="max-w-3xl text-body-sm-regular text-tertiary">{t("home.workflows.page_subtitle")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent-primary px-3.5 text-body-xs-semibold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            <span>{t("home.workflows.new_request")}</span>
          </button>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle pb-3" role="tablist">
        {INBOX_TABS.map((tabItem) => {
          const count = inboxData?.counts?.[tabItem.key] ?? 0;
          const isActive = activeTab === tabItem.key;
          return (
            <button
              key={tabItem.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tabItem.key)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-body-xs-medium transition-colors ${
                isActive
                  ? "border-accent-strong bg-accent-subtle text-accent-primary"
                  : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1 hover:text-primary"
              }`}
            >
              <span>{t(tabItem.labelKey)}</span>
              <span
                className={`py-0.2 rounded-full px-1.5 text-caption-sm-semibold tabular-nums ${
                  tabItem.key === "actionable" && count > 0
                    ? "bg-danger-subtle text-danger-primary"
                    : "bg-layer-1 text-tertiary"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "templates"}
          onClick={() => setActiveTab("templates")}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-xs-medium transition-colors ${
            activeTab === "templates"
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1 hover:text-primary"
          }`}
        >
          <span>{t("home.workflows.tabs.templates")}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "signature_settings"}
          onClick={() => setActiveTab("signature_settings")}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-xs-medium transition-colors ${
            activeTab === "signature_settings"
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1 hover:text-primary"
          }`}
        >
          <span>{t("home.workflows.tabs.signature_settings")}</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === "templates" ? (
        <TemplateManager />
      ) : activeTab === "signature_settings" ? (
        <SignatureDelegationSettings />
      ) : (
        <div className="space-y-4">
          {/* Search & Department Filter Bar */}
          <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
            <label className="relative block">
              <span className="sr-only">Tìm kiếm phiếu trình</span>
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tertiary"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo mã phiếu TK-..., tiêu đề tờ trình, số ĐNTT..."
                className="h-9 w-full rounded-md border border-subtle bg-surface-1 pr-3 pl-9 text-body-xs-regular text-primary placeholder:text-placeholder"
              />
            </label>

            <label className="block">
              <span className="sr-only">Lọc theo phòng ban</span>
              <select
                value={filterWorkspaceSlug}
                onChange={(e) => setFilterWorkspaceSlug(e.target.value)}
                className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
              >
                <option value="">Tất cả phòng ban / Workspace</option>
                {(directory?.workspaces ?? []).map((ws) => (
                  <option key={ws.id} value={ws.slug}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Master-Detail Split Layout */}
          <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
            {/* Left Master List */}
            <aside aria-label="Danh sách phiếu trình ký" className="space-y-2.5">
              {inboxLoading && inboxItems.length === 0 ? (
                <div className="rounded-xl border border-subtle bg-surface-1 p-6 text-center text-body-xs-regular text-secondary">
                  Đang tải hộp thư trình ký...
                </div>
              ) : inboxItems.length === 0 ? (
                <div className="space-y-3 rounded-xl border border-dashed border-subtle bg-surface-1 p-6 text-center">
                  <p className="text-body-sm-regular text-secondary">Không có phiếu trình ký nào trong danh mục này.</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    stretch="auto"
                    label={t("home.workflows.new_request")}
                    onClick={() => setIsCreateOpen(true)}
                  />
                </div>
              ) : (
                inboxItems.map((item) => (
                  <InboxItemCard
                    key={item.id}
                    item={item}
                    isSelected={item.id === selectedInstanceId}
                    onSelect={() => selectInstance(item.id)}
                  />
                ))
              )}
            </aside>

            {/* Right Detail Workspace */}
            <section aria-label="Chi tiết phiếu trình ký" className="min-w-0 space-y-4">
              {!selectedInstanceId ? (
                <div className="rounded-xl border border-dashed border-subtle bg-surface-1 p-12 text-center text-body-sm-regular text-tertiary">
                  Chọn một phiếu trình ký bên trái để xem tiến độ hội thiêm liên phòng ban, đối chiếu dữ liệu và ký
                  duyệt điện tử.
                </div>
              ) : detailLoading && !instanceDetail ? (
                <div className="rounded-xl border border-subtle bg-surface-1 p-12 text-center text-body-sm-regular text-secondary">
                  Đang tải hồ sơ trình ký & sổ cái kiểm toán...
                </div>
              ) : instanceDetail ? (
                <div className="space-y-4">
                  {/* Instance Summary Card */}
                  <div className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono rounded bg-layer-1 px-2 py-0.5 text-caption-md-semibold text-primary">
                            {instanceDetail.reference_code}
                          </span>
                          {instanceDetail.document_number && (
                            <span className="rounded bg-success-subtle px-2 py-0.5 text-caption-md-medium text-success-primary">
                              Số VB: {instanceDetail.document_number}
                            </span>
                          )}
                          <span className="text-caption-md-regular text-tertiary">
                            {instanceDetail.template_name} (v{instanceDetail.version_number})
                          </span>
                        </div>
                        <h2 className="text-h5-semibold text-primary">{instanceDetail.title}</h2>
                      </div>
                      <span
                        className={`rounded-full border px-3 py-1 text-caption-md-semibold ${
                          getInstanceStatusMeta(instanceDetail.status).badgeClass
                        }`}
                      >
                        {getInstanceStatusMeta(instanceDetail.status).label}
                      </span>
                    </div>

                    {instanceDetail.summary && (
                      <p className="text-body-sm-regular whitespace-pre-wrap text-secondary">
                        {instanceDetail.summary}
                      </p>
                    )}

                    <div className="grid gap-3 rounded-lg border border-subtle bg-surface-2 p-3 sm:grid-cols-4">
                      <div>
                        <p className="text-caption-sm-regular text-tertiary">Phòng ban trình</p>
                        <p className="text-body-xs-semibold text-primary">
                          {instanceDetail.origin_workspace?.name || "Toàn hệ thống"}
                        </p>
                      </div>
                      <div>
                        <p className="text-caption-sm-regular text-tertiary">Người lập tờ trình</p>
                        <p className="text-body-xs-semibold text-primary">{instanceDetail.submitted_by.display_name}</p>
                      </div>
                      <div>
                        <p className="text-caption-sm-regular text-tertiary">Tổng giá trị</p>
                        <p className="text-body-xs-semibold text-accent-primary tabular-nums">
                          {formatVndAmount(instanceDetail.total_amount, instanceDetail.currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-caption-sm-regular text-tertiary">Liên kết gốc</p>
                        <div className="flex flex-wrap items-center gap-2 text-body-xs-medium">
                          {linkedIssueUrl ? (
                            <Link
                              to={linkedIssueUrl}
                              className="inline-flex items-center gap-1 text-accent-primary hover:underline"
                            >
                              <span>
                                {instanceDetail.origin_project_identifier
                                  ? `${instanceDetail.origin_project_identifier}-${instanceDetail.issue_sequence_id ?? ""}`
                                  : "Mở công việc"}
                              </span>
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </Link>
                          ) : instanceDetail.dntt_reference_number ? (
                            <span className="text-primary">{instanceDetail.dntt_reference_number}</span>
                          ) : (
                            <span className="text-tertiary">Độc lập</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Role-Specific Decision & Signing Action Bar */}
                  <ApprovalDecisionBar
                    instance={instanceDetail}
                    currentUserId={user?.id}
                    onUpdated={handleInstanceUpdated}
                    onOpenVoucher={() => setIsVoucherOpen(true)}
                  />

                  {/* Detail Sub-Tabs */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailSubTab("stepper")}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-xs-medium ${
                        detailSubTab === "stepper"
                          ? "border-accent-strong bg-accent-subtle text-accent-primary"
                          : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1"
                      }`}
                    >
                      <FileCheck2 className="size-3.5" aria-hidden="true" />
                      <span>Tiến độ các bước liên phòng ban</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailSubTab("diff")}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-xs-medium ${
                        detailSubTab === "diff"
                          ? "border-accent-strong bg-accent-subtle text-accent-primary"
                          : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1"
                      }`}
                    >
                      <Lock className="size-3.5" aria-hidden="true" />
                      <span>Hồ sơ đóng băng, Diff & Giải trình</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailSubTab("audit")}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-body-xs-medium ${
                        detailSubTab === "audit"
                          ? "border-accent-strong bg-accent-subtle text-accent-primary"
                          : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1"
                      }`}
                    >
                      <History className="size-3.5" aria-hidden="true" />
                      <span>Sổ cái kiểm toán bất biến ({instanceDetail.audit_logs.length})</span>
                    </button>
                  </div>

                  {detailSubTab === "stepper" && (
                    <ApprovalStepper round={latestRound} hasAdvisoryNotes={instanceDetail.has_advisory_notes} />
                  )}

                  {detailSubTab === "diff" && (
                    <ApprovalDiffViewer instance={instanceDetail} onSendClarification={handleClarifyInline} />
                  )}

                  {detailSubTab === "audit" && <AuditLedgerPanel instance={instanceDetail} />}
                </div>
              ) : null}
            </section>
          </div>
        </div>
      )}

      <CreateApprovalModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        defaultWorkspaceSlug={workspaceSlug}
        onCreated={async (created) => {
          setActiveTab("submitted");
          selectInstance(created.id);
          await mutateInbox();
        }}
      />

      <VoucherPreviewModal
        instanceId={instanceDetail?.id ?? (selectedInstanceId || null)}
        isOpen={isVoucherOpen}
        onClose={() => setIsVoucherOpen(false)}
      />
    </div>
  );

  if (workspaceSlug) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-surface-1">
        <PageHead title={t("home.workflows.page_title")} />
        <Header>
          <Header.LeftItem>
            <Breadcrumbs>
              <Breadcrumbs.Item
                component={
                  <BreadcrumbLink
                    label={t("sidebar.workflows")}
                    icon={<FileCheck2 className="size-4 text-tertiary" />}
                  />
                }
              />
            </Breadcrumbs>
          </Header.LeftItem>
        </Header>
        <div className="h-full w-full overflow-y-auto">{mainContent}</div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-y-auto bg-surface-1 text-primary">
      <PageHead title={t("home.workflows.page_title")} />
      <header className="sticky top-0 z-10 border-b border-subtle bg-surface-1">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 md:px-8">
          <Link
            to="/"
            aria-label="Trang chủ"
            className="rounded focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            <PlaneLockup className="h-6 w-auto" />
          </Link>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link
              to="/"
              className="rounded-md px-3 py-2 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
            >
              {t("home.personal_dashboard.back_to_overview")}
            </Link>
            <Link
              to="/dntt/manage/"
              className="rounded-md px-3 py-2 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
            >
              {t("home.dntt.nav_link")}
            </Link>
          </div>
        </div>
      </header>
      {mainContent}
    </div>
  );
});
