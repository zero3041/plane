/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo } from "react";
import type { ReactElement } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { useSearchParams } from "react-router";
import useSWR from "swr";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CalendarClock,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { useUser } from "@/hooks/store/user";
import { workflowService } from "@/services/workflow.service";
import { ApprovalDecisionBar } from "./approval-decision-bar";
import { ApprovalStepper } from "./approval-stepper";
import { isWorkflowRichTextField } from "./workflow-markdown";
import { WorkflowDocumentContent } from "./workflow-document-content";
import { formatDateTimeVi, formatVndAmount, getFieldDisplayLabel, getInstanceStatusMeta } from "./workflow-helpers";

const AUDIT_EVENT_LABELS: Record<string, string> = {
  INSTANCE_CREATED: "Khởi tạo hồ sơ",
  ROUND_SUBMITTED: "Trình ký vòng mới",
  ROUND_RESUBMITTED: "Trình lại hồ sơ",
  TASK_DECIDED: "Xử lý bước phê duyệt",
  TASK_DELEGATED_AUTO: "Tự động chuyển người được ủy quyền",
  STAGE_ACTIVATED: "Kích hoạt bước xử lý",
  STAGE_RETURNED_PREV_STEP: "Trả hồ sơ về bước trước",
  CLARIFICATION_REQUESTED: "Yêu cầu giải trình",
  CLARIFICATION_RESPONDED: "Đã gửi giải trình",
  TASK_CONSULT_REQUESTED: "Mời người tham gia ý kiến",
  TASK_CONSULT_RESPONDED: "Đã gửi ý kiến tham vấn",
  CHANGES_REQUESTED: "Yêu cầu chỉnh sửa",
  INSTANCE_REJECTED: "Từ chối hồ sơ",
  INSTANCE_WITHDRAWN: "Rút hồ sơ",
  INSTANCE_APPROVED: "Phê duyệt hoàn tất",
};

const HIDDEN_FORM_DETAIL_FIELDS = new Set([
  "submitter_full_name",
  "submitter_signature_data_url",
]);

export interface ApprovalInstancePageProps {
  instanceId: string;
  workspaceSlug?: string;
}

function formatFieldValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(formatFieldValue).join(", ");
  return JSON.stringify(value, null, 2);
}

