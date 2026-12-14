# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import models

from .base import BaseModel


class HrDivision(BaseModel):
    vmhrm_id = models.UUIDField(unique=True, null=True, blank=True)
    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")
    display_order = models.IntegerField(default=0)

    class Meta:
        db_table = "hr_divisions"
        ordering = ("display_order", "code")

    def __str__(self):
        return f"{self.code} - {self.name}"


class HrRegion(BaseModel):
    vmhrm_id = models.UUIDField(unique=True, null=True, blank=True)
    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")

    class Meta:
        db_table = "hr_regions"
        ordering = ("code",)

    def __str__(self):
        return f"{self.code} - {self.name}"


class HrOrgUnit(BaseModel):
    vmhrm_id = models.UUIDField(unique=True, null=True, blank=True)
    code = models.CharField(max_length=64, unique=True)
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, default="")
    unit_type = models.CharField(max_length=32, default="DEPARTMENT")
    division = models.ForeignKey(
        "db.HrDivision",
        on_delete=models.CASCADE,
        related_name="org_units",
    )
    region = models.ForeignKey(
        "db.HrRegion",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="org_units",
    )
    parent_unit = models.ForeignKey(
        "db.HrOrgUnit",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="child_units",
    )
    manager_user = models.ForeignKey(
        "db.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="managed_hr_units",
    )
    mapped_workspace = models.ForeignKey(
        "db.Workspace",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="hr_org_units",
    )
    hotline = models.CharField(max_length=32, blank=True, default="")
    display_order = models.IntegerField(default=0)

    class Meta:
        db_table = "hr_org_units"
        ordering = ("display_order", "code")

    def __str__(self):
        return f"{self.code} - {self.name}"


class HrEmployeeProfile(BaseModel):
    user = models.OneToOneField(
        "db.User",
        on_delete=models.CASCADE,
        related_name="hr_profile",
    )
    vmhrm_id = models.UUIDField(unique=True, null=True, blank=True)
    employee_code = models.CharField(max_length=32, unique=True, db_index=True)
    full_name = models.CharField(max_length=150)
    full_name_unaccent = models.CharField(max_length=150, db_index=True)
    gender = models.CharField(max_length=16, blank=True, default="")
    date_of_birth = models.DateField(null=True, blank=True)
    company_entity = models.CharField(max_length=32, blank=True, default="", db_index=True)
    division = models.ForeignKey(
        "db.HrDivision",
        on_delete=models.CASCADE,
        related_name="employees",
    )
    region = models.ForeignKey(
        "db.HrRegion",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="employees",
    )
    org_unit = models.ForeignKey(
        "db.HrOrgUnit",
        on_delete=models.CASCADE,
        related_name="employees",
    )
    primary_workspace = models.ForeignKey(
        "db.Workspace",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="primary_hr_employees",
    )
    position_level_code = models.CharField(max_length=16, db_index=True)
    position_level_name = models.CharField(max_length=100)
    level_order = models.PositiveSmallIntegerField(default=10, db_index=True)
    is_management = models.BooleanField(default=False, db_index=True)
    is_unit_admin = models.BooleanField(default=False)
    job_title_code = models.CharField(max_length=32, blank=True, default="")
    job_title_name = models.CharField(max_length=150, blank=True, default="")
    direct_manager = models.ForeignKey(
        "db.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="hr_direct_reports",
    )
    phone = models.CharField(max_length=32, blank=True, default="", db_index=True)
    secondary_phone = models.CharField(max_length=32, blank=True, default="")
    is_temp_email = models.BooleanField(default=True)
    national_id = models.CharField(max_length=32, blank=True, default="")
    id_issue_date = models.DateField(null=True, blank=True)
    id_issue_place = models.CharField(max_length=150, blank=True, default="")
    origin_place = models.CharField(max_length=255, blank=True, default="")
    permanent_address = models.CharField(max_length=255, blank=True, default="")
    education_level = models.CharField(max_length=64, blank=True, default="")
    is_party_member = models.BooleanField(default=False)
    employment_type = models.CharField(max_length=32, default="FULL_TIME")
    employment_stage = models.CharField(max_length=32, blank=True, default="")
    employment_status = models.CharField(max_length=32, default="ACTIVE")
    join_date = models.DateField(null=True, blank=True)
    resign_date = models.DateField(null=True, blank=True)
    vmhrm_roles = models.JSONField(default=list)

    class Meta:
        db_table = "hr_employee_profiles"
        ordering = ("level_order", "employee_code")

    def __str__(self):
        return f"{self.employee_code} - {self.full_name}"
