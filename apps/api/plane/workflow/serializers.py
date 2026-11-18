# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import re
from typing import Any

from django.conf import settings
from django.db.models import Prefetch
from django.utils import timezone

from plane.db.models import (
    ApprovalAuditLog,
    ApprovalClarification,
    ApprovalDecision,
    ApprovalDelegation,
    ApprovalInstance,
    ApprovalInstanceStatus,
    ApprovalNodeInstance,
    ApprovalRound,
    ApprovalStageInstance,
    ApprovalStageStatus,
    ApprovalTask,
    ApprovalTaskRole,
    User,
    UserSignatureProfile,
    WorkflowTemplate,
    Workspace,
)

from .crypto import (
    GENESIS_HASH,
    compute_voucher_hmac,
    generate_verification_qr_svg,
    verify_audit_chain,
)


def _iso(dt) -> str | None:
    return dt.isoformat() if dt is not None else None


def get_instance_detail_queryset():
    return (
        ApprovalInstance.objects.filter(deleted_at__isnull=True)
        .select_related(
            "template",
            "template_version",
            "origin_workspace",
            "origin_project",
            "issue",
            "page",
            "submitted_by",
        )
        .prefetch_related(
            Prefetch(
                "rounds",
                queryset=ApprovalRound.objects.filter(deleted_at__isnull=True)
                .select_related("submitted_by")
                .order_by("round_number")
                .prefetch_related(
                    Prefetch(
                        "stages",
                        queryset=ApprovalStageInstance.objects.filter(deleted_at__isnull=True)
                        .order_by("sequence_order", "created_at")
                        .prefetch_related(
                            Prefetch(
                                "nodes",
                                queryset=ApprovalNodeInstance.objects.filter(deleted_at__isnull=True)
                                .select_related("department_workspace")
                                .order_by("created_at", "id")
                                .prefetch_related(
                                    Prefetch(
                                        "tasks",
                                        queryset=ApprovalTask.objects.filter(deleted_at__isnull=True)
                                        .select_related("assigned_user", "delegated_from_user", "acted_by_user")
                                        .order_by("created_at", "id"),
                                    )
                                ),
                            )
                        ),
                    ),
                    Prefetch(
                        "clarifications",
                        queryset=ApprovalClarification.objects.filter(deleted_at__isnull=True)
                        .select_related("author")
                        .order_by("created_at", "id"),
                    ),
                ),
            ),
            Prefetch(
                "audit_logs",
                queryset=ApprovalAuditLog.objects.select_related("actor").order_by("id"),
            ),
        )
    )


def build_profile_map(user_ids: set) -> dict[str, UserSignatureProfile]:
    clean_ids = [uid for uid in user_ids if uid is not None]
    if not clean_ids:
        return {}
    return {
        str(p.user_id): p
        for p in UserSignatureProfile.objects.filter(user_id__in=clean_ids, deleted_at__isnull=True)
    }


def user_display_name(user: User | None) -> str:
    if user is None:
        return ""
    if user.display_name and user.display_name.strip():
        return user.display_name.strip()
    full_name = f"{user.first_name or ''} {user.last_name or ''}".strip()
    if full_name:
        return full_name
    return user.email or user.username or str(user.id)


def serialize_user_summary(
    user: User | None,
    profile_map: dict[str, UserSignatureProfile] | None = None,
) -> dict[str, Any] | None:
    if user is None:
        return None
    avatar_url = None
    if user.avatar_asset_id:
        avatar_url = f"/api/assets/v2/static/{user.avatar_asset_id}/"
    elif user.avatar:
        avatar_url = user.avatar

    job_title = ""
    if profile_map is not None:
        prof = profile_map.get(str(user.id))
        if prof:
            job_title = prof.job_title or ""

    return {
        "id": str(user.id),
        "display_name": user_display_name(user),
        "email": user.email or "",
        "avatar_url": avatar_url,
        "job_title": job_title,
    }


def serialize_workspace_summary(workspace: Workspace | None) -> dict[str, Any] | None:
    if workspace is None:
        return None
    return {
        "id": str(workspace.id),
        "name": workspace.name,
        "slug": workspace.slug,
    }


