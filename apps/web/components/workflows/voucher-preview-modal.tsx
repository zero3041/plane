/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { Printer } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { useTranslation } from "@plane/i18n";
import { workflowService } from "@/services/workflow.service";
import { ElectronicApprovalVoucherSheet } from "./voucher-page-view";

interface VoucherPreviewModalProps {
  instanceId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export function VoucherPreviewModal({ instanceId, isOpen, onClose }: VoucherPreviewModalProps) {
  const { t } = useTranslation();
  const {
    data: voucher,
    error,
    isLoading,
  } = useSWR(isOpen && instanceId ? ["WORKFLOW_VOUCHER", instanceId] : null, () =>
    workflowService.getVoucher(instanceId!)
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogMain>
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
              <DialogHeading>
                <DialogTitle>{t("home.workflows.actions.view_voucher")}</DialogTitle>
              </DialogHeading>
              <div className="flex items-center gap-2">
                {voucher && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent-primary px-3 text-body-xs-medium text-white transition-opacity hover:opacity-90"
                  >
                    <Printer className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("home.workflows.actions.print_pdf")}</span>
                  </button>
                )}
                <Button variant="tertiary" size="sm" stretch="auto" label="Đóng" onClick={onClose} />
              </div>
            </div>
          </DialogHeader>

          <DialogBody tabIndex={0}>
            {isLoading && (
              <div className="py-16 text-center text-body-sm-regular text-secondary">
                Đang dựng Phiếu trình điện tử chuẩn A4 &amp; kiểm tra chữ ký...
              </div>
            )}

            {Boolean(error) && (
              <div
                role="alert"
                className="border-danger-primary/30 rounded-lg border bg-danger-subtle p-4 text-body-sm-regular text-danger-primary"
              >
                Không tải được Phiếu trình điện tử. Vui lòng thử lại sau.
              </div>
            )}

            {voucher && <ElectronicApprovalVoucherSheet voucher={voucher} />}
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
