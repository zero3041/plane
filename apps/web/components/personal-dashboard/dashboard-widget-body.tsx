import Link from "next/link";
import { useTranslation } from "@plane/i18n";
import type {
  IDashboardKpiData,
  IDashboardWidget,
  IDashboardWidgetData,
  IPersonalDashboardResponse,
  TDashboardDrilldown,
} from "@plane/types";
import { generateWorkItemLink } from "@plane/utils";
import {
  getBreakdownFallbackRows,
  getDashboardBarRows,
  getKpiMetrics,
  getWidgetErrorKey,
  type IDashboardBarRow,
} from "./dashboard-helpers";
import { isTrendWidgetType } from "./dashboard-trend-helpers";
import { DashboardTrendWidget } from "./dashboard-trend-widgets";

export type TDrilldownHandler = (drilldown: TDashboardDrilldown) => void;

interface Props {
  widget: IDashboardWidget;
  result?: IDashboardWidgetData;
  fallbackData?: IPersonalDashboardResponse;
  hasError?: boolean;
  isLoading?: boolean;
  onDrilldown: TDrilldownHandler;
}

const MAX_ISSUE_ROWS = 10;
const ROW_CLASS = "flex w-full items-center justify-between gap-3 rounded px-2 py-2 text-left hover:bg-layer-1";

function KpiWidget({ data, onDrilldown }: { data?: Partial<IDashboardKpiData>; onDrilldown: TDrilldownHandler }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {getKpiMetrics(data).map((metric) => {
        const content = (
          <>
            <span className="block text-body-xs-regular text-tertiary">{t(metric.labelKey)}</span>
            <span className="mt-2 block text-h4-semibold tabular-nums">{metric.count ?? "—"}</span>
          </>
        );
        const drilldown = metric.drilldown;
        return drilldown ? (
          <button
            key={metric.key}
            type="button"
            onClick={() => onDrilldown(drilldown)}
            className="rounded-lg bg-layer-1 p-3 text-left hover:bg-layer-1-hover focus-visible:outline-2"
          >
            {content}
          </button>
        ) : (
          <div key={metric.key} className="rounded-lg bg-layer-1 p-3">
            {content}
          </div>
        );
      })}
    </div>
  );
}

function IssueRows({ rows }: { rows: IPersonalDashboardResponse["results"] }) {
  const { t } = useTranslation();
  return (
    <div className="max-h-80 space-y-1 overflow-y-auto">
      {rows.slice(0, MAX_ISSUE_ROWS).map((issue) => (
        <Link
          key={issue.id}
          href={generateWorkItemLink({
            workspaceSlug: issue.workspace.slug,
            projectId: issue.project.id,
            issueId: issue.id,
            projectIdentifier: issue.project.identifier,
            sequenceId: issue.sequence_id,
          })}
          className={ROW_CLASS}
        >
          <span className="min-w-0">
            <span className="block truncate text-body-xs-medium text-primary">
              {issue.project.identifier}-{issue.sequence_id} · {issue.name}
            </span>
            <span className="block truncate text-caption-md-regular text-tertiary">
              {issue.workspace.name} · {issue.state.name}
            </span>
          </span>
          <span className="shrink-0 text-caption-md-regular text-secondary">
            {issue.target_date ?? t("home.personal_dashboard.no_due_date")}
          </span>
        </Link>
      ))}
      {rows.length === 0 && (
        <p className="p-3 text-body-xs-regular text-tertiary">{t("home.personal_dashboard.no_work_items")}</p>
      )}
    </div>
  );
}

function BarRow({ row, onDrilldown }: { row: IDashboardBarRow; onDrilldown: TDrilldownHandler }) {
  const drilldown = row.drilldown;
  const content = (
    <>
      <span className="flex justify-between gap-3 text-body-xs-regular">
        <span className="truncate text-secondary">{row.label}</span>
        <span className="text-primary tabular-nums">{row.count}</span>
      </span>
      <span className="mt-1 block h-1.5 rounded-full bg-layer-1">
        <span className="block h-full rounded-full bg-accent-primary" style={{ width: `${row.percent}%` }} />
      </span>
    </>
  );
  return (
    <li>
      {drilldown ? (
        <button
          type="button"
          onClick={() => onDrilldown(drilldown)}
          className="block w-full rounded text-left focus-visible:outline-2"
        >
          {content}
        </button>
      ) : (
        content
      )}
    </li>
  );
}

function UnassignedSummary({ data, onDrilldown }: { data?: Record<string, unknown>; onDrilldown: TDrilldownHandler }) {
  const { t } = useTranslation();
  if (typeof data?.unassigned_count !== "number") return null;
  const label = t("home.personal_dashboard.unassigned_count", { count: data.unassigned_count });
  const drilldown = data.unassigned_drilldown as TDashboardDrilldown | undefined;
  return drilldown ? (
    <button
      type="button"
      onClick={() => onDrilldown(drilldown)}
      className="mt-3 text-body-xs-medium text-accent-primary hover:underline"
    >
      {label}
    </button>
  ) : (
    <p className="mt-3 text-body-xs-regular text-secondary">{label}</p>
  );
}

function WidgetLoadingSkeleton() {
  return (
    <div aria-busy="true" className="space-y-3">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="h-6 animate-pulse rounded bg-layer-1" />
      ))}
    </div>
  );
}

export function DashboardWidgetBody({
  widget,
  result,
  fallbackData,
  hasError = false,
  isLoading = false,
  onDrilldown,
}: Props) {
  const { t } = useTranslation();
  const errorKey =
    getWidgetErrorKey(result) ?? (hasError && !result ? "home.personal_dashboard.widget_load_error" : null);
  if (errorKey)
    return (
      <div role="alert" className="text-body-sm-regular text-danger-primary">
        {t(errorKey)}
      </div>
    );
  const value = result?.data;
  const safeFallback = hasError ? undefined : fallbackData;
  if (isTrendWidgetType(widget.type)) {
    if (!value && isLoading) return <WidgetLoadingSkeleton />;
    return <DashboardTrendWidget widget={widget} data={value} onDrilldown={onDrilldown} />;
  }
  if (widget.type === "kpi_overview") {
    const data = (value ?? (safeFallback ? { overview: safeFallback.overview } : undefined)) as
      | Partial<IDashboardKpiData>
      | undefined;
    return <KpiWidget data={data} onDrilldown={onDrilldown} />;
  }
  if (widget.type === "filter_results" || widget.type === "overdue_upcoming") {
    if (!value && !safeFallback && isLoading) return <WidgetLoadingSkeleton />;
    const rows = (value?.results ?? safeFallback?.results ?? []) as IPersonalDashboardResponse["results"];
    return <IssueRows rows={rows} />;
  }
  const fallbackRows = getBreakdownFallbackRows(widget, safeFallback, hasError);
  if (!value && !fallbackRows && isLoading) return <WidgetLoadingSkeleton />;
  const rows = getDashboardBarRows((value?.rows ?? fallbackRows) as Array<Record<string, unknown>> | undefined);
  return (
    <>
      <ul className="max-h-80 space-y-3 overflow-y-auto">
        {rows.map((row) => (
          <BarRow key={row.id} row={row} onDrilldown={onDrilldown} />
        ))}
      </ul>
      {widget.type === "assignee_workload" && <UnassignedSummary data={value} onDrilldown={onDrilldown} />}
    </>
  );
}
