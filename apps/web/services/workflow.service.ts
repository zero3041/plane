/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type {
  IApprovalClarifyPayload,
  IApprovalConsultPayload,
  IApprovalDecisionPayload,
  IApprovalDelegation,
  IApprovalDelegationPayload,
  IApprovalInboxResponse,
  IApprovalInstanceDetail,
  IApprovalUserSummary,
  IApprovalVoucherResponse,
  IApprovalWorkspaceSummary,
  ICreateApprovalInstancePayload,
  IResubmitApprovalPayload,
  IUserSignatureProfile,
  IUserSignatureProfilePayload,
  IWorkflowTemplate,
  IWorkflowTemplatePayload,
  TApprovalInboxTab,
} from "@plane/types";
import { APIService } from "@/services/api.service";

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

  async getDirectory(): Promise<{ workspaces: IApprovalWorkspaceSummary[]; users: IApprovalUserSummary[] }> {
    const response = await this.get("/api/workflows/directory/");
    return {
      workspaces: response.data?.workspaces ?? [],
      users: response.data?.users ?? [],
    };
  }

  async getInbox(params?: {
    tab?: TApprovalInboxTab;
    workspace_slug?: string;
    issue_id?: string;
    q?: string;
  }): Promise<IApprovalInboxResponse> {
    const cleanParams: Record<string, string> = {};
    if (params?.tab) cleanParams.tab = params.tab;
    if (params?.workspace_slug) cleanParams.workspace_slug = params.workspace_slug;
    if (params?.issue_id) cleanParams.issue_id = params.issue_id;
    if (params?.q) cleanParams.q = params.q;
    const response = await this.get("/api/workflows/inbox/", { params: cleanParams });
    return response.data;
  }

  async getInstance(id: string): Promise<IApprovalInstanceDetail> {
    const response = await this.get(`/api/workflows/instances/${id}/`);
    return response.data;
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
    const response = await this.get(`/api/workflows/instances/${instanceId}/voucher/`);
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
