/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// services
import { API_BASE_URL } from "@plane/constants";
import type {
  TIssue,
  IUser,
  IUserActivityResponse,
  IInstanceAdminStatus,
  IUserProfileData,
  IUserProfileProjectSegregation,
  IUserSettings,
  IUserEmailNotificationSettings,
  TIssuesResponse,
  TUserProfile,
  IEmailCheckResponse,
  IPersonalDashboardParams,
  IPersonalDashboardResponse,
  IPersonalDashboardSavedView,
  TPersonalDashboardSavedViewPayload,
  IDashboardDefinition,
  IDashboardWidget,
  IDashboardDataResponse,
  IDashboardShare,
  IDashboardTemplatePayload,
  TDashboardSharePayload,
  TDashboardPayload,
  TDashboardWidgetPayload,
  TDashboardFilterConfig,
} from "@plane/types";
import { APIService } from "@/services/api.service";
// types
// helpers

export class UserService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  currentUserConfig() {
    return {
      url: `${this.baseURL}/api/users/me/`,
    };
  }

  async getPersonalIssues(params: IPersonalDashboardParams): Promise<IPersonalDashboardResponse> {
    const response = await this.get("/api/users/me/issues/", { params });
    return response.data;
  }

  async getPersonalDashboardViews(): Promise<IPersonalDashboardSavedView[]> {
    const response = await this.get("/api/users/me/dashboard-views/");
    return response.data;
  }

  async getDashboards(): Promise<IDashboardDefinition[]> {
    const response = await this.get("/api/users/me/dashboards/");
    return response.data;
  }

  async createDashboard(payload: TDashboardPayload): Promise<IDashboardDefinition> {
    const response = await this.post("/api/users/me/dashboards/", payload);
    return response.data;
  }

  async updateDashboard(dashboardId: string, payload: Partial<TDashboardPayload>): Promise<IDashboardDefinition> {
    const response = await this.patch(`/api/users/me/dashboards/${dashboardId}/`, payload);
    return response.data;
  }

  async duplicateDashboard(dashboardId: string): Promise<IDashboardDefinition> {
    const response = await this.post(`/api/users/me/dashboards/${dashboardId}/duplicate/`);
    return response.data;
  }

  async createDashboardFromTemplate(payload: IDashboardTemplatePayload): Promise<IDashboardDefinition> {
    const response = await this.post("/api/users/me/dashboards/from-template/", payload);
    return response.data;
  }

  async getDashboardShares(dashboardId: string): Promise<IDashboardShare[]> {
    const response = await this.get(`/api/users/me/dashboards/${dashboardId}/shares/`);
    return response.data;
  }

  async createDashboardShare(dashboardId: string, payload: TDashboardSharePayload): Promise<IDashboardShare> {
    const response = await this.post(`/api/users/me/dashboards/${dashboardId}/shares/`, payload);
    return response.data;
  }

  async deleteDashboardShare(dashboardId: string, shareId: string): Promise<void> {
    await this.delete(`/api/users/me/dashboards/${dashboardId}/shares/${shareId}/`);
  }

  async deleteDashboard(dashboardId: string): Promise<void> {
    await this.delete(`/api/users/me/dashboards/${dashboardId}/`);
  }

  async getDashboardWidgets(dashboardId: string): Promise<IDashboardWidget[]> {
    const response = await this.get(`/api/users/me/dashboards/${dashboardId}/widgets/`);
    return response.data;
  }

  async createDashboardWidget(dashboardId: string, payload: TDashboardWidgetPayload): Promise<IDashboardWidget> {
    const response = await this.post(`/api/users/me/dashboards/${dashboardId}/widgets/`, payload);
    return response.data;
  }

  async updateDashboardWidget(
    dashboardId: string,
    widgetId: string,
    payload: Partial<TDashboardWidgetPayload>
  ): Promise<IDashboardWidget> {
    const response = await this.patch(`/api/users/me/dashboards/${dashboardId}/widgets/${widgetId}/`, payload);
    return response.data;
  }

  async deleteDashboardWidget(dashboardId: string, widgetId: string): Promise<void> {
    await this.delete(`/api/users/me/dashboards/${dashboardId}/widgets/${widgetId}/`);
  }

  async getDashboardData(dashboardId: string, filters: TDashboardFilterConfig): Promise<IDashboardDataResponse> {
    const response = await this.post(`/api/users/me/dashboards/${dashboardId}/data/`, { filters });
    return response.data;
  }

  async createPersonalDashboardView(payload: TPersonalDashboardSavedViewPayload): Promise<IPersonalDashboardSavedView> {
    const response = await this.post("/api/users/me/dashboard-views/", payload);
    return response.data;
  }

  async updatePersonalDashboardView(
    viewId: string,
    payload: Partial<TPersonalDashboardSavedViewPayload>
  ): Promise<IPersonalDashboardSavedView> {
    const response = await this.patch(`/api/users/me/dashboard-views/${viewId}/`, payload);
    return response.data;
  }

  async deletePersonalDashboardView(viewId: string): Promise<void> {
    await this.delete(`/api/users/me/dashboard-views/${viewId}/`);
  }

  async userIssues(
    workspaceSlug: string,
    params: any
  ): Promise<
    | {
        [key: string]: TIssue[];
      }
    | TIssue[]
  > {
    return this.get(`/api/workspaces/${workspaceSlug}/my-issues/`, {
      params,
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async currentUser(): Promise<IUser> {
    // Using validateStatus: null to bypass interceptors for unauthorized errors.
    return this.get("/api/users/me/", { validateStatus: null })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async getCurrentUserProfile(): Promise<TUserProfile> {
    return this.get("/api/users/me/profile/")
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }
  async updateCurrentUserProfile(data: any): Promise<any> {
    return this.patch("/api/users/me/profile/", data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async getCurrentUserAccounts(): Promise<any> {
    return this.get("/api/users/me/accounts/")
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async currentUserInstanceAdminStatus(): Promise<IInstanceAdminStatus> {
    return this.get("/api/users/me/instance-admin/")
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async currentUserSettings(bustCache: boolean = false): Promise<IUserSettings> {
    const url = bustCache ? `/api/users/me/settings/?t=${Date.now()}` : "/api/users/me/settings/";
    return this.get(url)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async currentUserEmailNotificationSettings(): Promise<IUserEmailNotificationSettings> {
    return this.get("/api/users/me/notification-preferences/")
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async updateUser(data: Partial<IUser>): Promise<any> {
    return this.patch("/api/users/me/", data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async updateUserOnBoard(): Promise<any> {
    return this.patch("/api/users/me/onboard/", {
      is_onboarded: true,
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async updateUserTourCompleted(): Promise<any> {
    return this.patch("/api/users/me/tour-completed/", {
      is_tour_completed: true,
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async updateCurrentUserEmailNotificationSettings(data: Partial<IUserEmailNotificationSettings>): Promise<any> {
    return this.patch("/api/users/me/notification-preferences/", data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async changePassword(token: string, data: { old_password?: string; new_password: string }): Promise<any> {
    return this.post(`/auth/change-password/`, data, {
      headers: {
        "X-CSRFTOKEN": token,
      },
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getUserProfileData(workspaceSlug: string, userId: string): Promise<IUserProfileData> {
    return this.get(`/api/workspaces/${workspaceSlug}/user-stats/${userId}/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getUserProfileProjectsSegregation(
    workspaceSlug: string,
    userId: string
  ): Promise<IUserProfileProjectSegregation> {
    return this.get(`/api/workspaces/${workspaceSlug}/user-profile/${userId}/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getUserProfileActivity(
    workspaceSlug: string,
    userId: string,
    params: {
      per_page: number;
      cursor?: string;
    }
  ): Promise<IUserActivityResponse> {
    return this.get(`/api/workspaces/${workspaceSlug}/user-activity/${userId}/`, {
      params,
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async downloadProfileActivity(
    workspaceSlug: string,
    userId: string,
    data: {
      date: string;
    }
  ): Promise<any> {
    return this.post(`/api/workspaces/${workspaceSlug}/user-activity/${userId}/export/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getUserProfileIssues(
    workspaceSlug: string,
    userId: string,
    params: any,
    config = {}
  ): Promise<TIssuesResponse> {
    return this.get(
      `/api/workspaces/${workspaceSlug}/user-issues/${userId}/`,
      {
        params,
      },
      config
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async deactivateAccount() {
    return this.delete(`/api/users/me/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async leaveWorkspace(workspaceSlug: string) {
    return this.post(`/api/workspaces/${workspaceSlug}/members/leave/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async joinProject(workspaceSlug: string, project_ids: string[]): Promise<any> {
    return this.post(`/api/users/me/workspaces/${workspaceSlug}/projects/invitations/`, { project_ids })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async leaveProject(workspaceSlug: string, projectId: string) {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/members/leave/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async checkEmail(token: string, email: string): Promise<IEmailCheckResponse> {
    return this.post(
      "/auth/email-check/",
      { email },
      {
        headers: {
          "X-CSRFTOKEN": token,
        },
      }
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async generateEmailCode(data: { email: string }): Promise<any> {
    return this.post("/api/users/me/email/generate-code/", data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async verifyEmailCode(data: { email: string; code: string }): Promise<any> {
    return this.patch("/api/users/me/email/", data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}

const userService = new UserService();

export default userService;
