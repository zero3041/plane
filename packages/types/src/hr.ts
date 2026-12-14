/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export interface IAdminWorkspaceMembership {
  workspace_id: string;
  workspace_name: string;
  workspace_slug: string;
  role: 20 | 15 | 5;
  company_role: string;
}

export interface IAdminDepartmentOption {
  id: string;
  name: string;
  slug: string;
  members_count: number;
  owner_name: string;
}

export interface IAdminManagedUser {
  id: string;
  employee_code: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email: string;
  is_temp_email: boolean;
  phone: string;
  job_title: string;
  org_unit_name: string;
  division_name: string;
  company_entity: string;
  position_level_code: string;
  is_active: boolean;
  is_instance_admin: boolean;
  workspaces: IAdminWorkspaceMembership[];
  created_at: string;
}

export interface IAdminUserListResponse {
  total_count: number;
  active_count: number;
  locked_count: number;
  workspaces_count: number;
  page: number;
  per_page: number;
  total_pages: number;
  departments: IAdminDepartmentOption[];
  results: IAdminManagedUser[];
}

export interface IAdminCreateUserPayload {
  full_name: string;
  employee_code?: string;
  email?: string;
  password?: string;
  phone?: string;
  job_title?: string;
  workspace_memberships?: Array<{
    workspace_id: string;
    role: 20 | 15 | 5;
  }>;
}

export interface IAdminUpdateUserPayload {
  full_name?: string;
  employee_code?: string;
  email?: string;
  new_password?: string;
  phone?: string;
  job_title?: string;
  is_active?: boolean;
  workspace_memberships?: Array<{
    workspace_id: string;
    role: 20 | 15 | 5;
  }>;
}

export interface IAdminCreateDepartmentPayload {
  name: string;
  slug: string;
  owner_id?: string;
}
