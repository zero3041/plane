export type TDashboardWidgetType =
  | "kpi_overview"
  | "filter_results"
  | "breakdown"
  | "assignee_workload"
  | "overdue_upcoming"
  | "created_vs_resolved"
  | "backlog_aging"
  | "resolution_time";
export type TDashboardWidgetConfig = Record<string, unknown>;

export interface TDashboardFilterConfig {
  bucket?: string;
  workspace_slug?: string;
  project_id?: string;
  state_id?: string;
  priority?: string;
  assignee_id?: string;
  due_range?: string;
  include_sub_issues?: boolean;
}

export interface IDashboardWidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IDashboardWidget {
  id: string;
  dashboard: string;
  type: TDashboardWidgetType;
  config_version: number;
  config: TDashboardWidgetConfig;
  layout: IDashboardWidgetLayout;
  created_at?: string;
  updated_at?: string;
}

/** Auto-refresh interval in seconds; 0 disables auto-refresh. */
export type TDashboardRefreshInterval = 0 | 300 | 900 | 1800;

/** Requesting user's access to a dashboard; non-owners get it via a DashboardShare. */
export type TDashboardAccessRole = "owner" | "editor" | "viewer";
export type TDashboardShareRole = Exclude<TDashboardAccessRole, "owner">;

export interface IDashboardDefinition {
  id: string;
  name: string;
  description?: string;
  is_default: boolean;
  is_favorite: boolean;
  refresh_interval: TDashboardRefreshInterval;
  access_role?: TDashboardAccessRole;
  owner_display_name?: string;
  created_at?: string;
  updated_at?: string;
  widgets?: IDashboardWidget[];
}

export type TDashboardPayload = Pick<IDashboardDefinition, "name"> &
  Partial<Pick<IDashboardDefinition, "description" | "is_default" | "is_favorite" | "refresh_interval">>;
export interface IDashboardShare {
  id: string;
  dashboard?: string;
  user_id: string | null;
  workspace_id: string | null;
  role: TDashboardShareRole;
  user_display_name?: string | null;
  workspace_name?: string | null;
  workspace_slug?: string | null;
  created_at?: string;
}

export type TDashboardSharePayload =
  | { user_id: string; role: TDashboardShareRole }
  | { workspace_id: string; role: TDashboardShareRole };

export type TDashboardTemplate = "portfolio" | "operations" | "partner" | "project";

export interface IDashboardTemplatePayload {
  template: TDashboardTemplate;
  name?: string;
}

export type TDashboardWidgetPayload = Omit<IDashboardWidget, "id" | "dashboard" | "created_at" | "updated_at">;

export interface IDashboardWidgetData {
  data?: Record<string, unknown>;
  error?: string | null;
}

/** Personal-dashboard filter params a widget metric or row drills down to. */
export type TDashboardDrilldown = Partial<
  Record<"bucket" | "workspace_slug" | "project_id" | "state_id" | "priority" | "assignee_id" | "due_range", string>
>;

export type TDashboardKpiMetric = "total" | "open" | "completed" | "overdue" | "due_soon" | "unassigned_open";

export interface IDashboardKpiData {
  overview: Partial<Record<TDashboardKpiMetric, number>>;
  drilldown?: Partial<Record<TDashboardKpiMetric, TDashboardDrilldown>>;
}

export interface IDashboardBreakdownRow {
  id: string | null;
  name: string;
  count: number;
  drilldown?: TDashboardDrilldown;
}

export interface IDashboardWorkloadRow {
  id: string;
  name: string;
  open_count: number;
  drilldown?: TDashboardDrilldown;
}

export interface IDashboardWorkloadData {
  rows: IDashboardWorkloadRow[];
  unassigned_count?: number;
  unassigned_drilldown?: TDashboardDrilldown;
}

export interface IDashboardDataDefinitions {
  due_soon_days: number;
  open_groups: string[];
  overdue: string;
}

export interface IDashboardDataResponse {
  generated_at: string;
  definitions: IDashboardDataDefinitions;
  widgets: Record<string, IDashboardWidgetData>;
}

export type TDashboardTrendPeriod = "day" | "week" | "month";

export interface IDashboardTrendConfig {
  period: TDashboardTrendPeriod;
  range_days: number;
}

export interface IDashboardCreatedResolvedBucket {
  start: string;
  created: number;
  resolved: number;
}

export interface IDashboardCreatedResolvedData {
  period: TDashboardTrendPeriod;
  range_days: number;
  buckets: IDashboardCreatedResolvedBucket[];
  totals: { created: number; resolved: number };
  drilldown?: Partial<Record<"created" | "resolved", TDashboardDrilldown>>;
  history_note?: string | null;
}

export interface IDashboardAgingBucket {
  key: string;
  label: string;
  count: number;
  drilldown?: TDashboardDrilldown;
}

export interface IDashboardBacklogAgingData {
  buckets: IDashboardAgingBucket[];
  drilldown?: TDashboardDrilldown;
  history_note?: string | null;
}

export interface IDashboardResolutionTimeData {
  count: number;
  average_days: number | null;
  median_days: number | null;
  p85_days: number | null;
  drilldown?: TDashboardDrilldown;
  history_note?: string | null;
}
