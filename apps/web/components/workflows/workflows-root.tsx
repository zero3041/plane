/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import { Link, useLocation, useNavigate, useNavigation, useSearchParams } from "react-router";
import useSWR, { useSWRConfig } from "swr";
import type { Dialog as BaseDialog } from "@base-ui/react/dialog";
import {
  AlertTriangle,
  Archive,
  Building2,
  Clock3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileStack,
  FileText,
  FolderOpen,
  Inbox,
  ListChecks,
  Lock,
  Plus,
  Search,
  Send,
  Settings2,
  Trash2,
  UserRoundCheck,
  X,
} from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogMain, DialogTitle } from "@makeplane/propel/components/dialog";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { PlaneLockup } from "@plane/blocks/icons";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import type {
  IApprovalInboxResponse,
  IApprovalInstanceDetail,
  IApprovalInstanceSummary,
  TApprovalInboxTab,
} from "@plane/types";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { useUser } from "@/hooks/store/user";
import { workflowService } from "@/services/workflow.service";
import { ApprovalDecisionBar } from "./approval-decision-bar";
import { ApprovalInboxQueue } from "./approval-inbox-queue";
// oxlint-disable-next-line import/no-unassigned-import -- Load styles for the approval desk.
import "./approval-inbox.css";
import { getVisibleInboxItems } from "./inbox-queue";
import { ApprovalStepper } from "./approval-stepper";
import { SignatureDelegationSettings } from "./signature-delegation-settings";
import { TemplateManager } from "./template-manager";
import { formatVndAmount, getActionTypeLabel, getInstanceStatusMeta } from "./workflow-helpers";
import { ShareWorkflowAccess, WORKFLOW_SCOPE_ACCESS_KEY, WorkflowAccessManager } from "./workflow-access";
import { MoveDraftToTrashButton, WorkflowTrash } from "./workflow-trash";

const inboxSections = [
  { key: "actionable", label: "Cần tôi duyệt", icon: Inbox },
  { key: "waiting", label: "Đang luân chuyển", icon: Clock3 },
  { key: "submitted", label: "Phiếu tôi trình", icon: Send },
  { key: "delegated", label: "Theo ủy quyền", icon: UserRoundCheck },
  { key: "all", label: "Tất cả hồ sơ", icon: FolderOpen },
] as const;
const adminSections = [
  { key: "completed", label: "Lịch sử trình ký", icon: Archive },
  { key: "access", label: "Quyền xem", icon: Eye },
  { key: "trash", label: "Thùng rác", icon: Trash2 },
  { key: "templates", label: "Mẫu quy trình", icon: FileStack },
  { key: "signature_settings", label: "Chữ ký & ủy quyền", icon: Settings2 },
] as const;
const sections = [...inboxSections, ...adminSections];
type WorkflowSection = (typeof sections)[number]["key"];
const emptyInbox: IApprovalInstanceSummary[] = [];

function isInboxTab(section: WorkflowSection): section is TApprovalInboxTab {
  return section === "completed" || inboxSections.some(({ key }) => key === section);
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
            Quá hạn xử lý
          </span>
        )}
      </div>
    </button>
  );
}

