# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views.workflow import (
    WorkflowDirectoryEndpoint,
    WorkflowAttachmentDownloadEndpoint,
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
from plane.app.views.workflow_trash import (
    WorkflowMoveDraftToTrashEndpoint,
    WorkflowPurgeDraftEndpoint,
    WorkflowRestoreDraftEndpoint,
    WorkflowTrashEndpoint,
)
from plane.app.views.workflow_access import (
    WorkflowInstanceShareDetailEndpoint,
    WorkflowInstanceShareEndpoint,
    WorkflowScopeGrantDetailEndpoint,
    WorkflowScopeGrantEndpoint,
)

urlpatterns = [
    path("workflows/templates/", WorkflowTemplatesEndpoint.as_view(), name="workflow-templates"),
    path("workflows/templates/<uuid:pk>/", WorkflowTemplateDetailEndpoint.as_view(), name="workflow-template-detail"),
    path("workflows/directory/", WorkflowDirectoryEndpoint.as_view(), name="workflow-directory"),
    path("workflows/inbox/", WorkflowInboxEndpoint.as_view(), name="workflow-inbox"),
    path("workflows/instances/", WorkflowInstancesEndpoint.as_view(), name="workflow-instances"),
    path("workflows/instances/<uuid:pk>/", WorkflowInstanceDetailEndpoint.as_view(), name="workflow-instance-detail"),
    path("workflows/access/", WorkflowScopeGrantEndpoint.as_view(), name="workflow-scope-grants"),
    path("workflows/access/<uuid:grant_id>/", WorkflowScopeGrantDetailEndpoint.as_view(), name="workflow-scope-grant"),
    path("workflows/instances/<uuid:pk>/access/", WorkflowInstanceShareEndpoint.as_view(), name="workflow-shares"),
    path(
        "workflows/instances/<uuid:pk>/access/<uuid:grant_id>/",
        WorkflowInstanceShareDetailEndpoint.as_view(),
        name="workflow-share",
    ),
    path("workflows/trash/", WorkflowTrashEndpoint.as_view(), name="workflow-trash"),
    path("workflows/trash/<uuid:pk>/", WorkflowPurgeDraftEndpoint.as_view(), name="workflow-draft-purge"),
    path("workflows/trash/<uuid:pk>/restore/", WorkflowRestoreDraftEndpoint.as_view(), name="workflow-draft-restore"),
    path(
        "workflows/instances/<uuid:pk>/trash/",
        WorkflowMoveDraftToTrashEndpoint.as_view(),
        name="workflow-draft-trash",
    ),
    path(
        "workflows/instances/<uuid:pk>/attachments/<uuid:asset_id>/download/",
        WorkflowAttachmentDownloadEndpoint.as_view(),
        name="workflow-attachment-download",
    ),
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
