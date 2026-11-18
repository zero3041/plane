# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import uuid4

import pytest
from django.utils import timezone

from plane.db.models import (
    Dashboard,
    Issue,
    IssueAssignee,
    Project,
    ProjectMember,
    State,
    StateGroup,
    User,
    Workspace,
    WorkspaceMember,
)

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def make_issue(project, state, *, name, priority="none", target_date=None, assignees=()):
    issue = Issue.objects.create(
        project=project,
        workspace=project.workspace,
        state=state,
        name=name,
        priority=priority,
        target_date=target_date,
    )
    for assignee in assignees:
        IssueAssignee.objects.create(issue=issue, project=project, workspace=project.workspace, assignee=assignee)
    return issue


def test_dashboard_widget_aggregates_and_results_respect_viewer_scope(session_client, create_user):
    other_id = uuid4().hex[:10]
    workspace_owner = User.objects.create(
        email=f"owner-{other_id}@plane.so", username=f"owner-{other_id}", first_name="Workspace", last_name="Owner"
    )
    private_workspace = Workspace.objects.create(
        name=f"Dashboard workspace {other_id}", slug=f"dashboard-{other_id}", owner=workspace_owner
    )
    WorkspaceMember.objects.create(workspace=private_workspace, member=workspace_owner, role=20)
    WorkspaceMember.objects.create(workspace=private_workspace, member=create_user, role=15)
    visible_project = Project.objects.create(
        name="Visible dashboard project", identifier="VDP", workspace=private_workspace, network=2
    )
    hidden_project = Project.objects.create(
        name="Hidden dashboard project", identifier="HDP", workspace=private_workspace, network=0
    )
    ProjectMember.objects.create(project=visible_project, workspace=private_workspace, member=create_user, role=15)
    ProjectMember.objects.create(project=hidden_project, workspace=private_workspace, member=create_user, role=5)
    states = {
        (project.id, group): State.objects.create(
            project=project, workspace=private_workspace, name=group, group=group, color="#123456"
        )
        for project in (visible_project, hidden_project)
        for group in (StateGroup.UNSTARTED.value, StateGroup.COMPLETED.value)
    }
    today = timezone.localdate()
    overdue = make_issue(
        visible_project,
        states[(visible_project.id, StateGroup.UNSTARTED.value)],
        name="Visible overdue issue",
        priority="high",
        target_date=today - timezone.timedelta(days=1),
        assignees=(create_user,),
    )
    due_soon_unassigned = make_issue(
        visible_project,
        states[(visible_project.id, StateGroup.UNSTARTED.value)],
        name="Visible upcoming issue",
        target_date=today + timezone.timedelta(days=3),
    )
    make_issue(
        visible_project,
        states[(visible_project.id, StateGroup.COMPLETED.value)],
        name="Visible completed issue",
        target_date=today + timezone.timedelta(days=1),
    )
    make_issue(
        hidden_project,
        states[(hidden_project.id, StateGroup.UNSTARTED.value)],
        name="Hidden private issue",
        target_date=today - timezone.timedelta(days=1),
    )

    dashboards_url = "/api/users/me/dashboards/"
    dashboard_response = session_client.post(dashboards_url, {"name": "Scoped widget test"}, format="json")
    assert dashboard_response.status_code == 201, dashboard_response.data
    dashboard_id = dashboard_response.data["id"]
    widgets_url = f"{dashboards_url}{dashboard_id}/widgets/"
    widget_configs = (
        ("kpi_overview", {}),
        ("filter_results", {"filters": {"bucket": "overdue"}}),
        ("breakdown", {"dimension": "priority"}),
        ("assignee_workload", {}),
        ("overdue_upcoming", {}),
    )
    widgets = {}
    for index, (widget_type, config) in enumerate(widget_configs):
        response = session_client.post(
            widgets_url,
            {
                "type": widget_type,
                "config_version": 1,
                "config": config,
                "layout": {"x": 0, "y": index * 3, "w": 6, "h": 3},
            },
            format="json",
        )
        assert response.status_code == 201, response.data
        widgets[widget_type] = str(response.data["id"])

    response = session_client.post(f"{dashboards_url}{dashboard_id}/data/", {"filters": {}}, format="json")
    assert response.status_code == 200, response.data
    data = response.data["widgets"]
    assert data[widgets["kpi_overview"]]["data"]["overview"] == {
        "total": 3, "open": 2, "completed": 1, "overdue": 1, "due_soon": 1, "unassigned_open": 1
    }
    overdue_results = data[widgets["filter_results"]]["data"]["results"]
    assert {result["id"] for result in overdue_results} == {str(overdue.id)}
    priority_counts = {row["name"]: row["count"] for row in data[widgets["breakdown"]]["data"]["rows"]}
    assert priority_counts == {"high": 1, "none": 2}
    workload = data[widgets["assignee_workload"]]["data"]
    assert workload["rows"] == [
        {
            "id": str(create_user.id),
            "name": create_user.display_name,
            "open_count": 1,
            "drilldown": {"bucket": "all_open", "assignee_id": str(create_user.id)},
        }
    ]
    assert workload["unassigned_count"] == 1
    due_results = data[widgets["overdue_upcoming"]]["data"]["results"]
    assert {result["id"] for result in due_results} == {str(overdue.id), str(due_soon_unassigned.id)}
    assert "Hidden private issue" not in {result["name"] for result in due_results}
    assert "Visible completed issue" not in {result["name"] for result in due_results}

    foreign_dashboard = Dashboard.objects.create(owner=workspace_owner, name="Private dashboard")
    endpoints = [
        ("get", f"{dashboards_url}{foreign_dashboard.id}/"),
        ("get", f"{dashboards_url}{foreign_dashboard.id}/widgets/"),
        ("post", f"{dashboards_url}{foreign_dashboard.id}/data/"),
    ]
    for method, endpoint in endpoints:
        response = getattr(session_client, method)(endpoint, {"filters": {}}, format="json")
        assert response.status_code == 404
