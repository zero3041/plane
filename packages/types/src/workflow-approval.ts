/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TWorkflowEntityScope = "ISSUE" | "PAGE" | "DNTT" | "STANDALONE";

export type TApprovalInstanceStatus =
  | "DRAFT"
  | "PENDING"
  | "CLARIFICATION_NEEDED"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "WITHDRAWN";

export type TApprovalStageStatus = "UPCOMING" | "ACTIVE" | "COMPLETED" | "RETURNED" | "SKIPPED";

export type TApprovalStepActionType = "REVIEW_INITIAL" | "CO_SIGN_ADVISORY" | "FINAL_APPROVE" | "CLERICAL_SEAL";

export type TApprovalQuorumMode = "ALL" | "ANY_ONE" | "COUNT" | "MAJORITY";

export type TApprovalSigningLevel = "L1_INTERNAL" | "L2_PDF_STAMP" | "L3_CA_DIGITAL";

export type TApprovalResolverType =
  | "DIRECT_MANAGER"
  | "ORIGIN_WORKSPACE_ADMIN"
  | "TARGET_WORKSPACE_ADMIN"
  | "TARGET_WORKSPACE_MEMBER"
  | "PROJECT_LEAD"
  | "EXPLICIT_USERS";

export type TApprovalDecision =
  | "PENDING"
  | "INITIALED"
  | "APPROVED"
  | "ADVISORY_NOTED"
  | "CHANGES_REQUESTED"
  | "RETURNED_PREV_STEP"
  | "REJECTED"
  | "SUPERSEDED"
  | "WITHDRAWN";

export type TStepUpAuthMethod = "NONE" | "PASSWORD" | "PIN" | "TOTP" | "SMARTCA" | "MYSIGN" | "USB_TOKEN";

export type TCaProvider = "NONE" | "VNPT_SMARTCA" | "VIETTEL_MYSIGN" | "USB_TOKEN";

export type TApprovalInboxTab = "actionable" | "waiting" | "submitted" | "delegated" | "completed" | "all";

export interface IWorkflowNodeDefinition {
  key: string;
  name: string;
  department_workspace_slug?: string | null;
  department_label?: string;
  action_type: TApprovalStepActionType;
  quorum_mode: TApprovalQuorumMode;
  quorum_required?: number;
  is_advisory_only?: boolean;
  is_mandatory_veto?: boolean;
  is_locked_governance?: boolean;
  signing_level: TApprovalSigningLevel;
  resolver_type: TApprovalResolverType;
  explicit_user_ids?: string[];
  min_amount?: number | null;
}

export interface IWorkflowStageDefinition {
  sequence_order: number;
  name: string;
  sla_hours?: number;
  min_amount?: number | null;
  require_executive?: boolean;
  nodes: IWorkflowNodeDefinition[];
}

export interface IWorkflowFormFieldSchema {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "date" | "select";
  required?: boolean;
  options?: string[];
}

export interface IWorkflowTemplate {
  id: string;
  code: string;
  name: string;
  description: string;
  entity_scope: TWorkflowEntityScope;
  is_system: boolean;
  is_active: boolean;
  latest_version_number: number;
  active_version_id: string | null;
  stages: IWorkflowStageDefinition[];
  form_schema: IWorkflowFormFieldSchema[];
  created_at: string;
  updated_at: string;
}

export interface IWorkflowTemplatePayload {
  code: string;
  name: string;
  description?: string;
  entity_scope: TWorkflowEntityScope;
  is_active?: boolean;
  stages: IWorkflowStageDefinition[];
  form_schema?: IWorkflowFormFieldSchema[];
}

export interface IApprovalUserSummary {
  id: string;
  display_name: string;
  email: string;
  avatar_url?: string | null;
  job_title?: string;
  employee_code?: string;
  department_name?: string;
  workspace_slugs?: string[];
  is_management?: boolean;
}

export interface IApprovalWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  members_count?: number;
  managers?: IApprovalUserSummary[];
}

export interface IWorkflowDirectoryResponse {
  workspaces: IApprovalWorkspaceSummary[];
  users: IApprovalUserSummary[];
  my_full_name?: string;
  my_primary_workspace_slug?: string | null;
  my_workspace_slugs?: string[];
  my_direct_manager?: IApprovalUserSummary | null;
}

export interface IApprovalAttachmentDigest {
  asset_id: string;
  filename: string;
  size: number;
  sha256: string;
  content_type?: string;
  download_url?: string;
}

export interface IApprovalRelatedDocument {
  instance_id: string;
  reference_code: string;
  title: string;
  document_number: string;
  template_name: string;
  origin_department: string;
  approved_at: string;
  snapshot_sha256: string;
  verification_token: string;
}

export interface IApprovalFieldDiffItem {
  field: string;
  old_value: unknown;
  new_value: unknown;
}

export interface IApprovalTask {
  id: string;
  node_instance_id: string;
  assigned_user: IApprovalUserSummary;
  delegated_from_user: IApprovalUserSummary | null;
  acted_by_user: IApprovalUserSummary | null;
  task_role: "PRIMARY" | "DELEGATE" | "CONSULTANT";
  decision: TApprovalDecision;
  comment: string;
  step_up_method: TStepUpAuthMethod;
  signed_snapshot_sha256: string;
  signature_image_data_url?: string | null;
  decided_at: string | null;
  is_actionable_by_me: boolean;
}

