# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ParseError, PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.dashboard import DashboardSerializer, DashboardWidgetSerializer
from plane.app.serializers.personal_issue import PersonalIssueSerializer
from plane.app.views.base import BaseAPIView
from plane.app.views.user.dashboard_access import (
    ROLE_EDITOR,
    ROLE_OWNER,
    ROLE_VIEWER,
    accessible_dashboards,
    get_dashboard_for,
)
from plane.app.views.user.dashboard_filters import get_dashboard_issues
from plane.app.views.user.dashboard_metrics import (
    UNASSIGNED_OPEN_DRILLDOWN,
    kpi_overview,
    metric_definitions,
    open_q,
    overdue_or_due_soon_q,
    unassigned_q,
)
from plane.app.views.user.dashboard_trends import backlog_aging, created_vs_resolved, resolution_time
from plane.db.models import Dashboard, DashboardWidget, IssueAssignee, PersonalDashboardView

MAX_WIDGETS_PER_DASHBOARD = 20
MAX_BREAKDOWN_ROWS = 50
MAX_RESULT_ROWS = 50
DASHBOARD_NAME_MAX_LENGTH = 255
DUPLICATE_ATTEMPTS = 3
SAVED_VIEW_NOT_FOUND = "saved_view_not_found"
# Fields an editor may change on a shared dashboard; everything else is owner-only.
EDITOR_DASHBOARD_FIELDS = {"name", "description", "layout", "refresh_interval"}


def _layout_int(layout, key):
    value = layout.get(key) if isinstance(layout, dict) else None
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def ordered_widgets(dashboard):
    """Live widgets ordered by grid position (y, x) then creation time."""
    widgets = dashboard.widgets.filter(deleted_at__isnull=True)
    return sorted(
        widgets,
        key=lambda widget: (_layout_int(widget.layout, "y"), _layout_int(widget.layout, "x"), widget.created_at),
    )


class UserDashboardsEndpoint(BaseAPIView):
    def get(self, request):
        return Response(DashboardSerializer(accessible_dashboards(request.user), many=True).data)

    def post(self, request):
        serializer = DashboardSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        dashboard = serializer.save(owner=request.user, created_by=request.user, updated_by=request.user)
        return Response(DashboardSerializer(dashboard).data, status=status.HTTP_201_CREATED)


