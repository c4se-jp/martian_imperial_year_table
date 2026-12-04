import AppKit
import Foundation
import XCTest

@testable import MartianImperialCalendar

final class ApplicationIconTests: XCTestCase {
    func testAppBundleContainsReadableIcon() throws {
        XCTAssertEqual(
            Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String, "AppIcon")
        let url = try XCTUnwrap(Bundle.main.url(forResource: "AppIcon", withExtension: "icns"))
        XCTAssertNotNil(NSImage(contentsOf: url))
    }
}

final class CalendarEngineTests: XCTestCase {
    private var engine: CalendarEngine!

    override func setUpWithError() throws {
        engine = try CalendarEngine()
    }

    override func tearDown() {
        engine = nil
    }

    private let earth = CalendarFields(
        year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0, timezone: "+09:00"
    )
    private let mars = CalendarFields(
        year: 1428, month: 17, day: 28, hour: 7, minute: 4, second: 27, timezone: "+00:00"
    )

    func testGregorianToImperial() throws {
        let result = try engine.convert(earth, direction: "gregorian", targetTimezone: "+00:00")
        XCTAssertEqual(result.gregorian.iso, earth.iso)
        XCTAssertEqual(result.imperial.iso, mars.iso)
        XCTAssertEqual(result.imperial.formatted, "1428年 17月 28日 07:04:27 +00:00")
    }

    func testImperialToGregorian() throws {
        let result = try engine.convert(mars, direction: "imperial", targetTimezone: "+09:00")
        XCTAssertEqual(result.imperial.iso, mars.iso)
        // 火星側は秒に丸められるので、往復時に地球側の秒が變はる場合がある。
        XCTAssertEqual(result.gregorian.year, 2026)
        XCTAssertEqual(result.gregorian.month, 1)
        XCTAssertEqual(result.gregorian.day, 1)
        XCTAssertEqual(result.gregorian.hour, 0)
        XCTAssertEqual(result.gregorian.minute, 0)
        XCTAssertLessThanOrEqual(abs(result.gregorian.second), 1)
        XCTAssertEqual(result.gregorian.timezone, "+09:00")
    }

    func testCurrentTimeUsesGivenInstantAndStandardTimezone() throws {
        let instant = Date(timeIntervalSince1970: 1_767_193_200)
        let current = try engine.now(at: instant)
        XCTAssertEqual(current.iso, mars.iso)
        XCTAssertEqual(current.weekday, 6)
        XCTAssertEqual(current.menuBarText, "17月28日 (土) 7:04")
    }

    func testSharedClockRefreshesFromActualInstant() throws {
        let clock = CurrentClock()
        clock.refresh(at: Date(timeIntervalSince1970: 1_767_193_200))
        XCTAssertNil(clock.error)
        XCTAssertEqual(clock.current?.menuBarText, "17月28日 (土) 7:04")
        clock.refresh(at: Date(timeIntervalSince1970: 1_767_193_260))
        let later = try engine.now(at: Date(timeIntervalSince1970: 1_767_193_260))
        XCTAssertEqual(clock.current?.iso, later.iso)
    }

    func testInvalidDatesAndOffsetsAreReported() throws {
        var invalidEarth = earth
        invalidEarth.month = 13
        XCTAssertThrowsError(
            try engine.convert(invalidEarth, direction: "gregorian", targetTimezone: "+00:00"))
        invalidEarth = earth
        invalidEarth.month = 2
        invalidEarth.day = 29
        XCTAssertThrowsError(
            try engine.convert(invalidEarth, direction: "gregorian", targetTimezone: "+00:00"))
        var invalidMars = mars
        invalidMars.month = 25
        XCTAssertThrowsError(
            try engine.convert(invalidMars, direction: "imperial", targetTimezone: "+00:00"))
        XCTAssertThrowsError(
            try engine.convert(earth, direction: "gregorian", targetTimezone: "+24:00")
        ) { error in
            XCTAssertFalse(error.localizedDescription.isEmpty)
        }
    }

    func testLeapDayAndNonzeroImperialOffset() throws {
        let leapDay = CalendarFields(
            year: 2000, month: 2, day: 29, hour: 23, minute: 59, second: 59, timezone: "-05:30"
        )
        let standard = try engine.convert(leapDay, direction: "gregorian", targetTimezone: "+00:00")
        let shifted = try engine.convert(leapDay, direction: "gregorian", targetTimezone: "+03:30")
        XCTAssertEqual(shifted.imperial.timezone, "+03:30")
        XCTAssertNotEqual(shifted.imperial.iso, standard.imperial.iso)
        let reversed = try engine.convert(
            shifted.imperial, direction: "imperial", targetTimezone: "-05:30")
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: -19_800)!
        func instant(_ fields: CalendarFields) throws -> Date {
            try XCTUnwrap(
                calendar.date(
                    from: DateComponents(
                        year: fields.year, month: fields.month, day: fields.day,
                        hour: fields.hour, minute: fields.minute, second: fields.second
                    )))
        }
        XCTAssertLessThanOrEqual(
            abs(try instant(reversed.gregorian).timeIntervalSince(instant(leapDay))), 1)
        XCTAssertEqual(reversed.gregorian.timezone, "-05:30")
    }
}
