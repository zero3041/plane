/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Controller, useForm } from "react-hook-form";

// types
import { SPACE_BASE_PATH, SPACE_BASE_URL } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button } from "@makeplane/propel/components/button";
import { GlobeOutline, NewTabOutline } from "@makeplane/propel/icons";
import { setToast } from "@plane/blocks/toast";
import type { TProjectPublishLayouts, TProjectPublishSettings } from "@plane/types";
// ui
import { Switch } from "@makeplane/propel/components/switch";
import { Select } from "@plane/blocks/select";
import {
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogInfo,
  DialogInfoIcon,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { Loader } from "@plane/blocks/skeleton";
// helpers
import { copyTextToClipboard } from "@plane/utils";
// hooks
import { useProjectPublish } from "@/hooks/store/use-project-publish";

type Props = {
  isOpen: boolean;
  projectId: string;
  onClose: () => void;
};

const defaultValues: Partial<TProjectPublishSettings> = {
  is_comments_enabled: false,
  is_reactions_enabled: false,
  is_votes_enabled: false,
  inbox: null,
  view_props: {
    list: true,
    kanban: true,
  },
};

type TViewOption = {
  key: TProjectPublishLayouts;
  i18n_label: string;
};

const VIEW_OPTIONS: TViewOption[] = [
  { key: "list", i18n_label: "issue.layouts.list" },
  { key: "kanban", i18n_label: "issue.layouts.kanban" },
];

export const PublishProjectModal = observer(function PublishProjectModal(props: Props) {
  const { isOpen, onClose, projectId } = props;
  const { t } = useTranslation();
  // states
  const [isUnPublishing, setIsUnPublishing] = useState(false);
  // router
  const { workspaceSlug } = useParams();
  // store hooks
  const {
    fetchPublishSettings,
    getPublishSettingsByProjectID,
    publishProject,
    updatePublishSettings,
    unPublishProject,
    fetchSettingsLoader,
  } = useProjectPublish();
  // derived values
  const projectPublishSettings = getPublishSettingsByProjectID(projectId);
  const isProjectPublished = !!projectPublishSettings?.anchor;
  // form info
  const {
    control,
    formState: { isDirty, isSubmitting },
    handleSubmit,
    reset,
    watch,
  } = useForm({
    defaultValues,
  });

  const handleClose = () => {
    onClose();
  };

  // fetch publish settings
  useEffect(() => {
    if (!workspaceSlug || !isOpen) return;

    if (!projectPublishSettings) {
      fetchPublishSettings(workspaceSlug.toString(), projectId);
    }
  }, [fetchPublishSettings, isOpen, projectId, projectPublishSettings, workspaceSlug]);

  const handlePublishProject = async (payload: Partial<TProjectPublishSettings>) => {
    if (!workspaceSlug) return;
    await publishProject(workspaceSlug.toString(), projectId, payload);
  };

  const handleUpdatePublishSettings = async (payload: Partial<TProjectPublishSettings>) => {
    if (!workspaceSlug || !payload.id) return;

    await updatePublishSettings(workspaceSlug.toString(), projectId, payload.id, payload).then((res) => {
      setToast({
        type: "success",
        title: "Thành công!",
        message: "Đã cập nhật cài đặt xuất bản!",
      });

      handleClose();
      return res;
    });
  };

  const handleUnPublishProject = async (publishId: string) => {
    if (!workspaceSlug || !publishId) return;

    setIsUnPublishing(true);

    await unPublishProject(workspaceSlug.toString(), projectId, publishId)
      .catch(() =>
        setToast({
          type: "error",
          title: "Lỗi!",
          message: "Đã xảy ra lỗi khi hủy xuất bản dự án.",
        })
      )
      .finally(() => setIsUnPublishing(false));
  };

  const selectedLayouts = Object.entries(watch("view_props") ?? {})
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    .filter(([key, value]) => value)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    .map(([key, value]) => key)
    .filter((l) => VIEW_OPTIONS.find((o) => o.key === l));

  const handleFormSubmit = async (formData: Partial<TProjectPublishSettings>) => {
    if (!selectedLayouts || selectedLayouts.length === 0) {
      setToast({
        type: "error",
        title: "Lỗi!",
        message: "Vui lòng chọn ít nhất một bố cục để xuất bản dự án.",
      });
      return;
    }

    const payload: Partial<TProjectPublishSettings> = {
      id: formData.id,
      is_comments_enabled: formData.is_comments_enabled,
      is_reactions_enabled: formData.is_reactions_enabled,
      is_votes_enabled: formData.is_votes_enabled,
      view_props: formData.view_props,
    };

    if (formData.id && isProjectPublished) await handleUpdatePublishSettings(payload);
    else await handlePublishProject(payload);
  };

  // prefill form values for already published projects
  useEffect(() => {
    if (!projectPublishSettings?.anchor) return;

    reset({
      ...defaultValues,
      ...projectPublishSettings,
    });
  }, [projectPublishSettings, reset]);

  const SPACE_APP_URL =
    (SPACE_BASE_URL.trim() === "" && typeof window !== "undefined" ? window.location.origin : SPACE_BASE_URL) +
    SPACE_BASE_PATH;
  const publishLink = `${SPACE_APP_URL}/issues/${projectPublishSettings?.anchor}`;

  const handleCopyLink = () =>
    copyTextToClipboard(publishLink).then(() =>
      setToast({
        type: "success",
        title: "",
        message: "Đã sao chép liên kết trang đã xuất bản.",
      })
    );

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent size="md">
        <form onSubmit={handleSubmit(handleFormSubmit)} className="flex min-h-0 flex-1 flex-col">
          <DialogMain>
            <DialogHeader>
              <div className="flex items-center justify-between gap-2">
                <DialogHeading>
                  <DialogTitle>Xuất bản dự án</DialogTitle>
                </DialogHeading>
                {isProjectPublished && (
                  <Button
                    variant="danger"
                    size="md"
                    stretch="auto"
                    label={
                      isUnPublishing ? t("project.publish_modal.unpublishing") : t("project.publish_modal.unpublish")
                    }
                    onClick={() => void handleUnPublishProject(watch("id") ?? "")}
                    loading={isUnPublishing}
                  />
                )}
              </div>
            </DialogHeader>

            {/* content */}
            <DialogBody>
              {fetchSettingsLoader ? (
                <Loader className="space-y-4">
                  <Loader.Item height="30px" />
                  <Loader.Item height="30px" />
                  <Loader.Item height="30px" />
                  <Loader.Item height="30px" />
                </Loader>
              ) : (
                <div className="space-y-4">
                  {isProjectPublished && projectPublishSettings && (
                    <>
                      <div className="flex items-center justify-between gap-2 rounded-md border border-strong py-1.5 pr-1 pl-4">
                        <a
                          href={publishLink}
                          className="truncate text-13 text-secondary"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {publishLink}
                        </a>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <a
                            href={publishLink}
                            aria-label="Mở trong tab mới"
                            className="grid size-8 place-items-center rounded-sm bg-layer-3 hover:bg-layer-3-hover"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <NewTabOutline className="size-4" />
                          </a>
                          <button
                            type="button"
                            className="h-8 rounded-sm bg-layer-3 px-3 py-2 text-11 font-medium hover:bg-layer-3-hover"
                            onClick={() => void handleCopyLink()}
                          >
                            Sao chép liên kết
                          </button>
                        </div>
                      </div>
                      <p className="mt-3 flex items-center gap-1 text-13 font-medium text-accent-primary">
                        <span className="relative grid size-2.5 place-items-center">
                          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent-primary opacity-75" />
                          <span className="relative inline-flex size-1.5 rounded-full bg-accent-primary" />
                        </span>
                        Dự án này hiện đã được xuất bản trên web
                      </p>
                    </>
                  )}
                  <div className="space-y-4">
                    <div className="relative flex items-center justify-between gap-2">
                      <div className="text-13">Chế độ xem</div>
                      <Controller
                        control={control}
                        name="view_props"
                        render={({ field: { onChange, value } }) => (
                          // `select-ghost-*` chrome is `w-full`; the shrink-0 wrapper keeps the
                          // trigger content-width inside the settings row, as the old button was.
                          <span className="flex shrink-0">
                            <Select<TViewOption>
                              multiple
                              getValues={() => VIEW_OPTIONS}
                              value={VIEW_OPTIONS.filter((o) => selectedLayouts.includes(o.key))}
                              onChange={(keys) => {
                                // The old dropdown refused to unset the last remaining layout; a
                                // publish needs at least one, so an empty selection is a no-op.
                                if (keys.length === 0) return;
                                onChange({
                                  ...value,
                                  ...Object.fromEntries(VIEW_OPTIONS.map((o) => [o.key, keys.includes(o.key)])),
                                });
                              }}
                              getOptionValue={(option) => option.key}
                              getOptionLabel={(option) => t(option.i18n_label)}
                              showSearch={false}
                              pinSelected={false}
                            >
                              <Select.Trigger<TViewOption> variant="select-ghost-md">
                                {(options) => (
                                  <span className="min-w-0 grow truncate text-left">
                                    {options.map((o) => t(o.i18n_label)).join(", ")}
                                  </span>
                                )}
                              </Select.Trigger>
                            </Select>
                          </span>
                        )}
                      />
                    </div>
                    <div className="relative flex items-center justify-between gap-2">
                      <div className="text-13">Cho phép bình luận</div>
                      <Controller
                        control={control}
                        name="is_comments_enabled"
                        render={({ field: { onChange, value } }) => (
                          <Switch
                            size="sm"
                            checked={!!value}
                            onCheckedChange={onChange}
                            aria-label="Cho phép bình luận"
                          />
                        )}
                      />
                    </div>
                    <div className="relative flex items-center justify-between gap-2">
                      <div className="text-13">Cho phép bày tỏ cảm xúc</div>
                      <Controller
                        control={control}
                        name="is_reactions_enabled"
                        render={({ field: { onChange, value } }) => (
                          <Switch
                            size="sm"
                            checked={!!value}
                            onCheckedChange={onChange}
                            aria-label="Cho phép bày tỏ cảm xúc"
                          />
                        )}
                      />
                    </div>
                    <div className="relative flex items-center justify-between gap-2">
                      <div className="text-13">Cho phép bình chọn</div>
                      <Controller
                        control={control}
                        name="is_votes_enabled"
                        render={({ field: { onChange, value } }) => (
                          <Switch
                            size="sm"
                            checked={!!value}
                            onCheckedChange={onChange}
                            aria-label="Cho phép bình chọn"
                          />
                        )}
                      />
                    </div>
                  </div>
                </div>
              )}
            </DialogBody>
          </DialogMain>

          {/* modal handlers */}
          <DialogActions>
            <DialogInfo>
              <DialogInfoIcon>
                <GlobeOutline />
              </DialogInfoIcon>
              Ai có liên kết cũng có thể truy cập
            </DialogInfo>
            {!fetchSettingsLoader && (
              <div className="relative flex items-center gap-2">
                <Button variant="secondary" size="md" stretch="auto" label="Hủy" onClick={handleClose} />
                {isProjectPublished ? (
                  isDirty && (
                    <Button
                      variant="primary"
                      size="md"
                      stretch="auto"
                      type="submit"
                      label={isSubmitting ? t("common.updating") : t("project.publish_modal.update_settings")}
                      loading={isSubmitting}
                    />
                  )
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    stretch="auto"
                    type="submit"
                    label={isSubmitting ? t("project.publish_modal.publishing") : t("publish")}
                    loading={isSubmitting}
                  />
                )}
              </div>
            )}
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
});
