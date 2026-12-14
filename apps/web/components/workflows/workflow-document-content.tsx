/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { RichTextEditor } from "@/components/editor/rich-text";
import { WorkflowMarkdown } from "./workflow-markdown";

interface Props {
  id: string;
  content: string;
  html?: string;
  workspaceSlug?: string;
  workspaceId?: string;
}

export function WorkflowDocumentContent({ id, content, html, workspaceSlug = "", workspaceId = "" }: Props) {
  if (!html) return <WorkflowMarkdown content={content} />;
  const editorId = id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");

  return (
    <div className="workflow-rich-text-content min-w-0">
      <RichTextEditor
        id={editorId}
        editable={false}
        workspaceSlug={workspaceSlug}
        workspaceId={workspaceId}
        initialValue={html}
        value={html}
        disabledExtensions={["image", "issue-embed"]}
        dragDropEnabled={false}
        containerClassName="!p-0 !pb-0 !pl-0"
        editorClassName="workflow-rich-text-prose"
      />
    </div>
  );
}
