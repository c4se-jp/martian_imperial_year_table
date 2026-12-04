import { GregorianDateTime, ImperialDateTime, ImperialYearMonth } from "../packages/imperial_calendar/src";
import { convertFromGregorian, convertFromImperial } from "../packages/martian_ui/src/lib/conversion";

type Fields = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  timezone: string;
};

function validate(fields: Fields, imperial: boolean): void {
  const { year, month, day, hour, minute, second, timezone } = fields;
  if (![year, month, day, hour, minute, second].every(Number.isSafeInteger)) {
    throw new Error("日時は整數で入力してください");
  }
  if (month < 1 || month > (imperial ? 24 : 12)) {
    throw new Error(`月は 1〜${imperial ? 24 : 12} で入力してください`);
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = imperial
    ? new ImperialYearMonth(year, month).days()
    : [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day < 1 || day > days) throw new Error(`日は 1〜${days} で入力してください`);
  if (hour < 0 || hour > 23) throw new Error("時は 0〜23 で入力してください");
  if (minute < 0 || minute > 59) throw new Error("分は 0〜59 で入力してください");
  if (second < 0 || second > 59) throw new Error("秒は 0〜59 で入力してください");
  if (!/^[+-]\d{2}:\d{2}$/.test(timezone) || Number(timezone.slice(1, 3)) > 23 || Number(timezone.slice(4)) > 59) {
    throw new Error("タイムゾーンは ±HH:MM 形式で指定してください");
  }
}

function result(fields: Fields, direction: "gregorian" | "imperial", targetTimezone: string) {
  try {
    validate(fields, direction === "imperial");
  } catch (error) {
    throw new Error(
      `${direction === "imperial" ? "帝國火星曆" : "グレゴリオ曆"}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    validate({ ...fields, timezone: targetTimezone }, direction === "imperial");
  } catch (error) {
    throw new Error(
      `${direction === "imperial" ? "グレゴリオ曆" : "帝國火星曆"}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const { year, month, day, hour, minute, second, timezone } = fields;
  const converted =
    direction === "gregorian"
      ? convertFromGregorian(new GregorianDateTime(year, month, day, hour, minute, second, 0, timezone), targetTimezone)
      : convertFromImperial(new ImperialDateTime(year, month, day, hour, minute, second, timezone), targetTimezone);
  return { gregorian: converted.grdt, imperial: converted.imdt };
}

function now(milliseconds: number) {
  const date = new Date(milliseconds);
  const grdt = new GregorianDateTime(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
    "+00:00",
  );
  const imdt = convertFromGregorian(grdt, "+00:00").imdt;
  return { ...imdt, weekday: imdt.weekday };
}

globalThis.martianBridge = {
  convert: (json: string) => {
    try {
      const { fields, direction, targetTimezone } = JSON.parse(json);
      return JSON.stringify({ value: result(fields, direction, targetTimezone) });
    } catch (error) {
      return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
    }
  },
  now: (milliseconds: number) => {
    try {
      return JSON.stringify({ value: now(milliseconds) });
    } catch (error) {
      return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
    }
  },
};

declare global {
  var martianBridge: {
    convert: (json: string) => string;
    now: (milliseconds: number) => string;
  };
}
