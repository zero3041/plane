const assert = require("node:assert/strict");
const { test } = require("node:test");

test("identifies trend widget types", async () => {
  const { isTrendWidgetType, TREND_WIDGET_TYPES } = await import("./dashboard-trend-helpers.ts");
  assert.deepEqual(TREND_WIDGET_TYPES, ["created_vs_resolved", "backlog_aging", "resolution_time"]);
  assert.equal(isTrendWidgetType("created_vs_resolved"), true);
  assert.equal(isTrendWidgetType("kpi_overview"), false);
});

test("normalizes trend config with defaults and bounds", async () => {
  const { getTrendConfig } = await import("./dashboard-trend-helpers.ts");
  assert.deepEqual(getTrendConfig({}), { period: "week", range_days: 90 });
  assert.deepEqual(getTrendConfig({ period: "month", range_days: 30 }), { period: "month", range_days: 30 });
  assert.deepEqual(getTrendConfig({ period: "year", range_days: 3 }), { period: "week", range_days: 7 });
  assert.deepEqual(getTrendConfig({ period: "day", range_days: 9999 }), { period: "day", range_days: 365 });
  assert.deepEqual(getTrendConfig({ range_days: "abc" }), { period: "week", range_days: 90 });
  assert.deepEqual(getTrendConfig({ range_days: 45.6 }), { period: "week", range_days: 46 });
});

test("updates trend config immutably", async () => {
  const { setTrendPeriod, setTrendRangeDays } = await import("./dashboard-trend-helpers.ts");
  const config = { version: 1, period: "week", range_days: 90 };
  assert.deepEqual(setTrendPeriod(config, "day"), { version: 1, period: "day", range_days: 90 });
  assert.deepEqual(setTrendRangeDays(config, 1000), { version: 1, period: "week", range_days: 365 });
  assert.equal(config.period, "week");
  assert.equal(config.range_days, 90);
});

test("default config per trend widget type", async () => {
  const { getDefaultTrendConfig } = await import("./dashboard-trend-helpers.ts");
  assert.deepEqual(getDefaultTrendConfig("created_vs_resolved"), { version: 1, period: "week", range_days: 90 });
  assert.deepEqual(getDefaultTrendConfig("resolution_time"), { version: 1, range_days: 90 });
  assert.deepEqual(getDefaultTrendConfig("backlog_aging"), { version: 1 });
});

test("range options include presets and the current custom value sorted", async () => {
  const { getTrendRangeOptions } = await import("./dashboard-trend-helpers.ts");
  assert.deepEqual(getTrendRangeOptions(90), [7, 14, 30, 90, 180, 365]);
  assert.deepEqual(getTrendRangeOptions(45), [7, 14, 30, 45, 90, 180, 365]);
});

test("maps created vs resolved buckets into two-series chart data", async () => {
  const { getCreatedVsResolvedChart } = await import("./dashboard-trend-helpers.ts");
  const chart = getCreatedVsResolvedChart({
    period: "week",
    range_days: 90,
    buckets: [
      { start: "2026-11-02", created: 4, resolved: 2 },
      { start: "2026-11-09", created: 0, resolved: 8 },
    ],
    totals: { created: 4, resolved: 10 },
    drilldown: { created: { bucket: "all" }, resolved: { bucket: "completed" } },
    history_note: null,
  });
  assert.equal(chart.max, 8);
  assert.deepEqual(chart.totals, { created: 4, resolved: 10 });
  assert.deepEqual(chart.bars[0], {
    start: "2026-11-02",
    created: 4,
    resolved: 2,
    createdPercent: 50,
    resolvedPercent: 25,
  });
  assert.equal(chart.bars[1].createdPercent, 0);
  assert.equal(chart.bars[1].resolvedPercent, 100);
  assert.deepEqual(chart.drilldown.created, { bucket: "all" });
  assert.deepEqual(chart.drilldown.resolved, { bucket: "completed" });
  assert.equal(chart.historyNote, null);
});

test("created vs resolved tolerates missing data and defaults resolved drilldown", async () => {
  const { getCreatedVsResolvedChart } = await import("./dashboard-trend-helpers.ts");
  const chart = getCreatedVsResolvedChart(undefined);
  assert.deepEqual(chart.bars, []);
  assert.deepEqual(chart.totals, { created: 0, resolved: 0 });
  assert.equal(chart.max, 0);
  assert.deepEqual(chart.drilldown.resolved, { bucket: "completed" });
  assert.deepEqual(chart.drilldown.created, { bucket: "all_items" });
  const noted = getCreatedVsResolvedChart({ buckets: [], history_note: "no_completed_at" });
  assert.equal(noted.historyNote, "no_completed_at");
});

