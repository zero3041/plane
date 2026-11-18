import type {
  IDashboardBacklogAgingData,
  IDashboardCreatedResolvedData,
  IDashboardResolutionTimeData,
  IDashboardTrendConfig,
  TDashboardDrilldown,
  TDashboardTrendPeriod,
  TDashboardWidgetConfig,
  TDashboardWidgetType,
} from "@plane/types";

export const TREND_WIDGET_TYPES: TDashboardWidgetType[] = ["created_vs_resolved", "backlog_aging", "resolution_time"];
export const TREND_PERIODS: TDashboardTrendPeriod[] = ["day", "week", "month"];
export const DEFAULT_TREND_PERIOD: TDashboardTrendPeriod = "week";
export const TREND_RANGE_MIN_DAYS = 7;
export const TREND_RANGE_MAX_DAYS = 365;
export const DEFAULT_TREND_RANGE_DAYS = 90;
const TREND_RANGE_PRESETS = [7, 14, 30, 90, 180, 365];
const DAYS_DECIMALS = 1;
const PERCENT = 100;

const COMPLETED_DRILLDOWN: TDashboardDrilldown = { bucket: "completed" };
const ALL_DRILLDOWN: TDashboardDrilldown = { bucket: "all_items" };
const OPEN_DRILLDOWN: TDashboardDrilldown = { bucket: "all_open" };

export const TREND_PERIOD_LABELS: Record<TDashboardTrendPeriod, string> = {
  day: "home.personal_dashboard.trend_period_day",
  week: "home.personal_dashboard.trend_period_week",
  month: "home.personal_dashboard.trend_period_month",
};

type TResolutionTileKey = "count" | "average_days" | "median_days" | "p85_days";

const RESOLUTION_TILES: { key: TResolutionTileKey; labelKey: string }[] = [
  { key: "count", labelKey: "home.personal_dashboard.resolution_count" },
  { key: "average_days", labelKey: "home.personal_dashboard.resolution_average" },
  { key: "median_days", labelKey: "home.personal_dashboard.resolution_median" },
  { key: "p85_days", labelKey: "home.personal_dashboard.resolution_p85" },
];

export function isTrendWidgetType(type: string): boolean {
  return TREND_WIDGET_TYPES.includes(type as TDashboardWidgetType);
}

function clampRangeDays(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numeric)) return DEFAULT_TREND_RANGE_DAYS;
  return Math.min(TREND_RANGE_MAX_DAYS, Math.max(TREND_RANGE_MIN_DAYS, Math.round(numeric)));
}

function toPeriod(value: unknown): TDashboardTrendPeriod {
  return TREND_PERIODS.includes(value as TDashboardTrendPeriod)
    ? (value as TDashboardTrendPeriod)
    : DEFAULT_TREND_PERIOD;
}

export function getTrendConfig(config: TDashboardWidgetConfig): IDashboardTrendConfig {
  return { period: toPeriod(config.period), range_days: clampRangeDays(config.range_days) };
}

export function setTrendPeriod(config: TDashboardWidgetConfig, period: string): TDashboardWidgetConfig {
  return { ...config, period: toPeriod(period) };
}

export function setTrendRangeDays(config: TDashboardWidgetConfig, rangeDays: number): TDashboardWidgetConfig {
  return { ...config, range_days: clampRangeDays(rangeDays) };
}

export function getDefaultTrendConfig(type: TDashboardWidgetType): TDashboardWidgetConfig {
  if (type === "created_vs_resolved")
    return { version: 1, period: DEFAULT_TREND_PERIOD, range_days: DEFAULT_TREND_RANGE_DAYS };
  if (type === "resolution_time") return { version: 1, range_days: DEFAULT_TREND_RANGE_DAYS };
  return { version: 1 };
}

export function getTrendRangeOptions(current: number): number[] {
  const options = TREND_RANGE_PRESETS.includes(current) ? [...TREND_RANGE_PRESETS] : [...TREND_RANGE_PRESETS, current];
  options.sort((a, b) => a - b);
  return options;
}

function toCount(value: unknown): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

function toPercent(value: number, max: number): number {
  return max > 0 ? Math.round((value / max) * PERCENT) : 0;
}

function toDrilldown(value: unknown, fallback: TDashboardDrilldown): TDashboardDrilldown {
  return typeof value === "object" && value !== null ? (value as TDashboardDrilldown) : fallback;
}

