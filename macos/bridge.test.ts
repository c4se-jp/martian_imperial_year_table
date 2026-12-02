import { describe, expect, it } from "vitest";
import { GregorianDateTime, ImperialDateTime } from "imperial_calendar";
import { convertFromGregorian, convertFromImperial } from "../packages/martian_ui/src/lib/conversion";
import "./bridge";

const cases = [
  { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0, timezone: "+09:00" },
  { year: 2000, month: 2, day: 29, hour: 23, minute: 59, second: 59, timezone: "-05:30" },
  { year: 1900, month: 3, day: 1, hour: 0, minute: 0, second: 0, timezone: "+00:00" },
];

describe("macOS 變換 bridge", () => {
  it.each(cases)("Web の變換と兩方向で一致する: $year-$month-$day", (fields) => {
    const source = new GregorianDateTime(
      fields.year, fields.month, fields.day, fields.hour, fields.minute, fields.second, 0, fields.timezone,
    );
    const expected = convertFromGregorian(source, "+03:30");
    const forward = JSON.parse(globalThis.martianBridge.convert(JSON.stringify({
      fields, direction: "gregorian", targetTimezone: "+03:30",
    })));
    expect(forward.value.imperial).toEqual(JSON.parse(JSON.stringify(expected.imdt)));

    const mars = expected.imdt;
    const marsSource = new ImperialDateTime(
      mars.year, mars.month, mars.day, mars.hour, mars.minute, mars.second, mars.timezone,
    );
    const expectedReverse = convertFromImperial(marsSource, fields.timezone);
    const reverse = JSON.parse(globalThis.martianBridge.convert(JSON.stringify({
      fields: mars, direction: "imperial", targetTimezone: fields.timezone,
    })));
    expect(reverse.value.gregorian).toEqual(JSON.parse(JSON.stringify(expectedReverse.grdt)));
  });

  it("不正な日附とオフセットを拒否する", () => {
    for (const fields of [
      { ...cases[0], month: 13 },
      { ...cases[0], month: 2, day: 29 },
      { ...cases[0], timezone: "+24:00" },
      { ...cases[0], hour: 24 },
    ]) {
      const result = JSON.parse(globalThis.martianBridge.convert(JSON.stringify({
        fields, direction: "gregorian", targetTimezone: "+00:00",
      })));
      expect(result.error).toBeTruthy();
    }
    const badMars = { ...cases[0], month: 25 };
    expect(JSON.parse(globalThis.martianBridge.convert(JSON.stringify({
      fields: badMars, direction: "imperial", targetTimezone: "+00:00",
    }))).error).toBeTruthy();
  });
});
