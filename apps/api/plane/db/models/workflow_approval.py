# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.conf import settings
from django.db import models
from django.utils import timezone

from .base import BaseModel


class WorkflowEntityScope(models.TextChoices):
    ISSUE = "ISSUE", "Issue"
    PAGE = "PAGE", "Page"
    DNTT = "DNTT", "DNTT"
    STANDALONE = "STANDALONE", "Standalone"


class ApprovalInstanceStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PENDING = "PENDING", "Pending"
    CLARIFICATION_NEEDED = "CLARIFICATION_NEEDED", "Clarification Needed"
    CHANGES_REQUESTED = "CHANGES_REQUESTED", "Changes Requested"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"


class ApprovalStageStatus(models.TextChoices):
    UPCOMING = "UPCOMING", "Upcoming"
    ACTIVE = "ACTIVE", "Active"
    COMPLETED = "COMPLETED", "Completed"
    RETURNED = "RETURNED", "Returned"
    SKIPPED = "SKIPPED", "Skipped"
    REJECTED = "REJECTED", "Rejected"


class ApprovalStepActionType(models.TextChoices):
    REVIEW_INITIAL = "REVIEW_INITIAL", "Review Initial"
    CO_SIGN_ADVISORY = "CO_SIGN_ADVISORY", "Co-Sign Advisory"
    FINAL_APPROVE = "FINAL_APPROVE", "Final Approve"
    CLERICAL_SEAL = "CLERICAL_SEAL", "Clerical Seal"


class ApprovalQuorumMode(models.TextChoices):
    ALL = "ALL", "All"
    ANY_ONE = "ANY_ONE", "Any One"
    COUNT = "COUNT", "Count"
    MAJORITY = "MAJORITY", "Majority"


class ApprovalSigningLevel(models.TextChoices):
    L1_INTERNAL = "L1_INTERNAL", "L1 Internal"
    L2_PDF_STAMP = "L2_PDF_STAMP", "L2 PDF Stamp"
    L3_CA_DIGITAL = "L3_CA_DIGITAL", "L3 CA Digital"


class ApprovalResolverType(models.TextChoices):
    DIRECT_MANAGER = "DIRECT_MANAGER", "Direct Manager"
    ORIGIN_WORKSPACE_ADMIN = "ORIGIN_WORKSPACE_ADMIN", "Origin Workspace Admin"
    TARGET_WORKSPACE_ADMIN = "TARGET_WORKSPACE_ADMIN", "Target Workspace Admin"
    TARGET_WORKSPACE_MEMBER = "TARGET_WORKSPACE_MEMBER", "Target Workspace Member"
    PROJECT_LEAD = "PROJECT_LEAD", "Project Lead"
    EXPLICIT_USERS = "EXPLICIT_USERS", "Explicit Users"


class ApprovalTaskRole(models.TextChoices):
    PRIMARY = "PRIMARY", "Primary"
    DELEGATE = "DELEGATE", "Delegate"
    CONSULTANT = "CONSULTANT", "Consultant"


class ApprovalDecision(models.TextChoices):
    PENDING = "PENDING", "Pending"
    INITIALED = "INITIALED", "Initialed"
    APPROVED = "APPROVED", "Approved"
    ADVISORY_NOTED = "ADVISORY_NOTED", "Advisory Noted"
    CHANGES_REQUESTED = "CHANGES_REQUESTED", "Changes Requested"
    RETURNED_PREV_STEP = "RETURNED_PREV_STEP", "Returned Prev Step"
    REJECTED = "REJECTED", "Rejected"
    SUPERSEDED = "SUPERSEDED", "Superseded"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"


class StepUpAuthMethod(models.TextChoices):
    NONE = "NONE", "None"
    PASSWORD = "PASSWORD", "Password"
    PIN = "PIN", "PIN"
    TOTP = "TOTP", "TOTP"
    SMARTCA = "SMARTCA", "VNPT SmartCA"
    MYSIGN = "MYSIGN", "Viettel MySign"
    USB_TOKEN = "USB_TOKEN", "USB Token"


class CaProvider(models.TextChoices):
    NONE = "NONE", "None"
    VNPT_SMARTCA = "VNPT_SMARTCA", "VNPT SmartCA"
    VIETTEL_MYSIGN = "VIETTEL_MYSIGN", "Viettel MySign"
    USB_TOKEN = "USB_TOKEN", "USB Token"