export interface IApprovalNodeInstance {
  id: string;
  node_key: string;
  node_name: string;
  department_workspace: IApprovalWorkspaceSummary | null;
  department_label: string;
  action_type: TApprovalStepActionType;
  quorum_mode: TApprovalQuorumMode;
  quorum_required: number;
  is_advisory_only: boolean;
  is_mandatory_veto: boolean;
  signing_level: TApprovalSigningLevel;
  status: TApprovalStageStatus | "REJECTED";
  tasks: IApprovalTask[];
}

export interface IApprovalStageInstance {
  id: string;
  sequence_order: number;
  name: string;
  status: TApprovalStageStatus | "REJECTED";
  sla_hours: number;
  sla_due_at: string | null;
  sla_breached_at: string | null;
  nodes: IApprovalNodeInstance[];
}

export interface IApprovalClarificationItem {
  id: string;
  author: IApprovalUserSummary;
  message: string;
  is_response: boolean;
  created_at: string;
}

export interface IApprovalRound {
  id: string;
  round_number: number;
  submitted_by: IApprovalUserSummary;
  submitted_at: string;
  data_snapshot: Record<string, unknown>;
  attachments_manifest: IApprovalAttachmentDigest[];
  diff_from_previous: IApprovalFieldDiffItem[];
  snapshot_sha256: string;
  stages: IApprovalStageInstance[];
  clarifications: IApprovalClarificationItem[];
}

export interface IApprovalAuditLogEntry {
  id: number | string;
  round_number: number;
  actor: IApprovalUserSummary | null;
  event_type: string;
  payload: Record<string, unknown>;
  prev_entry_hash: string;
  entry_hash: string;
  created_at: string;
}

export interface IApprovalInstanceSummary {
  id: string;
  reference_code: string;
  title: string;
  summary: string;
  template_id: string;
  template_code: string;
  template_name: string;
  version_number: number;
  entity_scope: TWorkflowEntityScope;
  origin_workspace: IApprovalWorkspaceSummary | null;
  origin_project_id: string | null;
  origin_project_identifier: string | null;
  issue_id: string | null;
  issue_sequence_id: number | null;
  page_id: string | null;
  dntt_reference_number: string;
  total_amount: string;
  currency: string;
  status: TApprovalInstanceStatus;
  current_round_number: number;
  current_stage_name: string | null;
  is_data_locked: boolean;
  latest_snapshot_sha256: string;
  verification_token: string;
  submitted_by: IApprovalUserSummary;
  my_actionable_task_id: string | null;
  my_action_type: TApprovalStepActionType | null;
  has_advisory_notes: boolean;
  can_trash?: boolean;
  can_share?: boolean;
  sla_due_at: string | null;
  is_sla_breached: boolean;
  created_at: string;
  updated_at: string;
}

export interface IApprovalInstanceDetail extends IApprovalInstanceSummary {
  document_number: string;
  form_data: Record<string, unknown>;
  custom_stages: IWorkflowStageDefinition[];
  rounds: IApprovalRound[];
  audit_logs: IApprovalAuditLogEntry[];
  audit_chain_valid: boolean;
}

export interface IApprovalInboxResponse {
  counts: {
    actionable: number;
    waiting: number;
    submitted: number;
    delegated: number;
    completed: number;
    all: number;
  };
  results: IApprovalInstanceSummary[];
  selected_instance_detail?: IApprovalInstanceDetail | null;
  selected_instance_voucher?: IApprovalVoucherResponse | null;
}

export interface ITrashedApprovalDraft extends Pick<
  IApprovalInstanceSummary,
  "id" | "reference_code" | "title" | "origin_workspace"
> {
  trashed_at: string;
}

export interface IApprovalTrashResponse {
  results: ITrashedApprovalDraft[];
}

export interface IApprovalAccessGrant {
  id: string;
  scope: "company" | "department" | "instance";
  user: IApprovalUserSummary;
  workspace: IApprovalWorkspaceSummary | null;
}

export interface IApprovalAccessList {
  grants: IApprovalAccessGrant[];
}

export interface IWorkflowScopeAccess extends IApprovalAccessList {
  can_manage_scopes: boolean;
}

export type TApprovalScopeGrantPayload =
  | { scope: "company"; user_id: string }
  | { scope: "department"; user_id: string; workspace_id: string };

export interface ICreateApprovalInstancePayload {
  template_id: string;
  title: string;
  summary?: string;
  origin_workspace_slug?: string | null;
  origin_project_id?: string | null;
  issue_id?: string | null;
  page_id?: string | null;
  dntt_reference_number?: string;
  total_amount?: string | number;
  require_executive?: boolean;
  form_data?: Record<string, unknown>;
  custom_stages?: IWorkflowStageDefinition[];
  node_approver_overrides?: Record<string, string[]>;
  submit_immediately?: boolean;
}

