const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

test("buildAutoCorporateEmailName generates standard VMHRM internal emails with live preview support", async () => {
  const { buildAutoCorporateEmailName } = await import("./hr-helpers.ts");

  assert.equal(buildAutoCorporateEmailName("Lâm Gia An", "VM10001"), "anlg.vm10001");
  assert.equal(buildAutoCorporateEmailName("Lý Minh Châu", "VM11212"), "chaulm.vm11212");
  assert.equal(buildAutoCorporateEmailName("Dương Ngọc Hà My", "VM12061"), "mydnh.vm12061");
  assert.equal(buildAutoCorporateEmailName("Lê Bình", ""), "binhl.vmxxxx");
  assert.equal(buildAutoCorporateEmailName("", ""), "nv.vmxxxx");
});

test("slugifyDepartmentName auto-slugifies Vietnamese department names cleanly", async () => {
  const { slugifyDepartmentName } = await import("./hr-helpers.ts");

  assert.equal(slugifyDepartmentName("Phòng Pháp chế"), "phap-che");
  assert.equal(slugifyDepartmentName("Phòng Hành chính Nhân sự"), "hanh-chinh-nhan-su");
  assert.equal(slugifyDepartmentName("Ban Giám Đốc"), "ban-giam-doc");
  assert.equal(slugifyDepartmentName("Kế toán & Tài chính"), "ke-toan-tai-chinh");
  assert.equal(slugifyDepartmentName(""), "");
});

test("role, status, initials, sorting, and API error helpers format Admin Tổng UI states", async () => {
  const {
    getWorkspaceRoleMeta,
    getAccountStatusMeta,
    getEmployeeInitials,
    sortWithComparator,
    extractApiErrorMessage,
  } = await import("./hr-helpers.ts");

  const adminRole = getWorkspaceRoleMeta(20);
  assert.equal(adminRole.label, "Quản trị phòng (Admin)");
  assert.equal(adminRole.shortLabel, "Trưởng phòng / Admin");
  assert.match(adminRole.badgeClass, /bg-accent-subtle/);

  const memberRole = getWorkspaceRoleMeta(15);
  assert.equal(memberRole.label, "Nhân viên (Member)");
  assert.equal(memberRole.shortLabel, "Thành viên");

  assert.equal(getAccountStatusMeta(true).label, "Hoạt động");
  assert.match(getAccountStatusMeta(true).badgeClass, /bg-success-subtle/);
  assert.equal(getAccountStatusMeta(false).label, "Đã khóa");
  assert.match(getAccountStatusMeta(false).badgeClass, /bg-danger-subtle/);

  assert.equal(getEmployeeInitials("Nguyễn Văn Minh"), "NM");
  assert.equal(getEmployeeInitials(""), "NV");

  const sorted = sortWithComparator([3, 1, 2], (a, b) => a - b);
  assert.deepEqual(sorted, [1, 2, 3]);

  assert.equal(
    extractApiErrorMessage({ response: { data: { detail: "Email đã tồn tại trên hệ thống." } } }, "Lỗi"),
    "Email đã tồn tại trên hệ thống."
  );
  assert.equal(extractApiErrorMessage(null, "Lỗi mặc định"), "Lỗi mặc định");
});

test("Regular-user HR sidebar clutter and org chart are removed while Admin Tổng Web & God Mode are wired", () => {
  const webRoot = path.resolve(__dirname, "../..");
  const repoRoot = path.resolve(webRoot, "../..");
  const adminRoot = path.join(repoRoot, "apps/admin");

  const routeConfig = fs.readFileSync(path.join(webRoot, "app/routes/core.ts"), "utf8");
  const workspaceConstants = fs.readFileSync(path.join(repoRoot, "packages/constants/src/workspace.ts"), "utf8");
  const workspaceMenu = fs.readFileSync(path.join(webRoot, "components/workspace/sidebar/workspace-menu.tsx"), "utf8");
  const sidebarHelper = fs.readFileSync(path.join(webRoot, "components/workspace/sidebar/helper.tsx"), "utf8");
  const navPrefs = fs.readFileSync(path.join(webRoot, "hooks/use-navigation-preferences.ts"), "utf8");
  const dashboardRoot = fs.readFileSync(path.join(webRoot, "components/personal-dashboard/root.tsx"), "utf8");
  const hrRoot = fs.readFileSync(path.join(webRoot, "components/hr/hr-directory-root.tsx"), "utf8");

  // 1. Restricted URL kept, regular-user sidebar items & workspace route removed
  assert.match(workspaceConstants, /"hr"/);
  assert.doesNotMatch(workspaceConstants, /hr_directory/);
  assert.doesNotMatch(workspaceMenu, /hr_directory/);
  assert.doesNotMatch(sidebarHelper, /hr_directory/);
  assert.doesNotMatch(navPrefs, /hr_directory/);
  assert.match(routeConfig, /route\("hr",\s*"\.\/\(all\)\/hr\/page\.tsx"\)/);
  assert.doesNotMatch(routeConfig, /:workspaceSlug\/hr/);

  // 2. Deleted bloated org chart & workspace page files
  assert.equal(fs.existsSync(path.join(webRoot, "components/hr/org-tree-view.tsx")), false);
  assert.equal(fs.existsSync(path.join(webRoot, "components/hr/employee-detail-drawer.tsx")), false);
  assert.equal(fs.existsSync(path.join(webRoot, "app/(all)/[workspaceSlug]/(projects)/hr/page.tsx")), false);

  // 3. Personal dashboard header gates /hr/ strictly to is_instance_admin
  assert.match(dashboardRoot, /HR_ADMIN_ACCESS/);
  assert.match(dashboardRoot, /hrAccess\?\.is_instance_admin === true/);
  assert.match(dashboardRoot, /Quản lý Nhân sự/);

  // 4. Web /hr page enforces Admin Tổng permission gate
  assert.match(hrRoot, /Trang này chỉ dành cho Admin Tổng \(Quản trị viên hệ thống\)/);

  // 5. God Mode (apps/admin) registers /users/ route, sidebar menu, header breadcrumb, and page
  const adminSidebarCore = fs.readFileSync(path.join(adminRoot, "hooks/use-sidebar-menu/core.ts"), "utf8");
  const adminSidebarIndex = fs.readFileSync(path.join(adminRoot, "hooks/use-sidebar-menu/index.ts"), "utf8");
  const adminHeaderCore = fs.readFileSync(path.join(adminRoot, "components/common/header/core.ts"), "utf8");
  const adminRoutes = fs.readFileSync(path.join(adminRoot, "app/routes.ts"), "utf8");
  const adminUsersPagePath = path.join(adminRoot, "app/(all)/(dashboard)/users/page.tsx");

  assert.match(adminSidebarCore, /href:\s*`\/users\/`|href:\s*"\/users\/"/);
  assert.match(adminSidebarIndex, /coreSidebarMenuLinks\.users/);
  assert.match(adminHeaderCore, /users:\s*"Nhân sự & Phòng ban"/);
  assert.match(adminRoutes, /route\("users",\s*"\.\/\(all\)\/\(dashboard\)\/users\/page\.tsx"\)/);
  assert.equal(fs.existsSync(adminUsersPagePath), true);
});
