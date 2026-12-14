from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("db", "0136_approval_instance_custom_stages")]

    operations = [
        migrations.AddField(
            model_name="approvalauditlog",
            name="purged_instance_id",
            field=models.UUIDField(db_index=True, editable=False, null=True),
        ),
        migrations.AlterField(
            model_name="approvalauditlog",
            name="instance",
            field=models.ForeignKey(
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="audit_logs",
                to="db.approvalinstance",
            ),
        ),
        migrations.AddConstraint(
            model_name="approvalauditlog",
            constraint=models.CheckConstraint(
                condition=(
                    models.Q(instance__isnull=False, purged_instance_id__isnull=True)
                    | models.Q(instance__isnull=True, purged_instance_id__isnull=False)
                ),
                name="approval_audit_instance_reference",
            ),
        ),
    ]
