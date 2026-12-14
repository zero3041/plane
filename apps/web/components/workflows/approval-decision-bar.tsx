/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import {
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
  getWorkflowErrorMessage,
  truncateHash,
  type IDecisionButtonSpec,
} from "./workflow-helpers";
import { SignatureCanvasPad } from "./signature-delegation-settings";

interface ApprovalDecisionBarProps {
  instance: IApprovalInstanceDetail;
  currentUserId?: string;
  workspaceSlug?: string;
  voucherHref?: string;
  onUpdated: (updated: IApprovalInstanceDetail) => void | Promise<void>;
  compact?: boolean;
}

const STEP_UP_OPTIONS: Array<{ value: TStepUpAuthMethod; label: string; hint: string }> = [
  { value: "NONE", label: "Không yêu cầu thêm (Xác thực phiên đăng nhập)", hint: "" },
  { value: "PASSWORD", label: "Mật khẩu tài khoản", hint: "Nhập mật khẩu đăng nhập hiện tại của bạn" },
  { value: "PIN", label: "Mã PIN ký duyệt 6 chữ số", hint: "Nhập mã PIN phê duyệt 6 chữ số đã thiết lập" },
  { value: "TOTP", label: "Mã OTP từ ứng dụng xác thực", hint: "Nhập mã 6 số đang hiển thị trong ứng dụng xác thực" },
  { value: "SMARTCA", label: "Chữ ký số từ xa VNPT SmartCA", hint: "Nhập mã xác nhận phiên ký VNPT SmartCA" },
  { value: "MYSIGN", label: "Chữ ký số từ xa Viettel MySign", hint: "Nhập mã xác nhận phiên ký Viettel MySign" },
  { value: "USB_TOKEN", label: "Chữ ký số bằng thiết bị USB", hint: "Nhập mã PIN của thiết bị ký số USB" },
];

