/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { IApprovalNodeInstance, IApprovalRound, IApprovalStageInstance, IApprovalTask } from "@plane/types";
import {
  extractAdvisoryCallouts,
  formatDateTimeVi,
  formatSlaStatus,
  getActionTypeLabel,
  getDecisionMeta,
  getQuorumBadgeInfo,
  getSigningLevelLabel,
  getStageStatusMeta,
  getStepUpBadgeLabel,
  sortByNumber,
  truncateHash,
} from "./workflow-helpers";

interface ApprovalStepperProps {
  round: IApprovalRound | undefined;
  hasAdvisoryNotes?: boolean;
  compact?: boolean;
}

function StageStatusIcon({ status }: { status: IApprovalStageInstance["status"] }) {
  if (status === "COMPLETED") {
    return <CheckCircle2 className="size-4 shrink-0 text-success-primary" aria-hidden="true" />;
  }
  if (status === "REJECTED") {
    return <XCircle className="size-4 shrink-0 text-danger-primary" aria-hidden="true" />;
  }
  if (status === "RETURNED") {
    return <AlertTriangle className="size-4 shrink-0 text-warning-primary" aria-hidden="true" />;
  }
  return <Clock className="size-4 shrink-0 text-accent-primary" aria-hidden="true" />;
}

