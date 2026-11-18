const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

test("formatVndAmount formats Vietnamese currency cleanly and handles empty inputs", async () => {
  const { formatVndAmount } = await import("./workflow-helpers.ts");
  assert.equal(formatVndAmount("125000000"), "125.000.000 ₫");
  assert.equal(formatVndAmount(45500000.4), "45.500.000 ₫");
  assert.equal(formatVndAmount("0"), "0 ₫");
  assert.equal(formatVndAmount(""), "—");
  assert.equal(formatVndAmount(null), "—");
  assert.equal(formatVndAmount("1500", "USD"), "1.500 USD");
});

test("status, quorum, and step-up helpers map Vietnamese labels and literal Tailwind classes", async () => {
  const { getInstanceStatusMeta, getActionTypeLabel, getQuorumBadgeInfo, getStepUpBadgeLabel } =
    await import("./workflow-helpers.ts");

  const pendingMeta = getInstanceStatusMeta("PENDING");
  assert.equal(pendingMeta.label, "Đang trình ký");
  assert.match(pendingMeta.badgeClass, /bg-accent-subtle/);

  assert.equal(getActionTypeLabel("REVIEW_INITIAL"), "Ký nháy xác nhận");
  assert.equal(getActionTypeLabel("CO_SIGN_ADVISORY"), "Hội thiêm / Cho ý kiến lưu ý");
  assert.equal(getActionTypeLabel("FINAL_APPROVE"), "Ký duyệt chính thức");
  assert.equal(getActionTypeLabel("CLERICAL_SEAL"), "Cấp số & Ban hành");

  const quorum = getQuorumBadgeInfo("ANY_ONE", 1, true, true);
  assert.equal(quorum.label, "1 người đại diện");
  assert.deepEqual(
    quorum.badges.map((b) => b.text),
    ["1 người đại diện", "Tham mưu", "Quyền phủ quyết Veto"]
  );

  assert.equal(getStepUpBadgeLabel("PIN"), "PIN");
  assert.equal(getStepUpBadgeLabel("TOTP"), "TOTP");
  assert.equal(getStepUpBadgeLabel("SMARTCA"), "CA · VNPT SmartCA");
  assert.equal(getStepUpBadgeLabel("NONE"), null);
});

test("getAvailableDecisionButtons adapts primary sign button and return_prev_step by stage", async () => {
  const { getAvailableDecisionButtons } = await import("./workflow-helpers.ts");

  const stage1Buttons = getAvailableDecisionButtons("REVIEW_INITIAL", 1);
  assert.equal(stage1Buttons[0].decision, "INITIALED");
  assert.equal(stage1Buttons[0].label, "Ký nháy xác nhận");
  assert.equal(stage1Buttons[0].usesInitialsPreview, true);
  assert.equal(
    stage1Buttons.some((b) => b.decision === "RETURNED_PREV_STEP"),
    false
  );

  const stage2Buttons = getAvailableDecisionButtons("FINAL_APPROVE", 2);
  assert.equal(stage2Buttons[0].decision, "APPROVED");
  assert.equal(stage2Buttons[0].label, "Ký duyệt chính thức");
  assert.equal(stage2Buttons[0].allowsDocumentNumber, true);
  assert.equal(
    stage2Buttons.some((b) => b.decision === "RETURNED_PREV_STEP"),
    true
  );
});

