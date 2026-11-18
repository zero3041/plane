const assert = require("node:assert/strict");
const { test } = require("node:test");

test("dashboard data payload only contains validated issue filters", async () => {
  const { getDashboardViewFilters, getDashboardFilters } = await import("./helpers.ts");
  const filters = getDashboardFilters(
    new URLSearchParams(
      "bucket=overdue&workspace_slug=team&project_id=project-1&columns=work-item,state&sort_by=name&saved_view_id=view-1"
    )
  );
  assert.deepEqual(getDashboardViewFilters(filters), {
    bucket: "overdue",
    workspace_slug: "team",
    project_id: "project-1",
    due_range: "all",
    include_sub_issues: true,
  });
});

test("dashboard data cache keys change with API filter values and omit page bucket", async () => {
  const { getDashboardViewFilters, getDashboardDataFilters } = await import("./helpers.ts");
  const base = {
    bucket: "overdue",
    workspace_slug: "",
    project_id: "",
    state_id: "",
    priority: "",
    assignee_id: "",
    due_range: "all",
    include_sub_issues: true,
    columns: [],
    sort_by: "due_date",
    sort_direction: "asc",
    saved_view_id: "",
  };
  assert.notDeepEqual(getDashboardViewFilters(base), getDashboardViewFilters({ ...base, workspace_slug: "team" }));
  assert.notDeepEqual(getDashboardViewFilters(base), getDashboardViewFilters({ ...base, project_id: "project-a" }));
  assert.equal("bucket" in getDashboardDataFilters(base), false);
  assert.deepEqual(getDashboardDataFilters(base), getDashboardDataFilters({ ...base, bucket: "completed" }));
  assert.notDeepEqual(getDashboardDataFilters(base), getDashboardDataFilters({ ...base, workspace_slug: "team" }));
});