class WorkflowTemplate(BaseModel):
    code = models.SlugField(max_length=64, unique=True)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default="")
    entity_scope = models.CharField(
        max_length=32,
        choices=WorkflowEntityScope.choices,
        default=WorkflowEntityScope.ISSUE,
    )
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    latest_version_number = models.PositiveIntegerField(default=1)
    active_version = models.ForeignKey(
        "db.WorkflowTemplateVersion",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="active_for_templates",
    )

    class Meta:
        db_table = "workflow_templates"
        ordering = ("code",)

    def __str__(self):
        return f"{self.code} - {self.name}"


class WorkflowTemplateVersion(BaseModel):
    template = models.ForeignKey(
        "db.WorkflowTemplate",
        on_delete=models.CASCADE,
        related_name="versions",
    )
    version_number = models.PositiveIntegerField()
    stages = models.JSONField(default=list)
    form_schema = models.JSONField(default=list)
    published_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "workflow_template_versions"
        ordering = ("-version_number",)
        constraints = [
            models.UniqueConstraint(
                fields=("template", "version_number"),
                name="workflow_template_version_uniq",
            ),
        ]

    def __str__(self):
        return f"{self.template.code} v{self.version_number}"


class ApprovalInstance(BaseModel):
    reference_code = models.CharField(max_length=32, unique=True, db_index=True)
    document_number = models.CharField(max_length=64, blank=True, default="")
    template = models.ForeignKey(
        "db.WorkflowTemplate",
        on_delete=models.PROTECT,
        related_name="instances",
    )
    template_version = models.ForeignKey(
        "db.WorkflowTemplateVersion",
        on_delete=models.PROTECT,
        related_name="instances",
    )
    entity_scope = models.CharField(
        max_length=32,
        choices=WorkflowEntityScope.choices,
        default=WorkflowEntityScope.ISSUE,
    )
    origin_workspace = models.ForeignKey(
        "db.Workspace",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="origin_approval_instances",
    )
    origin_project = models.ForeignKey(
        "db.Project",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approval_instances",
    )
    issue = models.ForeignKey(
        "db.Issue",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approval_instances",
    )
    page = models.ForeignKey(
        "db.Page",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approval_instances",
    )
    dntt_reference_number = models.CharField(max_length=64, blank=True, default="")
    title = models.CharField(max_length=255)
    summary = models.TextField(blank=True, default="")
    total_amount = models.DecimalField(max_digits=20, decimal_places=0, default=0)
    currency = models.CharField(max_length=8, default="VND")
    require_executive = models.BooleanField(default=False)
    form_data = models.JSONField(default=dict, blank=True)
    custom_stages = models.JSONField(default=list, blank=True)
    node_approver_overrides = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=32,
        choices=ApprovalInstanceStatus.choices,
        default=ApprovalInstanceStatus.DRAFT,
        db_index=True,
    )
    current_round_number = models.PositiveIntegerField(default=0)
    is_data_locked = models.BooleanField(default=False, db_index=True)
    latest_snapshot_sha256 = models.CharField(max_length=64, blank=True, default="")
    verification_token = models.CharField(max_length=64, unique=True, db_index=True)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="submitted_approval_instances",
    )
    idempotency_keys = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "approval_instances"
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("issue", "is_data_locked", "status"), name="approval_inst_issue_lock_idx"),
            models.Index(fields=("submitted_by", "status"), name="approval_inst_submitter_idx"),
        ]

    def is_unsubmitted_draft(self) -> bool:
        return (
            self.status == ApprovalInstanceStatus.DRAFT
            and self.current_round_number == 0
            and not self.is_data_locked
        )

    def __str__(self):
        return f"{self.reference_code} ({self.status})"


class ApprovalViewScope(models.TextChoices):
    INSTANCE = "instance", "Hồ sơ"
    DEPARTMENT = "department", "Phòng ban"
    COMPANY = "company", "Toàn công ty"


