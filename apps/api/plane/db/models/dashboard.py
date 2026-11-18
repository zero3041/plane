# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.conf import settings
from django.db import models, transaction
from django.db.models.functions import Lower

from .base import BaseModel


class Dashboard(BaseModel):
    class RefreshInterval(models.IntegerChoices):
        OFF = 0, "Off"
        FIVE_MINUTES = 300, "5 minutes"
        FIFTEEN_MINUTES = 900, "15 minutes"
        THIRTY_MINUTES = 1800, "30 minutes"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="dashboards")
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")
    layout = models.JSONField(default=dict)
    is_default = models.BooleanField(default=False)
    is_favorite = models.BooleanField(default=False)
    refresh_interval = models.PositiveIntegerField(choices=RefreshInterval.choices, default=RefreshInterval.OFF)

    class Meta:
        db_table = "dashboards"
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                Lower("name"),
                "owner",
                condition=models.Q(deleted_at__isnull=True),
                name="dashboard_owner_name_ci_live_uniq",
            ),
            models.UniqueConstraint(
                fields=("owner",),
                condition=models.Q(is_default=True, deleted_at__isnull=True),
                name="dashboard_single_default_per_owner",
            ),
        ]

    def save(self, *args, **kwargs):
        with transaction.atomic():
            if self.is_default:
                Dashboard.objects.filter(owner=self.owner, is_default=True, deleted_at__isnull=True).exclude(
                    pk=self.pk
                ).update(is_default=False)
            return super().save(*args, **kwargs)


class DashboardWidget(BaseModel):
    class WidgetType(models.TextChoices):
        KPI_OVERVIEW = "kpi_overview", "KPI overview"
        FILTER_RESULTS = "filter_results", "Filter results"
        BREAKDOWN = "breakdown", "Breakdown"
        ASSIGNEE_WORKLOAD = "assignee_workload", "Assignee workload"
        OVERDUE_UPCOMING = "overdue_upcoming", "Overdue and upcoming"
        CREATED_VS_RESOLVED = "created_vs_resolved", "Created vs resolved"
        BACKLOG_AGING = "backlog_aging", "Backlog aging"
        RESOLUTION_TIME = "resolution_time", "Resolution time"

    dashboard = models.ForeignKey(Dashboard, on_delete=models.CASCADE, related_name="widgets")
    type = models.CharField(max_length=40, choices=WidgetType.choices)
    config_version = models.PositiveSmallIntegerField(default=1)
    config = models.JSONField(default=dict)
    layout = models.JSONField(default=dict)

    class Meta:
        db_table = "dashboard_widgets"
        ordering = ("created_at",)
        indexes = [
            models.Index(fields=["dashboard", "deleted_at"]),
        ]


class DashboardShare(BaseModel):
    class Role(models.TextChoices):
        VIEWER = "viewer", "Viewer"
        EDITOR = "editor", "Editor"

    dashboard = models.ForeignKey(Dashboard, on_delete=models.CASCADE, related_name="shares")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="dashboard_shares",
    )
    workspace = models.ForeignKey(
        "db.Workspace",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="dashboard_shares",
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.VIEWER)

    class Meta:
        db_table = "dashboard_shares"
        ordering = ("created_at",)
        indexes = [
            models.Index(fields=["user", "deleted_at"]),
            models.Index(fields=["workspace", "deleted_at"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(user__isnull=False, workspace__isnull=True)
                    | models.Q(user__isnull=True, workspace__isnull=False)
                ),
                name="dashboard_share_exactly_one_target",
            ),
            models.UniqueConstraint(
                fields=("dashboard", "user"),
                condition=models.Q(deleted_at__isnull=True, user__isnull=False),
                name="dashboard_share_user_live_uniq",
            ),
            models.UniqueConstraint(
                fields=("dashboard", "workspace"),
                condition=models.Q(deleted_at__isnull=True, workspace__isnull=False),
                name="dashboard_share_workspace_live_uniq",
            ),
        ]
