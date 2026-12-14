/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { useParams } from "next/navigation";
import { FileCheck2 } from "lucide-react";
import { Collapsible } from "@makeplane/propel/components/collapsible";
// plane imports
import {
  AnalyticsOutline,
  CyclesOutline,
  DashboardsOutline,
  ProjectsOutline,
  ViewsOutline,
} from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { EUserWorkspaceRoles } from "@plane/types";
import { workflowService } from "@/services/workflow.service";
// hooks
import useLocalStorage from "@/hooks/use-local-storage";
// local imports
import { SidebarWorkspaceMenuHeader } from "./workspace-menu-header";
import { SidebarWorkspaceMenuItem } from "./workspace-menu-item";

export const SidebarWorkspaceMenu = observer(function SidebarWorkspaceMenu() {
  // router params
  const { workspaceSlug } = useParams();
  const normalizedWorkspaceSlug = workspaceSlug?.toString() || "";
  // translation
  const { t } = useTranslation();
  // local storage
  const { setValue: toggleWorkspaceMenu, storedValue } = useLocalStorage<boolean>("is_workspace_menu_open", true);
  const { data: actionableInbox } = useSWR(
    normalizedWorkspaceSlug ? ["WORKFLOW_ACTIONABLE_COUNT", normalizedWorkspaceSlug] : null,
    () => workflowService.getInbox({ tab: "actionable", workspace_slug: normalizedWorkspaceSlug }),
    { revalidateOnFocus: true, shouldRetryOnError: false }
  );
  const actionableApprovalCount = actionableInbox?.counts.actionable ?? 0;
  // derived values
  const isWorkspaceMenuOpen = !!storedValue;

  const SIDEBAR_WORKSPACE_MENU_ITEMS = [
    {
      key: "projects",
      labelTranslationKey: "sidebar.projects",
      href: `/${workspaceSlug}/projects/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER, EUserWorkspaceRoles.GUEST],
      Icon: ProjectsOutline,
    },
    {
      key: "views",
      labelTranslationKey: "sidebar.views",
      href: `/${workspaceSlug}/workspace-views/all-issues/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER, EUserWorkspaceRoles.GUEST],
      Icon: ViewsOutline,
    },
    {
      key: "active-cycles",
      labelTranslationKey: "sidebar.cycles",
      href: `/${workspaceSlug}/active-cycles/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER],
      Icon: CyclesOutline,
    },
    {
      key: "analytics",
      labelTranslationKey: "sidebar.analytics",
      href: `/${workspaceSlug}/analytics/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER],
      Icon: AnalyticsOutline,
    },
    {
      key: "dashboards",
      labelTranslationKey: "workspace_dashboards",
      href: `/${workspaceSlug}/dashboards/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER],
      Icon: DashboardsOutline,
    },
    {
      key: "workflows",
      labelTranslationKey: "sidebar.workflows",
      href: `/${workspaceSlug}/workflows/`,
      access: [EUserWorkspaceRoles.ADMIN, EUserWorkspaceRoles.MEMBER, EUserWorkspaceRoles.GUEST],
      Icon: FileCheck2,
    },
  ];

  return (
    <Collapsible
      // the group marker lives on the root: CollapsibleHeader takes no className
      render={<div className="group/workspace-button mt-2.5" />}
      placement="sidebar"
      open={isWorkspaceMenuOpen}
      onOpenChange={toggleWorkspaceMenu}
      trigger={<span className="text-13 font-semibold text-placeholder">{t("common.workspace")}</span>}
      trailing={<SidebarWorkspaceMenuHeader />}
    >
      <div className="mt-0.5 flex flex-col gap-0.5">
        {SIDEBAR_WORKSPACE_MENU_ITEMS.map((item) => (
          <SidebarWorkspaceMenuItem
            key={item.key}
            item={item}
            badgeCount={item.key === "workflows" ? actionableApprovalCount : undefined}
          />
        ))}
      </div>
    </Collapsible>
  );
});
