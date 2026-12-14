/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import type { MouseEvent, ReactElement, ReactNode } from "react";
import { observer } from "mobx-react";
import { useNavigate } from "react-router";
import { FileCheck2 } from "lucide-react";
import type { TIssueServiceType } from "@plane/types";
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
  const navigate = useNavigate();
  const {
    issue: { getIssueById },
  } = useIssueDetail(issueServiceType);

  const issue = getIssueById(issueId);
  const studioHref = `/${workspaceSlug}/workflows/new/?issueId=${encodeURIComponent(issueId)}&projectId=${encodeURIComponent(projectId)}&title=${encodeURIComponent(issue?.name ?? "")}`;

  const handleOpenStudio = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    navigate(studioHref);
  };

  if (customButton && React.isValidElement(customButton)) {
    return React.cloneElement(customButton as ReactElement<{ onClick?: (event: MouseEvent<HTMLElement>) => void }>, {
      onClick: handleOpenStudio,
    });
  }

  return (
    <button
      type="button"
      onClick={handleOpenStudio}
      disabled={disabled}
      aria-label="Trình ký liên phòng ban"
      className="inline-flex items-center justify-center rounded p-1 text-secondary transition-colors hover:bg-layer-1 hover:text-primary disabled:opacity-50"
    >
      {customButton ?? <FileCheck2 className="size-4" />}
    </button>
  );
});
