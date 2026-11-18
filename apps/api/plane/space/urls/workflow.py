# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.space.views.workflow import PublicWorkflowVerifyEndpoint

urlpatterns = [
    path(
        "workflows/verify/<str:token>/",
        PublicWorkflowVerifyEndpoint.as_view(),
        name="workflow-public-verify",
    ),
]
