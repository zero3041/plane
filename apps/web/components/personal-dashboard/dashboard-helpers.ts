import type {
  IDashboardDataResponse,
  IDashboardKpiData,
  IDashboardWidget,
  IDashboardWidgetData,
  IPersonalDashboardResponse,
  IPersonalDashboardSavedView,
  TDashboardDrilldown,
  TDashboardKpiMetric,
  TDashboardRefreshInterval,
  TDashboardWidgetConfig,
  TDashboardWidgetType,
} from "@plane/types";
import type { TDashboardFilters, TDashboardFilterUpdates } from "./helpers";

const WIDGET_LABELS: Record<TDashboardWidgetType, string> = {
  kpi_overview: "home.personal_dashboard.widget_overview",
  filter_results: "home.personal_dashboard.widget_filter_results",
  breakdown: "home.personal_dashboard.widget_breakdown",
  assignee_workload: "home.personal_dashboard.widget_workload",
  overdue_upcoming: "home.personal_dashboard.widget_due_issues",
  created_vs_resolved: "home.personal_dashboard.widget_created_vs_resolved",
  backlog_aging: "home.personal_dashboard.widget_backlog_aging",
  resolution_time: "home.personal_dashboard.widget_resolution_time",
};

const GRID_COLUMNS = 12;
const HALF_WIDTH = 6;
const ROW_HEIGHT = 4;
const MIN_BAR_PERCENT = 3;

const WIDGET_SPAN_CLASSES: Record<number, string> = {
  1: "md:col-span-1 lg:col-span-1",
  2: "md:col-span-1 lg:col-span-2",
  3: "md:col-span-1 lg:col-span-3",
  4: "md:col-span-1 lg:col-span-4",
  5: "md:col-span-1 lg:col-span-5",
  6: "md:col-span-1 lg:col-span-6",
  7: "md:col-span-2 lg:col-span-7",
  8: "md:col-span-2 lg:col-span-8",
  9: "md:col-span-2 lg:col-span-9",
  10: "md:col-span-2 lg:col-span-10",
  11: "md:col-span-2 lg:col-span-11",
  12: "md:col-span-2 lg:col-span-12",
};

export const DASHBOARD_REFRESH_INTERVALS: TDashboardRefreshInterval[] = [0, 300, 900, 1800];

export const DASHBOARD_REFRESH_LABELS: Record<TDashboardRefreshInterval, string> = {
  0: "home.personal_dashboard.refresh_off",
  300: "home.personal_dashboard.refresh_5m",
  900: "home.personal_dashboard.refresh_15m",
  1800: "home.personal_dashboard.refresh_30m",
};

const KPI_METRICS: { key: TDashboardKpiMetric; labelKey: string }[] = [
  { key: "total", labelKey: "home.personal_dashboard.work_items" },
  { key: "open", labelKey: "home.personal_dashboard.all_open" },
  { key: "completed", labelKey: "home.personal_dashboard.completed" },
  { key: "overdue", labelKey: "home.personal_dashboard.overdue" },
  { key: "due_soon", labelKey: "home.personal_dashboard.due_soon" },
  { key: "unassigned_open", labelKey: "home.personal_dashboard.unassigned_label" },
];

const DRILLDOWN_KEYS = [
  "bucket",
  "workspace_slug",
  "project_id",
  "state_id",
  "priority",
  "assignee_id",
  "due_range",
] as const;

/** Dashboard data API buckets use "all" = everything and "all_open" = open; the personal list uses "all_items" and "all". */
const API_TO_LIST_BUCKET: Record<string, string> = { all: "all_items", all_open: "all" };

const WIDGET_ERROR_KEYS: Record<string, string> = {
  saved_view_not_found: "home.personal_dashboard.saved_view_not_found",
};

export function getDashboardWidgetLabel(type: string): string {
  return WIDGET_LABELS[type as TDashboardWidgetType] ?? "home.personal_dashboard.global_title";
}

export function getDashboardWidgetSpan(widget: Pick<IDashboardWidget, "layout">): string {
  const rawWidth = Number(widget.layout.w);
  const span = Number.isFinite(rawWidth) ? Math.min(GRID_COLUMNS, Math.max(1, Math.round(rawWidth))) : HALF_WIDTH;
  return WIDGET_SPAN_CLASSES[span] ?? WIDGET_SPAN_CLASSES[HALF_WIDTH];
}

