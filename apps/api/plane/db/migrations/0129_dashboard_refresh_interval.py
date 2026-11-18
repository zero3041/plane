# Generated for Release B dashboard auto-refresh.

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("db", "0128_dashboard_models"),
    ]

    operations = [
        migrations.AddField(
            model_name="dashboard",
            name="refresh_interval",
            field=models.PositiveIntegerField(
                choices=[(0, "Off"), (300, "5 minutes"), (900, "15 minutes"), (1800, "30 minutes")],
                default=0,
            ),
        ),
    ]
