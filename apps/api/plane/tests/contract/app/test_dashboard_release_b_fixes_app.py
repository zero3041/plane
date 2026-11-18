# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from datetime import datetime
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    Dashboard,
    DashboardWidget,
    Issue,
    IssueAssignee,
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


def make_user(prefix):
    suffix = uuid4().hex[:10]
    return User.objects.create(email=f"{prefix}-{suffix}@plane.so", username=f"{prefix}-{suffix}")


def make_issue(project, state, *, name, priority="none", target_date=None, assignees=()):
    issue = Issue.objects.create(
        project=project, workspace=project.workspace, state=state, name=name, priority=priority, target_date=target_date
    )
    for assignee in assignees:
        IssueAssignee.objects.create(issue=issue, project=project, workspace=project.workspace, assignee=assignee)
    return issue


@pytest.fixture
def world(create_user):
    owner = make_user("ws-owner")
    workspace = Workspace.objects.create(name=f"RB {owner.username}", slug=f"rb-{uuid4().hex[:10]}", owner=owner)
    WorkspaceMember.objects.create(workspace=workspace, member=owner, role=20)
    WorkspaceMember.objects.create(workspace=workspace, member=create_user, role=15)
    project = Project.objects.create(name="RB project", identifier="RBP", workspace=workspace, network=2)
    ProjectMember.objects.create(project=project, workspace=workspace, member=create_user, role=15)
    ProjectMember.objects.create(project=project, workspace=workspace, member=owner, role=20)
    hidden = Project.objects.create(name="RB hidden", identifier="RBH", workspace=workspace, network=0)
    ProjectMember.objects.create(project=hidden, workspace=workspace, member=owner, role=20)
    open_state = State.objects.create(
        project=project, workspace=workspace, name="Todo", group=StateGroup.UNSTARTED.value, color="#111111"
    )
    done_state = State.objects.create(
        project=project, workspace=workspace, name="Done", group=StateGroup.COMPLETED.value, color="#222222"
    )
    hidden_state = State.objects.create(
        project=hidden, workspace=workspace, name="Todo", group=StateGroup.UNSTARTED.value, color="#333333"
    )
    today = timezone.localdate()
    issues = {
        "overdue": make_issue(
            project,
            open_state,
            name="Overdue",
            priority="high",
            target_date=today - timezone.timedelta(days=2),
            assignees=(create_user,),
        ),
        "soon": make_issue(project, open_state, name="Soon", target_date=today + timezone.timedelta(days=7)),
        "later": make_issue(project, open_state, name="Later", target_date=today + timezone.timedelta(days=8)),
        "done": make_issue(project, done_state, name="Done", target_date=today),
        "hidden": make_issue(
            hidden, hidden_state, name="Hidden", target_date=today - timezone.timedelta(days=1), assignees=(owner,)
        ),
    }
    return {"owner": owner, "workspace": workspace, "project": project, "open_state": open_state, "issues": issues}


def create_dashboard(client, name="Release B"):
    response = client.post(DASHBOARDS_URL, {"name": name}, format="json")
    assert response.status_code == 201, response.data
    return response.data