test("maps backlog aging buckets into bars with drilldown", async () => {
  const { getBacklogAgingBars } = await import("./dashboard-trend-helpers.ts");
  const bars = getBacklogAgingBars({
    buckets: [
      { key: "0_7", label: "0-7", count: 10, drilldown: { bucket: "all_open" } },
      { key: "8_14", label: "8-14", count: 5 },
      { key: "30_plus", label: "30+", count: 0, drilldown: { bucket: "all_open" } },
    ],
  });
  assert.deepEqual(
    bars.map((bar) => [bar.key, bar.label, bar.count, bar.percent]),
    [
      ["0_7", "0-7", 10, 100],
      ["8_14", "8-14", 5, 50],
      ["30_plus", "30+", 0, 0],
    ]
  );
  assert.deepEqual(bars[0].drilldown, { bucket: "all_open" });
  assert.deepEqual(bars[1].drilldown, { bucket: "all_open" });
  assert.deepEqual(getBacklogAgingBars(undefined), []);
});

test("builds resolution time tiles and formats days", async () => {
  const { getResolutionTimeTiles } = await import("./dashboard-trend-helpers.ts");
  const tiles = getResolutionTimeTiles({ count: 12, average_days: 3.456, median_days: 2, p85_days: null });
  assert.deepEqual(
    tiles.map((tile) => [tile.key, tile.value]),
    [
      ["count", "12"],
      ["average_days", "3.5"],
      ["median_days", "2.0"],
      ["p85_days", null],
    ]
  );
  assert.deepEqual(tiles[0].drilldown, { bucket: "completed" });
  const custom = getResolutionTimeTiles({ count: 1, drilldown: { bucket: "completed", project_id: "p1" } });
  assert.deepEqual(custom[1].drilldown, { bucket: "completed", project_id: "p1" });
});

test("reads history note only when it is a non-empty string", async () => {
  const { getTrendHistoryNote } = await import("./dashboard-trend-helpers.ts");
  assert.equal(getTrendHistoryNote({ history_note: "truncated" }), "truncated");
  assert.equal(getTrendHistoryNote({ history_note: "" }), null);
  assert.equal(getTrendHistoryNote({ history_note: null }), null);
  assert.equal(getTrendHistoryNote(undefined), null);
});

test("formats bucket start labels by period in UTC", async () => {
  const { formatTrendBucketLabel } = await import("./dashboard-trend-helpers.ts");
  assert.equal(formatTrendBucketLabel("2026-11-02", "week", "en-US"), "Nov 2");
  assert.equal(formatTrendBucketLabel("2026-11-01", "month", "en-US"), "Nov 2026");
  assert.equal(formatTrendBucketLabel("not-a-date", "day", "en-US"), "not-a-date");
});

test("maps known history note codes to translation keys and keeps free text", async () => {
  const { getTrendHistoryNoteView } = await import("./dashboard-trend-helpers.ts");
  assert.deepEqual(getTrendHistoryNoteView("insufficient_history"), {
    key: "home.personal_dashboard.history_insufficient",
    text: null,
  });
  assert.deepEqual(getTrendHistoryNoteView("truncated"), {
    key: "home.personal_dashboard.history_truncated",
    text: null,
  });
  assert.deepEqual(getTrendHistoryNoteView("no_completed_at"), {
    key: "home.personal_dashboard.history_missing_completed_at",
    text: null,
  });
  assert.deepEqual(getTrendHistoryNoteView("no_completed_in_range"), {
    key: "home.personal_dashboard.history_no_completed_in_range",
    text: null,
  });
  assert.deepEqual(getTrendHistoryNoteView("Only 5000 rows used"), { key: null, text: "Only 5000 rows used" });
  assert.equal(getTrendHistoryNoteView(null), null);
});

test("labels trend widget types", async () => {
  const { getDashboardWidgetLabel } = await import("./dashboard-helpers.ts");
  assert.equal(getDashboardWidgetLabel("created_vs_resolved"), "home.personal_dashboard.widget_created_vs_resolved");
  assert.equal(getDashboardWidgetLabel("backlog_aging"), "home.personal_dashboard.widget_backlog_aging");
  assert.equal(getDashboardWidgetLabel("resolution_time"), "home.personal_dashboard.widget_resolution_time");
});
