/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useEffect, useState, useCallback } from "react";
import type { EditorRefApi } from "@plane/editor";
// plane imports
import { useTranslation } from "@plane/i18n";
import { Icon } from "@makeplane/propel/components/icon";
import { Menu, MenuContent, MenuItem } from "@makeplane/propel/components/menu";
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarMenuTrigger,
  ToolbarSeparator,
  ToolbarToggle,
} from "@makeplane/propel/components/toolbar";
import { Tooltip, TooltipProvider } from "@makeplane/propel/components/tooltip";
// constants
import type { ToolbarMenuItem } from "@plane/editor";
import { TOOLBAR_ITEMS, TYPOGRAPHY_ITEMS } from "@plane/editor";
// local imports
import { ColorDropdown } from "./color-dropdown";

type Props = {
  editorRef: EditorRefApi;
  hideImage?: boolean;
  hideTypography?: boolean;
};

// i18n keys for toolbar item names coming from @plane/editor, keyed by renderKey
const TOOLBAR_ITEM_I18N_KEYS: Record<string, string> = {
  text: "page_actions.toolbar.text",
  h1: "page_actions.toolbar.heading_1",
  h2: "page_actions.toolbar.heading_2",
  h3: "page_actions.toolbar.heading_3",
  h4: "page_actions.toolbar.heading_4",
  h5: "page_actions.toolbar.heading_5",
  h6: "page_actions.toolbar.heading_6",
  "text-align-left": "page_actions.toolbar.left_align",
  "text-align-center": "page_actions.toolbar.center_align",
  "text-align-right": "page_actions.toolbar.right_align",
  bold: "page_actions.toolbar.bold",
  italic: "page_actions.toolbar.italic",
  underline: "page_actions.toolbar.underline",
  strikethrough: "page_actions.toolbar.strikethrough",
  "bulleted-list": "page_actions.toolbar.bulleted_list",
  "numbered-list": "page_actions.toolbar.numbered_list",
  "to-do-list": "page_actions.toolbar.to_do_list",
  quote: "page_actions.toolbar.quote",
  code: "page_actions.toolbar.code",
  table: "page_actions.toolbar.table",
  image: "page_actions.toolbar.image",
};

type ToolbarItemProps = {
  item: ToolbarMenuItem;
  isActive: boolean;
  // insert actions (table, image, attachment) are plain buttons, not pressed-state toggles
  isInsertAction: boolean;
  executeCommand: EditorRefApi["executeMenuItemCommand"];
};

const getToolbarItemLabel = (item: Pick<ToolbarMenuItem, "renderKey" | "name">, t: (key: string) => string) => {
  const i18nKey = TOOLBAR_ITEM_I18N_KEYS[item.renderKey];
  return i18nKey ? t(i18nKey) : item.name;
};

const ToolbarItem = React.memo(function ToolbarItem(props: ToolbarItemProps) {
  const { item, isActive, isInsertAction, executeCommand } = props;
  // plane hooks
  const { t } = useTranslation();
  const itemLabel = getToolbarItemLabel(item, t);

  const handleClick = () =>
    // TODO: update this while toolbar homogenization
    // @ts-expect-error type mismatch here
    executeCommand({
      itemKey: item.itemKey,
      ...item.extraProps,
    });
  const icon = <Icon icon={item.icon} />;

  return (
    <Tooltip label={itemLabel} shortcut={item.shortcut?.join(" + ")}>
      {isInsertAction ? (
        <ToolbarButton aria-label={itemLabel} icon={icon} onClick={handleClick} />
      ) : (
        <ToolbarToggle aria-label={itemLabel} icon={icon} pressed={!!isActive} onPressedChange={handleClick} />
      )}
    </Tooltip>
  );
});

ToolbarItem.displayName = "ToolbarItem";

const toolbarItems = TOOLBAR_ITEMS.document;

export function PageToolbar(props: Props) {
  const { editorRef, hideImage = false, hideTypography = false } = props;
  // plane hooks
  const { t } = useTranslation();
  // states
  const [activeStates, setActiveStates] = useState<Record<string, boolean>>(() => {
    const initialStates: Record<string, boolean> = {};
    Object.values(toolbarItems)
      .flat()
      .forEach((item) => {
        // TODO: update this while toolbar homogenization
        // @ts-expect-error type mismatch here
        initialStates[item.renderKey] = editorRef.isMenuItemActive({
          itemKey: item.itemKey,
          ...item.extraProps,
        });
      });
    return initialStates;
  });

  const updateActiveStates = useCallback(() => {
    const newActiveStates: Record<string, boolean> = {};
    Object.values(toolbarItems)
      .flat()
      .forEach((item) => {
        // TODO: update this while toolbar homogenization
        // @ts-expect-error type mismatch here
        newActiveStates[item.renderKey] = editorRef.isMenuItemActive({
          itemKey: item.itemKey,
          ...item.extraProps,
        });
      });
    setActiveStates(newActiveStates);
  }, [editorRef]);

  useEffect(() => {
    const unsubscribe = editorRef.onStateChange(updateActiveStates);
    return () => unsubscribe();
  }, [editorRef, updateActiveStates]);

  const activeTypography = TYPOGRAPHY_ITEMS.find((item) =>
    editorRef.isMenuItemActive({
      itemKey: item.itemKey,
      ...item.extraProps,
    })
  );

  return (
    <TooltipProvider>
      <div className="animate-in fade-in flex items-center overflow-x-auto duration-200">
        <Toolbar size="md" elevation="flat" aria-label="Thanh công cụ định dạng">
          {!hideTypography && (
            <>
              <Menu>
                <ToolbarMenuTrigger
                  label={activeTypography ? getToolbarItemLabel(activeTypography, t) : t("page_actions.toolbar.text")}
                />
                <MenuContent side="bottom" align="start">
                  {TYPOGRAPHY_ITEMS.map((item) => (
                    <MenuItem
                      key={item.renderKey}
                      label={getToolbarItemLabel(item, t)}
                      icon={<Icon icon={item.icon} />}
                      selected={activeTypography?.itemKey === item.itemKey}
                      onClick={() => {
                        if (activeTypography?.itemKey !== item.itemKey) {
                          editorRef.executeMenuItemCommand({
                            itemKey: item.itemKey,
                            ...item.extraProps,
                          });
                        }
                      }}
                    />
                  ))}
                </MenuContent>
              </Menu>
              <ToolbarSeparator />
            </>
          )}
          <ColorDropdown
            handleColorSelect={(key, color) =>
              editorRef.executeMenuItemCommand({
                itemKey: key,
                color,
              })
            }
            isColorActive={(key, color) =>
              editorRef.isMenuItemActive({
                itemKey: key,
                color,
              })
            }
          />
          {Object.keys(toolbarItems).map((key) => (
            <React.Fragment key={key}>
              <ToolbarSeparator />
              <ToolbarGroup>
                {toolbarItems[key]
                  .filter((item) => !hideImage || item.itemKey !== "image")
                  .map((item) => (
                    <ToolbarItem
                      key={item.renderKey}
                      item={item}
                      isActive={activeStates[item.renderKey]}
                      isInsertAction={key === "complex"}
                      executeCommand={editorRef.executeMenuItemCommand}
                    />
                  ))}
              </ToolbarGroup>
            </React.Fragment>
          ))}
        </Toolbar>
      </div>
    </TooltipProvider>
  );
}
