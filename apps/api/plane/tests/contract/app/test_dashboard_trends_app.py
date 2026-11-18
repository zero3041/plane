# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Release C contract: trend widgets (created_vs_resolved, backlog_aging, resolution_time)."""

from datetime import datetime, time, timedelta
from importlib import import_module
from uuid import uuid4

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from plane.db.models import (
    DashboardWidget,
    Issue,
    PersonalDashboardView,
    Project,
    ProjectMember,
    State,
    StateGroup,
    User,
    Workspace,
    WorkspaceMember,
)

pytestmark = [pytest.mark.contract, pytest.mark.django_db]

DASHBOARDS_URL = "/api/users/me/dashboards/"
LIST_URL = "/api/users/me/issues/"
TREND_TYPES = ("created_vs_resolved", "backlog_aging", "resolution_time")


def make_user(prefix):
    suffix = uuid4().hex[:10]
    return User.objects.create(email=f"{prefix}-{suffix}@plane.so", username=f"{prefix}-{suffix}")


def at_days_ago(days, hour=12):
    day = timezone.localdate() - timedelta(days=days)
    return timezone.make_aware(datetime.combine(day, time(hour=hour)))


def make_issue(project, state, *, name, created_days_ago, completed_days_ago=None, priority="none"):
    issue = Issue.objects.create(
        project=project, workspace=project.workspace, state=state, name=name, priority=priority
    )
    completed_at = at_days_ago(completed_days_ago) if completed_days_ago is not None else None
    Issue.all_objects.filter(pk=issue.pk).update(created_at=at_days_ago(created_days_ago), completed_at=completed_at)
    return issue


@pytest.fixture
def world(create_user):
    owner = make_user("trend-owner")
    workspace = Workspace.objects.create(name=f"RC {owner.username}", slug=f"rc-{uuid4().hex[:10]}", owner=owner)
    WorkspaceMember.objects.create(workspace=workspace, member=owner, role=20)
    WorkspaceMember.objects.create(workspace=workspace, member=create_user, role=15)
    project = Project.objects.create(name="RC project", identifier="RCP", workspace=workspace, network=2)
    ProjectMember.objects.create(project=project, workspace=workspace, member=create_user, role=15)
    ProjectMember.objects.create(project=project, workspace=workspace, member=owner, role=20)
    hidden = Project.objects.create(name="RC hidden", identifier="RCH", workspace=workspace, network=0)
    ProjectMember.objects.create(project=hidden, workspace=workspace, member=owner, role=20)
    states = {
        "open": State.objects.create(
            project=project, workspace=workspace, name="Todo", group=StateGroup.UNSTARTED.value, color="#111111"
        ),
        "done": State.objects.create(
            project=project, workspace=workspace, name="Done", group=StateGroup.COMPLETED.value, color="#222222"
        ),
        "hidden_open": State.objects.create(
            project=hidden, workspace=workspace, name="Todo", group=StateGroup.UNSTARTED.value, color="#333333"
        ),
        "hidden_done": State.objects.create(
            project=hidden, workspace=workspace, name="Done", group=StateGroup.COMPLETED.value, color="#444444"
        ),
    }
    return {"owner": owner, "project": project, "hidden": hidden, "states": states}


def seed_trend_issues(world):
    project, states = world["project"], world["states"]
    make_issue(project, states["open"], name="Fresh", created_days_ago=0, priority="high")
    make_issue(project, states["open"], name="Ten", created_days_ago=10)
    make_issue(project, states["open"], name="Twenty", created_days_ago=20)
    make_issue(project, states["open"], name="Forty", created_days_ago=40)
    make_issue(project, states["done"], name="Done1", created_days_ago=3, completed_days_ago=2, priority="high")
    make_issue(project, states["done"], name="Done2", created_days_ago=5, completed_days_ago=3)
    make_issue(project, states["done"], name="Done3", created_days_ago=6, completed_days_ago=3)
    make_issue(project, states["done"], name="Done10", created_days_ago=12, completed_days_ago=2)
    hidden, hidden_states = world["hidden"], world["states"]
    make_issue(hidden, hidden_states["hidden_open"], name="Hidden open", created_days_ago=1)
    make_issue(hidden, hidden_states["hidden_done"], name="Hidden done", created_days_ago=2, completed_days_ago=1)


def create_dashboard(client, name="Trends"):
    response = client.post(DASHBOARDS_URL, {"name": name}, format="json")
    assert response.status_code == 201, response.data
    return response.data["id"]


def widget_payload(widget_type, config=None):
    return {
        "type": widget_type,
        "config_version": 1,
        "config": config or {},
        "layout": {"x": 0, "y": 0, "w": 6, "h": 3},
    }


def add_widget(client, dashboard_id, widget_type, config=None):
    response = client.post(
        f"{DASHBOARDS_URL}{dashboard_id}/widgets/", widget_payload(widget_type, config), format="json"
    )
    assert response.status_code == 201, response.data
    return str(response.data["id"])


