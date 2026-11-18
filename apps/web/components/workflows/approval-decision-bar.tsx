/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { FormEvent } from "react";
import useSWR from "swr";
import {
  CheckCircle2,
  FileText,
  HelpCircle,
  Lock,
  PenTool,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserPlus,
  XCircle,
} from "lucide-react";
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
import type { IApprovalDecisionPayload, IApprovalInstanceDetail, TStepUpAuthMethod } from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import {
  generateIdempotencyKey,
  getActiveStageSequence,
  getAvailableDecisionButtons,
  getFieldDisplayLabel,
  getWorkflowErrorMessage,
  truncateHash,
  type IDecisionButtonSpec,
} from "./workflow-helpers";

interface ApprovalDecisionBarProps {
  instance: IApprovalInstanceDetail;
  currentUserId?: string;
  onUpdated: (updated: IApprovalInstanceDetail) => void | Promise<void>;
  onOpenVoucher?: () => void;
  compact?: boolean;
}

const STEP_UP_OPTIONS: Array<{ value: TStepUpAuthMethod; label: string; hint: string }> = [
  { value: "NONE", label: "Không yêu cầu thêm (Xác thực phiên đăng nhập)", hint: "" },
  { value: "PASSWORD", label: "Mật khẩu tài khoản", hint: "Nhập mật khẩu đăng nhập hiện tại của bạn" },
  { value: "PIN", label: "Mã PIN ký duyệt 6 chữ số", hint: "Nhập mã PIN phê duyệt 6 chữ số đã thiết lập" },
  { value: "TOTP", label: "Mã OTP 2FA (RFC 6238 Authenticator)", hint: "Nhập mã 6 số từ ứng dụng xác thực" },
  { value: "SMARTCA", label: "Chữ ký số từ xa VNPT SmartCA (Mức 3)", hint: "Nhập mã xác nhận phiên ký SmartCA" },
  { value: "MYSIGN", label: "Chữ ký số từ xa Viettel MySign (Mức 3)", hint: "Nhập mã xác nhận phiên ký MySign" },
  { value: "USB_TOKEN", label: "Chữ ký số USB Token PKCS#11 (Mức 3)", hint: "Nhập mã PIN Token / chữ ký PKCS#7" },
];

