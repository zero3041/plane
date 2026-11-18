# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Create dashboards from predefined widget templates."""

from django.db import IntegrityError, transaction
from rest_framework import serializers, status
from rest_framework.response import Response

from plane.app.serializers.dashboard import DashboardSerializer
from plane.app.views.base import BaseAPIView
from plane.app.views.user.dashboards import DASHBOARD_NAME_MAX_LENGTH, DUPLICATE_ATTEMPTS, available_dashboard_name
from plane.db.models import Dashboard, DashboardWidget

WidgetType = DashboardWidget.WidgetType
TREND_DEFAULTS = {"period": "week", "range_days": 90}
WIDGET_WIDTH = 6
WIDGET_HEIGHT = 4
GRID_COLUMNS = 12

DASHBOARD_TEMPLATES = {
    "portfolio": {
        "name": "Portfolio overview",
        "widgets": [
            (WidgetType.KPI_OVERVIEW, {}),
            (WidgetType.BREAKDOWN, {"dimension": "state"}),
            (WidgetType.ASSIGNEE_WORKLOAD, {}),
            (WidgetType.CREATED_VS_RESOLVED, TREND_DEFAULTS),
        ],
    },
    "operations": {
        "name": "Operations",
        "widgets": [
            (WidgetType.KPI_OVERVIEW, {}),
            (WidgetType.FILTER_RESULTS, {"filters": {"bucket": "high_priority"}}),
            (WidgetType.FILTER_RESULTS, {"filters": {"bucket": "blocked_or_paused"}}),
            (WidgetType.OVERDUE_UPCOMING, {}),
        ],
    },
    "partner": {
        "name": "Partner follow-up",
        "widgets": [
            (WidgetType.FILTER_RESULTS, {"filters": {"bucket": "blocked_or_paused"}}),
            (WidgetType.BACKLOG_AGING, {}),
            (WidgetType.ASSIGNEE_WORKLOAD, {}),
        ],
    },
    "project": {
        "name": "Project health",
        "widgets": [
            (WidgetType.BREAKDOWN, {"dimension": "state"}),
            (WidgetType.BREAKDOWN, {"dimension": "priority"}),
            (WidgetType.RESOLUTION_TIME, {"range_days": TREND_DEFAULTS["range_days"]}),
            (WidgetType.CREATED_VS_RESOLVED, TREND_DEFAULTS),
        ],
    },
}


class DashboardTemplateSerializer(serializers.Serializer):
    template = serializers.ChoiceField(choices=sorted(DASHBOARD_TEMPLATES))
    name = serializers.CharField(required=False, max_length=DASHBOARD_NAME_MAX_LENGTH, trim_whitespace=True)


def template_layout(index):
    """Two widgets per row on the 12-column grid."""
    per_row = GRID_COLUMNS // WIDGET_WIDTH
    return {
        "x": (index % per_row) * WIDGET_WIDTH,
        "y": (index // per_row) * WIDGET_HEIGHT,
        "w": WIDGET_WIDTH,
        "h": WIDGET_HEIGHT,
    }


def create_dashboard_from_template(user, template_key, base_name):
    template = DASHBOARD_TEMPLATES[template_key]
    with transaction.atomic():
        dashboard = Dashboard.objects.create(
            owner=user,
            name=available_dashboard_name(user, base_name, keep_base=True),
            is_default=False,
            created_by=user,
            updated_by=user,
        )
        DashboardWidget.objects.bulk_create(
            [
                DashboardWidget(
                    dashboard=dashboard,
                    type=widget_type,
                    config_version=1,
                    config=dict(config),
                    layout=template_layout(index),
                    created_by=user,
                    updated_by=user,
                )
                for index, (widget_type, config) in enumerate(template["widgets"])
            ]
        )
        return dashboard


class UserDashboardFromTemplateEndpoint(BaseAPIView):
    def post(self, request):
        payload = DashboardTemplateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        template_key = payload.validated_data["template"]
        base_name = payload.validated_data.get("name") or DASHBOARD_TEMPLATES[template_key]["name"]
        for attempt in range(DUPLICATE_ATTEMPTS):
            try:
                dashboard = create_dashboard_from_template(request.user, template_key, base_name)
                break
            except IntegrityError:
                # A concurrent request claimed the same name; recompute and retry.
                if attempt == DUPLICATE_ATTEMPTS - 1:
                    raise
        return Response(DashboardSerializer(dashboard).data, status=status.HTTP_201_CREATED)
