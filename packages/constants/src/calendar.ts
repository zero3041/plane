/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TCalendarLayouts } from "@plane/types";
import { EStartOfTheWeek } from "@plane/types";

export const MONTHS_LIST: {
  [monthNumber: number]: {
    shortTitle: string;
    title: string;
    i18n_short_title: string;
    i18n_title: string;
  };
} = {
  1: {
    shortTitle: "Jan",
    title: "January",
    i18n_short_title: "common.calendar.months_short.january",
    i18n_title: "common.calendar.months.january",
  },
  2: {
    shortTitle: "Feb",
    title: "February",
    i18n_short_title: "common.calendar.months_short.february",
    i18n_title: "common.calendar.months.february",
  },
  3: {
    shortTitle: "Mar",
    title: "March",
    i18n_short_title: "common.calendar.months_short.march",
    i18n_title: "common.calendar.months.march",
  },
  4: {
    shortTitle: "Apr",
    title: "April",
    i18n_short_title: "common.calendar.months_short.april",
    i18n_title: "common.calendar.months.april",
  },
  5: {
    shortTitle: "May",
    title: "May",
    i18n_short_title: "common.calendar.months_short.may",
    i18n_title: "common.calendar.months.may",
  },
  6: {
    shortTitle: "Jun",
    title: "June",
    i18n_short_title: "common.calendar.months_short.june",
    i18n_title: "common.calendar.months.june",
  },
  7: {
    shortTitle: "Jul",
    title: "July",
    i18n_short_title: "common.calendar.months_short.july",
    i18n_title: "common.calendar.months.july",
  },
  8: {
    shortTitle: "Aug",
    title: "August",
    i18n_short_title: "common.calendar.months_short.august",
    i18n_title: "common.calendar.months.august",
  },
  9: {
    shortTitle: "Sep",
    title: "September",
    i18n_short_title: "common.calendar.months_short.september",
    i18n_title: "common.calendar.months.september",
  },
  10: {
    shortTitle: "Oct",
    title: "October",
    i18n_short_title: "common.calendar.months_short.october",
    i18n_title: "common.calendar.months.october",
  },
  11: {
    shortTitle: "Nov",
    title: "November",
    i18n_short_title: "common.calendar.months_short.november",
    i18n_title: "common.calendar.months.november",
  },
  12: {
    shortTitle: "Dec",
    title: "December",
    i18n_short_title: "common.calendar.months_short.december",
    i18n_title: "common.calendar.months.december",
  },
};

export const DAYS_LIST: {
  [dayIndex: number]: {
    shortTitle: string;
    title: string;
    i18n_short_title: string;
    i18n_title: string;
    value: EStartOfTheWeek;
  };
} = {
  1: {
    shortTitle: "Sun",
    title: "Sunday",
    i18n_short_title: "common.calendar.days_short.sunday",
    i18n_title: "common.calendar.days.sunday",
    value: EStartOfTheWeek.SUNDAY,
  },
  2: {
    shortTitle: "Mon",
    title: "Monday",
    i18n_short_title: "common.calendar.days_short.monday",
    i18n_title: "common.calendar.days.monday",
    value: EStartOfTheWeek.MONDAY,
  },
  3: {
    shortTitle: "Tue",
    title: "Tuesday",
    i18n_short_title: "common.calendar.days_short.tuesday",
    i18n_title: "common.calendar.days.tuesday",
    value: EStartOfTheWeek.TUESDAY,
  },
  4: {
    shortTitle: "Wed",
    title: "Wednesday",
    i18n_short_title: "common.calendar.days_short.wednesday",
    i18n_title: "common.calendar.days.wednesday",
    value: EStartOfTheWeek.WEDNESDAY,
  },
  5: {
    shortTitle: "Thu",
    title: "Thursday",
    i18n_short_title: "common.calendar.days_short.thursday",
    i18n_title: "common.calendar.days.thursday",
    value: EStartOfTheWeek.THURSDAY,
  },
  6: {
    shortTitle: "Fri",
    title: "Friday",
    i18n_short_title: "common.calendar.days_short.friday",
    i18n_title: "common.calendar.days.friday",
    value: EStartOfTheWeek.FRIDAY,
  },
  7: {
    shortTitle: "Sat",
    title: "Saturday",
    i18n_short_title: "common.calendar.days_short.saturday",
    i18n_title: "common.calendar.days.saturday",
    value: EStartOfTheWeek.SATURDAY,
  },
};

export const CALENDAR_LAYOUTS: {
  [layout in TCalendarLayouts]: {
    key: TCalendarLayouts;
    title: string;
    i18n_title: string;
  };
} = {
  month: {
    key: "month",
    title: "Month layout",
    i18n_title: "common.calendar.layouts.month",
  },
  week: {
    key: "week",
    title: "Week layout",
    i18n_title: "common.calendar.layouts.week",
  },
};
