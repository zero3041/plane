import { useState } from "react";
import { useParams } from "next/navigation";
import { useNavigate } from "react-router";
import useSWR from "swr";
import { Button } from "@makeplane/propel/components/button";
import { useTranslation } from "@plane/i18n";
import type {
  IDashboardDataResponse,
  IDashboardDefinition,
  IDashboardWidget,
  IPersonalDashboardResponse,
  IPersonalDashboardSavedView,
  TDashboardDrilldown,
  TDashboardRefreshInterval,
  TDashboardTemplate,
  TDashboardWidgetType,
} from "@plane/types";
import { UserService } from "@/services/user.service";
import {
  buildDashboardFilterUrl,
  getDashboardDataFilters,
  getPersonalDashboardViewsKey,
  type TDashboardFilters,
} from "./helpers";
import {
  formatDashboardGeneratedAt,
  getDashboardWidgetLabel,
  getDashboardWidgetSpan,
  getDrilldownFilterUpdates,
  getRefreshIntervalMs,
  getWidgetResult,
  reorderDashboardWidgets,
  sortDashboardWidgets,
} from "./dashboard-helpers";
import { getDefaultTrendConfig, isTrendWidgetType, TREND_WIDGET_TYPES } from "./dashboard-trend-helpers";
import { DashboardWidgetConfig } from "./dashboard-config";
import { DashboardWidgetBody } from "./dashboard-widget-body";
import { DashboardRefreshControls, DashboardToolbar } from "./dashboard-toolbar";
import { DashboardShareDialog } from "./dashboard-share-dialog";
import {
  getDashboardAccessRole,
  getDashboardPermissions,
  pickInitialDashboard,
  type IShareableWorkspace,
} from "./dashboard-access-helpers";

interface Props {
  userId?: string;
  filters: TDashboardFilters;
  fallbackData?: IPersonalDashboardResponse;
  workspaces?: IShareableWorkspace[];
}

const service = new UserService();
const WIDGETS: TDashboardWidgetType[] = [
  "kpi_overview",
  "filter_results",
  "breakdown",
  "assignee_workload",
  "overdue_upcoming",
  ...TREND_WIDGET_TYPES,
];
const DEFAULT_CONFIG = { version: 1 };
const HALF_WIDTH = 6;
const FULL_WIDTH = 12;
const PERSONAL_LIST_PATH = "/";

function dashboardKey(userId?: string) {
  return userId ? (["CUSTOM_DASHBOARDS", userId] as const) : null;
}
function widgetsKey(userId: string | undefined, dashboardId: string | undefined) {
  return userId && dashboardId ? (["CUSTOM_DASHBOARD_WIDGETS", userId, dashboardId] as const) : null;
}
function dataKey(userId: string | undefined, dashboardId: string | undefined, filters: TDashboardFilters) {
  return userId && dashboardId
    ? (["CUSTOM_DASHBOARD_DATA", userId, dashboardId, getDashboardDataFilters(filters)] as const)
    : null;
}

function newWidgetConfig(type: TDashboardWidgetType) {
  if (isTrendWidgetType(type)) return getDefaultTrendConfig(type);
  return type === "breakdown" ? { ...DEFAULT_CONFIG, dimension: "state" } : { ...DEFAULT_CONFIG, filters: {} };
}

function newWidgetPayload(type: TDashboardWidgetType, position: number) {
  return {
    type,
    config_version: 1,
    config: newWidgetConfig(type),
    layout: {
      x: position % 2 ? HALF_WIDTH : 0,
      y: Math.floor(position / 2) * 4,
      w: HALF_WIDTH,
      h: type === "kpi_overview" ? 3 : 4,
    },
  };
}

interface WidgetCardProps {
  widget: IDashboardWidget;
  index: number;
  count: number;
  isBusy: boolean;
  canEdit: boolean;
  hasDataError: boolean;
  isDataLoading: boolean;
  result: ReturnType<typeof getWidgetResult>;
  fallbackData?: IPersonalDashboardResponse;
  savedViews: IPersonalDashboardSavedView[];
  onMove: (from: number, to: number) => void;
  onResize: (widget: IDashboardWidget, width: number) => void;
  onRemove: (widget: IDashboardWidget) => void;
  onSaveConfig: (widget: IDashboardWidget, config: IDashboardWidget["config"]) => void;
  onDrilldown: (drilldown: TDashboardDrilldown) => void;
}

