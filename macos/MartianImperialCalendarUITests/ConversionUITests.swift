import XCTest

final class ConversionUITests: XCTestCase {
    func testGregorianConversionAndInvalidInput() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.textFields["gregorian.year"].waitForExistence(timeout: 10))

        func enter(_ key: String, _ value: String) {
            let field = app.textFields[key]
            field.click()
            field.typeKey("a", modifierFlags: .command)
            field.typeText(value)
        }

        enter("gregorian.year", "2026")
        enter("gregorian.month", "1")
        enter("gregorian.day", "1")
        enter("gregorian.hour", "0")
        enter("gregorian.minute", "0")
        enter("gregorian.second", "0")
        enter("gregorian.timezone", "+09:00")
        enter("imperial.timezone", "+00:00")
        app.buttons["gregorian.convert"].click()

        let result = app.staticTexts["imperial.result.iso"]
        XCTAssertTrue(result.waitForExistence(timeout: 5))
        XCTAssertEqual(result.value as? String, "1428-17-28T07:04:27+00:00")

        app.buttons["imperial.convert"].click()
        let earthResult = app.staticTexts["gregorian.result.iso"]
        XCTAssertTrue((earthResult.value as? String ?? "").hasPrefix("2026-01-01T00:00:"))

        enter("gregorian.month", "13")
        XCTAssertFalse(result.exists)
        app.buttons["gregorian.convert"].click()
        XCTAssertTrue(app.staticTexts["conversion.error"].waitForExistence(timeout: 5))
        XCTAssertEqual(
            app.staticTexts["conversion.error"].value as? String,
            "グレゴリオ曆: 月は 1〜12 で入力してください")
        XCTAssertFalse(result.exists)
    }
}