function ApprovalQuickPreview({
  instance,
  currentUserId,
  workspaceSlug,
  detailHref,
  voucherHref,
  onUpdated,
  onMovedToTrash,
  inDialog = false,
}: {
  instance: IApprovalInstanceDetail;
  currentUserId?: string;
  workspaceSlug?: string;
  detailHref: string;
  voucherHref: string;
  onUpdated: (updated: IApprovalInstanceDetail) => void | Promise<void>;
  onMovedToTrash?: (id: string) => void;
  inDialog?: boolean;
}) {
  const status = getInstanceStatusMeta(instance.status);
  const latestRound = instance.rounds[instance.rounds.length - 1];
  const Title = inDialog ? "h3" : "h2";
  const canTrash =
    instance.can_trash ??
    (instance.status === "DRAFT" && instance.current_round_number === 0 && instance.submitted_by.id === currentUserId);

  return (
    <div className={inDialog ? "space-y-4" : "space-y-4 rounded-2xl border border-subtle bg-surface-1 p-4 md:p-5"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono rounded bg-layer-1 px-2 py-0.5 text-caption-md-semibold text-primary">
              {instance.reference_code}
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-caption-sm-semibold ${status.badgeClass}`}>
              {status.label}
            </span>
            <span className="text-caption-sm-regular text-tertiary">Lần {instance.current_round_number}</span>
          </div>
          <Title className="text-h5-semibold break-words text-primary">{instance.title}</Title>
          <p className="text-caption-md-regular text-secondary">
            {instance.origin_workspace?.name || "Toàn hệ thống"} · {instance.template_name}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            to={voucherHref}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle px-3 text-caption-md-medium text-secondary hover:bg-layer-1"
          >
            <FileText className="size-3.5" aria-hidden="true" /> Phiếu A4
          </Link>
          <Link
            to={detailHref}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3 text-caption-md-semibold text-white hover:opacity-90"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" /> Xem chi tiết
          </Link>
          {canTrash && onMovedToTrash && <MoveDraftToTrashButton draft={instance} onMoved={onMovedToTrash} />}
          {inDialog && instance.can_share && (
            <ShareWorkflowAccess instanceId={instance.id} referenceCode={instance.reference_code} />
          )}
        </div>
      </header>

      <div className="grid gap-2 rounded-xl border border-subtle bg-surface-2 p-3 sm:grid-cols-3">
        <div>
          <p className="text-caption-sm-regular text-tertiary">Người trình</p>
          <p className="text-body-xs-semibold text-primary">{instance.submitted_by.display_name}</p>
        </div>
        <div>
          <p className="text-caption-sm-regular text-tertiary">Giá trị</p>
          <p className="text-body-xs-semibold text-accent-primary">
            {formatVndAmount(instance.total_amount, instance.currency)}
          </p>
        </div>
        <div>
          <p className="text-caption-sm-regular text-tertiary">Bước hiện tại</p>
          <p className="text-body-xs-semibold text-primary">{instance.current_stage_name || "Chưa kích hoạt"}</p>
        </div>
      </div>

      {instance.summary && (
        <div className="rounded-xl bg-layer-1/60 p-3">
          <p className="mb-1 text-caption-md-semibold text-secondary">Tóm tắt</p>
          <p className="line-clamp-4 text-body-xs-regular leading-5 whitespace-pre-wrap text-primary">
            {instance.summary}
          </p>
        </div>
      )}

      {(instance.my_actionable_task_id || instance.submitted_by.id === currentUserId) && (
        <ApprovalDecisionBar
          instance={instance}
          currentUserId={currentUserId}
          workspaceSlug={workspaceSlug}
          voucherHref={voucherHref}
          onUpdated={onUpdated}
          compact
        />
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-body-xs-semibold text-primary">Tiến độ duyệt</h3>
          <Link to={detailHref} className="text-caption-md-medium text-accent-primary hover:underline">
            Mở toàn bộ hồ sơ
          </Link>
        </div>
        {latestRound ? (
          <ApprovalStepper round={latestRound} hasAdvisoryNotes={instance.has_advisory_notes} compact />
        ) : (
          <p className="rounded-lg border border-dashed border-subtle p-3 text-caption-md-regular text-tertiary">
            Chưa có bước phê duyệt.
          </p>
        )}
      </section>
    </div>
  );
}

export interface WorkflowsRootProps {
  workspaceSlug?: string;
}

export const WorkflowsRoot = observer(function WorkflowsRoot({ workspaceSlug }: WorkflowsRootProps) {
  const { t } = useTranslation();
  const { data: user } = useUser();
  const [committedSearchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigation = useNavigation();
  const searchParams =
    navigation.location?.pathname === location.pathname
      ? new URLSearchParams(navigation.location.search)
      : committedSearchParams;
  const navigate = useNavigate();
  const { mutate } = useSWRConfig();

  const legacySelected = searchParams.get("selected");
  const urlInstanceId = searchParams.get("instance") || "";
  const activeSection = sections.find(({ key }) => key === searchParams.get("tab")) ?? inboxSections[0];
  const activeTab = activeSection.key;
  const baseHref = workspaceSlug ? `/${workspaceSlug}/workflows/` : "/workflows/";
  const filterWorkspaceSlug = searchParams.get("workspace") ?? workspaceSlug ?? "";
  const [searchQuery, setSearchQuery] = useState("");
  const sortParam = searchParams.get("sort");
  const sort = sortParam === "due" || sortParam === "oldest" ? sortParam : "";
  const overdueOnly = searchParams.get("overdue") === "1";
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery.trim());
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const inboxSearchRef = useRef<HTMLInputElement>(null);
  const previewOpener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (legacySelected) navigate(`${baseHref}${legacySelected}/`, { replace: true });
  }, [baseHref, legacySelected, navigate]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());
  const {
    data: scopeAccess,
    isLoading: scopeAccessLoading,
    error: scopeAccessError,
    mutate: reloadScopeAccess,
  } = useSWR(WORKFLOW_SCOPE_ACCESS_KEY, () => workflowService.getWorkflowAccess());
  const inboxTabParam = isInboxTab(activeTab) ? activeTab : "actionable";
  const {
    data: inboxData,
    error: inboxError,
    isLoading: inboxLoading,
    mutate: mutateInbox,
  } = useSWR(
    ["WORKFLOW_INBOX", inboxTabParam, filterWorkspaceSlug, debouncedQuery],
    () =>
      workflowService.getInbox({
        tab: inboxTabParam,
        workspace_slug: filterWorkspaceSlug || undefined,
        q: debouncedQuery || undefined,
      }),
    { revalidateOnFocus: true }
  );

  const queueLoading = inboxLoading || debouncedQuery !== searchQuery.trim();
  const inboxItems = queueLoading ? emptyInbox : (inboxData?.results ?? emptyInbox);
  const visibleItems = getVisibleInboxItems(inboxItems, sort || "default", overdueOnly);
  const selectedInstanceId = urlInstanceId || (activeTab === "completed" ? inboxItems[0]?.id || "" : "");

  const {
    data: instanceDetail,
    error: instanceDetailError,
    isLoading: detailLoading,
    mutate: mutateInstanceDetail,
  } = useSWR(
    selectedInstanceId && isInboxTab(activeTab) ? ["WORKFLOW_INSTANCE", selectedInstanceId] : null,
    () => workflowService.getInstance(selectedInstanceId),
    { revalidateOnFocus: true, shouldRetryOnError: false }
  );

  const updateFilters = (changes: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    next.delete("instance");
    next.delete("selected");
    for (const [key, value] of Object.entries(changes)) {
      if (value || key === "workspace") next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const updateSearch = (value: string) => {
    setSearchQuery(value);
    if (urlInstanceId) updateFilters({});
  };

  const clearFilters = () => {
    setSearchQuery("");
    updateFilters({ workspace: "", overdue: "", sort: "" });
  };

  const sectionHref = (key: WorkflowSection) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", key);
    next.delete("instance");
    next.delete("selected");
    if (key === "completed" || !isInboxTab(key)) {
      next.delete("overdue");
      next.delete("sort");
    }
    return `?${next}`;
  };

  const selectInstance = (id: string) => {
    if (id === selectedInstanceId) return;
    if (activeTab !== "completed") {
      previewOpener.current = document.getElementById(`approval-inbox-row-${id}`);
    }
    const next = new URLSearchParams(searchParams);
    next.set("instance", id);
    next.set("tab", activeTab);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const closePreview = () => updateFilters({});

  // DialogContent forwards the popup's focus props to Base UI.
  const previewFocus = {
    initialFocus: previewCloseRef,
    finalFocus: () => (previewOpener.current?.isConnected ? previewOpener.current : inboxSearchRef.current),
  } satisfies Pick<BaseDialog.Popup.Props, "initialFocus" | "finalFocus">;

  const detailHref = (id: string) => {
    const params = new URLSearchParams({ returnTab: activeTab, returnInstance: id });
    if (filterWorkspaceSlug) params.set("returnWorkspace", filterWorkspaceSlug);
    return `${baseHref}${id}/?${params}`;
  };

  const handleInstanceUpdated = async (updated: IApprovalInstanceDetail) => {
    await Promise.all([
      mutate(["WORKFLOW_INSTANCE", updated.id], updated, { revalidate: false }),
      mutate((key) => Array.isArray(key) && key[0] === "WORKFLOW_INBOX"),
    ]);
  };

  const handleDraftMovedToTrash = (id: string) => {
    if (
      window.location.pathname === location.pathname &&
      new URLSearchParams(window.location.search).get("instance") === id
    ) {
      closePreview();
    }
    void mutate(["WORKFLOW_INSTANCE", id], undefined, { revalidate: false });
    void mutate<IApprovalInboxResponse>(
      (key) => Array.isArray(key) && key[0] === "WORKFLOW_INBOX",
      (current) => current && { ...current, results: current.results.filter((item) => item.id !== id) }
    );
    void mutate((key) => Array.isArray(key) && key[0] === "WORKFLOW_TRASH");
  };

  const createNewWorkflowHref = `${baseHref}new/`;
  const selectedVoucherHref = instanceDetail ? `${baseHref}${instanceDetail.id}/voucher/` : "";

  const workspaceFilter = (className: string) => (
    <select
      aria-label="Lọc theo phòng ban"
      value={filterWorkspaceSlug}
      onChange={(event) => updateFilters({ workspace: event.target.value })}
      className={className}
    >
      <option value="">Tất cả phòng ban</option>
      {filterWorkspaceSlug && !directory?.workspaces.some(({ slug }) => slug === filterWorkspaceSlug) && (
        <option value={filterWorkspaceSlug}>{filterWorkspaceSlug}</option>
      )}
      {directory?.workspaces.map((workspace) => (
        <option key={workspace.id} value={workspace.slug}>
          {workspace.name}
        </option>
      ))}
    </select>
  );

  const preview = instanceDetailError ? (
    <div role="alert" className="space-y-3 rounded-xl border border-subtle bg-surface-1 p-5">
      <p className="text-body-sm-semibold text-danger-primary">Không tải được phần xem nhanh.</p>
      <button type="button" onClick={() => void mutateInstanceDetail()} className="approval-desk-control">
        Thử tải lại
      </button>
    </div>
  ) : detailLoading ? (
    <p role="status" className="p-5 text-body-xs-regular text-secondary">
      Đang tải hồ sơ…
    </p>
  ) : instanceDetail ? (
    <ApprovalQuickPreview
      key={instanceDetail.id}
      instance={instanceDetail}
      currentUserId={user?.id}
      workspaceSlug={workspaceSlug}
      detailHref={detailHref(instanceDetail.id)}
      voucherHref={selectedVoucherHref}
      onUpdated={handleInstanceUpdated}
      onMovedToTrash={activeTab !== "completed" ? handleDraftMovedToTrash : undefined}
      inDialog={activeTab !== "completed"}
    />
  ) : null;

  const renderSection = ({ key, label, icon: Icon }: (typeof sections)[number]) => (
    <Link
      key={key}
      to={sectionHref(key)}
      aria-current={activeTab === key ? "page" : undefined}
      className="approval-desk-nav-link"
      preventScrollReset
    >
      <Icon className="size-4" aria-hidden="true" />
      <span>{label}</span>
      {isInboxTab(key) && inboxData && <span className="approval-desk-nav-count">{inboxData.counts[key]}</span>}
    </Link>
  );

  const renderMobileSection = ({ key, label }: (typeof sections)[number]) => (
    <option key={key} value={key}>
      {label}
      {isInboxTab(key) && inboxData ? ` (${inboxData.counts[key]})` : ""}
    </option>
  );

  const isFiltered = Boolean(searchQuery || filterWorkspaceSlug || overdueOnly);
  const total = inboxData?.counts[inboxTabParam] ?? 0;
  const canManageScopes = scopeAccess?.can_manage_scopes === true;
  const visibleAdminSections = adminSections.filter(({ key }) => key !== "access" || canManageScopes);
  const unavailableAccessSection = activeTab === "access" && !canManageScopes;
  const Content = workspaceSlug ? "div" : "main";
  const mainContent = (
    <div className="approval-desk">
      <div className="approval-desk-heading">
        <div className="space-y-2">
          <h1 className="text-primary">Điều hành trình ký</h1>
          <p className="text-body-sm-regular text-secondary">Theo dõi hồ sơ, thời hạn và việc cần xử lý.</p>
        </div>
        <Link
          to={createNewWorkflowHref}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-accent-primary px-3.5 text-body-xs-semibold text-white hover:opacity-90"
        >
          <Plus className="size-4" aria-hidden="true" />
          {t("home.workflows.new_request")}
        </Link>
      </div>

      <div className="approval-desk-shell">
        <nav aria-label="Điều hướng trình ký" className="approval-desk-nav">
          <select
            aria-label="Chọn hàng đợi hoặc mục quản lý"
            value={unavailableAccessSection ? "" : activeTab}
            onChange={(event) => {
              const section = sections.find(({ key }) => key === event.target.value);
              if (section) navigate(sectionHref(section.key), { preventScrollReset: true });
            }}
            className="approval-desk-control approval-desk-mobile-nav"
          >
            {unavailableAccessSection && (
              <option value="" disabled>
                Chọn mục
              </option>
            )}
            <optgroup label="Hàng đợi hồ sơ">{inboxSections.map(renderMobileSection)}</optgroup>
            <optgroup label="Quản lý">{visibleAdminSections.map(renderMobileSection)}</optgroup>
          </select>
          <div className="approval-desk-nav-group">
            <p className="approval-desk-nav-label">Hàng đợi hồ sơ</p>
            {inboxSections.map(renderSection)}
          </div>
          <div className="approval-desk-nav-group">
            <p className="approval-desk-nav-label">Quản lý</p>
            {visibleAdminSections.map(renderSection)}
          </div>
        </nav>

        <Content className="approval-desk-main">
          {activeTab === "templates" ? (
            <div className="p-4">
              <TemplateManager />
            </div>
          ) : activeTab === "signature_settings" ? (
            <div className="p-4">
              <SignatureDelegationSettings />
            </div>
          ) : activeTab === "access" ? (
            canManageScopes ? (
              <WorkflowAccessManager />
            ) : scopeAccessLoading ? (
              <p role="status" className="approval-inbox-empty text-body-sm-regular text-secondary">
                Đang kiểm tra quyền quản lý…
              </p>
            ) : scopeAccessError ? (
              <div role="alert" className="approval-inbox-empty">
                <p className="text-body-sm-semibold text-danger-primary">Không kiểm tra được quyền quản lý.</p>
                <button type="button" className="approval-desk-control" onClick={() => void reloadScopeAccess()}>
                  Thử tải lại
                </button>
              </div>
            ) : (
              <p className="approval-inbox-empty text-body-sm-regular text-secondary">
                Bạn không có quyền quản lý quyền xem.
              </p>
            )
          ) : activeTab === "trash" ? (
            <WorkflowTrash
              key={filterWorkspaceSlug}
              workspaceSlug={filterWorkspaceSlug}
              workspaceFilter={workspaceFilter("approval-desk-control sm:max-w-44")}
            />
          ) : activeTab === "completed" ? (
            <div className="p-4">
              <h2 className="mb-4 text-h5-semibold text-primary">Lịch sử trình ký</h2>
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
                      onChange={(e) => updateSearch(e.target.value)}
                      placeholder="Tìm theo mã phiếu TK-..., tiêu đề tờ trình, số ĐNTT..."
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 pr-3 pl-9 text-body-xs-regular text-primary placeholder:text-placeholder"
                    />
                  </label>

                  {workspaceFilter(
                    "h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                  )}
                </div>

                {/* Master-Detail Split Layout */}
                <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
                  {/* Left Master List */}
                  <aside aria-label="Danh sách phiếu trình ký" className="space-y-2.5">
                    {queueLoading ? (
                      <div className="rounded-xl border border-subtle bg-surface-1 p-6 text-center text-body-xs-regular text-secondary">
                        Đang tải hộp thư trình ký...
                      </div>
                    ) : inboxItems.length === 0 ? (
                      <div className="space-y-3 rounded-xl border border-dashed border-subtle bg-surface-1 p-6 text-center">
                        <p className="text-body-sm-regular text-secondary">
                          Không có phiếu trình ký nào trong danh mục này.
                        </p>
                        <Link
                          to={createNewWorkflowHref}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-3 text-body-xs-semibold text-primary transition-colors hover:bg-layer-1"
                        >
                          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{t("home.workflows.new_request")}</span>
                        </Link>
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

                  {/* Quick preview: opening a row stays in the dashboard; full details are explicit. */}
                  <section aria-label="Xem nhanh phiếu trình ký" className="min-w-0">
                    {!selectedInstanceId ? (
                      <div className="rounded-xl border border-dashed border-subtle bg-surface-1 p-12 text-center text-body-sm-regular text-tertiary">
                        Chọn phiếu bên trái để xem nhanh nội dung và tiến độ. Dùng “Xem chi tiết” để mở hồ sơ đầy đủ.
                      </div>
                    ) : (
                      preview
                    )}
                  </section>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-5 pb-4">
                <h2 className="flex items-center gap-2 text-h5-semibold text-primary">
                  <ListChecks className="size-5 text-accent-primary" aria-hidden="true" />
                  {activeSection.label}
                </h2>
                {!queueLoading && inboxData && (
                  <p role="status" className="text-caption-md-medium text-secondary tabular-nums">
                    {overdueOnly || total > inboxItems.length ? `${visibleItems.length} / ${total}` : total} hồ sơ
                  </p>
                )}
              </div>

              <div className="approval-desk-toolbar">
                <label className="approval-desk-search-field relative min-w-40 flex-1">
                  <span className="sr-only">Tìm hồ sơ</span>
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-tertiary"
                    aria-hidden="true"
                  />
                  <input
                    ref={inboxSearchRef}
                    type="search"
                    value={searchQuery}
                    onChange={(event) => updateSearch(event.target.value)}
                    placeholder="Tìm theo mã, tiêu đề hoặc số ĐNTT"
                    className="approval-desk-control approval-desk-search w-full"
                  />
                </label>
                {workspaceFilter("approval-desk-control sm:max-w-44")}
                <select
                  aria-label="Sắp xếp hồ sơ"
                  value={sort}
                  onChange={(event) => updateFilters({ sort: event.target.value })}
                  className="approval-desk-control"
                >
                  <option value="">Mới cập nhật</option>
                  <option value="due">Hạn gần nhất</option>
                  <option value="oldest">Lâu chưa cập nhật</option>
                </select>
                <button
                  type="button"
                  aria-pressed={overdueOnly}
                  onClick={() => updateFilters({ overdue: overdueOnly ? "" : "1" })}
                  className="approval-desk-control inline-flex items-center gap-1.5"
                >
                  <Clock3 className="size-4" aria-hidden="true" /> Quá hạn
                </button>
              </div>

              <section aria-label="Hàng đợi hồ sơ" aria-busy={queueLoading} className="approval-desk-queue">
                {queueLoading ? (
                  <p role="status" className="approval-inbox-empty text-body-xs-regular text-secondary">
                    Đang tải hồ sơ…
                  </p>
                ) : inboxError && !inboxData ? (
                  <div role="alert" className="approval-inbox-empty">
                    <p className="text-body-sm-semibold text-danger-primary">Không tải được danh sách hồ sơ.</p>
                    <button type="button" onClick={() => void mutateInbox()} className="approval-desk-control">
                      Thử tải lại
                    </button>
                  </div>
                ) : (
                  <>
                    <ApprovalInboxQueue
                      items={visibleItems}
                      selectedId={selectedInstanceId}
                      onSelect={selectInstance}
                      emptyAction={
                        isFiltered ? (
                          <button type="button" className="approval-desk-control" onClick={clearFilters}>
                            Xóa bộ lọc
                          </button>
                        ) : undefined
                      }
                    />
                    {total > inboxItems.length && (
                      <p className="border-t border-subtle p-3 text-caption-md-regular text-secondary">
                        Danh sách giới hạn ở {inboxItems.length} hồ sơ mới cập nhật nhất. Dùng tìm kiếm hoặc lọc phòng
                        ban để thu hẹp kết quả.
                      </p>
                    )}
                  </>
                )}
              </section>

              <Dialog
                open={Boolean(selectedInstanceId)}
                onOpenChange={(open) => {
                  if (!open) closePreview();
                }}
              >
                <DialogContent size="lg" data-workflow-preview="" {...previewFocus}>
                  <DialogMain>
                    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-subtle pb-2">
                      <DialogTitle>Xem nhanh hồ sơ</DialogTitle>
                      <button
                        ref={previewCloseRef}
                        type="button"
                        aria-label="Đóng xem nhanh"
                        onClick={closePreview}
                        className="grid size-8 shrink-0 place-items-center rounded-md text-secondary hover:bg-layer-1 hover:text-primary"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </header>
                    <DialogBody tabIndex={0}>{preview}</DialogBody>
                  </DialogMain>
                </DialogContent>
              </Dialog>
            </>
          )}
        </Content>
      </div>
    </div>
  );

  if (workspaceSlug) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-canvas">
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
    <div className="h-screen overflow-y-auto bg-canvas text-primary">
      <PageHead title={t("home.workflows.page_title")} />
      <header className="sticky top-0 z-10 border-b border-subtle bg-surface-1">
        <div className="mx-auto flex h-16 max-w-[94rem] items-center justify-between gap-4 px-4 md:px-8">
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
