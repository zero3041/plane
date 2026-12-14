/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "react-router";
import { VoucherPageView } from "@/components/workflows";

export default function WorkspaceWorkflowVoucherPage() {
  const { workspaceSlug, instanceId } = useParams();
  return <VoucherPageView instanceId={instanceId ?? ""} workspaceSlug={workspaceSlug ?? ""} />;
}
