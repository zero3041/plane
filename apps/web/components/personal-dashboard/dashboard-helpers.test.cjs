const assert = require("node:assert/strict");
const { test } = require("node:test");

test("reorders widgets immutably and normalizes positions", async () => {
  const { reorderDashboardWidgets } = await import("./dashboard-helpers.ts");
  const widgets = [
    {
      id: "one",
      dashboard: "d1",
      type: "kpi_overview",
      config_version: 1,
      config: {},
      layout: { x: 0, y: 0, w: 6, h: 3 },
    },
    {
      id: "two",
      dashboard: "d1",
      type: "filter_results",
      config_version: 1,
      config: {},
      layout: { x: 6, y: 0, w: 6, h: 4 },
    },
    {
      id: "three",
      dashboard: "d1",
      type: "assignee_workload",
      config_version: 1,
      config: {},
      layout: { x: 0, y: 4, w: 6, h: 3 },
    },
  ];
  const next = reorderDashboardWidgets(widgets, 0, 2);
  assert.deepEqual(
    next.map((widget) => widget.id),
    ["two", "three", "one"]
  );
  assert.deepEqual(
    next.map(({ layout }) => [layout.x, layout.y]),
    [
      [0, 0],
      [6, 0],
      [0, 4],
    ]
  );
  assert.deepEqual(
    widgets.map((widget) => widget.id),
    ["one", "two", "three"]
  );
});

test("dashboard widget labels and spans have safe literal Tailwind classes", async () => {
  const { getDashboardWidgetLabel, getDashboardWidgetSpan } = await import("./dashboard-helpers.ts");
  assert.equal(getDashboardWidgetLabel("kpi_overview"), "home.personal_dashboard.widget_overview");
  assert.equal(getDashboardWidgetLabel("unknown"), "home.personal_dashboard.global_title");
  assert.equal(getDashboardWidgetSpan({ layout: { x: 0, y: 0, w: 6, h: 3 } }), "md:col-span-1 lg:col-span-6");
  assert.equal(getDashboardWidgetSpan({ layout: { x: 0, y: 0, w: 9, h: 3 } }), "md:col-span-2 lg:col-span-9");
  assert.equal(getDashboardWidgetSpan({ layout: { x: 0, y: 0, w: 12, h: 3 } }), "md:col-span-2 lg:col-span-12");
  assert.equal(getDashboardWidgetSpan({ layout: { x: 0, y: 0, w: 99, h: 3 } }), "md:col-span-2 lg:col-span-12");
});

test("breakdown fallback rows only use state breakdown for state dimension and never mask errors", async () => {
  const { getBreakdownFallbackRows } = await import("./dashboard-helpers.ts");
  const fallback = {
    state_breakdown: [{ id: "s1", name: "Todo", count: 2 }],
    assignee_workload: [{ id: "u1", display_name: "Ana", open_count: 1 }],
  };
  assert.deepEqual(
    getBreakdownFallbackRows({ type: "breakdown", config: { dimension: "state" } }, fallback, false),
    fallback.state_breakdown
  );
  assert.equal(
    getBreakdownFallbackRows({ type: "breakdown", config: { dimension: "priority" } }, fallback, false),
    undefined
  );
  assert.equal(
    getBreakdownFallbackRows({ type: "breakdown", config: { dimension: "assignee" } }, fallback, false),
    undefined
  );
  assert.equal(
    getBreakdownFallbackRows({ type: "breakdown", config: { dimension: "state" } }, fallback, true),
    undefined
  );
  assert.deepEqual(
    getBreakdownFallbackRows({ type: "assignee_workload", config: {} }, fallback, false),
    fallback.assignee_workload
  );
});

test("widget bucket options exclude completed for overdue_upcoming and preserve foreign saved views", async () => {
  const { getWidgetBucketOptions, getWidgetBucketValue, getSavedViewSelectOptions } =
    await import("./dashboard-helpers.ts");
  const overdueBuckets = new Set(getWidgetBucketOptions("overdue_upcoming").map((item) => item.value));
  assert.equal(overdueBuckets.has("completed"), false);
  assert.equal(overdueBuckets.has("all_items"), false);
  assert.equal(getWidgetBucketValue("overdue_upcoming", "completed"), "all_open");
  assert.equal(getWidgetBucketValue("filter_results", undefined), "all_items");
  assert.equal(getWidgetBucketValue("filter_results", "all"), "all_open");

  const options = getSavedViewSelectOptions(
    [{ id: "editor-view", name: "Editor view" }],
    "owner-view",
    "none",
    "No saved view",
    "Unavailable view"
  );
  assert.deepEqual(options, [
    { value: "none", label: "No saved view" },
    { value: "editor-view", label: "Editor view" },
    { value: "owner-view", label: "Unavailable view" },
  ]);
});