def serialize_workflow_template(template: WorkflowTemplate) -> dict[str, Any]:
    active_ver = template.active_version
    if active_ver is None and template.pk:
        active_ver = template.versions.order_by("-version_number").first()
    return {
        "id": str(template.id),
        "code": template.code,
        "name": template.name,
        "description": template.description or "",
        "entity_scope": template.entity_scope,
        "is_system": bool(template.is_system),
        "is_active": bool(template.is_active),
        "latest_version_number": int(template.latest_version_number),
        "active_version_id": str(active_ver.id) if active_ver else None,
        "stages": active_ver.stages if active_ver else [],
        "form_schema": active_ver.form_schema if active_ver else [],
        "created_at": _iso(template.created_at) or "",
        "updated_at": _iso(template.updated_at) or "",
    }


def _collect_instance_user_ids(instances: list[ApprovalInstance]) -> set:
    uids: set = set()
    for inst in instances:
        uids.add(inst.submitted_by_id)
        for rnd in inst.rounds.all():
            uids.add(rnd.submitted_by_id)
            for clar in rnd.clarifications.all():
                uids.add(clar.author_id)
            for stg in rnd.stages.all():
                for nd in stg.nodes.all():
                    for tsk in nd.tasks.all():
                        uids.add(tsk.assigned_user_id)
                        if tsk.delegated_from_user_id:
                            uids.add(tsk.delegated_from_user_id)
                        if tsk.acted_by_user_id:
                            uids.add(tsk.acted_by_user_id)
        if hasattr(inst, "_prefetched_objects_cache") and "audit_logs" in inst._prefetched_objects_cache:
            for log in inst.audit_logs.all():
                if log.actor_id:
                    uids.add(log.actor_id)
    return uids


def serialize_instance_summary(
    instance: ApprovalInstance,
    viewer: User | None,
    profile_map: dict[str, UserSignatureProfile] | None = None,
) -> dict[str, Any]:
    if profile_map is None:
        profile_map = build_profile_map(_collect_instance_user_ids([instance]))

    now = timezone.now()
    viewer_id = viewer.id if viewer else None
    rounds = list(instance.rounds.all())
    curr_round = next((r for r in rounds if r.round_number == instance.current_round_number), None)

    current_stage_name: str | None = None
    my_actionable_task_id: str | None = None
    my_action_type: str | None = None
    has_advisory_notes = False
    sla_due_at: str | None = None
    is_sla_breached = False

    is_pending_flow = instance.status in {
        ApprovalInstanceStatus.PENDING,
        ApprovalInstanceStatus.CLARIFICATION_NEEDED,
    }

    if curr_round is not None:
        stages = list(curr_round.stages.all())
        active_stage = next((s for s in stages if s.status == ApprovalStageStatus.ACTIVE), None)
        if active_stage is not None:
            current_stage_name = active_stage.name
            sla_due_at = _iso(active_stage.sla_due_at)
            if active_stage.sla_breached_at is not None:
                is_sla_breached = True
            elif (
                active_stage.sla_paused_at is None
                and active_stage.sla_due_at is not None
                and now > active_stage.sla_due_at
            ):
                is_sla_breached = True

        fallback_consult_task: tuple[str, str] | None = None
        for stg in stages:
            for nd in stg.nodes.all():
                for tsk in nd.tasks.all():
                    is_adv_context = (
                        nd.is_advisory_only
                        or nd.action_type == "CO_SIGN_ADVISORY"
                        or tsk.task_role == ApprovalTaskRole.CONSULTANT
                    )
                    is_pos_decision = tsk.decision in {
                        ApprovalDecision.INITIALED,
                        ApprovalDecision.APPROVED,
                        ApprovalDecision.ADVISORY_NOTED,
                    }
                    if tsk.decision == ApprovalDecision.ADVISORY_NOTED or (
                        is_adv_context and is_pos_decision and bool((tsk.comment or "").strip())
                    ):
                        has_advisory_notes = True

                    if (
                        viewer_id is not None
                        and is_pending_flow
                        and stg.status == ApprovalStageStatus.ACTIVE
                        and nd.status == ApprovalStageStatus.ACTIVE
                        and tsk.decision == ApprovalDecision.PENDING
                        and tsk.assigned_user_id == viewer_id
                    ):
                        if tsk.task_role in {ApprovalTaskRole.PRIMARY, ApprovalTaskRole.DELEGATE}:
                            if my_actionable_task_id is None:
                                my_actionable_task_id = str(tsk.id)
                                my_action_type = nd.action_type
                        elif fallback_consult_task is None:
                            fallback_consult_task = (str(tsk.id), "CO_SIGN_ADVISORY")

        if my_actionable_task_id is None and fallback_consult_task is not None:
            my_actionable_task_id, my_action_type = fallback_consult_task

    return {
        "id": str(instance.id),
        "reference_code": instance.reference_code,
        "title": instance.title,
        "summary": instance.summary or "",
        "template_id": str(instance.template_id),
        "template_code": instance.template.code,
        "template_name": instance.template.name,
        "version_number": int(instance.template_version.version_number),
        "entity_scope": instance.entity_scope,
        "origin_workspace": serialize_workspace_summary(instance.origin_workspace),
        "origin_project_id": str(instance.origin_project_id) if instance.origin_project_id else None,
        "origin_project_identifier": instance.origin_project.identifier if instance.origin_project else None,
        "issue_id": str(instance.issue_id) if instance.issue_id else None,
        "issue_sequence_id": int(instance.issue.sequence_id) if instance.issue else None,
        "page_id": str(instance.page_id) if instance.page_id else None,
        "dntt_reference_number": instance.dntt_reference_number or "",
        "total_amount": str(instance.total_amount),
        "currency": instance.currency or "VND",
        "status": instance.status,
        "current_round_number": int(instance.current_round_number),
        "current_stage_name": current_stage_name,
        "is_data_locked": bool(instance.is_data_locked),
        "latest_snapshot_sha256": instance.latest_snapshot_sha256 or "",
        "verification_token": instance.verification_token,
        "submitted_by": serialize_user_summary(instance.submitted_by, profile_map),
        "my_actionable_task_id": my_actionable_task_id,
        "my_action_type": my_action_type,
        "has_advisory_notes": has_advisory_notes,
        "sla_due_at": sla_due_at,
        "is_sla_breached": is_sla_breached,
        "created_at": _iso(instance.created_at) or "",
        "updated_at": _iso(instance.updated_at) or "",
    }


