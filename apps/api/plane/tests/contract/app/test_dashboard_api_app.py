# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import uuid4

import pytest

from plane.db.models import Dashboard, User

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def dashboard_url():
    return "/api/users/me/dashboards/"


def test_dashboard_crud_is_private_to_owner(session_client, create_user, dashboard_url):
    other_id = uuid4().hex[:10]
    other = User.objects.create(email=f"other-{other_id}@plane.so", username=f"other-{other_id}")
    payload = {"name": "Operations", "description": "Daily triage", "layout": {"columns": 12}}
    created = session_client.post(dashboard_url, payload, format="json")
    assert created.status_code == 201
    dashboard_id = created.data["id"]
    assert str(created.data["owner"]) == str(create_user.id)
    assert session_client.get(dashboard_url).data[0]["id"] == dashboard_id

    duplicate = session_client.post(dashboard_url, {"name": "operations"}, format="json")
    assert duplicate.status_code == 400

    other_client = type(session_client)()
    other_client.force_authenticate(user=other)
    assert other_client.get(f"{dashboard_url}{dashboard_id}/").status_code == 404

    updated = session_client.patch(f"{dashboard_url}{dashboard_id}/", {"name": "Operations v2"}, format="json")
    assert updated.status_code == 200
    assert updated.data["name"] == "Operations v2"
    assert session_client.delete(f"{dashboard_url}{dashboard_id}/").status_code == 204
    assert not Dashboard.objects.filter(id=dashboard_id, deleted_at__isnull=True).exists()


def test_widget_crud_validates_config_and_layout(session_client, dashboard_url):
    dashboard = session_client.post(dashboard_url, {"name": "Team"}, format="json").data
    widgets_url = f"{dashboard_url}{dashboard['id']}/widgets/"
    payload = {
        "type": "kpi_overview",
        "config_version": 1,
        "config": {"filters": {"priority": "high", "include_sub_issues": False}},
        "layout": {"x": 0, "y": 0, "w": 4, "h": 2},
    }
    created = session_client.post(widgets_url, payload, format="json")
    assert created.status_code == 201
    widget_id = created.data["id"]
    assert created.data["type"] == "kpi_overview"
    assert (
        session_client.patch(
            f"{widgets_url}{widget_id}/",
            {"layout": {"x": 2, "y": 1, "w": 6, "h": 3}},
            format="json",
        ).status_code
        == 200
    )
    for invalid_filters in (
        {"priority": ["high"]},
        {"unknown_key": "value"},
        {"include_sub_issues": "true"},
        {"bucket": 123},
        None,
        "not-a-dict",
    ):
        assert (
            session_client.patch(
                f"{widgets_url}{widget_id}/",
                {"config": {"filters": invalid_filters}},
                format="json",
            ).status_code
            == 400
        )
        assert (
            session_client.post(
                widgets_url,
                {**payload, "config": {"filters": invalid_filters}},
                format="json",
            ).status_code
            == 400
        )
    assert session_client.delete(f"{widgets_url}{widget_id}/").status_code == 204

    assert session_client.post(widgets_url, {**payload, "type": "arbitrary_sql"}, format="json").status_code == 400
    assert session_client.post(widgets_url, {**payload, "config_version": 2}, format="json").status_code == 400
    assert (
        session_client.post(
            widgets_url,
            {**payload, "layout": {"x": 10, "y": 0, "w": 6, "h": 2}},
            format="json",
        ).status_code
        == 400
    )
    assert session_client.post(
        widgets_url,
        {**payload, "type": "breakdown", "config": {"dimension": "raw_query"}},
        format="json",
    ).status_code == 400


def test_dashboard_data_rejects_malformed_filter_values(session_client, dashboard_url):
    dashboard = session_client.post(dashboard_url, {"name": "Validation"}, format="json").data
    data_url = f"{dashboard_url}{dashboard['id']}/data/"
    for filters in (
        {"bucket": []},
        {"priority": {"$gt": "low"}},
        {"workspace_slug": ["acme"]},
        {"project_id": "not-a-uuid"},
    ):
        response = session_client.post(data_url, {"filters": filters}, format="json")
        assert response.status_code == 400


def test_widget_data_uses_each_widget_filter_and_breakdown_dimension(session_client, dashboard_url):
    dashboard = session_client.post(dashboard_url, {"name": "Widget config"}, format="json").data
    widgets_url = f"{dashboard_url}{dashboard['id']}/widgets/"
    for widget_type, config in (
        ("breakdown", {"dimension": "priority"}),
        ("filter_results", {"filters": {"bucket": "overdue"}}),
    ):
        response = session_client.post(
            widgets_url,
            {
                "type": widget_type,
                "config_version": 1,
                "config": config,
                "layout": {"x": 0, "y": 0, "w": 6, "h": 3},
            },
            format="json",
        )
        assert response.status_code == 201
    data = session_client.post(f"{dashboard_url}{dashboard['id']}/data/", {"filters": {}}, format="json")
    assert data.status_code == 200
    assert len(data.data["widgets"]) == 2
    assert all("data" in value for value in data.data["widgets"].values())
