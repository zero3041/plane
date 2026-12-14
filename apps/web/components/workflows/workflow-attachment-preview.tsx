/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { API_BASE_URL } from "@plane/constants";

export interface IWorkflowAttachmentPreviewTarget {
  filename: string;
  content_type?: string;
  file?: File;
  download_url?: string;
}

function getPreviewKind(filename: string, contentType?: string): "docx" | "pdf" | "image" | null {
  const mime = (contentType || "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    extension === "docx"
  ) {
    return "docx";
  }
  if (mime === "application/pdf" || extension === "pdf") return "pdf";
  if (
    ["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/tiff"].includes(mime) ||
    ["jpg", "jpeg", "png", "gif", "webp", "bmp", "tif", "tiff"].includes(extension)
  ) {
    return "image";
  }
  return null;
}

export function WorkflowAttachmentPreview({
  attachment,
  onClose,
}: {
  attachment: IWorkflowAttachmentPreviewTarget | null;
  onClose: () => void;
}) {
  const [localUrl, setLocalUrl] = useState("");
  const [docxLoading, setDocxLoading] = useState(false);
  const [docxError, setDocxError] = useState("");
  const [docxBodyContainer, setDocxBodyContainer] = useState<HTMLDivElement | null>(null);
  const [docxStyleContainer, setDocxStyleContainer] = useState<HTMLDivElement | null>(null);
  const file = attachment?.file;
  const previewKind = attachment ? getPreviewKind(attachment.filename, attachment.content_type || file?.type) : null;
  const remoteUrl = attachment?.download_url ? `${API_BASE_URL}${attachment.download_url}` : "";
  const inlineUrl = previewKind && remoteUrl ? `${remoteUrl}${remoteUrl.includes("?") ? "&" : "?"}preview=1` : remoteUrl;
  const sourceUrl = localUrl || inlineUrl;
  const downloadUrl = localUrl || remoteUrl;

  useEffect(() => {
    if (!file) {
      setLocalUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setLocalUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!attachment || previewKind !== "docx") return;
    if (!docxBodyContainer || !docxStyleContainer) return;
    const controller = new AbortController();
    let active = true;
    docxBodyContainer.replaceChildren();
    docxStyleContainer.replaceChildren();
    setDocxError("");
    setDocxLoading(true);

    const renderDocument = async () => {
      try {
        let documentData: Blob | ArrayBuffer;
        if (file) {
          documentData = file;
        } else if (attachment.download_url) {
          const rawUrl = `${API_BASE_URL}${attachment.download_url}${attachment.download_url.includes("?") ? "&" : "?"}raw=1`;
          const response = await fetch(rawUrl, { credentials: "include", signal: controller.signal });
          if (!response.ok) throw new Error("Không tải được tài liệu để xem trước.");
          documentData = await response.arrayBuffer();
        } else {
          throw new Error("Tệp DOCX chưa sẵn sàng để xem trước.");
        }

        const { renderAsync } = await import("docx-preview");
        if (!active) return;
        await renderAsync(documentData, docxBodyContainer, docxStyleContainer, {
          className: "plane-docx-preview",
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          renderAltChunks: false,
          renderComments: false,
          renderChanges: false,
          experimental: false,
        });
      } catch (error) {
        if (!active) return;
        setDocxError(error instanceof Error ? error.message : "Không thể dựng bản xem trước DOCX.");
      } finally {
        if (active) setDocxLoading(false);
      }
    };

    void renderDocument();
    return () => {
      active = false;
      controller.abort();
      docxBodyContainer.replaceChildren();
      docxStyleContainer.replaceChildren();
    };
  }, [attachment, docxBodyContainer, docxStyleContainer, file, previewKind]);

  return (
    <Dialog open={Boolean(attachment)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogMain>
          <DialogHeader>
            <div className="flex items-center justify-between gap-3">
              <DialogHeading>
                <DialogTitle>{attachment?.filename || "Xem trước tài liệu"}</DialogTitle>
              </DialogHeading>
              {attachment && downloadUrl && (
                <a
                  href={downloadUrl}
                  download={file ? attachment.filename : undefined}
                  target={file ? undefined : "_blank"}
                  rel={file ? undefined : "noreferrer"}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-3 text-body-xs-medium text-secondary hover:bg-layer-1"
                >
                  <Download className="size-3.5" aria-hidden="true" /> Tải xuống
                </a>
              )}
            </div>
          </DialogHeader>
          <DialogBody>
            {!attachment ? null : !sourceUrl ? (
              <div className="flex min-h-80 flex-col items-center justify-center gap-2 rounded-xl border border-subtle bg-surface-2 p-6 text-center">
                <Eye className="size-6 text-tertiary" aria-hidden="true" />
                <p className="text-body-sm-medium text-primary">Chưa thể xem trước tệp này.</p>
                <p className="text-body-xs-regular text-secondary">Tải tệp xuống để mở bằng ứng dụng phù hợp.</p>
              </div>
            ) : previewKind === "docx" ? (
              <div className="max-h-[72vh] min-h-80 overflow-auto rounded-xl border border-subtle bg-surface-2 p-3">
                {docxLoading && <p className="mb-2 text-body-xs-regular text-secondary">Đang dựng bản xem trước DOCX...</p>}
                {docxError && <p role="alert" className="mb-2 text-body-xs-regular text-danger-primary">{docxError}</p>}
                <div ref={setDocxStyleContainer} aria-hidden="true" className="pointer-events-none absolute h-0 w-0 overflow-hidden" />
                <div ref={setDocxBodyContainer} className="min-w-0" />
              </div>
            ) : previewKind === "pdf" ? (
              <iframe title={`Xem trước ${attachment.filename}`} src={sourceUrl} className="h-[72vh] w-full rounded-lg border border-subtle" />
            ) : previewKind === "image" ? (
              <div className="flex min-h-80 items-center justify-center rounded-xl border border-subtle bg-surface-2 p-4">
                <img src={sourceUrl} alt={attachment.filename} className="max-h-[70vh] max-w-full object-contain" />
              </div>
            ) : (
              <div className="flex min-h-80 flex-col items-center justify-center gap-2 rounded-xl border border-subtle bg-surface-2 p-6 text-center">
                <Eye className="size-6 text-tertiary" aria-hidden="true" />
                <p className="text-body-sm-medium text-primary">Định dạng này chưa hỗ trợ xem trước trực tiếp.</p>
                <p className="text-body-xs-regular text-secondary">Tải tệp xuống để mở bằng Word, Excel hoặc ứng dụng tương ứng.</p>
              </div>
            )}
          </DialogBody>
        </DialogMain>
      </DialogContent>
    </Dialog>
  );
}
