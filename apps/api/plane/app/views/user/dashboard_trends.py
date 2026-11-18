# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Release C trend widgets. Every metric is aggregated in the database from the
viewer-scoped issue queryset passed in by the data endpoint."""

from datetime import datetime, time, timedelta

from django.db.models import Aggregate, Avg, Count, DurationField, ExpressionWrapper, F, FloatField, Func, Q
from django.db.models.functions import TruncDay, TruncMonth, TruncWeek
from django.utils import timezone
from rest_framework.exceptions import ParseError

from plane.app.serializers.dashboard import (
    DEFAULT_TREND_PERIOD,
    DEFAULT_TREND_RANGE_DAYS,
    is_valid_trend_period,
    is_valid_trend_range_days,
)
from plane.app.views.user.dashboard_metrics import completed_q, open_q
from plane.db.models import Issue

SECONDS_PER_DAY = 86400
STAT_DECIMALS = 2
INVALID_WIDGET_CONFIG = "invalid_widget_config"
CREATED_DRILLDOWN = {"bucket": "all_items"}
COMPLETED_DRILLDOWN = {"bucket": "completed"}
# The personal dashboard list has no created-date filter, so aging buckets drill
# into all open work items with the same dashboard filters.
OPEN_DRILLDOWN = {"bucket": "all_open"}
AGING_BUCKETS = (
    ("0_7", "0-7", 0, 7),
    ("8_14", "8-14", 8, 14),
    ("15_30", "15-30", 15, 30),
    ("30_plus", "30+", 31, None),
)
TRUNC_FUNCTIONS = {"day": TruncDay, "week": TruncWeek, "month": TruncMonth}
# History notes are stable codes; the frontend translates them.
NOTE_NO_COMPLETION_HISTORY = "insufficient_history"
NOTE_MISSING_COMPLETED_AT = "no_completed_at"
NOTE_NO_COMPLETED_IN_RANGE = "no_completed_in_range"


class EpochSeconds(Func):
    template = "EXTRACT(EPOCH FROM %(expressions)s)"
    output_field = FloatField()


class PercentileCont(Aggregate):
    function = "percentile_cont"
    template = "%(function)s(%(fraction)s) WITHIN GROUP (ORDER BY %(expressions)s)"
    output_field = FloatField()

    def __init__(self, expression, fraction, **extra):
        if not 0 <= fraction <= 1:
            raise ValueError("Percentile fraction must be between 0 and 1.")
        super().__init__(expression, fraction=float(fraction), **extra)


def _day_start(day):
    return timezone.make_aware(datetime.combine(day, time.min))


def _window_start(today, range_days):
    return today - timedelta(days=range_days - 1)


def _range_days(config):
    value = config.get("range_days", DEFAULT_TREND_RANGE_DAYS)
    if not is_valid_trend_range_days(value):
        raise ParseError(INVALID_WIDGET_CONFIG)
    return value


def _period(config):
    value = config.get("period", DEFAULT_TREND_PERIOD)
    if not is_valid_trend_period(value):
        raise ParseError(INVALID_WIDGET_CONFIG)
    return value


def _scoped(issues):
    """Flatten the (possibly DISTINCT) filtered queryset so aggregates never double count."""
    return Issue.objects.filter(pk__in=issues.values("pk"))


def _period_start(day, period):
    if period == "week":
        return day - timedelta(days=day.weekday())
    if period == "month":
        return day.replace(day=1)
    return day


def _next_period(day, period):
    if period == "week":
        return day + timedelta(days=7)
    if period == "month":
        return (day.replace(day=28) + timedelta(days=4)).replace(day=1)
    return day + timedelta(days=1)


def _period_starts(first_day, last_day, period):
    current, starts = _period_start(first_day, period), []
    while current <= last_day:
        starts.append(current)
        current = _next_period(current, period)
    return starts


def _as_local_date(value):
    if isinstance(value, datetime):
        return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()
    return value


def _counts_by_period(queryset, field, period):
    trunc = TRUNC_FUNCTIONS[period](field)
    rows = queryset.annotate(period_start=trunc).values("period_start").annotate(count=Count("pk"))
    return {_as_local_date(row["period_start"]): row["count"] for row in rows}


def _missing_completion_note(issues):
    if issues.filter(completed_q(), completed_at__isnull=True).exists():
        return NOTE_MISSING_COMPLETED_AT
    if not issues.filter(completed_at__isnull=False).exists():
        return NOTE_NO_COMPLETION_HISTORY
    return None


def created_vs_resolved(issues, config, today):
    period, range_days = _period(config), _range_days(config)
    first_day = _window_start(today, range_days)
    since = _day_start(first_day)
    scoped = _scoped(issues)
    created = _counts_by_period(scoped.filter(created_at__gte=since), "created_at", period)
    resolved = _counts_by_period(scoped.filter(completed_q(), completed_at__gte=since), "completed_at", period)
    buckets = [
        {"start": start.isoformat(), "created": created.get(start, 0), "resolved": resolved.get(start, 0)}
        for start in _period_starts(first_day, today, period)
    ]
    return {
        "period": period,
        "range_days": range_days,
        "range_start": first_day.isoformat(),
        "buckets": buckets,
        "totals": {"created": sum(created.values()), "resolved": sum(resolved.values())},
        "drilldown": {"created": dict(CREATED_DRILLDOWN), "resolved": dict(COMPLETED_DRILLDOWN)},
        "history_note": _missing_completion_note(scoped),
    }


def _age_condition(today, min_days, max_days):
    condition = Q(created_at__lt=_day_start(today - timedelta(days=min_days - 1))) if min_days else Q()
    if max_days is not None:
        condition &= Q(created_at__gte=_day_start(today - timedelta(days=max_days)))
    return condition


def backlog_aging(issues, today):
    open_issues = _scoped(issues).filter(open_q())
    counts = open_issues.aggregate(
        **{key: Count("pk", filter=_age_condition(today, low, high)) for key, _, low, high in AGING_BUCKETS}
    )
    return {
        "buckets": [
            {"key": key, "label": label, "count": counts[key], "drilldown": dict(OPEN_DRILLDOWN)}
            for key, label, _, _ in AGING_BUCKETS
        ],
        "total": sum(counts.values()),
        "drilldown": dict(OPEN_DRILLDOWN),
    }


def _days(seconds):
    return None if seconds is None else round(seconds / SECONDS_PER_DAY, STAT_DECIMALS)


def resolution_time(issues, config, today):
    range_days = _range_days(config)
    scoped = _scoped(issues)
    since = _day_start(_window_start(today, range_days))
    resolved = scoped.filter(completed_q(), Q(completed_at__gte=since), Q(completed_at__gte=F("created_at")))
    duration = EpochSeconds(ExpressionWrapper(F("completed_at") - F("created_at"), output_field=DurationField()))
    stats = resolved.aggregate(
        count=Count("pk"),
        average=Avg(duration),
        median=PercentileCont(duration, 0.5),
        p85=PercentileCont(duration, 0.85),
    )
    note = _missing_completion_note(scoped)
    if not stats["count"] and note is None:
        note = NOTE_NO_COMPLETED_IN_RANGE
    return {
        "range_days": range_days,
        "count": stats["count"],
        "average_days": _days(stats["average"]),
        "median_days": _days(stats["median"]),
        "p85_days": _days(stats["p85"]),
        "drilldown": dict(COMPLETED_DRILLDOWN),
        "history_note": note,
    }
