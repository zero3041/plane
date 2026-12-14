/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TInboxSort = "default" | "due" | "oldest";

interface InboxQueueItem {
  sla_due_at: string | null;
  updated_at: string;
  is_sla_breached: boolean;
}

function deadline(value: string | null): number {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? timestamp : Infinity;
}

export function getVisibleInboxItems<T extends InboxQueueItem>(
  items: readonly T[],
  sort: TInboxSort,
  overdueOnly: boolean
): readonly T[] {
  const visible = overdueOnly ? items.filter((item) => item.is_sla_breached) : items;
  if (sort === "default") return visible;

  // oxlint-disable-next-line unicorn/no-array-sort -- The web TypeScript target is ES2022. Sort a copy.
  return [...visible].sort(
    sort === "due"
      ? (a, b) => deadline(a.sla_due_at) - deadline(b.sla_due_at)
      : (a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at)
  );
}
