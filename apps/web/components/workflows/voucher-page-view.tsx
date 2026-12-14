/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { ArrowLeft, Check, Copy, ExternalLink, FileCheck2, Printer } from "lucide-react";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { PlaneLockup } from "@plane/blocks/icons";
import { Header } from "@plane/blocks/layout";
import { useTranslation } from "@plane/i18n";
import type { IApprovalVoucherResponse } from "@plane/types";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { workflowService } from "@/services/workflow.service";
import { buildVerificationUrl } from "./workflow-helpers";
import { ElectronicApprovalVoucherSheet } from "./voucher-sheet";
export { ElectronicApprovalVoucherSheet } from "./voucher-sheet";

export interface VoucherPageViewProps {
  instanceId: string;
  workspaceSlug?: string;
}

export const VoucherPageView = observer(function VoucherPageView({ instanceId, workspaceSlug }: VoucherPageViewProps) {
  const { t } = useTranslation();
  const [copiedLink, setCopiedLink] = useState(false);
  const [printRoot, setPrintRoot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const root = document.createElement("div");
    root.id = "workflow-voucher-print-root";
    document.body.appendChild(root);
    setPrintRoot(root);
    return () => {
      root.remove();
    };
  }, []);

  const {
    data: voucher,
    error,
    isLoading,
  } = useSWR(instanceId ? ["WORKFLOW_VOUCHER", instanceId] : null, () => workflowService.getVoucher(instanceId));

  const backHref = workspaceSlug
    ? `/${workspaceSlug}/workflows/${encodeURIComponent(instanceId)}/`
    : `/workflows/${encodeURIComponent(instanceId)}/`;

  const verificationHref = voucher
    ? buildVerificationUrl(voucher.verification_path || voucher.verification_token, voucher.snapshot_sha256)
    : "";

  const handleCopyVerificationLink = async () => {
    if (!verificationHref || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(verificationHref);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const actionControls = (
    <div className="flex flex-wrap items-center gap-2">
      {verificationHref && (
        <>
          <button
            type="button"
            onClick={() => void handleCopyVerificationLink()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
          >
            {copiedLink ? (
              <>
                <Check className="size-3.5 text-success-primary" aria-hidden="true" />
                <span className="text-success-primary">Đã sao chép link xác thực</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>Sao chép link xác thực</span>
              </>
            )}
          </button>

          <a
            href={verificationHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
          >
            <span>Tra cứu xác thực</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </>
      )}

      <button
        type="button"
        disabled={!voucher}
        onClick={() => window.print()}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3.5 text-body-xs-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        <Printer className="size-3.5 shrink-0" aria-hidden="true" />
        <span>In / Xuất PDF A4</span>
      </button>
    </div>
  );

  const pageBody = (
    <div className="min-h-full bg-surface-2 px-4 py-8 print:bg-white print:p-0">
      {/* Top Toolbar above A4 Desk */}
      <div className="mx-auto mb-5 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-1 px-4 py-3 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to={backHref}
            className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-3 py-1.5 text-body-xs-medium text-primary transition-colors hover:bg-layer-1"
          >
            <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Quay lại hồ sơ trình ký</span>
          </Link>
          {voucher && (
            <span className="font-mono text-caption-md-semibold text-secondary">
              {voucher.reference_code} · Lần {voucher.round_number}
            </span>
          )}
        </div>
        {actionControls}
      </div>

      {isLoading && (
        <div className="mx-auto max-w-[210mm] rounded-xl border border-subtle bg-surface-1 py-16 text-center text-body-sm-regular text-secondary">
          Đang dựng Phiếu trình điện tử chuẩn A4 &amp; kiểm tra chữ ký...
        </div>
      )}

      {Boolean(error) && (
        <div
          role="alert"
          className="border-danger-primary/30 mx-auto max-w-[210mm] rounded-xl border bg-danger-subtle p-4 text-body-sm-regular text-danger-primary"
        >
          Không tải được Phiếu trình điện tử. Vui lòng kiểm tra quyền truy cập hoặc thử lại sau.
        </div>
      )}

      {voucher && <ElectronicApprovalVoucherSheet voucher={voucher} verificationHref={verificationHref} />}
    </div>
  );

  const pageTitle = voucher
    ? `Phiếu trình ${voucher.reference_code} · ${t("home.workflows.actions.view_voucher")}`
    : t("home.workflows.actions.view_voucher");

  const page = workspaceSlug ? (
    <div className="flex h-full w-full flex-col overflow-hidden bg-surface-2 print:overflow-visible print:bg-white">
      <PageHead title={pageTitle} />
      <div className="print:hidden">
        <Header>
          <Header.LeftItem>
            <Breadcrumbs>
              <Breadcrumbs.Item
                component={
                  <BreadcrumbLink
                    href={`/${workspaceSlug}/workflows/`}
                    label={t("sidebar.workflows")}
                    icon={<FileCheck2 className="size-4 text-tertiary" />}
                  />
                }
              />
              <Breadcrumbs.Item
                component={<BreadcrumbLink label={voucher?.reference_code || "Phiếu trình A4"} isLast />}
              />
            </Breadcrumbs>
          </Header.LeftItem>
        </Header>
      </div>
      <div className="h-full w-full overflow-y-auto print:overflow-visible">{pageBody}</div>
    </div>
  ) : (
    <div className="h-screen overflow-y-auto bg-surface-2 text-primary print:h-auto print:overflow-visible print:bg-white">
      <PageHead title={pageTitle} />
      <header className="sticky top-0 z-10 border-b border-subtle bg-surface-1 print:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              aria-label="Trang chủ"
              className="rounded focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <PlaneLockup className="h-6 w-auto" />
            </Link>
            <span className="text-tertiary">/</span>
            <Link to="/workflows/" className="text-body-xs-medium text-secondary hover:text-primary">
              Trình ký &amp; Phê duyệt
            </Link>
            <span className="text-tertiary">/</span>
            <span className="text-body-xs-semibold text-primary">{voucher?.reference_code || "Phiếu trình A4"}</span>
          </div>
          <Link
            to={backHref}
            className="rounded-md px-3 py-1.5 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
          >
            ← Quay lại trung tâm trình ký
          </Link>
        </div>
      </header>
      {pageBody}
    </div>
  );

  return (
    <>
      {page}
      {voucher && printRoot
        ? createPortal(
            <ElectronicApprovalVoucherSheet voucher={voucher} verificationHref={verificationHref} printDocument />,
            printRoot
          )
        : null}
    </>
  );
});
