/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Plan feature lists hold i18n keys; consumers resolve them with t() at render time. */
export const ENTERPRISE_PLAN_FEATURES = [
  "workspace_settings.settings.billing_and_plans.plan_features.private_managed_deployments",
  "workspace_settings.settings.billing_and_plans.plan_features.gac",
  "workspace_settings.settings.billing_and_plans.plan_features.ldap_support",
  "workspace_settings.settings.billing_and_plans.plan_features.databases_formulas",
  "workspace_settings.settings.billing_and_plans.plan_features.unlimited_automation_flows",
  "workspace_settings.settings.billing_and_plans.plan_features.full_suite_professional_services",
];

export const BUSINESS_PLAN_FEATURES = [
  "workspace_settings.settings.billing_and_plans.plan_features.project_templates",
  "workspace_settings.settings.billing_and_plans.plan_features.workflows_approvals",
  "workspace_settings.settings.billing_and_plans.plan_features.decision_loops_automation",
  "workspace_settings.settings.billing_and_plans.plan_features.custom_reports",
  "workspace_settings.settings.billing_and_plans.plan_features.nested_pages",
  "workspace_settings.settings.billing_and_plans.plan_features.intake_forms",
];

export const PRO_PLAN_FEATURES = [
  "workspace_settings.settings.billing_and_plans.plan_features.dashboards_reports",
  "workspace_settings.settings.billing_and_plans.plan_features.full_time_tracking_bulk_ops",
  "workspace_settings.settings.billing_and_plans.plan_features.teamspaces",
  "workspace_settings.settings.billing_and_plans.plan_features.trigger_and_action",
  "workspace_settings.settings.billing_and_plans.plan_features.wikis",
  "workspace_settings.settings.billing_and_plans.plan_features.popular_integrations",
];

export const ONE_PLAN_FEATURES = [
  "workspace_settings.settings.billing_and_plans.plan_features.oidc_saml_sso",
  "workspace_settings.settings.billing_and_plans.plan_features.active_cycles",
  "workspace_settings.settings.billing_and_plans.plan_features.realtime_collab_public_views_pages",
  "workspace_settings.settings.billing_and_plans.plan_features.link_pages_in_work_items",
  "workspace_settings.settings.billing_and_plans.plan_features.time_tracking_limited_bulk_ops",
  "workspace_settings.settings.billing_and_plans.plan_features.docker_kubernetes_and_more",
];

export const FREE_PLAN_UPGRADE_FEATURES = [
  "workspace_settings.settings.billing_and_plans.plan_features.oidc_saml_sso",
  "workspace_settings.settings.billing_and_plans.plan_features.time_tracking_bulk_ops",
  "workspace_settings.settings.billing_and_plans.plan_features.integrations",
  "workspace_settings.settings.billing_and_plans.plan_features.public_views_pages",
];