export function sortDashboardWidgets(widgets: IDashboardWidget[]): IDashboardWidget[] {
  const sorted = [...widgets];
  sorted.sort(
    (a, b) =>
      a.layout.y - b.layout.y || a.layout.x - b.layout.x || (a.created_at ?? "").localeCompare(b.created_at ?? "")
  );
  return sorted;
}

export function reorderDashboardWidgets(
  widgets: IDashboardWidget[],
  fromIndex: number,
  toIndex: number
): IDashboardWidget[] {
  const sorted = sortDashboardWidgets(widgets);
  if (fromIndex < 0 || fromIndex >= sorted.length || toIndex < 0 || toIndex >= sorted.length) return sorted;
  const [moved] = sorted.splice(fromIndex, 1);
  sorted.splice(toIndex, 0, moved);
  const reordered: IDashboardWidget[] = [];
  for (const [index, widget] of sorted.entries()) {
    reordered.push({
      ...widget,
      layout: { ...widget.layout, x: index % 2 === 0 ? 0 : HALF_WIDTH, y: Math.floor(index / 2) * ROW_HEIGHT },
    });
  }
  return reordered;
}

export function getRefreshIntervalMs(seconds: number | undefined): number {
  return DASHBOARD_REFRESH_INTERVALS.includes(seconds as TDashboardRefreshInterval) ? (seconds as number) * 1000 : 0;
}

export function getWidgetResult(
  response: IDashboardDataResponse | undefined,
  widgetId: string
): IDashboardWidgetData | undefined {
  return response?.widgets?.[widgetId];
}

export function getWidgetErrorKey(result: { error?: unknown } | undefined): string | null {
  if (!result?.error) return null;
  return (
    (typeof result.error === "string" ? WIDGET_ERROR_KEYS[result.error] : undefined) ??
    "home.personal_dashboard.widget_load_error"
  );
}

function pickDrilldown(drilldown: Record<string, unknown>): TDashboardDrilldown {
  const picked: TDashboardDrilldown = {};
  for (const key of DRILLDOWN_KEYS) {
    const value = drilldown[key];
    if (typeof value === "string") picked[key] = value;
  }
  return picked;
}

/** Merge a widget drilldown with the active dashboard filters, expressed as personal-list URL updates. */
export function getDrilldownFilterUpdates(
  filters: TDashboardFilters,
  drilldown: Record<string, unknown>
): TDashboardFilterUpdates {
  const merged = {
    bucket: filters.bucket as string,
    workspace_slug: filters.workspace_slug,
    project_id: filters.project_id,
    state_id: filters.state_id,
    priority: filters.priority as string,
    assignee_id: filters.assignee_id,
    due_range: filters.due_range as string,
    ...pickDrilldown(drilldown),
  };
  return {
    ...merged,
    bucket: API_TO_LIST_BUCKET[merged.bucket] ?? merged.bucket,
    include_sub_issues: String(filters.include_sub_issues),
    columns: filters.columns,
    sort_by: filters.sort_by,
    sort_direction: filters.sort_direction,
    saved_view_id: "",
  };
}

export interface IDashboardKpiMetricView {
  key: TDashboardKpiMetric;
  labelKey: string;
  count: number | null;
  drilldown: TDashboardDrilldown | null;
}

export function getKpiMetrics(data: Partial<IDashboardKpiData> | undefined): IDashboardKpiMetricView[] {
  return KPI_METRICS.map(({ key, labelKey }) => {
    const count = data?.overview?.[key];
    return {
      key,
      labelKey,
      count: typeof count === "number" ? count : null,
      drilldown: data?.drilldown?.[key] ?? null,
    };
  });
}

export interface IDashboardBarRow {
  id: string;
  label: string;
  count: number;
  percent: number;
  drilldown: TDashboardDrilldown | null;
}

