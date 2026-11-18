import { useState } from "react";
import { Button } from "@makeplane/propel/components/button";
import { Select, SelectContent, SelectItem, SelectList, SelectTrigger } from "@makeplane/propel/components/select";
import { useTranslation } from "@plane/i18n";
import type { IDashboardDefinition, TDashboardRefreshInterval, TDashboardTemplate } from "@plane/types";
import { DASHBOARD_REFRESH_INTERVALS, DASHBOARD_REFRESH_LABELS } from "./dashboard-helpers";
import {
  DASHBOARD_ACCESS_ROLE_LABELS,
  DASHBOARD_TEMPLATE_BLANK,
  DASHBOARD_TEMPLATES,
  getDashboardAccessRole,
  getDashboardOptionLabel,
  getDashboardPermissions,
} from "./dashboard-access-helpers";

export interface IDashboardToolbarActions {
  create: (name: string, template?: TDashboardTemplate) => void;
  rename: (name: string) => void;
  duplicate: () => void;
  setDefault: () => void;
  remove: () => void;
  share: () => void;
}

interface Props {
  dashboards: IDashboardDefinition[];
  selected?: IDashboardDefinition;
  isBusy: boolean;
  onSelect: (id: string) => void;
  actions: IDashboardToolbarActions;
}

function DashboardSelect({ dashboards, selected, onSelect }: Pick<Props, "dashboards" | "selected" | "onSelect">) {
  const { t } = useTranslation();
  const items = dashboards.map((d) => ({ value: d.id, label: getDashboardOptionLabel(d) }));
  return (
    <div className="w-full sm:w-64">
      <Select<string> value={selected?.id ?? ""} onValueChange={(value) => onSelect(value ?? "")} items={items}>
        <SelectTrigger size="md" aria-label={t("home.personal_dashboard.select_dashboard")} />
        <SelectContent>
          <SelectList>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    </div>
  );
}

function TemplateSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const items = [
    { value: DASHBOARD_TEMPLATE_BLANK, label: t(`home.personal_dashboard.template_${DASHBOARD_TEMPLATE_BLANK}`) },
    ...DASHBOARD_TEMPLATES.map((template) => ({ value: template.value, label: t(template.labelKey) })),
  ];
  return (
    <div className="w-44">
      <Select<string> value={value} onValueChange={(next) => next && onChange(next)} items={items}>
        <SelectTrigger size="md" aria-label={t("home.personal_dashboard.template_picker")} />
        <SelectContent>
          <SelectList>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    </div>
  );
}

function AccessBadges({ selected }: { selected?: IDashboardDefinition }) {
  const { t } = useTranslation();
  if (!selected) return null;
  const role = getDashboardAccessRole(selected);
  return (
    <>
      {selected.is_default && role === "owner" && (
        <span className="rounded bg-accent-subtle px-2 py-1 text-caption-md-medium text-accent-primary">
          {t("home.personal_dashboard.default_dashboard")}
        </span>
      )}
      {role !== "owner" && (
        <span className="rounded bg-layer-2 px-2 py-1 text-caption-md-medium text-secondary">
          {t(DASHBOARD_ACCESS_ROLE_LABELS[role])}
          {selected.owner_display_name &&
            ` · ${t("home.personal_dashboard.shared_by", { name: selected.owner_display_name })}`}
        </span>
      )}
    </>
  );
}

export function DashboardToolbar({ dashboards, selected, isBusy, onSelect, actions }: Props) {
  const { t } = useTranslation();
  const [draftName, setDraftName] = useState("");
  const [template, setTemplate] = useState<string>(DASHBOARD_TEMPLATE_BLANK);
  const permissions = getDashboardPermissions(getDashboardAccessRole(selected));
  const withName = (action: (name: string) => void) => () => {
    action(draftName.trim());
    setDraftName("");
  };
  const create = withName((name) => {
    actions.create(name, template === DASHBOARD_TEMPLATE_BLANK ? undefined : (template as TDashboardTemplate));
    setTemplate(DASHBOARD_TEMPLATE_BLANK);
  });
  const secondary = [
    {
      key: "rename",
      label: "rename_dashboard",
      onClick: withName(actions.rename),
      visible: permissions.canEditSettings,
    },
    { key: "duplicate", label: "duplicate_dashboard", onClick: actions.duplicate, visible: permissions.canDuplicate },
    { key: "share", label: "share_dashboard", onClick: actions.share, visible: permissions.canShare },
    {
      key: "default",
      label: "set_default_dashboard",
      onClick: actions.setDefault,
      visible: permissions.canSetDefault,
      disabled: !!selected?.is_default,
    },
  ].filter((item) => item.visible);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-subtle bg-surface-1 p-4 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 id="custom-dashboard-title" className="text-body-md-medium text-primary">
          {t("home.personal_dashboard.dashboard_title")}
        </h2>
        {dashboards.length > 0 && <DashboardSelect dashboards={dashboards} selected={selected} onSelect={onSelect} />}
        <AccessBadges selected={selected} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          aria-label={t("home.personal_dashboard.dashboard_name")}
          placeholder={t("home.personal_dashboard.dashboard_name")}
          className="h-9 min-w-36 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular"
        />
        <TemplateSelect value={template} onChange={setTemplate} />
        <Button
          size="sm"
          stretch="auto"
          variant="secondary"
          label={t("home.personal_dashboard.create_dashboard")}
          disabled={isBusy}
          onClick={create}
        />
        {selected &&
          secondary.map((item) => (
            <Button
              key={item.key}
              size="sm"
              stretch="auto"
              variant="secondary"
              label={t(`home.personal_dashboard.${item.label}`)}
              disabled={isBusy || !!item.disabled}
              onClick={item.onClick}
            />
          ))}
        {selected && permissions.canDelete && (
          <Button
            size="sm"
            stretch="auto"
            variant="tertiary"
            label={t("home.personal_dashboard.delete_dashboard")}
            disabled={isBusy}
            onClick={actions.remove}
          />
        )}
      </div>
    </div>
  );
}

interface RefreshProps {
  interval: TDashboardRefreshInterval;
  updatedAt: string | null;
  disabled: boolean;
  canChangeInterval?: boolean;
  onIntervalChange: (interval: TDashboardRefreshInterval) => void;
  onRefresh: () => void;
}

export function DashboardRefreshControls(props: RefreshProps) {
  const { interval, updatedAt, disabled, canChangeInterval = true, onIntervalChange, onRefresh } = props;
  const { t } = useTranslation();
  const items = DASHBOARD_REFRESH_INTERVALS.map((value) => ({
    value: String(value),
    label: t(DASHBOARD_REFRESH_LABELS[value]),
  }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-44">
        <Select<string>
          value={String(interval)}
          onValueChange={(value) => value && onIntervalChange(Number(value) as TDashboardRefreshInterval)}
          items={items}
        >
          <SelectTrigger
            size="md"
            aria-label={t("home.personal_dashboard.refresh_interval")}
            disabled={disabled || !canChangeInterval}
          />
          <SelectContent>
            <SelectList>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value} size="md" label={item.label} />
              ))}
            </SelectList>
          </SelectContent>
        </Select>
      </div>
      <Button
        size="sm"
        stretch="auto"
        variant="tertiary"
        label={t("home.personal_dashboard.refresh_now")}
        disabled={disabled}
        onClick={onRefresh}
      />
      {updatedAt && (
        <span className="text-caption-md-regular text-tertiary" aria-live="polite">
          {t("home.personal_dashboard.updated_at", { time: updatedAt })}
        </span>
      )}
    </div>
  );
}
