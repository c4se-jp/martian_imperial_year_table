import Foundation
import JavaScriptCore

guard CommandLine.arguments.count == 2,
    let context = JSContext()
else {
    fatalError("usage: swift test-bridge.swift calendar-bridge.js")
}
let source = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
context.evaluateScript(source)
if let exception = context.exception { fatalError("\(exception)") }
guard let bridge = context.objectForKeyedSubscript("martianBridge"), !bridge.isUndefined else {
    fatalError("bridge missing")
}

func call(_ method: String, _ argument: Any) throws -> [String: Any] {
    guard let output = bridge.invokeMethod(method, withArguments: [argument])?.toString(),
        let response = try JSONSerialization.jsonObject(with: Data(output.utf8)) as? [String: Any]
    else {
        fatalError("invalid bridge response: \(String(describing: context.exception))")
    }
    return response
}

func run(_ fields: [String: Any], _ direction: String, _ target: String) throws -> [String: Any] {
    let request: [String: Any] = [
        "fields": fields, "direction": direction, "targetTimezone": target,
    ]
    let data = try JSONSerialization.data(withJSONObject: request)
    guard let json = String(data: data, encoding: .utf8) else {
        fatalError("JSON は UTF-8 でなければなりません")
    }
    return try call("convert", json)
}

let gregorian: [String: Any] = [
    "year": 2026, "month": 1, "day": 1, "hour": 0, "minute": 0, "second": 0, "timezone": "+09:00",
]
let forward = try run(gregorian, "gregorian", "+00:00")
guard let value = forward["value"] as? [String: Any],
    let imperial = value["imperial"] as? [String: Any],
    imperial["year"] as? Int == 1428, imperial["month"] as? Int == 17,
    imperial["day"] as? Int == 28, imperial["hour"] as? Int == 7,
    imperial["minute"] as? Int == 4, imperial["second"] as? Int == 27
else {
    fatalError("forward mismatch: \(forward)")
}
let reverse = try run(imperial, "imperial", "+09:00")
guard let reverseValue = reverse["value"] as? [String: Any],
    let earth = reverseValue["gregorian"] as? [String: Any],
    earth["year"] as? Int == 2026, earth["month"] as? Int == 1, earth["day"] as? Int == 1,
    earth["hour"] as? Int == 0, earth["minute"] as? Int == 0
else {
    fatalError("reverse mismatch: \(reverse)")
}
var invalid = gregorian
invalid["month"] = 13
guard try run(invalid, "gregorian", "+00:00")["error"] != nil else {
    fatalError("invalid date accepted")
}
let now = try call("now", 1767193200000.0)
guard let nowValue = now["value"] as? [String: Any],
    nowValue["year"] as? Int == 1428, nowValue["month"] as? Int == 17,
    nowValue["day"] as? Int == 28, nowValue["second"] as? Int == 27
else {
    fatalError("now mismatch: \(now)")
}
print("JavaScriptCore bridge checks passed")
