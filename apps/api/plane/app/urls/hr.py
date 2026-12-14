# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views.hr import (
    HrAccessEndpoint,
    HrAdminUserDetailEndpoint,
    HrAdminUsersEndpoint,
    HrAdminWorkspacesEndpoint,
)

urlpatterns = [
    path("hr/access/", HrAccessEndpoint.as_view(), name="hr-access"),
    path("hr/users/", HrAdminUsersEndpoint.as_view(), name="hr-admin-users"),
    path("hr/users/<uuid:user_id>/", HrAdminUserDetailEndpoint.as_view(), name="hr-admin-user-detail"),
    path("hr/workspaces/", HrAdminWorkspacesEndpoint.as_view(), name="hr-admin-workspaces"),
]
