// Hive bubble: the board's Agents button and chat popout, on the desktop, over any app.
//
// A floating pill (the running agents' faces, "Agents", a red dot when one waits on Dylan). Click it
// and a chat panel opens above it: pick an agent, read its conversation (its Claude transcript, the
// session `pipe` saved), reply (typed into its terminal with `hc send`). An agent that isn't running
// gets a Reopen button (`pipe revive`). Drag the pill anywhere; it remembers where.
//
// Data comes from `pipe agents` (every 5s) and the transcript file (every 1.5s). No Herdr needed.
// Build: apps/hive-bubble/build.sh → ~/Applications/Hive Bubble.app

import AppKit
import SwiftUI

let HOME = FileManager.default.homeDirectoryForCurrentUser.path
let PIPE = "\(HOME)/.claude/pipeline/bin/pipe"
let HC = "\(HOME)/.local/bin/hc"
let FACES = "\(HOME)/.config/herdr-app/mods/pipeline-board"
let HERDR = "\(HOME)/.local/bin/herdr-app"

// The board's colours (mods/pipeline-board/look.js).
extension Color {
    init(hex: String) {
        let v = UInt64(hex.dropFirst(), radix: 16) ?? 0
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}
enum Look {
    static let bg = Color(hex: "#0a0a0a"), card = Color(hex: "#171717"), muted = Color(hex: "#262626")
    static let fg = Color(hex: "#fafafa"), mutedFg = Color(hex: "#a1a1a1"), passive = Color(hex: "#737373")
    static let border = Color.white.opacity(0.1), needs = Color(hex: "#f06445"), gold = Color(hex: "#f2b33d")
    static let job: [String: Color] = [
        "queen": Color(hex: "#f2b33d"), "captain": Color(hex: "#818cf8"), "shepherd": Color(hex: "#34d399"),
        "builder": Color(hex: "#fb923c"), "qa": Color(hex: "#c084fc"), "release": Color(hex: "#22d3ee"),
        "monitor": Color(hex: "#a3e635"), "assistant": Color(hex: "#f472b6"),
    ]
    static let jobName: [String: String] = ["queen": "Queen", "captain": "Captain", "shepherd": "Shepherd", "builder": "Builder",
                                            "qa": "QA", "release": "Release", "monitor": "Monitor", "assistant": "Assistant"]
}

// ── Data ─────────────────────────────────────────────────────────────────────

struct Agent: Decodable, Identifiable, Equatable {
    let key: String, role: String, name: String, face: String
    let ticket: String?, title: String?, project: String?, addr: String?
    let running: Bool, session: String?, transcript: String?, waiting: Bool
    var id: String { key }
    var job: String { Look.jobName[role] ?? role.capitalized }
    var color: Color { Look.job[role] ?? Look.fg }
    var label: String { role == "queen" ? (project ?? "").components(separatedBy: ":").first ?? "" : (ticket ?? "") }
}

struct Line: Identifiable, Equatable {
    enum Kind { case you, bot, tool }
    let id: Int, kind: Kind, text: String
}

@discardableResult
func run(_ path: String, _ args: [String]) -> (Int32, String) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: path)
    p.arguments = args
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = "\(HOME)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
    p.environment = env
    let out = Pipe()
    p.standardOutput = out
    p.standardError = out
    do { try p.run() } catch { return (1, "\(error)") }
    let data = out.fileHandleForReading.readDataToEndOfFile()
    p.waitUntilExit()
    return (p.terminationStatus, String(data: data, encoding: .utf8) ?? "")
}

