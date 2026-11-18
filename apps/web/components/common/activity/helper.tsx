/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { FC, ReactNode } from "react";
import {
  AlignLeftOutline,
  ArchiveOutline,
  AttachOutline,
  ClockOutline,
  CyclesOutline,
  DocumentationOutline,
  DueDateOutline,
  EstimateOutline,
  GitBranchOutline,
  GlobeOutline,
  GridOutline,
  HashOutline,
  HierarchyOutline,
  InboxOutline,
  IntakeOutline,
  LabelsOutline,
  LinkOutline,
  MembersOutline,
  ModuleOutline,
  PriorityOutline,
  RefreshOutline,
  StartDateOutline,
  StateOutline,
  SubscribeOutline,
  TextOutline,
  TimeTrackingOutline,
  ToDoOutline,
  WorkItemsOutline,
} from "@makeplane/propel/icons";
// components

import { store } from "@/lib/store-context";
import type { TTranslationStore } from "@plane/i18n";
import type { TProjectActivity } from "@plane/types";

type ActivityIconMap = {
  [key: string]: FC<{ className?: string }>;
};
export const iconsMap: ActivityIconMap = {
  priority: PriorityOutline,
  archived_at: ArchiveOutline,
  restored: RefreshOutline,
  link: LinkOutline,
  start_date: StartDateOutline,
  target_date: DueDateOutline,
  label: LabelsOutline,
  inbox: InboxOutline,
  description: AlignLeftOutline,
  assignee: MembersOutline,
  attachment: AttachOutline,
  name: TextOutline,
  state: StateOutline,
  estimate: EstimateOutline,
  cycle: CyclesOutline,
  module: ModuleOutline,
  page: DocumentationOutline,
  network: GlobeOutline,
  identifier: HashOutline,
  timezone: ClockOutline,
  is_project_updates_enabled: SubscribeOutline,
  is_epic_enabled: GridOutline,
  is_workflow_enabled: GitBranchOutline,
  is_time_tracking_enabled: TimeTrackingOutline,
  is_issue_type_enabled: ToDoOutline,
  default: HierarchyOutline,
  module_view: ModuleOutline,
  cycle_view: CyclesOutline,
  issue_views_view: WorkItemsOutline,
  page_view: DocumentationOutline,
  intake_view: IntakeOutline,
};

const ACTIVITY_VERB_KEYS: Record<string, string> = {
  added: "common.project_activity.verbs.added",
  removed: "common.project_activity.verbs.removed",
  created: "common.project_activity.verbs.created",
  updated: "common.project_activity.verbs.updated",
  deleted: "common.project_activity.verbs.deleted",
  enabled: "common.project_activity.verbs.enabled",
  disabled: "common.project_activity.verbs.disabled",
};

const FEATURE_VIEW_KEYS: Record<string, string> = {
  module_view: "common.project_activity.feature_views.module_view",
  cycle_view: "common.project_activity.feature_views.cycle_view",
  issue_views_view: "common.project_activity.feature_views.issue_views_view",
  page_view: "common.project_activity.feature_views.page_view",
  intake_view: "common.project_activity.feature_views.intake_view",
};