function WidgetCard(props: WidgetCardProps) {
  const { widget, index, count, isBusy, canEdit } = props;
  const { t } = useTranslation();
  const controls = [
    { key: "up", label: "move_widget_up", disabled: index === 0, onClick: () => props.onMove(index, index - 1) },
    {
      key: "down",
      label: "move_widget_down",
      disabled: index === count - 1,
      onClick: () => props.onMove(index, index + 1),
    },
    {
      key: "half",
      label: "half_width",
      disabled: widget.layout.w === HALF_WIDTH,
      onClick: () => props.onResize(widget, HALF_WIDTH),
    },
    {
      key: "full",
      label: "full_width",
      disabled: widget.layout.w === FULL_WIDTH,
      onClick: () => props.onResize(widget, FULL_WIDTH),
    },
    { key: "remove", label: "remove_widget", disabled: false, onClick: () => props.onRemove(widget) },
  ];
  return (
    <article
      className={`min-h-56 rounded-xl border border-subtle bg-surface-1 p-4 md:p-5 ${getDashboardWidgetSpan(widget)}`}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body-sm-medium text-primary">{t(getDashboardWidgetLabel(widget.type))}</h3>
        {canEdit && (
          <div className="flex items-center gap-1">
            {controls.map((control) => (
              <Button
                key={control.key}
                size="sm"
                stretch="auto"
                variant="tertiary"
                label={t(`home.personal_dashboard.${control.label}`)}
                disabled={isBusy || control.disabled}
                onClick={control.onClick}
              />
            ))}
          </div>
        )}
      </header>
      {canEdit && (
        <DashboardWidgetConfig
          widget={widget}
          savedViews={props.savedViews}
          disabled={isBusy}
          onSave={(config) => props.onSaveConfig(widget, config)}
        />
      )}
      <DashboardWidgetBody
        widget={widget}
        result={props.result}
        fallbackData={props.fallbackData}
        hasError={props.hasDataError}
        isLoading={props.isDataLoading}
        onDrilldown={props.onDrilldown}
      />
    </article>
  );
}