class ApprovalViewGrant(BaseModel):
    scope = models.CharField(max_length=10, choices=ApprovalViewScope.choices)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="approval_view_grants")
    workspace = models.ForeignKey(
        "db.Workspace", null=True, blank=True, on_delete=models.CASCADE, related_name="approval_view_grants"
    )
    instance = models.ForeignKey(
        "db.ApprovalInstance", null=True, blank=True, on_delete=models.CASCADE, related_name="view_grants"
    )

    class Meta:
        db_table = "approval_view_grants"
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(scope="instance", instance__isnull=False, workspace__isnull=True)
                    | models.Q(scope="department", instance__isnull=True, workspace__isnull=False)
                    | models.Q(scope="company", instance__isnull=True, workspace__isnull=True)
                ),
                name="approval_view_grant_scope_target",
            ),
            models.UniqueConstraint(
                fields=("user", "instance"),
                condition=models.Q(scope="instance", deleted_at__isnull=True),
                name="approval_view_grant_unique_instance",
            ),
            models.UniqueConstraint(
                fields=("user", "workspace"),
                condition=models.Q(scope="department", deleted_at__isnull=True),
                name="approval_view_grant_unique_department",
            ),
            models.UniqueConstraint(
                fields=("user",),
                condition=models.Q(scope="company", deleted_at__isnull=True),
                name="approval_view_grant_unique_company",
            ),
        ]


class ApprovalRound(BaseModel):
    instance = models.ForeignKey(
        "db.ApprovalInstance",
        on_delete=models.CASCADE,
        related_name="rounds",
    )
    round_number = models.PositiveIntegerField()
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="submitted_approval_rounds",
    )
    submitted_at = models.DateTimeField(default=timezone.now)
    data_snapshot = models.JSONField(default=dict)
    attachments_manifest = models.JSONField(default=list)
    diff_from_previous = models.JSONField(default=list)
    snapshot_sha256 = models.CharField(max_length=64)

    class Meta:
        db_table = "approval_rounds"
        ordering = ("round_number",)
        constraints = [
            models.UniqueConstraint(
                fields=("instance", "round_number"),
                name="approval_round_instance_num_uniq",
            ),
        ]

    def __str__(self):
        return f"{self.instance.reference_code} Round {self.round_number}"


class ApprovalStageInstance(BaseModel):
    round = models.ForeignKey(
        "db.ApprovalRound",
        on_delete=models.CASCADE,
        related_name="stages",
    )
    sequence_order = models.PositiveIntegerField()
    name = models.CharField(max_length=255)
    status = models.CharField(
        max_length=32,
        choices=ApprovalStageStatus.choices,
        default=ApprovalStageStatus.UPCOMING,
    )
    sla_hours = models.PositiveIntegerField(default=24)
    sla_due_at = models.DateTimeField(null=True, blank=True)
    sla_paused_at = models.DateTimeField(null=True, blank=True)
    sla_breached_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "approval_stage_instances"
        ordering = ("sequence_order", "created_at")

    def __str__(self):
        return f"Stage {self.sequence_order}: {self.name} ({self.status})"


class ApprovalNodeInstance(BaseModel):
    stage = models.ForeignKey(
        "db.ApprovalStageInstance",
        on_delete=models.CASCADE,
        related_name="nodes",
    )
    node_key = models.CharField(max_length=64)
    node_name = models.CharField(max_length=255)
    department_workspace = models.ForeignKey(
        "db.Workspace",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approval_node_instances",
    )
    department_label = models.CharField(max_length=120, blank=True, default="")
    action_type = models.CharField(
        max_length=32,
        choices=ApprovalStepActionType.choices,
        default=ApprovalStepActionType.REVIEW_INITIAL,
    )
    quorum_mode = models.CharField(
        max_length=32,
        choices=ApprovalQuorumMode.choices,
        default=ApprovalQuorumMode.ANY_ONE,
    )
    quorum_required = models.PositiveIntegerField(default=1)
    is_advisory_only = models.BooleanField(default=False)
    is_mandatory_veto = models.BooleanField(default=False)
    signing_level = models.CharField(
        max_length=32,
        choices=ApprovalSigningLevel.choices,
        default=ApprovalSigningLevel.L1_INTERNAL,
    )
    status = models.CharField(
        max_length=32,
        choices=ApprovalStageStatus.choices,
        default=ApprovalStageStatus.UPCOMING,
    )

    class Meta:
        db_table = "approval_node_instances"
        ordering = ("created_at", "id")

    def __str__(self):
        return f"{self.node_key} ({self.status})"


