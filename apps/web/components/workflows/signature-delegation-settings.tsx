/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, PointerEvent as ReactPointerEvent } from "react";
import useSWR from "swr";
import { Eraser, KeyRound, PenTool, ShieldCheck, Trash2, Upload, UserCheck } from "lucide-react";
import { Button } from "@makeplane/propel/components/button";
import { Switch } from "@makeplane/propel/components/switch";
import type { IUserSignatureProfilePayload, TCaProvider } from "@plane/types";
import { workflowService } from "@/services/workflow.service";
import { formatDateTimeVi, getWorkflowErrorMessage } from "./workflow-helpers";

export interface SignatureCanvasPadProps {
  label: string;
  description: string;
  value: string;
  onChange: (dataUrl: string) => void;
  allowUpload?: boolean;
  sampleLabel?: string;
}

interface SignaturePoint {
  x: number;
  y: number;
}

type SignatureStroke = SignaturePoint[];
type PointerSample = Pick<globalThis.PointerEvent, "clientX" | "clientY">;

const SIGNATURE_CANVAS_FALLBACK_WIDTH = 360;
const SIGNATURE_CANVAS_FALLBACK_HEIGHT = 112;
const SIGNATURE_CANVAS_MAX_PIXEL_RATIO = 3;
const SIGNATURE_STROKE_WIDTH = 2.6;

function getCoords(canvas: HTMLCanvasElement, event: PointerSample): SignaturePoint {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / (rect.width || 1))),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / (rect.height || 1))),
  };
}

function drawSignatureStroke(
  ctx: CanvasRenderingContext2D,
  stroke: SignatureStroke,
  width: number,
  height: number
) {
  const [first, ...remaining] = stroke;
  if (!first) return;

  const firstX = first.x * width;
  const firstY = first.y * height;
  ctx.beginPath();
  ctx.moveTo(firstX, firstY);

  if (remaining.length === 0) {
    ctx.arc(firstX, firstY, SIGNATURE_STROKE_WIDTH / 2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    return;
  }

  for (let index = 0; index < remaining.length - 1; index += 1) {
    const point = remaining[index];
    const nextPoint = remaining[index + 1];
    if (!point || !nextPoint) continue;
    ctx.quadraticCurveTo(
      point.x * width,
      point.y * height,
      ((point.x + nextPoint.x) / 2) * width,
      ((point.y + nextPoint.y) / 2) * height
    );
  }

  const last = remaining[remaining.length - 1];
  if (last) ctx.lineTo(last.x * width, last.y * height);
  ctx.stroke();
}

function redrawSignatureCanvas(canvas: HTMLCanvasElement, strokes: SignatureStroke[]) {
  const rect = canvas.getBoundingClientRect();
  const cssWidth = rect.width || SIGNATURE_CANVAS_FALLBACK_WIDTH;
  const cssHeight = rect.height || SIGNATURE_CANVAS_FALLBACK_HEIGHT;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, SIGNATURE_CANVAS_MAX_PIXEL_RATIO);
  const backingWidth = Math.max(1, Math.round(cssWidth * pixelRatio));
  const backingHeight = Math.max(1, Math.round(cssHeight * pixelRatio));

  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = SIGNATURE_STROKE_WIDTH;
  ctx.strokeStyle = "#0f172a";

  strokes.forEach((stroke) => drawSignatureStroke(ctx, stroke, cssWidth, cssHeight));
}

function padTwoDigits(n: number): string {
  return String(n).padStart(2, "0");
}

