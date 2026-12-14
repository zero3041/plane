/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  GitFork,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type {
  IApprovalUserSummary,
  IApprovalWorkspaceSummary,
  IWorkflowDirectoryResponse,
  IWorkflowNodeDefinition,
  IWorkflowStageDefinition,
  IWorkflowTemplate,
  TApprovalQuorumMode,
  TWorkflowEntityScope,
} from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import {
  QUICK_ROUTE_RECIPES,
  applyNodeSigningPreset,
  buildQuickRouteRecipe,
  cloneTemplateStages,
  filterDirectoryUsers,
  formatUserPreviewChip,
  formatVndAmount,
  getNodeSigningPreset,
  getQuorumShortLabel,
  getResolverTypeLabel,
  getSigningPresetMeta,
  getWorkflowErrorMessage,
  insertBatchDepartments,
  insertCommitteeNodeAtSlot,
  insertOrgRolePresetAtSlot,
  moveStageOrder,
  removeNodeRespectingGovernance,
  removeStageRespectingGovernance,
  resolveNodeApproverPreview,
  stageHasLockedGovernance,
  withStableKeys,
} from "./workflow-helpers";
import type {
  TInsertionSlotTarget,
  TNodeSigningPreset,
  TQuickRouteRecipeKey,
  TSmartOrgRolePresetKey,
} from "./workflow-helpers";

export interface RouteComposerProps {
  stages: IWorkflowStageDefinition[];
  onChange: (nextStages: IWorkflowStageDefinition[]) => void;
  directory: IWorkflowDirectoryResponse | undefined;
  originWorkspaceSlug: string;
  numericAmount: number;
  requireExecutive: boolean;
  templateName?: string;
  templateEntityScope?: TWorkflowEntityScope;
  baseTemplateStages?: readonly IWorkflowStageDefinition[];
  isModifiedFromDefault?: boolean;
  onResetToDefault: () => void;
  onTemplateSaved?: (createdTemplate: IWorkflowTemplate) => void | Promise<void>;
}

type TNodeResolverTab = "DIRECT_MANAGER" | "DEPT_MANAGERS" | "EXPLICIT_USERS";
type TInsertPaletteTab = "batch_depts" | "org_roles" | "committee";

const QUORUM_OPTIONS: ReadonlyArray<{ mode: TApprovalQuorumMode; label: string }> = [
  { mode: "ANY_ONE", label: "1 đại diện" },
  { mode: "ALL", label: "100% đồng thuận" },
  { mode: "MAJORITY", label: "Quá bán >50%" },
  { mode: "COUNT", label: "Đủ K người" },
];

function getNodeResolverTab(node: IWorkflowNodeDefinition): TNodeResolverTab {
  if (node.resolver_type === "DIRECT_MANAGER") return "DIRECT_MANAGER";
  if (node.resolver_type === "EXPLICIT_USERS") return "EXPLICIT_USERS";
  return "DEPT_MANAGERS";
}

function buildGeneratedTemplateCode(rawName: string): string {
  const ascii = rawName
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/đ/gi, "d")
    .toUpperCase()
    .replaceAll(/[^A-Z0-9]+/g, "_")
    .replaceAll(/^_+|_+$/g, "")
    .slice(0, 24);
  const suffix = String(Date.now()).slice(-4);
  return `LUONG_${ascii || "TUY_CHON"}_${suffix}`;
}

function collectKnownUsersMap(
  directory: IWorkflowDirectoryResponse | undefined,
  extraUsers: readonly IApprovalUserSummary[]
): Map<string, IApprovalUserSummary> {
  const map = new Map<string, IApprovalUserSummary>();
  if (directory?.my_direct_manager) {
    map.set(directory.my_direct_manager.id, directory.my_direct_manager);
  }
  for (const ws of directory?.workspaces ?? []) {
    for (const mgr of ws.managers ?? []) {
      map.set(mgr.id, mgr);
    }
  }
  for (const u of directory?.users ?? []) {
    map.set(u.id, u);
  }
  for (const u of extraUsers) {
    map.set(u.id, u);
  }
  return map;
}