def widget_data(client, dashboard_id, widget_id, filters=None):
    response = client.post(f"{DASHBOARDS_URL}{dashboard_id}/data/", {"filters": filters or {}}, format="json")
    assert response.status_code == 200, response.data
    result = response.data["widgets"][widget_id]
    assert result["error"] is None, result
    return result["data"]


def list_total(client, **params):
    response = client.get(LIST_URL, {"per_page": "100", **params})
    assert response.status_code == 200, response.data
    return response.data["total_count"]


def test_trend_widget_types_are_registered_and_migrated():
    values = set(DashboardWidget.WidgetType.values)
    assert set(TREND_TYPES) <= values
    migration = import_module("plane.db.migrations.0131_dashboard_trend_widget_types").Migration
    assert migration.dependencies == [("db", "0130_dashboard_audit_fields")]
    (operation,) = migration.operations
    assert operation.name == "type"
    assert list(operation.field.choices) == list(DashboardWidget.WidgetType.choices)


# created_vs_resolved
def test_created_vs_resolved_daily_buckets_totals_and_drilldown(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "created_vs_resolved", {"period": "day", "range_days": 7})
    data = widget_data(session_client, dashboard, widget)

    today = timezone.localdate()
    assert data["period"] == "day"
    assert data["range_days"] == 7
    assert [bucket["start"] for bucket in data["buckets"]] == [
        (today - timedelta(days=offset)).isoformat() for offset in range(6, -1, -1)
    ]
    by_start = {bucket["start"]: bucket for bucket in data["buckets"]}
    assert by_start[today.isoformat()]["created"] == 1
    assert by_start[(today - timedelta(days=3)).isoformat()] == {
        "start": (today - timedelta(days=3)).isoformat(),
        "created": 1,
        "resolved": 2,
    }
    assert by_start[(today - timedelta(days=2)).isoformat()]["resolved"] == 2
    # Hidden-project issues are never counted for the viewer.
    assert data["totals"] == {"created": 4, "resolved": 4}
    assert sum(bucket["created"] for bucket in data["buckets"]) == data["totals"]["created"]
    assert sum(bucket["resolved"] for bucket in data["buckets"]) == data["totals"]["resolved"]
    assert data["drilldown"] == {"created": {"bucket": "all_items"}, "resolved": {"bucket": "completed"}}
    assert data["history_note"] is None


def test_created_vs_resolved_defaults_to_weekly_90_days_and_matches_list(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "created_vs_resolved")
    data = widget_data(session_client, dashboard, widget)

    assert data["period"] == "week"
    assert data["range_days"] == 90
    starts = [datetime.fromisoformat(bucket["start"]).date() for bucket in data["buckets"]]
    assert all(start.weekday() == 0 for start in starts)
    assert starts == sorted(starts)
    # Everything seeded is younger than 90 days, so totals equal the list endpoint counts.
    assert data["totals"]["created"] == list_total(session_client, bucket="all_items")
    assert data["totals"]["resolved"] == list_total(session_client, bucket="completed")


def test_created_vs_resolved_monthly_buckets_start_on_first_day(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "created_vs_resolved", {"period": "month", "range_days": 365})
    data = widget_data(session_client, dashboard, widget)
    assert all(bucket["start"].endswith("-01") for bucket in data["buckets"])
    assert data["totals"] == {"created": 8, "resolved": 4}


def test_created_vs_resolved_reports_missing_completion_history(session_client, world):
    project, states = world["project"], world["states"]
    make_issue(project, states["open"], name="Open", created_days_ago=1)
    # Completed before completion timestamps were recorded.
    make_issue(project, states["done"], name="Legacy", created_days_ago=2)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "created_vs_resolved", {"period": "day", "range_days": 7})
    data = widget_data(session_client, dashboard, widget)
    assert data["totals"] == {"created": 2, "resolved": 0}
    assert isinstance(data["history_note"], str) and data["history_note"]


# backlog_aging
def test_backlog_aging_groups_open_issues_by_age(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "backlog_aging")
    data = widget_data(session_client, dashboard, widget)

    assert [(bucket["key"], bucket["label"], bucket["count"]) for bucket in data["buckets"]] == [
        ("0_7", "0-7", 1),
        ("8_14", "8-14", 1),
        ("15_30", "15-30", 1),
        ("30_plus", "30+", 1),
    ]
    assert all(bucket["drilldown"] == {"bucket": "all_open"} for bucket in data["buckets"])
    assert data["total"] == list_total(session_client, bucket="all") == 4
    assert data["drilldown"] == {"bucket": "all_open"}


def test_backlog_aging_respects_dashboard_filters(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "backlog_aging")
    data = widget_data(session_client, dashboard, widget, {"priority": "high"})
    assert [bucket["count"] for bucket in data["buckets"]] == [1, 0, 0, 0]
    assert all(bucket["drilldown"] == {"bucket": "all_open"} for bucket in data["buckets"])