export function PersonalDashboardBuilder({ userId, filters, fallbackData, workspaces }: Props) {
  const { t, currentLocale } = useTranslation();
  const navigate = useNavigate();
  const { data: dashboards = [], mutate: refreshDashboards } = useSWR<IDashboardDefinition[]>(
    dashboardKey(userId),
    () => service.getDashboards()
  );
  const { data: savedViews = [] } = useSWR(getPersonalDashboardViewsKey(userId), () =>
    service.getPersonalDashboardViews()
  );
  const [selectedId, setSelectedId] = useState<string>();
  const selectedDashboard = pickInitialDashboard(dashboards, selectedId);
  const dashboardId = selectedDashboard?.id;
  const permissions = getDashboardPermissions(getDashboardAccessRole(selectedDashboard));
  const routeParams = useParams();
  const workspaceSlug = filters.workspace_slug || routeParams?.workspaceSlug?.toString() || undefined;
  const effectiveFilters: TDashboardFilters =
    workspaceSlug && !filters.workspace_slug ? { ...filters, workspace_slug: workspaceSlug } : filters;
  const [isShareOpen, setIsShareOpen] = useState(false);
  const { data: rawWidgets = [], mutate: refreshWidgets } = useSWR<IDashboardWidget[]>(
    widgetsKey(userId, dashboardId),
    () => service.getDashboardWidgets(dashboardId!)
  );
  const widgets = sortDashboardWidgets(rawWidgets);
  const apiFilters = getDashboardDataFilters(effectiveFilters);
  const refreshInterval = (selectedDashboard?.refresh_interval ?? 0) as TDashboardRefreshInterval;
  const {
    data: dashboardData,
    error: dataError,
    mutate: refreshData,
    isValidating,
  } = useSWR<IDashboardDataResponse>(
    dataKey(userId, dashboardId, effectiveFilters),
    () => service.getDashboardData(dashboardId!, apiFilters),
    { refreshInterval: getRefreshIntervalMs(refreshInterval) }
  );
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const withBusy = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setActionError(null);
    try {
      await action();
    } catch {
      setActionError(t("home.personal_dashboard.dashboard_action_error"));
    } finally {
      setIsBusy(false);
    }
  };
  const onSelected = (action: (id: string) => Promise<unknown>) => () => {
    if (dashboardId) void withBusy(() => action(dashboardId));
  };
  const toolbarActions = {
    create: (name: string, template?: TDashboardTemplate) =>
      void withBusy(async () => {
        const created = template
          ? await service.createDashboardFromTemplate({ template, ...(name ? { name } : {}) })
          : await service.createDashboard({
              name: name || t("home.personal_dashboard.untitled_dashboard"),
              is_default: dashboards.length === 0,
            });
        setSelectedId(created.id);
        await refreshDashboards();
      }),
    rename: (name: string) =>
      onSelected(async (id) => {
        await service.updateDashboard(id, { name: name || selectedDashboard!.name });
        await refreshDashboards();
      })(),
    duplicate: onSelected(async (id) => {
      const copy = await service.duplicateDashboard(id);
      setSelectedId(copy.id);
      await refreshDashboards();
    }),
    setDefault: onSelected(async (id) => {
      await service.updateDashboard(id, { is_default: true });
      await refreshDashboards();
    }),
    remove: onSelected(async (id) => {
      await service.deleteDashboard(id);
      setSelectedId(undefined);
      await refreshDashboards();
    }),
    share: () => setIsShareOpen(true),
  };
  const changeRefreshInterval = (interval: TDashboardRefreshInterval) =>
    onSelected(async (id) => {
      await service.updateDashboard(id, { refresh_interval: interval });
      await refreshDashboards();
    })();
  const addWidget = (type: TDashboardWidgetType) =>
    onSelected(async (id) => {
      await service.createDashboardWidget(id, newWidgetPayload(type, widgets.length));
      await refreshWidgets();
      await refreshData();
    })();
  const moveWidget = (from: number, to: number) =>
    onSelected(async (id) => {
      const reordered = reorderDashboardWidgets(widgets, from, to);
      const previous = new Map(widgets.map((widget) => [widget.id, widget.layout]));
      const moved = reordered.filter(({ id: widgetId, layout }) => {
        const before = previous.get(widgetId);
        return before?.x !== layout.x || before?.y !== layout.y;
      });
      await Promise.all(moved.map((widget) => service.updateDashboardWidget(id, widget.id, { layout: widget.layout })));
      await refreshWidgets();
    })();
  const resizeWidget = (widget: IDashboardWidget, width: number) =>
    onSelected(async (id) => {
      const layout = {
        ...widget.layout,
        w: width,
        x: width === FULL_WIDTH ? 0 : Math.min(widget.layout.x, HALF_WIDTH),
      };
      await service.updateDashboardWidget(id, widget.id, { layout });
      await refreshWidgets();
    })();
  const removeWidget = (widget: IDashboardWidget) =>
    onSelected(async (id) => {
      await service.deleteDashboardWidget(id, widget.id);
      await refreshWidgets();
    })();
  const saveWidgetConfig = (widget: IDashboardWidget, config: IDashboardWidget["config"]) =>
    onSelected(async (id) => {
      await service.updateDashboardWidget(id, widget.id, { config });
      await refreshWidgets();
      await refreshData();
    })();
  const openDrilldown = (drilldown: TDashboardDrilldown) => {
    void navigate(
      buildDashboardFilterUrl(
        PERSONAL_LIST_PATH,
        new URLSearchParams(),
        getDrilldownFilterUpdates(effectiveFilters, drilldown)
      )
    );
  };
  const updatedAt = formatDashboardGeneratedAt(dashboardData?.generated_at, currentLocale);
  const hasDataError = Boolean(dataError);
  const isDataLoading = !dashboardData && !hasDataError;

  return (
    <section className="space-y-4" aria-labelledby="custom-dashboard-title">
      <DashboardToolbar
        dashboards={dashboards}
        selected={selectedDashboard}
        isBusy={isBusy}
        onSelect={setSelectedId}
        actions={toolbarActions}
      />
      {selectedDashboard && permissions.canShare && isShareOpen && (
        <DashboardShareDialog
          dashboard={selectedDashboard}
          workspaceSlug={workspaceSlug}
          workspaces={workspaces}
          currentUserId={userId}
          isOpen={isShareOpen}
          onClose={() => setIsShareOpen(false)}
        />
      )}
      {actionError && (
        <p role="alert" className="text-body-sm-regular text-danger-primary">
          {actionError}
        </p>
      )}
      {selectedDashboard && hasDataError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1 p-4"
        >
          <p className="text-body-sm-regular text-danger-primary">{t("home.personal_dashboard.widget_load_error")}</p>
          <Button
            variant="secondary"
            size="sm"
            stretch="auto"
            label={t("common.retry")}
            disabled={isValidating}
            onClick={() => void refreshData()}
          />
        </div>
      )}
      {!selectedDashboard ? (
        <div className="rounded-xl border border-dashed border-subtle p-6 text-body-sm-regular text-secondary">
          {t("home.personal_dashboard.create_dashboard_hint")}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2" aria-label={t("home.personal_dashboard.add_widget")}>
              {permissions.canEditWidgets &&
                WIDGETS.map((type) => (
                  <Button
                    key={type}
                    size="sm"
                    stretch="auto"
                    variant="tertiary"
                    label={`+ ${t(getDashboardWidgetLabel(type))}`}
                    disabled={isBusy}
                    onClick={() => addWidget(type)}
                  />
                ))}
            </div>
            <DashboardRefreshControls
              interval={refreshInterval}
              updatedAt={updatedAt}
              disabled={isBusy || isValidating}
              canChangeInterval={permissions.canEditSettings}
              onIntervalChange={changeRefreshInterval}
              onRefresh={() => void refreshData()}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12" aria-busy={isDataLoading}>
            {widgets.map((widget, index) => (
              <WidgetCard
                key={widget.id}
                widget={widget}
                index={index}
                count={widgets.length}
                isBusy={isBusy}
                canEdit={permissions.canEditWidgets}
                hasDataError={hasDataError}
                isDataLoading={isDataLoading}
                result={getWidgetResult(dashboardData, widget.id)}
                fallbackData={hasDataError ? undefined : fallbackData}
                savedViews={savedViews}
                onMove={moveWidget}
                onResize={resizeWidget}
                onRemove={removeWidget}
                onSaveConfig={saveWidgetConfig}
                onDrilldown={openDrilldown}
              />
            ))}
            {widgets.length === 0 && (
              <p className="col-span-full rounded-xl border border-dashed border-subtle p-6 text-body-sm-regular text-secondary">
                {t("home.personal_dashboard.create_dashboard_hint")}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
