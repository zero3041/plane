const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const webRoot = path.resolve(__dirname, "../..");
const repoRoot = path.resolve(webRoot, "../..");
const routeConfig = fs.readFileSync(path.join(webRoot, "app/routes/core.ts"), "utf8");
const workspaceMenu = fs.readFileSync(path.join(webRoot, "components/workspace/sidebar/workspace-menu.tsx"), "utf8");
const workspaceConstants = fs.readFileSync(path.join(repoRoot, "packages/constants/src/workspace.ts"), "utf8");
const pagePath = path.join(webRoot, "app/(all)/[workspaceSlug]/(projects)/dashboards/page.tsx");

test("workspace dashboard page is routed and available from workspace navigation", () => {
  assert.match(routeConfig, /:workspaceSlug\/dashboards/);
  assert.match(workspaceMenu, /key: "dashboards"[\s\S]*?href: `\/\$\{workspaceSlug\}\/dashboards\//);
  assert.match(workspaceMenu, /Icon: DashboardsOutline/);
  assert.match(workspaceConstants, /WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS\["dashboards"\]/);
  assert.ok(fs.existsSync(pagePath));
  const page = fs.readFileSync(pagePath, "utf8");
  assert.match(page, /workspace_slug:\s*workspace/);
  assert.match(page, /<PersonalDashboardBuilder/);
});
