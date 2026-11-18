const assert = require("node:assert/strict");
const { test } = require("node:test");

const load = () => import("./dashboard-access-helpers.ts");
const lookupUser = (id) => (id === "u9" ? "nina" : undefined);

test("missing access_role is treated as owner for backwards compatibility", async () => {
  const { getDashboardAccessRole } = await load();
  assert.equal(getDashboardAccessRole({ id: "d1" }), "owner");
  assert.equal(getDashboardAccessRole({ id: "d1", access_role: "viewer" }), "viewer");
  assert.equal(getDashboardAccessRole({ id: "d1", access_role: "bogus" }), "viewer");
  assert.equal(getDashboardAccessRole(undefined), "viewer");
});

test("owner has full permissions", async () => {
  const { getDashboardPermissions } = await load();
  assert.deepEqual(getDashboardPermissions("owner"), {
    canEditWidgets: true,
    canEditSettings: true,
    canDelete: true,
    canShare: true,
    canSetDefault: true,
    canDuplicate: true,
  });
});

test("editor can edit widgets and settings but not delete, share or set default", async () => {
  const { getDashboardPermissions } = await load();
  assert.deepEqual(getDashboardPermissions("editor"), {
    canEditWidgets: true,
    canEditSettings: true,
    canDelete: false,
    canShare: false,
    canSetDefault: false,
    canDuplicate: false,
  });
});

test("viewer is read-only", async () => {
  const { getDashboardPermissions } = await load();
  const permissions = getDashboardPermissions("viewer");
  assert.ok(Object.values(permissions).every((value) => value === false));
});

test("dashboard option label marks shared dashboards with owner name", async () => {
  const { getDashboardOptionLabel } = await load();
  assert.equal(getDashboardOptionLabel({ id: "a", name: "Mine" }), "Mine");
  assert.equal(
    getDashboardOptionLabel({ id: "b", name: "Team", access_role: "viewer", owner_display_name: "an" }),
    "Team (an)"
  );
  assert.equal(getDashboardOptionLabel({ id: "c", name: "Team", access_role: "editor" }), "Team");
});

test("default dashboard selection ignores shared dashboards' is_default", async () => {
  const { pickInitialDashboard } = await load();
  const shared = { id: "s", name: "S", is_default: true, access_role: "viewer" };
  const own = { id: "o", name: "O", is_default: true, access_role: "owner" };
  const plain = { id: "p", name: "P", is_default: false, access_role: "owner" };
  assert.equal(pickInitialDashboard([shared, plain, own], undefined).id, "o");
  assert.equal(pickInitialDashboard([shared, plain], undefined).id, "p");
  assert.equal(pickInitialDashboard([shared], undefined).id, "s");
  assert.equal(pickInitialDashboard([shared, own], "s").id, "s");
  assert.equal(pickInitialDashboard([], undefined), undefined);
});

test("shareable members exclude current user, inactive members and existing user shares", async () => {
  const { getShareableMemberOptions } = await load();
  const members = [
    { id: "u1", display_name: "me" },
    { id: "u2", display_name: "bao" },
    { id: "u3", display_name: "chi" },
    { id: "u4", display_name: "", first_name: "Dung", last_name: "Le" },
    { id: "u5", display_name: "gone", is_active: false },
  ];
  const shares = [{ id: "s1", user_id: "u3", workspace_id: null, role: "viewer" }];
  assert.deepEqual(getShareableMemberOptions(members, shares, "u1"), [
    { value: "u2", label: "bao" },
    { value: "u4", label: "Dung Le" },
  ]);
});

test("workspace share detection and share labels", async () => {
  const { hasWorkspaceShare, getShareTargetLabel } = await load();
  const shares = [
    { id: "s1", user_id: null, workspace_id: "w1", role: "viewer", workspace_name: "Team" },
    { id: "s2", user_id: "u2", workspace_id: null, role: "editor", user_display_name: "bao" },
    { id: "s3", user_id: "u9", workspace_id: null, role: "editor" },
  ];
  assert.equal(hasWorkspaceShare(shares, "w1"), true);
  assert.equal(hasWorkspaceShare(shares, "w2"), false);
  assert.equal(hasWorkspaceShare(shares, undefined), false);
  assert.equal(getShareTargetLabel(shares[0], lookupUser), "Team");
  assert.equal(getShareTargetLabel(shares[1], lookupUser), "bao");
  assert.equal(getShareTargetLabel(shares[2], lookupUser), "nina");
  assert.equal(getShareTargetLabel({ id: "s4", user_id: "x", workspace_id: null, role: "viewer" }, lookupUser), "x");
});

test("resolves share workspace slug on global dashboard without pre-filtering", async () => {
  const { resolveShareWorkspaceSlug } = await load();
  const workspaces = [
    { id: "w1", slug: "alpha", name: "Alpha" },
    { id: "w2", slug: "beta", name: "Beta" },
  ];
  assert.equal(resolveShareWorkspaceSlug("explicit", "beta", workspaces), "explicit");
  assert.equal(resolveShareWorkspaceSlug(undefined, "", workspaces), "alpha");
  assert.equal(resolveShareWorkspaceSlug(undefined, "beta", workspaces), "beta");
  assert.equal(resolveShareWorkspaceSlug(undefined, "stale", workspaces), "alpha");
  assert.equal(resolveShareWorkspaceSlug(undefined, "", []), undefined);
});

test("share payload builder produces exactly one target", async () => {
  const { buildSharePayload } = await load();
  assert.deepEqual(buildSharePayload({ kind: "user", id: "u2" }, "editor"), { user_id: "u2", role: "editor" });
  assert.deepEqual(buildSharePayload({ kind: "workspace", id: "w1" }, "viewer"), {
    workspace_id: "w1",
    role: "viewer",
  });
  assert.equal(buildSharePayload({ kind: "user", id: "" }, "viewer"), null);
});

test("template options cover the four backend templates with label keys", async () => {
  const { DASHBOARD_TEMPLATES, getTemplateLabelKey } = await load();
  assert.deepEqual(
    DASHBOARD_TEMPLATES.map((template) => template.value),
    ["portfolio", "operations", "partner", "project"]
  );
  assert.equal(getTemplateLabelKey("partner"), "home.personal_dashboard.template_partner");
  assert.equal(getTemplateLabelKey("blank"), "home.personal_dashboard.template_blank");
});
