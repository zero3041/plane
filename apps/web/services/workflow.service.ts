/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type {
  IApprovalAccessGrant,
  IApprovalAccessList,
  IApprovalClarifyPayload,
  IApprovalConsultPayload,
  IApprovalDecisionPayload,
  IApprovalDelegation,
  IApprovalDelegationPayload,
  IApprovalInboxResponse,
  IApprovalInstanceDetail,
  IApprovalTrashResponse,
  IApprovalVoucherResponse,
  ICreateApprovalInstancePayload,
  IPublicApprovalVerificationResponse,
  IResubmitApprovalPayload,
  IUserSignatureProfile,
  IUserSignatureProfilePayload,
  IWorkflowDirectoryResponse,
  IWorkflowScopeAccess,
  IWorkflowTemplate,
  IWorkflowTemplatePayload,
  TApprovalInboxTab,
  TApprovalScopeGrantPayload,
} from "@plane/types";
import { APIService } from "@/services/api.service";
import { AuthService } from "@/services/auth.service";

const authService = new AuthService();

export class WorkflowService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async getTemplates(): Promise<IWorkflowTemplate[]> {
    const response = await this.get("/api/workflows/templates/");
    return Array.isArray(response.data) ? response.data : (response.data?.results ?? []);
  }

  async createTemplate(payload: IWorkflowTemplatePayload): Promise<IWorkflowTemplate> {
    const response = await this.post("/api/workflows/templates/", payload);
    return response.data;
  }

  async updateTemplate(id: string, payload: Partial<IWorkflowTemplatePayload>): Promise<IWorkflowTemplate> {
    const response = await this.patch(`/api/workflows/templates/${id}/`, payload);
    return response.data;
  }

  async getDirectory(params?: { workspace_slug?: string; q?: string }): Promise<IWorkflowDirectoryResponse> {
    const cleanParams: Record<string, string> = {};
    if (params?.workspace_slug) cleanParams.workspace_slug = params.workspace_slug;
    if (params?.q) cleanParams.q = params.q;
    const response = await this.get("/api/workflows/directory/", {
      params: Object.keys(cleanParams).length > 0 ? cleanParams : undefined,
    });
    return {
      workspaces: response.data?.workspaces ?? [],
      users: response.data?.users ?? [],
      my_full_name: response.data?.my_full_name ?? "",
      my_primary_workspace_slug: response.data?.my_primary_workspace_slug ?? null,
      my_workspace_slugs: response.data?.my_workspace_slugs ?? [],
      my_direct_manager: response.data?.my_direct_manager ?? null,
    };
  }

  async getInbox(params?: {
    tab?: TApprovalInboxTab;
    workspace_slug?: string;
    issue_id?: string;
    instance_id?: string;
    q?: string;
  }): Promise<IApprovalInboxResponse> {
    const cleanParams: Record<string, string> = {};
    if (params?.tab) cleanParams.tab = params.tab;
    if (params?.workspace_slug) cleanParams.workspace_slug = params.workspace_slug;
    if (params?.issue_id) cleanParams.issue_id = params.issue_id;
    if (params?.instance_id) cleanParams.instance_id = params.instance_id;
    if (params?.q) cleanParams.q = params.q;
    const response = await this.get("/api/workflows/inbox/", { params: cleanParams });
    return response.data;
  }

  async getInstance(id: string): Promise<IApprovalInstanceDetail> {
    try {
      const response = await this.get(`/api/workflows/instances/${id}/`);
      return response.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status !== 401) throw error;

      const inboxResponse = await this.getInbox({ tab: "all", instance_id: id });
      if (inboxResponse.selected_instance_detail) return inboxResponse.selected_instance_detail;
      throw error;
    }
  }

  async getTrash(workspaceSlug?: string): Promise<IApprovalTrashResponse> {
    const response = await this.get("/api/workflows/trash/", {
      params: workspaceSlug ? { workspace_slug: workspaceSlug } : undefined,
    });
    return response.data;
  }

  async moveDraftToTrash(id: string): Promise<void> {
    await this.post(`/api/workflows/instances/${encodeURIComponent(id)}/trash/`, {}, await this.getMutationConfig());
  }

  async restoreDraft(id: string): Promise<void> {
    await this.post(`/api/workflows/trash/${encodeURIComponent(id)}/restore/`, {}, await this.getMutationConfig());
  }

  async deleteDraftPermanently(id: string): Promise<void> {
    await this.delete(`/api/workflows/trash/${encodeURIComponent(id)}/`, undefined, await this.getMutationConfig());
  }

  async getWorkflowAccess(): Promise<IWorkflowScopeAccess> {
    const response = await this.get("/api/workflows/access/");
    return response.data;
  }

  async grantWorkflowAccess(payload: TApprovalScopeGrantPayload): Promise<IApprovalAccessGrant> {
    const response = await this.post("/api/workflows/access/", payload, await this.getMutationConfig());
    return response.data;
  }

  async revokeWorkflowAccess(grantId: string): Promise<void> {
    await this.delete(
      `/api/workflows/access/${encodeURIComponent(grantId)}/`,
      undefined,
      await this.getMutationConfig()
    );
  }

  async getInstanceAccess(id: string): Promise<IApprovalAccessList> {
    const response = await this.get(`/api/workflows/instances/${encodeURIComponent(id)}/access/`);
    return response.data;
  }

  async grantInstanceAccess(id: string, userId: string): Promise<IApprovalAccessGrant> {
    const response = await this.post(
      `/api/workflows/instances/${encodeURIComponent(id)}/access/`,
      { user_id: userId },
      await this.getMutationConfig()
    );
    return response.data;
  }

  async revokeInstanceAccess(id: string, grantId: string): Promise<void> {
    await this.delete(
      `/api/workflows/instances/${encodeURIComponent(id)}/access/${encodeURIComponent(grantId)}/`,
      undefined,
      await this.getMutationConfig()
    );
  }

  private async getMutationConfig() {
    const { csrf_token } = await authService.requestCSRFToken();
    if (!csrf_token) throw new Error("CSRF token not found");
    return { headers: { "X-CSRFToken": csrf_token } };
  }

  async createInstance(payload: ICreateApprovalInstancePayload): Promise<IApprovalInstanceDetail> {
    const response = await this.post("/api/workflows/instances/", payload);
    return response.data;
  }

  async submitInstance(id: string): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${id}/submit/`, {});
    return response.data;
  }

  async resubmitInstance(id: string, payload: IResubmitApprovalPayload): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${id}/resubmit/`, payload);
    return response.data;
  }

  async withdrawInstance(id: string, comment?: string): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${id}/withdraw/`, { comment: comment ?? "" });
    return response.data;
  }

  async decideTask(
    instanceId: string,
    taskId: string,
    payload: IApprovalDecisionPayload,
    idempotencyKey: string
  ): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${instanceId}/tasks/${taskId}/decide/`, payload, {
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
    });
    return response.data;
  }

  async clarifyInstance(instanceId: string, payload: IApprovalClarifyPayload): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${instanceId}/clarify/`, payload);
    return response.data;
  }

  async consultTask(
    instanceId: string,
    taskId: string,
    payload: IApprovalConsultPayload
  ): Promise<IApprovalInstanceDetail> {
    const response = await this.post(`/api/workflows/instances/${instanceId}/tasks/${taskId}/consult/`, payload);
    return response.data;
  }

  async getVoucher(instanceId: string): Promise<IApprovalVoucherResponse> {
    try {
      const response = await this.get(`/api/workflows/instances/${instanceId}/voucher/`);
      return response.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status !== 401) throw error;

      const inboxResponse = await this.getInbox({ tab: "all", instance_id: instanceId });
      if (inboxResponse.selected_instance_voucher) return inboxResponse.selected_instance_voucher;
      throw error;
    }
  }

  async getPublicVerification(token: string, hashQuery?: string): Promise<IPublicApprovalVerificationResponse> {
    const params = hashQuery ? { params: { h: hashQuery } } : {};
    const response = await this.get(`/api/public/workflows/verify/${encodeURIComponent(token)}/`, params);
    return response.data;
  }

  async getSignatureProfile(): Promise<IUserSignatureProfile> {
    const response = await this.get("/api/users/me/signature-profile/");
    return response.data;
  }

  async updateSignatureProfile(payload: IUserSignatureProfilePayload): Promise<IUserSignatureProfile> {
    const response = await this.put("/api/users/me/signature-profile/", payload);
    return response.data;
  }

  async getDelegations(): Promise<IApprovalDelegation[]> {
    const response = await this.get("/api/users/me/approval-delegations/");
    return Array.isArray(response.data) ? response.data : (response.data?.results ?? []);
  }

  async createDelegation(payload: IApprovalDelegationPayload): Promise<IApprovalDelegation> {
    const response = await this.post("/api/users/me/approval-delegations/", payload);
    return response.data;
  }

  async deleteDelegation(id: string): Promise<void> {
    await this.delete(`/api/users/me/approval-delegations/${id}/`);
  }
}

export const workflowService = new WorkflowService();
