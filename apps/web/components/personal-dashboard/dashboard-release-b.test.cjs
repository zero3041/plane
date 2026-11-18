const assert = require("node:assert/strict");
const { test } = require("node:test");

const widget = (id, x, y, created_at) => ({
  id,
  dashboard: "d1",
  type: "kpi_overview",
  config_version: 1,
  config: {},
  layout: { x, y, w: 6, h: 3 },
  created_at,
});

const baseFilters = {
  bucket: "all",
  workspace_slug: "team",
  project_id: "",
  state_id: "",
  priority: "",
  assignee_id: "",
  due_range: "all",
  include_sub_issues: true,
  columns: [],
  sort_by: "due_date",
  sort_direction: "asc",
  saved_view_id: "view-1",
};

test("sorts widgets by layout y, then x, then created_at without mutating", async () => {
  const { sortDashboardWidgets } = await import("./dashboard-helpers.ts");
  const widgets = [
    widget("c", 0, 4, "2026-01-01T00:00:00Z"),
    widget("b", 6, 0, "2026-01-01T00:00:00Z"),
    widget("a2", 0, 0, "2026-01-02T00:00:00Z"),
    widget("a1", 0, 0, "2026-01-01T00:00:00Z"),
  ];
  assert.deepEqual(
    sortDashboardWidgets(widgets).map((item) => item.id),
    ["a1", "a2", "b", "c"]
  );
  assert.equal(widgets[0].id, "c");
});

test("reorder works on the sorted order and writes normalized positions", async () => {
  const { reorderDashboardWidgets } = await import("./dashboard-helpers.ts");
  const widgets = [widget("second", 6, 0), widget("first", 0, 0), widget("third", 0, 4)];
  const next = reorderDashboardWidgets(widgets, 2, 0);
  assert.deepEqual(
    next.map((item) => item.id),
    ["third", "first", "second"]
  );
  assert.deepEqual(
    next.map(({ layout }) => [layout.x, layout.y]),
    [
      [0, 0],
      [6, 0],
      [0, 4],
    ]
  );
});

test("refresh interval converts allowed seconds to milliseconds and disables otherwise", async () => {
  const { getRefreshIntervalMs, DASHBOARD_REFRESH_INTERVALS } = await import("./dashboard-helpers.ts");
  assert.deepEqual(DASHBOARD_REFRESH_INTERVALS, [0, 300, 900, 1800]);
  assert.equal(getRefreshIntervalMs(0), 0);
  assert.equal(getRefreshIntervalMs(300), 300000);
  assert.equal(getRefreshIntervalMs(1800), 1800000);
  assert.equal(getRefreshIntervalMs(42), 0);
  assert.equal(getRefreshIntervalMs(undefined), 0);
});

test("reads widget results from the response envelope", async () => {
  const { getWidgetResult } = await import("./dashboard-helpers.ts");
  const response = {
    generated_at: "2026-11-13T08:30:00Z",
    definitions: { due_soon_days: 7, open_groups: [], overdue: "" },
    widgets: { w1: { data: { rows: [] }, error: null } },
  };
  assert.deepEqual(getWidgetResult(response, "w1"), { data: { rows: [] }, error: null });
  assert.equal(getWidgetResult(response, "missing"), undefined);
  assert.equal(getWidgetResult(undefined, "w1"), undefined);
});

test("maps widget error codes to translation keys", async () => {
  const { getWidgetErrorKey } = await import("./dashboard-helpers.ts");
  assert.equal(getWidgetErrorKey(undefined), null);
  assert.equal(getWidgetErrorKey({ error: null }), null);
  assert.equal(getWidgetErrorKey({ error: "saved_view_not_found" }), "home.personal_dashboard.saved_view_not_found");
  assert.equal(getWidgetErrorKey({ error: "boom" }), "home.personal_dashboard.widget_load_error");
});