class UserDashboardDetailEndpoint(BaseAPIView):
    def get(self, request, pk):
        return Response(DashboardSerializer(get_dashboard_for(request.user, pk, ROLE_VIEWER)).data)

    def patch(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_EDITOR)
        if dashboard.access_role != ROLE_OWNER and set(request.data) - EDITOR_DASHBOARD_FIELDS:
            raise PermissionDenied("Only the dashboard owner can change these settings.")
        serializer = DashboardSerializer(dashboard, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(DashboardSerializer(get_dashboard_for(request.user, pk, ROLE_VIEWER)).data)

    def delete(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_OWNER)
        dashboard.deleted_at = timezone.now()
        dashboard.save(update_fields=["deleted_at", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


def available_dashboard_name(owner, name, *, keep_base=False):
    """Return a name unused (case-insensitively) among the owner's live dashboards.

    Candidates are "<name>" (only when keep_base), then "<name> (copy)", "<name> (copy 2)", ...
    """
    taken = {
        value.lower()
        for value in Dashboard.objects.filter(owner=owner, deleted_at__isnull=True).values_list("name", flat=True)
    }
    if keep_base and name.lower() not in taken:
        return name
    attempt = 1
    while True:
        suffix = " (copy)" if attempt == 1 else f" (copy {attempt})"
        candidate = f"{name[: DASHBOARD_NAME_MAX_LENGTH - len(suffix)]}{suffix}"
        if candidate.lower() not in taken:
            return candidate
        attempt += 1


def _duplicate_dashboard(source, user):
    with transaction.atomic():
        duplicate = Dashboard.objects.create(
            owner=user,
            name=available_dashboard_name(user, source.name),
            description=source.description,
            layout=source.layout,
            refresh_interval=source.refresh_interval,
            is_default=False,
            is_favorite=False,
            created_by=user,
            updated_by=user,
        )
        DashboardWidget.objects.bulk_create(
            [
                DashboardWidget(
                    dashboard=duplicate,
                    type=widget.type,
                    config_version=widget.config_version,
                    config=widget.config,
                    layout=widget.layout,
                    created_by=user,
                    updated_by=user,
                )
                for widget in ordered_widgets(source)
            ]
        )
        return duplicate


class UserDashboardDuplicateEndpoint(BaseAPIView):
    def post(self, request, pk):
        source = get_dashboard_for(request.user, pk, ROLE_OWNER)
        for attempt in range(DUPLICATE_ATTEMPTS):
            try:
                duplicate = _duplicate_dashboard(source, request.user)
                break
            except IntegrityError:
                # A concurrent request claimed the same copy name; recompute and retry.
                if attempt == DUPLICATE_ATTEMPTS - 1:
                    raise
        return Response(DashboardSerializer(duplicate).data, status=status.HTTP_201_CREATED)


class UserDashboardWidgetsEndpoint(BaseAPIView):
    def get(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_VIEWER)
        return Response(DashboardWidgetSerializer(ordered_widgets(dashboard), many=True).data)

    def post(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_EDITOR)
        if dashboard.widgets.filter(deleted_at__isnull=True).count() >= MAX_WIDGETS_PER_DASHBOARD:
            raise ParseError(f"A dashboard can contain at most {MAX_WIDGETS_PER_DASHBOARD} widgets.")
        serializer = DashboardWidgetSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        widget = serializer.save(dashboard=dashboard, created_by=request.user, updated_by=request.user)
        return Response(DashboardWidgetSerializer(widget).data, status=status.HTTP_201_CREATED)


class UserDashboardWidgetDetailEndpoint(BaseAPIView):
    def _get_widget(self, request, pk, widget_id):
        dashboard = get_dashboard_for(request.user, pk, ROLE_EDITOR)
        return get_object_or_404(dashboard.widgets.filter(deleted_at__isnull=True), pk=widget_id)

    def patch(self, request, pk, widget_id):
        widget = self._get_widget(request, pk, widget_id)
        serializer = DashboardWidgetSerializer(widget, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        return Response(DashboardWidgetSerializer(serializer.save(updated_by=request.user)).data)

    def delete(self, request, pk, widget_id):
        widget = self._get_widget(request, pk, widget_id)
        widget.deleted_at = timezone.now()
        widget.save(update_fields=["deleted_at", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


def _valid_uuid(value):
    try:
        return str(UUID(value))
    except (TypeError, ValueError, AttributeError):
        return None


def load_saved_view_filters(dashboard, user, widgets):
    """Map saved view id -> filters for views owned by the dashboard owner, widget author, or viewer."""
    allowed_owners_by_view = {}
    for widget in widgets:
        if not isinstance(widget.config, dict):
            continue
        view_id = _valid_uuid(widget.config.get("saved_view_id"))
        if not view_id:
            continue
        owners = allowed_owners_by_view.setdefault(view_id, {dashboard.owner_id, user.id})
        if widget.created_by_id:
            owners.add(widget.created_by_id)
        if widget.updated_by_id:
            owners.add(widget.updated_by_id)
    if not allowed_owners_by_view:
        return {}
    all_owner_ids = set().union(*allowed_owners_by_view.values())
    views = PersonalDashboardView.objects.filter(
        owner_id__in=all_owner_ids, deleted_at__isnull=True, id__in=allowed_owners_by_view
    )
    return {
        str(view.id): {key: value for key, value in (view.filters or {}).items() if value not in (None, "")}
        for view in views
        if view.owner_id in allowed_owners_by_view.get(str(view.id), set())
    }


def _breakdown_rows(issues, dimension):
    if dimension == "state":
        rows = (
            issues.values("state_id", "state__name", "state__color")
            .annotate(count=Count("id"))
            .order_by("state__name")[:MAX_BREAKDOWN_ROWS]
        )
        return [
            {
                "id": str(row["state_id"]),
                "name": row["state__name"],
                "color": row["state__color"],
                "count": row["count"],
                "drilldown": {"state_id": str(row["state_id"])},
            }
            for row in rows
        ]
    if dimension == "priority":
        rows = issues.values("priority").annotate(count=Count("id")).order_by("priority")
        return [
            {
                "id": row["priority"],
                "name": row["priority"],
                "count": row["count"],
                "drilldown": {"priority": row["priority"]},
            }
            for row in rows
        ]
    if dimension == "assignee":
        rows = (
            IssueAssignee.objects.filter(issue_id__in=issues.values("id"), deleted_at__isnull=True)
            .values("assignee_id", "assignee__display_name")
            .annotate(count=Count("issue_id", distinct=True))
            .order_by("assignee__display_name")[:MAX_BREAKDOWN_ROWS]
        )
        return [
            {
                "id": str(row["assignee_id"]),
                "name": row["assignee__display_name"],
                "count": row["count"],
                "drilldown": {"assignee_id": str(row["assignee_id"])},
            }
            for row in rows
        ]
    raise ParseError("Invalid breakdown dimension.")


def _workload(issues):
    open_issues = issues.filter(open_q())
    rows = (
        IssueAssignee.objects.filter(issue_id__in=open_issues.values("id"), deleted_at__isnull=True)
        .values("assignee_id", "assignee__display_name")
        .annotate(open_count=Count("issue_id", distinct=True))
        .order_by("-open_count")[:MAX_BREAKDOWN_ROWS]
    )
    return {
        "rows": [
            {
                "id": str(row["assignee_id"]),
                "name": row["assignee__display_name"],
                "open_count": row["open_count"],
                "drilldown": {"bucket": "all_open", "assignee_id": str(row["assignee_id"])},
            }
            for row in rows
        ],
        "unassigned_count": open_issues.filter(unassigned_q()).count(),
        "unassigned_drilldown": dict(UNASSIGNED_OPEN_DRILLDOWN),
    }


def _issue_results(issues, today):
    rows = issues.select_related("state", "project", "workspace").order_by("target_date", "id")[:MAX_RESULT_ROWS]
    return {"results": PersonalIssueSerializer(rows, many=True).data, "today": today.isoformat()}


class UserDashboardDataEndpoint(BaseAPIView):
    """Compute widget data using the current viewer's authorized issue scope."""

    def _widget_filters(self, widget, dashboard_filters, saved_views):
        """Merge filters with precedence: dashboard < saved view < widget config."""
        widget_filters = widget.config.get("filters", {})
        if not isinstance(widget_filters, dict):
            raise ParseError("Widget filters must be an object.")
        saved_view_id = widget.config.get("saved_view_id")
        saved_filters = {}
        if saved_view_id not in (None, ""):
            saved_filters = saved_views.get(_valid_uuid(saved_view_id))
            if saved_filters is None:
                raise ParseError(SAVED_VIEW_NOT_FOUND)
        return {**dashboard_filters, **saved_filters, **widget_filters}

    def _data_for_widget(self, user, widget, issues, dashboard_filters, saved_views):
        today = timezone.localdate()
        combined_filters = self._widget_filters(widget, dashboard_filters, saved_views)
        if combined_filters != dashboard_filters:
            issues = get_dashboard_issues(user, combined_filters)
        if widget.type == DashboardWidget.WidgetType.KPI_OVERVIEW:
            return kpi_overview(issues, today)
        if widget.type == DashboardWidget.WidgetType.BREAKDOWN:
            return {"rows": _breakdown_rows(issues, widget.config.get("dimension", "state"))}
        if widget.type == DashboardWidget.WidgetType.ASSIGNEE_WORKLOAD:
            return _workload(issues)
        if widget.type == DashboardWidget.WidgetType.OVERDUE_UPCOMING:
            return _issue_results(issues.filter(overdue_or_due_soon_q(today)), today)
        if widget.type == DashboardWidget.WidgetType.FILTER_RESULTS:
            return _issue_results(issues, today)
        if widget.type == DashboardWidget.WidgetType.CREATED_VS_RESOLVED:
            return created_vs_resolved(issues, widget.config, today)
        if widget.type == DashboardWidget.WidgetType.BACKLOG_AGING:
            return backlog_aging(issues, today)
        if widget.type == DashboardWidget.WidgetType.RESOLUTION_TIME:
            return resolution_time(issues, widget.config, today)
        return {}

    def post(self, request, pk):
        dashboard = get_dashboard_for(request.user, pk, ROLE_VIEWER)
        filters = request.data.get("filters", {})
        issues = get_dashboard_issues(request.user, filters)
        widgets = ordered_widgets(dashboard)
        saved_views = load_saved_view_filters(dashboard, request.user, widgets)
        results = {}
        for widget in widgets:
            try:
                data = self._data_for_widget(request.user, widget, issues, filters, saved_views)
                results[str(widget.id)] = {"data": data, "error": None}
            except ParseError as error:
                results[str(widget.id)] = {"data": None, "error": str(error.detail)}
        return Response(
            {
                "generated_at": timezone.now().isoformat(),
                "definitions": metric_definitions(),
                "widgets": results,
            }
        )