test("formatRoundDiffItems, extractAdvisoryCallouts, idempotency key, and verification URL work accurately", async () => {
  const {
    formatRoundDiffItems,
    extractAdvisoryCallouts,
    generateIdempotencyKey,
    buildVerificationUrl,
    formatSlaStatus,
  } = await import("./workflow-helpers.ts");

  const diffs = formatRoundDiffItems([
    { field: "total_amount", old_value: "50000000", new_value: "48000000" },
    { field: "form_data.vendor", old_value: null, new_value: "FPT IS" },
  ]);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0].fieldLabel, "Tổng giá trị (VNĐ)");
  assert.equal(diffs[0].oldText, "50.000.000 ₫");
  assert.equal(diffs[0].newText, "48.000.000 ₫");
  assert.equal(diffs[1].fieldLabel, "vendor");
  assert.equal(diffs[1].oldText, "(trống)");
  assert.equal(diffs[1].newText, "FPT IS");

  const callouts = extractAdvisoryCallouts({
    id: "r1",
    round_number: 1,
    submitted_by: { id: "u1", display_name: "An", email: "an@co.vn" },
    submitted_at: "2026-11-18T00:00:00Z",
    data_snapshot: {},
    attachments_manifest: [],
    diff_from_previous: [],
    snapshot_sha256: "abc123",
    clarifications: [],
    stages: [
      {
        id: "s1",
        sequence_order: 1,
        name: "Hội thiêm liên phòng",
        status: "COMPLETED",
        sla_hours: 24,
        sla_due_at: null,
        sla_breached_at: null,
        nodes: [
          {
            id: "n1",
            node_key: "legal",
            node_name: "Pháp chế",
            department_workspace: { id: "w1", name: "Phòng Pháp chế", slug: "phap-che" },
            department_label: "",
            action_type: "CO_SIGN_ADVISORY",
            quorum_mode: "ANY_ONE",
            quorum_required: 1,
            is_advisory_only: true,
            is_mandatory_veto: false,
            signing_level: "L2_PDF_STAMP",
            status: "COMPLETED",
            tasks: [
              {
                id: "t1",
                node_instance_id: "n1",
                assigned_user: { id: "u2", display_name: "Bình Luật Sư", email: "binh@co.vn" },
                delegated_from_user: null,
                acted_by_user: { id: "u2", display_name: "Bình Luật Sư", email: "binh@co.vn" },
                task_role: "PRIMARY",
                decision: "ADVISORY_NOTED",
                comment: "Cần bổ sung phụ lục bảo hành 24 tháng trước khi giải ngân đợt 2.",
                step_up_method: "PIN",
                signed_snapshot_sha256: "abc123",
                decided_at: "2026-11-18T02:00:00Z",
                is_actionable_by_me: false,
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(callouts.length, 1);
  assert.equal(callouts[0].departmentName, "Phòng Pháp chế");
  assert.equal(callouts[0].actorName, "Bình Luật Sư");

  const key1 = generateIdempotencyKey("decide");
  const key2 = generateIdempotencyKey("decide");
  assert.notEqual(key1, key2);
  assert.match(key1, /^decide-/);

  const url = buildVerificationUrl("tok_999", "deadbeef1234", "https://qlda.local");
  assert.equal(url, "https://qlda.local/spaces/verify/tok_999/?hash=deadbeef1234");

  const breached = formatSlaStatus("2026-11-18T01:00:00Z", null, "ACTIVE", Date.parse("2026-11-18T05:00:00Z"));
  assert.equal(breached.isBreached, true);
  assert.equal(breached.label, "Quá hạn 4h");
});

test("workflows routes, sidebar navigation, personal dashboard link, and issue detail widgets are wired", () => {
  const webRoot = path.resolve(__dirname, "../..");
  const repoRoot = path.resolve(webRoot, "../..");
  const routeConfig = fs.readFileSync(path.join(webRoot, "app/routes/core.ts"), "utf8");
  const workspaceConstants = fs.readFileSync(path.join(repoRoot, "packages/constants/src/workspace.ts"), "utf8");
  const dashboardRoot = fs.readFileSync(path.join(webRoot, "components/personal-dashboard/root.tsx"), "utf8");
  const actionButtons = fs.readFileSync(
    path.join(webRoot, "components/issues/issue-detail-widgets/action-buttons.tsx"),
    "utf8"
  );
  const collapsibles = fs.readFileSync(
    path.join(webRoot, "components/issues/issue-detail-widgets/issue-detail-widget-collapsibles.tsx"),
    "utf8"
  );

  assert.match(routeConfig, /route\("workflows",\s*"\.\/\(all\)\/workflows\/page\.tsx"\)/);
  assert.match(
    routeConfig,
    /route\(":workspaceSlug\/workflows",\s*"\.\/\(all\)\/\[workspaceSlug\]\/\(projects\)\/workflows\/page\.tsx"\)/
  );
  assert.match(workspaceConstants, /WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS\["workflows"\]/);
  assert.match(dashboardRoot, /href="\/workflows\/"/);
  assert.match(actionButtons, /!hideWidgets\?\.includes\("approvals"\)/);
  assert.match(collapsibles, /!hideWidgets\?\.includes\("approvals"\)/);
});