export function ApprovalDecisionBar({
  instance,
  currentUserId,
  onUpdated,
  onOpenVoucher,
  compact = false,
}: ApprovalDecisionBarProps) {
  const { t } = useTranslation();
  const [selectedDecisionSpec, setSelectedDecisionSpec] = useState<IDecisionButtonSpec | null>(null);
  const [decisionComment, setDecisionComment] = useState("");
  const [documentNumber, setDocumentNumber] = useState(instance.document_number || "");
  const [stepUpMethod, setStepUpMethod] = useState<TStepUpAuthMethod>("NONE");
  const [stepUpCode, setStepUpCode] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const [isClarifyOpen, setIsClarifyOpen] = useState(false);
  const [clarifyText, setClarifyText] = useState("");
  const [clarifyIsResponse, setClarifyIsResponse] = useState(false);

  const [isConsultOpen, setIsConsultOpen] = useState(false);
  const [consultantUserId, setConsultantUserId] = useState("");
  const [consultNote, setConsultNote] = useState("");

  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");

  const [isResubmitOpen, setIsResubmitOpen] = useState(false);
  const [resubmitTitle, setResubmitTitle] = useState(instance.title);
  const [resubmitSummary, setResubmitSummary] = useState(instance.summary);
  const [resubmitAmount, setResubmitAmount] = useState(instance.total_amount);
  const [resubmitDnttRef, setResubmitDnttRef] = useState(instance.dntt_reference_number);
  const [resubmitComment, setResubmitComment] = useState("");
  const [resubmitFormData, setResubmitFormData] = useState<Record<string, unknown>>({});

  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const { data: signatureProfile } = useSWR(selectedDecisionSpec ? "WORKFLOW_MY_SIGNATURE_PROFILE" : null, () =>
    workflowService.getSignatureProfile()
  );

  const { data: directory } = useSWR(isConsultOpen ? "WORKFLOW_DIRECTORY" : null, () => workflowService.getDirectory());

  const latestRound = instance.rounds[instance.rounds.length - 1];
  const currentStageSeq = getActiveStageSequence(latestRound);
  const decisionButtons = instance.my_actionable_task_id
    ? getAvailableDecisionButtons(instance.my_action_type, currentStageSeq)
    : [];

  const isSubmitter = Boolean(currentUserId && instance.submitted_by.id === currentUserId);
  const canSubmitDraft = isSubmitter && instance.status === "DRAFT";
  const canResubmit = isSubmitter && instance.status === "CHANGES_REQUESTED";
  const canWithdraw = isSubmitter && (instance.status === "PENDING" || instance.status === "CLARIFICATION_NEEDED");

  const openDecisionDialog = (spec: IDecisionButtonSpec) => {
    setErrorMessage("");
    setDecisionComment("");
    setDocumentNumber(instance.document_number || "");
    setStepUpMethod("NONE");
    setStepUpCode("");
    setIdempotencyKey(generateIdempotencyKey("decide"));
    setSelectedDecisionSpec(spec);
  };

  const openResubmitDialog = () => {
    setErrorMessage("");
    setResubmitTitle(instance.title);
    setResubmitSummary(instance.summary);
    setResubmitAmount(instance.total_amount);
    setResubmitDnttRef(instance.dntt_reference_number);
    setResubmitComment("");
    setResubmitFormData({ ...instance.form_data });
    setIsResubmitOpen(true);
  };

  const handleConfirmDecision = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedDecisionSpec || !instance.my_actionable_task_id || isBusy) return;
    if (selectedDecisionSpec.requiresComment && !decisionComment.trim()) {
      setErrorMessage("Vui lòng nhập ý kiến / lý do trước khi xác nhận thao tác này.");
      return;
    }
    if (stepUpMethod !== "NONE" && !stepUpCode.trim()) {
      setErrorMessage("Vui lòng nhập mã xác thực Step-Up để ký số / phê duyệt.");
      return;
    }

    setIsBusy(true);
    setErrorMessage("");
    try {
      const payload: IApprovalDecisionPayload = {
        decision: selectedDecisionSpec.decision,
        comment: decisionComment.trim() || undefined,
        document_number:
          selectedDecisionSpec.allowsDocumentNumber && documentNumber.trim() ? documentNumber.trim() : undefined,
        expected_snapshot_hash: instance.latest_snapshot_sha256,
        step_up_method: stepUpMethod,
        step_up_code: stepUpMethod !== "NONE" ? stepUpCode.trim() : undefined,
      };
      const updated = await workflowService.decideTask(
        instance.id,
        instance.my_actionable_task_id,
        payload,
        idempotencyKey || generateIdempotencyKey("decide")
      );
      setSelectedDecisionSpec(null);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không thể thực hiện ký duyệt. Vui lòng kiểm tra lại."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmClarify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!clarifyText.trim() || isBusy) return;
    setIsBusy(true);
    setErrorMessage("");
    try {
      const updated = await workflowService.clarifyInstance(instance.id, {
        message: clarifyText.trim(),
        is_response: clarifyIsResponse,
      });
      setClarifyText("");
      setIsClarifyOpen(false);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không gửi được nội dung làm rõ."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmConsult = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!consultantUserId || !instance.my_actionable_task_id || isBusy) return;
    setIsBusy(true);
    setErrorMessage("");
    try {
      const updated = await workflowService.consultTask(instance.id, instance.my_actionable_task_id, {
        consultant_user_id: consultantUserId,
        note: consultNote.trim() || undefined,
      });
      setConsultantUserId("");
      setConsultNote("");
      setIsConsultOpen(false);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không mời được chuyên gia tham vấn."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmSubmitDraft = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMessage("");
    try {
      const updated = await workflowService.submitInstance(instance.id);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không thể gửi trình ký hồ sơ nháp."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmWithdraw = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setErrorMessage("");
    try {
      const updated = await workflowService.withdrawInstance(instance.id, withdrawReason.trim() || undefined);
      setWithdrawReason("");
      setIsWithdrawOpen(false);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không thể rút lại phiếu trình."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmResubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resubmitTitle.trim() || isBusy) return;
    setIsBusy(true);
    setErrorMessage("");
    try {
      const updated = await workflowService.resubmitInstance(instance.id, {
        title: resubmitTitle.trim(),
        summary: resubmitSummary.trim(),
        total_amount: resubmitAmount,
        dntt_reference_number: resubmitDnttRef.trim(),
        form_data: resubmitFormData,
        comment: resubmitComment.trim() || undefined,
      });
      setIsResubmitOpen(false);
      await onUpdated(updated);
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không thể trình lại vòng mới."));
    } finally {
      setIsBusy(false);
    }
  };

  const hasAnyAction =
    decisionButtons.length > 0 || canSubmitDraft || canResubmit || canWithdraw || Boolean(onOpenVoucher);

  if (!hasAnyAction) return null;

  const previewSigUrl = selectedDecisionSpec?.usesInitialsPreview
    ? signatureProfile?.initials_data_url || signatureProfile?.signature_data_url
    : signatureProfile?.signature_data_url || signatureProfile?.initials_data_url;

  const activeStepUpOption = STEP_UP_OPTIONS.find((opt) => opt.value === stepUpMethod);

  return (
    <>
      <div className={`rounded-xl border border-subtle bg-surface-1 ${compact ? "p-3" : "p-4"} space-y-3`}>
        {errorMessage && !selectedDecisionSpec && !isClarifyOpen && !isConsultOpen && !isResubmitOpen && (
          <div
            role="alert"
            className="border-danger-primary/30 rounded-lg border bg-danger-subtle px-3 py-2 text-body-xs-regular text-danger-primary"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {decisionButtons.map((spec) => {
              if (spec.tone === "primary") {
                return (
                  <Button
                    key={spec.decision}
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={spec.label}
                    disabled={isBusy}
                    onClick={() => openDecisionDialog(spec)}
                  />
                );
              }
              return (
                <button
                  key={spec.decision}
                  type="button"
                  disabled={isBusy}
                  onClick={() => openDecisionDialog(spec)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-body-xs-medium transition-colors disabled:opacity-50 ${
                    spec.tone === "danger"
                      ? "border-danger-primary/40 bg-danger-subtle text-danger-primary hover:bg-danger-subtle/80"
                      : "border-warning-primary/40 bg-warning-subtle text-warning-primary hover:bg-warning-subtle/80"
                  }`}
                >
                  {spec.tone === "danger" ? (
                    <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{spec.label}</span>
                </button>
              );
            })}

            {instance.my_actionable_task_id && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setErrorMessage("");
                    setClarifyIsResponse(false);
                    setIsClarifyOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-3 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
                >
                  <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Hỏi làm rõ</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setErrorMessage("");
                    setIsConsultOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-3 text-body-xs-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
                >
                  <UserPlus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Mời chuyên gia tham vấn</span>
                </button>
              </>
            )}

            {canSubmitDraft && (
              <Button
                variant="primary"
                size="sm"
                stretch="auto"
                label="Gửi trình ký chính thức"
                disabled={isBusy}
                onClick={() => void handleConfirmSubmitDraft()}
              />
            )}

            {canResubmit && (
              <button
                type="button"
                disabled={isBusy}
                onClick={openResubmitDialog}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-accent-strong bg-accent-subtle px-3 text-body-xs-medium text-accent-primary transition-colors hover:bg-accent-subtle/80"
              >
                <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Chỉnh sửa & Trình lại vòng mới (Lần {instance.current_round_number + 1})</span>
              </button>
            )}

            {canWithdraw && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setErrorMessage("");
                  setIsWithdrawOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-2 px-3 text-body-xs-medium text-danger-primary transition-colors hover:bg-danger-subtle"
              >
                <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("home.workflows.actions.withdraw")}</span>
              </button>
            )}
          </div>

          {onOpenVoucher && (
            <button
              type="button"
              onClick={onOpenVoucher}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-layer-1 px-3 text-body-xs-medium text-primary transition-colors hover:bg-surface-2"
            >
              <FileText className="size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
              <span>{t("home.workflows.actions.view_voucher")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Signing & Decision Confirmation Modal */}
      <Dialog
        open={Boolean(selectedDecisionSpec)}
        onOpenChange={(open) => {
          if (!open && !isBusy) setSelectedDecisionSpec(null);
        }}
      >
        <DialogContent size="md">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>{selectedDecisionSpec?.label ?? "Xác nhận quyết định trình ký"}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody tabIndex={0}>
              <form onSubmit={(e) => void handleConfirmDecision(e)} className="space-y-4">
                <div className="rounded-lg border border-subtle bg-surface-2 p-3 text-caption-md-regular text-secondary">
                  <div className="flex items-center gap-1.5 font-medium text-primary">
                    <Lock className="size-3.5 text-accent-primary" aria-hidden="true" />
                    <span>Niêm phong dữ liệu (Cryptographic Snapshot Binding)</span>
                  </div>
                  <p className="font-mono mt-1 text-caption-sm-regular break-all text-tertiary">
                    Phiếu {instance.reference_code} · Lần trình {instance.current_round_number} · SHA-256 #
                    {truncateHash(instance.latest_snapshot_sha256, 20)}
                  </p>
                </div>

                {selectedDecisionSpec?.allowsDocumentNumber && (
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Số & ký hiệu văn bản ban hành (tùy chọn cho Văn thư / Người duyệt cuối)</span>
                    <input
                      type="text"
                      value={documentNumber}
                      onChange={(e) => setDocumentNumber(e.target.value)}
                      placeholder="VD: 128/QĐ-CNTT-2026"
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>
                )}

                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>
                    Ý kiến phê duyệt / Ghi chú hội thiêm
                    {selectedDecisionSpec?.requiresComment ? " (bắt buộc)" : " (tùy chọn)"}
                  </span>
                  <textarea
                    rows={3}
                    value={decisionComment}
                    onChange={(e) => setDecisionComment(e.target.value)}
                    placeholder="Nhập ý kiến nhận xét, điều kiện lưu ý hoặc lý do yêu cầu chỉnh sửa..."
                    required={selectedDecisionSpec?.requiresComment}
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>

                {(selectedDecisionSpec?.tone === "primary" || selectedDecisionSpec?.tone === "advisory") && (
                  <div className="space-y-2 rounded-lg border border-subtle bg-surface-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-body-xs-medium text-primary">
                        <PenTool className="size-3.5 text-accent-primary" aria-hidden="true" />
                        <span>
                          {selectedDecisionSpec.usesInitialsPreview
                            ? "Mẫu chữ ký nháy đóng lên Phiếu trình A4"
                            : "Mẫu chữ ký chính thức đóng lên Phiếu trình A4"}
                        </span>
                      </span>
                      {signatureProfile?.job_title && (
                        <span className="text-caption-sm-regular text-tertiary">{signatureProfile.job_title}</span>
                      )}
                    </div>
                    {previewSigUrl ? (
                      <div className="flex items-center justify-center rounded-md border border-subtle bg-white p-2">
                        <img src={previewSigUrl} alt="Xem trước mẫu chữ ký" className="max-h-16 object-contain" />
                      </div>
                    ) : (
                      <p className="text-caption-md-regular text-tertiary">
                        Bạn chưa tải/vẽ mẫu chữ ký cá nhân. Hệ thống sẽ đóng dấu xác nhận điện tử theo họ tên và mã băm.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2 rounded-lg border border-subtle bg-surface-1 p-3">
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span className="flex items-center gap-1.5 text-primary">
                      <ShieldCheck className="size-4 text-success-primary" aria-hidden="true" />
                      <span>Phương thức xác thực tăng cường (Step-Up Authentication)</span>
                    </span>
                    <select
                      value={stepUpMethod}
                      onChange={(e) => {
                        setStepUpMethod(e.target.value as TStepUpAuthMethod);
                        setStepUpCode("");
                      }}
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                    >
                      {STEP_UP_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {stepUpMethod !== "NONE" && (
                    <label className="block space-y-1 text-body-xs-medium text-secondary">
                      <span>{activeStepUpOption?.hint || "Mã xác thực"}</span>
                      <input
                        type="password"
                        autoComplete="one-time-code"
                        value={stepUpCode}
                        onChange={(e) => setStepUpCode(e.target.value)}
                        placeholder={stepUpMethod === "PIN" || stepUpMethod === "TOTP" ? "••••••" : "Nhập mã xác thực"}
                        required
                        className="font-mono h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                      />
                    </label>
                  )}
                </div>

                {errorMessage && (
                  <p role="alert" className="text-body-xs-regular text-danger-primary">
                    {errorMessage}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Hủy"
                    disabled={isBusy}
                    onClick={() => setSelectedDecisionSpec(null)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={isBusy ? "Đang xử lý..." : "Xác nhận & Ghi sổ cái"}
                    disabled={isBusy}
                  />
                </div>
              </form>
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>

      {/* Clarify Modal */}
      <Dialog open={isClarifyOpen} onOpenChange={(open) => !open && !isBusy && setIsClarifyOpen(false)}>
        <DialogContent size="md">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>Yêu cầu giải trình / Làm rõ hồ sơ</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody tabIndex={0}>
              <form onSubmit={(e) => void handleConfirmClarify(e)} className="space-y-4">
                <p className="text-body-xs-regular text-secondary">
                  Đặt câu hỏi cho người trình mà không hủy bỏ các chữ ký của những phòng ban đã duyệt trước đó.
                </p>
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Nội dung câu hỏi cần làm rõ</span>
                  <textarea
                    rows={3}
                    value={clarifyText}
                    onChange={(e) => setClarifyText(e.target.value)}
                    required
                    placeholder="Nhập điểm cần bổ sung thông tin hoặc giải trình..."
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>
                {errorMessage && (
                  <p role="alert" className="text-body-xs-regular text-danger-primary">
                    {errorMessage}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Đóng"
                    onClick={() => setIsClarifyOpen(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label="Gửi yêu cầu làm rõ"
                    disabled={!clarifyText.trim() || isBusy}
                  />
                </div>
              </form>
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>

      {/* Consult Specialist Modal */}
      <Dialog open={isConsultOpen} onOpenChange={(open) => !open && !isBusy && setIsConsultOpen(false)}>
        <DialogContent size="md">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>Mời chuyên gia tham vấn chuyên môn</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody tabIndex={0}>
              <form onSubmit={(e) => void handleConfirmConsult(e)} className="space-y-4">
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Chọn chuyên gia tham vấn</span>
                  <select
                    value={consultantUserId}
                    onChange={(e) => setConsultantUserId(e.target.value)}
                    required
                    className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-sm-regular text-primary"
                  >
                    <option value="">— Chọn nhân sự trong danh bạ —</option>
                    {(directory?.users ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.display_name} ({u.email}){u.job_title ? ` · ${u.job_title}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Nội dung đề nghị tham vấn</span>
                  <textarea
                    rows={3}
                    value={consultNote}
                    onChange={(e) => setConsultNote(e.target.value)}
                    placeholder="VD: Nhờ anh/chị rà soát điều khoản bảo mật SLA hạ tầng..."
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>
                {errorMessage && (
                  <p role="alert" className="text-body-xs-regular text-danger-primary">
                    {errorMessage}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Hủy"
                    onClick={() => setIsConsultOpen(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label="Gửi lời mời tham vấn"
                    disabled={!consultantUserId || isBusy}
                  />
                </div>
              </form>
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>

      {/* Withdraw Modal */}
      <Dialog open={isWithdrawOpen} onOpenChange={(open) => !open && !isBusy && setIsWithdrawOpen(false)}>
        <DialogContent size="md">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>Rút lại phiếu trình ký</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody tabIndex={0}>
              <form onSubmit={(e) => void handleConfirmWithdraw(e)} className="space-y-4">
                <p className="text-body-xs-regular text-secondary">
                  Phiếu trình sẽ chuyển sang trạng thái Đã rút hồ sơ và mở khóa dữ liệu gốc.
                </p>
                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Lý do rút hồ sơ</span>
                  <textarea
                    rows={2}
                    value={withdrawReason}
                    onChange={(e) => setWithdrawReason(e.target.value)}
                    placeholder="Nhập lý do rút phiếu trình..."
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Không rút"
                    onClick={() => setIsWithdrawOpen(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label="Xác nhận rút hồ sơ"
                    disabled={isBusy}
                  />
                </div>
              </form>
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>

      {/* Resubmit Round N+1 Modal */}
      <Dialog open={isResubmitOpen} onOpenChange={(open) => !open && !isBusy && setIsResubmitOpen(false)}>
        <DialogContent size="lg">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>
                  Chỉnh sửa & Trình lại vòng mới (Lần trình {instance.current_round_number + 1})
                </DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody tabIndex={0}>
              <form onSubmit={(e) => void handleConfirmResubmit(e)} className="space-y-4">
                <div className="rounded-lg border border-accent-strong/30 bg-accent-subtle p-3 text-caption-md-regular text-accent-primary">
                  <CheckCircle2 className="mr-1.5 inline size-3.5" aria-hidden="true" />
                  Hệ thống sẽ tự động bóc tách bảng đối chiếu thay đổi (Red/Green Diff) giữa Lần trình{" "}
                  {instance.current_round_number} và Lần trình {instance.current_round_number + 1} để người duyệt rà
                  soát nhanh.
                </div>

                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Tiêu đề tờ trình</span>
                  <input
                    type="text"
                    value={resubmitTitle}
                    onChange={(e) => setResubmitTitle(e.target.value)}
                    required
                    className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                  />
                </label>

                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Tóm tắt nội dung cập nhật</span>
                  <textarea
                    rows={3}
                    value={resubmitSummary}
                    onChange={(e) => setResubmitSummary(e.target.value)}
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Tổng giá trị (VNĐ)</span>
                    <input
                      type="number"
                      min="0"
                      value={resubmitAmount}
                      onChange={(e) => setResubmitAmount(e.target.value)}
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Mã tham chiếu ĐNTT (nếu có)</span>
                    <input
                      type="text"
                      value={resubmitDnttRef}
                      onChange={(e) => setResubmitDnttRef(e.target.value)}
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                    />
                  </label>
                </div>

                {Object.keys(resubmitFormData).length > 0 && (
                  <div className="space-y-3 rounded-lg border border-subtle bg-surface-2 p-3">
                    <p className="text-body-xs-semibold text-primary">Cập nhật dữ liệu biểu mẫu chuyên môn</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {Object.entries(resubmitFormData).map(([key, value]) => (
                        <label key={key} className="block space-y-1 text-caption-md-medium text-secondary">
                          <span>{getFieldDisplayLabel(key)}</span>
                          <input
                            type="text"
                            value={String(value ?? "")}
                            onChange={(e) =>
                              setResubmitFormData((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                  <span>Giải trình nội dung đã chỉnh sửa cho hội đồng duyệt</span>
                  <textarea
                    rows={2}
                    value={resubmitComment}
                    onChange={(e) => setResubmitComment(e.target.value)}
                    placeholder="VD: Đã điều chỉnh dự toán và cập nhật điều khoản bảo hành theo yêu cầu..."
                    className="w-full rounded-md border border-subtle bg-surface-1 p-3 text-body-sm-regular text-primary"
                  />
                </label>

                {errorMessage && (
                  <p role="alert" className="text-body-xs-regular text-danger-primary">
                    {errorMessage}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    stretch="auto"
                    label="Hủy"
                    onClick={() => setIsResubmitOpen(false)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={isBusy ? "Đang gửi..." : `Trình lại Lần ${instance.current_round_number + 1}`}
                    disabled={!resubmitTitle.trim() || isBusy}
                  />
                </div>
              </form>
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>
    </>
  );
}
