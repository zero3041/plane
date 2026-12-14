/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type {
  IAdminCreateDepartmentPayload,
  IAdminCreateUserPayload,
  IAdminDepartmentOption,
  IAdminManagedUser,
  IAdminUpdateUserPayload,
  IAdminUserListResponse,
} from "@plane/types";
import { APIService } from "@/services/api.service";

export interface IHrAdminUsersQueryParams {
  q?: string;
  workspace_slug?: string;
  status?: string;
  page?: number;
  per_page?: number;
}

export class HrService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async getAccess(): Promise<{ is_instance_admin: boolean }> {
    const response = await this.get("/api/hr/access/");
    return response.data;
  }

  async getUsers(params?: IHrAdminUsersQueryParams): Promise<IAdminUserListResponse> {
    const cleanParams: Record<string, string | number> = {};
    if (params?.q?.trim()) cleanParams.q = params.q.trim();
    if (params?.workspace_slug) cleanParams.workspace_slug = params.workspace_slug;
    if (params?.status) cleanParams.status = params.status;
    if (params?.page !== undefined) cleanParams.page = params.page;
    if (params?.per_page !== undefined) cleanParams.per_page = params.per_page;

    const response = await this.get("/api/hr/users/", { params: cleanParams });
    return response.data;
  }

  async createUser(payload: IAdminCreateUserPayload): Promise<IAdminManagedUser> {
    const response = await this.post("/api/hr/users/", payload);
    return response.data;
  }

  async updateUser(userId: string, payload: IAdminUpdateUserPayload): Promise<IAdminManagedUser> {
    const response = await this.patch(`/api/hr/users/${userId}/`, payload);
    return response.data;
  }

  async createDepartment(payload: IAdminCreateDepartmentPayload): Promise<IAdminDepartmentOption> {
    const response = await this.post("/api/hr/workspaces/", payload);
    return response.data;
  }
}

export const hrService = new HrService();