export function getTrendHistoryNote(data: { history_note?: unknown } | undefined): string | null {
  return typeof data?.history_note === "string" && data.history_note ? data.history_note : null;
}

const HISTORY_NOTE_KEYS: Record<string, string> = {
  insufficient_history: "home.personal_dashboard.history_insufficient",
  no_completed_at: "home.personal_dashboard.history_missing_completed_at",
  no_completed_in_range: "home.personal_dashboard.history_no_completed_in_range",
  truncated: "home.personal_dashboard.history_truncated",
};

export interface IDashboardHistoryNoteView {
  key: string | null;
  text: string | null;
}

/** Known server note codes are translated; any other note is shown verbatim. */
export function getTrendHistoryNoteView(note: string | null | undefined): IDashboardHistoryNoteView | null {
  if (!note) return null;
  const key = HISTORY_NOTE_KEYS[note];
  return key ? { key, text: null } : { key: null, text: note };
}

export interface IDashboardTrendBar {
  start: string;
  created: number;
  resolved: number;
  createdPercent: number;
  resolvedPercent: number;
}

export interface IDashboardCreatedResolvedChart {
  bars: IDashboardTrendBar[];
  max: number;
  totals: { created: number; resolved: number };
  drilldown: { created: TDashboardDrilldown; resolved: TDashboardDrilldown };
  historyNote: string | null;
}

export function getCreatedVsResolvedChart(
  data: Partial<IDashboardCreatedResolvedData> | undefined
): IDashboardCreatedResolvedChart {
  const buckets = (data?.buckets ?? []).map((bucket) => ({
    start: String(bucket.start ?? ""),
    created: toCount(bucket.created),
    resolved: toCount(bucket.resolved),
  }));
  const max = Math.max(0, ...buckets.map((bucket) => Math.max(bucket.created, bucket.resolved)));
  return {
    bars: buckets.map((bucket) => ({
      start: bucket.start,
      created: bucket.created,
      resolved: bucket.resolved,
      createdPercent: toPercent(bucket.created, max),
      resolvedPercent: toPercent(bucket.resolved, max),
    })),
    max,
    totals: { created: toCount(data?.totals?.created), resolved: toCount(data?.totals?.resolved) },
    drilldown: {
      created: toDrilldown(data?.drilldown?.created, ALL_DRILLDOWN),
      resolved: toDrilldown(data?.drilldown?.resolved, COMPLETED_DRILLDOWN),
    },
    historyNote: getTrendHistoryNote(data),
  };
}

export interface IDashboardAgingBar {
  key: string;
  label: string;
  count: number;
  percent: number;
  drilldown: TDashboardDrilldown;
}

export function getBacklogAgingBars(data: Partial<IDashboardBacklogAgingData> | undefined): IDashboardAgingBar[] {
  const fallback = toDrilldown(data?.drilldown, OPEN_DRILLDOWN);
  const buckets = (data?.buckets ?? []).map((bucket) => ({
    key: String(bucket.key),
    label: String(bucket.label ?? bucket.key),
    count: toCount(bucket.count),
    drilldown: toDrilldown(bucket.drilldown, fallback),
  }));
  const max = Math.max(0, ...buckets.map((bucket) => bucket.count));
  return buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    count: bucket.count,
    drilldown: bucket.drilldown,
    percent: toPercent(bucket.count, max),
  }));
}

export interface IDashboardResolutionTile {
  key: TResolutionTileKey;
  labelKey: string;
  value: string | null;
  drilldown: TDashboardDrilldown;
}

function formatTileValue(key: TResolutionTileKey, value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return key === "count" ? String(value) : value.toFixed(DAYS_DECIMALS);
}

export function getResolutionTimeTiles(
  data: Partial<IDashboardResolutionTimeData> | undefined
): IDashboardResolutionTile[] {
  const drilldown = toDrilldown(data?.drilldown, COMPLETED_DRILLDOWN);
  return RESOLUTION_TILES.map(({ key, labelKey }) => ({
    key,
    labelKey,
    value: formatTileValue(key, data?.[key]),
    drilldown,
  }));
}

export function formatTrendBucketLabel(start: string, period: TDashboardTrendPeriod, locale: string): string {
  const date = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return start;
  const options: Intl.DateTimeFormatOptions =
    period === "month"
      ? { month: "short", year: "numeric", timeZone: "UTC" }
      : { month: "short", day: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat(locale, options).format(date);
}
