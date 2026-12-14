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
  assert.equal(getActionTypeLabel("CO_SIGN_ADVISORY"), "Tham gia ý kiến");
  assert.equal(getActionTypeLabel("FINAL_APPROVE"), "Ký duyệt chính thức");
  assert.equal(getActionTypeLabel("CLERICAL_SEAL"), "Cấp số & Ban hành");

  const quorum = getQuorumBadgeInfo("ANY_ONE", 1, true, true);
  assert.equal(quorum.label, "1 người đại diện");
  assert.deepEqual(
    quorum.badges.map((b) => b.text),
    ["1 người đại diện", "Tham mưu", "Quyền phủ quyết"]
  );

  assert.equal(getStepUpBadgeLabel("PIN"), "Mã PIN");
  assert.equal(getStepUpBadgeLabel("TOTP"), "Mã OTP");
  assert.equal(getStepUpBadgeLabel("SMARTCA"), "Ký số từ xa · VNPT SmartCA");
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
        name: "Lấy ý kiến liên phòng ban",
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
  assert.equal(breached.label, "Quá hạn 4 giờ");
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

test("RouteComposer helpers support DIRECT_MANAGER label, parallel departments, sequential stages, and governance locks", async () => {
  const {
    getResolverTypeLabel,
    formatUserPreviewChip,
    addParallelDepartmentToStage,
    insertSequentialStage,
    removeNodeRespectingGovernance,
    removeStageRespectingGovernance,
    moveStageOrder,
    prioritizeTemplatesForCreator,
    filterDirectoryUsers,
  } = await import("./workflow-helpers.ts");

  assert.equal(getResolverTypeLabel("DIRECT_MANAGER"), "Quản lý trực tiếp của người trình");
  assert.equal(getResolverTypeLabel("EXPLICIT_USERS"), "Chỉ định đích danh cán bộ");

  assert.equal(
    formatUserPreviewChip({
      id: "u_fin",
      display_name: "Lý Minh Châu",
      email: "quy@vm.vn",
      employee_code: "VM11212",
      job_title: "Giám đốc Tài chính",
    }),
    "Lý Minh Châu (VM11212 · Giám đốc Tài chính)"
  );

  const initialStages = [
    {
      sequence_order: 1,
      name: "Quản lý trực tiếp xác nhận",
      sla_hours: 12,
      nodes: [
        {
          key: "direct_mgr",
          name: "Quản lý trực tiếp",
          action_type: "REVIEW_INITIAL",
          quorum_mode: "ANY_ONE",
          signing_level: "L1_INTERNAL",
          resolver_type: "DIRECT_MANAGER",
          is_locked_governance: true,
        },
      ],
    },
    {
      sequence_order: 2,
      name: "Phối hợp thẩm định liên phòng",
      sla_hours: 24,
      nodes: [
        {
          key: "mua_hang_1",
          name: "Phòng Mua hàng",
          department_workspace_slug: "mua-hang",
          department_label: "Phòng Mua hàng",
          action_type: "REVIEW_INITIAL",
          quorum_mode: "ANY_ONE",
          signing_level: "L2_PDF_STAMP",
          resolver_type: "TARGET_WORKSPACE_ADMIN",
          is_locked_governance: false,
        },
      ],
    },
  ];

  // 1. Thêm phòng ban cùng tham gia ý kiến vào bước thứ hai
  const withParallel = addParallelDepartmentToStage(initialStages, 1, {
    id: "ws_kt",
    name: "Phòng Tài chính - Kế toán",
    slug: "ke-toan",
  });
  assert.equal(withParallel[1].nodes.length, 2);
  assert.equal(withParallel[1].nodes[1].department_workspace_slug, "ke-toan");
  assert.equal(withParallel[1].nodes[1].action_type, "CO_SIGN_ADVISORY");
  assert.equal(withParallel[1].nodes[1].resolver_type, "TARGET_WORKSPACE_ADMIN");

  // 2. Insert sequential stage after stage index 1
  const withSeq = insertSequentialStage(withParallel, 1, {
    id: "ws_bgd",
    name: "Ban Giám Đốc",
    slug: "ban-giam-doc",
  });
  assert.equal(withSeq.length, 3);
  assert.deepEqual(
    withSeq.map((s) => s.sequence_order),
    [1, 2, 3]
  );
  assert.equal(withSeq[2].nodes[0].department_workspace_slug, "ban-giam-doc");
  assert.equal(withSeq[2].nodes[0].action_type, "FINAL_APPROVE");

  // 3. Governance lock prevents deleting locked node or stage
  const blockedNodeRemoval = removeNodeRespectingGovernance(withSeq, 0, "direct_mgr");
  assert.equal(blockedNodeRemoval.length, 3);
  assert.equal(blockedNodeRemoval[0].nodes[0].key, "direct_mgr");

  const blockedStageRemoval = removeStageRespectingGovernance(withSeq, 0);
  assert.equal(blockedStageRemoval.length, 3);

  // 4. Removing unlocked node works cleanly and re-indexes stages if stage becomes empty
  const removedParallel = removeNodeRespectingGovernance(withSeq, 1, withSeq[1].nodes[1].key);
  assert.equal(removedParallel[1].nodes.length, 1);

  const removedWholeStage2 = removeNodeRespectingGovernance(removedParallel, 1, "mua_hang_1");
  assert.equal(removedWholeStage2.length, 2);
  assert.deepEqual(
    removedWholeStage2.map((s) => s.sequence_order),
    [1, 2]
  );

  // 5. Move stage order re-numbers sequence_order
  const swapped = moveStageOrder(removedWholeStage2, 1, "up");
  assert.equal(swapped[0].nodes[0].department_workspace_slug, "ban-giam-doc");
  assert.deepEqual(
    swapped.map((s) => s.sequence_order),
    [1, 2]
  );

  // 6. Template prioritization & directory user filtering
  const mockTemplates = [
    { id: "1", code: "DNTT_THANH_TOAN", name: "ĐNTT", entity_scope: "DNTT", stages: [], form_schema: [] },
    { id: "2", code: "TO_TRINH_CNTT", name: "CNTT", entity_scope: "ISSUE", stages: [], form_schema: [] },
    { id: "3", code: "TRINH_KY_TU_CHON", name: "Tự chọn", entity_scope: "STANDALONE", stages: [], form_schema: [] },
    { id: "4", code: "TO_TRINH_CHU_TRUONG", name: "Chủ trương", entity_scope: "ISSUE", stages: [], form_schema: [] },
  ];
  assert.equal(prioritizeTemplatesForCreator(mockTemplates, false)[0].code, "TRINH_KY_TU_CHON");
  assert.equal(prioritizeTemplatesForCreator(mockTemplates, true)[0].code, "TO_TRINH_CHU_TRUONG");
  assert.equal(prioritizeTemplatesForCreator(mockTemplates, true)[1].code, "TO_TRINH_CNTT");

  const filteredUsers = filterDirectoryUsers(
    [
      {
        id: "u1",
        display_name: "Đỗ Hải Sơn",
        email: "huong@vm.vn",
        employee_code: "VM10029",
        job_title: "Phó phòng",
        workspace_slugs: ["ke-toan"],
      },
      {
        id: "u2",
        display_name: "Trần Văn Vận",
        email: "van@vm.vn",
        employee_code: "VM0105",
        job_title: "Điều phối",
        workspace_slugs: ["van-tai"],
      },
    ],
    "ke-toan",
    "VM10029"
  );
  assert.equal(filteredUsers.length, 1);
  assert.equal(filteredUsers[0].id, "u1");
});
