/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "react-router";
import { CreateApprovalStudio } from "@/components/workflows";

export default function WorkspaceWorkflowsNewPage() {
  const { workspaceSlug } = useParams();
  return <CreateApprovalStudio workspaceSlug={workspaceSlug ?? ""} />;
}
