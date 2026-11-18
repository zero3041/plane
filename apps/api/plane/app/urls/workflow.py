# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views.workflow import (
    WorkflowDirectoryEndpoint,
    WorkflowInboxEndpoint,
    WorkflowInstanceClarifyEndpoint,
    WorkflowInstanceDetailEndpoint,
    WorkflowInstanceResubmitEndpoint,
    WorkflowInstancesEndpoint,
    WorkflowInstanceSubmitEndpoint,
    WorkflowInstanceVoucherEndpoint,
    WorkflowInstanceWithdrawEndpoint,
    WorkflowTaskConsultEndpoint,
    WorkflowTaskDecideEndpoint,
    WorkflowTemplateDetailEndpoint,
    WorkflowTemplatesEndpoint,
)

urlpatterns = [
    path("workflows/templates/", WorkflowTemplatesEndpoint.as_view(), name="workflow-templates"),
    path("workflows/templates/<uuid:pk>/", WorkflowTemplateDetailEndpoint.as_view(), name="workflow-template-detail"),
    path("workflows/directory/", WorkflowDirectoryEndpoint.as_view(), name="workflow-directory"),
    path("workflows/inbox/", WorkflowInboxEndpoint.as_view(), name="workflow-inbox"),
    path("workflows/instances/", WorkflowInstancesEndpoint.as_view(), name="workflow-instances"),
    path("workflows/instances/<uuid:pk>/", WorkflowInstanceDetailEndpoint.as_view(), name="workflow-instance-detail"),
    path(
        "workflows/instances/<uuid:pk>/submit/",
        WorkflowInstanceSubmitEndpoint.as_view(),
        name="workflow-instance-submit",
    ),
    path(
        "workflows/instances/<uuid:pk>/resubmit/",
        WorkflowInstanceResubmitEndpoint.as_view(),
        name="workflow-instance-resubmit",
    ),
    path(
        "workflows/instances/<uuid:pk>/withdraw/",
        WorkflowInstanceWithdrawEndpoint.as_view(),
        name="workflow-instance-withdraw",
    ),
    path(
        "workflows/instances/<uuid:pk>/clarify/",
        WorkflowInstanceClarifyEndpoint.as_view(),
        name="workflow-instance-clarify",
    ),
    path(
        "workflows/instances/<uuid:pk>/tasks/<uuid:task_id>/decide/",
        WorkflowTaskDecideEndpoint.as_view(),
        name="workflow-task-decide",
    ),
    path(
        "workflows/instances/<uuid:pk>/tasks/<uuid:task_id>/consult/",
        WorkflowTaskConsultEndpoint.as_view(),
        name="workflow-task-consult",
    ),
    path(
        "workflows/instances/<uuid:pk>/voucher/",
        WorkflowInstanceVoucherEndpoint.as_view(),
        name="workflow-instance-voucher",
    ),
]
