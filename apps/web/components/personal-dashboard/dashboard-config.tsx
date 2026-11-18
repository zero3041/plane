import { Select, SelectContent, SelectItem, SelectList, SelectTrigger } from "@makeplane/propel/components/select";
import { useTranslation } from "@plane/i18n";
import type { IDashboardWidget, IPersonalDashboardSavedView, TDashboardWidgetConfig } from "@plane/types";
import {
  getSavedViewSelectOptions,
  getWidgetBucketOptions,
  getWidgetBucketValue,
  getWidgetSavedViewId,
  setWidgetSavedViewId,
} from "./dashboard-helpers";
import {
  getTrendConfig,
  getTrendRangeOptions,
  setTrendPeriod,
  setTrendRangeDays,
  TREND_PERIOD_LABELS,
  TREND_PERIODS,
} from "./dashboard-trend-helpers";

interface Props {
  widget: IDashboardWidget;
  savedViews: IPersonalDashboardSavedView[];
  onSave: (config: TDashboardWidgetConfig) => void;
  disabled?: boolean;
}

const NO_SAVED_VIEW = "none";

interface SavedViewSelectProps {
  widget: IDashboardWidget;
  savedViews: IPersonalDashboardSavedView[];
  onSave: (config: TDashboardWidgetConfig) => void;
  disabled: boolean;
}

function SavedViewSourceSelect({ widget, savedViews, onSave, disabled }: SavedViewSelectProps) {
  const { t } = useTranslation();
  const savedViewId = getWidgetSavedViewId(widget.config);
  const items = getSavedViewSelectOptions(
    savedViews,
    savedViewId,
    NO_SAVED_VIEW,
    t("home.personal_dashboard.no_saved_view_source"),
    t("home.personal_dashboard.saved_view_unavailable")
  );
  const current = savedViewId || NO_SAVED_VIEW;
  return (
    <Select<string>
      value={current}
      onValueChange={(value) =>
        value && onSave(setWidgetSavedViewId(widget.config, value === NO_SAVED_VIEW ? "" : value))
      }
      items={items}
    >
      <SelectTrigger size="md" aria-label={t("home.personal_dashboard.saved_view_source")} disabled={disabled} />
      <SelectContent>
        <SelectList>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}

interface ConfigSelectProps {
  value: string;
  items: { value: string; label: string }[];
  ariaLabel: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function ConfigSelect({ value, items, ariaLabel, disabled, onChange }: ConfigSelectProps) {
  return (
    <Select<string> value={value} onValueChange={(next) => next && onChange(next)} items={items}>
      <SelectTrigger size="md" aria-label={ariaLabel} disabled={disabled} />
      <SelectContent>
        <SelectList>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}

function TrendConfig({ widget, onSave, disabled }: Omit<SavedViewSelectProps, "savedViews">) {
  const { t } = useTranslation();
  const { period, range_days: rangeDays } = getTrendConfig(widget.config);
  const periods = TREND_PERIODS.map((value) => ({ value, label: t(TREND_PERIOD_LABELS[value]) }));
  const ranges = getTrendRangeOptions(rangeDays).map((days) => ({
    value: String(days),
    label: t("home.personal_dashboard.trend_range_days", { days }),
  }));
  return (
    <div className="mb-3 flex max-w-xl flex-wrap gap-2">
      {widget.type === "created_vs_resolved" && (
        <ConfigSelect
          value={period}
          items={periods}
          ariaLabel={t("home.personal_dashboard.trend_period")}
          disabled={disabled}
          onChange={(value) => onSave(setTrendPeriod(widget.config, value))}
        />
      )}
      <ConfigSelect
        value={String(rangeDays)}
        items={ranges}
        ariaLabel={t("home.personal_dashboard.trend_range")}
        disabled={disabled}
        onChange={(value) => onSave(setTrendRangeDays(widget.config, Number(value)))}
      />
    </div>
  );
}

export function DashboardWidgetConfig({ widget, savedViews, onSave, disabled = false }: Props) {
  const { t } = useTranslation();
  const dimension = typeof widget.config.dimension === "string" ? widget.config.dimension : "state";
  const filters = (
    typeof widget.config.filters === "object" && widget.config.filters !== null ? widget.config.filters : {}
  ) as Record<string, unknown>;
  const bucket = getWidgetBucketValue(widget.type, filters.bucket);

  if (widget.type === "created_vs_resolved" || widget.type === "resolution_time")
    return <TrendConfig widget={widget} onSave={onSave} disabled={disabled} />;

  if (widget.type === "breakdown") {
    const dimensions = [
      { value: "state", label: t("home.personal_dashboard.state_filter") },
      { value: "priority", label: t("home.personal_dashboard.priority_filter") },
      { value: "assignee", label: t("home.personal_dashboard.assignee_filter") },
    ];
    return (
      <div className="mb-3 max-w-xs">
        <Select<string>
          value={dimension}
          onValueChange={(value) => value && onSave({ ...widget.config, dimension: value })}
          items={dimensions}
        >
          <SelectTrigger size="md" aria-label={t("home.personal_dashboard.breakdown_by")} disabled={disabled} />
          <SelectContent>
            <SelectList>
              {dimensions.map((item) => (
                <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
              ))}
            </SelectList>
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (widget.type === "filter_results" || widget.type === "overdue_upcoming") {
    const baseBuckets = getWidgetBucketOptions(widget.type).map((option) => ({
      value: option.value,
      label: t(option.labelKey),
    }));
    const buckets = baseBuckets.some((option) => option.value === bucket)
      ? baseBuckets
      : [...baseBuckets, { value: bucket, label: bucket }];
    return (
      <div className="mb-3 flex max-w-xl flex-wrap gap-2">
        <Select<string>
          value={bucket}
          onValueChange={(value) => value && onSave({ ...widget.config, filters: { ...filters, bucket: value } })}
          items={buckets}
        >
          <SelectTrigger size="md" aria-label={t("home.personal_dashboard.bucket_filter")} disabled={disabled} />
          <SelectContent>
            <SelectList>
              {buckets.map((item) => (
                <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
              ))}
            </SelectList>
          </SelectContent>
        </Select>
        <SavedViewSourceSelect widget={widget} savedViews={savedViews} onSave={onSave} disabled={disabled} />
      </div>
    );
  }

  return null;
}