export interface IResubmitApprovalPayload {
  title?: string;
  summary?: string;
  dntt_reference_number?: string;
  total_amount?: string | number;
  require_executive?: boolean;
  form_data?: Record<string, unknown>;
  custom_stages?: IWorkflowStageDefinition[];
  comment?: string;
}

export interface IApprovalDecisionPayload {
  decision: Exclude<TApprovalDecision, "PENDING" | "SUPERSEDED" | "WITHDRAWN">;
  comment?: string;
  document_number?: string;
  expected_snapshot_hash: string;
  step_up_method?: TStepUpAuthMethod;
  step_up_code?: string;
  signature_image_data_url?: string;
}

export interface IApprovalClarifyPayload {
  message: string;
  is_response?: boolean;
}

export interface IApprovalConsultPayload {
  consultant_user_id: string;
  note?: string;
}

export interface IUserSignatureProfile {
  has_pin: boolean;
  has_totp: boolean;
  totp_provisioning_uri?: string | null;
  job_title: string;
  department_name: string;
  initials_data_url: string;
  signature_data_url: string;
  ca_provider: TCaProvider;
  ca_Watch_identifier?: string;
  updated_at: string | null;
}

export interface IUserSignatureProfilePayload {
  job_title?: string;
  department_name?: string;
  initials_data_url?: string;
  signature_data_url?: string;
  new_pin?: string;
  current_password?: string;
  enable_new_totp?: boolean;
  ca_provider?: TCaProvider;
}

export interface IApprovalDelegation {
  id: string;
  delegator: IApprovalUserSummary;
  delegatee: IApprovalUserSummary;
  template_id: string | null;
  template_name: string | null;
  valid_from: string;
  valid_until: string;
  reason: string;
  is_active: boolean;
  created_at: string;
}

export interface IApprovalDelegationPayload {
  delegatee_id: string;
  template_id?: string | null;
  valid_from: string;
  valid_until: string;
  reason: string;
}

export interface IApprovalVoucherSignatureCell {
  stage_order: number;
  stage_name: string;
  node_name: string;
  department_name: string;
  action_type: TApprovalStepActionType;
  signer_name: string;
  signer_email: string;
  signer_job_title: string;
  delegated_from_name: string | null;
  decision: TApprovalDecision;
  comment: string;
  step_up_method: TStepUpAuthMethod;
  signature_data_url: string;
  signed_at: string | null;
  signed_snapshot_sha256: string;
}

export interface IApprovalVoucherRouteNode {
  node_name: string;
  department_name: string;
  status: TApprovalStageStatus | "REJECTED";
  action_type: TApprovalStepActionType;
  signing_level: TApprovalSigningLevel;
  is_mandatory_veto: boolean;
  tasks: Array<{
    task_role: "PRIMARY" | "DELEGATE";
    decision: TApprovalDecision;
    signer_name: string;
    signer_job_title: string;
    delegated_from_name: string | null;
    comment: string;
    signature_data_url: string;
    signed_at: string | null;
  }>;
}

export interface IApprovalVoucherRouteStage {
  stage_order: number;
  stage_name: string;
  status: TApprovalStageStatus | "REJECTED";
  sla_hours: number;
  nodes: IApprovalVoucherRouteNode[];
}

export interface IApprovalVoucherResponse {
  reference_code: string;
  document_number: string;
  title: string;
  summary: string;
  template_code: string;
  template_name: string;
  status: TApprovalInstanceStatus;
  origin_department: string;
  project_identifier: string | null;
  issue_identifier: string | null;
  dntt_reference_number: string;
  total_amount: string;
  currency: string;
  submitted_by: IApprovalUserSummary;
  submitted_at: string | null;
  round_number: number;
  form_data: Record<string, unknown>;
  attachments_manifest: IApprovalAttachmentDigest[];
  advisory_notes: Array<{
    department: string;
    author_name: string;
    comment: string;
    created_at: string | null;
  }>;
  signatures: IApprovalVoucherSignatureCell[];
  approval_route: IApprovalVoucherRouteStage[];
  snapshot_sha256: string;
  ledger_head_hash: string;
  audit_entries_count: number;
  audit_chain_valid: boolean;
  verification_token: string;
  verification_path: string;
  qr_svg: string;
  seal_hmac: string;
  generated_at: string;
}

export interface IPublicApprovalVerificationResponse {
  verified: boolean;
  hash_matches_query: boolean | null;
  audit_chain_valid: boolean;
  reference_code: string;
  document_number: string;
  title: string;
  template_name: string;
  origin_department: string;
  status: TApprovalInstanceStatus;
  round_number: number;
  total_amount: string;
  currency: string;
  snapshot_sha256: string;
  ledger_head_hash: string;
  audit_entries_count: number;
  submitted_by_name: string;
  submitted_at: string | null;
  signatures: Array<{
    stage_name: string;
    department_name: string;
    action_type: TApprovalStepActionType;
    signer_name: string;
    signer_job_title: string;
    delegated_from_name: string | null;
    decision: TApprovalDecision;
    step_up_method: TStepUpAuthMethod;
    signed_at: string | null;
  }>;
}
