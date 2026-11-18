import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { Select, SelectContent, SelectItem, SelectList, SelectTrigger } from "@makeplane/propel/components/select";
import { useTranslation } from "@plane/i18n";
import type { IDashboardDefinition, IDashboardShare, TDashboardShareRole } from "@plane/types";
import { orderWorkspacesList } from "@plane/utils";
import { useMember } from "@/hooks/store/use-member";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { UserService } from "@/services/user.service";
import {
  buildSharePayload,
  DASHBOARD_ACCESS_ROLE_LABELS,
  DASHBOARD_SHARE_ROLES,
  getMemberDisplayName,
  getShareableMemberOptions,
  getShareTargetLabel,
  hasWorkspaceShare,
  resolveShareWorkspaceSlug,
  type IDashboardOption,
  type IShareableWorkspace,
  type TDashboardShareTarget,
} from "./dashboard-access-helpers";

interface Props {
  dashboard: IDashboardDefinition;
  workspaceSlug?: string;
  workspaces?: IShareableWorkspace[];
  currentUserId?: string;
  isOpen: boolean;
  onClose: () => void;
}

const service = new UserService();
const NO_MEMBER = "";

function sharesKey(dashboardId: string, isOpen: boolean) {
  return isOpen ? (["CUSTOM_DASHBOARD_SHARES", dashboardId] as const) : null;
}

