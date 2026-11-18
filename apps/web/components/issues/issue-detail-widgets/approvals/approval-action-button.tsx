/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { MouseEvent, ReactNode } from "react";
import { useState } from "react";
import { observer } from "mobx-react";
import { useSWRConfig } from "swr";
import { FileCheck2 } from "lucide-react";
import type { TIssueServiceType } from "@plane/types";
import { CreateApprovalModal } from "@/components/workflows/create-approval-modal";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";

interface IssueApprovalActionButtonProps {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  issueServiceType: TIssueServiceType;
  disabled?: boolean;
  customButton?: ReactNode;
}

export const IssueApprovalActionButton = observer(function IssueApprovalActionButton(
  props: IssueApprovalActionButtonProps
) {
  const { workspaceSlug, projectId, issueId, issueServiceType, disabled = false, customButton } = props;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { mutate } = useSWRConfig();
  const {
    issue: { getIssueById },
  } = useIssueDetail(issueServiceType);

  const issue = getIssueById(issueId);

  const handleOpen = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    setIsModalOpen(true);
  };

  return (
    <>
      <button type="button" onClick={handleOpen} disabled={disabled}>
        {customButton ?? <FileCheck2 className="size-4 text-secondary" />}
      </button>

      <CreateApprovalModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        defaultWorkspaceSlug={workspaceSlug}
        defaultProjectId={projectId}
        defaultIssueId={issueId}
        defaultTitle={issue?.name ?? ""}
        onCreated={async () => {
          await mutate(["WORKFLOW_ISSUE_APPROVALS", issueId]);
        }}
      />
    </>
  );
});