def add_widget(client, dashboard_id, widget_type, config=None, layout=None):
    response = client.post(
        f"{DASHBOARDS_URL}{dashboard_id}/widgets/",
        {
            "type": widget_type,
            "config_version": 1,
            "config": config or {},
            "layout": layout or {"x": 0, "y": 0, "w": 6, "h": 3},
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    return str(response.data["id"])


def fetch_data(client, dashboard_id, filters=None):
    response = client.post(f"{DASHBOARDS_URL}{dashboard_id}/data/", {"filters": filters or {}}, format="json")
    assert response.status_code == 200, response.data
    return response.data


# 1. Widget order persists
def test_widgets_are_returned_sorted_by_layout_position(session_client):
    dashboard = create_dashboard(session_client)
    third = add_widget(session_client, dashboard["id"], "kpi_overview", layout={"x": 6, "y": 4, "w": 6, "h": 2})
    first = add_widget(session_client, dashboard["id"], "kpi_overview", layout={"x": 0, "y": 0, "w": 6, "h": 2})
    second = add_widget(session_client, dashboard["id"], "kpi_overview", layout={"x": 0, "y": 4, "w": 6, "h": 2})
    response = session_client.get(f"{DASHBOARDS_URL}{dashboard['id']}/widgets/")
    assert [str(widget["id"]) for widget in response.data] == [first, second, third]

    session_client.patch(
        f"{DASHBOARDS_URL}{dashboard['id']}/widgets/{third}/",
        {"layout": {"x": 0, "y": 0, "w": 6, "h": 2}},
        format="json",
    )
    session_client.patch(
        f"{DASHBOARDS_URL}{dashboard['id']}/widgets/{first}/",
        {"layout": {"x": 0, "y": 8, "w": 6, "h": 2}},
        format="json",
    )
    response = session_client.get(f"{DASHBOARDS_URL}{dashboard['id']}/widgets/")
    assert [str(widget["id"]) for widget in response.data] == [third, second, first]


# 2. Single metric definitions + response envelope
def test_data_response_envelope_and_shared_due_soon_definition(session_client, world):
    dashboard = create_dashboard(session_client)
    kpi = add_widget(session_client, dashboard["id"], "kpi_overview")
    upcoming = add_widget(session_client, dashboard["id"], "overdue_upcoming")
    data = fetch_data(session_client, dashboard["id"])

    assert set(data) == {"generated_at", "definitions", "widgets"}
    assert datetime.fromisoformat(data["generated_at"].replace("Z", "+00:00"))
    assert data["definitions"]["due_soon_days"] == 7
    assert set(data["definitions"]["open_groups"]) == {"backlog", "unstarted", "started"}
    assert data["definitions"]["overdue"] == "target_date < today and state open"

    overview = data["widgets"][kpi]["data"]["overview"]
    assert overview["due_soon"] == 1
    assert overview["overdue"] == 1
    assert data["widgets"][kpi]["error"] is None
    upcoming_ids = {row["id"] for row in data["widgets"][upcoming]["data"]["results"]}
    issues = world["issues"]
    assert upcoming_ids == {str(issues["overdue"].id), str(issues["soon"].id)}


def test_metric_helpers_share_due_soon_window():
    from plane.app.views.user import dashboard_metrics, issues

    assert dashboard_metrics.DUE_SOON_DAYS == 7
    assert issues.DUE_SOON_DAYS == dashboard_metrics.DUE_SOON_DAYS
    definitions = dashboard_metrics.metric_definitions()
    assert definitions["due_soon_days"] == dashboard_metrics.DUE_SOON_DAYS


# 3. Duplicate parser removed
def test_dashboard_view_module_uses_shared_filter_parser(session_client):
    from plane.app.views.user import dashboard_filters, dashboards

    assert not hasattr(dashboards.UserDashboardDataEndpoint, "_get_issues")
    assert dashboards.get_dashboard_issues is dashboard_filters.get_dashboard_issues

    dashboard = create_dashboard(session_client)
    url = f"{DASHBOARDS_URL}{dashboard['id']}/data/"
    for filters in ({"raw_sql": "1"}, {"due_range": "forever"}, {"assignee_id": "nope"}, "string"):
        assert session_client.post(url, {"filters": filters}, format="json").status_code == 400


# 4. Drill-down params
def test_kpi_breakdown_and_workload_rows_carry_drilldown(session_client, create_user, world):
    dashboard = create_dashboard(session_client)
    kpi = add_widget(session_client, dashboard["id"], "kpi_overview")
    by_state = add_widget(session_client, dashboard["id"], "breakdown", {"dimension": "state"})
    by_priority = add_widget(session_client, dashboard["id"], "breakdown", {"dimension": "priority"})
    by_assignee = add_widget(session_client, dashboard["id"], "breakdown", {"dimension": "assignee"})
    workload = add_widget(session_client, dashboard["id"], "assignee_workload")
    widgets = fetch_data(session_client, dashboard["id"])["widgets"]

    assert widgets[kpi]["data"]["drilldown"] == {
        "open": {"bucket": "all_open"},
        "overdue": {"bucket": "overdue"},
        "completed": {"bucket": "completed"},
        "due_soon": {"bucket": "all_open", "due_range": "next_7"},
        "unassigned_open": {"bucket": "all_open", "assignee_id": "unassigned"},
        "total": {"bucket": "all"},
    }
    state_rows = widgets[by_state]["data"]["rows"]
    assert {row["id"]: row["drilldown"] for row in state_rows}[str(world["open_state"].id)] == {
        "state_id": str(world["open_state"].id)
    }
    assert all(row["drilldown"] == {"priority": row["id"]} for row in widgets[by_priority]["data"]["rows"])
    assert widgets[by_assignee]["data"]["rows"] == [
        {
            "id": str(create_user.id),
            "name": create_user.display_name,
            "count": 1,
            "drilldown": {"assignee_id": str(create_user.id)},
        }
    ]
    workload_data = widgets[workload]["data"]
    assert workload_data["rows"][0]["drilldown"] == {"bucket": "all_open", "assignee_id": str(create_user.id)}
    assert workload_data["unassigned_count"] == 2
    assert workload_data["unassigned_drilldown"] == {"bucket": "all_open", "assignee_id": "unassigned"}


# 5. Refresh interval
def test_refresh_interval_defaults_to_zero_and_validates_choices(session_client):
    dashboard = create_dashboard(session_client)
    assert dashboard["refresh_interval"] == 0
    url = f"{DASHBOARDS_URL}{dashboard['id']}/"
    for value in (300, 900, 1800, 0):
        response = session_client.patch(url, {"refresh_interval": value}, format="json")
        assert response.status_code == 200, response.data
        assert response.data["refresh_interval"] == value
    for value in (60, -1, "fast"):
        assert session_client.patch(url, {"refresh_interval": value}, format="json").status_code == 400
    assert (
        session_client.post(DASHBOARDS_URL, {"name": "Bad", "refresh_interval": 42}, format="json").status_code == 400
    )


# 6. Atomic duplicate
def test_duplicate_copies_dashboard_and_live_widgets_with_unique_names(session_client, create_user):
    source = create_dashboard(session_client, "Ops")
    session_client.patch(
        f"{DASHBOARDS_URL}{source['id']}/", {"is_default": True, "refresh_interval": 900}, format="json"
    )
    kept = add_widget(
        session_client, source["id"], "breakdown", {"dimension": "priority"}, {"x": 0, "y": 2, "w": 6, "h": 3}
    )
    add_widget(session_client, source["id"], "kpi_overview", layout={"x": 0, "y": 0, "w": 6, "h": 2})
    removed = add_widget(session_client, source["id"], "assignee_workload")
    assert session_client.delete(f"{DASHBOARDS_URL}{source['id']}/widgets/{removed}/").status_code == 204

    url = f"{DASHBOARDS_URL}{source['id']}/duplicate/"
    first = session_client.post(url, format="json")
    assert first.status_code == 201, first.data
    assert first.data["name"] == "Ops (copy)"
    assert first.data["is_default"] is False
    assert first.data["refresh_interval"] == 900
    assert str(first.data["id"]) != str(source["id"])
    copied = session_client.get(f"{DASHBOARDS_URL}{first.data['id']}/widgets/").data
    assert [(w["type"], w["config"], w["layout"]) for w in copied] == [
        ("kpi_overview", {}, {"x": 0, "y": 0, "w": 6, "h": 2}),
        ("breakdown", {"dimension": "priority"}, {"x": 0, "y": 2, "w": 6, "h": 3}),
    ]
    assert kept not in {str(w["id"]) for w in copied}
    assert Dashboard.objects.get(pk=source["id"]).is_default is True

    Dashboard.objects.create(owner=create_user, name="OPS (COPY 2)")
    third = session_client.post(url, format="json")
    assert third.status_code == 201
    assert third.data["name"] == "Ops (copy 3)"


def test_duplicate_is_private_to_owner(session_client):
    other = make_user("dup-other")
    foreign = Dashboard.objects.create(owner=other, name="Foreign")
    assert session_client.post(f"{DASHBOARDS_URL}{foreign.id}/duplicate/", format="json").status_code == 404
    assert not Dashboard.objects.filter(name__istartswith="Foreign (copy").exists()


def test_duplicate_rolls_back_when_widget_copy_fails(session_client, monkeypatch):
    source = create_dashboard(session_client, "Atomic")
    add_widget(session_client, source["id"], "kpi_overview")

    def boom(*args, **kwargs):
        raise RuntimeError("widget copy failed")

    monkeypatch.setattr(DashboardWidget.objects, "bulk_create", boom)
    client = APIClient(raise_request_exception=False)
    client.force_authenticate(user=Dashboard.objects.get(pk=source["id"]).owner)
    response = client.post(f"{DASHBOARDS_URL}{source['id']}/duplicate/", format="json")
    assert response.status_code == 500
    assert not Dashboard.objects.filter(name="Atomic (copy)").exists()


# 7. Saved view as widget source
def test_widget_saved_view_source_merges_filters_and_isolates_errors(session_client, create_user, world):
    issues = world["issues"]
    own_view = PersonalDashboardView.objects.create(
        owner=create_user, name="High only", filters={"priority": "high", "project_id": ""}
    )
    foreign_view = PersonalDashboardView.objects.create(owner=world["owner"], name="Foreign", filters={"bucket": "all"})
    dashboard = create_dashboard(session_client)
    from_view = add_widget(session_client, dashboard["id"], "filter_results", {"saved_view_id": str(own_view.id)})
    widget_wins = add_widget(
        session_client,
        dashboard["id"],
        "filter_results",
        {"saved_view_id": str(own_view.id), "filters": {"priority": "none"}},
    )
    foreign = add_widget(session_client, dashboard["id"], "overdue_upcoming", {"saved_view_id": str(foreign_view.id)})
    unknown = add_widget(session_client, dashboard["id"], "filter_results", {"saved_view_id": str(uuid4())})
    plain = add_widget(session_client, dashboard["id"], "kpi_overview")

    widgets = fetch_data(session_client, dashboard["id"], {"bucket": "all_open"})["widgets"]
    assert {row["id"] for row in widgets[from_view]["data"]["results"]} == {str(issues["overdue"].id)}
    assert {row["id"] for row in widgets[widget_wins]["data"]["results"]} == {
        str(issues["soon"].id),
        str(issues["later"].id),
    }
    for widget_id in (foreign, unknown):
        assert widgets[widget_id] == {"data": None, "error": "saved_view_not_found"}
    assert widgets[plain]["error"] is None
    assert widgets[plain]["data"]["overview"]["open"] == 3

    view_over_dashboard = add_widget(
        session_client, dashboard["id"], "filter_results", {"saved_view_id": str(own_view.id)}
    )
    widgets = fetch_data(session_client, dashboard["id"], {"priority": "none"})["widgets"]
    assert {row["id"] for row in widgets[view_over_dashboard]["data"]["results"]} == {str(issues["overdue"].id)}


def test_saved_view_id_must_be_uuid(session_client):
    dashboard = create_dashboard(session_client)
    response = session_client.post(
        f"{DASHBOARDS_URL}{dashboard['id']}/widgets/",
        {
            "type": "filter_results",
            "config_version": 1,
            "config": {"saved_view_id": "drop table"},
            "layout": {"x": 0, "y": 0, "w": 6, "h": 3},
        },
        format="json",
    )
    assert response.status_code == 400


def test_widget_data_stays_viewer_scoped_with_saved_view(session_client, create_user, world):
    all_items_view = PersonalDashboardView.objects.create(
        owner=create_user, name="Everything", filters={"bucket": "all_items"}
    )
    open_view = PersonalDashboardView.objects.create(owner=create_user, name="All open", filters={"bucket": "all"})
    dashboard = create_dashboard(session_client)
    all_widget = add_widget(
        session_client, dashboard["id"], "filter_results", {"saved_view_id": str(all_items_view.id)}
    )
    open_widget = add_widget(session_client, dashboard["id"], "filter_results", {"saved_view_id": str(open_view.id)})
    widgets_data = fetch_data(session_client, dashboard["id"])["widgets"]
    all_names = {row["name"] for row in widgets_data[all_widget]["data"]["results"]}
    open_names = {row["name"] for row in widgets_data[open_widget]["data"]["results"]}
    assert "Hidden" not in all_names
    assert all_names == {"Overdue", "Soon", "Later", "Done"}
    assert open_names == {"Overdue", "Soon", "Later"}
