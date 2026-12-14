/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import useSWR from "swr";
import { ExternalLink, FileCheck2, FileText, Lock } from "lucide-react";
import { Collapsible } from "@makeplane/propel/components/collapsible";
import { useTranslation } from "@plane/i18n";
import type { IApprovalInstanceDetail, TIssueServiceType } from "@plane/types";
import { ApprovalDecisionBar } from "@/components/workflows/approval-decision-bar";
import { ApprovalStepper } from "@/components/workflows/approval-stepper";
import { formatVndAmount, getInstanceStatusMeta, truncateHash } from "@/components/workflows/workflow-helpers";
import { useUser } from "@/hooks/store/user";
import { workflowService } from "@/services/workflow.service";
import { IssueApprovalActionButton } from "./approval-action-button";

interface ApprovalsCollapsibleProps {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled?: boolean;
  issueServiceType: TIssueServiceType;
}

export const ApprovalsCollapsible = observer(function ApprovalsCollapsible(props: ApprovalsCollapsibleProps) {
  const { workspaceSlug, projectId, issueId, disabled = false, issueServiceType } = props;
  const { t } = useTranslation();
  const { data: user } = useUser();
  const [isOpen, setIsOpen] = useState(true);
  const [selectedInstanceId, setSelectedInstanceId] = useState("");

  const { data: inboxData, mutate: mutateInbox } = useSWR(
    issueId ? ["WORKFLOW_ISSUE_APPROVALS", issueId] : null,
    () => workflowService.getInbox({ issue_id: issueId, tab: "all" }),
    { revalidateOnFocus: true }
  );

  const instances = useMemo(() => inboxData?.results ?? [], [inboxData?.results]);

  useEffect(() => {
    if (instances.length > 0 && !instances.some((item) => item.id === selectedInstanceId)) {
      setSelectedInstanceId(instances[0].id);
    }
  }, [instances, selectedInstanceId]);

  const activeSummary = instances.find((item) => item.id === selectedInstanceId) ?? instances[0];

  const { data: activeDetail, mutate: mutateDetail } = useSWR(
    activeSummary?.id ? ["WORKFLOW_INSTANCE", activeSummary.id] : null,
    () => workflowService.getInstance(activeSummary!.id),
    { revalidateOnFocus: true }
  );

  if (instances.length === 0) {
    return null;
  }

  const handleUpdated = async (updated: IApprovalInstanceDetail) => {
    await Promise.all([mutateDetail(updated, { revalidate: false }), mutateInbox()]);
  };

  const latestRound = activeDetail?.rounds[activeDetail.rounds.length - 1];
  const statusMeta = activeSummary ? getInstanceStatusMeta(activeSummary.status) : null;

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <span className="inline-flex items-center gap-2">
          <FileCheck2 className="size-4 text-accent-primary" aria-hidden="true" />
          <span>{t("home.workflows.issue_section_title")}</span>
          <span className="rounded bg-layer-1 px-1.5 py-0.5 text-caption-sm-semibold text-secondary">
            {instances.length}
          </span>
        </span>
      }
      trailing={
        isOpen && !disabled ? (
          <IssueApprovalActionButton
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            issueId={issueId}
            issueServiceType={issueServiceType}
            disabled={disabled}
          />
        ) : undefined
      }
    >
      <div className="space-y-3 pt-2 pb-4">
        {instances.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {instances.map((inst) => {
              const isSelected = inst.id === activeSummary?.id;
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => setSelectedInstanceId(inst.id)}
                  className={`rounded-md border px-2.5 py-1 text-caption-md-medium transition-colors ${
                    isSelected
                      ? "border-accent-strong bg-accent-subtle text-accent-primary"
                      : "border-subtle bg-surface-1 text-secondary hover:bg-layer-1"
                  }`}
                >
                  {inst.reference_code} · Lần {inst.current_round_number}
                </button>
              );
            })}
          </div>
        )}

        {activeSummary?.is_data_locked && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-accent-strong/40 bg-accent-subtle p-3"
          >
            <Lock className="mt-0.5 size-4 shrink-0 text-accent-primary" aria-hidden="true" />
            <p className="text-caption-md-medium text-accent-primary">
              {t("home.workflows.data_locked_banner", {
                round: activeSummary.current_round_number,
                hash: truncateHash(activeSummary.latest_snapshot_sha256, 10),
              })}
            </p>
          </div>
        )}

        {activeSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface-2 px-3.5 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-caption-md-semibold text-primary">{activeSummary.reference_code}</span>
                {statusMeta && (
                  <span className={`rounded-full border px-2 py-0.5 text-caption-sm-medium ${statusMeta.badgeClass}`}>
                    {statusMeta.label}
                  </span>
                )}
                <span className="text-caption-md-semibold text-accent-primary tabular-nums">
                  {formatVndAmount(activeSummary.total_amount, activeSummary.currency)}
                </span>
              </div>
              <p className="truncate text-body-xs-medium text-primary">{activeSummary.title}</p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                to={`/${workspaceSlug}/workflows/${activeSummary.id}/voucher/`}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2.5 py-1.5 text-caption-md-medium text-accent-primary hover:bg-accent-subtle"
              >
                <FileText className="size-3" aria-hidden="true" />
                <span>Phiếu trình A4</span>
              </Link>

              <Link
                to={`/${workspaceSlug}/workflows/${encodeURIComponent(activeSummary.id)}/`}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2.5 py-1.5 text-caption-md-medium text-secondary hover:bg-layer-1 hover:text-primary"
              >
                <span>Xem chi tiết trình ký</span>
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {activeDetail && (
          <>
            <ApprovalDecisionBar
              instance={activeDetail}
              currentUserId={user?.id}
              workspaceSlug={workspaceSlug}
              voucherHref={`/${workspaceSlug}/workflows/${activeDetail.id}/voucher/`}
              onUpdated={handleUpdated}
              compact
            />
            <ApprovalStepper round={latestRound} hasAdvisoryNotes={activeDetail.has_advisory_notes} compact />
          </>
        )}
      </div>
    </Collapsible>
  );
});
