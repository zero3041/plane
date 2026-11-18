# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from datetime import timedelta
from uuid import UUID

from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from rest_framework.exceptions import ParseError

from plane.app.views.user.issues import OPEN_GROUPS, UserDashboardIssuesEndpoint
from plane.db.models import IssueAssignee, StateGroup


ALLOWED_DASHBOARD_FILTERS = {
    "bucket",
    "workspace_slug",
    "project_id",
    "state_id",
    "priority",
    "assignee_id",
    "due_range",
    "include_sub_issues",
}

ALLOWED_DASHBOARD_BUCKETS = {
    "",
    "all",
    "all_items",
    "all_open",
    "today",
    "overdue",
    "in_progress",
    "blocked_or_paused",
    "high_priority",
    "upcoming",
    "completed",
    "cancelled",
}

ALLOWED_DUE_RANGES = {"", "all", "today", "overdue", "next_7", "next_30", "no_due"}
ALLOWED_PRIORITIES = (None, "", "urgent", "high", "medium", "low", "none")


def validate_dashboard_filters(raw_filters):
    """Validate and normalize a dashboard or widget filter mapping."""
    if not isinstance(raw_filters, dict):
        raise ParseError("Filters must be an object.")
    filters = dict(raw_filters)
    if set(filters) - ALLOWED_DASHBOARD_FILTERS:
        raise ParseError("Unknown dashboard filters.")

    workspace_slug = filters.get("workspace_slug")
    if workspace_slug is not None:
        if not isinstance(workspace_slug, str):
            raise ParseError("Invalid workspace slug.")
        if workspace_slug and (
            len(workspace_slug) > 48 or not workspace_slug.replace("-", "").replace("_", "").isalnum()
        ):
            raise ParseError("Invalid workspace slug.")

    for field in ("project_id", "state_id"):
        value = filters.get(field)
        if value is not None:
            if not isinstance(value, str):
                raise ParseError(f"Invalid {field}.")
            if value:
                try:
                    filters[field] = str(UUID(value))
                except (TypeError, ValueError, AttributeError) as error:
                    raise ParseError(f"Invalid {field}.") from error

    priority = filters.get("priority")
    if priority is not None and not isinstance(priority, str):
        raise ParseError("Invalid priority.")
    if priority not in ALLOWED_PRIORITIES:
        raise ParseError("Invalid priority.")

    include_sub_issues = filters.get("include_sub_issues")
    if include_sub_issues is not None and not isinstance(include_sub_issues, bool):
        raise ParseError("include_sub_issues must be a boolean.")

    due_range = filters.get("due_range")
    if due_range is None:
        due_range = "all"
    if not isinstance(due_range, str) or due_range not in ALLOWED_DUE_RANGES:
        raise ParseError("Invalid due date range.")
    filters["due_range"] = due_range or "all"

    assignee_id = filters.get("assignee_id")
    if assignee_id is not None:
        if not isinstance(assignee_id, str):
            raise ParseError("Invalid assignee_id.")
        if assignee_id and assignee_id != "unassigned":
            try:
                filters["assignee_id"] = str(UUID(assignee_id))
            except (TypeError, ValueError, AttributeError) as error:
                raise ParseError("Invalid assignee_id.") from error

    bucket = filters.get("bucket")
    if bucket is None:
        bucket = ""
    if not isinstance(bucket, str) or bucket not in ALLOWED_DASHBOARD_BUCKETS:
        raise ParseError("Invalid dashboard bucket.")
    filters["bucket"] = bucket
    return filters


def get_dashboard_issues(user, raw_filters):
    """Apply dashboard filters to the current viewer's authorized issues."""
    filters = validate_dashboard_filters(raw_filters)
    workspace_slug = filters.get("workspace_slug")
    priority = filters.get("priority")
    include_sub_issues = filters.get("include_sub_issues")

    issues = UserDashboardIssuesEndpoint()._get_authorized_issues(user)
    if workspace_slug:
        issues = issues.filter(workspace__slug=workspace_slug)
    if filters.get("project_id"):
        issues = issues.filter(project_id=filters["project_id"])
    if filters.get("state_id"):
        issues = issues.filter(state_id=filters["state_id"])
    if priority:
        issues = issues.filter(priority=priority)
    if include_sub_issues is False:
        issues = issues.filter(parent__isnull=True)

    today = timezone.localdate()
    due_range = filters["due_range"]
    if due_range == "overdue":
        issues = issues.filter(target_date__lt=today, state__group__in=OPEN_GROUPS)
    elif due_range == "today":
        issues = issues.filter(target_date=today)
    elif due_range == "next_7":
        issues = issues.filter(target_date__gte=today, target_date__lte=today + timedelta(days=7))
    elif due_range == "next_30":
        issues = issues.filter(target_date__gte=today, target_date__lte=today + timedelta(days=30))
    elif due_range == "no_due":
        issues = issues.filter(target_date__isnull=True)

    assignee_id = filters.get("assignee_id")
    if assignee_id == "unassigned":
        active_assignee = IssueAssignee.objects.filter(issue_id=OuterRef("pk"), deleted_at__isnull=True)
        issues = issues.filter(~Exists(active_assignee))
    elif assignee_id:
        issues = issues.filter(
            Exists(
                IssueAssignee.objects.filter(
                    issue_id=OuterRef("pk"), assignee_id=assignee_id, deleted_at__isnull=True
                )
            )
        )

    bucket = filters["bucket"]
    bucket_filters = {
        "": Q(),
        "all_items": Q(),
        "all": Q(state__group__in=OPEN_GROUPS),
        "all_open": Q(state__group__in=OPEN_GROUPS),
        "today": Q(target_date=today, state__group__in=OPEN_GROUPS),
        "overdue": Q(target_date__lt=today, state__group__in=OPEN_GROUPS),
        "in_progress": Q(state__group=StateGroup.STARTED.value),
        "blocked_or_paused": Q(state__group__in=OPEN_GROUPS, state__attention_kind__in=["blocked", "paused"]),
        "high_priority": Q(state__group__in=OPEN_GROUPS, priority__in=["high", "urgent"]),
        "upcoming": Q(state__group__in=OPEN_GROUPS, target_date__gte=today, target_date__lte=today + timedelta(days=3)),
        "completed": Q(state__group=StateGroup.COMPLETED.value),
        "cancelled": Q(state__group=StateGroup.CANCELLED.value),
    }
    return issues.filter(bucket_filters[bucket]).distinct()
