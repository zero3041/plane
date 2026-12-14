# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db.models import Exists, OuterRef, Q, Subquery

from plane.db.models import (
    ApprovalInstance,
    ApprovalInstanceStatus,
    ApprovalTask,
    ApprovalViewGrant,
    ApprovalViewScope,
    Issue,
    Page,
    ProjectMember,
    ProjectPage,
    WorkspaceMember,
)
from plane.license.models import Instance, InstanceAdmin


def can_manage_workflow_scope_grants(user) -> bool:
    if not user or not user.is_authenticated or not user.is_active:
        return False
    if user.is_superuser:
        return True
    instance = Instance.objects.first()
    return instance is not None and InstanceAdmin.objects.filter(instance=instance, user=user, role__gte=15).exists()


def workflow_department_admin_memberships(user):
    return WorkspaceMember.objects.filter(
        member=user,
        role__gte=20,
        is_active=True,
        workspace__deleted_at__isnull=True,
    )


def can_read_workflow_issue(user, issue: Issue) -> bool:
    if issue.deleted_at is not None or issue.project.deleted_at is not None:
        return False
    members = ProjectMember.objects.filter(
        member=user, project_id=issue.project_id, workspace_id=issue.workspace_id, is_active=True
    )
    allowed_roles = [15, 20]
    if issue.created_by_id == user.id or issue.project.guest_view_all_features:
        allowed_roles = [5, *allowed_roles]
    return members.filter(role__in=allowed_roles).exists()


def can_read_workflow_page(user, page: Page, project_id=None) -> bool:
    if page.deleted_at is not None or (page.access == Page.PRIVATE_ACCESS and page.owned_by_id != user.id):
        return False
    links = ProjectPage.objects.filter(
        page=page,
        project__workspace_id=page.workspace_id,
        project__deleted_at__isnull=True,
        project__project_projectmember__member=user,
        project__project_projectmember__is_active=True,
        project__project_projectmember__deleted_at__isnull=True,
        project__project_projectmember__role__in=[5, 15, 20],
    )
    if project_id:
        links = links.filter(project_id=project_id)
    return links.exists()


def visible_approval_instances(user, queryset=None):
    """Apply the same read permissions to lists, detail and workflow downloads."""
    base = ApprovalInstance.objects.all() if queryset is None else queryset
    if not user or not user.is_authenticated or not user.is_active:
        return base.none()

    grants = ApprovalViewGrant.objects.filter(user=user)
    shares = grants.filter(scope=ApprovalViewScope.INSTANCE, instance_id=OuterRef("pk"))
    participation = ApprovalTask.objects.filter(node__stage__round__instance_id=OuterRef("pk")).filter(
        Q(assigned_user=user) | Q(delegated_from_user=user) | Q(acted_by_user=user)
    )
    personal_access = Q(submitted_by=user) | Exists(shares) | Exists(participation)
    administered_workspaces = workflow_department_admin_memberships(user).order_by().values("workspace_id")
    granted_workspaces = (
        grants.filter(scope=ApprovalViewScope.DEPARTMENT, workspace_id__in=Subquery(administered_workspaces))
        .order_by()
        .values("workspace_id")
    )
    company_access = Q(Exists(grants.filter(scope=ApprovalViewScope.COMPANY)))
    department_access = Q(origin_workspace_id__in=Subquery(granted_workspaces))
    submitted = Q(current_round_number__gt=0) & ~Q(status=ApprovalInstanceStatus.DRAFT)
    return base.filter(personal_access | (submitted & (company_access | department_access)))
