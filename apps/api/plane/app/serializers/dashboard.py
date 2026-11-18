# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import UUID

from rest_framework import serializers
from rest_framework.exceptions import ParseError

from plane.app.views.user.dashboard_filters import validate_dashboard_filters
from plane.db.models import Dashboard, DashboardShare, DashboardWidget

from .base import BaseSerializer

TREND_PERIODS = ("day", "week", "month")
DEFAULT_TREND_PERIOD = "week"
TREND_RANGE_DAYS_MIN = 7
TREND_RANGE_DAYS_MAX = 365
DEFAULT_TREND_RANGE_DAYS = 90
PERIOD_WIDGET_TYPES = {DashboardWidget.WidgetType.CREATED_VS_RESOLVED}
RANGE_WIDGET_TYPES = {DashboardWidget.WidgetType.CREATED_VS_RESOLVED, DashboardWidget.WidgetType.RESOLUTION_TIME}
OWNER_ROLE = "owner"
OWNER_ONLY_FIELDS = ("is_default", "is_favorite")


def is_valid_trend_period(value):
    return isinstance(value, str) and value in TREND_PERIODS


def is_valid_trend_range_days(value):
    return (
        isinstance(value, int) and not isinstance(value, bool) and TREND_RANGE_DAYS_MIN <= value <= TREND_RANGE_DAYS_MAX
    )


def trend_config_errors(widget_type, config):
    """Return field errors for trend widget config (empty dict when valid)."""
    errors = {}
    if widget_type in PERIOD_WIDGET_TYPES and "period" in config and not is_valid_trend_period(config["period"]):
        errors["period"] = f"Period must be one of: {', '.join(TREND_PERIODS)}."
    if (
        widget_type in RANGE_WIDGET_TYPES
        and "range_days" in config
        and not is_valid_trend_range_days(config["range_days"])
    ):
        errors["range_days"] = (
            f"range_days must be an integer between {TREND_RANGE_DAYS_MIN} and {TREND_RANGE_DAYS_MAX}."
        )
    return errors


class DashboardSerializer(BaseSerializer):
    owner = serializers.PrimaryKeyRelatedField(read_only=True)
    refresh_interval = serializers.ChoiceField(choices=Dashboard.RefreshInterval.choices, required=False)
    access_role = serializers.SerializerMethodField()
    owner_display_name = serializers.CharField(source="owner.display_name", read_only=True)

    class Meta:
        model = Dashboard
        fields = [
            "id",
            "owner",
            "owner_display_name",
            "access_role",
            "name",
            "description",
            "layout",
            "is_default",
            "is_favorite",
            "refresh_interval",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "owner", "created_at", "updated_at"]

    @staticmethod
    def get_access_role(obj):
        # Annotated by accessible_dashboards(); freshly created dashboards belong to the requester.
        return getattr(obj, "access_role", OWNER_ROLE)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data["access_role"] != OWNER_ROLE:
            # Default/favorite flags are per-owner preferences and never leak to shared viewers.
            for field in OWNER_ONLY_FIELDS:
                data[field] = False
        return data

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("A dashboard needs a name.")
        owner = self.instance.owner if self.instance else self.context["request"].user
        existing = Dashboard.objects.filter(owner=owner, name__iexact=name)
        if self.instance:
            existing = existing.exclude(pk=self.instance.pk)
        if existing.exists():
            raise serializers.ValidationError("A dashboard with this name already exists.")
        return name

    def validate_layout(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Layout must be a JSON object.")
        return value


class DashboardWidgetSerializer(BaseSerializer):
    type = serializers.ChoiceField(choices=DashboardWidget.WidgetType.choices)
    config_version = serializers.IntegerField(min_value=1, max_value=100)
    config = serializers.JSONField()
    layout = serializers.JSONField()

    class Meta:
        model = DashboardWidget
        fields = ["id", "dashboard", "type", "config_version", "config", "layout", "created_at", "updated_at"]
        read_only_fields = ["id", "dashboard", "created_at", "updated_at"]

    def validate(self, attrs):
        widget_type = attrs.get("type", getattr(self.instance, "type", None))
        version = attrs.get("config_version", getattr(self.instance, "config_version", 1))
        config = attrs.get("config", getattr(self.instance, "config", {}))
        if version != 1:
            raise serializers.ValidationError({"config_version": "Unsupported widget configuration version."})
        if not isinstance(config, dict):
            raise serializers.ValidationError({"config": "Config must be a JSON object."})
        dimension = config.get("dimension", "state")
        if widget_type == DashboardWidget.WidgetType.BREAKDOWN and (
            not isinstance(dimension, str) or dimension not in {"state", "priority", "assignee"}
        ):
            raise serializers.ValidationError({"config": {"dimension": "Invalid breakdown dimension."}})
        trend_errors = trend_config_errors(widget_type, config)
        if trend_errors:
            raise serializers.ValidationError({"config": trend_errors})
        if "filters" in config:
            try:
                validate_dashboard_filters(config["filters"])
            except ParseError as error:
                raise serializers.ValidationError({"config": {"filters": str(error.detail)}}) from error
        if "config" in attrs:
            return {**attrs, "config": self._normalize_saved_view_id(config)}
        return attrs

    @staticmethod
    def _normalize_saved_view_id(config):
        saved_view_id = config.get("saved_view_id")
        if saved_view_id in (None, ""):
            return config
        try:
            return {**config, "saved_view_id": str(UUID(saved_view_id))}
        except (TypeError, ValueError, AttributeError) as error:
            raise serializers.ValidationError({"config": {"saved_view_id": "Invalid saved view id."}}) from error

    def validate_config(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Config must be a JSON object.")
        return value

    def validate_layout(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Layout must be a JSON object.")
        required = {"x", "y", "w", "h"}
        if not required.issubset(value) or any(
            not isinstance(value[key], int) or isinstance(value[key], bool) or value[key] < 0 for key in required
        ):
            raise serializers.ValidationError("Layout must include non-negative integer x, y, w and h.")
        if value["w"] < 1 or value["w"] > 12 or value["h"] < 1 or value["h"] > 100:
            raise serializers.ValidationError("Widget dimensions are outside the supported range.")
        if value["x"] + value["w"] > 12:
            raise serializers.ValidationError("Widget must fit within the 12-column dashboard grid.")
        return value


class DashboardShareSerializer(BaseSerializer):
    user_display_name = serializers.CharField(source="user.display_name", read_only=True, default=None)
    workspace_name = serializers.CharField(source="workspace.name", read_only=True, default=None)
    workspace_slug = serializers.CharField(source="workspace.slug", read_only=True, default=None)

    class Meta:
        model = DashboardShare
        fields = [
            "id",
            "dashboard",
            "user_id",
            "user_display_name",
            "workspace_id",
            "workspace_name",
            "workspace_slug",
            "role",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class DashboardShareCreateSerializer(serializers.Serializer):
    user_id = serializers.UUIDField(required=False, allow_null=True)
    workspace_id = serializers.UUIDField(required=False, allow_null=True)
    role = serializers.ChoiceField(choices=DashboardShare.Role.choices, default=DashboardShare.Role.VIEWER)

    def validate(self, attrs):
        has_user = attrs.get("user_id") is not None
        has_workspace = attrs.get("workspace_id") is not None
        if has_user == has_workspace:
            raise serializers.ValidationError("Provide exactly one of user_id or workspace_id.")
        return attrs