export function ApprovalDecisionBar({
  instance,
  currentUserId,
  workspaceSlug,
  voucherHref,
  onUpdated,
  compact = false,
}: ApprovalDecisionBarProps) {
  const { t } = useTranslation();
  const [selectedDecisionSpec, setSelectedDecisionSpec] = useState<IDecisionButtonSpec | null>(null);
  const [decisionComment, setDecisionComment] = useState("");
  const [documentNumber, setDocumentNumber] = useState(instance.document_number || "");
  const [stepUpMethod, setStepUpMethod] = useState<TStepUpAuthMethod>("NONE");
  const [stepUpCode, setStepUpCode] = useState("");
  const [signatureMode, setSignatureMode] = useState<"draw" | "saved">("draw");
  const [drawnSignatureDataUrl, setDrawnSignatureDataUrl] = useState("");
  const signatureModeTouchedRef = useRef(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const [isClarifyOpen, setIsClarifyOpen] = useState(false);
  const [clarifyText, setClarifyText] = useState("");
  const [clarifyIsResponse, setClarifyIsResponse] = useState(false);

  const [isConsultOpen, setIsConsultOpen] = useState(false);
  const [consultantUserId, setConsultantUserId] = useState("");
  const [consultNote, setConsultNote] = useState("");

  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");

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
  const canResubmit = isSubmitter && ["CHANGES_REQUESTED", "WITHDRAWN", "REJECTED"].includes(instance.status);
  const canWithdraw = isSubmitter && (instance.status === "PENDING" || instance.status === "CLARIFICATION_NEEDED");

  const effectiveWs = workspaceSlug || instance.origin_workspace?.slug || "";
  const resolvedVoucherHref =
    voucherHref ??
    (effectiveWs ? `/${effectiveWs}/workflows/${instance.id}/voucher/` : `/workflows/${instance.id}/voucher/`);
  const resubmitStudioHref = effectiveWs
    ? `/${effectiveWs}/workflows/new/?resubmitId=${encodeURIComponent(instance.id)}`
    : `/workflows/new/?resubmitId=${encodeURIComponent(instance.id)}`;
  const signatureSettingsHref = effectiveWs
    ? `/${effectiveWs}/workflows/?tab=signature_settings`
    : "/workflows/?tab=signature_settings";

  const previewSigUrl = selectedDecisionSpec?.usesInitialsPreview
    ? signatureProfile?.initials_data_url || signatureProfile?.signature_data_url
    : signatureProfile?.signature_data_url || signatureProfile?.initials_data_url;

  useEffect(() => {
    if (!selectedDecisionSpec || !signatureProfile || !previewSigUrl || signatureModeTouchedRef.current) return;
    setSignatureMode("saved");
  }, [previewSigUrl, selectedDecisionSpec, signatureProfile]);

  const openDecisionDialog = (spec: IDecisionButtonSpec) => {
    setErrorMessage("");
    setDecisionComment("");
    setDocumentNumber(instance.document_number || "");
    setStepUpMethod("NONE");
    setStepUpCode("");
    setDrawnSignatureDataUrl("");
    signatureModeTouchedRef.current = false;
    setSignatureMode(previewSigUrl ? "saved" : "draw");
    setIdempotencyKey(generateIdempotencyKey("decide"));
    setSelectedDecisionSpec(spec);
  };

  const handleConfirmDecision = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!selectedDecisionSpec || !instance.my_actionable_task_id || isBusy) return;
    if (selectedDecisionSpec.requiresComment && !decisionComment.trim()) {
      setErrorMessage("Vui lòng nhập ý kiến / lý do trước khi xác nhận thao tác này.");
      return;
    }
    if (stepUpMethod !== "NONE" && !stepUpCode.trim()) {
      setErrorMessage("Vui lòng nhập mã xác thực bổ sung để ký số hoặc phê duyệt.");
      return;
    }
    const needsSignatureImage = selectedDecisionSpec.tone === "primary" || selectedDecisionSpec.tone === "advisory";
    if (needsSignatureImage && signatureMode === "draw" && !drawnSignatureDataUrl) {
      setErrorMessage("Vui lòng vẽ chữ ký trong khung hoặc chọn dùng mẫu chữ ký đã lưu.");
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
        signature_image_data_url: needsSignatureImage && signatureMode === "draw" ? drawnSignatureDataUrl : undefined,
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
      const status =
        typeof error === "object" && error !== null && "response" in error
          ? (error as { response?: { status?: number } }).response?.status
          : undefined;
      setErrorMessage(
        status === 401
          ? "Phiên xác thực đã hết hạn hoặc không được API chấp nhận. Hãy tải lại trang, đăng nhập lại rồi thử ký."
          : getWorkflowErrorMessage(error, "Không thể thực hiện ký duyệt. Vui lòng kiểm tra lại.")
      );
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

  const activeStepUpOption = STEP_UP_OPTIONS.find((opt) => opt.value === stepUpMethod);

  return (
    <>
      <div className={`rounded-xl border border-subtle bg-surface-1 ${compact ? "p-3" : "p-4"} space-y-3`}>
        {errorMessage && !selectedDecisionSpec && !isClarifyOpen && !isConsultOpen && (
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
              <Link
                to={resubmitStudioHref}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-accent-strong bg-accent-subtle px-3 text-body-xs-semibold text-accent-primary transition-colors hover:bg-accent-subtle/80"
              >
                <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {instance.status === "REJECTED" ? "Chỉnh sửa & trình vòng mới" : "Chỉnh sửa & trình lại"} · Lần{" "}
                  {instance.current_round_number + 1}
                </span>
              </Link>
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

          <Link
            to={resolvedVoucherHref}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-layer-1 px-3 text-body-xs-medium text-primary transition-colors hover:bg-surface-2"
          >
            <FileText className="size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
            <span>{t("home.workflows.actions.view_voucher")}</span>
          </Link>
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
                    <span>Niêm phong bản chụp dữ liệu hồ sơ</span>
                  </div>
                  <p className="font-mono mt-1 text-caption-sm-regular break-all text-tertiary">
                    Phiếu {instance.reference_code} · Lần trình {instance.current_round_number} · SHA-256 #
                    {truncateHash(instance.latest_snapshot_sha256, 20)}
                  </p>
                </div>

                {selectedDecisionSpec?.allowsDocumentNumber && (
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span>Số &amp; ký hiệu văn bản ban hành (tùy chọn cho Văn thư / Người duyệt cuối)</span>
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
                    Ý kiến phê duyệt / Ghi chú tham gia ý kiến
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
                  <div className="space-y-3 rounded-lg border border-subtle bg-surface-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-body-xs-medium text-primary">
                        <PenTool className="size-3.5 text-accent-primary" aria-hidden="true" />
                        <span>{selectedDecisionSpec.usesInitialsPreview ? "Chữ ký nháy" : "Chữ ký phê duyệt"}</span>
                      </span>
                      {signatureProfile?.job_title && (
                        <span className="text-caption-sm-regular text-tertiary">{signatureProfile.job_title}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Chọn chế độ ký">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={signatureMode === "draw"}
                        onClick={() => {
                          signatureModeTouchedRef.current = true;
                          setSignatureMode("draw");
                        }}
                        className={`rounded-md border px-3 py-1.5 text-caption-md-medium ${
                          signatureMode === "draw"
                            ? "border-accent-strong bg-accent-subtle text-accent-primary"
                            : "border-subtle bg-surface-1 text-secondary"
                        }`}
                      >
                        Vẽ ký trực tiếp
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={signatureMode === "saved"}
                        disabled={!previewSigUrl}
                        onClick={() => {
                          signatureModeTouchedRef.current = true;
                          setSignatureMode("saved");
                        }}
                        className={`rounded-md border px-3 py-1.5 text-caption-md-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                          signatureMode === "saved"
                            ? "border-accent-strong bg-accent-subtle text-accent-primary"
                            : "border-subtle bg-surface-1 text-secondary"
                        }`}
                      >
                        Dùng mẫu đã lưu
                      </button>
                    </div>

                    {signatureMode === "draw" ? (
                      <SignatureCanvasPad
                        label="Chữ ký cho lần duyệt này"
                        description="Vẽ bằng chuột, trackpad hoặc cảm ứng. Chữ ký được lưu khi bạn xác nhận duyệt."
                        value={drawnSignatureDataUrl}
                        onChange={setDrawnSignatureDataUrl}
                        allowUpload={false}
                      />
                    ) : previewSigUrl ? (
                      <div className="flex items-center justify-center rounded-md border border-subtle bg-white p-2">
                        <img src={previewSigUrl} alt="Xem trước mẫu chữ ký" className="max-h-16 object-contain" />
                      </div>
                    ) : (
                      <p className="text-caption-md-regular text-tertiary">
                        Bạn chưa lưu mẫu chữ ký cá nhân. Hãy vẽ trực tiếp ở chế độ này hoặc thiết lập mẫu trong hồ sơ
                        chữ ký.
                      </p>
                    )}
                    <Link
                      to={signatureSettingsHref}
                      className="inline-flex items-center gap-1.5 text-caption-md-medium text-accent-primary hover:underline"
                    >
                      <PenTool className="size-3.5" aria-hidden="true" />
                      {previewSigUrl ? "Vẽ lại / đổi mẫu chữ ký" : "Vẽ chữ ký bằng chuột và lưu mẫu"}
                    </Link>
                  </div>
                )}

                <div className="space-y-2 rounded-lg border border-subtle bg-surface-1 p-3">
                  <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                    <span className="flex items-center gap-1.5 text-primary">
                      <ShieldCheck className="size-4 text-success-primary" aria-hidden="true" />
                      <span>Phương thức xác thực bổ sung khi ký</span>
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
                    type="button"
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={isBusy ? "Đang xử lý..." : "Xác nhận & Ghi sổ cái"}
                    disabled={isBusy}
                    onClick={() => void handleConfirmDecision()}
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
                    placeholder="VD: Nhờ anh/chị rà soát cam kết thời gian hoạt động của hạ tầng..."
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
    </>
  );
}
