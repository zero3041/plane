/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import type { EditorRefApi } from "@plane/editor";
import { RichTextEditor } from "@/components/editor/rich-text";
import { PageToolbar } from "@/components/pages/editor/toolbar";

interface Props {
  id: string;
  initialHtml: string;
  placeholder: string;
  workspaceSlug: string;
  workspaceId: string;
  onChange: (html: string, markdown: string) => void;
}

export function WorkflowRichTextEditor({ id, initialHtml, placeholder, workspaceSlug, workspaceId, onChange }: Props) {
  const editorRef = useRef<EditorRefApi | null>(null);
  const [editor, setEditor] = useState<EditorRefApi | null>(null);

  return (
    <div className="workflow-ttr-editor overflow-hidden rounded-lg border border-subtle bg-surface-1">
      {editor && (
        <div className="border-b border-subtle bg-layer-1 px-2 py-1">
          <PageToolbar editorRef={editor} hideImage hideTypography />
        </div>
      )}
      <RichTextEditor
        ref={editorRef}
        id={id}
        editable
        workspaceSlug={workspaceSlug}
        workspaceId={workspaceId}
        initialValue={initialHtml || "<p></p>"}
        value={null}
        disabledExtensions={["image", "issue-embed"]}
        placeholder={placeholder}
        containerClassName="min-h-[180px] px-3 py-2"
        dragDropEnabled={false}
        onChange={(_content, html) => onChange(html, editorRef.current?.getMarkDown() ?? "")}
        handleEditorReady={(ready) => setEditor(ready ? editorRef.current : null)}
        searchMentionCallback={async () => ({})}
        uploadFile={async () => {
          throw new Error("Không hỗ trợ tải ảnh lên trong nội dung tờ trình.");
        }}
        duplicateFile={async () => {
          throw new Error("Không hỗ trợ sao chép ảnh trong nội dung tờ trình.");
        }}
      />
    </div>
  );
}
