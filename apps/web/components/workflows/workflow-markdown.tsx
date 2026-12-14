/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Children, isValidElement } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const RICH_TEXT_FIELD_KEYS = new Set(["purpose", "proposal_content", "proposal_plan", "summary"]);

export function isWorkflowRichTextField(fieldKey: string): boolean {
  return RICH_TEXT_FIELD_KEYS.has(fieldKey.replace(/^form_data\./, ""));
}

export function WorkflowMarkdown({ content }: { content: string }) {
  return (
    <div className="workflow-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
          h1: ({ children }) => <h3 className="font-bold">{children}</h3>,
          h2: ({ children }) => <h3 className="font-bold">{children}</h3>,
          h3: ({ children }) => <h3 className="font-bold">{children}</h3>,
          ul: ({ children }) => (
            <ul className="workflow-markdown-list">
              {Children.map(children, (child) => {
                if (!isValidElement<{ children?: ReactNode }>(child)) return child;
                return (
                  <li className="workflow-markdown-list-item">
                    <span aria-hidden="true">−</span>
                    <div>{child.props.children}</div>
                  </li>
                );
              })}
            </ul>
          ),
          ol: ({ children }) => <ol className="list-decimal space-y-0.5 pl-4">{children}</ol>,
          blockquote: ({ children }) => <blockquote className="border-l-2 border-subtle pl-3">{children}</blockquote>,
          table: ({ children }) => (
            <div className="workflow-markdown-table-wrap">
              <table>{children}</table>
            </div>
          ),
          th: ({ children, style }) => <th style={style}>{children}</th>,
          td: ({ children, style }) => <td style={style}>{children}</td>,
          a: ({ children, href }) => (
            <a href={href} className="underline underline-offset-2">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