export const messages = (
  activity: TProjectActivity,
  t: TTranslationStore["t"]
): { message: string | ReactNode; customUserName?: string } => {
  const activityType = activity.field;
  const newValue = activity.new_value;
  const oldValue = activity.old_value;
  const verb = activity.verb;
  const workspaceDetail = store.workspaceRoot.getWorkspaceById(activity.workspace);

  const translateVerb = (value: string | undefined) => {
    const key = value ? ACTIVITY_VERB_KEYS[value] : undefined;
    return key ? t(key) : (value ?? "");
  };

  const getBooleanActionText = (value: string | undefined) => {
    if (value === "true") return translateVerb("enabled");
    if (value === "false") return translateVerb("disabled");
    return translateVerb(verb);
  };

  const getToggleText = (value: string | undefined) => translateVerb(value ? "enabled" : "disabled");

  switch (activityType) {
    case "priority":
      return {
        message: (
          <>
            {t("common.project_activity.set_priority_to")}{" "}
            <span className="font-medium text-primary">{newValue || t("common.project_activity.none_value")}</span>
          </>
        ),
      };
    case "archived_at":
      return {
        message:
          newValue === "restore"
            ? t("common.project_activity.restored_project")
            : t("common.project_activity.archived_project"),
        customUserName: newValue === "archive" ? "Plane" : undefined,
      };
    case "name":
      return {
        message: (
          <>
            {t("common.project_activity.renamed_project_to")}{" "}
            <span className="font-medium text-primary">{newValue}</span>
          </>
        ),
      };
    case "description":
      return {
        message: newValue
          ? t("common.project_activity.updated_description")
          : t("common.project_activity.removed_description"),
      };
    case "start_date":
      return {
        message: (
          <>
            {newValue ? (
              <>
                {t("common.project_activity.set_start_date_to")}{" "}
                <span className="font-medium text-primary">{newValue}</span>
              </>
            ) : (
              t("common.project_activity.removed_start_date")
            )}
          </>
        ),
      };
    case "target_date":
      return {
        message: (
          <>
            {newValue ? (
              <>
                {t("common.project_activity.set_target_date_to")}{" "}
                <span className="font-medium text-primary">{newValue}</span>
              </>
            ) : (
              t("common.project_activity.removed_target_date")
            )}
          </>
        ),
      };
    case "state":
      return {
        message: (
          <>
            {t("common.project_activity.set_state_to")}{" "}
            <span className="font-medium text-primary">{newValue || t("common.project_activity.none_value")}</span>
          </>
        ),
      };
    case "estimate":
      return {
        message: (
          <>
            {newValue ? (
              <>
                {t("common.project_activity.set_estimate_point_to")}{" "}
                <span className="font-medium text-primary">{newValue}</span>
              </>
            ) : (
              <>
                {t("common.project_activity.removed_estimate_point")}
                {oldValue && (
                  <>
                    {" "}
                    <span className="font-medium text-primary">{oldValue}</span>
                  </>
                )}
              </>
            )}
          </>
        ),
      };
    case "cycles":
      return {
        message: (
          <>
            <span>
              {t(
                verb === "removed"
                  ? "common.project_activity.removed_from_cycle"
                  : "common.project_activity.added_to_cycle",
                { verb: translateVerb(verb) }
              )}{" "}
            </span>
            {verb !== "removed" ? (
              <a
                href={`/${workspaceDetail?.slug}/projects/${activity.project}/cycles/${activity.new_identifier}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex font-medium text-primary"
              >
                {activity.new_value}
              </a>
            ) : (
              <span className="font-medium text-primary">
                {activity.old_value || t("common.project_activity.unknown_cycle")}
              </span>
            )}
          </>
        ),
      };
    case "modules":
      return {
        message: (
          <>
            <span>
              {t(
                verb === "removed"
                  ? "common.project_activity.removed_from_module"
                  : "common.project_activity.added_to_module",
                { verb: translateVerb(verb) }
              )}{" "}
            </span>
            <span className="font-medium text-primary">
              {verb === "removed" ? oldValue : newValue || t("common.project_activity.unknown_module")}
            </span>
          </>
        ),
      };
    case "labels":
      return {
        message: (
          <>
            {t("common.project_activity.label_action", { verb: translateVerb(verb) })}{" "}
            <span className="font-medium text-primary">
              {newValue || oldValue || t("common.project_activity.untitled_label")}
            </span>
          </>
        ),
      };
    case "inbox":
      return {
        message: <>{t("common.project_activity.inbox_toggle", { action: getToggleText(newValue) })}</>,
      };
    case "page":
      return {
        message: (
          <>
            {t("common.project_activity.project_page_action", {
              verb: translateVerb(newValue ? "created" : "removed"),
            })}{" "}
            <span className="font-medium text-primary">
              {newValue || oldValue || t("common.project_activity.untitled_page")}
            </span>
          </>
        ),
      };
    case "network":
      return {
        message: <>{t("common.project_activity.network_toggle", { action: getToggleText(newValue) })}</>,
      };
    case "identifier":
      return {
        message: (
          <>
            {t("common.project_activity.updated_identifier_to")}{" "}
            <span className="font-medium text-primary">{newValue || t("common.project_activity.none_value")}</span>
          </>
        ),
      };
    case "timezone":
      return {
        message: (
          <>
            {t("common.project_activity.changed_timezone_to")}{" "}
            <span className="font-medium text-primary">{newValue || t("common.project_activity.default_value")}</span>
          </>
        ),
      };
    case "module_view":
    case "cycle_view":
    case "issue_views_view":
    case "page_view":
    case "intake_view":
      return {
        message: <>{t(FEATURE_VIEW_KEYS[activityType], { action: getBooleanActionText(newValue) })}</>,
      };
    case "is_project_updates_enabled":
      return {
        message: <>{t("common.project_activity.project_updates_toggle", { action: getBooleanActionText(newValue) })}</>,
      };
    case "is_epic_enabled":
      return {
        message: <>{t("common.project_activity.epics_toggle", { action: getBooleanActionText(newValue) })}</>,
      };
    case "is_workflow_enabled":
      return {
        message: <>{t("common.project_activity.custom_workflow_toggle", { action: getBooleanActionText(newValue) })}</>,
      };
    case "is_time_tracking_enabled":
      return {
        message: <>{t("common.project_activity.time_tracking_toggle", { action: getBooleanActionText(newValue) })}</>,
      };
    case "is_issue_type_enabled":
      return {
        message: <>{t("common.project_activity.work_item_types_toggle", { action: getBooleanActionText(newValue) })}</>,
      };
    default:
      return {
        message: `${translateVerb(verb)} ${activityType?.replace(/_/g, " ")} `,
      };
  }
};