interface OptionSelectProps {
  value: string;
  items: IDashboardOption[];
  ariaLabel: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function OptionSelect({ value, items, ariaLabel, disabled, onChange }: OptionSelectProps) {
  return (
    <Select<string> value={value} onValueChange={(next) => onChange(next ?? "")} items={items}>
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

function useShareableMembers(workspaceSlug: string | undefined, shares: IDashboardShare[], currentUserId?: string) {
  const {
    getUserDetails,
    workspace: { getWorkspaceMemberIds, getWorkspaceMemberDetails, fetchWorkspaceMembers },
  } = useMember();
  useSWR(workspaceSlug ? (["CUSTOM_DASHBOARD_SHARE_MEMBERS", workspaceSlug] as const) : null, () =>
    fetchWorkspaceMembers(workspaceSlug!)
  );
  const memberIds = workspaceSlug ? getWorkspaceMemberIds(workspaceSlug) : [];
  const members = memberIds.flatMap((userId) => {
    const details = getUserDetails(userId);
    if (!details) return [];
    return [{ ...details, is_active: getWorkspaceMemberDetails(userId)?.is_active ?? true }];
  });
  const lookupUserName = (userId: string) => {
    const details = getUserDetails(userId);
    return details ? getMemberDisplayName(details) : undefined;
  };
  return { options: getShareableMemberOptions(members, shares, currentUserId), lookupUserName };
}

interface ShareRowProps {
  share: IDashboardShare;
  label: string;
  disabled: boolean;
  onRemove: (share: IDashboardShare) => void;
}

function ShareRow({ share, label, disabled, onRemove }: ShareRowProps) {
  const { t } = useTranslation();
  const kindKey = share.workspace_id ? "share_target_workspace" : "share_target_user";
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border border-subtle px-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-body-sm-medium text-primary">{label}</p>
        <p className="text-caption-md-regular text-tertiary">
          {t(`home.personal_dashboard.${kindKey}`)} · {t(DASHBOARD_ACCESS_ROLE_LABELS[share.role])}
        </p>
      </div>
      <Button
        size="sm"
        stretch="auto"
        variant="tertiary"
        label={t("home.personal_dashboard.remove_share")}
        disabled={disabled}
        onClick={() => onRemove(share)}
      />
    </li>
  );
}

export const DashboardShareDialog = observer(function DashboardShareDialog(props: Props) {
  const { dashboard, workspaceSlug, workspaces: propWorkspaces, currentUserId, isOpen, onClose } = props;
  const { t } = useTranslation();
  const { workspaces: storeWorkspaces, getWorkspaceBySlug } = useWorkspace();
  const workspaceList: IShareableWorkspace[] =
    propWorkspaces ?? orderWorkspacesList(Object.values(storeWorkspaces ?? {}));
  const [selectedWorkspaceSlug, setSelectedWorkspaceSlug] = useState("");
  const activeWorkspaceSlug = resolveShareWorkspaceSlug(workspaceSlug, selectedWorkspaceSlug, workspaceList);
  const workspaceItems = workspaceList.map((ws) => ({ value: ws.slug, label: ws.name }));
  const { data: shares = [], mutate } = useSWR<IDashboardShare[]>(sharesKey(dashboard.id, isOpen), () =>
    service.getDashboardShares(dashboard.id)
  );
  const { options, lookupUserName } = useShareableMembers(activeWorkspaceSlug, shares, currentUserId);
  const workspace =
    workspaceList.find((ws) => ws.slug === activeWorkspaceSlug) ??
    (activeWorkspaceSlug ? getWorkspaceBySlug(activeWorkspaceSlug) : null);
  const [memberId, setMemberId] = useState(NO_MEMBER);
  const [role, setRole] = useState<TDashboardShareRole>("viewer");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleItems = DASHBOARD_SHARE_ROLES.map((value) => ({ value, label: t(DASHBOARD_ACCESS_ROLE_LABELS[value]) }));

  const handleWorkspaceChange = (nextSlug: string) => {
    setSelectedWorkspaceSlug(nextSlug);
    setMemberId(NO_MEMBER);
  };

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      await mutate();
    } catch {
      setError(t("home.personal_dashboard.share_error"));
    } finally {
      setIsBusy(false);
    }
  };
  const addShare = (target: TDashboardShareTarget) => {
    const payload = buildSharePayload(target, role);
    if (!payload) return;
    void run(async () => {
      await service.createDashboardShare(dashboard.id, payload);
      setMemberId(NO_MEMBER);
    });
  };
  const removeShare = (share: IDashboardShare) => void run(() => service.deleteDashboardShare(dashboard.id, share.id));

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogMain>
          <DialogHeader>
            <DialogHeading>
              <DialogTitle>{t("home.personal_dashboard.share_dashboard_title", { name: dashboard.name })}</DialogTitle>
            </DialogHeading>
          </DialogHeader>
          <DialogBody tabIndex={0}>
            <div className="space-y-4">
              {!workspaceSlug && workspaceItems.length > 0 && (
                <OptionSelect
                  value={activeWorkspaceSlug ?? ""}
                  items={workspaceItems}
                  ariaLabel={t("home.personal_dashboard.workspaces")}
                  disabled={isBusy}
                  onChange={handleWorkspaceChange}
                />
              )}
              <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
                <OptionSelect
                  value={memberId}
                  items={options}
                  ariaLabel={t("home.personal_dashboard.share_pick_member")}
                  disabled={isBusy || options.length === 0}
                  onChange={setMemberId}
                />
                <OptionSelect
                  value={role}
                  items={roleItems}
                  ariaLabel={t("home.personal_dashboard.share_role")}
                  disabled={isBusy}
                  onChange={(value) => value && setRole(value as TDashboardShareRole)}
                />
              </div>
              {!activeWorkspaceSlug && (
                <p className="text-caption-md-regular text-tertiary">
                  {t("home.personal_dashboard.share_requires_workspace")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  stretch="auto"
                  variant="secondary"
                  label={t("home.personal_dashboard.share_add_member")}
                  disabled={isBusy || !memberId}
                  onClick={() => addShare({ kind: "user", id: memberId })}
                />
                {workspace && (
                  <Button
                    size="sm"
                    stretch="auto"
                    variant="secondary"
                    label={t("home.personal_dashboard.share_add_workspace", { name: workspace.name })}
                    disabled={isBusy || hasWorkspaceShare(shares, workspace.id)}
                    onClick={() => addShare({ kind: "workspace", id: workspace.id })}
                  />
                )}
              </div>
              {error && (
                <p role="alert" className="text-body-sm-regular text-danger-primary">
                  {error}
                </p>
              )}
              <ul className="space-y-2" aria-label={t("home.personal_dashboard.share_list")}>
                {shares.map((share) => (
                  <ShareRow
                    key={share.id}
                    share={share}
                    label={getShareTargetLabel(share, lookupUserName)}
                    disabled={isBusy}
                    onRemove={removeShare}
                  />
                ))}
                {shares.length === 0 && (
                  <li className="text-body-sm-regular text-secondary">{t("home.personal_dashboard.share_empty")}</li>
                )}
              </ul>
              <div className="flex justify-end">
                <Button size="sm" stretch="auto" variant="tertiary" label={t("close")} onClick={onClose} />
              </div>
            </div>
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
});
