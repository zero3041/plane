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
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Lock,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { PlaneLockup } from "@plane/blocks/icons";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type {
  IAdminCreateUserPayload,
  IAdminDepartmentOption,
  IAdminManagedUser,
  IAdminUpdateUserPayload,
} from "@plane/types";
import { PageHead } from "@/components/core/page-title";
import { hrService } from "@/services/hr.service";
import {
  buildAutoCorporateEmailName,
  extractApiErrorMessage,
  getAccountStatusMeta,
  getEmployeeInitials,
  getWorkspaceRoleMeta,
  slugifyDepartmentName,
  sortWithComparator,
  stripVietnameseAccents,
} from "./hr-helpers";

type TWorkspaceRoleChoice = 20 | 15 | 5;

interface IUserFormState {
  fullName: string;
  employeeCode: string;
  email: string;
  phone: string;
  jobTitle: string;
  password: string;
  isActive: boolean;
  memberships: Record<string, TWorkspaceRoleChoice>;
}

function parseWorkspaceRoleChoice(raw: string): TWorkspaceRoleChoice {
  const val = Number(raw);
  if (val === 20) return 20;
  if (val === 5) return 5;
  return 15;
}

function createInitialUserFormState(user: IAdminManagedUser | null): IUserFormState {
  if (!user) {
    return {
      fullName: "",
      employeeCode: "",
      email: "",
      phone: "",
      jobTitle: "",
      password: "",
      isActive: true,
      memberships: {},
    };
  }

  const memberships: Record<string, TWorkspaceRoleChoice> = {};
  for (const ws of user.workspaces) {
    memberships[ws.workspace_id] = ws.role;
  }

  return {
    fullName: user.display_name || `${user.last_name} ${user.first_name}`.trim(),
    employeeCode: user.employee_code || "",
    email: user.email || "",
    phone: user.phone || "",
    jobTitle: user.job_title || "",
    password: "",
    isActive: user.is_active,
    memberships,
  };
}