class ApprovalTask(BaseModel):
    node = models.ForeignKey(
        "db.ApprovalNodeInstance",
        on_delete=models.CASCADE,
        related_name="tasks",
    )
    assigned_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="assigned_approval_tasks",
    )
    delegated_from_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="delegated_out_approval_tasks",
    )
    acted_by_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="acted_approval_tasks",
    )
    task_role = models.CharField(
        max_length=32,
        choices=ApprovalTaskRole.choices,
        default=ApprovalTaskRole.PRIMARY,
    )
    decision = models.CharField(
        max_length=32,
        choices=ApprovalDecision.choices,
        default=ApprovalDecision.PENDING,
        db_index=True,
    )
    comment = models.TextField(blank=True, default="")
    step_up_method = models.CharField(
        max_length=32,
        choices=StepUpAuthMethod.choices,
        default=StepUpAuthMethod.NONE,
    )
    signed_snapshot_sha256 = models.CharField(max_length=64, blank=True, default="")
    signature_image_data_url = models.TextField(blank=True, default="")
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "approval_tasks"
        ordering = ("created_at", "id")
        indexes = [
            models.Index(fields=("assigned_user", "decision"), name="approval_task_assignee_dec_idx"),
        ]

    def __str__(self):
        return f"Task {self.id} -> {self.assigned_user_id} ({self.decision})"


class ApprovalClarification(BaseModel):
    round = models.ForeignKey(
        "db.ApprovalRound",
        on_delete=models.CASCADE,
        related_name="clarifications",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="approval_clarifications",
    )
    message = models.TextField()
    is_response = models.BooleanField(default=False)

    class Meta:
        db_table = "approval_clarifications"
        ordering = ("created_at", "id")

    def __str__(self):
        return f"Clarification on Round {self.round_id}"


class UserSignatureProfile(BaseModel):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="signature_profile",
    )
    job_title = models.CharField(max_length=150, blank=True, default="")
    department_name = models.CharField(max_length=150, blank=True, default="")
    initials_data_url = models.TextField(blank=True, default="")
    signature_data_url = models.TextField(blank=True, default="")
    pin_hash = models.CharField(max_length=255, blank=True, default="")
    totp_secret = models.CharField(max_length=64, blank=True, default="")
    ca_provider = models.CharField(
        max_length=32,
        choices=CaProvider.choices,
        default=CaProvider.NONE,
    )

    class Meta:
        db_table = "user_signature_profiles"

    def __str__(self):
        return f"SignatureProfile<{self.user_id}>"


class ApprovalDelegation(BaseModel):
    delegator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="outgoing_approval_delegations",
    )
    delegatee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="incoming_approval_delegations",
    )
    template = models.ForeignKey(
        "db.WorkflowTemplate",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="delegations",
    )
    valid_from = models.DateTimeField()
    valid_until = models.DateTimeField()
    reason = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "approval_delegations"
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("delegator", "is_active", "valid_until"), name="approval_deleg_active_idx"),
        ]

    def __str__(self):
        return f"{self.delegator_id} -> {self.delegatee_id}"


class ApprovalAuditLog(models.Model):
    """Append-only cryptographic hash-chain ledger entry for approval instances."""

    id = models.BigAutoField(primary_key=True)
    instance = models.ForeignKey(
        "db.ApprovalInstance",
        on_delete=models.PROTECT,
        related_name="audit_logs",
        null=True,
    )
    purged_instance_id = models.UUIDField(null=True, editable=False, db_index=True)
    round_number = models.PositiveIntegerField(default=0)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approval_audit_logs",
    )
    event_type = models.CharField(max_length=64)
    payload = models.JSONField(default=dict)
    prev_entry_hash = models.CharField(max_length=64)
    entry_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "approval_audit_logs"
        ordering = ("id",)
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(instance__isnull=False, purged_instance_id__isnull=True)
                    | models.Q(instance__isnull=True, purged_instance_id__isnull=False)
                ),
                name="approval_audit_instance_reference",
            ),
        ]
        indexes = [
            models.Index(fields=("instance", "id"), name="approval_audit_inst_id_idx"),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None or not self._state.adding:
            raise ValueError("ApprovalAuditLog is append-only and cannot be modified.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("ApprovalAuditLog is append-only and cannot be deleted.")

    def __str__(self):
        return f"AuditLog#{self.id} {self.event_type}"
