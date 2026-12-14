/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IWorkflowTemplate } from "@plane/types";

export type TemplateStatusFilter = "all" | "active" | "inactive";

type SearchableTemplate = Pick<IWorkflowTemplate, "name" | "code" | "description" | "is_active">;

function normalizeSearch(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
}

export function filterWorkflowTemplates<T extends SearchableTemplate>(
  templates: readonly T[],
  query: string,
  status: TemplateStatusFilter
): T[] {
  const terms = normalizeSearch(query).trim().split(/\s+/).filter(Boolean);
  return templates.filter((template) => {
    if (status !== "all" && template.is_active !== (status === "active")) return false;
    if (!terms.length) return true;

    const text = normalizeSearch([template.name, template.code, template.description].join(" "));
    return terms.every((term) => text.includes(term));
  });
}