export const HrDirectoryRoot = observer(function HrDirectoryRoot() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  // Filter states
  const [searchInput, setSearchInput] = useState(() => searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get("q") ?? "");
  const [workspaceSlug, setWorkspaceSlug] = useState(() => searchParams.get("workspace_slug") ?? "");
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get("status") ?? "");
  const [page, setPage] = useState(() => {
    const parsed = Number.parseInt(searchParams.get("page") ?? "1", 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  });
  const [perPage, setPerPage] = useState<25 | 50>(() => (searchParams.get("per_page") === "50" ? 50 : 25));

  // Clipboard feedback
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);

  // User Create/Edit Modal state
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<IAdminManagedUser | null>(null);
  const [userForm, setUserForm] = useState<IUserFormState>(() => createInitialUserFormState(null));
  const [deptSearchQuery, setDeptSearchQuery] = useState("");
  const [userModalError, setUserModalError] = useState<string | null>(null);
  const [isSavingUser, setIsSavingUser] = useState(false);

  // Department Create Modal state
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [deptName, setDeptName] = useState("");
  const [deptSlug, setDeptSlug] = useState("");
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [deptModalError, setDeptModalError] = useState<string | null>(null);
  const [isCreatingDept, setIsCreatingDept] = useState(false);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== searchInput) {
          setPage(1);
        }
        return searchInput;
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Check Instance Admin Access
  const {
    data: access,
    error: accessError,
    isLoading: accessLoading,
  } = useSWR("HR_ADMIN_ACCESS", () => hrService.getAccess(), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  const isInstanceAdmin = access?.is_instance_admin === true;

  // Sync URL query params only when authorized
  useEffect(() => {
    if (!isInstanceAdmin) return;
    const next = new URLSearchParams();
    if (debouncedQuery.trim()) next.set("q", debouncedQuery.trim());
    if (workspaceSlug) next.set("workspace_slug", workspaceSlug);
    if (statusFilter) next.set("status", statusFilter);
    if (page > 1) next.set("page", String(page));
    if (perPage === 50) next.set("per_page", "50");

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [debouncedQuery, isInstanceAdmin, page, perPage, searchParams, setSearchParams, statusFilter, workspaceSlug]);

  // Fetch Managed Users & Departments (only for Admin Tổng)
  const {
    data: userList,
    error: usersError,
    isLoading: usersLoading,
    mutate: mutateUsers,
  } = useSWR(
    isInstanceAdmin ? ["HR_ADMIN_USERS", debouncedQuery.trim(), workspaceSlug, statusFilter, page, perPage] : null,
    () =>
      hrService.getUsers({
        q: debouncedQuery.trim() || undefined,
        workspace_slug: workspaceSlug || undefined,
        status: statusFilter || undefined,
        page,
        per_page: perPage,
      }),
    { keepPreviousData: true, revalidateOnFocus: false }
  );

  const sortedDepartments: IAdminDepartmentOption[] = useMemo(
    () => sortWithComparator(userList?.departments ?? [], (a, b) => a.name.localeCompare(b.name, "vi")),
    [userList?.departments]
  );

  const filteredModalDepartments = useMemo(() => {
    const normalized = stripVietnameseAccents(deptSearchQuery);
    if (!normalized) return sortedDepartments;
    return sortedDepartments.filter((dept) => {
      const target = `${stripVietnameseAccents(dept.name)} ${stripVietnameseAccents(dept.slug)}`;
      return target.includes(normalized);
    });
  }, [deptSearchQuery, sortedDepartments]);

  const hasActiveFilters = Boolean(searchInput.trim() || workspaceSlug || statusFilter);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setWorkspaceSlug("");
    setStatusFilter("");
    setPage(1);
  };

  const handleCopyEmail = async (userId: string, email: string) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setCopiedUserId(userId);
      window.setTimeout(() => {
        setCopiedUserId((current) => (current === userId ? null : current));
      }, 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const openCreateUserModal = () => {
    setEditingUser(null);
    setUserForm(createInitialUserFormState(null));
    setDeptSearchQuery("");
    setUserModalError(null);
    setIsUserModalOpen(true);
  };

  const openEditUserModal = (user: IAdminManagedUser) => {
    setEditingUser(user);
    setUserForm(createInitialUserFormState(user));
    setDeptSearchQuery("");
    setUserModalError(null);
    setIsUserModalOpen(true);
  };

  const closeUserModal = () => {
    if (isSavingUser) return;
    setIsUserModalOpen(false);
    setEditingUser(null);
    setUserModalError(null);
  };

  const toggleWorkspaceMembership = (workspaceId: string, checked: boolean) => {
    setUserForm((prev) => {
      const nextMemberships = { ...prev.memberships };
      if (checked) {
        nextMemberships[workspaceId] = nextMemberships[workspaceId] ?? 15;
      } else {
        delete nextMemberships[workspaceId];
      }
      return { ...prev, memberships: nextMemberships };
    });
  };

  const changeWorkspaceRole = (workspaceId: string, role: TWorkspaceRoleChoice) => {
    setUserForm((prev) => ({
      ...prev,
      memberships: {
        ...prev.memberships,
        [workspaceId]: role,
      },
    }));
  };

  const handleSaveUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = userForm.fullName.trim();
    if (!trimmedName) {
      setUserModalError("Vui lòng nhập Họ và tên nhân viên.");
      return;
    }

    const workspaceMemberships = Object.entries(userForm.memberships).map(([workspaceId, role]) => ({
      workspace_id: workspaceId,
      role,
    }));

    setIsSavingUser(true);
    setUserModalError(null);

    try {
      if (editingUser) {
        const payload: IAdminUpdateUserPayload = {
          full_name: trimmedName,
          employee_code: userForm.employeeCode.trim(),
          email: userForm.email.trim(),
          phone: userForm.phone.trim(),
          job_title: userForm.jobTitle.trim(),
          is_active: userForm.isActive,
          workspace_memberships: workspaceMemberships,
        };
        if (userForm.password.trim()) {
          payload.new_password = userForm.password.trim();
        }
        await hrService.updateUser(editingUser.id, payload);
        setToast({
          type: "success",
          title: "Đã cập nhật nhân sự",
          message: `Thông tin của ${trimmedName} đã được lưu thành công.`,
        });
      } else {
        const payload: IAdminCreateUserPayload = {
          full_name: trimmedName,
          employee_code: userForm.employeeCode.trim() || undefined,
          email: userForm.email.trim() || undefined,
          password: userForm.password.trim() || undefined,
          phone: userForm.phone.trim() || undefined,
          job_title: userForm.jobTitle.trim() || undefined,
          workspace_memberships: workspaceMemberships,
        };
        const created = await hrService.createUser(payload);
        if (!userForm.isActive) {
          await hrService.updateUser(created.id, { is_active: false });
        }
        setToast({
          type: "success",
          title: "Đã thêm nhân viên mới",
          message: `Tài khoản ${created.email} đã sẵn sàng sử dụng.`,
        });
      }

      setIsUserModalOpen(false);
      setEditingUser(null);
      await mutateUsers();
    } catch (err) {
      setUserModalError(extractApiErrorMessage(err, "Không thể lưu thông tin nhân sự. Vui lòng kiểm tra lại."));
    } finally {
      setIsSavingUser(false);
    }
  };

  const openCreateDeptModal = () => {
    setDeptName("");
    setDeptSlug("");
    setIsSlugManuallyEdited(false);
    setDeptModalError(null);
    setIsDeptModalOpen(true);
  };

  const closeDeptModal = () => {
    if (isCreatingDept) return;
    setIsDeptModalOpen(false);
    setDeptModalError(null);
  };

  const handleCreateDepartment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = deptName.trim();
    const trimmedSlug = deptSlug.trim().toLowerCase();

    if (!trimmedName) {
      setDeptModalError("Vui lòng nhập tên phòng ban.");
      return;
    }
    if (!trimmedSlug || !/^[a-z0-9-]+$/.test(trimmedSlug)) {
      setDeptModalError("Đường dẫn slug chỉ được chứa chữ thường a-z, số 0-9 và dấu gạch ngang (-).");
      return;
    }

    setIsCreatingDept(true);
    setDeptModalError(null);

    try {
      const createdDept = await hrService.createDepartment({
        name: trimmedName,
        slug: trimmedSlug,
      });
      setToast({
        type: "success",
        title: "Đã tạo phòng ban mới",
        message: `Phòng ban "${createdDept.name}" (/${createdDept.slug}/) đã được khởi tạo.`,
      });
      setIsDeptModalOpen(false);
      await mutateUsers();
    } catch (err) {
      setDeptModalError(extractApiErrorMessage(err, "Không thể tạo phòng ban mới. Vui lòng kiểm tra tên hoặc slug."));
    } finally {
      setIsCreatingDept(false);
    }
  };

  const users = userList?.results ?? [];
  const totalCount = userList?.total_count ?? 0;
  const activeCount = userList?.active_count ?? 0;
  const lockedCount = userList?.locked_count ?? 0;
  const workspacesCount = userList?.workspaces_count ?? sortedDepartments.length;
  const totalPages = Math.max(1, userList?.total_pages ?? 1);
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * perPage + 1;
  const rangeEnd = Math.min(totalCount, page * perPage);
  const selectedDeptCount = Object.keys(userForm.memberships).length;
  const liveEmailPreview = buildAutoCorporateEmailName(userForm.fullName, userForm.employeeCode);

  const renderTableSection = () => {
    if (usersError) {
      return (
        <div role="alert" className="flex flex-col items-center gap-3 px-5 py-14 text-center">
          <AlertTriangle className="size-7 text-danger-primary" aria-hidden="true" />
          <p className="text-body-sm-regular text-secondary">
            Không thể tải danh sách tài khoản nhân sự. Vui lòng thử lại.
          </p>
          <Button variant="secondary" size="sm" stretch="auto" label="Thử lại" onClick={() => void mutateUsers()} />
        </div>
      );
    }

    if (usersLoading && !userList) {
      return (
        <div className="py-16 text-center text-body-sm-regular text-secondary">
          Đang tải danh sách nhân sự & phòng ban...
        </div>
      );
    }

    if (users.length === 0) {
      return (
        <div className="space-y-3 px-5 py-16 text-center">
          <p className="text-body-sm-medium text-primary">Không tìm thấy nhân sự nào khớp với điều kiện lọc.</p>
          <p className="text-body-xs-regular text-tertiary">
            Thử tìm theo Mã NV (VD: VM0001), họ tên, email hoặc xóa bộ lọc hiện tại.
          </p>
          {hasActiveFilters && (
            <div>
              <Button
                variant="secondary"
                size="sm"
                stretch="auto"
                label="Đặt lại bộ lọc"
                onClick={handleResetFilters}
              />
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-left">
          <thead className="border-b border-subtle bg-layer-1 text-caption-md-semibold text-tertiary">
            <tr>
              <th scope="col" className="px-4 py-3">
                Mã NV
              </th>
              <th scope="col" className="px-4 py-3">
                Họ và tên & Chức danh
              </th>
              <th scope="col" className="px-4 py-3">
                Email đăng nhập
              </th>
              <th scope="col" className="px-4 py-3">
                SĐT
              </th>
              <th scope="col" className="px-4 py-3">
                Phòng ban (Workspaces)
              </th>
              <th scope="col" className="px-4 py-3">
                Trạng thái
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle text-body-xs-regular">
            {users.map((item) => {
              const statusMeta = getAccountStatusMeta(item.is_active);
              const isCopied = copiedUserId === item.id;

              return (
                <tr key={item.id} className="align-middle transition-colors hover:bg-layer-1/60">
                  {/* Mã NV */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {item.employee_code ? (
                      <span className="font-mono rounded border border-subtle bg-layer-1 px-2 py-0.5 text-caption-md-semibold text-primary">
                        {item.employee_code}
                      </span>
                    ) : (
                      <span className="text-tertiary">—</span>
                    )}
                  </td>

                  {/* Họ và tên & Chức danh */}
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        aria-hidden="true"
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-accent-strong/25 bg-accent-subtle text-caption-sm-semibold text-accent-primary"
                      >
                        {getEmployeeInitials(item.display_name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-body-sm-semibold text-primary">{item.display_name || "—"}</span>
                          {item.is_instance_admin && (
                            <span className="border-warning-primary/35 rounded border bg-warning-subtle px-1.5 py-0.5 text-caption-sm-semibold text-warning-primary">
                              Admin Tổng
                            </span>
                          )}
                        </div>
                        <p className="truncate text-caption-md-regular text-tertiary">
                          {item.job_title || item.org_unit_name || "Chưa cập nhật chức danh"}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Email đăng nhập */}
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono max-w-56 truncate text-caption-md-medium text-primary">
                        {item.email || "—"}
                      </span>
                      {item.is_temp_email && (
                        <span
                          title="Email nội bộ tạm thời"
                          className="rounded border border-subtle bg-layer-1 px-1.5 py-0.5 text-caption-sm-medium text-tertiary"
                        >
                          Tạm
                        </span>
                      )}
                      {item.email && (
                        <button
                          type="button"
                          onClick={() => void handleCopyEmail(item.id, item.email)}
                          aria-label={`Sao chép email ${item.email}`}
                          title="Sao chép email đăng nhập"
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded border border-subtle bg-layer-1 text-secondary transition-colors hover:border-strong hover:text-primary"
                        >
                          {isCopied ? (
                            <Check className="size-3.5 text-success-primary" aria-hidden="true" />
                          ) : (
                            <Copy className="size-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                  </td>

                  {/* SĐT */}
                  <td className="px-4 py-3.5 whitespace-nowrap text-secondary tabular-nums">{item.phone || "—"}</td>

                  {/* Phòng ban */}
                  <td className="px-4 py-3.5">
                    {item.workspaces.length === 0 ? (
                      <span className="text-caption-md-regular text-tertiary">Chưa gán phòng ban</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {item.workspaces.map((ws) => {
                          const roleMeta = getWorkspaceRoleMeta(ws.role);
                          return (
                            <span
                              key={ws.workspace_id}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-caption-sm-medium ${roleMeta.badgeClass}`}
                            >
                              <span className="font-semibold">{ws.workspace_name}</span>
                              <span className="opacity-80">· {roleMeta.shortLabel}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </td>

                  {/* Trạng thái */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption-sm-semibold ${statusMeta.badgeClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  </td>

                  {/* Thao tác */}
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditUserModal(item)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-caption-md-semibold text-primary transition-colors hover:border-strong hover:bg-layer-1"
                    >
                      <Edit3 className="size-3.5 text-secondary" aria-hidden="true" />
                      <span>Chỉnh sửa</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="h-screen overflow-y-auto bg-surface-1 text-primary">
      <PageHead title="Quản lý Nhân sự & Phòng ban" />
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
              to="/workflows/"
              className="rounded-md px-3 py-2 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
            >
              {t("home.workflows.nav_link")}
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

      {accessLoading && (
        <div className="mx-auto max-w-3xl px-5 py-20 text-center text-body-sm-regular text-secondary">
          Đang kiểm tra quyền Quản trị hệ thống...
        </div>
      )}

      {!accessLoading && (!isInstanceAdmin || Boolean(accessError)) && (
        <main className="mx-auto max-w-xl px-5 py-20">
          <div className="flex flex-col items-center gap-4 rounded-xl border border-subtle bg-surface-1 p-8 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-danger-subtle text-danger-primary">
              <ShieldAlert className="size-6" aria-hidden="true" />
            </div>
            <h1 className="text-h5-semibold text-primary">
              Trang này chỉ dành cho Admin Tổng (Quản trị viên hệ thống)
            </h1>
            <p className="text-body-sm-regular text-secondary">
              Tài khoản của bạn không có quyền truy cập khu vực quản trị tài khoản nhân sự và phòng ban toàn hệ thống.
            </p>
            <Link
              to="/"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-subtle bg-layer-1 px-4 text-body-xs-semibold text-primary transition-colors hover:border-strong"
            >
              Quay về Trang chủ
            </Link>
          </div>
        </main>
      )}

      {!accessLoading && isInstanceAdmin && !accessError && (
        <main className="mx-auto max-w-7xl space-y-6 px-5 py-6 md:px-8">
          {/* Header & Primary Action Buttons */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h1 className="text-h4-semibold text-primary">Quản lý Nhân sự & Phòng ban</h1>
              <p className="text-body-sm-regular text-tertiary">
                Cấp tài khoản nhân viên mới, đặt lại mật khẩu, khóa tài khoản và phân quyền vào các Phòng ban.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                size="md"
                stretch="auto"
                onClick={openCreateDeptModal}
                label="+ Tạo Phòng ban mới"
              />
              <Button
                variant="primary"
                size="md"
                stretch="auto"
                onClick={openCreateUserModal}
                label="+ Thêm Nhân viên mới"
              />
            </div>
          </div>

          {/* Compact Stats Bar */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Thống kê nhân sự và phòng ban">
            <div className="flex items-center justify-between rounded-xl border border-subtle bg-surface-1 p-4">
              <div className="space-y-1">
                <p className="text-caption-md-medium text-secondary">Tổng nhân sự</p>
                <p className="text-h4-semibold text-primary tabular-nums">{userList ? totalCount : "—"}</p>
              </div>
              <Users className="size-5 text-accent-primary" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-subtle bg-surface-1 p-4">
              <div className="space-y-1">
                <p className="text-caption-md-medium text-secondary">Đang hoạt động</p>
                <p className="text-h4-semibold text-success-primary tabular-nums">{userList ? activeCount : "—"}</p>
              </div>
              <UserCheck className="size-5 text-success-primary" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-subtle bg-surface-1 p-4">
              <div className="space-y-1">
                <p className="text-caption-md-medium text-secondary">Đã khóa</p>
                <p className="text-h4-semibold text-danger-primary tabular-nums">{userList ? lockedCount : "—"}</p>
              </div>
              <Lock className="size-5 text-danger-primary" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-subtle bg-surface-1 p-4">
              <div className="space-y-1">
                <p className="text-caption-md-medium text-secondary">Số phòng ban (Workspaces)</p>
                <p className="text-h4-semibold text-primary tabular-nums">{userList ? workspacesCount : "—"}</p>
              </div>
              <Building2 className="size-5 text-warning-primary" aria-hidden="true" />
            </div>
          </div>

          {/* Filter & Table Card */}
          <section
            aria-label="Bảng quản lý tài khoản nhân sự"
            className="overflow-hidden rounded-xl border border-subtle bg-surface-1"
          >
            <div className="flex flex-col gap-3 border-b border-subtle p-4 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-tertiary"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Tìm theo Mã NV VMxxxx, Họ tên, Email, SĐT, Chức danh..."
                  aria-label="Tìm kiếm nhân sự"
                  className="h-10 w-full rounded-lg border border-subtle bg-layer-1 pr-9 pl-10 text-body-sm-regular text-primary placeholder:text-placeholder focus:border-accent-strong focus:outline-none"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setPage(1);
                    }}
                    aria-label="Xóa từ khóa"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-tertiary hover:text-primary"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Lọc theo Phòng ban"
                  value={workspaceSlug}
                  onChange={(event) => {
                    setWorkspaceSlug(event.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-52 rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-medium text-primary focus:border-accent-strong focus:outline-none"
                >
                  <option value="">Tất cả Phòng ban ({sortedDepartments.length})</option>
                  {sortedDepartments.map((dept) => (
                    <option key={dept.id} value={dept.slug}>
                      {dept.name} ({dept.members_count})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Lọc theo Trạng thái"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setPage(1);
                  }}
                  className="h-10 min-w-44 rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-medium text-primary focus:border-accent-strong focus:outline-none"
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="active">Đang hoạt động</option>
                  <option value="locked">Đã khóa</option>
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary transition-colors hover:border-strong hover:text-primary"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Xóa lọc</span>
                  </button>
                )}
              </div>
            </div>

            {renderTableSection()}

            {!usersError && totalCount > 0 && (
              <div className="flex flex-col gap-3 border-t border-subtle bg-layer-1/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-5">
                <div className="flex flex-wrap items-center gap-3 text-body-xs-regular text-secondary">
                  <span>
                    Hiển thị <strong className="text-primary tabular-nums">{rangeStart}</strong>–
                    <strong className="text-primary tabular-nums">{rangeEnd}</strong> /{" "}
                    <strong className="text-primary tabular-nums">{totalCount}</strong> nhân sự
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-caption-md-regular text-tertiary">
                    <span>Mỗi trang:</span>
                    <select
                      aria-label="Số dòng mỗi trang"
                      value={String(perPage)}
                      onChange={(event) => {
                        setPerPage(event.target.value === "50" ? 50 : 25);
                        setPage(1);
                      }}
                      className="h-7 rounded border border-subtle bg-surface-1 px-2 text-caption-md-medium text-primary"
                    >
                      <option value="25">25</option>
                      <option value="50">50</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || usersLoading}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-medium text-secondary transition-colors hover:border-strong hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                    <span>Trước</span>
                  </button>
                  <span className="px-2 text-body-xs-medium text-primary tabular-nums">
                    Trang {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages || usersLoading}
                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-medium text-secondary transition-colors hover:border-strong hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>Sau</span>
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* CREATE / EDIT USER MODAL */}
      {isUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Đóng hộp thoại nhân sự"
            onClick={closeUserModal}
            className="fixed inset-0 bg-black/50"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hr-user-modal-title"
            className="shadow-xl relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-subtle bg-surface-1"
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
              <div className="flex items-center gap-2.5">
                <UserPlus className="size-5 text-accent-primary" aria-hidden="true" />
                <h2 id="hr-user-modal-title" className="text-body-md-semibold text-primary">
                  {editingUser ? `Chỉnh sửa nhân sự · ${editingUser.display_name}` : "Thêm Nhân viên mới"}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeUserModal}
                aria-label="Đóng"
                className="rounded-md p-1.5 text-tertiary hover:bg-layer-1 hover:text-primary"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveUser(e)} className="flex flex-col overflow-hidden">
              <div className="space-y-4 overflow-y-auto px-5 py-4">
                {userModalError && (
                  <div
                    role="alert"
                    className="border-danger-primary/35 rounded-lg border bg-danger-subtle px-3.5 py-2.5 text-body-xs-medium text-danger-primary"
                  >
                    {userModalError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">
                      Họ và tên <span className="text-danger-primary">*</span>
                    </span>
                    <input
                      type="text"
                      required
                      value={userForm.fullName}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, fullName: e.target.value }))}
                      placeholder="VD: Nguyễn Văn An"
                      className="h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">Mã nhân viên (VMxxxx)</span>
                    <input
                      type="text"
                      value={userForm.employeeCode}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, employeeCode: e.target.value.toUpperCase() }))}
                      placeholder="Để trống tự cấp hoặc nhập VMxxxx"
                      className="font-mono h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </label>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="block space-y-1">
                      <span className="text-caption-md-semibold text-secondary">Email đăng nhập</span>
                      <input
                        type="email"
                        value={userForm.email}
                        onChange={(e) => setUserForm((prev) => ({ ...prev, email: e.target.value }))}
                        placeholder={
                          editingUser ? "Nhập email đăng nhập" : "Để trống để tự tạo email chuẩn nội bộ Văn Minh"
                        }
                        className="font-mono h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                      />
                    </label>
                    {!editingUser && !userForm.email.trim() && (
                      <p className="text-caption-sm-regular text-tertiary">
                        Phần tên email nội bộ dự kiến:{" "}
                        <span className="font-mono font-semibold text-accent-primary">{liveEmailPreview}</span>
                      </p>
                    )}
                  </div>

                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">Số điện thoại</span>
                    <input
                      type="tel"
                      value={userForm.phone}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, phone: e.target.value }))}
                      placeholder="VD: 0912345678"
                      className="h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">Chức danh</span>
                    <input
                      type="text"
                      value={userForm.jobTitle}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, jobTitle: e.target.value }))}
                      placeholder="VD: Chuyên viên Kế toán"
                      className="h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">
                      {editingUser ? "Đặt lại mật khẩu mới (tùy chọn)" : "Mật khẩu khởi tạo (tùy chọn)"}
                    </span>
                    <input
                      type="text"
                      value={userForm.password}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, password: e.target.value }))}
                      placeholder={editingUser ? "Để trống nếu giữ nguyên mật khẩu cũ" : "Để trống nếu chưa cấp mật khẩu"}
                      className="font-mono h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-caption-md-semibold text-secondary">Trạng thái tài khoản</span>
                    <select
                      value={userForm.isActive ? "active" : "locked"}
                      onChange={(e) => setUserForm((prev) => ({ ...prev, isActive: e.target.value === "active" }))}
                      className="h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-medium text-primary focus:border-accent-strong focus:outline-none"
                    >
                      <option value="active">Đang hoạt động</option>
                      <option value="locked">Khóa tài khoản</option>
                    </select>
                  </label>
                </div>

                {/* Multi-Department Workspace Assignment */}
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-caption-md-semibold text-secondary">
                      Phân bổ Phòng ban (Workspaces) · Đã chọn {selectedDeptCount}
                    </span>
                    <input
                      type="search"
                      value={deptSearchQuery}
                      onChange={(e) => setDeptSearchQuery(e.target.value)}
                      placeholder="Tìm nhanh phòng ban..."
                      aria-label="Tìm phòng ban để gán"
                      className="h-8 w-52 rounded-md border border-subtle bg-layer-1 px-2.5 text-caption-md-regular text-primary focus:border-accent-strong focus:outline-none"
                    />
                  </div>

                  <div className="max-h-56 divide-y divide-subtle overflow-y-auto rounded-lg border border-subtle bg-layer-1/40">
                    {filteredModalDepartments.length === 0 ? (
                      <p className="px-4 py-6 text-center text-caption-md-regular text-tertiary">
                        Không có phòng ban nào khớp từ khóa.
                      </p>
                    ) : (
                      filteredModalDepartments.map((dept) => {
                        const assignedRole = userForm.memberships[dept.id];
                        const isChecked = assignedRole !== undefined;

                        return (
                          <div
                            key={dept.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2 text-body-xs-regular"
                          >
                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 select-none">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => toggleWorkspaceMembership(dept.id, e.target.checked)}
                                className="accent-accent-primary size-4 rounded border-subtle"
                              />
                              <span className="truncate font-medium text-primary">{dept.name}</span>
                              <span className="font-mono text-caption-sm-regular text-tertiary">/{dept.slug}</span>
                            </label>

                            {isChecked && (
                              <select
                                aria-label={`Vai trò tại ${dept.name}`}
                                value={String(assignedRole)}
                                onChange={(e) => {
                                  changeWorkspaceRole(dept.id, parseWorkspaceRoleChoice(e.target.value));
                                }}
                                className="h-7 rounded border border-subtle bg-surface-1 px-2 text-caption-sm-semibold text-primary focus:border-accent-strong focus:outline-none"
                              >
                                <option value="20">Quản trị phòng (Admin)</option>
                                <option value="15">Nhân viên (Member)</option>
                              </select>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-subtle bg-layer-1/50 px-5 py-3.5">
                <Button
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  onClick={closeUserModal}
                  disabled={isSavingUser}
                  label="Hủy"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  stretch="auto"
                  loading={isSavingUser}
                  label={editingUser ? "Lưu thay đổi" : "Tạo tài khoản"}
                />
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE DEPARTMENT MODAL */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Đóng hộp thoại tạo phòng ban"
            onClick={closeDeptModal}
            className="fixed inset-0 bg-black/50"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hr-dept-modal-title"
            className="shadow-xl relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-subtle bg-surface-1"
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
              <div className="flex items-center gap-2">
                <Plus className="size-5 text-accent-primary" aria-hidden="true" />
                <h2 id="hr-dept-modal-title" className="text-body-md-semibold text-primary">
                  Tạo Phòng ban mới
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDeptModal}
                aria-label="Đóng"
                className="rounded-md p-1.5 text-tertiary hover:bg-layer-1 hover:text-primary"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateDepartment(e)} className="space-y-4 px-5 py-4">
              {deptModalError && (
                <div
                  role="alert"
                  className="border-danger-primary/35 rounded-lg border bg-danger-subtle px-3.5 py-2.5 text-body-xs-medium text-danger-primary"
                >
                  {deptModalError}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-caption-md-semibold text-secondary">
                  Tên phòng ban <span className="text-danger-primary">*</span>
                </span>
                <input
                  type="text"
                  required
                  value={deptName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setDeptName(nextName);
                    if (!isSlugManuallyEdited) {
                      setDeptSlug(slugifyDepartmentName(nextName));
                    }
                  }}
                  placeholder="VD: Phòng Pháp chế"
                  className="h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-caption-md-semibold text-secondary">
                  Đường dẫn slug <span className="text-danger-primary">*</span>
                </span>
                <input
                  type="text"
                  required
                  value={deptSlug}
                  onChange={(e) => {
                    setIsSlugManuallyEdited(true);
                    setDeptSlug(
                      e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]+/g, "-")
                        .replace(/^-+/, "")
                    );
                  }}
                  placeholder="phap-che"
                  className="font-mono h-9 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-body-xs-regular text-primary focus:border-accent-strong focus:outline-none"
                />
                <p className="text-caption-sm-regular text-tertiary">
                  URL truy cập: <span className="font-mono text-secondary">/{deptSlug || "phap-che"}/</span>
                </p>
              </label>

              <div className="flex items-center justify-end gap-2.5 border-t border-subtle pt-3.5">
                <Button
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  onClick={closeDeptModal}
                  disabled={isCreatingDept}
                  label="Hủy"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  stretch="auto"
                  loading={isCreatingDept}
                  label="Tạo Phòng ban"
                />
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