function QuorumModeControls({
  quorumMode,
  quorumRequired,
  disabled = false,
  onChange,
}: {
  quorumMode: TApprovalQuorumMode;
  quorumRequired: number;
  disabled?: boolean;
  onChange: (nextMode: TApprovalQuorumMode, nextRequired: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-subtle bg-surface-2 p-0.5">
        {QUORUM_OPTIONS.map((opt) => {
          const isSelected = quorumMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              disabled={disabled}
              onClick={() => onChange(opt.mode, opt.mode === "COUNT" ? Math.max(2, quorumRequired) : 1)}
              className={`rounded px-2 py-1 text-caption-sm-medium transition-colors disabled:opacity-60 ${
                isSelected ? "bg-accent-primary text-white" : "text-secondary hover:text-primary"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {quorumMode === "COUNT" && (
        <label className="inline-flex items-center gap-1.5 text-caption-sm-medium text-secondary">
          <span>Số người tối thiểu (K):</span>
          <input
            type="number"
            min="1"
            max="50"
            disabled={disabled}
            value={Math.max(1, quorumRequired)}
            onChange={(e) => onChange("COUNT", Math.max(1, Number(e.target.value) || 1))}
            className="h-7 w-16 rounded border border-subtle bg-surface-1 px-2 text-caption-sm-semibold text-primary tabular-nums"
          />
        </label>
      )}
    </div>
  );
}

interface DepartmentPersonPickerProps {
  defaultDepartmentSlug: string;
  directory: IWorkflowDirectoryResponse | undefined;
  selectedUserIds: string[];
  disabled?: boolean;
  onChangeUsers: (nextIds: string[]) => void;
}

function DepartmentPersonPicker({
  defaultDepartmentSlug,
  directory,
  selectedUserIds,
  disabled = false,
  onChangeUsers,
}: DepartmentPersonPickerProps) {
  const [filterDeptSlug, setFilterDeptSlug] = useState(defaultDepartmentSlug);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    setFilterDeptSlug(defaultDepartmentSlug);
  }, [defaultDepartmentSlug]);

  const trimmedSearch = searchQuery.trim();
  const shouldFetchScoped = !disabled && Boolean(filterDeptSlug || trimmedSearch);

  const { data: scopedDirectory } = useSWR(
    shouldFetchScoped ? ["WORKFLOW_DIRECTORY_SEARCH", filterDeptSlug, trimmedSearch] : null,
    () =>
      workflowService.getDirectory({
        workspace_slug: filterDeptSlug || undefined,
        q: trimmedSearch || undefined,
      }),
    { keepPreviousData: true }
  );

  const knownUsersMap = useMemo(
    () => collectKnownUsersMap(directory, scopedDirectory?.users ?? []),
    [directory, scopedDirectory?.users]
  );

  const candidateUsers = useMemo(() => {
    if (shouldFetchScoped && scopedDirectory?.users) {
      return filterDirectoryUsers(scopedDirectory.users, filterDeptSlug, trimmedSearch);
    }
    return filterDirectoryUsers(directory?.users ?? [], filterDeptSlug, trimmedSearch);
  }, [directory?.users, filterDeptSlug, scopedDirectory?.users, shouldFetchScoped, trimmedSearch]);

  const toggleUser = (userId: string) => {
    if (disabled) return;
    if (selectedUserIds.includes(userId)) {
      onChangeUsers(selectedUserIds.filter((id) => id !== userId));
    } else {
      onChangeUsers([...selectedUserIds, userId]);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-subtle bg-surface-1 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {selectedUserIds.length === 0 ? (
          <span className="text-caption-sm-medium text-warning-primary">
            Chưa chọn cán bộ ký duyệt — tìm &amp; chọn từ danh bạ 834 nhân sự bên dưới.
          </span>
        ) : (
          selectedUserIds.map((uid) => {
            const found = knownUsersMap.get(uid);
            const label = found ? formatUserPreviewChip(found) : uid;
            return (
              <span
                key={uid}
                className="inline-flex items-center gap-1 rounded-full border border-accent-strong/30 bg-accent-subtle px-2 py-0.5 text-caption-sm-medium text-accent-primary"
              >
                <span className="max-w-56 truncate">{label}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => toggleUser(uid)}
                    aria-label={`Bỏ chọn ${label}`}
                    className="rounded-full p-0.5 hover:bg-surface-1"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                )}
              </span>
            );
          })
        )}
      </div>

      {!disabled && (
        <>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,11rem)_1fr]">
            <select
              aria-label="Lọc cán bộ theo phòng ban"
              value={filterDeptSlug}
              onChange={(e) => setFilterDeptSlug(e.target.value)}
              className="h-8 w-full rounded border border-subtle bg-surface-2 px-2 text-caption-sm-regular text-primary"
            >
              <option value="">Tất cả 12 phòng ban</option>
              {(directory?.workspaces ?? []).map((ws) => (
                <option key={ws.id} value={ws.slug}>
                  {ws.name}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-tertiary"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Tìm kiếm cán bộ theo mã nhân viên, họ tên, chức danh"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm Mã NV VMxxxx, Họ tên, Chức danh..."
                className="h-8 w-full rounded border border-subtle bg-surface-2 pr-2.5 pl-8 text-caption-sm-regular text-primary"
              />
            </div>
          </div>

          <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-subtle bg-surface-2 p-1.5">
            {candidateUsers.length === 0 ? (
              <p className="px-2 py-2 text-center text-caption-sm-regular text-tertiary">
                Không tìm thấy nhân sự phù hợp bộ lọc hiện tại.
              </p>
            ) : (
              candidateUsers.slice(0, 35).map((user) => {
                const isSelected = selectedUserIds.includes(user.id);
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => toggleUser(user.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-caption-sm-regular transition-colors ${
                      isSelected ? "bg-accent-subtle text-accent-primary" : "text-primary hover:bg-surface-1"
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      <strong className="font-medium">{user.display_name}</strong>
                      {user.employee_code ? (
                        <span className="font-mono ml-1.5 text-secondary">{user.employee_code}</span>
                      ) : null}
                      {user.job_title ? <span className="text-tertiary"> · {user.job_title}</span> : null}
                      {user.department_name ? <span className="text-tertiary"> ({user.department_name})</span> : null}
                    </span>
                    <span
                      className={`inline-flex size-4 shrink-0 items-center justify-center rounded border ${
                        isSelected ? "border-accent-strong bg-accent-primary text-white" : "border-subtle bg-surface-1"
                      }`}
                    >
                      {isSelected && <Check className="size-3" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

interface InsertNodePanelProps {
  slot: TInsertionSlotTarget;
  slotLabel: string;
  directory: IWorkflowDirectoryResponse | undefined;
  originWorkspaceSlug: string;
  participatingSlugs: ReadonlySet<string>;
  onInsertStages: (computeNext: (prev: IWorkflowStageDefinition[]) => IWorkflowStageDefinition[], notice: string) => void;
  onClose: () => void;
}

function InsertNodePanel({
  slot,
  slotLabel,
  directory,
  originWorkspaceSlug,
  participatingSlugs,
  onInsertStages,
  onClose,
}: InsertNodePanelProps) {
  const [activeTab, setActiveTab] = useState<TInsertPaletteTab>("batch_depts");
  const [selectedDeptSlugs, setSelectedDeptSlugs] = useState<string[]>([]);
  const [batchPreset, setBatchPreset] = useState<TNodeSigningPreset>("CO_SIGN_ADVISORY");

  // Tab 3: Committee / Explicit Staff state
  const [committeeName, setCommitteeName] = useState("Hội đồng Nghiệm thu Liên phòng");
  const [committeePreset, setCommitteePreset] = useState<TNodeSigningPreset>("REVIEW_INITIAL");
  const [committeeQuorumMode, setCommitteeQuorumMode] = useState<TApprovalQuorumMode>("MAJORITY");
  const [committeeQuorumRequired, setCommitteeQuorumRequired] = useState<number>(2);
  const [committeeUserIds, setCommitteeUserIds] = useState<string[]>([]);

  const workspaces = directory?.workspaces ?? [];
  const originWs = workspaces.find((w) => w.slug === originWorkspaceSlug);

  const toggleDept = (slug: string) => {
    setSelectedDeptSlugs((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));
  };

  const selectedWorkspaces = useMemo(
    () =>
      selectedDeptSlugs
        .map((slug) => workspaces.find((w) => w.slug === slug))
        .filter((w): w is IApprovalWorkspaceSummary => Boolean(w)),
    [selectedDeptSlugs, workspaces]
  );

  const handleBatchInsert = (layout: "parallel" | "sequential") => {
    if (selectedWorkspaces.length === 0) return;
    const names = selectedWorkspaces.map((w) => w.name).join(", ");
    onInsertStages(
      (prev) =>
        insertBatchDepartments(prev, selectedWorkspaces, {
          layout,
          slot,
          preset: batchPreset,
        }),
      layout === "parallel"
        ? `Đã ghép song song ${selectedWorkspaces.length} đơn vị (${names}).`
        : `Đã tách thành ${selectedWorkspaces.length} bước nối tiếp (${names}).`
    );
  };

  const handleInsertOrgRole = (roleKey: TSmartOrgRolePresetKey, roleLabel: string) => {
    onInsertStages(
      (prev) => insertOrgRolePresetAtSlot(prev, roleKey, slot, workspaces, originWorkspaceSlug),
      `Đã chèn chốt "${roleLabel}" vào luồng ký.`
    );
  };

  const handleInsertCommittee = () => {
    if (committeeUserIds.length === 0) return;
    onInsertStages(
      (prev) =>
        insertCommitteeNodeAtSlot(
          prev,
          {
            nodeName: committeeName,
            preset: committeePreset,
            quorumMode: committeeQuorumMode,
            quorumRequired: committeeQuorumRequired,
            explicitUserIds: committeeUserIds,
          },
          slot
        ),
      `Đã chèn "${committeeName.trim() || "Hội đồng"}" (${committeeUserIds.length} cán bộ).`
    );
  };

  const orgRoleCards: Array<{ key: TSmartOrgRolePresetKey; title: string; subtitle: string; badge: string }> = [
    {
      key: "DIRECT_MANAGER",
      title: "Quản lý trực tiếp của tôi",
      subtitle: directory?.my_direct_manager
        ? `Người nhận: ${formatUserPreviewChip(directory.my_direct_manager)}`
        : "Định tuyến tự động theo cây quản lý trực tiếp HR",
      badge: "Mức 1 · Ký nháy",
    },
    {
      key: "ORIGIN_WORKSPACE_ADMIN",
      title: `Trưởng đơn vị trình${originWs ? ` (${originWs.name})` : ""}`,
      subtitle: originWs?.managers?.length
        ? `Lãnh đạo: ${originWs.managers.map((m) => m.display_name).join(", ")}`
        : "Cấp quản lý phòng ban khởi tạo hồ sơ",
      badge: "Cấp Trưởng phòng",
    },
    {
      key: "ACCOUNTING_BUDGET_CONTROL",
      title: "Phòng Kế toán Kiểm soát Ngân sách",
      subtitle: "Chốt kiểm soát dự toán, chứng từ & định mức chi phí",
      badge: "Kiểm soát bắt buộc",
    },
    {
      key: "HCTH_LEGAL_REVIEW",
      title: "Phòng HCTH Rà soát Pháp lý",
      subtitle: "Lấy ý kiến về điều khoản hợp đồng, thể thức và quy chế nội bộ",
      badge: "Rà soát pháp lý",
    },
    {
      key: "CLERICAL_SEAL",
      title: "Văn thư HCTH Cấp số & Ban hành",
      subtitle: "Cấp số công văn/quyết định chính thức & đóng dấu lưu trữ",
      badge: "Cấp số & Đóng dấu",
    },
    {
      key: "EXECUTIVE_FINAL_APPROVE",
      title: "Ban Giám Đốc Phê duyệt Cuối",
      subtitle: "Chốt phê duyệt chính thức cấp Lãnh đạo Công ty",
      badge: "Ký duyệt cuối",
    },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-accent-strong bg-surface-1 p-3.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-6 items-center justify-center rounded-full bg-accent-subtle text-accent-primary">
            <Plus className="size-3.5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-body-xs-semibold text-primary">Bảng Chèn Luồng Thông Minh · {slotLabel}</p>
            <p className="text-caption-sm-regular text-tertiary">
              Chọn nhiều phòng ban cùng lúc, chèn vai trò tổ chức hoặc lập hội đồng biểu quyết đa bên
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-subtle bg-surface-2 px-2.5 text-caption-sm-medium text-secondary hover:text-primary"
        >
          <X className="size-3.5" aria-hidden="true" />
          <span>Thu gọn</span>
        </button>
      </div>

      {/* 3 Palette Mode Tabs */}
      <div className="grid gap-1.5 sm:grid-cols-3" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "batch_depts"}
          onClick={() => setActiveTab("batch_depts")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-caption-md-semibold transition-colors ${
            activeTab === "batch_depts"
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
          }`}
        >
          <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span>1. Chọn Nhiều Phòng Ban</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "org_roles"}
          onClick={() => setActiveTab("org_roles")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-caption-md-semibold transition-colors ${
            activeTab === "org_roles"
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
          }`}
        >
          <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
          <span>2. Vai Trò Tổ Chức Nhanh</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "committee"}
          onClick={() => setActiveTab("committee")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-caption-md-semibold transition-colors ${
            activeTab === "committee"
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
          }`}
        >
          <Users className="size-3.5 shrink-0" aria-hidden="true" />
          <span>3. Hội Đồng / Đích Danh</span>
        </button>
      </div>

      {/* Tab 1: Batch Multi-Department */}
      {activeTab === "batch_depts" && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {workspaces.map((ws) => {
              const isTicked = selectedDeptSlugs.includes(ws.slug);
              const alreadyInRoute = participatingSlugs.has(ws.slug);
              const leadManager = ws.managers?.[0];
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => toggleDept(ws.slug)}
                  className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-left transition-colors ${
                    isTicked
                      ? "border-accent-strong bg-accent-subtle/45 ring-1 ring-accent-strong"
                      : "border-subtle bg-surface-2 hover:border-strong hover:bg-layer-1"
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="truncate text-caption-md-semibold text-primary">{ws.name}</span>
                      {alreadyInRoute && (
                        <span className="rounded bg-success-subtle px-1.5 py-0.5 text-[10px] font-medium text-success-primary">
                          Đã có
                        </span>
                      )}
                    </div>
                    <p className="truncate text-caption-sm-regular text-secondary">
                      {leadManager ? `QL: ${leadManager.display_name}` : "Ban quản lý đơn vị"}
                    </p>
                    {ws.members_count !== undefined && (
                      <p className="text-caption-sm-regular text-tertiary">{ws.members_count} nhân sự</p>
                    )}
                  </div>
                  <span
                    className={`mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded border ${
                      isTicked ? "border-accent-strong bg-accent-primary text-white" : "border-subtle bg-surface-1"
                    }`}
                  >
                    {isTicked && <Check className="size-3" aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-subtle bg-surface-2 p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption-md-semibold text-primary">
                Đã chọn: <strong className="text-accent-primary">{selectedDeptSlugs.length}</strong> phòng ban
              </span>
              {selectedDeptSlugs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDeptSlugs([])}
                  className="text-caption-sm-medium text-tertiary hover:text-primary"
                >
                  Bỏ chọn hết
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 text-caption-sm-medium text-secondary">
                <span>Vai trò mặc định:</span>
                <select
                  value={batchPreset}
                  onChange={(e) => setBatchPreset(e.target.value as TNodeSigningPreset)}
                  className="h-7 rounded border border-subtle bg-surface-1 px-2 text-caption-sm-medium text-primary"
                >
                  <option value="CO_SIGN_ADVISORY">Tham gia ý kiến</option>
                  <option value="REVIEW_INITIAL">Ký nháy thẩm định</option>
                  <option value="MANDATORY_VETO">Kiểm soát bắt buộc</option>
                  <option value="FINAL_APPROVE">Ký duyệt chính thức</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedDeptSlugs.length === 0}
                onClick={() => handleBatchInsert("parallel")}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3 text-caption-md-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
              >
                <GitFork className="size-3.5" aria-hidden="true" />
                <span>Ghép tất cả duyệt SONG SONG</span>
              </button>

              <button
                type="button"
                disabled={selectedDeptSlugs.length === 0}
                onClick={() => handleBatchInsert("sequential")}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-accent-strong bg-surface-1 px-3 text-caption-md-semibold text-accent-primary transition-colors hover:bg-accent-subtle disabled:opacity-45"
              >
                <Layers className="size-3.5" aria-hidden="true" />
                <span>Tách thành các bước NỐI TIẾP</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Smart Org Roles */}
      {activeTab === "org_roles" && (
        <div className="grid gap-2 sm:grid-cols-2">
          {orgRoleCards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => handleInsertOrgRole(card.key, card.title)}
              className="flex flex-col justify-between gap-1.5 rounded-lg border border-subtle bg-surface-2 p-3 text-left transition-colors hover:border-accent-strong hover:bg-accent-subtle/25"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-body-xs-semibold text-primary">{card.title}</span>
                <span className="shrink-0 rounded bg-accent-subtle px-1.5 py-0.5 text-caption-sm-semibold text-accent-primary">
                  {card.badge}
                </span>
              </div>
              <p className="text-caption-sm-regular text-secondary">{card.subtitle}</p>
            </button>
          ))}
        </div>
      )}

      {/* Tab 3: Multi-Department Committee / Explicit Specialists */}
      {activeTab === "committee" && (
        <div className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-caption-sm-medium text-secondary">
              <span>Tên Hội đồng / Nhóm chuyên gia thẩm định</span>
              <input
                type="text"
                value={committeeName}
                onChange={(e) => setCommitteeName(e.target.value)}
                placeholder="VD: Hội đồng Nghiệm thu Liên phòng"
                className="h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-primary"
              />
            </label>

            <label className="block space-y-1 text-caption-sm-medium text-secondary">
              <span>Hình thức ký của hội đồng</span>
              <select
                value={committeePreset}
                onChange={(e) => setCommitteePreset(e.target.value as TNodeSigningPreset)}
                className="h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-primary"
              >
                <option value="REVIEW_INITIAL">Ký nháy thẩm định</option>
                <option value="CO_SIGN_ADVISORY">Tham gia ý kiến</option>
                <option value="MANDATORY_VETO">Kiểm soát bắt buộc</option>
                <option value="FINAL_APPROVE">Ký duyệt chính thức</option>
              </select>
            </label>
          </div>

          <div className="space-y-1">
      <span className="text-caption-sm-medium text-secondary">Quy tắc biểu quyết:</span>
            <QuorumModeControls
              quorumMode={committeeQuorumMode}
              quorumRequired={committeeQuorumRequired}
              onChange={(mode, req) => {
                setCommitteeQuorumMode(mode);
                setCommitteeQuorumRequired(req);
              }}
            />
          </div>

          <DepartmentPersonPicker
            defaultDepartmentSlug=""
            directory={directory}
            selectedUserIds={committeeUserIds}
            onChangeUsers={setCommitteeUserIds}
          />

          <div className="flex justify-end">
            <button
              type="button"
              disabled={committeeUserIds.length === 0}
              onClick={handleInsertCommittee}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3.5 text-caption-md-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Chèn Hội đồng / Nhóm cán bộ ({committeeUserIds.length} người)</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface RouteNodeCardProps {
  node: IWorkflowNodeDefinition;
  isExpanded: boolean;
  onToggleExpand: () => void;
  canRemove: boolean;
  directory: IWorkflowDirectoryResponse | undefined;
  knownUsersMap: ReadonlyMap<string, IApprovalUserSummary>;
  originWorkspaceSlug: string;
  onChangeNode: (updated: IWorkflowNodeDefinition) => void;
  onRemoveNode: () => void;
}

function RouteNodeCard({
  node,
  isExpanded,
  onToggleExpand,
  canRemove,
  directory,
  knownUsersMap,
  originWorkspaceSlug,
  onChangeNode,
  onRemoveNode,
}: RouteNodeCardProps) {
  const isLocked = Boolean(node.is_locked_governance);
  const signingPreset = getNodeSigningPreset(node);
  const presetMeta = getSigningPresetMeta(signingPreset);
  const resolverTab = getNodeResolverTab(node);

  const originWorkspace = useMemo(
    () => (directory?.workspaces ?? []).find((ws) => ws.slug === originWorkspaceSlug),
    [directory?.workspaces, originWorkspaceSlug]
  );

  const effectiveDeptSlug = node.department_workspace_slug || originWorkspaceSlug || "";
  const effectiveWorkspace: IApprovalWorkspaceSummary | undefined = useMemo(
    () => (directory?.workspaces ?? []).find((ws) => ws.slug === effectiveDeptSlug),
    [directory?.workspaces, effectiveDeptSlug]
  );

  const approverPreview = useMemo(
    () => resolveNodeApproverPreview(node, directory, originWorkspaceSlug, knownUsersMap),
    [node, directory, originWorkspaceSlug, knownUsersMap]
  );

  const quorumText = getQuorumShortLabel(node.quorum_mode, node.quorum_required ?? 1);

  const handleDepartmentChange = (nextSlug: string) => {
    if (isLocked) return;
    const targetWs = (directory?.workspaces ?? []).find((ws) => ws.slug === nextSlug);
    let nextResolver = node.resolver_type;
    if (nextSlug && node.resolver_type === "ORIGIN_WORKSPACE_ADMIN") {
      nextResolver = "TARGET_WORKSPACE_ADMIN";
    } else if (!nextSlug && node.resolver_type === "TARGET_WORKSPACE_ADMIN") {
      nextResolver = "ORIGIN_WORKSPACE_ADMIN";
    }
    onChangeNode({
      ...node,
      department_workspace_slug: nextSlug || null,
      department_label: targetWs?.name ?? "",
      name: targetWs?.name || "Đơn vị trình ký",
      resolver_type: nextResolver,
    });
  };

  const handleSigningPresetChange = (preset: TNodeSigningPreset) => {
    if (isLocked) return;
    onChangeNode(applyNodeSigningPreset(node, preset));
  };

  const handleSelectResolverTab = (tab: TNodeResolverTab) => {
    if (isLocked) return;
    if (tab === "DIRECT_MANAGER") {
      onChangeNode({
        ...node,
        resolver_type: "DIRECT_MANAGER",
        quorum_mode: "ANY_ONE",
        quorum_required: 1,
      });
      return;
    }
    if (tab === "DEPT_MANAGERS") {
      onChangeNode({
        ...node,
        resolver_type: node.department_workspace_slug ? "TARGET_WORKSPACE_ADMIN" : "ORIGIN_WORKSPACE_ADMIN",
      });
      return;
    }
    onChangeNode({
      ...node,
      resolver_type: "EXPLICIT_USERS",
      explicit_user_ids: node.explicit_user_ids ?? [],
    });
  };

  let removeTooltip = "Quy trình cần tối thiểu 1 điểm ký duyệt";
  if (isLocked) {
    removeTooltip = "Bắt buộc theo quy chế công ty — không thể gỡ bỏ chốt kiểm soát này";
  } else if (canRemove) {
    removeTooltip = "Gỡ điểm ký này khỏi bước hiện tại";
  }

  const displayTitle = node.department_label || effectiveWorkspace?.name || node.name || "Đơn vị trình ký";

  return (
    <div
      className={`rounded-lg border p-3 transition-colors ${
        isLocked
          ? "border-warning-primary/40 bg-surface-1"
          : isExpanded
            ? "border-accent-strong bg-surface-1 ring-1 ring-accent-strong/30"
            : "border-subtle bg-surface-1 hover:border-strong"
      }`}
    >
      {/* Compact Header Summary (Always Visible) */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Building2 className="size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
            <span className="truncate text-body-xs-semibold text-primary">{displayTitle}</span>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${presetMeta.badgeClass}`}>
              {presetMeta.shortLabel}
            </span>
            <span className="rounded bg-layer-1 px-1.5 py-0.5 text-[11px] font-medium text-secondary">
              {quorumText}
            </span>
            {node.min_amount ? (
              <span className="rounded bg-layer-1 px-1.5 py-0.5 text-[11px] text-tertiary">
                ≥ {formatVndAmount(node.min_amount)}
              </span>
            ) : null}
            {isLocked && (
              <span
                className="border-warning-primary/40 inline-flex items-center gap-1 rounded-full border bg-warning-subtle px-2 py-0.5 text-[11px] font-semibold text-warning-primary"
                title="Chốt kiểm soát bắt buộc theo quy chế quản trị nội bộ"
              >
                <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
                <span>Bắt buộc theo quy chế</span>
              </span>
            )}
          </div>

          <p
            className={`truncate text-caption-sm-regular ${
              approverPreview.isWarning ? "font-medium text-warning-primary" : "text-secondary"
            }`}
          >
            <span className="text-tertiary">Người duyệt: </span>
            {approverPreview.summaryText}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleExpand}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-caption-sm-medium transition-colors ${
              isExpanded
                ? "border-accent-strong bg-accent-subtle text-accent-primary"
                : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
            }`}
          >
            <Settings2 className="size-3" aria-hidden="true" />
            <span>Tùy chỉnh</span>
            {isExpanded ? (
              <ChevronUp className="size-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            disabled={isLocked || !canRemove}
            onClick={onRemoveNode}
            title={removeTooltip}
            aria-label={removeTooltip}
            className="inline-flex size-7 items-center justify-center rounded border border-subtle bg-surface-2 text-danger-primary hover:bg-danger-subtle disabled:cursor-not-allowed disabled:text-tertiary disabled:opacity-45"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expanded Inline Customization Drawer */}
      {isExpanded && (
        <div className="mt-3 space-y-3 border-t border-subtle pt-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-caption-sm-medium text-secondary">
              <span>Phòng ban nhận xử lý</span>
              <select
                disabled={isLocked}
                value={node.department_workspace_slug ?? ""}
                onChange={(e) => handleDepartmentChange(e.target.value)}
                className="h-8 w-full rounded border border-subtle bg-surface-2 px-2 text-caption-md-regular text-primary disabled:opacity-65"
              >
                <option value="">Đơn vị của người trình{originWorkspace ? ` (${originWorkspace.name})` : ""}</option>
                {(directory?.workspaces ?? []).map((ws) => (
                  <option key={ws.id} value={ws.slug}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <label className="block space-y-1 text-caption-sm-medium text-secondary">
                <span>Hình thức ký</span>
                <select
                  disabled={isLocked}
                  value={signingPreset}
                  onChange={(e) => handleSigningPresetChange(e.target.value as TNodeSigningPreset)}
                  className="h-8 w-full rounded border border-subtle bg-surface-2 px-2 text-caption-md-regular text-primary disabled:opacity-65"
                >
                  <option value="REVIEW_INITIAL">Ký nháy thẩm định</option>
                  <option value="CO_SIGN_ADVISORY">Tham gia ý kiến</option>
                  <option value="MANDATORY_VETO">Kiểm soát bắt buộc</option>
                  <option value="FINAL_APPROVE">Ký duyệt chính thức</option>
                  <option value="CLERICAL_SEAL">Văn thư cấp số &amp; ban hành</option>
                </select>
              </label>

              {node.action_type === "CO_SIGN_ADVISORY" && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 pt-0.5 text-caption-sm-regular text-secondary">
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={Boolean(node.is_advisory_only)}
                    onChange={(e) =>
                      onChangeNode({
                        ...node,
                        is_advisory_only: e.target.checked,
                      })
                    }
                  />
                  <span>Chỉ cho ý kiến lưu ý, không chặn luồng</span>
                </label>
              )}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 text-caption-sm-medium text-secondary">
              <span>Nhãn hiển thị của điểm ký</span>
              <input
                type="text"
                disabled={isLocked}
                value={node.department_label || node.name}
                onChange={(e) =>
                  onChangeNode({
                    ...node,
                    name: e.target.value,
                    department_label: e.target.value,
                  })
                }
                className="h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-primary disabled:opacity-65"
              />
            </label>

            <label className="block space-y-1 text-caption-sm-medium text-secondary">
              <span>Ngưỡng tiền tối thiểu riêng cho điểm ký (VNĐ)</span>
              <input
                type="number"
                min="0"
                step="1000000"
                disabled={isLocked}
                value={node.min_amount ?? ""}
                onChange={(e) =>
                  onChangeNode({
                    ...node,
                    min_amount: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Áp dụng mọi mệnh giá"
                className="h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-primary tabular-nums disabled:opacity-65"
              />
            </label>
          </div>

          {/* 3 Approver Modes */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-caption-sm-medium text-secondary">Cơ chế chọn người ký:</span>
              {(node.resolver_type === "TARGET_WORKSPACE_MEMBER" || node.resolver_type === "PROJECT_LEAD") && (
                <span className="rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-regular text-tertiary">
                  {getResolverTypeLabel(node.resolver_type)}
                </span>
              )}
            </div>

            <div className="grid gap-1.5 sm:grid-cols-3">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleSelectResolverTab("DIRECT_MANAGER")}
                className={`rounded-md border px-2 py-1.5 text-left text-caption-sm-medium transition-colors disabled:cursor-not-allowed ${
                  resolverTab === "DIRECT_MANAGER"
                    ? "border-accent-strong bg-accent-subtle text-accent-primary"
                    : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
                }`}
              >
                Quản lý trực tiếp
              </button>

              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleSelectResolverTab("DEPT_MANAGERS")}
                className={`rounded-md border px-2 py-1.5 text-left text-caption-sm-medium transition-colors disabled:cursor-not-allowed ${
                  resolverTab === "DEPT_MANAGERS"
                    ? "border-accent-strong bg-accent-subtle text-accent-primary"
                    : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
                }`}
              >
                Ban lãnh đạo Phòng ban
              </button>

              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleSelectResolverTab("EXPLICIT_USERS")}
                className={`rounded-md border px-2 py-1.5 text-left text-caption-sm-medium transition-colors disabled:cursor-not-allowed ${
                  resolverTab === "EXPLICIT_USERS"
                    ? "border-accent-strong bg-accent-subtle text-accent-primary"
                    : "border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary"
                }`}
              >
                Chỉ định đích danh cán bộ
              </button>
            </div>

            {resolverTab === "EXPLICIT_USERS" && (
              <DepartmentPersonPicker
                defaultDepartmentSlug={effectiveDeptSlug}
                directory={directory}
                selectedUserIds={node.explicit_user_ids ?? []}
                disabled={isLocked}
                onChangeUsers={(nextIds) =>
                  onChangeNode({
                    ...node,
                    resolver_type: "EXPLICIT_USERS",
                    explicit_user_ids: nextIds,
                  })
                }
              />
            )}
          </div>

          {/* Bốn quy tắc thông qua */}
          {resolverTab !== "DIRECT_MANAGER" && (
            <div className="space-y-1.5 border-t border-subtle pt-2">
              <span className="text-caption-sm-medium text-secondary">Quy tắc thông qua (4 chế độ):</span>
              <QuorumModeControls
                quorumMode={node.quorum_mode}
                quorumRequired={node.quorum_required ?? 1}
                disabled={isLocked}
                onChange={(nextMode, nextReq) =>
                  onChangeNode({
                    ...node,
                    quorum_mode: nextMode,
                    quorum_required: nextReq,
                  })
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function InsertSlotConnector({
  slotId,
  activeSlotId,
  buttonLabel,
  onToggle,
  children,
}: {
  slotId: string;
  activeSlotId: string | null;
  buttonLabel: string;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  const isOpen = activeSlotId === slotId;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 py-0.5">
        <div className="ml-5 h-5 border-l-2 border-dashed border-strong" aria-hidden="true" />
        <button
          type="button"
          onClick={onToggle}
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-caption-sm-semibold transition-colors ${
            isOpen
              ? "border-accent-strong bg-accent-primary text-white"
              : "border-dashed border-strong bg-surface-1 text-secondary hover:border-accent-strong hover:bg-accent-subtle hover:text-accent-primary"
          }`}
        >
          <Plus className="size-3" aria-hidden="true" />
          <span>{buttonLabel}</span>
        </button>
      </div>
      {isOpen && children}
    </div>
  );
}

export function RouteComposer({
  stages,
  onChange,
  directory,
  originWorkspaceSlug,
  numericAmount,
  requireExecutive,
  templateName,
  templateEntityScope = "STANDALONE",
  baseTemplateStages,
  isModifiedFromDefault = false,
  onResetToDefault,
  onTemplateSaved,
}: RouteComposerProps) {
  const [activeSlot, setActiveSlot] = useState<{ id: string; target: TInsertionSlotTarget; label: string } | null>(
    null
  );
  const [expandedNodeKeys, setExpandedNodeKeys] = useState<Set<string>>(() => new Set());
  const [expandedStageSettingsIdx, setExpandedStageSettingsIdx] = useState<number | null>(null);
  const [composerFeedback, setComposerFeedback] = useState("");

  const [isSaveTemplateOpen, setIsSaveTemplateOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateCode, setNewTemplateCode] = useState("");
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [saveTemplateNotice, setSaveTemplateNotice] = useState("");
  const [saveTemplateError, setSaveTemplateError] = useState("");

  const knownUsersMap = useMemo(() => collectKnownUsersMap(directory, []), [directory]);

  const originWorkspace = useMemo(
    () => (directory?.workspaces ?? []).find((w) => w.slug === originWorkspaceSlug),
    [directory?.workspaces, originWorkspaceSlug]
  );

  const participatingSlugs = useMemo(() => {
    const slugs = new Set<string>();
    for (const st of stages) {
      for (const nd of st.nodes) {
        if (nd.department_workspace_slug) {
          slugs.add(nd.department_workspace_slug);
        }
      }
    }
    return slugs;
  }, [stages]);

  let totalNodesCount = 0;
  for (const st of stages) {
    totalNodesCount += st.nodes.length;
  }

  const toggleNodeExpand = (nodeKey: string) => {
    setExpandedNodeKeys((prev) => {
      const next = new Set(prev);
      if (next.has(nodeKey)) {
        next.delete(nodeKey);
      } else {
        next.add(nodeKey);
      }
      return next;
    });
  };

  const toggleSlot = (id: string, target: TInsertionSlotTarget, label: string) => {
    setActiveSlot((prev) => (prev?.id === id ? null : { id, target, label }));
  };

  const handleApplyRecipe = (recipeKey: TQuickRouteRecipeKey, recipeLabel: string) => {
    const next = buildQuickRouteRecipe(
      recipeKey,
      directory?.workspaces ?? [],
      originWorkspaceSlug,
      baseTemplateStages
    );
    onChange(next);
    setActiveSlot(null);
    setComposerFeedback(`Đã áp dụng kịch bản mẫu: "${recipeLabel}" (${next.length} bước).`);
  };

  const handleUpdateStageField = <K extends keyof IWorkflowStageDefinition>(
    stageIndex: number,
    field: K,
    value: IWorkflowStageDefinition[K]
  ) => {
    const cloned = cloneTemplateStages(stages);
    if (!cloned[stageIndex]) return;
    cloned[stageIndex] = {
      ...cloned[stageIndex],
      [field]: value,
    };
    onChange(cloned);
  };

  const handleUpdateNode = (stageIndex: number, nodeKey: string, updatedNode: IWorkflowNodeDefinition) => {
    const cloned = cloneTemplateStages(stages);
    if (!cloned[stageIndex]) return;
    cloned[stageIndex] = {
      ...cloned[stageIndex],
      nodes: cloned[stageIndex].nodes.map((nd) => (nd.key === nodeKey ? updatedNode : nd)),
    };
    onChange(cloned);
  };

  const handleSaveAsNewTemplate = async () => {
    if (!newTemplateName.trim() || isSavingTemplate || stages.length === 0) return;
    setIsSavingTemplate(true);
    setSaveTemplateError("");
    setSaveTemplateNotice("");

    try {
      const code = newTemplateCode.trim().toUpperCase() || buildGeneratedTemplateCode(newTemplateName.trim());
      const created = await workflowService.createTemplate({
        code,
        name: newTemplateName.trim(),
        description: `Mẫu luồng trình ký đa phòng ban tùy chỉnh (${stages.length} bước · ${totalNodesCount} điểm ký)`,
        entity_scope: templateEntityScope,
        is_active: true,
        stages: cloneTemplateStages(stages),
        form_schema: [],
      });
      setSaveTemplateNotice(`Đã lưu luồng này thành mẫu mới "${created.name}" (${created.code}).`);
      setIsSaveTemplateOpen(false);
      setNewTemplateName("");
      setNewTemplateCode("");
      await onTemplateSaved?.(created);
    } catch (error) {
      setSaveTemplateError(
        getWorkflowErrorMessage(error, "Không thể lưu mẫu mới. Bạn cần quyền Quản trị hoặc thử mã khác.")
      );
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const keyedStages = withStableKeys(stages, (st) => `stage-${st.sequence_order}-${st.nodes[0]?.key ?? "empty"}`);

  return (
    <div className="space-y-4 rounded-2xl border border-subtle bg-surface-2 p-4 sm:p-5">
      {/* Studio Composer Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Layers className="size-4 text-accent-primary" aria-hidden="true" />
          <h2 className="text-body-sm-semibold text-primary">
            Sơ Đồ Luồng Ký Đa Phòng Ban{templateName ? ` · ${templateName}` : ""}
          </h2>
          <span className="rounded-full bg-accent-subtle px-2.5 py-0.5 text-caption-sm-semibold text-accent-primary">
            {stages.length} bước · {totalNodesCount} điểm ký
          </span>
          {isModifiedFromDefault && (
            <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-caption-sm-medium text-warning-primary">
              Đã tùy chỉnh
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onResetToDefault();
              setComposerFeedback("");
              setActiveSlot(null);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2.5 py-1 text-caption-md-medium text-secondary hover:bg-layer-1 hover:text-primary"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>Mặc định mẫu</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSaveTemplateOpen((prev) => !prev);
              setSaveTemplateError("");
              if (!newTemplateName && templateName) {
                setNewTemplateName(`${templateName} (Luồng tùy chọn)`);
              }
            }}
            className="inline-flex items-center gap-1 rounded-md border border-accent-strong/40 bg-surface-1 px-2.5 py-1 text-caption-md-medium text-accent-primary hover:bg-accent-subtle"
          >
            <BookmarkPlus className="size-3.5" aria-hidden="true" />
            <span>Lưu thành Mẫu mới</span>
          </button>
        </div>
      </div>

      {/* Save-as-Template Inline Drawer */}
      {isSaveTemplateOpen && (
        <div className="space-y-2.5 rounded-xl border border-accent-strong/40 bg-surface-1 p-3.5">
          <p className="text-caption-md-semibold text-primary">
            Lưu cấu hình luồng đa phòng ban hiện tại thành Mẫu dùng chung
          </p>
          <div className="grid gap-2.5 sm:grid-cols-[1fr_13rem_auto]">
            <input
              type="text"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              placeholder="Tên mẫu mới (VD: Mua sắm Thiết bị CNTT - Kế toán - BGĐ)"
              aria-label="Tên mẫu quy trình mới"
              className="h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-primary"
            />
            <input
              type="text"
              value={newTemplateCode}
              onChange={(e) => setNewTemplateCode(e.target.value)}
              placeholder="Mã mẫu (tự sinh nếu trống)"
              aria-label="Mã mẫu quy trình mới"
              className="font-mono h-8 w-full rounded border border-subtle bg-surface-2 px-2.5 text-caption-sm-regular text-primary"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!newTemplateName.trim() || isSavingTemplate}
                onClick={() => void handleSaveAsNewTemplate()}
                className="h-8 rounded bg-accent-primary px-3 text-caption-md-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {isSavingTemplate ? "Đang lưu..." : "Lưu Mẫu"}
              </button>
              <button
                type="button"
                onClick={() => setIsSaveTemplateOpen(false)}
                className="h-8 rounded border border-subtle bg-surface-2 px-2.5 text-caption-md-regular text-secondary hover:text-primary"
              >
                Đóng
              </button>
            </div>
          </div>
          {saveTemplateError && <p className="text-caption-sm-regular text-danger-primary">{saveTemplateError}</p>}
        </div>
      )}

      {saveTemplateNotice && (
        <div className="border-success-primary/30 rounded-lg border bg-success-subtle px-3 py-2 text-caption-md-medium text-success-primary">
          {saveTemplateNotice}
        </div>
      )}

      {/* 1. Six Quick 1-Click Route Recipes Bar */}
      <div className="space-y-2 rounded-xl border border-subtle bg-surface-1 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-caption-md-semibold text-primary">
            <Wand2 className="size-3.5 text-accent-primary" aria-hidden="true" />
            <span>6 Kịch bản Luồng Mẫu Nhanh (1 chạm dựng luồng):</span>
          </span>
          <span className="text-caption-sm-regular text-tertiary">Có thể chèn/bớt bước tự do sau khi chọn</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_ROUTE_RECIPES.map((recipe) => (
            <button
              key={recipe.key}
              type="button"
              title={recipe.description}
              onClick={() => handleApplyRecipe(recipe.key, recipe.label)}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface-2 px-2.5 py-1.5 text-left text-caption-sm-medium text-primary transition-colors hover:border-accent-strong hover:bg-accent-subtle hover:text-accent-primary"
            >
              <Sparkles className="size-3 shrink-0 text-accent-primary" aria-hidden="true" />
              <span>{recipe.label}</span>
            </button>
          ))}
        </div>

        {composerFeedback && <p className="text-caption-sm-medium text-accent-primary">{composerFeedback}</p>}
      </div>

      {/* 2. Visual Vertical Pipeline */}
      <div>
        {/* Explicit Start Node */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1 px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-success-subtle text-caption-sm-semibold text-success-primary">
              0
            </span>
            <div>
              <p className="text-body-xs-semibold text-primary">
                Người trình: Bạn · {originWorkspace?.name || "Đơn vị khởi tạo"}
              </p>
              <p className="text-caption-sm-regular text-tertiary">
                Khởi tạo tờ trình, đính kèm hồ sơ &amp; niêm phong SHA-256 khi gửi
              </p>
            </div>
          </div>
          {directory?.my_direct_manager && (
            <span className="hidden rounded-full border border-subtle bg-surface-2 px-2.5 py-0.5 text-caption-sm-regular text-secondary sm:inline-flex">
              QL trực tiếp: <strong className="ml-1 text-primary">{directory.my_direct_manager.display_name}</strong>
            </span>
          )}
        </div>

        {/* Slot BEFORE Stage 1 */}
        <InsertSlotConnector
          slotId="between-0"
          activeSlotId={activeSlot?.id ?? null}
          buttonLabel="Chèn bước vào vị trí đầu luồng (trước Bước 1)"
          onToggle={() =>
            toggleSlot("between-0", { kind: "between_stages", insertAtIndex: 0 }, "Chèn vào đầu luồng (trước Bước 1)")
          }
        >
          {activeSlot && (
            <InsertNodePanel
              slot={activeSlot.target}
              slotLabel={activeSlot.label}
              directory={directory}
              originWorkspaceSlug={originWorkspaceSlug}
              participatingSlugs={participatingSlugs}
              onInsertStages={(compute, notice) => {
                onChange(compute(stages));
                setComposerFeedback(notice);
                setActiveSlot(null);
              }}
              onClose={() => setActiveSlot(null)}
            />
          )}
        </InsertSlotConnector>

        {/* Stages Loop */}
        {keyedStages.map(({ item: stage, key: stageKey }, sIdx) => {
          const hasLockedGovernance = stageHasLockedGovernance(stage);
          const canDeleteStage = stages.length > 1 && !hasLockedGovernance;

          const stageSkippedByAmount =
            stage.min_amount !== null &&
            stage.min_amount !== undefined &&
            numericAmount < stage.min_amount &&
            !(stage.require_executive && requireExecutive);
          const stageSkippedByExec =
            Boolean(stage.require_executive) &&
            !requireExecutive &&
            (stage.min_amount === null || stage.min_amount === undefined || numericAmount < stage.min_amount);
          const willSkip = stageSkippedByAmount || stageSkippedByExec;

          let deleteStageTooltip = "Xóa bước này khỏi luồng trình ký";
          if (hasLockedGovernance) {
            deleteStageTooltip = "Bước này có chốt kiểm soát bắt buộc theo quy chế nên không thể xóa";
          } else if (stages.length <= 1) {
            deleteStageTooltip = "Quy trình cần tối thiểu 1 bước duyệt";
          }

          const keyedNodes = withStableKeys(stage.nodes, (nd) => nd.key);
          const parallelSlotId = `into-${sIdx}`;
          const afterSlotId = `between-${sIdx + 1}`;
          const isStageSettingsOpen = expandedStageSettingsIdx === sIdx;

          return (
            <div key={stageKey}>
              <div
                className={`space-y-3 rounded-xl border bg-surface-1 p-3.5 ${
                  willSkip ? "border-dashed border-subtle opacity-75" : "border-subtle"
                }`}
              >
                {/* Stage Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-2.5">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="rounded bg-accent-subtle px-2 py-0.5 text-caption-sm-semibold text-accent-primary uppercase">
                      Bước {sIdx + 1}
                    </span>
                    <input
                      type="text"
                      value={stage.name}
                      aria-label={`Tên bước ${sIdx + 1}`}
                      onChange={(e) => handleUpdateStageField(sIdx, "name", e.target.value)}
                      placeholder={`Tên bước ${sIdx + 1}...`}
                      className="h-7 min-w-44 flex-1 rounded border border-subtle bg-surface-2 px-2.5 text-body-xs-semibold text-primary"
                    />

                    {stage.sla_hours ? (
                      <span className="inline-flex items-center gap-1 rounded bg-layer-1 px-2 py-0.5 text-caption-sm-regular text-secondary">
                        <Clock className="size-3 text-tertiary" aria-hidden="true" />
                        <span>Thời hạn {stage.sla_hours} giờ</span>
                      </span>
                    ) : null}

                    {stage.min_amount ? (
                      <span className="rounded bg-layer-1 px-2 py-0.5 text-caption-sm-medium text-secondary">
                        Ngưỡng ≥ {formatVndAmount(stage.min_amount)}
                      </span>
                    ) : null}

                    {willSkip && (
                      <span className="rounded bg-warning-subtle px-2 py-0.5 text-caption-sm-semibold text-warning-primary">
                        Tự động bỏ qua với số tiền hiện tại
                      </span>
                    )}
                  </div>

                  {/* Stage Action Controls */}
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setExpandedStageSettingsIdx(isStageSettingsOpen ? null : sIdx)}
                      title="Cấu hình ngưỡng tiền và thời hạn xử lý của bước"
                      aria-label={`Cấu hình ngưỡng tiền và thời hạn xử lý cho Bước ${sIdx + 1}`}
                      className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-caption-sm-medium ${
                        isStageSettingsOpen
                          ? "border-accent-strong bg-accent-subtle text-accent-primary"
                          : "border-subtle bg-surface-2 text-secondary hover:text-primary"
                      }`}
                    >
                      <Settings2 className="size-3" aria-hidden="true" />
                      <span>Ngưỡng / thời hạn</span>
                    </button>

                    <button
                      type="button"
                      disabled={sIdx === 0}
                      onClick={() => onChange(moveStageOrder(stages, sIdx, "up"))}
                      title="Chuyển bước này lên trước"
                      aria-label={`Chuyển bước ${sIdx + 1} lên trước`}
                      className="inline-flex size-7 items-center justify-center rounded border border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary disabled:opacity-40"
                    >
                      <ArrowUp className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={sIdx === stages.length - 1}
                      onClick={() => onChange(moveStageOrder(stages, sIdx, "down"))}
                      title="Chuyển bước này xuống sau"
                      aria-label={`Chuyển bước ${sIdx + 1} xuống sau`}
                      className="inline-flex size-7 items-center justify-center rounded border border-subtle bg-surface-2 text-secondary hover:bg-layer-1 hover:text-primary disabled:opacity-40"
                    >
                      <ArrowDown className="size-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        toggleSlot(
                          parallelSlotId,
                          { kind: "into_stage", stageIndex: sIdx },
                          `Ghép song song vào Bước ${sIdx + 1} (${stage.name})`
                        )
                      }
                      className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-caption-sm-semibold transition-colors ${
                        activeSlot?.id === parallelSlotId
                          ? "border-accent-strong bg-accent-primary text-white"
                          : "border-accent-strong/40 bg-accent-subtle/40 text-accent-primary hover:bg-accent-subtle"
                      }`}
                    >
                      <Plus className="size-3" aria-hidden="true" />
                      <span>Ghép song song vào Bước {sIdx + 1}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!canDeleteStage}
                      onClick={() => onChange(removeStageRespectingGovernance(stages, sIdx))}
                      title={deleteStageTooltip}
                      aria-label={deleteStageTooltip}
                      className="inline-flex size-7 items-center justify-center rounded border border-subtle bg-surface-2 text-danger-primary hover:bg-danger-subtle disabled:cursor-not-allowed disabled:text-tertiary disabled:opacity-45"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Cấu hình ngưỡng tiền và thời hạn xử lý */}
                {isStageSettingsOpen && (
                  <div className="grid gap-2.5 rounded-lg border border-subtle bg-surface-2 p-2.5 sm:grid-cols-3">
                    <label className="block space-y-1 text-caption-sm-medium text-secondary">
                      <span>Ngưỡng tiền kích hoạt Bước {sIdx + 1} (VNĐ)</span>
                      <input
                        type="number"
                        min="0"
                        step="1000000"
                        value={stage.min_amount ?? ""}
                        onChange={(e) =>
                          handleUpdateStageField(sIdx, "min_amount", e.target.value ? Number(e.target.value) : null)
                        }
                        placeholder="Mọi mệnh giá"
                        className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary tabular-nums"
                      />
                    </label>

                    <label className="block space-y-1 text-caption-sm-medium text-secondary">
                      <span>Thời hạn xử lý (giờ)</span>
                      <input
                        type="number"
                        min="1"
                        max="720"
                        value={stage.sla_hours ?? 24}
                        onChange={(e) =>
                          handleUpdateStageField(sIdx, "sla_hours", Math.max(1, Number(e.target.value) || 24))
                        }
                        className="h-8 w-full rounded border border-subtle bg-surface-1 px-2 text-caption-md-regular text-primary tabular-nums"
                      />
                    </label>

                    <label className="flex cursor-pointer items-center gap-2 pt-4 text-caption-sm-medium text-secondary">
                      <input
                        type="checkbox"
                        checked={Boolean(stage.require_executive)}
                        onChange={(e) => handleUpdateStageField(sIdx, "require_executive", e.target.checked)}
                      />
                      <span>Bước cấp Ban Giám Đốc (kích hoạt khi bật cờ Trình BGĐ)</span>
                    </label>
                  </div>
                )}

                {/* Inline Parallel Insertion Palette inside Stage */}
                {activeSlot?.id === parallelSlotId && (
                  <InsertNodePanel
                    slot={activeSlot.target}
                    slotLabel={activeSlot.label}
                    directory={directory}
                    originWorkspaceSlug={originWorkspaceSlug}
                    participatingSlugs={participatingSlugs}
                    onInsertStages={(compute, notice) => {
                      onChange(compute(stages));
                      setComposerFeedback(notice);
                      setActiveSlot(null);
                    }}
                    onClose={() => setActiveSlot(null)}
                  />
                )}

                {/* Compact Node Cards Grid (2-col when 2+ parallel nodes) */}
                <div className={stage.nodes.length >= 2 ? "grid gap-2.5 md:grid-cols-2" : "space-y-2.5"}>
                  {keyedNodes.map(({ item: node, key: nodeKey }) => {
                    const canRemoveNode =
                      !node.is_locked_governance && !(stages.length === 1 && stage.nodes.length <= 1);
                    return (
                      <RouteNodeCard
                        key={nodeKey}
                        node={node}
                        isExpanded={expandedNodeKeys.has(node.key)}
                        onToggleExpand={() => toggleNodeExpand(node.key)}
                        canRemove={canRemoveNode}
                        directory={directory}
                        knownUsersMap={knownUsersMap}
                        originWorkspaceSlug={originWorkspaceSlug}
                        onChangeNode={(updated) => handleUpdateNode(sIdx, node.key, updated)}
                        onRemoveNode={() => onChange(removeNodeRespectingGovernance(stages, sIdx, node.key))}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Connector Slot AFTER Stage sIdx */}
              <InsertSlotConnector
                slotId={afterSlotId}
                activeSlotId={activeSlot?.id ?? null}
                buttonLabel={
                  sIdx === stages.length - 1
                    ? "Chèn bước tiếp theo vào cuối luồng"
                    : `Chèn bước vào giữa Bước ${sIdx + 1} & Bước ${sIdx + 2}`
                }
                onToggle={() =>
                  toggleSlot(
                    afterSlotId,
                    { kind: "between_stages", insertAtIndex: sIdx + 1 },
                    sIdx === stages.length - 1
                      ? "Chèn bước vào cuối luồng"
                      : `Chèn vào giữa Bước ${sIdx + 1} và Bước ${sIdx + 2}`
                  )
                }
              >
                {activeSlot && (
                  <InsertNodePanel
                    slot={activeSlot.target}
                    slotLabel={activeSlot.label}
                    directory={directory}
                    originWorkspaceSlug={originWorkspaceSlug}
                    participatingSlugs={participatingSlugs}
                    onInsertStages={(compute, notice) => {
                      onChange(compute(stages));
                      setComposerFeedback(notice);
                      setActiveSlot(null);
                    }}
                    onClose={() => setActiveSlot(null)}
                  />
                )}
              </InsertSlotConnector>
            </div>
          );
        })}
      </div>
    </div>
  );
}