# resolution_time
def test_resolution_time_stats_are_computed_in_database(session_client, world):
    seed_trend_issues(world)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "resolution_time", {"range_days": 30})
    data = widget_data(session_client, dashboard, widget)

    # Durations (days): 1, 2, 3, 10 -> hidden project excluded.
    assert data["count"] == 4
    assert data["average_days"] == pytest.approx(4.0, abs=0.01)
    assert data["median_days"] == pytest.approx(2.5, abs=0.01)
    assert data["p85_days"] == pytest.approx(6.85, abs=0.01)
    assert data["history_note"] is None
    assert data["drilldown"] == {"bucket": "completed"}


def test_resolution_time_without_history_returns_note_not_zeros(session_client, world):
    project, states = world["project"], world["states"]
    make_issue(project, states["open"], name="Open", created_days_ago=1)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "resolution_time")
    data = widget_data(session_client, dashboard, widget)
    assert data["count"] == 0
    assert data["average_days"] is None
    assert data["median_days"] is None
    assert data["p85_days"] is None
    assert isinstance(data["history_note"], str) and data["history_note"]


def test_resolution_time_range_excludes_older_completions(session_client, world):
    project, states = world["project"], world["states"]
    make_issue(project, states["done"], name="Old", created_days_ago=60, completed_days_ago=40)
    make_issue(project, states["done"], name="Recent", created_days_ago=4, completed_days_ago=2)
    dashboard = create_dashboard(session_client)
    widget = add_widget(session_client, dashboard, "resolution_time", {"range_days": 7})
    data = widget_data(session_client, dashboard, widget)
    assert data["count"] == 1
    assert data["median_days"] == pytest.approx(2.0, abs=0.01)


# Shared behavior
def test_trend_widgets_use_merged_saved_view_filters(session_client, create_user, world):
    seed_trend_issues(world)
    view = PersonalDashboardView.objects.create(owner=create_user, name="High", filters={"priority": "high"})
    foreign = PersonalDashboardView.objects.create(owner=world["owner"], name="Foreign", filters={})
    dashboard = create_dashboard(session_client)
    scoped = add_widget(
        session_client,
        dashboard,
        "created_vs_resolved",
        {"period": "day", "range_days": 7, "saved_view_id": str(view.id)},
    )
    broken = add_widget(session_client, dashboard, "resolution_time", {"saved_view_id": str(foreign.id)})
    aging = add_widget(session_client, dashboard, "backlog_aging")
    response = session_client.post(f"{DASHBOARDS_URL}{dashboard}/data/", {"filters": {}}, format="json")
    widgets = response.data["widgets"]
    assert widgets[scoped]["data"]["totals"] == {"created": 2, "resolved": 1}
    assert widgets[broken] == {"data": None, "error": "saved_view_not_found"}
    assert widgets[aging]["error"] is None


def test_trend_widget_query_count_does_not_grow_with_issue_volume(session_client, world):
    project, states = world["project"], world["states"]
    dashboard = create_dashboard(session_client)
    for widget_type in TREND_TYPES:
        add_widget(session_client, dashboard, widget_type)
    url = f"{DASHBOARDS_URL}{dashboard}/data/"

    def queries_for_current_data():
        with CaptureQueriesContext(connection) as context:
            assert session_client.post(url, {"filters": {}}, format="json").status_code == 200
        return len(context.captured_queries)

    make_issue(project, states["done"], name="One", created_days_ago=3, completed_days_ago=1)
    baseline = queries_for_current_data()
    for index in range(15):
        make_issue(project, states["done"], name=f"Bulk {index}", created_days_ago=index + 2, completed_days_ago=1)
        make_issue(project, states["open"], name=f"Open {index}", created_days_ago=index * 3)
    assert queries_for_current_data() == baseline


@pytest.mark.parametrize(
    ("widget_type", "config"),
    [
        ("created_vs_resolved", {"period": "year"}),
        ("created_vs_resolved", {"period": 7}),
        ("created_vs_resolved", {"range_days": 6}),
        ("created_vs_resolved", {"range_days": 366}),
        ("created_vs_resolved", {"range_days": "30"}),
        ("created_vs_resolved", {"range_days": True}),
        ("resolution_time", {"range_days": 0}),
        ("resolution_time", {"range_days": 400}),
    ],
)
def test_trend_widget_config_is_validated(session_client, widget_type, config):
    dashboard = create_dashboard(session_client)
    response = session_client.post(
        f"{DASHBOARDS_URL}{dashboard}/widgets/", widget_payload(widget_type, config), format="json"
    )
    assert response.status_code == 400, response.data


def test_trend_widget_config_accepts_bounds_and_patch_is_validated(session_client):
    dashboard = create_dashboard(session_client)
    for period in ("day", "week", "month"):
        add_widget(session_client, dashboard, "created_vs_resolved", {"period": period, "range_days": 7})
    add_widget(session_client, dashboard, "resolution_time", {"range_days": 365})
    add_widget(session_client, dashboard, "backlog_aging")
    created = add_widget(session_client, dashboard, "created_vs_resolved")
    response = session_client.patch(
        f"{DASHBOARDS_URL}{dashboard}/widgets/{created}/", {"config": {"period": "hour"}}, format="json"
    )
    assert response.status_code == 400