def serialize_instance_detail(instance: ApprovalInstance, viewer: User | None) -> dict[str, Any]:
    profile_map = build_profile_map(_collect_instance_user_ids([instance]))
    summary = serialize_instance_summary(instance, viewer, profile_map)
    viewer_id = viewer.id if viewer else None
    is_pending_flow = instance.status in {
        ApprovalInstanceStatus.PENDING,
        ApprovalInstanceStatus.CLARIFICATION_NEEDED,
    }
    now = timezone.now()

    rounds_data: list[dict[str, Any]] = []
    for rnd in instance.rounds.all():
        is_current_round = rnd.round_number == instance.current_round_number
        stages_data: list[dict[str, Any]] = []
        for stg in rnd.stages.all():
            breached_at = stg.sla_breached_at
            if (
                breached_at is None
                and stg.status == ApprovalStageStatus.ACTIVE
                and stg.sla_paused_at is None
                and stg.sla_due_at is not None
                and now > stg.sla_due_at
            ):
                breached_at = stg.sla_due_at

            nodes_data: list[dict[str, Any]] = []
            for nd in stg.nodes.all():
                tasks_data: list[dict[str, Any]] = []
                for tsk in nd.tasks.all():
                    actionable = bool(
                        viewer_id is not None
                        and is_pending_flow
                        and is_current_round
                        and stg.status == ApprovalStageStatus.ACTIVE
                        and nd.status == ApprovalStageStatus.ACTIVE
                        and tsk.decision == ApprovalDecision.PENDING
                        and tsk.assigned_user_id == viewer_id
                    )
                    tasks_data.append(
                        {
                            "id": str(tsk.id),
                            "node_instance_id": str(nd.id),
                            "assigned_user": serialize_user_summary(tsk.assigned_user, profile_map),
                            "delegated_from_user": serialize_user_summary(tsk.delegated_from_user, profile_map),
                            "acted_by_user": serialize_user_summary(tsk.acted_by_user, profile_map),
                            "task_role": tsk.task_role,
                            "decision": tsk.decision,
                            "comment": tsk.comment or "",
                            "step_up_method": tsk.step_up_method,
                            "signed_snapshot_sha256": tsk.signed_snapshot_sha256 or "",
                            "signature_image_data_url": tsk.signature_image_data_url or None,
                            "decided_at": _iso(tsk.decided_at),
                            "is_actionable_by_me": actionable,
                        }
                    )
                nodes_data.append(
                    {
                        "id": str(nd.id),
                        "node_key": nd.node_key,
                        "node_name": nd.node_name,
                        "department_workspace": serialize_workspace_summary(nd.department_workspace),
                        "department_label": nd.department_label or "",
                        "action_type": nd.action_type,
                        "quorum_mode": nd.quorum_mode,
                        "quorum_required": int(nd.quorum_required),
                        "is_advisory_only": bool(nd.is_advisory_only),
                        "is_mandatory_veto": bool(nd.is_mandatory_veto),
                        "signing_level": nd.signing_level,
                        "status": nd.status,
                        "tasks": tasks_data,
                    }
                )
            stages_data.append(
                {
                    "id": str(stg.id),
                    "sequence_order": int(stg.sequence_order),
                    "name": stg.name,
                    "status": stg.status,
                    "sla_hours": int(stg.sla_hours),
                    "sla_due_at": _iso(stg.sla_due_at),
                    "sla_breached_at": _iso(breached_at),
                    "nodes": nodes_data,
                }
            )

        clarifications_data = [
            {
                "id": str(c.id),
                "author": serialize_user_summary(c.author, profile_map),
                "message": c.message,
                "is_response": bool(c.is_response),
                "created_at": _iso(c.created_at) or "",
            }
            for c in rnd.clarifications.all()
        ]

        rounds_data.append(
            {
                "id": str(rnd.id),
                "round_number": int(rnd.round_number),
                "submitted_by": serialize_user_summary(rnd.submitted_by, profile_map),
                "submitted_at": _iso(rnd.submitted_at) or "",
                "data_snapshot": rnd.data_snapshot or {},
                "attachments_manifest": rnd.attachments_manifest or [],
                "diff_from_previous": rnd.diff_from_previous or [],
                "snapshot_sha256": rnd.snapshot_sha256 or "",
                "stages": stages_data,
                "clarifications": clarifications_data,
            }
        )

    audit_logs_data = [
        {
            "id": entry.id,
            "round_number": int(entry.round_number),
            "actor": serialize_user_summary(entry.actor, profile_map) if entry.actor else None,
            "event_type": entry.event_type,
            "payload": entry.payload or {},
            "prev_entry_hash": entry.prev_entry_hash,
            "entry_hash": entry.entry_hash,
            "created_at": _iso(entry.created_at) or "",
        }
        for entry in instance.audit_logs.all()
    ]

    return {
        **summary,
        "document_number": instance.document_number or "",
        "form_data": instance.form_data or {},
        "rounds": rounds_data,
        "audit_logs": audit_logs_data,
        "audit_chain_valid": verify_audit_chain(instance),
    }


