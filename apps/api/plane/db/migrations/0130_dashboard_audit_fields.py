# Aligns Dashboard/DashboardWidget audit fields with BaseModel (drift from 0128).

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def _audit_field_operations(model_name):
    return [
        migrations.AlterField(
            model_name=model_name,
            name="created_at",
            field=models.DateTimeField(auto_now_add=True, verbose_name="Created At"),
        ),
        migrations.AlterField(
            model_name=model_name,
            name="created_by",
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="%(class)s_created_by",
                to=settings.AUTH_USER_MODEL,
                verbose_name="Created By",
            ),
        ),
        migrations.AlterField(
            model_name=model_name,
            name="deleted_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="Deleted At"),
        ),
        migrations.AlterField(
            model_name=model_name,
            name="updated_at",
            field=models.DateTimeField(auto_now=True, verbose_name="Last Modified At"),
        ),
        migrations.AlterField(
            model_name=model_name,
            name="updated_by",
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="%(class)s_updated_by",
                to=settings.AUTH_USER_MODEL,
                verbose_name="Last Modified By",
            ),
        ),
    ]


class Migration(migrations.Migration):
    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("db", "0129_dashboard_refresh_interval"),
    ]

    operations = [
        *_audit_field_operations("dashboard"),
        *_audit_field_operations("dashboardwidget"),
    ]
