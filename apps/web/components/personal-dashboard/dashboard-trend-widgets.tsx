import { useTranslation } from "@plane/i18n";
import type {
  IDashboardBacklogAgingData,
  IDashboardCreatedResolvedData,
  IDashboardResolutionTimeData,
  IDashboardWidget,
  TDashboardDrilldown,
} from "@plane/types";
import {
  formatTrendBucketLabel,
  getBacklogAgingBars,
  getCreatedVsResolvedChart,
  getResolutionTimeTiles,
  getTrendConfig,
  getTrendHistoryNote,
  getTrendHistoryNoteView,
  type IDashboardTrendBar,
} from "./dashboard-trend-helpers";

type TDrilldownHandler = (drilldown: TDashboardDrilldown) => void;

interface TrendProps {
  widget: IDashboardWidget;
  data?: Record<string, unknown>;
  onDrilldown: TDrilldownHandler;
}

const CHART_HEIGHT_CLASS = "h-40";
const SERIES_CLASS = { created: "bg-accent-primary", resolved: "bg-success-primary" } as const;
const LINK_CLASS = "rounded focus-visible:outline-2 hover:opacity-80";

function HistoryNote({ note }: { note: string | null }) {
  const { t } = useTranslation();
  const view = getTrendHistoryNoteView(note);
  if (!view) return null;
  return (
    <p role="note" className="mt-3 text-caption-md-regular text-tertiary">
      {view.key ? t(view.key) : view.text}
    </p>
  );
}

function SeriesTotal(props: { label: string; value: number; colorClass: string; onClick: () => void }) {
  return (
    <button type="button" onClick={props.onClick} className={`flex items-center gap-2 px-1 ${LINK_CLASS}`}>
      <span aria-hidden className={`size-2.5 rounded-sm ${props.colorClass}`} />
      <span className="text-body-xs-regular text-secondary">{props.label}</span>
      <span className="text-body-xs-medium text-primary tabular-nums">{props.value}</span>
    </button>
  );
}

interface BucketProps {
  bar: IDashboardTrendBar;
  label: string;
  onCreated: () => void;
  onResolved: () => void;
}

function TrendBucket({ bar, label, onCreated, onResolved }: BucketProps) {
  const { t } = useTranslation();
  const series = [
    { key: "created", count: bar.created, percent: bar.createdPercent, onClick: onCreated },
    { key: "resolved", count: bar.resolved, percent: bar.resolvedPercent, onClick: onResolved },
  ] as const;
  return (
    <li className="flex min-w-6 flex-1 flex-col items-center gap-1">
      <div className={`flex w-full items-end justify-center gap-0.5 ${CHART_HEIGHT_CLASS}`}>
        {series.map((item) => (
          <button
            key={item.key}
            type="button"
            title={`${label}: ${item.count}`}
            aria-label={t("home.personal_dashboard.trend_bar_label", {
              period: label,
              count: item.count,
              series: t(`home.personal_dashboard.trend_${item.key}`),
            })}
            onClick={item.onClick}
            className={`w-2.5 rounded-t-sm ${SERIES_CLASS[item.key]} ${LINK_CLASS}`}
            style={{ height: `${item.percent}%`, minHeight: item.count > 0 ? 2 : 0 }}
          />
        ))}
      </div>
      <span className="w-full truncate text-center text-caption-sm-regular text-tertiary">{label}</span>
    </li>
  );
}

export function CreatedVsResolvedWidget({ widget, data, onDrilldown }: TrendProps) {
  const { t, currentLocale } = useTranslation();
  const chart = getCreatedVsResolvedChart(data as Partial<IDashboardCreatedResolvedData> | undefined);
  const period = getTrendConfig({ ...widget.config, ...(data?.period ? { period: data.period } : {}) }).period;
  const { created, resolved } = chart.drilldown;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3">
        <SeriesTotal
          label={t("home.personal_dashboard.trend_created")}
          value={chart.totals.created}
          colorClass={SERIES_CLASS.created}
          onClick={() => onDrilldown(created)}
        />
        <SeriesTotal
          label={t("home.personal_dashboard.trend_resolved")}
          value={chart.totals.resolved}
          colorClass={SERIES_CLASS.resolved}
          onClick={() => onDrilldown(resolved)}
        />
      </div>
      {chart.bars.length === 0 ? (
        <p className="text-body-xs-regular text-tertiary">{t("home.personal_dashboard.trend_empty")}</p>
      ) : (
        <ol
          className="flex items-end gap-1 overflow-x-auto"
          aria-label={t(`home.personal_dashboard.widget_created_vs_resolved`)}
        >
          {chart.bars.map((bar) => (
            <TrendBucket
              key={bar.start}
              bar={bar}
              label={formatTrendBucketLabel(bar.start, period, currentLocale)}
              onCreated={() => onDrilldown(created)}
              onResolved={() => onDrilldown(resolved)}
            />
          ))}
        </ol>
      )}
      <HistoryNote note={chart.historyNote} />
    </div>
  );
}

export function BacklogAgingWidget({ data, onDrilldown }: TrendProps) {
  const { t } = useTranslation();
  const bars = getBacklogAgingBars(data as Partial<IDashboardBacklogAgingData> | undefined);
  return (
    <div>
      <ul className="space-y-3" aria-label={t("home.personal_dashboard.aging_open_label")}>
        {bars.map((bar) => (
          <li key={bar.key}>
            <button
              type="button"
              onClick={() => onDrilldown(bar.drilldown)}
              className="block w-full rounded text-left focus-visible:outline-2"
            >
              <span className="flex justify-between gap-3 text-body-xs-regular">
                <span className="text-secondary">{t("home.personal_dashboard.aging_days", { range: bar.label })}</span>
                <span className="text-primary tabular-nums">{bar.count}</span>
              </span>
              <span className="mt-1 block h-1.5 rounded-full bg-layer-1">
                <span className="block h-full rounded-full bg-accent-primary" style={{ width: `${bar.percent}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {bars.length === 0 && (
        <p className="text-body-xs-regular text-tertiary">{t("home.personal_dashboard.trend_empty")}</p>
      )}
      <HistoryNote note={getTrendHistoryNote(data)} />
    </div>
  );
}

export function ResolutionTimeWidget({ data, onDrilldown }: TrendProps) {
  const { t } = useTranslation();
  const tiles = getResolutionTimeTiles(data as Partial<IDashboardResolutionTimeData> | undefined);
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map((tile) => (
          <button
            key={tile.key}
            type="button"
            onClick={() => onDrilldown(tile.drilldown)}
            className="rounded-lg bg-layer-1 p-3 text-left hover:bg-layer-1-hover focus-visible:outline-2"
          >
            <span className="block text-body-xs-regular text-tertiary">{t(tile.labelKey)}</span>
            <span className="mt-2 block text-h4-semibold tabular-nums">{tile.value ?? "—"}</span>
          </button>
        ))}
      </div>
      <HistoryNote note={getTrendHistoryNote(data)} />
    </div>
  );
}

export function DashboardTrendWidget(props: TrendProps) {
  if (props.widget.type === "created_vs_resolved") return <CreatedVsResolvedWidget {...props} />;
  if (props.widget.type === "backlog_aging") return <BacklogAgingWidget {...props} />;
  return <ResolutionTimeWidget {...props} />;
}
