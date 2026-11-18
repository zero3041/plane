# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Release D contract: dashboard sharing, roles and templates."""

from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import (
    Dashboard,
    DashboardShare,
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
LAYOUT = {"x": 0, "y": 0, "w": 6, "h": 3}


def make_user(prefix):
    suffix = uuid4().hex[:10]
    return User.objects.create(
        email=f"{prefix}-{suffix}@plane.so", username=f"{prefix}-{suffix}", display_name=f"{prefix}-{suffix}"
    )


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def make_workspace(owner, *members):
    workspace = Workspace.objects.create(name=f"RD {uuid4().hex[:8]}", slug=f"rd-{uuid4().hex[:10]}", owner=owner)
    WorkspaceMember.objects.create(workspace=workspace, member=owner, role=20)
    for member in members:
        WorkspaceMember.objects.create(workspace=workspace, member=member, role=15)
    return workspace


@pytest.fixture
def world(create_user):
    viewer = make_user("viewer")
    outsider = make_user("outsider")
    workspace = make_workspace(create_user, viewer)
    shared_project = Project.objects.create(name="RD shared", identifier="RDS", workspace=workspace, network=2)
    private_project = Project.objects.create(name="RD private", identifier="RDP", workspace=workspace, network=0)
    ProjectMember.objects.create(project=shared_project, workspace=workspace, member=create_user, role=20)
    ProjectMember.objects.create(project=shared_project, workspace=workspace, member=viewer, role=15)
    ProjectMember.objects.create(project=private_project, workspace=workspace, member=create_user, role=20)
    for project, name in ((shared_project, "Shared issue"), (private_project, "Owner only issue")):
        state = State.objects.create(
            project=project, workspace=workspace, name="Todo", group=StateGroup.UNSTARTED.value, color="#123456"
        )
        Issue.objects.create(project=project, workspace=workspace, state=state, name=name)
    return {"owner": create_user, "viewer": viewer, "outsider": outsider, "workspace": workspace}


def create_dashboard(client, name="Shared board"):
    response = client.post(DASHBOARDS_URL, {"name": name}, format="json")
    assert response.status_code == 201, response.data
    return str(response.data["id"])


def add_widget(client, dashboard_id, widget_type="kpi_overview", config=None):
    return client.post(
        f"{DASHBOARDS_URL}{dashboard_id}/widgets/",
        {"type": widget_type, "config_version": 1, "config": config or {}, "layout": LAYOUT},
        format="json",
    )


def share(client, dashboard_id, payload):
    return client.post(f"{DASHBOARDS_URL}{dashboard_id}/shares/", payload, format="json")


def share_with_user(owner_client, dashboard_id, user, role="viewer"):
    response = share(owner_client, dashboard_id, {"user_id": str(user.id), "role": role})
    assert response.status_code == 201, response.data
    return response.data


# --- share target validation ---------------------------------------------------


def test_share_target_validation(session_client, world):
    dashboard_id = create_dashboard(session_client)
    foreign_workspace = make_workspace(world["outsider"])
    invalid_payloads = [
        {"user_id": str(world["outsider"].id)},
        {"user_id": str(world["owner"].id)},
        {"user_id": str(uuid4())},
        {"user_id": "not-a-uuid"},
        {"workspace_id": str(foreign_workspace.id)},
        {"user_id": str(world["viewer"].id), "workspace_id": str(world["workspace"].id)},
        {},
        {"user_id": str(world["viewer"].id), "role": "admin"},
    ]
    for payload in invalid_payloads:
        response = share(session_client, dashboard_id, payload)
        assert response.status_code == 400, (payload, response.data)
    assert not DashboardShare.objects.filter(dashboard_id=dashboard_id).exists()

    created = share_with_user(session_client, dashboard_id, world["viewer"])
    assert created["role"] == "viewer"
    assert str(created["user_id"]) == str(world["viewer"].id)
    workspace_payload = {"workspace_id": str(world["workspace"].id), "role": "editor"}
    workspace_share = share(session_client, dashboard_id, workspace_payload)
    assert workspace_share.status_code == 201, workspace_share.data

    listed = session_client.get(f"{DASHBOARDS_URL}{dashboard_id}/shares/")
    assert listed.status_code == 200
    assert len(listed.data) == 2


def test_resharing_same_target_updates_role_without_duplicates(session_client, world):
    dashboard_id = create_dashboard(session_client)
    share_with_user(session_client, dashboard_id, world["viewer"])
    response = share(session_client, dashboard_id, {"user_id": str(world["viewer"].id), "role": "editor"})
    assert response.status_code == 200, response.data
    assert response.data["role"] == "editor"
    assert DashboardShare.objects.filter(dashboard_id=dashboard_id).count() == 1


def test_owner_removes_share_and_access_is_lost(session_client, world):
    dashboard_id = create_dashboard(session_client)
    created = share_with_user(session_client, dashboard_id, world["viewer"])
    viewer_client = client_for(world["viewer"])
    assert viewer_client.get(f"{DASHBOARDS_URL}{dashboard_id}/").status_code == 200

    response = session_client.delete(f"{DASHBOARDS_URL}{dashboard_id}/shares/{created['id']}/")
    assert response.status_code == 204
    assert viewer_client.get(f"{DASHBOARDS_URL}{dashboard_id}/").status_code == 404


# --- access rules ----------------------------------------------------------------


def test_non_members_get_404_everywhere(session_client, world):
    dashboard_id = create_dashboard(session_client)
    widget_id = add_widget(session_client, dashboard_id).data["id"]
    outsider = client_for(world["outsider"])
    base = f"{DASHBOARDS_URL}{dashboard_id}/"
    assert outsider.get(base).status_code == 404
    assert outsider.patch(base, {"name": "x"}, format="json").status_code == 404
    assert outsider.delete(base).status_code == 404
    assert outsider.get(f"{base}widgets/").status_code == 404
    assert add_widget(outsider, dashboard_id).status_code == 404
    assert outsider.delete(f"{base}widgets/{widget_id}/").status_code == 404
    assert outsider.post(f"{base}data/", {"filters": {}}, format="json").status_code == 404
    assert outsider.get(f"{base}shares/").status_code == 404
    assert outsider.post(f"{base}duplicate/").status_code == 404
    assert dashboard_id not in {str(item["id"]) for item in outsider.get(DASHBOARDS_URL).data}


def test_viewer_can_read_but_not_mutate(session_client, world):
    dashboard_id = create_dashboard(session_client)
    widget_id = add_widget(session_client, dashboard_id).data["id"]
    share_with_user(session_client, dashboard_id, world["viewer"], role="viewer")
    viewer = client_for(world["viewer"])
    base = f"{DASHBOARDS_URL}{dashboard_id}/"

    listed = {str(item["id"]): item for item in viewer.get(DASHBOARDS_URL).data}
    assert listed[dashboard_id]["access_role"] == "viewer"
    assert listed[dashboard_id]["owner_display_name"] == world["owner"].display_name
    assert viewer.get(base).status_code == 200
    assert viewer.get(f"{base}widgets/").status_code == 200
    assert viewer.post(f"{base}data/", {"filters": {}}, format="json").status_code == 200

    assert viewer.patch(base, {"name": "Renamed"}, format="json").status_code == 403
    assert viewer.patch(base, {"refresh_interval": 300}, format="json").status_code == 403
    assert viewer.delete(base).status_code == 403
    assert add_widget(viewer, dashboard_id).status_code == 403
    assert viewer.patch(f"{base}widgets/{widget_id}/", {"layout": LAYOUT}, format="json").status_code == 403
    assert viewer.delete(f"{base}widgets/{widget_id}/").status_code == 403
    assert viewer.get(f"{base}shares/").status_code == 403
    assert share(viewer, dashboard_id, {"user_id": str(world["owner"].id)}).status_code == 403
    assert Dashboard.objects.get(pk=dashboard_id).name == "Shared board"


def test_editor_can_edit_widgets_and_layout_but_not_delete_or_share(session_client, world):
    dashboard_id = create_dashboard(session_client)
    widget_id = add_widget(session_client, dashboard_id).data["id"]
    created = share_with_user(session_client, dashboard_id, world["viewer"], role="editor")
    editor = client_for(world["viewer"])
    base = f"{DASHBOARDS_URL}{dashboard_id}/"

    listed = {str(item["id"]): item for item in editor.get(DASHBOARDS_URL).data}
    assert listed[dashboard_id]["access_role"] == "editor"
    assert add_widget(editor, dashboard_id, "breakdown", {"dimension": "priority"}).status_code == 201
    moved = {"x": 6, "y": 3, "w": 6, "h": 3}
    assert editor.patch(f"{base}widgets/{widget_id}/", {"layout": moved}, format="json").status_code == 200
    assert editor.delete(f"{base}widgets/{widget_id}/").status_code == 204
    response = editor.patch(base, {"name": "Edited", "layout": {"cols": 12}, "refresh_interval": 900}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["access_role"] == "editor"

    assert editor.patch(base, {"is_default": True}, format="json").status_code == 403
    assert editor.delete(base).status_code == 403
    assert editor.get(f"{base}shares/").status_code == 403
    assert share(editor, dashboard_id, {"user_id": str(world["owner"].id)}).status_code == 403
    assert editor.delete(f"{base}shares/{created['id']}/").status_code == 403
    dashboard = Dashboard.objects.get(pk=dashboard_id)
    assert (dashboard.name, dashboard.refresh_interval, dashboard.is_default) == ("Edited", 900, False)


def test_editor_rename_checks_uniqueness_against_owner_dashboards(session_client, world):
    create_dashboard(session_client, "Owner other")
    dashboard_id = create_dashboard(session_client)
    share_with_user(session_client, dashboard_id, world["viewer"], role="editor")
    editor = client_for(world["viewer"])
    create_dashboard(editor, "Editor own")
    base = f"{DASHBOARDS_URL}{dashboard_id}/"
    assert editor.patch(base, {"name": "owner OTHER"}, format="json").status_code == 400
    assert editor.patch(base, {"name": "Editor own"}, format="json").status_code == 200


def test_editor_role_beats_viewer_role(session_client, world):
    dashboard_id = create_dashboard(session_client)
    share_with_user(session_client, dashboard_id, world["viewer"], role="viewer")
    response = share(session_client, dashboard_id, {"workspace_id": str(world["workspace"].id), "role": "editor"})
    assert response.status_code == 201, response.data
    editor = client_for(world["viewer"])
    assert add_widget(editor, dashboard_id).status_code == 201
    listed = {str(item["id"]): item for item in editor.get(DASHBOARDS_URL).data}
    assert listed[dashboard_id]["access_role"] == "editor"


def test_shared_dashboard_is_never_default_for_non_owner(session_client, world):
    response = session_client.post(DASHBOARDS_URL, {"name": "Owner default", "is_default": True}, format="json")
    assert response.status_code == 201, response.data
    dashboard_id = str(response.data["id"])
    share_with_user(session_client, dashboard_id, world["viewer"])
    viewer = client_for(world["viewer"])
    listed = {str(item["id"]): item for item in viewer.get(DASHBOARDS_URL).data}
    assert listed[dashboard_id]["is_default"] is False
    owner_listed = {str(item["id"]): item for item in session_client.get(DASHBOARDS_URL).data}
    assert owner_listed[dashboard_id]["is_default"] is True
    assert owner_listed[dashboard_id]["access_role"] == "owner"


def test_workspace_share_and_membership_loss_removes_access(session_client, world):
    dashboard_id = create_dashboard(session_client)
    response = share(session_client, dashboard_id, {"workspace_id": str(world["workspace"].id), "role": "viewer"})
    assert response.status_code == 201, response.data
    viewer = client_for(world["viewer"])
    base = f"{DASHBOARDS_URL}{dashboard_id}/"
    assert viewer.get(base).status_code == 200
    assert client_for(world["outsider"]).get(base).status_code == 404

    membership = WorkspaceMember.objects.get(workspace=world["workspace"], member=world["viewer"])
    membership.is_active = False
    membership.save()
    assert viewer.get(base).status_code == 404
    assert dashboard_id not in {str(item["id"]) for item in viewer.get(DASHBOARDS_URL).data}

    membership.is_active = True
    membership.save()
    assert viewer.get(base).status_code == 200
    membership.delete()
    assert viewer.get(base).status_code == 404


def test_shared_dashboard_data_uses_viewer_scope(session_client, world):
    dashboard_id = create_dashboard(session_client)
    widget_id = str(add_widget(session_client, dashboard_id).data["id"])
    results = add_widget(session_client, dashboard_id, "filter_results", {"filters": {"bucket": "all"}})
    results_id = str(results.data["id"])
    share_with_user(session_client, dashboard_id, world["viewer"])
    url = f"{DASHBOARDS_URL}{dashboard_id}/data/"

    owner_data = session_client.post(url, {"filters": {}}, format="json").data["widgets"]
    viewer_data = client_for(world["viewer"]).post(url, {"filters": {}}, format="json").data["widgets"]
    assert owner_data[widget_id]["data"]["overview"]["total"] == 2
    assert viewer_data[widget_id]["data"]["overview"]["total"] == 1
    viewer_names = {row["name"] for row in viewer_data[results_id]["data"]["results"]}
    assert viewer_names == {"Shared issue"}


def test_shared_viewer_and_editor_can_load_owner_saved_view_without_leaking_issues(session_client, world):
    owner_view = PersonalDashboardView.objects.create(
        owner=world["owner"], name="Owner open view", filters={"bucket": "all"}
    )
    dashboard_id = create_dashboard(session_client, "Shared saved view board")
    widget = add_widget(session_client, dashboard_id, "filter_results", {"saved_view_id": str(owner_view.id)})
    assert widget.status_code == 201, widget.data
    widget_id = str(widget.data["id"])

    share_with_user(session_client, dashboard_id, world["viewer"], role="viewer")
    url = f"{DASHBOARDS_URL}{dashboard_id}/data/"

    viewer_client = client_for(world["viewer"])
    viewer_widget = viewer_client.post(url, {"filters": {}}, format="json").data["widgets"][widget_id]
    assert viewer_widget["error"] is None, viewer_widget
    assert {row["name"] for row in viewer_widget["data"]["results"]} == {"Shared issue"}

    # Upgrade to editor, update another config field while keeping owner's saved_view_id, and re-verify
    share(session_client, dashboard_id, {"user_id": str(world["viewer"].id), "role": "editor"})
    patched = viewer_client.patch(
        f"{DASHBOARDS_URL}{dashboard_id}/widgets/{widget_id}/",
        {"config": {"saved_view_id": str(owner_view.id), "filters": {"bucket": "all_open"}}},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    editor_widget = viewer_client.post(url, {"filters": {}}, format="json").data["widgets"][widget_id]
    assert editor_widget["error"] is None, editor_widget
    assert {row["name"] for row in editor_widget["data"]["results"]} == {"Shared issue"}

    owner_widget = session_client.post(url, {"filters": {}}, format="json").data["widgets"][widget_id]
    assert owner_widget["error"] is None, owner_widget
    assert {row["name"] for row in owner_widget["data"]["results"]} == {"Shared issue", "Owner only issue"}


# --- templates -------------------------------------------------------------------

TEMPLATE_WIDGETS = {
    "portfolio": [
        ("kpi_overview", {}),
        ("breakdown", {"dimension": "state"}),
        ("assignee_workload", {}),
        ("created_vs_resolved", {}),
    ],
    "operations": [
        ("kpi_overview", {}),
        ("filter_results", {"bucket": "high_priority"}),
        ("filter_results", {"bucket": "blocked_or_paused"}),
        ("overdue_upcoming", {}),
    ],
    "partner": [
        ("filter_results", {"bucket": "blocked_or_paused"}),
        ("backlog_aging", {}),
        ("assignee_workload", {}),
    ],
    "project": [
        ("breakdown", {"dimension": "state"}),
        ("breakdown", {"dimension": "priority"}),
        ("resolution_time", {}),
        ("created_vs_resolved", {}),
    ],
}


def _widget_signature(widget):
    config = widget["config"]
    if widget["type"] == "breakdown":
        return (widget["type"], {"dimension": config["dimension"]})
    if widget["type"] == "filter_results":
        return (widget["type"], {"bucket": config["filters"]["bucket"]})
    return (widget["type"], {})


@pytest.mark.parametrize("template", sorted(TEMPLATE_WIDGETS))
def test_template_creates_expected_widgets(session_client, world, template):
    response = session_client.post(f"{DASHBOARDS_URL}from-template/", {"template": template}, format="json")
    assert response.status_code == 201, response.data
    assert response.data["access_role"] == "owner"
    assert response.data["is_default"] is False
    dashboard_id = str(response.data["id"])
    widgets = session_client.get(f"{DASHBOARDS_URL}{dashboard_id}/widgets/").data
    assert [_widget_signature(widget) for widget in widgets] == TEMPLATE_WIDGETS[template]
    data = session_client.post(f"{DASHBOARDS_URL}{dashboard_id}/data/", {"filters": {}}, format="json")
    assert data.status_code == 200
    assert all(entry["error"] is None for entry in data.data["widgets"].values()), data.data


def test_template_names_are_unique_and_custom_name_is_used(session_client, world):
    url = f"{DASHBOARDS_URL}from-template/"
    first = session_client.post(url, {"template": "project", "name": "Delivery"}, format="json")
    second = session_client.post(url, {"template": "project", "name": "delivery"}, format="json")
    third = session_client.post(url, {"template": "project", "name": "Delivery"}, format="json")
    assert [first.status_code, second.status_code, third.status_code] == [201, 201, 201]
    assert [first.data["name"], second.data["name"], third.data["name"]] == [
        "Delivery",
        "delivery (copy)",
        "Delivery (copy 2)",
    ]
    default_named = session_client.post(url, {"template": "portfolio"}, format="json")
    assert default_named.status_code == 201
    assert default_named.data["name"]


def test_template_rejects_unknown_template_and_blank_name(session_client, world):
    url = f"{DASHBOARDS_URL}from-template/"
    assert session_client.post(url, {"template": "unknown"}, format="json").status_code == 400
    assert session_client.post(url, {}, format="json").status_code == 400
    assert session_client.post(url, {"template": "project", "name": "   "}, format="json").status_code == 400
    assert not Dashboard.objects.filter(owner=world["owner"]).exists()
