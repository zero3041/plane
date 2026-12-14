/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "react-router";
import { ApprovalInstancePage } from "@/components/workflows";

export default function ApprovalInstanceStandalonePage() {
  const { instanceId } = useParams();
  return <ApprovalInstancePage instanceId={instanceId ?? ""} />;
}