/// The conversation from a Claude transcript (JSONL): Dylan's messages, the bot's replies, and its
/// tool calls folded into one short line each. The last `limit` lines.
func readTranscript(_ path: String, limit: Int = 80) -> [Line] {
    guard let raw = try? String(contentsOfFile: path, encoding: .utf8) else { return [] }
    var lines: [Line] = []
    var n = 0
    func add(_ k: Line.Kind, _ t: String) {
        let t = t.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        n += 1
        lines.append(Line(id: n, kind: k, text: t))
    }
    for row in raw.split(separator: "\n").suffix(1500) {
        guard let d = row.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let type = obj["type"] as? String,
              let msg = obj["message"] as? [String: Any] else { continue }
        if obj["isMeta"] as? Bool == true { continue }
        if type == "user" {
            if let s = msg["content"] as? String {
                if s.hasPrefix("<local-command") || s.hasPrefix("<command-message>") && !s.contains("<command-args>") { continue }
                if let r = s.range(of: "<command-name>"), let e = s.range(of: "</command-name>", range: r.upperBound..<s.endIndex) {
                    let cmd = String(s[r.upperBound..<e.lowerBound])
                    let args = s.components(separatedBy: "<command-args>").dropFirst().first?.components(separatedBy: "</command-args>").first ?? ""
                    add(.you, "\(cmd) \(args)")
                } else if !s.hasPrefix("<") {
                    add(.you, s)
                }
            } else if let parts = msg["content"] as? [[String: Any]] {
                for p in parts where p["type"] as? String == "text" { if let t = p["text"] as? String, !t.hasPrefix("<") { add(.you, t) } }
            }
        } else if type == "assistant", let parts = msg["content"] as? [[String: Any]] {
            for p in parts {
                switch p["type"] as? String {
                case "text": add(.bot, p["text"] as? String ?? "")
                case "tool_use":
                    let name = p["name"] as? String ?? "tool"
                    let inp = p["input"] as? [String: Any] ?? [:]
                    let what = (inp["description"] ?? inp["command"] ?? inp["file_path"] ?? inp["pattern"] ?? inp["url"] ?? "") as? String ?? ""
                    add(.tool, "\(name) · \(what.split(separator: "\n").first.map(String.init) ?? "")")
                default: break
                }
            }
        }
    }
    // Runs of tool calls fold into one line.
    var folded: [Line] = []
    for l in lines {
        if l.kind == .tool, let last = folded.last, last.kind == .tool {
            let count = (Int(last.text.components(separatedBy: " more").first?.components(separatedBy: "+").last ?? "") ?? 0) + 1
            let head = last.text.components(separatedBy: "  +").first ?? last.text
            folded[folded.count - 1] = Line(id: last.id, kind: .tool, text: "\(head)  +\(count) more")
        } else {
            folded.append(l)
        }
    }
    return Array(folded.suffix(limit))
}

@MainActor
final class Hive: ObservableObject {
    @Published var agents: [Agent] = []
    @Published var selected: String? = UserDefaults.standard.string(forKey: "selected")
    @Published var lines: [Line] = []
    @Published var draft = ""
    @Published var busy = false
    @Published var note: String?
    @Published var showStopped = false
    /// The faces row: running agents, and stopped ones only when asked (or when one waits on Dylan).
    var shown: [Agent] { agents.filter { $0.running || $0.waiting || showStopped || $0.key == selected } }
    var stopped: Int { agents.filter { !$0.running && !$0.waiting }.count }
    private var mtime: Date?
    private var path: String?

    var current: Agent? { agents.first { $0.key == selected && ($0.running || $0.waiting || showStopped) } ?? agents.first { $0.running } ?? agents.first { $0.waiting } }
    var running: [Agent] { agents.filter { $0.running } }
    var waiting: Int { agents.filter { $0.waiting }.count }