export const ApprovalInstancePage = observer(function ApprovalInstancePage({
  instanceId,
  workspaceSlug,
}: ApprovalInstancePageProps) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const { data: currentUser } = useUser();
  const {
    data: instance,
    error,
    isLoading,
    mutate,
  } = useSWR(
    instanceId ? ["WORKFLOW_INSTANCE_PAGE", instanceId] : null,
    () => workflowService.getInstance(instanceId),
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    }
  );

  const returnTab = searchParams.get("returnTab");
  const returnInstance = searchParams.get("returnInstance") || instanceId;
  const returnWorkspace = searchParams.get("returnWorkspace") || workspaceSlug || "";
  const returnParams = new URLSearchParams();
  if (returnTab) returnParams.set("tab", returnTab);
  if (returnInstance) returnParams.set("instance", returnInstance);
  if (!workspaceSlug && returnWorkspace) returnParams.set("workspace", returnWorkspace);
  const returnBase = workspaceSlug ? `/${workspaceSlug}/workflows/` : "/workflows/";
  const returnHref = `${returnBase}${returnParams.size ? `?${returnParams.toString()}` : ""}`;
  const effectiveWorkspaceSlug = workspaceSlug || instance?.origin_workspace?.slug || "";
  const voucherHref = effectiveWorkspaceSlug
    ? `/${effectiveWorkspaceSlug}/workflows/${instanceId}/voucher/`
    : `/workflows/${instanceId}/voucher/`;
  const latestRound = instance?.rounds.at(-1);
  const statusMeta = instance ? getInstanceStatusMeta(instance.status) : null;
  const formFields = useMemo(
    () =>
      Object.entries(instance?.form_data ?? {}).filter(
        ([key]) => !key.endsWith("_html") && !HIDDEN_FORM_DETAIL_FIELDS.has(key.toLowerCase())
      ),
    [instance?.form_data]
  );
  const pageTitle = instance
    ? `${instance.reference_code} · ${instance.title}`
    : t("home.workflows.actions.view_voucher");

  const content = (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 md:px-8 md:py-7 print:max-w-none print:p-0">
      {isLoading && !instance && (
        <div className="rounded-xl border border-subtle bg-surface-1 p-12 text-center text-body-sm-regular text-secondary print:hidden">
          Đang tải hồ sơ trình ký...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="border-danger-primary/30 space-y-3 rounded-xl border bg-danger-subtle p-5 print:hidden"
        >
          <p className="text-body-sm-semibold text-danger-primary">Không tải được hồ sơ trình ký.</p>
          <p className="text-body-xs-regular text-secondary">
            Kiểm tra quyền truy cập hoặc phiên đăng nhập rồi thử tải lại hồ sơ.
          </p>
          <button
            type="button"
            onClick={() => void mutate()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-primary hover:bg-layer-1"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" /> Thử tải lại
          </button>
        </div>
      )}

      {instance && statusMeta && (
        <>
          <section className="space-y-5 rounded-2xl border border-subtle bg-surface-1 p-5 md:p-7 print:rounded-none print:border-0 print:p-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono rounded bg-layer-1 px-2 py-1 text-caption-md-semibold text-primary">
                    {instance.reference_code}
                  </span>
                  <span className="rounded bg-accent-subtle px-2 py-1 text-caption-md-medium text-accent-primary">
                    Lần trình {instance.current_round_number}
                  </span>
                  <span className={`rounded-full border px-2.5 py-1 text-caption-md-semibold ${statusMeta.badgeClass}`}>
                    {statusMeta.label}
                  </span>
                </div>
                <h1 className="print:text-2xl text-h4-semibold text-primary">{instance.title}</h1>
                <p className="text-body-sm-regular text-secondary">
                  {instance.template_name} · Phiên bản quy trình {instance.version_number}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary hover:bg-layer-1"
                >
                  <Printer className="size-4" aria-hidden="true" /> In trang chi tiết
                </button>
                <Link
                  to={voucherHref}
                  className="inline-flex h-9 items-center gap-2 rounded-md bg-accent-primary px-3.5 text-body-xs-semibold text-white hover:opacity-90"
                >
                  <FileText className="size-4" aria-hidden="true" /> Phiếu trình A4
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <InfoTile
                icon={<Building2 />}
                label="Đơn vị trình"
                value={instance.origin_workspace?.name || "Toàn công ty"}
              />
              <InfoTile icon={<BadgeCheck />} label="Người trình" value={instance.submitted_by.display_name} />
              <InfoTile icon={<CalendarClock />} label="Ngày cập nhật" value={formatDateTimeVi(instance.updated_at)} />
              <InfoTile
                icon={<ShieldCheck />}
                label="Giá trị đề nghị"
                value={formatVndAmount(instance.total_amount, instance.currency)}
              />
            </div>

            {instance.summary && (
              <div className="rounded-xl bg-layer-1 p-4">
                <h2 className="mb-1 text-body-xs-semibold text-primary">Nội dung trình</h2>
                <div className="text-body-sm-regular leading-6 text-secondary">
                  <WorkflowDocumentContent
                    id={`workflow-summary-${instance.id}`}
                    content={instance.summary}
                    html={
                      typeof instance.form_data.proposal_content_html === "string"
                        ? instance.form_data.proposal_content_html
                        : undefined
                    }
                    workspaceSlug={effectiveWorkspaceSlug}
                    workspaceId={instance.origin_workspace?.id ?? ""}
                  />
                </div>
              </div>
            )}

            {formFields.length > 0 && (
              <div>
                <h2 className="mb-3 text-body-sm-semibold text-primary">Thông tin hồ sơ</h2>
                <dl className="grid gap-3 sm:grid-cols-2">
                  {formFields.map(([key, value]) => (
                    <div key={key} className="min-w-0 rounded-xl border border-subtle bg-surface-1 p-3.5">
                      <dt className="mb-1 text-caption-md-medium text-tertiary">{getFieldDisplayLabel(key)}</dt>
                      <dd className="text-body-xs-regular break-words whitespace-pre-wrap text-primary">
                        {isWorkflowRichTextField(key) && typeof value === "string" ? (
                          <WorkflowDocumentContent
                            id={`workflow-field-${instance.id}-${key}`}
                            content={value}
                            html={
                              typeof instance.form_data[`${key}_html`] === "string"
                                ? (instance.form_data[`${key}_html`] as string)
                                : undefined
                            }
                            workspaceSlug={effectiveWorkspaceSlug}
                            workspaceId={instance.origin_workspace?.id ?? ""}
                          />
                        ) : (
                          formatFieldValue(value)
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-subtle bg-surface-1 p-5 md:p-7 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-caption-md-semibold tracking-wide text-accent-primary uppercase">Luồng phê duyệt</p>
                <h2 className="mt-1 text-h5-semibold text-primary">Tiến độ các phòng ban</h2>
              </div>
              <p className="text-caption-md-regular text-tertiary">
                {latestRound?.stages.length ?? 0} bước ·{" "}
                {latestRound?.round_number ? `Vòng ${latestRound.round_number}` : ""}
              </p>
            </div>
            {latestRound ? (
              <ApprovalStepper round={latestRound} hasAdvisoryNotes={instance.has_advisory_notes} />
            ) : (
              <p className="text-body-xs-regular text-tertiary">Chưa có bước phê duyệt.</p>
            )}
          </section>

          <section className="print:hidden">
            <ApprovalDecisionBar
              instance={instance}
              currentUserId={currentUser?.id}
              workspaceSlug={effectiveWorkspaceSlug}
              voucherHref={voucherHref}
              onUpdated={async (updated) => {
                await mutate(updated, { revalidate: false });
              }}
            />
          </section>

          <section className="rounded-2xl border border-subtle bg-surface-1 p-5 md:p-7 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
            <h2 className="mb-3 text-body-sm-semibold text-primary">Xác thực và kiểm toán</h2>
            <dl className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg bg-layer-1 p-3">
                <dt className="text-caption-md-medium text-tertiary">Mã xác thực hồ sơ</dt>
                <dd className="font-mono mt-1 text-caption-md-regular break-all text-primary">
                  {instance.latest_snapshot_sha256 || "Chưa phát hành bản chụp hồ sơ"}
                </dd>
              </div>
              <div className="rounded-lg bg-layer-1 p-3">
                <dt className="text-caption-md-medium text-tertiary">Sổ kiểm toán</dt>
                <dd className="mt-1 text-body-xs-medium text-primary">
                  {instance.audit_chain_valid ? "Chuỗi kiểm toán hợp lệ" : "Chưa có dữ liệu xác thực"} ·{" "}
                  {instance.audit_logs.length} sự kiện
                </dd>
              </div>
            </dl>
            {instance.audit_logs.length > 0 && (
              <ol className="mt-4 divide-y divide-subtle border-t border-subtle">
                {instance.audit_logs.map((event) => (
                  <li key={event.id} className="grid gap-1 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
                    <time className="text-caption-md-regular text-tertiary">{formatDateTimeVi(event.created_at)}</time>
                    <div className="min-w-0">
                      <p className="text-body-xs-medium text-primary">
                        {AUDIT_EVENT_LABELS[event.event_type] || "Cập nhật hồ sơ"} · Vòng {event.round_number}
                      </p>
                      <p className="text-caption-md-regular text-secondary">
                        {event.actor?.display_name || "Hệ thống"}
                      </p>
                      <p className="font-mono mt-1 text-[10px] break-all text-tertiary">Mã băm: {event.entry_hash}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-3 text-caption-md-regular text-tertiary print:hidden">
              Bản in theo biểu mẫu công ty, kèm trạng thái phê duyệt và đường dẫn xác minh hồ sơ.
            </p>
          </section>
        </>
      )}
    </div>
  );

  if (workspaceSlug) {
    return (
      <div
        id="approval-instance-page"
        className="flex h-full w-full flex-col overflow-hidden bg-surface-1 print:overflow-visible"
      >
        <PageHead title={pageTitle} />
        <Header>
          <Header.LeftItem>
            <Breadcrumbs>
              <Breadcrumbs.Item
                component={
                  <BreadcrumbLink
                    href={returnHref}
                    label={t("sidebar.workflows")}
                    icon={<FileText className="size-4 text-tertiary" />}
                  />
                }
              />
              <Breadcrumbs.Item
                component={<BreadcrumbLink label={instance?.reference_code || "Chi tiết phiếu"} isLast />}
              />
            </Breadcrumbs>
          </Header.LeftItem>
        </Header>
        <div className="h-full w-full overflow-y-auto print:overflow-visible">
          <div className="mx-auto w-full max-w-6xl px-4 pt-4 print:hidden">
            <Link
              to={returnHref}
              className="inline-flex items-center gap-1.5 text-body-xs-medium text-secondary hover:text-primary"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" /> Quay lại danh sách phiếu
            </Link>
          </div>
          {content}
        </div>
      </div>
    );
  }

  return (
    <div
      id="approval-instance-page"
      className="h-screen overflow-y-auto bg-surface-2 text-primary print:h-auto print:overflow-visible print:bg-white"
    >
      <PageHead title={pageTitle} />
      <header className="sticky top-0 z-10 border-b border-subtle bg-surface-1 print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-5">
          <Link
            to={returnHref}
            className="inline-flex items-center gap-2 text-body-xs-medium text-secondary hover:text-primary"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> Trình ký &amp; Phê duyệt
          </Link>
          {instance && (
            <span className="font-mono text-caption-md-semibold text-primary">{instance.reference_code}</span>
          )}
        </div>
      </header>
      {content}
    </div>
  );
});

function InfoTile({ icon, label, value }: { icon: ReactElement; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-subtle bg-surface-1 p-3.5">
      <div className="mb-2 flex items-center gap-1.5 text-tertiary">
        {icon}
        <span className="text-caption-md-medium">{label}</span>
      </div>
      <p className="text-body-xs-semibold break-words text-primary">{value}</p>
    </div>
  );
}
