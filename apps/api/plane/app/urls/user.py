# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views import (
    AccountEndpoint,
    PersonalDashboardViewDetailEndpoint,
    PersonalDashboardViewsEndpoint,
    ProfileEndpoint,
    UpdateUserOnBoardedEndpoint,
    UpdateUserTourCompletedEndpoint,
    UserActivityEndpoint,
    UserActivityGraphEndpoint,
    UserDashboardDataEndpoint,
    UserDashboardDetailEndpoint,
    UserDashboardDuplicateEndpoint,
    UserDashboardFromTemplateEndpoint,
    UserDashboardShareDetailEndpoint,
    UserDashboardSharesEndpoint,
    UserDashboardIssuesEndpoint,
    UserDashboardWidgetDetailEndpoint,
    UserDashboardWidgetsEndpoint,
    UserDashboardsEndpoint,
    UserEndpoint,
    UserIssueCompletedGraphEndpoint,
    UserSessionEndpoint,
    UserWorkSpacesEndpoint,
    UserWorkspaceDashboardEndpoint,
)
from plane.app.views.workflow import (
    UserApprovalDelegationDetailEndpoint,
    UserApprovalDelegationsEndpoint,
    UserSignatureProfileEndpoint,
)

urlpatterns = [
    # User Profile
    path(
        "users/me/",
        UserEndpoint.as_view({"get": "retrieve", "patch": "partial_update", "delete": "deactivate"}),
        name="users",
    ),
    path("users/me/issues/", UserDashboardIssuesEndpoint.as_view(), name="user-dashboard-issues"),
    path("users/me/dashboard-views/", PersonalDashboardViewsEndpoint.as_view(), name="user-dashboard-views"),
    path(
        "users/me/dashboard-views/<uuid:pk>/",
        PersonalDashboardViewDetailEndpoint.as_view(),
        name="user-dashboard-view-detail",
    ),
    path("users/me/dashboards/", UserDashboardsEndpoint.as_view(), name="user-dashboards"),
    path(
        "users/me/dashboards/from-template/",
        UserDashboardFromTemplateEndpoint.as_view(),
        name="user-dashboard-from-template",
    ),
    path("users/me/dashboards/<uuid:pk>/", UserDashboardDetailEndpoint.as_view(), name="user-dashboard-detail"),
    path("users/me/dashboards/<uuid:pk>/shares/", UserDashboardSharesEndpoint.as_view(), name="user-dashboard-shares"),
    path(
        "users/me/dashboards/<uuid:pk>/shares/<uuid:share_id>/",
        UserDashboardShareDetailEndpoint.as_view(),
        name="user-dashboard-share-detail",
    ),
    path(
        "users/me/dashboards/<uuid:pk>/duplicate/",
        UserDashboardDuplicateEndpoint.as_view(),
        name="user-dashboard-duplicate",
    ),
    path(
        "users/me/dashboards/<uuid:pk>/widgets/", UserDashboardWidgetsEndpoint.as_view(), name="user-dashboard-widgets"
    ),
    path(
        "users/me/dashboards/<uuid:pk>/widgets/<uuid:widget_id>/",
        UserDashboardWidgetDetailEndpoint.as_view(),
        name="user-dashboard-widget-detail",
    ),
    path("users/me/dashboards/<uuid:pk>/data/", UserDashboardDataEndpoint.as_view(), name="user-dashboard-data"),
    path("users/session/", UserSessionEndpoint.as_view(), name="user-session"),
    path("users/me/settings/", UserEndpoint.as_view({"get": "retrieve_user_settings"}), name="users"),
    path(
        "users/me/email/generate-code/",
        UserEndpoint.as_view({"post": "generate_email_verification_code"}),
        name="user-email-verify-code",
    ),
    path("users/me/email/", UserEndpoint.as_view({"patch": "update_email"}), name="user-email-update"),
    # Profile and account
    path("users/me/profile/", ProfileEndpoint.as_view(), name="accounts"),
    path("users/me/accounts/", AccountEndpoint.as_view(), name="accounts"),
    path("users/me/accounts/<uuid:pk>/", AccountEndpoint.as_view(), name="accounts"),
    path("users/me/instance-admin/", UserEndpoint.as_view({"get": "retrieve_instance_admin"}), name="users"),
    path("users/me/onboard/", UpdateUserOnBoardedEndpoint.as_view(), name="user-onboard"),
    path("users/me/tour-completed/", UpdateUserTourCompletedEndpoint.as_view(), name="user-tour"),
    path("users/me/activities/", UserActivityEndpoint.as_view(), name="user-activities"),
    # Workspaces and graphs
    path("users/me/workspaces/", UserWorkSpacesEndpoint.as_view(), name="user-workspace"),
    path(
        "users/me/workspaces/<str:slug>/activity-graph/",
        UserActivityGraphEndpoint.as_view(),
        name="user-activity-graph",
    ),
    path(
        "users/me/workspaces/<str:slug>/issues-completed-graph/",
        UserIssueCompletedGraphEndpoint.as_view(),
        name="completed-graph",
    ),
    path(
        "users/me/workspaces/<str:slug>/dashboard/",
        UserWorkspaceDashboardEndpoint.as_view(),
        name="user-workspace-dashboard",
    ),
    path(
        "users/me/signature-profile/",
        UserSignatureProfileEndpoint.as_view(),
        name="user-signature-profile",
    ),
    path(
        "users/me/approval-delegations/",
        UserApprovalDelegationsEndpoint.as_view(),
        name="user-approval-delegations",
    ),
    path(
        "users/me/approval-delegations/<uuid:pk>/",
        UserApprovalDelegationDetailEndpoint.as_view(),
        name="user-approval-delegation-detail",
    ),
]
