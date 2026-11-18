# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Single source of truth for dashboard metric definitions and drill-down params."""

from datetime import timedelta

from django.db.models import Exists, OuterRef, Q

from plane.app.views.user.issues import DUE_SOON_DAYS, OPEN_GROUPS
from plane.db.models import IssueAssignee, StateGroup

# Personal-dashboard due_range value that matches the DUE_SOON_DAYS window.
DUE_SOON_DUE_RANGE = "next_7"
OVERDUE_DEFINITION = "target_date < today and state open"

KPI_DRILLDOWN = {
    "open": {"bucket": "all_open"},
    "overdue": {"bucket": "overdue"},
    "completed": {"bucket": "completed"},
    "due_soon": {"bucket": "all_open", "due_range": DUE_SOON_DUE_RANGE},
    "unassigned_open": {"bucket": "all_open", "assignee_id": "unassigned"},
    "total": {"bucket": "all"},
}
UNASSIGNED_OPEN_DRILLDOWN = KPI_DRILLDOWN["unassigned_open"]


def metric_definitions():
    return {
        "due_soon_days": DUE_SOON_DAYS,
        "open_groups": list(OPEN_GROUPS),
        "overdue": OVERDUE_DEFINITION,
    }


def due_soon_end(today):
    return today + timedelta(days=DUE_SOON_DAYS)


def open_q():
    return Q(state__group__in=OPEN_GROUPS)


def completed_q():
    return Q(state__group=StateGroup.COMPLETED.value)


def overdue_q(today):
    return open_q() & Q(target_date__lt=today)


def due_soon_q(today):
    return open_q() & Q(target_date__gte=today, target_date__lte=due_soon_end(today))


def overdue_or_due_soon_q(today):
    return open_q() & Q(target_date__lte=due_soon_end(today))


def unassigned_q():
    return ~Exists(IssueAssignee.objects.filter(issue_id=OuterRef("pk"), deleted_at__isnull=True))


def kpi_overview(issues, today):
    open_issues = issues.filter(open_q())
    return {
        "overview": {
            "total": issues.count(),
            "open": open_issues.count(),
            "completed": issues.filter(completed_q()).count(),
            "overdue": issues.filter(overdue_q(today)).count(),
            "due_soon": issues.filter(due_soon_q(today)).count(),
            "unassigned_open": open_issues.filter(unassigned_q()).count(),
        },
        "drilldown": {key: dict(value) for key, value in KPI_DRILLDOWN.items()},
    }