test("drilldown merges active filters, translates buckets and clears the saved view", async () => {
  const { getDrilldownFilterUpdates } = await import("./dashboard-helpers.ts");
  const { buildDashboardFilterUrl } = await import("./helpers.ts");
  const openUpdates = getDrilldownFilterUpdates(baseFilters, { bucket: "all_open", assignee_id: "unassigned" });
  assert.equal(openUpdates.bucket, "all");
  assert.equal(openUpdates.assignee_id, "unassigned");
  assert.equal(openUpdates.workspace_slug, "team");
  assert.equal(openUpdates.saved_view_id, "");
  assert.equal(
    buildDashboardFilterUrl("/", new URLSearchParams(), openUpdates),
    "/?workspace_slug=team&assignee_id=unassigned"
  );
  const sorted = getDrilldownFilterUpdates(
    { ...baseFilters, columns: ["work-item", "state"], sort_by: "name", sort_direction: "desc" },
    { bucket: "overdue" }
  );
  assert.equal(
    buildDashboardFilterUrl("/", new URLSearchParams(), sorted),
    "/?bucket=overdue&workspace_slug=team&columns=work-item%2Cstate&sort_by=name&sort_direction=desc"
  );
  const everything = getDrilldownFilterUpdates(baseFilters, { bucket: "all" });
  assert.equal(everything.bucket, "all_items");
  const inherited = getDrilldownFilterUpdates(baseFilters, { state_id: "s1" });
  assert.equal(inherited.bucket, "all_items");
  assert.equal(inherited.state_id, "s1");
  const dueSoon = getDrilldownFilterUpdates(baseFilters, { bucket: "all_open", due_range: "next_7" });
  assert.equal(buildDashboardFilterUrl("/", new URLSearchParams(), dueSoon), "/?workspace_slug=team&due_range=next_7");
});

test("drilldown ignores unknown keys and non-string values", async () => {
  const { getDrilldownFilterUpdates } = await import("./dashboard-helpers.ts");
  const updates = getDrilldownFilterUpdates(baseFilters, { evil: "x", priority: 3, bucket: "overdue" });
  assert.equal(updates.evil, undefined);
  assert.equal(updates.priority, "");
  assert.equal(updates.bucket, "overdue");
});

test("KPI metrics carry counts and drilldowns", async () => {
  const { getKpiMetrics } = await import("./dashboard-helpers.ts");
  const metrics = getKpiMetrics({
    overview: { total: 9, open: 5, overdue: 2 },
    drilldown: { overdue: { bucket: "overdue" } },
  });
  assert.deepEqual(
    metrics.map((metric) => metric.key),
    ["total", "open", "completed", "overdue", "due_soon", "unassigned_open"]
  );
  const overdue = metrics.find((metric) => metric.key === "overdue");
  assert.equal(overdue.count, 2);
  assert.deepEqual(overdue.drilldown, { bucket: "overdue" });
  assert.equal(metrics.find((metric) => metric.key === "completed").count, null);
  assert.equal(getKpiMetrics(undefined)[0].count, null);
});

test("bar rows map breakdown and workload rows with percentages", async () => {
  const { getDashboardBarRows } = await import("./dashboard-helpers.ts");
  const rows = getDashboardBarRows([
    { id: "a", name: "Todo", count: 4, drilldown: { state_id: "a" } },
    { id: "b", name: "Done", count: 0 },
    { id: "u1", name: "Ana", open_count: 2, drilldown: { bucket: "all_open", assignee_id: "u1" } },
  ]);
  assert.deepEqual(
    rows.map(({ id, label, count, percent }) => [id, label, count, percent]),
    [
      ["a", "Todo", 4, 100],
      ["b", "Done", 0, 3],
      ["u1", "Ana", 2, 50],
    ]
  );
  assert.deepEqual(rows[0].drilldown, { state_id: "a" });
  assert.equal(rows[1].drilldown, null);
  assert.deepEqual(getDashboardBarRows(undefined), []);
});

test("formats generated_at as a local time and rejects invalid values", async () => {
  const { formatDashboardGeneratedAt } = await import("./dashboard-helpers.ts");
  assert.equal(formatDashboardGeneratedAt("2026-11-13T08:30:00Z", "en-GB", "UTC"), "08:30");
  assert.equal(formatDashboardGeneratedAt("nope", "en-GB", "UTC"), null);
  assert.equal(formatDashboardGeneratedAt(undefined, "en-GB", "UTC"), null);
});

test("saved view source is read from and written to widget config immutably", async () => {
  const { getWidgetSavedViewId, setWidgetSavedViewId } = await import("./dashboard-helpers.ts");
  const config = { version: 1, filters: { bucket: "overdue" } };
  assert.equal(getWidgetSavedViewId(config), "");
  const withView = setWidgetSavedViewId(config, "view-1");
  assert.equal(getWidgetSavedViewId(withView), "view-1");
  assert.equal(config.saved_view_id, undefined);
  const cleared = setWidgetSavedViewId(withView, "");
  assert.equal("saved_view_id" in cleared, false);
  assert.deepEqual(cleared.filters, { bucket: "overdue" });
});
