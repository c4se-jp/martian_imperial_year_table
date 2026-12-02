import Foundation
import JavaScriptCore

struct CalendarFields: Codable {
    var year: Int
    var month: Int
    var day: Int
    var hour: Int
    var minute: Int
    var second: Int
    var timezone: String
    var weekday: Int?

    var formatted: String {
        String(
            format: "%d年 %d月 %d日 %02d:%02d:%02d %@", year, month, day, hour, minute, second,
            timezone)
    }

    var iso: String {
        String(
            format: "%04d-%02d-%02dT%02d:%02d:%02d%@", year, month, day, hour, minute, second,
            timezone)
    }

    var menuBarText: String {
        let weekdays = ["日", "月", "火", "水", "木", "金", "土"]
        guard let weekday, weekdays.indices.contains(weekday) else { return "火星曆 --" }
        return String(format: "%d月%d日 (%@) %d:%02d", month, day, weekdays[weekday], hour, minute)
    }
}

struct CalendarConversion: Decodable {
    var gregorian: CalendarFields
    var imperial: CalendarFields
}

private struct BridgeResponse<Value: Decodable>: Decodable {
    var value: Value?
    var error: String?
}

struct CalendarError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

final class CalendarEngine {
    private let context: JSContext
    private let bridge: JSValue

    init() throws {
        guard let context = JSContext(),
            let url = Bundle.main.url(forResource: "calendar-bridge", withExtension: "js")
        else {
            throw CalendarError(message: "變換プログラムを讀み込めません")
        }
        let source = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(source)
        if let exception = context.exception {
            throw CalendarError(message: "變換プログラムの起動に失敗しました: \(exception)")
        }
        guard let bridge = context.objectForKeyedSubscript("martianBridge"), !bridge.isUndefined
        else {
            throw CalendarError(message: "變換プログラムが見つかりません")
        }
        self.context = context
        self.bridge = bridge
    }

    func now(at date: Date = Date()) throws -> CalendarFields {
        try call("now", arguments: [date.timeIntervalSince1970 * 1000])
    }

    func convert(_ fields: CalendarFields, direction: String, targetTimezone: String) throws
        -> CalendarConversion
    {
        struct Request: Encodable {
            let fields: CalendarFields
            let direction: String
            let targetTimezone: String
        }
        let data = try JSONEncoder().encode(
            Request(fields: fields, direction: direction, targetTimezone: targetTimezone))
        guard let json = String(data: data, encoding: .utf8) else {
            throw CalendarError(message: "入力を讀み込めません")
        }
        return try call("convert", arguments: [json])
    }

    private func call<Value: Decodable>(_ method: String, arguments: [Any]) throws -> Value {
        context.exception = nil
        let output = bridge.invokeMethod(method, withArguments: arguments)
        if let exception = context.exception {
            throw CalendarError(message: "變換に失敗しました: \(exception)")
        }
        guard let json = output?.toString(), let data = json.data(using: .utf8) else {
            throw CalendarError(message: "變換結果を讀み込めません")
        }
        let response = try JSONDecoder().decode(BridgeResponse<Value>.self, from: data)
        if let value = response.value { return value }
        throw CalendarError(message: response.error ?? "變換に失敗しました")
    }
}
