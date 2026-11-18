/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { START_OF_THE_WEEK_OPTIONS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Select, SelectDropdownPlacementContext } from "@plane/blocks/select";
import { setToast } from "@plane/blocks/toast";
import { EStartOfTheWeek } from "@plane/types";
// components
import { SettingsControlItem } from "@/components/settings/control-item";
// hooks
import { useUserProfile } from "@/hooks/store/user";

type TStartOfWeekOption = (typeof START_OF_THE_WEEK_OPTIONS)[number];

const getStartOfWeekOption = (startOfWeek: EStartOfTheWeek) =>
  START_OF_THE_WEEK_OPTIONS.find((option) => option.value === startOfWeek) ?? null;

const START_OF_THE_WEEK_I18N_KEYS: Record<EStartOfTheWeek, string> = {
  [EStartOfTheWeek.SUNDAY]: "common.days_of_week.sunday",
  [EStartOfTheWeek.MONDAY]: "common.days_of_week.monday",
  [EStartOfTheWeek.TUESDAY]: "common.days_of_week.tuesday",
  [EStartOfTheWeek.WEDNESDAY]: "common.days_of_week.wednesday",
  [EStartOfTheWeek.THURSDAY]: "common.days_of_week.thursday",
  [EStartOfTheWeek.FRIDAY]: "common.days_of_week.friday",
  [EStartOfTheWeek.SATURDAY]: "common.days_of_week.saturday",
};

// The dropdown opens flush with the control's right edge, as `placement="bottom-end"` did.
const DROPDOWN_PLACEMENT = { side: "bottom", align: "end" } as const;

export const StartOfWeekPreference = observer(function StartOfWeekPreference(props: {
  option: { title: string; description: string };
}) {
  // hooks
  const { t } = useTranslation();
  const { data: userProfile, updateUserProfile } = useUserProfile();

  const handleStartOfWeekChange = async (val: number) => {
    try {
      await updateUserProfile({ start_of_the_week: val });
      setToast({ type: "success", title: "Thành công", message: "Đã cập nhật ngày đầu tuần" });
    } catch (_error) {
      setToast({ type: "error", title: "Cập nhật thất bại", message: "Vui lòng thử lại sau." });
    }
  };

  // derived values
  const selectedOption = getStartOfWeekOption(userProfile.start_of_the_week);

  return (
    <SettingsControlItem
      title={props.option.title}
      description={props.option.description}
      control={
        <SelectDropdownPlacementContext.Provider value={DROPDOWN_PLACEMENT}>
          <Select<TStartOfWeekOption>
            getValues={() => START_OF_THE_WEEK_OPTIONS}
            value={selectedOption}
            onChange={(val) => void handleStartOfWeekChange(Number(val))}
            getOptionValue={(option) => String(option.value)}
            getOptionLabel={(option) => t(START_OF_THE_WEEK_I18N_KEYS[option.value])}
            showSearch={false}
            pinSelected={false}
            contentSizing="anchor"
          >
            <Select.Trigger<TStartOfWeekOption> variant="select-md" className="w-42 max-w-full border-subtle-1">
              {(options) => (
                <span className="min-w-0 grow truncate text-left">
                  {options[0] ? t(START_OF_THE_WEEK_I18N_KEYS[options[0].value]) : null}
                </span>
              )}
            </Select.Trigger>
          </Select>
        </SelectDropdownPlacementContext.Provider>
      }
    />
  );
});
