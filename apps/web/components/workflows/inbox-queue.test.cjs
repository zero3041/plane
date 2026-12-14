/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const assert = require("node:assert/strict");
const { test } = require("node:test");

const items = Object.freeze([
  { id: "later", sla_due_at: "2026-12-04T08:00:00Z", updated_at: "2026-12-03T10:00:00Z", is_sla_breached: false },
  { id: "no-due-date", sla_due_at: null, updated_at: "2026-12-03T12:00:00Z", is_sla_breached: false },
  { id: "overdue", sla_due_at: "2026-12-03T08:00:00Z", updated_at: "2026-12-03T11:00:00Z", is_sla_breached: true },
]);
const ids = (result) => result.map((item) => item.id);

test("keeps the server order when using the default sort", async () => {
  const { getVisibleInboxItems } = await import("./inbox-queue.ts");
  assert.deepEqual(ids(getVisibleInboxItems(items, "default", false)), ["later", "no-due-date", "overdue"]);
});

test("puts the earliest deadline first and shows undated requests last", async () => {
  const { getVisibleInboxItems } = await import("./inbox-queue.ts");
  assert.deepEqual(ids(getVisibleInboxItems(items, "due", false)), ["overdue", "later", "no-due-date"]);
});

test("sorts requests by oldest update without changing the source order", async () => {
  const { getVisibleInboxItems } = await import("./inbox-queue.ts");
  assert.deepEqual(ids(getVisibleInboxItems(items, "oldest", false)), ["later", "overdue", "no-due-date"]);
  assert.deepEqual(ids(items), ["later", "no-due-date", "overdue"]);
});

test("filters overdue requests independently of the chosen sort", async () => {
  const { getVisibleInboxItems } = await import("./inbox-queue.ts");
  for (const sort of ["default", "due", "oldest"]) {
    assert.deepEqual(ids(getVisibleInboxItems(items, sort, true)), ["overdue"]);
  }
});
