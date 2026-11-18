# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Dashboard access resolution: owner, user shares and workspace shares."""

from django.db.models import Case, CharField, Exists, OuterRef, Q, Value, When
from django.http import Http404
from rest_framework.exceptions import PermissionDenied

from plane.db.models import Dashboard, DashboardShare, WorkspaceMember

ROLE_OWNER = "owner"
ROLE_EDITOR = DashboardShare.Role.EDITOR.value
ROLE_VIEWER = DashboardShare.Role.VIEWER.value
ROLE_RANK = {ROLE_VIEWER: 1, ROLE_EDITOR: 2, ROLE_OWNER: 3}


def active_workspace_ids(user):
    """Workspaces where the user is an active, non-deleted member."""
    return WorkspaceMember.objects.filter(
        member=user, is_active=True, deleted_at__isnull=True, workspace__deleted_at__isnull=True
    ).values("workspace_id")


def live_shares_for(user):
    """Live shares granting the user access, directly or via an active workspace membership."""
    return DashboardShare.objects.filter(deleted_at__isnull=True).filter(
        Q(user=user) | Q(workspace_id__in=active_workspace_ids(user))
    )


def accessible_dashboards(user):
    """Owned and shared live dashboards annotated with the viewer's access_role."""
    shares = live_shares_for(user).filter(dashboard_id=OuterRef("pk"))
    return (
        Dashboard.objects.filter(deleted_at__isnull=True)
        .filter(Q(owner=user) | Exists(shares))
        .annotate(
            access_role=Case(
                When(owner=user, then=Value(ROLE_OWNER)),
                When(Exists(shares.filter(role=ROLE_EDITOR)), then=Value(ROLE_EDITOR)),
                default=Value(ROLE_VIEWER),
                output_field=CharField(),
            )
        )
        .select_related("owner")
    )


def get_dashboard_for(user, pk, required_role=ROLE_VIEWER):
    """Return the dashboard if the user can see it (404 otherwise) and holds required_role (403 otherwise)."""
    dashboard = accessible_dashboards(user).filter(pk=pk).first()
    if dashboard is None:
        raise Http404("Dashboard not found.")
    if ROLE_RANK[dashboard.access_role] < ROLE_RANK[required_role]:
        raise PermissionDenied("You do not have permission to perform this action on this dashboard.")
    return dashboard
