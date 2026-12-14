/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const assert = require("node:assert/strict");
const { test } = require("node:test");

const templates = Object.freeze([
  { name: "Đề nghị thanh toán", code: "DNTT", description: "Chi phí vận hành", is_active: true },
  { name: "Biên bản bàn giao", code: "BBBG", description: "Nghiệm thu và bàn giao", is_active: false },
  { name: "Tờ trình đầu tư", code: "TTDT", description: "Đề xuất đầu tư hạ tầng", is_active: true },
]);

test("matches Vietnamese accents, đ, and case in names and descriptions", async () => {
  const { filterWorkflowTemplates } = await import("./template-library.ts");
  assert.deepEqual(filterWorkflowTemplates(templates, "DE NGHI", "all"), [templates[0]]);
  assert.deepEqual(filterWorkflowTemplates(templates, "dE xUaT", "all"), [templates[2]]);
});

test("matches every query token across the code, name, and description", async () => {
  const { filterWorkflowTemplates } = await import("./template-library.ts");
  assert.deepEqual(filterWorkflowTemplates(templates, "  bbbg   ban giao  nghiem thu ", "all"), [templates[1]]);
  assert.deepEqual(filterWorkflowTemplates(templates, "bbbg thanh toan", "all"), []);
});

test("combines search with activation status and preserves source order", async () => {
  const { filterWorkflowTemplates } = await import("./template-library.ts");
  assert.deepEqual(filterWorkflowTemplates(templates, " ", "all"), templates);
  assert.deepEqual(filterWorkflowTemplates(templates, "", "active"), [templates[0], templates[2]]);
  assert.deepEqual(filterWorkflowTemplates(templates, "", "inactive"), [templates[1]]);
  assert.deepEqual(filterWorkflowTemplates(templates, "ban giao", "active"), []);
});