def serialize_signature_profile(
    profile: UserSignatureProfile | None,
    totp_provisioning_uri: str | None = None,
) -> dict[str, Any]:
    if profile is None:
        return {
            "has_pin": False,
            "has_totp": False,
            "totp_provisioning_uri": None,
            "job_title": "",
            "department_name": "",
            "initials_data_url": "",
            "signature_data_url": "",
            "ca_provider": "NONE",
            "updated_at": None,
        }
    return {
        "has_pin": bool(profile.pin_hash),
        "has_totp": bool(profile.totp_secret),
        "totp_provisioning_uri": totp_provisioning_uri,
        "job_title": profile.job_title or "",
        "department_name": profile.department_name or "",
        "initials_data_url": profile.initials_data_url or "",
        "signature_data_url": profile.signature_data_url or "",
        "ca_provider": profile.ca_provider or "NONE",
        "updated_at": _iso(profile.updated_at),
    }


def serialize_delegation(
    delegation: ApprovalDelegation,
    profile_map: dict[str, UserSignatureProfile] | None = None,
) -> dict[str, Any]:
    if profile_map is None:
        profile_map = build_profile_map({delegation.delegator_id, delegation.delegatee_id})
    return {
        "id": str(delegation.id),
        "delegator": serialize_user_summary(delegation.delegator, profile_map),
        "delegatee": serialize_user_summary(delegation.delegatee, profile_map),
        "template_id": str(delegation.template_id) if delegation.template_id else None,
        "template_name": delegation.template.name if delegation.template else None,
        "valid_from": _iso(delegation.valid_from) or "",
        "valid_until": _iso(delegation.valid_until) or "",
        "reason": delegation.reason or "",
        "is_active": bool(delegation.is_active),
        "created_at": _iso(delegation.created_at) or "",
    }