export function getDashboardBarRows(rows: Array<Record<string, unknown>> | undefined): IDashboardBarRow[] {
  const mapped = (rows ?? []).map((row, index) => {
    const label = String(row.name ?? row.display_name ?? row.label ?? `#${index + 1}`);
    const drilldown = typeof row.drilldown === "object" && row.drilldown !== null ? row.drilldown : null;
    return {
      id: String(row.id ?? label),
      label,
      count: Number(row.count ?? row.open_count ?? 0) || 0,
      drilldown: drilldown as TDashboardDrilldown | null,
    };
  });
  const max = Math.max(1, ...mapped.map((row) => row.count));
  return mapped.map((row) => ({
    id: row.id,
    label: row.label,
    count: row.count,
    drilldown: row.drilldown,
    percent: Math.max(MIN_BAR_PERCENT, Math.round((row.count / max) * 100)),
  }));
}

export function getBreakdownFallbackRows(
  widget: Pick<IDashboardWidget, "type" | "config">,
  fallbackData: Pick<IPersonalDashboardResponse, "state_breakdown" | "assignee_workload"> | undefined,
  hasError = false
): Array<Record<string, unknown>> | undefined {
  if (hasError || !fallbackData) return undefined;
  if (widget.type === "assignee_workload") {
    return fallbackData.assignee_workload as unknown as Array<Record<string, unknown>> | undefined;
  }
  if (widget.type === "breakdown") {
    const dimension = typeof widget.config.dimension === "string" ? widget.config.dimension : "state";
    if (dimension !== "state") return undefined;
    return fallbackData.state_breakdown as unknown as Array<Record<string, unknown>> | undefined;
  }
  return undefined;
}

const FILTER_RESULTS_BUCKET_OPTIONS = [
  { value: "all_items", labelKey: "home.personal_dashboard.all_items" },
  { value: "all_open", labelKey: "home.personal_dashboard.all_open" },
  { value: "overdue", labelKey: "home.personal_dashboard.overdue" },
  { value: "upcoming", labelKey: "home.personal_dashboard.upcoming" },
  { value: "high_priority", labelKey: "home.personal_dashboard.high_priority" },
  { value: "blocked_or_paused", labelKey: "home.personal_dashboard.blocked_or_paused" },
  { value: "completed", labelKey: "home.personal_dashboard.completed" },
] as const;

const OVERDUE_UPCOMING_BUCKET_OPTIONS = [
  { value: "all_open", labelKey: "home.personal_dashboard.all_open" },
  { value: "overdue", labelKey: "home.personal_dashboard.overdue" },
  { value: "upcoming", labelKey: "home.personal_dashboard.upcoming" },
  { value: "high_priority", labelKey: "home.personal_dashboard.high_priority" },
] as const;

export function getWidgetBucketOptions(widgetType: string): ReadonlyArray<{ value: string; labelKey: string }> {
  return widgetType === "overdue_upcoming" ? OVERDUE_UPCOMING_BUCKET_OPTIONS : FILTER_RESULTS_BUCKET_OPTIONS;
}

export function getWidgetBucketValue(widgetType: string, rawBucket: unknown): string {
  const bucket = typeof rawBucket === "string" ? rawBucket : "";
  if (widgetType === "overdue_upcoming") {
    return OVERDUE_UPCOMING_BUCKET_OPTIONS.some((option) => option.value === bucket) ? bucket : "all_open";
  }
  if (!bucket) return "all_items";
  if (bucket === "all") return "all_open";
  return bucket;
}

export function getSavedViewSelectOptions(
  savedViews: Pick<IPersonalDashboardSavedView, "id" | "name">[],
  currentSavedViewId: string,
  noSavedViewValue: string,
  noSavedViewLabel: string,
  unavailableLabel: string
): Array<{ value: string; label: string }> {
  const hasCurrent = !currentSavedViewId || savedViews.some((view) => view.id === currentSavedViewId);
  return [
    { value: noSavedViewValue, label: noSavedViewLabel },
    ...savedViews.map((view) => ({ value: view.id, label: view.name })),
    ...(hasCurrent ? [] : [{ value: currentSavedViewId, label: unavailableLabel }]),
  ];
}

export function formatDashboardGeneratedAt(
  value: string | undefined,
  locale: string,
  timeZone?: string
): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(date);
}

export function getWidgetSavedViewId(config: TDashboardWidgetConfig): string {
  return typeof config.saved_view_id === "string" ? config.saved_view_id : "";
}

export function setWidgetSavedViewId(config: TDashboardWidgetConfig, savedViewId: string): TDashboardWidgetConfig {
  const { saved_view_id: _previous, ...rest } = config;
  return savedViewId ? { ...rest, saved_view_id: savedViewId } : rest;
}