function TaskRow({ task }: { task: IApprovalTask }) {
  const decisionMeta = getDecisionMeta(task.decision);
  const stepUpLabel = getStepUpBadgeLabel(task.step_up_method);
  const actorName = task.acted_by_user?.display_name || task.assigned_user.display_name;

  return (
    <div
      className={`rounded-lg border p-2.5 text-left transition-colors ${
        task.is_actionable_by_me ? "border-accent-strong bg-accent-subtle/30" : "border-subtle bg-surface-1"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-body-xs-medium text-primary">{actorName}</span>
            {task.assigned_user.job_title && (
              <span className="text-caption-md-regular text-tertiary">· {task.assigned_user.job_title}</span>
            )}
            {task.task_role === "CONSULTANT" && (
              <span className="rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-medium text-secondary">
                Chuyên gia tham vấn
              </span>
            )}
            {task.is_actionable_by_me && (
              <span className="rounded bg-accent-subtle px-1.5 py-0.5 text-caption-sm-medium text-accent-primary">
                Đến lượt bạn
              </span>
            )}
          </div>
          {task.delegated_from_user && (
            <p className="flex items-center gap-1 text-caption-md-medium text-accent-primary">
              <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Duyệt thay theo ủy quyền của {task.delegated_from_user.display_name}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {stepUpLabel && (
            <span className="inline-flex items-center gap-1 rounded border border-subtle bg-layer-1 px-1.5 py-0.5 text-caption-sm-medium text-primary">
              <ShieldCheck className="size-3 shrink-0 text-success-primary" aria-hidden="true" />
              {stepUpLabel}
            </span>
          )}
          <span className={`rounded-full px-2 py-0.5 text-caption-sm-medium ${decisionMeta.badgeClass}`}>
            {decisionMeta.label}
          </span>
        </div>
      </div>

      {task.comment && (
        <p className="mt-1.5 rounded bg-layer-1 px-2.5 py-1.5 text-caption-md-regular whitespace-pre-wrap text-secondary">
          “{task.comment}”
        </p>
      )}

      {(task.decided_at || task.signed_snapshot_sha256 || task.signature_image_data_url) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-caption-sm-regular text-tertiary">
          <div className="flex flex-wrap items-center gap-2">
            {task.decided_at && <span>Lúc {formatDateTimeVi(task.decided_at)}</span>}
            {task.signed_snapshot_sha256 && (
              <span className="font-mono">Mã băm #{truncateHash(task.signed_snapshot_sha256, 8)}</span>
            )}
          </div>
          {task.signature_image_data_url && (
            <img
              src={task.signature_image_data_url}
              alt={`Chữ ký của ${actorName}`}
              className="h-7 max-w-24 rounded border border-subtle bg-white object-contain px-1"
            />
          )}
        </div>
      )}
    </div>
  );
}

function DepartmentNodeCard({ node }: { node: IApprovalNodeInstance }) {
  const deptTitle = node.department_workspace?.name || node.department_label || node.node_name;
  const nodeStatus = getStageStatusMeta(node.status);
  const quorumInfo = getQuorumBadgeInfo(
    node.quorum_mode,
    node.quorum_required,
    node.is_advisory_only,
    node.is_mandatory_veto
  );

  return (
    <div className={`space-y-3 rounded-xl border bg-surface-2 p-3.5 ${nodeStatus.cardBorderClass}`}>
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Building2 className="size-4 shrink-0 text-secondary" aria-hidden="true" />
            <h4 className="truncate text-body-sm-semibold text-primary">{deptTitle}</h4>
          </div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption-sm-medium ${nodeStatus.badgeClass}`}>
            {nodeStatus.label}
          </span>
        </div>

        {node.node_name && node.node_name !== deptTitle && (
          <p className="text-caption-md-regular text-secondary">{node.node_name}</p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="rounded bg-accent-subtle px-2 py-0.5 text-caption-sm-medium text-accent-primary">
            {getActionTypeLabel(node.action_type)}
          </span>
          {quorumInfo.badges.map((badge) => (
            <span key={badge.text} className={`rounded px-2 py-0.5 text-caption-sm-medium ${badge.className}`}>
              {badge.text}
            </span>
          ))}
          <span className="rounded border border-subtle bg-surface-1 px-1.5 py-0.5 text-caption-sm-regular text-tertiary">
            {getSigningLevelLabel(node.signing_level)}
          </span>
        </div>
      </div>

      {node.tasks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-subtle px-3 py-2 text-caption-md-regular text-tertiary">
          Chưa phân bổ người ký cho phòng ban này.
        </p>
      ) : (
        <div className="space-y-2">
          {node.tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ApprovalStepper({ round, hasAdvisoryNotes = false, compact = false }: ApprovalStepperProps) {
  if (!round) {
    return (
      <div className="rounded-xl border border-dashed border-subtle p-6 text-center text-body-sm-regular text-tertiary">
        Phiếu trình ký chưa được gửi luân chuyển (Bản nháp).
      </div>
    );
  }

  const orderedStages = sortByNumber(round.stages, (s) => s.sequence_order);
  const advisoryCallouts = extractAdvisoryCallouts(round);
  const showAdvisoryBanner = advisoryCallouts.length > 0 || hasAdvisoryNotes;

  return (
    <div className="space-y-4">
      {showAdvisoryBanner && (
        <div
          role="region"
          aria-label="Ý kiến tham mưu lưu ý trình Ban Giám Đốc"
          className="border-warning-primary/40 rounded-xl border bg-warning-subtle p-4"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-body-sm-semibold text-warning-primary">
                Lưu ý tham gia ý kiến và đề xuất chuyên môn trình cấp phê duyệt
              </p>
              {advisoryCallouts.length > 0 ? (
                <ul className="space-y-1.5">
                  {advisoryCallouts.map((callout) => (
                    <li
                      key={callout.taskId}
                      className="border-warning-primary/20 rounded-lg border bg-surface-1/90 px-3 py-2 text-body-xs-regular text-primary"
                    >
                      <span className="font-semibold">{callout.departmentName}</span>{" "}
                      <span className="text-secondary">({callout.actorName}):</span> “{callout.comment}”
                      {callout.decidedAt && (
                        <span className="ml-2 text-caption-sm-regular text-tertiary">
                          · {formatDateTimeVi(callout.decidedAt)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body-xs-regular text-secondary">
                  Hồ sơ có ý kiến lưu ý từ phòng ban tham mưu. Đề nghị xem kỹ trước khi ký duyệt chính thức.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto pb-2">
        <div
          className={`flex flex-col gap-4 ${compact ? "lg:flex-row lg:items-stretch" : "xl:flex-row xl:items-stretch"}`}
        >
          {orderedStages.map((stage, stageIdx) => {
            const stageMeta = getStageStatusMeta(stage.status);
            const slaInfo = formatSlaStatus(stage.sla_due_at, stage.sla_breached_at, stage.status);

            return (
              <div key={stage.id} className="flex flex-1 flex-col gap-3 xl:flex-row xl:items-stretch">
                <section
                  aria-label={`Bước ${stage.sequence_order}: ${stage.name}`}
                  className={`flex min-w-72 flex-1 flex-col rounded-xl border bg-surface-1 p-4 ${stageMeta.cardBorderClass}`}
                >
                  <header className="mb-3 space-y-2 border-b border-subtle pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StageStatusIcon status={stage.status} />
                        <span className="text-caption-md-semibold tracking-wide text-accent-primary uppercase">
                          Bước {stage.sequence_order}
                        </span>
                      </div>
                      <span className={`rounded-full px-2.5 py-0.5 text-caption-sm-medium ${stageMeta.badgeClass}`}>
                        {stageMeta.label}
                      </span>
                    </div>

                    <h3 className="text-body-md-semibold text-primary">{stage.name}</h3>

                    <div className="flex flex-wrap items-center gap-2">
                      {stage.nodes.length > 1 && (
                        <span className="rounded bg-layer-1 px-2 py-0.5 text-caption-sm-medium text-secondary">
                          Song song {stage.nodes.length} phòng ban
                        </span>
                      )}
                      {slaInfo ? (
                        <span className={`rounded px-2 py-0.5 text-caption-sm-medium ${slaInfo.badgeClass}`}>
                          {slaInfo.label}
                        </span>
                      ) : (
                        stage.sla_hours > 0 && (
                          <span className="text-caption-sm-regular text-tertiary">
                            Thời hạn xử lý: {stage.sla_hours} giờ
                          </span>
                        )
                      )}
                    </div>
                  </header>

                  <div className="flex flex-1 flex-col gap-3">
                    {stage.nodes.map((node) => (
                      <DepartmentNodeCard key={node.id} node={node} />
                    ))}
                  </div>
                </section>

                {stageIdx < orderedStages.length - 1 && (
                  <div className="hidden items-center justify-center xl:flex" aria-hidden="true">
                    <ArrowRight className="size-5 text-tertiary" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
