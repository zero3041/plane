# Release C: trend widget types (choices-only change, no schema change).

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("db", "0130_dashboard_audit_fields"),
    ]

    operations = [
        migrations.AlterField(
            model_name="dashboardwidget",
            name="type",
            field=models.CharField(
                choices=[
                    ("kpi_overview", "KPI overview"),
                    ("filter_results", "Filter results"),
                    ("breakdown", "Breakdown"),
                    ("assignee_workload", "Assignee workload"),
                    ("overdue_upcoming", "Overdue and upcoming"),
                    ("created_vs_resolved", "Created vs resolved"),
                    ("backlog_aging", "Backlog aging"),
                    ("resolution_time", "Resolution time"),
                ],
                max_length=40,
            ),
        ),
    ]