export function SignatureCanvasPad({
  label,
  description,
  value,
  onChange,
  allowUpload = true,
  sampleLabel = "Mẫu chữ ký đang lưu",
}: SignatureCanvasPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef<SignatureStroke[]>([]);
  const activeStrokeRef = useRef<SignatureStroke | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const redraw = () => redrawSignatureCanvas(canvas, strokesRef.current);
    redraw();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", redraw);
      return () => window.removeEventListener("resize", redraw);
    }

    const resizeObserver = new ResizeObserver(redraw);
    resizeObserver.observe(canvas);
    return () => resizeObserver.disconnect();
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.pointerType !== "touch") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const { x, y } = getCoords(canvas, event);
    const stroke = [{ x, y }];
    strokesRef.current = [...strokesRef.current, stroke];
    activeStrokeRef.current = stroke;
    isDrawingRef.current = true;
    redrawSignatureCanvas(canvas, strokesRef.current);
  };

  const appendPointerSamples = (canvas: HTMLCanvasElement, event: ReactPointerEvent<HTMLCanvasElement>) => {
    const currentStroke = activeStrokeRef.current;
    if (!currentStroke) return;

    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent];
    const rect = canvas.getBoundingClientRect();
    let nextStroke = currentStroke;

    samples.forEach((sample) => {
      const point = getCoords(canvas, sample);
      const previous = nextStroke[nextStroke.length - 1];
      if (!previous) return;
      const distance = Math.hypot((point.x - previous.x) * rect.width, (point.y - previous.y) * rect.height);
      if (distance < 0.25) return;
      nextStroke = [...nextStroke, point];
      strokesRef.current = strokesRef.current.map((stroke) => (stroke === activeStrokeRef.current ? nextStroke : stroke));
      activeStrokeRef.current = nextStroke;
    });
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    appendPointerSamples(canvas, event);
    redrawSignatureCanvas(canvas, strokesRef.current);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    appendPointerSamples(canvas, event);
    activeStrokeRef.current = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    redrawSignatureCanvas(canvas, strokesRef.current);
    onChange(canvas.toDataURL("image/png"));
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) redrawSignatureCanvas(canvas, strokesRef.current);
    onChange("");
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") {
        strokesRef.current = [];
        activeStrokeRef.current = null;
        isDrawingRef.current = false;
        const canvas = canvasRef.current;
        if (canvas) redrawSignatureCanvas(canvas, strokesRef.current);
        onChange(reader.result);
      }
    });
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-subtle bg-surface-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-body-xs-semibold text-primary">
            <PenTool className="size-3.5 text-accent-primary" aria-hidden="true" />
            <span>{label}</span>
          </h4>
          <p className="text-caption-sm-regular text-tertiary">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          {allowUpload && (
            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-subtle bg-surface-1 px-2.5 py-1 text-caption-sm-medium text-secondary hover:bg-layer-1 hover:text-primary">
              <Upload className="size-3" aria-hidden="true" />
              <span>Tải ảnh PNG</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          )}
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-1 px-2.5 py-1 text-caption-sm-medium text-secondary hover:bg-layer-1 hover:text-danger-primary"
          >
            <Eraser className="size-3" aria-hidden="true" />
            <span>Xóa nét</span>
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <span className="text-caption-sm-medium text-secondary">Vẽ bằng chuột / trackpad / cảm ứng</span>
          <canvas
            ref={canvasRef}
            width={SIGNATURE_CANVAS_FALLBACK_WIDTH}
            height={SIGNATURE_CANVAS_FALLBACK_HEIGHT}
            aria-label={`${label}. Vẽ bằng chuột, trackpad hoặc màn hình cảm ứng.`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="border-neutral-300 h-28 w-full cursor-crosshair touch-none rounded-lg border border-dashed bg-white"
          />
        </div>

        <div className="space-y-1">
          <span className="text-caption-sm-medium text-secondary">{sampleLabel}</span>
          <div className="flex h-28 items-center justify-center rounded-lg border border-subtle bg-white p-2">
            {value ? (
              <img src={value} alt={label} className="max-h-24 max-w-full object-contain" />
            ) : (
              <span className="text-neutral-400 text-caption-sm-regular">Chưa có mẫu chữ ký</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function getDefaultDateTimeLocal(offsetHours: number): string {
  const date = new Date(Date.now() + offsetHours * 3_600_000);
  return `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}T${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`;
}

export function SignatureDelegationSettings() {
  const {
    data: profile,
    isLoading: profileLoading,
    mutate: mutateProfile,
  } = useSWR("WORKFLOW_MY_SIGNATURE_PROFILE", () => workflowService.getSignatureProfile());
  const {
    data: delegations = [],
    isLoading: delegationsLoading,
    mutate: mutateDelegations,
  } = useSWR("WORKFLOW_MY_DELEGATIONS", () => workflowService.getDelegations());
  const { data: directory } = useSWR("WORKFLOW_DIRECTORY", () => workflowService.getDirectory());
  const { data: templates = [] } = useSWR("WORKFLOW_TEMPLATES", () => workflowService.getTemplates());

  const [jobTitle, setJobTitle] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [initialsDataUrl, setInitialsDataUrl] = useState("");
  const [signatureDataUrl, setSignatureDataUrl] = useState("");
  const [caProvider, setCaProvider] = useState<TCaProvider>("NONE");
  const [newPin, setNewPin] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [enableNewTotp, setEnableNewTotp] = useState(false);
  const [totpProvisioningUri, setTotpProvisioningUri] = useState<string | null>(null);

  const [delegateeId, setDelegateeId] = useState("");
  const [delegationTemplateId, setDelegationTemplateId] = useState("");
  const [validFrom, setValidFrom] = useState(() => getDefaultDateTimeLocal(0));
  const [validUntil, setValidUntil] = useState(() => getDefaultDateTimeLocal(72));
  const [delegationReason, setDelegationReason] = useState("");

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingDelegation, setIsSavingDelegation] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (profile) {
      setJobTitle(profile.job_title ?? "");
      setDepartmentName(profile.department_name ?? "");
      setInitialsDataUrl(profile.initials_data_url ?? "");
      setSignatureDataUrl(profile.signature_data_url ?? "");
      setCaProvider(profile.ca_provider ?? "NONE");
      if (profile.totp_provisioning_uri) {
        setTotpProvisioningUri(profile.totp_provisioning_uri);
      }
    }
  }, [profile]);

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingProfile) return;
    if (newPin && !/^\d{6}$/.test(newPin)) {
      setErrorMessage("Mã PIN phê duyệt phải gồm đúng 6 chữ số (0-9).");
      return;
    }

    setIsSavingProfile(true);
    setErrorMessage("");
    setNotice("");
    try {
      const payload: IUserSignatureProfilePayload = {
        job_title: jobTitle.trim(),
        department_name: departmentName.trim(),
        initials_data_url: initialsDataUrl,
        signature_data_url: signatureDataUrl,
        ca_provider: caProvider,
        enable_new_totp: enableNewTotp || undefined,
      };
      if (newPin) {
        payload.new_pin = newPin;
        if (currentPassword) payload.current_password = currentPassword;
      }

      const updated = await workflowService.updateSignatureProfile(payload);
      setNewPin("");
      setCurrentPassword("");
      setEnableNewTotp(false);
      if (updated.totp_provisioning_uri) {
        setTotpProvisioningUri(updated.totp_provisioning_uri);
      }
      await mutateProfile(updated, { revalidate: false });
      setNotice("Đã lưu hồ sơ chữ ký điện tử và cấu hình xác thực tăng cường.");
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không lưu được hồ sơ chữ ký điện tử."));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleCreateDelegation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!delegateeId || !validFrom || !validUntil || isSavingDelegation) return;

    setIsSavingDelegation(true);
    setErrorMessage("");
    setNotice("");
    try {
      await workflowService.createDelegation({
        delegatee_id: delegateeId,
        template_id: delegationTemplateId || null,
        valid_from: new Date(validFrom).toISOString(),
        valid_until: new Date(validUntil).toISOString(),
        reason: delegationReason.trim() || "Ủy quyền ký duyệt trong thời gian công tác / vắng mặt",
      });
      setDelegateeId("");
      setDelegationTemplateId("");
      setDelegationReason("");
      await mutateDelegations();
      setNotice("Đã kích hoạt ủy quyền ký duyệt khi vắng mặt.");
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không tạo được ủy quyền ký duyệt."));
    } finally {
      setIsSavingDelegation(false);
    }
  };

  const handleDeleteDelegation = async (id: string) => {
    setErrorMessage("");
    setNotice("");
    try {
      await workflowService.deleteDelegation(id);
      await mutateDelegations();
      setNotice("Đã thu hồi ủy quyền ký duyệt.");
    } catch (error) {
      setErrorMessage(getWorkflowErrorMessage(error, "Không thu hồi được ủy quyền."));
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="border-success-primary/30 rounded-lg border bg-success-subtle px-4 py-3 text-body-xs-regular text-success-primary"
        >
          {notice}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="border-danger-primary/30 rounded-lg border bg-danger-subtle px-4 py-3 text-body-xs-regular text-danger-primary"
        >
          {errorMessage}
        </div>
      )}

      {/* Hồ sơ chữ ký và xác thực tăng cường */}
      <form
        onSubmit={(e) => void handleSaveProfile(e)}
        className="space-y-5 rounded-xl border border-subtle bg-surface-1 p-5"
      >
        <div className="space-y-1">
          <h2 className="text-body-md-semibold text-primary">Mẫu chữ ký hiển thị & Xác thực khi duyệt</h2>
          <p className="text-body-xs-regular text-tertiary">
            Vẽ bằng chuột, trackpad hoặc màn hình cảm ứng rồi bấm Lưu hồ sơ chữ ký bên dưới. Ảnh mẫu được hiển thị trên
            phiếu; thao tác phê duyệt vẫn được ghi riêng vào nhật ký hồ sơ.
          </p>
        </div>

        {profileLoading ? (
          <p className="py-6 text-body-xs-regular text-secondary">Đang tải hồ sơ chữ ký cá nhân...</p>
        ) : (
          <>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Chức danh hiển thị trên Phiếu trình A4</span>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="VD: Trưởng phòng Công nghệ thông tin / Kế toán trưởng"
                  className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                />
              </label>
              <label className="block space-y-1.5 text-body-xs-medium text-secondary">
                <span>Đơn vị / Phòng ban công tác</span>
                <input
                  type="text"
                  value={departmentName}
                  onChange={(e) => setDepartmentName(e.target.value)}
                  placeholder="VD: Khối Công nghệ & Chuyển đổi số"
                  className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-sm-regular text-primary"
                />
              </label>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <SignatureCanvasPad
                label="Mẫu chữ ký nháy"
                description="Dùng khi ký nháy thẩm định kỹ thuật và tham gia ý kiến liên phòng ban."
                value={initialsDataUrl}
                onChange={setInitialsDataUrl}
              />
              <SignatureCanvasPad
                label="Mẫu chữ ký hiển thị (đầy đủ)"
                description="Ảnh mẫu được lưu kèm phiếu khi bạn xác nhận quyết định phê duyệt."
                value={signatureDataUrl}
                onChange={setSignatureDataUrl}
              />
            </div>

            <div className="grid gap-4 rounded-xl border border-subtle bg-surface-2 p-4 lg:grid-cols-3">
              {/* Mã PIN gồm 6 chữ số */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-body-xs-semibold text-primary">
                    <KeyRound className="size-3.5 text-accent-primary" aria-hidden="true" />
                    <span>Mã PIN ký duyệt 6 số</span>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-caption-sm-medium ${
                      profile?.has_pin ? "bg-success-subtle text-success-primary" : "bg-layer-1 text-tertiary"
                    }`}
                  >
                    {profile?.has_pin ? "Đã thiết lập" : "Chưa bật"}
                  </span>
                </div>
                <label className="block space-y-1 text-caption-md-regular text-secondary">
                  <span>Đặt / Đổi mã PIN 6 chữ số mới</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="Nhập 6 số (VD: 123456)"
                    className="font-mono h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
                  />
                </label>
                {newPin && (
                  <label className="block space-y-1 text-caption-md-regular text-secondary">
                    <span>Mật khẩu đăng nhập hiện tại (xác minh đổi PIN)</span>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Mật khẩu tài khoản..."
                      className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
                    />
                  </label>
                )}
              </div>

              {/* Mã xác thực dùng một lần theo thời gian */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-body-xs-semibold text-primary">
                    <ShieldCheck className="size-3.5 text-success-primary" aria-hidden="true" />
                    <span>Mã xác thực dùng một lần theo thời gian (RFC 6238)</span>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-caption-sm-medium ${
                      profile?.has_totp ? "bg-success-subtle text-success-primary" : "bg-layer-1 text-tertiary"
                    }`}
                  >
                    {profile?.has_totp ? "Đã kích hoạt" : "Chưa kích hoạt"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-subtle bg-surface-1 px-3 py-2">
                  <span className="text-caption-md-regular text-secondary">Tạo khóa xác thực mới khi lưu</span>
                  <Switch
                    size="sm"
                    checked={enableNewTotp}
                    onCheckedChange={setEnableNewTotp}
                    aria-label="Tạo khóa xác thực mới"
                  />
                </div>
                {totpProvisioningUri && (
                  <div className="space-y-1 rounded-lg border border-accent-strong/30 bg-accent-subtle p-2.5">
                    <p className="text-caption-sm-semibold text-accent-primary">
                      Địa chỉ cấu hình ứng dụng Google/Microsoft Authenticator:
                    </p>
                    <p className="font-mono text-[11px] break-all text-primary">{totpProvisioningUri}</p>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(totpProvisioningUri)}
                      className="text-caption-sm-medium text-accent-primary underline"
                    >
                      Sao chép địa chỉ cấu hình
                    </button>
                  </div>
                )}
              </div>

              {/* Level 3 CA Provider */}
              <div className="space-y-2">
                <span className="block text-body-xs-semibold text-primary">
                  Nhà cung cấp chứng thư số (Mức 3)
                </span>
                <label className="block space-y-1 text-caption-md-regular text-secondary">
                  <span>Phương thức kết nối ký số từ xa hoặc thiết bị ký số USB</span>
                  <select
                    value={caProvider}
                    onChange={(e) => setCaProvider(e.target.value as TCaProvider)}
                    className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
                  >
                    <option value="NONE">Chưa kết nối CA ngoài (Dùng Mức 1 & Mức 2)</option>
                    <option value="VNPT_SMARTCA">VNPT SmartCA (ký số từ xa)</option>
                    <option value="VIETTEL_MYSIGN">Viettel MySign (ký số từ xa)</option>
                    <option value="USB_TOKEN">Thiết bị ký số USB (chuẩn PKCS#11 nội bộ)</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                stretch="auto"
                label={isSavingProfile ? "Đang lưu cấu hình..." : "Lưu hồ sơ chữ ký & bảo mật"}
                disabled={isSavingProfile}
              />
            </div>
          </>
        )}
      </form>

      {/* Ủy quyền phê duyệt khi vắng mặt */}
      <section className="space-y-5 rounded-xl border border-subtle bg-surface-1 p-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-body-md-semibold text-primary">
            <UserCheck className="size-4 text-accent-primary" aria-hidden="true" />
            <span>Ủy quyền Ký duyệt Vắng mặt (Out-of-Office Delegation)</span>
          </h2>
          <p className="text-body-xs-regular text-tertiary">
            Khi bạn đi công tác hoặc nghỉ phép, hệ thống tự động chuyển quyền ký sang người nhận ủy quyền và ghi rõ dòng
            chú thích pháp lý “Ký thay theo ủy quyền” trên Phiếu trình A4 & Sổ cái kiểm toán.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleCreateDelegation(e)}
          className="grid gap-3 rounded-xl border border-subtle bg-surface-2 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="block space-y-1 text-caption-md-medium text-secondary">
            <span>Người nhận ủy quyền *</span>
            <select
              required
              value={delegateeId}
              onChange={(e) => setDelegateeId(e.target.value)}
              className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
            >
              <option value="">— Chọn nhân sự nhận ủy quyền —</option>
              {(directory?.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name} ({u.email})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-caption-md-medium text-secondary">
            <span>Phạm vi mẫu quy trình</span>
            <select
              value={delegationTemplateId}
              onChange={(e) => setDelegationTemplateId(e.target.value)}
              className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
            >
              <option value="">Tất cả quy trình trình ký</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.code})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-caption-md-medium text-secondary">
            <span>Hiệu lực từ *</span>
            <input
              type="datetime-local"
              required
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
            />
          </label>

          <label className="block space-y-1 text-caption-md-medium text-secondary">
            <span>Hiệu lực đến *</span>
            <input
              type="datetime-local"
              required
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-2.5 text-body-xs-regular text-primary"
            />
          </label>

          <label className="block space-y-1 text-caption-md-medium text-secondary sm:col-span-2 lg:col-span-3">
            <span>Lý do / Căn cứ ủy quyền</span>
            <input
              type="text"
              value={delegationReason}
              onChange={(e) => setDelegationReason(e.target.value)}
              placeholder="VD: Đi công tác triển khai dự án theo Quyết định số 45/QĐ-CT..."
              className="h-9 w-full rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-regular text-primary"
            />
          </label>

          <div className="flex items-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              stretch="full"
              label={isSavingDelegation ? "Đang tạo..." : "Kích hoạt ủy quyền"}
              disabled={!delegateeId || isSavingDelegation}
            />
          </div>
        </form>

        {delegationsLoading ? (
          <p className="text-body-xs-regular text-secondary">Đang tải danh sách ủy quyền...</p>
        ) : delegations.length === 0 ? (
          <p className="rounded-lg border border-dashed border-subtle p-4 text-center text-body-xs-regular text-tertiary">
            Hiện tại bạn không có ủy quyền vắng mặt nào đang hoạt động.
          </p>
        ) : (
          <div className="divide-y divide-subtle rounded-xl border border-subtle">
            {delegations.map((del) => (
              <div key={del.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-xs-semibold text-primary">
                      {del.delegator.display_name} → {del.delegatee.display_name}
                    </span>
                    <span className="rounded bg-layer-1 px-2 py-0.5 text-caption-sm-medium text-secondary">
                      {del.template_name || "Tất cả mẫu quy trình"}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-caption-sm-medium ${
                        del.is_active ? "bg-success-subtle text-success-primary" : "bg-layer-1 text-tertiary"
                      }`}
                    >
                      {del.is_active ? "Đang hiệu lực" : "Hết hiệu lực"}
                    </span>
                  </div>
                  <p className="text-caption-md-regular text-secondary">
                    Từ {formatDateTimeVi(del.valid_from)} đến {formatDateTimeVi(del.valid_until)}
                    {del.reason ? ` · Lý do: ${del.reason}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteDelegation(del.id)}
                  className="inline-flex items-center gap-1 rounded border border-subtle bg-surface-2 px-2.5 py-1.5 text-caption-md-medium text-danger-primary hover:bg-danger-subtle"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>Thu hồi</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
