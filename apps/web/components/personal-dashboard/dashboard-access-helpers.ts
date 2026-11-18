import type {
  IDashboardDefinition,
  IDashboardShare,
  TDashboardAccessRole,
  TDashboardSharePayload,
  TDashboardShareRole,
  TDashboardTemplate,
} from "@plane/types";

export interface IDashboardPermissions {
  canEditWidgets: boolean;
  canEditSettings: boolean;
  canDelete: boolean;
  canShare: boolean;
  canSetDefault: boolean;
  canDuplicate: boolean;
}

type TDashboardLike = Pick<IDashboardDefinition, "id"> &
  Partial<Pick<IDashboardDefinition, "name" | "is_default" | "access_role" | "owner_display_name">>;

interface IMemberLike {
  id: string;
  display_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  is_active?: boolean;
}

export interface IDashboardOption {
  value: string;
  label: string;
}

export interface IShareableWorkspace {
  id: string;
  slug: string;
  name: string;
}

export type TDashboardShareTarget = { kind: "user" | "workspace"; id: string };

const ACCESS_ROLES = new Set<string>(["owner", "editor", "viewer"]);

export const DASHBOARD_SHARE_ROLES: TDashboardShareRole[] = ["viewer", "editor"];

export const DASHBOARD_ACCESS_ROLE_LABELS: Record<TDashboardAccessRole, string> = {
  owner: "home.personal_dashboard.access_owner",
  editor: "home.personal_dashboard.access_editor",
  viewer: "home.personal_dashboard.access_viewer",
};

export const DASHBOARD_TEMPLATE_BLANK = "blank";

export const DASHBOARD_TEMPLATES: { value: TDashboardTemplate; labelKey: string }[] = (
  ["portfolio", "operations", "partner", "project"] as TDashboardTemplate[]
).map((value) => ({ value, labelKey: `home.personal_dashboard.template_${value}` }));

const PERMISSIONS: Record<TDashboardAccessRole, IDashboardPermissions> = {
  owner: {
    canEditWidgets: true,
    canEditSettings: true,
    canDelete: true,
    canShare: true,
    canSetDefault: true,
    canDuplicate: true,
  },
  editor: {
    canEditWidgets: true,
    canEditSettings: true,
    canDelete: false,
    canShare: false,
    canSetDefault: false,
    canDuplicate: false,
  },
  viewer: {
    canEditWidgets: false,
    canEditSettings: false,
    canDelete: false,
    canShare: false,
    canSetDefault: false,
    canDuplicate: false,
  },
};

/** Missing role means a pre-sharing API response (owner); unknown roles fail closed to viewer. */
export function getDashboardAccessRole(dashboard: Partial<TDashboardLike> | undefined): TDashboardAccessRole {
  if (!dashboard) return "viewer";
  const role = dashboard.access_role;
  if (role === undefined || role === null) return "owner";
  return ACCESS_ROLES.has(role) ? role : "viewer";
}

export function getDashboardPermissions(role: TDashboardAccessRole): IDashboardPermissions {
  return { ...PERMISSIONS[role] };
}

export function getDashboardOptionLabel(dashboard: TDashboardLike): string {
  const name = dashboard.name ?? "";
  const isShared = getDashboardAccessRole(dashboard) !== "owner";
  return isShared && dashboard.owner_display_name ? `${name} (${dashboard.owner_display_name})` : name;
}

/** is_default is per-owner, so only owned dashboards may be auto-selected as default. */
export function pickInitialDashboard<T extends TDashboardLike>(
  dashboards: T[],
  selectedId: string | undefined
): T | undefined {
  const owned = dashboards.filter((dashboard) => getDashboardAccessRole(dashboard) === "owner");
  return (
    dashboards.find((dashboard) => dashboard.id === selectedId) ??
    owned.find((dashboard) => dashboard.is_default) ??
    owned[0] ??
    dashboards[0]
  );
}

export function getMemberDisplayName(member: IMemberLike): string {
  const fullName = [member.first_name, member.last_name].filter(Boolean).join(" ");
  return member.display_name || fullName || member.id;
}

export function getShareableMemberOptions(
  members: IMemberLike[],
  shares: IDashboardShare[],
  currentUserId: string | undefined
): IDashboardOption[] {
  const sharedUsers = new Set(shares.map((share) => share.user_id).filter(Boolean));
  return members
    .filter((member) => member.is_active !== false && member.id !== currentUserId && !sharedUsers.has(member.id))
    .map((member) => ({ value: member.id, label: getMemberDisplayName(member) }));
}

export function hasWorkspaceShare(shares: IDashboardShare[], workspaceId: string | undefined): boolean {
  return !!workspaceId && shares.some((share) => share.workspace_id === workspaceId);
}

export function getShareTargetLabel(
  share: IDashboardShare,
  lookupUserName: (userId: string) => string | undefined
): string {
  if (share.workspace_id) return share.workspace_name || share.workspace_slug || share.workspace_id;
  const userId = share.user_id ?? "";
  return share.user_display_name || lookupUserName(userId) || userId;
}

export function buildSharePayload(
  target: TDashboardShareTarget,
  role: TDashboardShareRole
): TDashboardSharePayload | null {
  if (!target.id) return null;
  return target.kind === "user" ? { user_id: target.id, role } : { workspace_id: target.id, role };
}

export function getTemplateLabelKey(template: string): string {
  return (
    DASHBOARD_TEMPLATES.find((option) => option.value === template)?.labelKey ??
    `home.personal_dashboard.template_${DASHBOARD_TEMPLATE_BLANK}`
  );
}

export function resolveShareWorkspaceSlug(
  workspaceSlug: string | undefined,
  selectedWorkspaceSlug: string,
  workspaces: ReadonlyArray<IShareableWorkspace>
): string | undefined {
  if (workspaceSlug) return workspaceSlug;
  if (selectedWorkspaceSlug && workspaces.some((workspace) => workspace.slug === selectedWorkspaceSlug)) {
    return selectedWorkspaceSlug;
  }
  return workspaces[0]?.slug;
}
