import AppKit
import SwiftUI

final class CurrentClock: ObservableObject {
    @Published private(set) var current: CalendarFields?
    @Published private(set) var error: String?
    @Published var copyError: String?
    private(set) var engine: CalendarEngine?
    private var timer: Timer?

    init() {
        do {
            engine = try CalendarEngine()
            refresh()
            timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                self?.refresh()
            }
            if let timer { RunLoop.main.add(timer, forMode: .common) }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func refresh(at date: Date = Date()) {
        guard let engine else { return }
        do {
            current = try engine.now(at: date)
            error = nil
        } catch {
            current = nil
            self.error = error.localizedDescription
        }
    }

    func copyCurrent() {
        refresh()
        guard let current else { return }
        NSPasteboard.general.clearContents()
        copyError =
            NSPasteboard.general.setString(current.formatted, forType: .string)
            ? nil : "コピーできませんでした"
    }

    deinit {
        timer?.invalidate()
    }
}

@main
struct MartianImperialCalendarApp: App {
    @StateObject private var clock = CurrentClock()
    @AppStorage("showMenuBarClock") private var showMenuBarClock = true

    var body: some Scene {
        Window("帝國火星曆", id: "main") {
            ContentView()
                .environmentObject(clock)
        }
        .defaultSize(width: 760, height: 720)
        .windowResizability(.contentMinSize)
        .commands {
            CommandGroup(after: .appInfo) {
                Toggle("メニューバーに現在日時を表示", isOn: $showMenuBarClock)
            }
        }

        MenuBarExtra(isInserted: $showMenuBarClock) {
            MenuBarClockMenu(showMenuBarClock: $showMenuBarClock)
                .environmentObject(clock)
        } label: {
            Text(clock.current?.menuBarText ?? "火星曆 --")
                .accessibilityLabel("現在の帝國火星曆 \(clock.current?.formatted ?? "讀込不可")")
        }
    }
}

private struct MenuBarClockMenu: View {
    @EnvironmentObject private var clock: CurrentClock
    @Environment(\.openWindow) private var openWindow
    @Binding var showMenuBarClock: Bool

    var body: some View {
        Text("帝國火星曆（高天原標準時）")
        Text(clock.current?.formatted ?? clock.error ?? "讀込中…")
        if let copyError = clock.copyError { Text(copyError) }
        Button("現在日時をコピー") { clock.copyCurrent() }
            .disabled(clock.current == nil)
        Divider()
        Button("變換 windowを開く") {
            openWindow(id: "main")
            NSApp.activate(ignoringOtherApps: true)
        }
        Button("メニューバーから隱す") { showMenuBarClock = false }
        Divider()
        Button("帝國火星曆を終了") { NSApp.terminate(nil) }
    }
}
