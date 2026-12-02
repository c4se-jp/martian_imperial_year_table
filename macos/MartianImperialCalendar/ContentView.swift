import AppKit
import SwiftUI

private struct DateForm {
    var year = ""
    var month = ""
    var day = ""
    var hour = ""
    var minute = ""
    var second = ""
    var timezone = "+00:00"

    init() {}

    init(_ fields: CalendarFields) {
        year = String(fields.year)
        month = String(fields.month)
        day = String(fields.day)
        hour = String(fields.hour)
        minute = String(fields.minute)
        second = String(fields.second)
        timezone = fields.timezone
    }

    func fields() throws -> CalendarFields {
        func integer(_ value: String, _ label: String) throws -> Int {
            guard let number = Int(value) else {
                throw CalendarError(message: "\(label)は整數で入力してください")
            }
            return number
        }
        return CalendarFields(
            year: try integer(year, "年"), month: try integer(month, "月"),
            day: try integer(day, "日"),
            hour: try integer(hour, "時"), minute: try integer(minute, "分"),
            second: try integer(second, "秒"), timezone: timezone)
    }
}

private func copy(_ value: String) -> Bool {
    NSPasteboard.general.clearContents()
    return NSPasteboard.general.setString(value, forType: .string)
}

struct ContentView: View {
    @State private var engine: CalendarEngine?
    @State private var current: CalendarFields?
    @State private var gregorian = DateForm()
    @State private var imperial = DateForm()
    @State private var result: CalendarConversion?
    @State private var error: String?
    @State private var clockError: String?
    @State private var copyError: String?
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("帝國火星曆").font(.largeTitle)
                    GroupBox("現在の帝國火星曆（高天原標準時）") {
                        HStack {
                            Text(current?.formatted ?? "讀込中…").monospacedDigit().textSelection(
                                .enabled)
                            Spacer()
                            Button("コピー") { if let current { copyValue(current.formatted) } }
                                .disabled(current == nil)
                                .accessibilityLabel("現在の帝國火星曆をコピー")
                        }.padding(4)
                        if let clockError {
                            Text(clockError).foregroundStyle(.red).textSelection(.enabled)
                        }
                    }
                    Text("日時の相互變換").font(.title2)
                    Text("日時と固定オフセット（±HH:MM）を入力し、變換元のボタンを押してください。")
                        .foregroundStyle(.secondary)
                    if geometry.size.width < 700 {
                        VStack(spacing: 16) { conversionForms }
                    } else {
                        HStack(alignment: .top, spacing: 16) { conversionForms }
                    }
                    if let error {
                        Text(error).foregroundStyle(.red).textSelection(.enabled)
                            .accessibilityIdentifier("conversion.error")
                    }
                    if let result {
                        GroupBox("直前の變換結果") {
                            VStack(alignment: .leading, spacing: 10) {
                                resultRow("グレゴリオ曆", result.gregorian, identifier: "gregorian")
                                resultRow("帝國火星曆", result.imperial, identifier: "imperial")
                            }.frame(maxWidth: .infinity, alignment: .leading).padding(4)
                        }
                    }
                    if let copyError {
                        Text(copyError).foregroundStyle(.red).textSelection(.enabled)
                    }
                    Spacer()
                }.padding(24)
            }
        }
        .frame(minWidth: 380, minHeight: 400)
        .onAppear(perform: start)
        .onReceive(timer) { _ in updateClock() }
    }

    private var conversionForms: some View {
        Group {
            DateFormView(
                title: "グレゴリオ曆（地球）", identifier: "gregorian", form: $gregorian,
                onEdit: invalidateResult
            ) {
                convert(direction: "gregorian")
            }
            DateFormView(
                title: "帝國火星曆（火星）", identifier: "imperial", form: $imperial,
                onEdit: invalidateResult
            ) {
                convert(direction: "imperial")
            }
        }
    }

    private func invalidateResult() {
        result = nil
        error = nil
    }

    private func copyValue(_ value: String) {
        copyError = copy(value) ? nil : "コピーできませんでした"
    }

    private func resultRow(_ title: String, _ fields: CalendarFields, identifier: String)
        -> some View
    {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading) {
                Text(title).font(.headline)
                Text(fields.formatted).textSelection(.enabled)
                Text(fields.iso).font(.caption.monospaced()).foregroundStyle(.secondary)
                    .textSelection(.enabled)
                    .accessibilityIdentifier("\(identifier).result.iso")
            }
            HStack {
                Button("コピー") { copyValue(fields.formatted) }
                    .accessibilityLabel("\(title)の變換結果をコピー")
                Button("ISO 形式をコピー") { copyValue(fields.iso) }
                    .accessibilityLabel("\(title)の變換結果を ISO 形式でコピー")
            }
        }
    }

    private func start() {
        guard engine == nil else { return }
        do {
            engine = try CalendarEngine()
            updateClock()
            let date = Date()
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = .current
            let parts = calendar.dateComponents(
                [.year, .month, .day, .hour, .minute, .second], from: date)
            let offset = calendar.timeZone.secondsFromGMT(for: date) / 60
            let timezone = String(
                format: "%@%02d:%02d", offset < 0 ? "-" : "+", abs(offset) / 60, abs(offset) % 60)
            gregorian = DateForm(
                CalendarFields(
                    year: parts.year!, month: parts.month!, day: parts.day!,
                    hour: parts.hour!, minute: parts.minute!, second: parts.second!,
                    timezone: timezone))
            convert(direction: "gregorian")
        } catch {
            clockError = error.localizedDescription
        }
    }

    private func updateClock() {
        guard let engine else { return }
        do {
            current = try engine.now()
            clockError = nil
        } catch {
            current = nil
            clockError = error.localizedDescription
        }
    }

    private func convert(direction: String) {
        do {
            guard let engine else { throw CalendarError(message: "變換プログラムを讀み込めません") }
            let source: CalendarFields
            do {
                source = try (direction == "gregorian" ? gregorian : imperial).fields()
            } catch {
                let title = direction == "gregorian" ? "グレゴリオ曆" : "帝國火星曆"
                throw CalendarError(message: "\(title): \(error.localizedDescription)")
            }
            let target = direction == "gregorian" ? imperial.timezone : gregorian.timezone
            let converted = try engine.convert(source, direction: direction, targetTimezone: target)
            result = converted
            gregorian = DateForm(converted.gregorian)
            imperial = DateForm(converted.imperial)
            error = nil
        } catch {
            result = nil
            self.error = error.localizedDescription
        }
    }
}

private struct DateFormView: View {
    let title: String
    let identifier: String
    @Binding var form: DateForm
    let onEdit: () -> Void
    let convert: () -> Void

    var body: some View {
        GroupBox(title) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    field("年", "year", $form.year)
                    field("月", "month", $form.month)
                    field("日", "day", $form.day)
                }
                HStack {
                    field("時", "hour", $form.hour)
                    field("分", "minute", $form.minute)
                    field("秒", "second", $form.second)
                }
                HStack(alignment: .bottom) {
                    field("タイムゾーン", "timezone", $form.timezone)
                    Spacer()
                    Button("この日時から變換", action: convert)
                        .accessibilityIdentifier("\(identifier).convert")
                        .accessibilityLabel("\(title)の日時から變換")
                }
            }.padding(4)
        }
    }

    private func field(_ label: String, _ key: String, _ value: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption)
            TextField(
                label,
                text: Binding(
                    get: { value.wrappedValue },
                    set: { newValue in
                        onEdit()
                        value.wrappedValue = newValue
                    }
                )
            ).textFieldStyle(.roundedBorder).accessibilityLabel("\(title)の\(label)")
                .accessibilityIdentifier("\(identifier).\(key)")
                .onSubmit(convert)
        }
    }
}