def _collect_round_signatures_and_advisories(
    curr_round: ApprovalRound | None,
    profile_map: dict[str, UserSignatureProfile],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    signatures: list[dict[str, Any]] = []
    advisory_notes: list[dict[str, Any]] = []
    if curr_round is None:
        return signatures, advisory_notes

    decided_statuses = {
        ApprovalDecision.INITIALED,
        ApprovalDecision.APPROVED,
        ApprovalDecision.ADVISORY_NOTED,
        ApprovalDecision.CHANGES_REQUESTED,
        ApprovalDecision.RETURNED_PREV_STEP,
        ApprovalDecision.REJECTED,
    }

    for stg in curr_round.stages.all():
        for nd in stg.nodes.all():
            dept_name = nd.department_label or (nd.department_workspace.name if nd.department_workspace else "Nội bộ")
            for tsk in nd.tasks.all():
                if tsk.decision not in decided_statuses:
                    continue
                signer = tsk.acted_by_user or tsk.assigned_user
                signer_prof = profile_map.get(str(signer.id)) if signer else None
                job_title = signer_prof.job_title if signer_prof else ""
                delegated_name = (
                    user_display_name(tsk.delegated_from_user) if tsk.delegated_from_user else None
                )

                if (
                    tsk.decision == ApprovalDecision.ADVISORY_NOTED
                    or nd.is_advisory_only
                    or nd.action_type == "CO_SIGN_ADVISORY"
                    or tsk.task_role == ApprovalTaskRole.CONSULTANT
                ) and (tsk.comment or "").strip():
                    advisory_notes.append(
                        {
                            "department": dept_name,
                            "author_name": user_display_name(signer),
                            "comment": tsk.comment or "",
                            "created_at": _iso(tsk.decided_at),
                        }
                    )

                if tsk.task_role in {ApprovalTaskRole.PRIMARY, ApprovalTaskRole.DELEGATE}:
                    signatures.append(
                        {
                            "stage_order": int(stg.sequence_order),
                            "stage_name": stg.name,
                            "node_name": nd.node_name,
                            "department_name": dept_name,
                            "action_type": nd.action_type,
                            "signer_name": user_display_name(signer),
                            "signer_email": signer.email or "" if signer else "",
                            "signer_job_title": job_title,
                            "delegated_from_name": delegated_name,
                            "decision": tsk.decision,
                            "comment": tsk.comment or "",
                            "step_up_method": tsk.step_up_method,
                            "signature_data_url": tsk.signature_image_data_url or "",
                            "signed_at": _iso(tsk.decided_at),
                            "signed_snapshot_sha256": tsk.signed_snapshot_sha256 or "",
                        }
                    )

    return signatures, advisory_notes


def serialize_voucher(instance: ApprovalInstance) -> dict[str, Any]:
    profile_map = build_profile_map(_collect_instance_user_ids([instance]))
    rounds = list(instance.rounds.all())
    curr_round = next((r for r in rounds if r.round_number == instance.current_round_number), None)

    submitter_prof = profile_map.get(str(instance.submitted_by_id))
    origin_dept = (
        instance.origin_workspace.name
        if instance.origin_workspace
        else ((submitter_prof.department_name if submitter_prof else "") or "Độc lập")
    )

    issue_identifier = None
    if instance.issue:
        if instance.origin_project:
            issue_identifier = f"{instance.origin_project.identifier}-{instance.issue.sequence_id}"
        else:
            issue_identifier = str(instance.issue.sequence_id)

    signatures, advisory_notes = _collect_round_signatures_and_advisories(curr_round, profile_map)
    snapshot_sha256 = curr_round.snapshot_sha256 if curr_round else (instance.latest_snapshot_sha256 or "")

    audit_entries = list(instance.audit_logs.all())
    ledger_head_hash = audit_entries[-1].entry_hash if audit_entries else GENESIS_HASH
    chain_valid = verify_audit_chain(instance)

    base_path = (getattr(settings, "SPACE_BASE_PATH", "/spaces/") or "/spaces/").strip("/")
    prefix_path = f"/{base_path}" if base_path else ""
    short_hash = snapshot_sha256[:16]
    verification_path = (
        f"{prefix_path}/verify/{instance.verification_token}/?h={short_hash}"
        if short_hash
        else f"{prefix_path}/verify/{instance.verification_token}/"
    )
    qr_svg = generate_verification_qr_svg(verification_path)
    seal_hmac = compute_voucher_hmac(instance, snapshot_sha256, ledger_head_hash)

    return {
        "reference_code": instance.reference_code,
        "document_number": instance.document_number or "",
        "title": instance.title,
        "summary": instance.summary or "",
        "template_code": instance.template.code,
        "template_name": instance.template.name,
        "status": instance.status,
        "origin_department": origin_dept,
        "project_identifier": instance.origin_project.identifier if instance.origin_project else None,
        "issue_identifier": issue_identifier,
        "dntt_reference_number": instance.dntt_reference_number or "",
        "total_amount": str(instance.total_amount),
        "currency": instance.currency or "VND",
        "submitted_by": serialize_user_summary(instance.submitted_by, profile_map),
        "submitted_at": _iso(curr_round.submitted_at) if curr_round else None,
        "round_number": int(instance.current_round_number),
        "form_data": (
            curr_round.data_snapshot.get("form_data")
            if curr_round and isinstance(curr_round.data_snapshot, dict)
            else None
        )
        or instance.form_data
        or {},
        "attachments_manifest": curr_round.attachments_manifest if curr_round else [],
        "advisory_notes": advisory_notes,
        "signatures": signatures,
        "snapshot_sha256": snapshot_sha256,
        "ledger_head_hash": ledger_head_hash,
        "audit_chain_valid": chain_valid,
        "verification_token": instance.verification_token,
        "verification_path": verification_path,
        "qr_svg": qr_svg,
        "seal_hmac": seal_hmac,
        "generated_at": timezone.now().isoformat(),
    }


def _evaluate_hash_query(
    raw_query: str | None,
    snapshot_sha256: str,
    ledger_head_hash: str,
) -> bool | None:
    if raw_query is None or not raw_query.strip():
        return None
    cleaned = re.sub(r"^sha-?256\s*:\s*", "", raw_query.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"[\s-]+", "", cleaned).lower()
    if len(cleaned) < 6 or len(cleaned) > 64 or not re.fullmatch(r"[0-9a-f]+", cleaned):
        return False
    snap_norm = (snapshot_sha256 or "").lower()
    ledger_norm = (ledger_head_hash or "").lower()
    if snap_norm and snap_norm.startswith(cleaned):
        return True
    if ledger_norm and ledger_norm.startswith(cleaned):
        return True
    return False


def serialize_public_verification(
    instance: ApprovalInstance,
    hash_query: str | None = None,
) -> dict[str, Any]:
    profile_map = build_profile_map(_collect_instance_user_ids([instance]))
    rounds = list(instance.rounds.all())
    curr_round = next((r for r in rounds if r.round_number == instance.current_round_number), None)

    submitter_prof = profile_map.get(str(instance.submitted_by_id))
    origin_dept = (
        instance.origin_workspace.name
        if instance.origin_workspace
        else ((submitter_prof.department_name if submitter_prof else "") or "Độc lập")
    )

    signatures, _ = _collect_round_signatures_and_advisories(curr_round, profile_map)
    snapshot_sha256 = curr_round.snapshot_sha256 if curr_round else (instance.latest_snapshot_sha256 or "")

    audit_entries = list(instance.audit_logs.all())
    ledger_head_hash = audit_entries[-1].entry_hash if audit_entries else GENESIS_HASH
    chain_valid = verify_audit_chain(instance)
    hash_matches = _evaluate_hash_query(hash_query, snapshot_sha256, ledger_head_hash)

    verified = bool(
        chain_valid
        and instance.status != ApprovalInstanceStatus.DRAFT
        and (hash_matches is not False)
    )

    public_signatures = [
        {
            "stage_name": sig["stage_name"],
            "department_name": sig["department_name"],
            "action_type": sig["action_type"],
            "signer_name": sig["signer_name"],
            "signer_job_title": sig["signer_job_title"],
            "delegated_from_name": sig["delegated_from_name"],
            "decision": sig["decision"],
            "step_up_method": sig["step_up_method"],
            "signed_at": sig["signed_at"],
        }
        for sig in signatures
    ]

    return {
        "verified": verified,
        "hash_matches_query": hash_matches,
        "audit_chain_valid": chain_valid,
        "reference_code": instance.reference_code,
        "document_number": instance.document_number or "",
        "title": instance.title,
        "template_name": instance.template.name,
        "origin_department": origin_dept,
        "status": instance.status,
        "round_number": int(instance.current_round_number),
        "total_amount": str(instance.total_amount),
        "currency": instance.currency or "VND",
        "snapshot_sha256": snapshot_sha256,
        "ledger_head_hash": ledger_head_hash,
        "audit_entries_count": len(audit_entries),
        "submitted_by_name": user_display_name(instance.submitted_by),
        "submitted_at": _iso(curr_round.submitted_at) if curr_round else None,
        "signatures": public_signatures,
    }
