/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams, useSearchParams } from "react-router";
import { PublicWorkflowVerificationPage } from "@/components/workflows/public-verification-page";

export default function WorkflowPublicVerifyRoute() {
  const { token } = useParams();
  const [searchParams] = useSearchParams();

  return <PublicWorkflowVerificationPage token={token ?? ""} hashQuery={searchParams.get("h") ?? searchParams.get("hash")} />;
}