    func start() {
        refreshAgents()
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in Task { @MainActor in self.refreshAgents() } }
        Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { _ in Task { @MainActor in self.refreshChat() } }
    }

    func refreshAgents() {
        Task.detached {
            let (code, out) = run(PIPE, ["agents"])
            guard code == 0, let d = out.data(using: .utf8), let list = try? JSONDecoder().decode([Agent].self, from: d) else { return }
            // Queens first, then running bots, then by ticket.
            let sorted = list.sorted {
                ($0.role == "queen" ? 0 : 1, $0.running ? 0 : 1, $0.ticket ?? "", $0.role) < ($1.role == "queen" ? 0 : 1, $1.running ? 0 : 1, $1.ticket ?? "", $1.role)
            }
            await MainActor.run { if sorted != self.agents { self.agents = sorted }; self.refreshChat() }
        }
    }

    func select(_ a: Agent) {
        selected = a.key
        UserDefaults.standard.set(a.key, forKey: "selected")
        mtime = nil
        lines = []
        note = nil
        refreshChat()
    }

    func refreshChat() {
        guard let p = current?.transcript else { lines = []; path = nil; return }
        let m = (try? FileManager.default.attributesOfItem(atPath: p)[.modificationDate]) as? Date
        if p == path && m == mtime { return }
        path = p
        mtime = m
        Task.detached {
            let l = readTranscript(p)
            await MainActor.run { if self.path == p { self.lines = l } }
        }
    }

    func send() {
        guard let a = current, let addr = a.addr else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        draft = ""
        Task.detached {
            let (code, out) = run(HC, ["send", addr, text])
            await MainActor.run { self.note = code == 0 ? nil : "Couldn't send: \(out.prefix(120))" }
        }
    }

    /// Herdr in front, on the Hive board.
    func openHive() {
        Task.detached {
            run("/usr/bin/open", ["-a", "Herdr"])
            run(HERDR, ["do", "layout.select", #"{"stack":"work-stack","child":"board"}"#])
        }
    }

    /// Herdr in front, on this agent's session.
    func openSession() {
        guard let addr = current?.addr, current?.running == true else { return openHive() }
        Task.detached {
            run("/usr/bin/open", ["-a", "Herdr"])
            run(HERDR, ["do", "layout.select", #"{"stack":"work-stack","child":"dash"}"#])
            run(HERDR, ["do", "agent.focus", "{\"terminal\":\"\(addr)\"}"])
        }
    }

    func reopen() {
        guard let a = current else { return }
        busy = true
        note = "Reopening \(a.name)…"
        let args = a.role == "queen" ? ["revive-queen", a.project ?? ""] : ["revive", a.ticket ?? ""]
        Task.detached {
            let (code, out) = run(PIPE, args)
            await MainActor.run {
                self.busy = false
                self.note = code == 0 ? nil : out.split(separator: "\n").first.map { "Couldn't reopen: \($0)" }
                self.refreshAgents()
            }
        }
    }
}

// ── Views ────────────────────────────────────────────────────────────────────

struct Face: View {
    let agent: Agent
    var size: CGFloat = 22
    var body: some View {
        ZStack {
            Circle().fill(agent.role == "queen" ? Color(hex: "#fff3d6") : agent.color.opacity(0.22))
            if let img = NSImage(contentsOfFile: "\(FACES)/\(agent.face).svg") {
                Image(nsImage: img).interpolation(.none).resizable().frame(width: size * 0.72, height: size * 0.72)
            } else {
                Text(String(agent.name.prefix(1))).font(.system(size: size * 0.45, weight: .bold)).foregroundColor(agent.color)
            }
        }
        .frame(width: size, height: size)
    }
}

struct Pill: View {
    @ObservedObject var hive: Hive
    let toggle: () -> Void
    let window: () -> NSWindow?
    let moved: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            ZStack(alignment: .leading) {
                ForEach(Array(hive.running.prefix(3).enumerated()), id: \.element.id) { i, a in
                    Face(agent: a, size: 30).overlay(Circle().stroke(Look.card, lineWidth: 2)).offset(x: CGFloat(i) * 18)
                }
            }
            .frame(width: 30 + CGFloat(max(0, min(3, hive.running.count) - 1)) * 18, alignment: .leading)
            VStack(alignment: .leading, spacing: 1) {
                Text("Agents").font(.system(size: 13, weight: .semibold)).foregroundColor(Look.fg)
                Text(hive.waiting > 0 ? "\(hive.waiting) waiting on you" : "\(hive.running.count) running")
                    .font(.system(size: 11)).foregroundColor(hive.waiting > 0 ? Look.needs : Look.mutedFg)
            }
        }
        .padding(.leading, 8).padding(.trailing, 16).frame(height: 48)
        .background(Capsule().fill(Look.card))
        .overlay(Capsule().stroke(Color.white.opacity(0.15), lineWidth: 1))
        .overlay(alignment: .topTrailing) { if hive.waiting > 0 { Circle().fill(Look.needs).frame(width: 11, height: 11).offset(x: -6, y: 2) } }
        .contentShape(Capsule())
        .movesWindow(window, onTap: toggle, onMoved: moved)
    }
}

struct ChatPanel: View {
    @ObservedObject var hive: Hive
    let close: () -> Void
    let window: () -> NSWindow?
    let moved: () -> Void
    var body: some View {
        VStack(spacing: 0) {
            // Who: the current agent, the others as faces to swap to.
            if let a = hive.current {
                HStack(spacing: 8) {
                    Face(agent: a, size: 30)
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 6) {
                            Text(a.name).font(.system(size: 13, weight: .semibold)).foregroundColor(a.color).lineLimit(1)
                            Text(a.label).font(.system(size: 12, weight: .medium, design: .monospaced)).foregroundColor(Look.mutedFg).lineLimit(1)
                        }
                        Text(a.running ? a.job : "\(a.job) · not running").font(.system(size: 11)).foregroundColor(a.running ? Look.mutedFg : Look.needs)
                    }
                    Spacer(minLength: 4)
                    Button(action: hive.openSession) { Image(systemName: "terminal").font(.system(size: 11, weight: .semibold)).frame(width: 24, height: 24) }
                        .buttonStyle(.plain).foregroundColor(Look.mutedFg)
                        .help("\(a.name)'s session in Herdr")
                    Button(action: hive.openHive) {
                        HStack(spacing: 4) {
                            Image(systemName: "square.grid.2x2").font(.system(size: 11, weight: .semibold))
                            Text("Open Hive").font(.system(size: 11, weight: .semibold))
                        }
                        .padding(.horizontal, 9).frame(height: 24)
                        .background(Capsule().fill(Look.gold)).foregroundColor(Color(hex: "#1a1206"))
                    }
                    .buttonStyle(.plain)
                    .help("Open the Hive board in Herdr")
                    Button(action: close) { Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)) }
                        .buttonStyle(.plain).foregroundColor(Look.mutedFg)
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
                .contentShape(Rectangle())
                .movesWindow(window, onMoved: moved)
                .overlay(alignment: .bottom) { Rectangle().fill(a.color).frame(height: 2) }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(hive.shown) { a in
                        Button { hive.select(a) } label: {
                            Face(agent: a, size: 26)
                                .opacity(a.running ? 1 : 0.4)
                                .overlay(Circle().stroke(a.key == hive.current?.key ? a.color : .clear, lineWidth: 2))
                                .overlay(alignment: .topTrailing) { if a.waiting { Circle().fill(Look.needs).frame(width: 8, height: 8) } }
                        }
                        .buttonStyle(.plain)
                        .help("\(a.name) · \(a.job)\(a.ticket.map { " · \($0)" } ?? "")\(a.running ? "" : " (not running)")")
                    }
                    if hive.stopped > 0 {
                        Button { hive.showStopped.toggle() } label: {
                            Text(hive.showStopped ? "Hide off" : "+\(hive.stopped) off")
                                .font(.system(size: 11, weight: .medium)).foregroundColor(Look.mutedFg)
                                .padding(.horizontal, 8).frame(height: 24)
                                .background(Capsule().stroke(Look.border))
                        }
                        .buttonStyle(.plain)
                        .help(hive.showStopped ? "Hide the agents that aren't running" : "Show the \(hive.stopped) agents that aren't running (to reopen one)")
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
            }
            .background(Look.bg.opacity(0.6))
            // The conversation.
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if hive.current == nil {
                            Text(hive.stopped > 0 ? "No agents running. +\(hive.stopped) off: tap it above to reopen one." : "No agents yet.")
                                .font(.system(size: 12)).foregroundColor(Look.passive).padding(.top, 20)
                        } else if hive.lines.isEmpty {
                            Text(hive.current?.transcript == nil ? "No saved conversation for this agent yet." : "Loading…")
                                .font(.system(size: 12)).foregroundColor(Look.passive).padding(.top, 20)
                        }
                        ForEach(hive.lines) { l in bubble(l).id(l.id) }
                    }
                    .padding(12)
                }
                .onChange(of: hive.lines) { _, l in if let last = l.last { proxy.scrollTo(last.id, anchor: .bottom) } }
            }
            // Reply, or reopen.
            VStack(spacing: 6) {
                if let n = hive.note { Text(n).font(.system(size: 11)).foregroundColor(Look.needs).frame(maxWidth: .infinity, alignment: .leading) }
                if let a = hive.current, !a.running {
                    Button(action: hive.reopen) {
                        Text(hive.busy ? "Reopening…" : "Reopen \(a.name)").font(.system(size: 12, weight: .semibold))
                            .frame(maxWidth: .infinity).padding(.vertical, 8)
                    }
                    .buttonStyle(.plain).background(RoundedRectangle(cornerRadius: 8).fill(Look.gold)).foregroundColor(Color(hex: "#1a1206"))
                    .disabled(hive.busy)
                } else {
                    HStack(spacing: 8) {
                        TextField("Reply", text: $hive.draft, axis: .vertical)
                            .textFieldStyle(.plain).font(.system(size: 13)).lineLimit(1...5)
                            .onSubmit(hive.send)
                        Button(action: hive.send) { Image(systemName: "arrow.up").font(.system(size: 12, weight: .bold)) }
                            .buttonStyle(.plain).frame(width: 26, height: 26)
                            .background(Circle().fill(hive.draft.isEmpty ? Look.muted : Look.fg)).foregroundColor(hive.draft.isEmpty ? Look.passive : Look.bg)
                    }
                    .padding(10).background(RoundedRectangle(cornerRadius: 10).fill(Look.bg)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Look.border))
                }
            }
            .padding(12)
        }
        .background(RoundedRectangle(cornerRadius: 16).fill(Look.card))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.12)))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .preferredColorScheme(.dark)
    }

    @ViewBuilder func bubble(_ l: Line) -> some View {
        switch l.kind {
        case .tool:
            Text(l.text).font(.system(size: 11, design: .monospaced)).foregroundColor(Look.passive).lineLimit(1)
                .padding(.horizontal, 8).padding(.vertical, 4).background(RoundedRectangle(cornerRadius: 6).stroke(Look.border))
        case .you:
            HStack { Spacer(minLength: 40)
                Text(l.text).font(.system(size: 13)).foregroundColor(Look.fg).textSelection(.enabled)
                    .padding(.horizontal, 10).padding(.vertical, 7).background(RoundedRectangle(cornerRadius: 12).fill(Look.muted)) }
        case .bot:
            Text((try? AttributedString(markdown: l.text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(l.text))
                .font(.system(size: 13)).foregroundColor(Look.fg).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Drag to move a window, tap (no movement) to act. Positions use the screen's mouse location, so
/// it tracks smoothly however the view itself moves.
struct MoveWindow: ViewModifier {
    let window: () -> NSWindow?
    var onTap: (() -> Void)?
    var onMoved: (() -> Void)?
    // Measured on the screen: the view moves with the window, so its own drag translation stays ~0.
    @State private var grab: NSPoint?
    @State private var startMouse: NSPoint?
    @State private var dragged = false
    func body(content: Content) -> some View {
        content.gesture(
            DragGesture(minimumDistance: 0, coordinateSpace: .global)
                .onChanged { _ in
                    guard let w = window() else { return }
                    let m = NSEvent.mouseLocation
                    if grab == nil {
                        grab = NSPoint(x: m.x - w.frame.minX, y: m.y - w.frame.minY)
                        startMouse = m
                        dragged = false
                    }
                    if let s = startMouse, !dragged, hypot(m.x - s.x, m.y - s.y) > 4 { dragged = true }
                    if dragged, let g = grab { w.setFrameOrigin(NSPoint(x: m.x - g.x, y: m.y - g.y)) }
                }
                .onEnded { _ in
                    let wasDrag = dragged
                    grab = nil; startMouse = nil; dragged = false
                    if wasDrag { onMoved?() } else { onTap?() }
                })
    }
}
extension View {
    func movesWindow(_ window: @escaping () -> NSWindow?, onTap: (() -> Void)? = nil, onMoved: (() -> Void)? = nil) -> some View {
        modifier(MoveWindow(window: window, onTap: onTap, onMoved: onMoved))
    }
}

// ── Windows ──────────────────────────────────────────────────────────────────

final class KeyPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

func floatingPanel(_ size: NSSize, key: Bool) -> NSPanel {
    let p = (key ? KeyPanel.self : NSPanel.self).init(contentRect: NSRect(origin: .zero, size: size),
                                                     styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    p.level = .floating
    p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    p.isOpaque = false
    p.backgroundColor = .clear
    p.hasShadow = true
    p.hidesOnDeactivate = false
    return p
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let hive = Hive()
    var pill: NSPanel!
    var chat: NSPanel!
    let pillSize = NSSize(width: 190, height: 56)
    let chatSize = NSSize(width: 420, height: 580)

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        pill = floatingPanel(pillSize, key: false)
        pill.contentView = NSHostingView(rootView: Pill(hive: hive, toggle: { [weak self] in self?.toggle() },
                                                        window: { [weak self] in self?.pill }, moved: { [weak self] in self?.pillMoved() }).padding(4))
        let screen = NSScreen.main?.visibleFrame ?? .zero
        let saved = UserDefaults.standard.string(forKey: "pillOrigin").map(NSPointFromString)
        pill.setFrameOrigin(saved ?? NSPoint(x: screen.maxX - pillSize.width - 20, y: screen.minY + 20))
        pill.orderFrontRegardless()
        chat = floatingPanel(chatSize, key: true)
        chat.contentView = NSHostingView(rootView: ChatPanel(hive: hive, close: { [weak self] in self?.chat.orderOut(nil) },
                                                             window: { [weak self] in self?.chat },
                                                             moved: { [weak self] in self?.chatMoved() }))
        hive.start()
    }

    func pillMoved() {
        UserDefaults.standard.set(NSStringFromPoint(pill.frame.origin), forKey: "pillOrigin")
    }

    func chatMoved() {
        UserDefaults.standard.set(NSStringFromPoint(chat.frame.origin), forKey: "chatOrigin")
    }

    func placeChat() {
        // Where Dylan last put it (if still on a screen), else just above the pill.
        if let s = UserDefaults.standard.string(forKey: "chatOrigin") {
            let o = NSPointFromString(s)
            if NSScreen.screens.contains(where: { $0.visibleFrame.insetBy(dx: -40, dy: -40).contains(NSRect(origin: o, size: chatSize)) }) {
                chat.setFrameOrigin(o)
                return
            }
        }
        let f = pill.frame, screen = pill.screen?.visibleFrame ?? NSScreen.main!.visibleFrame
        var x = f.maxX - chatSize.width
        var y = f.maxY + 8
        if y + chatSize.height > screen.maxY { y = f.minY - chatSize.height - 8 }
        x = min(max(x, screen.minX + 8), screen.maxX - chatSize.width - 8)
        y = min(max(y, screen.minY + 8), screen.maxY - chatSize.height - 8)
        chat.setFrameOrigin(NSPoint(x: x, y: y))
    }

    func toggle() {
        if chat.isVisible { chat.orderOut(nil); return }
        placeChat()
        chat.makeKeyAndOrderFront(nil)
        hive.refreshAgents()
    }
}

@main
struct HiveBubble {
    @MainActor static func main() {
        // HiveBubble --dump <transcript>: print the conversation as the panel would show it (for testing).
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--dump"), i + 1 < args.count {
            for l in readTranscript(args[i + 1], limit: 25) { print("[\(l.kind)] \(l.text.prefix(140))") }
            return
        }
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.run()
    }
}
