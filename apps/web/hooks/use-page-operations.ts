/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo } from "react";
// plane imports
import { IS_FAVORITE_MENU_OPEN } from "@plane/constants";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import { EPageAccess } from "@plane/types";
import { copyUrlToClipboard } from "@plane/utils";
// hooks
import { useCollaborativePageActions } from "@/hooks/use-collaborative-page-actions";
// store types
import type { TPageInstance } from "@/store/pages/base-page";
// local storage
import useLocalStorage from "./use-local-storage";

export type TPageOperations = {
  toggleLock: () => void;
  toggleAccess: () => void;
  toggleFavorite: () => void;
  openInNewTab: () => void;
  copyLink: () => void;
  duplicate: () => void;
  toggleArchive: () => void;
};

type Props = {
  page: TPageInstance;
};

export const usePageOperations = (
  props: Props
): {
  pageOperations: TPageOperations;
} => {
  const { page } = props;
  // derived values
  const {
    access,
    addToFavorites,
    archived_at,
    duplicate,
    is_favorite,
    is_locked,
    getRedirectionLink,
    removePageFromFavorites,
  } = page;
  // translation
  const { t } = useTranslation();
  // collaborative actions
  const { executeCollaborativeAction } = useCollaborativePageActions(props);
  // local storage
  const { setValue: toggleFavoriteMenu, storedValue: isFavoriteMenuOpen } = useLocalStorage<boolean>(
    IS_FAVORITE_MENU_OPEN,
    false
  );
  // page operations
  const pageOperations: TPageOperations = useMemo(() => {
    const pageLink = getRedirectionLink();

    return {
      copyLink: async () => {
        await copyUrlToClipboard(pageLink);
        setToast({
          type: "success",
          title: t("common.link_copied"),
          message: t("wiki_collections.list.page_link_copied"),
        });
      },
      duplicate: async () => {
        try {
          await duplicate();
          setToast({
            type: "success",
            title: t("toast.success"),
            message: t("page_actions.operation_toasts.duplicate_success"),
          });
        } catch (_error) {
          setToast({
            type: "error",
            title: t("toast.error"),
            message: t("page_actions.operation_toasts.duplicate_error"),
          });
        }
      },
      move: async () => {},
      openInNewTab: () => window.open(pageLink, "_blank"),
      toggleAccess: async () => {
        const isMakingPrivate = access === EPageAccess.PUBLIC;
        try {
          if (access === EPageAccess.PUBLIC)
            await executeCollaborativeAction({ type: "sendMessageToServer", message: "make-private" });
          else await executeCollaborativeAction({ type: "sendMessageToServer", message: "make-public" });
          setToast({
            type: "success",
            title: t("toast.success"),
            message: isMakingPrivate
              ? t("page_actions.operation_toasts.make_private_success")
              : t("page_actions.operation_toasts.make_public_success"),
          });
        } catch (_error) {
          setToast({
            type: "error",
            title: t("toast.error"),
            message: isMakingPrivate
              ? t("page_actions.operation_toasts.make_private_error")
              : t("page_actions.operation_toasts.make_public_error"),
          });
        }
      },
      toggleArchive: async () => {
        if (archived_at) {
          try {
            await executeCollaborativeAction({ type: "sendMessageToServer", message: "unarchive" });
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.restore_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.restore_error"),
            });
          }
        } else {
          try {
            await executeCollaborativeAction({ type: "sendMessageToServer", message: "archive" });
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.archive_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.archive_error"),
            });
          }
        }
      },
      toggleFavorite: async () => {
        if (is_favorite) {
          try {
            await removePageFromFavorites();
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.remove_favorite_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.remove_favorite_error"),
            });
          }
        } else {
          try {
            await addToFavorites();
            if (!isFavoriteMenuOpen) toggleFavoriteMenu(true);
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.add_favorite_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.add_favorite_error"),
            });
          }
        }
      },
      toggleLock: async () => {
        if (is_locked) {
          try {
            await executeCollaborativeAction({ type: "sendMessageToServer", message: "unlock" });
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.unlock_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.unlock_error"),
            });
          }
        } else {
          try {
            await executeCollaborativeAction({ type: "sendMessageToServer", message: "lock" });
            setToast({
              type: "success",
              title: t("toast.success"),
              message: t("page_actions.operation_toasts.lock_success"),
            });
          } catch (_error) {
            setToast({
              type: "error",
              title: t("toast.error"),
              message: t("page_actions.operation_toasts.lock_error"),
            });
          }
        }
      },
    };
  }, [
    access,
    addToFavorites,
    archived_at,
    duplicate,
    executeCollaborativeAction,
    getRedirectionLink,
    is_favorite,
    is_locked,
    isFavoriteMenuOpen,
    removePageFromFavorites,
    t,
    toggleFavoriteMenu,
  ]);
  return {
    pageOperations,
  };
};
