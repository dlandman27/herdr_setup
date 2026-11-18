// Hive Notch: Hive in the MacBook's notch, Dynamic Island style.
//
// Resting, the island hugs the notch: the running agents' faces on the left, and on the right a
// count of what waits on Dylan (red) or how many agents run. Hover it and it opens: Needs you (answer
// a question, Allow / Deny a permission, open the bot's chat), the agents, and a chat with any of
// them (its Claude transcript; replies go into its session with `hc send`). Open Hive brings Herdr
// forward on the board. Everything else on the screen stays clickable: the window only takes the
// mouse over the island.
//
// The notch geometry and window setup follow Coucou (github.com/Louis-CFM/coucou, MIT): the notch
// screen is the one with a top safe area; the island sits in a borderless panel above the menu bar
// that ignores the mouse outside the island.
//
// Data: `pipe inbox` and `pipe agents` (every 4s), the transcript file (every 1.5s).
// Build: apps/hive-notch/build.sh → ~/Applications/Hive Notch.app

import AppKit
import SwiftUI

let HOME = FileManager.default.homeDirectoryForCurrentUser.path
let PIPE = "\(HOME)/.claude/pipeline/bin/pipe"
let HC = "\(HOME)/.local/bin/hc"
let HERDR = "\(HOME)/.local/bin/herdr-app"
let FACES = "\(HOME)/.config/herdr-app/mods/pipeline-board"

// ── Look (mods/pipeline-board/look.js) ───────────────────────────────────────

extension Color {
    init(hex: String) {
        let v = UInt64(hex.dropFirst(), radix: 16) ?? 0
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}
enum Look {
    static let card = Color(hex: "#171717"), muted = Color(hex: "#262626"), raised = Color(hex: "#1f1f1f")
    static let fg = Color(hex: "#fafafa"), mutedFg = Color(hex: "#a1a1a1"), passive = Color(hex: "#737373")
    static let border = Color.white.opacity(0.1), needs = Color(hex: "#f06445"), gold = Color(hex: "#f2b33d"), goldFg = Color(hex: "#1a1206")
    static let review = Color(hex: "#f59e0b")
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

struct Ask: Decodable, Identifiable, Equatable {
    let key: String, kind: String, id: String, title: String, text: String
    let detail: String?, options: [String], from: String?, role: String, name: String, face: String
    let at: String?, running: Bool
    var color: Color { Look.job[role] ?? Look.fg }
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
/// tool calls folded into one short line per run.
func readTranscript(_ path: String, limit: Int = 60) -> [Line] {
    guard let raw = try? String(contentsOfFile: path, encoding: .utf8) else { return [] }
    var lines: [Line] = []
    var n = 0
    func add(_ k: Line.Kind, _ t: String) {
        let t = t.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        if k == .tool, let last = lines.last, last.kind == .tool {
            let more = (Int(last.text.components(separatedBy: "  +").last?.components(separatedBy: " ").first ?? "") ?? 0) + 1
            lines[lines.count - 1] = Line(id: last.id, kind: .tool, text: "\(last.text.components(separatedBy: "  +").first ?? last.text)  +\(more) more")
            return
        }
        n += 1
        lines.append(Line(id: n, kind: k, text: t))
    }
    for row in raw.split(separator: "\n").suffix(1500) {
        guard let d = row.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let type = obj["type"] as? String, let msg = obj["message"] as? [String: Any],
              obj["isMeta"] as? Bool != true else { continue }
        if type == "user" {
            if let s = msg["content"] as? String {
                if let r = s.range(of: "<command-name>"), let e = s.range(of: "</command-name>", range: r.upperBound..<s.endIndex) {
                    let args = s.components(separatedBy: "<command-args>").dropFirst().first?.components(separatedBy: "</command-args>").first ?? ""
                    add(.you, "\(s[r.upperBound..<e.lowerBound]) \(args)")
                } else if !s.hasPrefix("<") { add(.you, s) }
            } else if let parts = msg["content"] as? [[String: Any]] {
                for p in parts where p["type"] as? String == "text" { if let t = p["text"] as? String, !t.hasPrefix("<") { add(.you, t) } }
            }
        } else if type == "assistant", let parts = msg["content"] as? [[String: Any]] {
            for p in parts {
                if p["type"] as? String == "text" { add(.bot, p["text"] as? String ?? "") }
                if p["type"] as? String == "tool_use" {
                    let inp = p["input"] as? [String: Any] ?? [:]
                    let what = (inp["description"] ?? inp["command"] ?? inp["file_path"] ?? "") as? String ?? ""
                    add(.tool, "\(p["name"] as? String ?? "tool") · \(what.split(separator: "\n").first.map(String.init) ?? "")")
                }
            }
        }
    }
    return Array(lines.suffix(limit))
}

@MainActor
final class Hive: ObservableObject {
    @Published var agents: [Agent] = []
    @Published var inbox: [Ask] = []
    @Published var open = false
    @Published var chatWith: String?          // an agent's key: the chat view; nil: the overview
    @Published var lines: [Line] = []
    @Published var draft = ""
    @Published var note: String?
    @Published var busy: Set<String> = []
    private var mtime: Date?, path: String?

    var running: [Agent] { agents.filter { $0.running } }
    var chatAgent: Agent? { agents.first { $0.key == chatWith } }

    func start() {
        refresh()
        Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { _ in Task { @MainActor in self.refresh() } }
        Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { _ in Task { @MainActor in self.refreshChat() } }
    }

    func refresh() {
        Task.detached {
            let (c1, a) = run(PIPE, ["agents"])
            let (c2, i) = run(PIPE, ["inbox"])
            let agents = c1 == 0 ? (try? JSONDecoder().decode([Agent].self, from: Data(a.utf8))) : nil
            let inbox = c2 == 0 ? (try? JSONDecoder().decode([Ask].self, from: Data(i.utf8))) : nil
            await MainActor.run {
                if let agents {
                    let s = agents.sorted { ($0.role == "queen" ? 0 : 1, $0.running ? 0 : 1, $0.ticket ?? "") < ($1.role == "queen" ? 0 : 1, $1.running ? 0 : 1, $1.ticket ?? "") }
                    if s != self.agents { self.agents = s }
                }
                if let inbox, inbox != self.inbox { self.inbox = inbox }
            }
        }
    }

    func openChat(_ a: Agent) { chatWith = a.key; mtime = nil; path = nil; lines = []; note = nil; refreshChat() }
    func openChat(addr: String?) { if let a = agents.first(where: { $0.addr == addr }) { openChat(a) } }

    func refreshChat() {
        guard let p = chatAgent?.transcript else { if chatWith == nil { lines = [] }; return }
        let m = (try? FileManager.default.attributesOfItem(atPath: p)[.modificationDate]) as? Date
        if p == path && m == mtime { return }
        path = p; mtime = m
        Task.detached {
            let l = readTranscript(p)
            await MainActor.run { if self.path == p { self.lines = l } }
        }
    }

    func send() {
        guard let a = chatAgent, let addr = a.addr else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        draft = ""
        Task.detached {
            let (code, out) = run(HC, ["send", addr, text])
            await MainActor.run { self.note = code == 0 ? nil : "Couldn't send: \(out.prefix(100))" }
        }
    }

    func answer(_ ask: Ask, _ text: String) {
        busy.insert(ask.key)
        Task.detached {
            let (code, out) = run(PIPE, ["answer", ask.key, text])
            await MainActor.run {
                self.busy.remove(ask.key)
                self.note = code == 0 ? nil : out.split(separator: "\n").first.map { "Couldn't answer: \($0)" }
                self.refresh()
            }
        }
    }

    func reopen(_ a: Agent) {
        busy.insert(a.key)
        let args = a.role == "queen" ? ["revive-queen", a.project ?? ""] : ["revive", a.ticket ?? ""]
        Task.detached {
            let (code, out) = run(PIPE, args)
            await MainActor.run {
                self.busy.remove(a.key)
                self.note = code == 0 ? nil : out.split(separator: "\n").first.map { "Couldn't reopen: \($0)" }
                self.refresh()
            }
        }
    }

    func openHive() {
        Task.detached {
            run("/usr/bin/open", ["-a", "Herdr"])
            run(HERDR, ["do", "layout.select", #"{"stack":"work-stack","child":"board"}"#])
        }
    }
}

// ── Views ────────────────────────────────────────────────────────────────────

struct Face: View {
    let face: String, name: String, role: String
    var size: CGFloat = 22
    var body: some View {
        ZStack {
            Circle().fill(role == "queen" ? Color(hex: "#fff3d6") : (Look.job[role] ?? Look.fg).opacity(0.22))
            if let img = NSImage(contentsOfFile: "\(FACES)/\(face).svg") {
                Image(nsImage: img).interpolation(.none).resizable().frame(width: size * 0.74, height: size * 0.74)
            } else {
                Text(String(name.prefix(1))).font(.system(size: size * 0.45, weight: .bold)).foregroundColor(Look.job[role] ?? Look.fg)
            }
        }
        .frame(width: size, height: size)
    }
}

/// The island's shape: flat on top (it grows out of the screen edge), rounded at the bottom.
struct IslandShape: Shape {
    var radius: CGFloat
    var animatableData: CGFloat { get { radius } set { radius = newValue } }
    func path(in r: CGRect) -> Path {
        var p = Path()
        let rr = min(radius, r.height / 2, r.width / 2)
        p.move(to: CGPoint(x: r.minX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - rr))
        p.addQuadCurve(to: CGPoint(x: r.maxX - rr, y: r.maxY), control: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX + rr, y: r.maxY))
        p.addQuadCurve(to: CGPoint(x: r.minX, y: r.maxY - rr), control: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

struct Island: View {
    @ObservedObject var hive: Hive
    let notch: CGSize
    static let openSize = CGSize(width: 560, height: 470)

    var restingWidth: CGFloat { notch.width + 2 * 64 }
    var body: some View {
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                IslandShape(radius: hive.open ? 24 : 12).fill(Color.black)
                if hive.open { expanded.transition(.opacity) } else { resting }
            }
            .frame(width: hive.open ? Self.openSize.width : restingWidth, height: hive.open ? Self.openSize.height : notch.height)
            .animation(.spring(response: 0.32, dampingFraction: 0.82), value: hive.open)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .preferredColorScheme(.dark)
    }

    // The notch with wings: faces left of it, the count right of it.
    var resting: some View {
        HStack(spacing: 0) {
            HStack(spacing: -6) {
                ForEach(hive.running.prefix(3)) { a in
                    Face(face: a.face, name: a.name, role: a.role, size: min(22, notch.height - 8)).overlay(Circle().stroke(Color.black, lineWidth: 1.5))
                }
            }
            .frame(width: 64, alignment: .center)
            Spacer().frame(width: notch.width)
            Group {
                if !hive.inbox.isEmpty {
                    HStack(spacing: 4) {
                        Circle().fill(Look.needs).frame(width: 7, height: 7)
                        Text("\(hive.inbox.count)").font(.system(size: 12, weight: .bold)).foregroundColor(Look.needs)
                    }
                } else {
                    Text("\(hive.running.count)").font(.system(size: 12, weight: .semibold)).foregroundColor(Look.mutedFg)
                }
            }
            .frame(width: 64, alignment: .center)
        }
        .frame(height: notch.height)
    }

    var expanded: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Header, below the notch.
            HStack(spacing: 8) {
                if let a = hive.chatAgent {
                    Button { hive.chatWith = nil } label: { Image(systemName: "chevron.left").font(.system(size: 12, weight: .semibold)) }
                        .buttonStyle(.plain).foregroundColor(Look.mutedFg)
                    Face(face: a.face, name: a.name, role: a.role, size: 26)
                    Text(a.name).font(.system(size: 14, weight: .semibold)).foregroundColor(a.color)
                    Text(a.label).font(.system(size: 12, design: .monospaced)).foregroundColor(Look.mutedFg)
                    Text(a.running ? a.job : "\(a.job) · not running").font(.system(size: 11)).foregroundColor(a.running ? Look.passive : Look.needs)
                } else {
                    Text("Hive").font(.system(size: 15, weight: .semibold)).foregroundColor(Look.fg)
                    Text(hive.inbox.isEmpty ? "\(hive.running.count) running" : "\(hive.inbox.count) waiting on you")
                        .font(.system(size: 12)).foregroundColor(hive.inbox.isEmpty ? Look.mutedFg : Look.needs)
                }
                Spacer()
                Button(action: hive.openHive) {
                    HStack(spacing: 4) {
                        Image(systemName: "square.grid.2x2").font(.system(size: 11, weight: .semibold))
                        Text("Open Hive").font(.system(size: 11, weight: .semibold))
                    }
                    .padding(.horizontal, 10).frame(height: 24).background(Capsule().fill(Look.gold)).foregroundColor(Look.goldFg)
                }
                .buttonStyle(.plain)
            }
            .padding(.top, notch.height + 6)
            if let n = hive.note { Text(n).font(.system(size: 11)).foregroundColor(Look.needs) }
            if hive.chatAgent != nil { chat } else { overview }
        }
        .padding(.horizontal, 16).padding(.bottom, 14)
    }

    // Needs you, then the agents.
    var overview: some View {
        VStack(alignment: .leading, spacing: 10) {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if hive.inbox.isEmpty {
                        Text("Nothing needs you.").font(.system(size: 13)).foregroundColor(Look.passive).padding(.vertical, 6)
                    }
                    ForEach(hive.inbox) { ask in askCard(ask) }
                }
            }
            .frame(maxHeight: .infinity)
            Text("AGENTS").font(.system(size: 10, weight: .semibold)).foregroundColor(Look.passive)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(hive.running) { a in
                        Button { hive.openChat(a) } label: {
                            HStack(spacing: 6) {
                                Face(face: a.face, name: a.name, role: a.role, size: 24)
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(a.name).font(.system(size: 12, weight: .medium)).foregroundColor(a.color).lineLimit(1)
                                    Text(a.label).font(.system(size: 10, design: .monospaced)).foregroundColor(Look.passive)
                                }
                            }
                            .padding(.horizontal, 8).padding(.vertical, 5).background(RoundedRectangle(cornerRadius: 8).fill(Look.raised))
                        }
                        .buttonStyle(.plain)
                    }
                    let off = hive.agents.filter { !$0.running }
                    if !off.isEmpty {
                        Menu {
                            ForEach(off) { a in Button("Reopen \(a.name) · \(a.label)") { hive.reopen(a) } }
                        } label: { Text("+\(off.count) off").font(.system(size: 11)).foregroundColor(Look.mutedFg) }
                        .menuStyle(.borderlessButton).fixedSize()
                    }
                }
            }
        }
    }

    func askCard(_ ask: Ask) -> some View {
        let busy = hive.busy.contains(ask.key)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Face(face: ask.face, name: ask.name, role: ask.role, size: 20)
                Text(ask.name).font(.system(size: 12, weight: .semibold)).foregroundColor(ask.color)
                Text(ask.kind == "hive" ? ask.title.components(separatedBy: ":").first ?? "" : ask.id)
                    .font(.system(size: 11, design: .monospaced)).foregroundColor(Look.mutedFg).lineLimit(1)
                Spacer()
                if ask.from != nil {
                    Button { hive.openChat(addr: ask.from) } label: { Text("Chat").font(.system(size: 11, weight: .medium)) }
                        .buttonStyle(.plain).foregroundColor(Look.mutedFg)
                }
            }
            Text(ask.text).font(.system(size: 12)).foregroundColor(Look.fg).lineLimit(5).fixedSize(horizontal: false, vertical: true)
            if let d = ask.detail {
                Text(d).font(.system(size: 11, design: .monospaced)).foregroundColor(Look.mutedFg).lineLimit(3)
                    .padding(6).background(RoundedRectangle(cornerRadius: 6).fill(Look.muted))
            }
            HStack(spacing: 6) {
                if ask.kind == "permission" {
                    pill("Allow once", primary: true, disabled: busy || !ask.running) { hive.answer(ask, "allow") }
                    pill("Deny", primary: false, disabled: busy || !ask.running) { hive.answer(ask, "deny") }
                } else if ask.options.isEmpty {
                    pill("Reply in chat", primary: true, disabled: ask.from == nil) { hive.openChat(addr: ask.from) }
                } else {
                    ForEach(Array(ask.options.prefix(3).enumerated()), id: \.offset) { i, o in
                        pill(o, primary: i == 0, disabled: busy) { hive.answer(ask, o) }
                    }
                }
            }
        }
        .padding(10).background(RoundedRectangle(cornerRadius: 10).fill(Look.card))
        .overlay(alignment: .leading) { RoundedRectangle(cornerRadius: 2).fill(ask.kind == "permission" ? Look.review : ask.color).frame(width: 3).padding(.vertical, 8) }
    }

    func pill(_ text: String, primary: Bool, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).font(.system(size: 11, weight: .semibold)).lineLimit(1)
                .padding(.horizontal, 10).frame(height: 24)
                .background(Capsule().fill(primary ? Look.fg : Look.muted)).foregroundColor(primary ? Color.black : Look.fg)
        }
        .buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.45 : 1)
    }

    var chat: some View {
        VStack(spacing: 8) {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 9) {
                        if hive.lines.isEmpty {
                            Text(hive.chatAgent?.transcript == nil ? "No saved conversation for this agent yet." : "Loading…")
                                .font(.system(size: 12)).foregroundColor(Look.passive)
                        }
                        ForEach(hive.lines) { l in line(l).id(l.id) }
                    }
                    .padding(.vertical, 4)
                }
                .onChange(of: hive.lines) { _, l in if let last = l.last { proxy.scrollTo(last.id, anchor: .bottom) } }
            }
            if let a = hive.chatAgent, !a.running {
                pill(hive.busy.contains(a.key) ? "Reopening…" : "Reopen \(a.name)", primary: true, disabled: hive.busy.contains(a.key)) { hive.reopen(a) }
            } else {
                HStack(spacing: 8) {
                    TextField("Reply", text: $hive.draft, axis: .vertical).textFieldStyle(.plain).font(.system(size: 13)).lineLimit(1...4)
                        .onSubmit(hive.send)
                    Button(action: hive.send) { Image(systemName: "arrow.up").font(.system(size: 11, weight: .bold)) }
                        .buttonStyle(.plain).frame(width: 24, height: 24)
                        .background(Circle().fill(hive.draft.isEmpty ? Look.muted : Look.fg)).foregroundColor(hive.draft.isEmpty ? Look.passive : .black)
                }
                .padding(9).background(RoundedRectangle(cornerRadius: 10).fill(Look.card))
            }
        }
    }

    @ViewBuilder func line(_ l: Line) -> some View {
        switch l.kind {
        case .tool:
            Text(l.text).font(.system(size: 10, design: .monospaced)).foregroundColor(Look.passive).lineLimit(1)
        case .you:
            HStack { Spacer(minLength: 50)
                Text(l.text).font(.system(size: 12)).foregroundColor(Look.fg).textSelection(.enabled)
                    .padding(.horizontal, 9).padding(.vertical, 6).background(RoundedRectangle(cornerRadius: 10).fill(Look.muted)) }
        case .bot:
            Text((try? AttributedString(markdown: l.text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(l.text))
                .font(.system(size: 12)).foregroundColor(Look.fg).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// ── Window ───────────────────────────────────────────────────────────────────

final class IslandPanel: NSPanel {
    override var canBecomeKey: Bool { true }   // the reply field needs the keyboard
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let hive = Hive()
    var panel: IslandPanel!
    var notch = CGSize(width: 200, height: 32)
    var screen: NSScreen!
    var closeTask: Task<Void, Never>?

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        place()
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in self.place() }
        }
        // The window takes the mouse only over the island; hovering it opens it, leaving closes it.
        NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged]) { _ in Task { @MainActor in self.track() } }
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged]) { e in Task { @MainActor in self.track() }; return e }
        hive.start()
    }

    /// The notch screen (or the main one), and the notch's size there.
    func place() {
        screen = NSScreen.screens.first { $0.safeAreaInsets.top > 0 } ?? NSScreen.main ?? NSScreen.screens[0]
        let f = screen.frame
        if screen.safeAreaInsets.top > 0, let l = screen.auxiliaryTopLeftArea, let r = screen.auxiliaryTopRightArea {
            notch = CGSize(width: f.width - l.width - r.width, height: screen.safeAreaInsets.top)
        } else {
            notch = CGSize(width: 180, height: max(24, f.maxY - screen.visibleFrame.maxY))   // no notch: a small island at the top
        }
        let size = CGSize(width: Island.openSize.width + 40, height: Island.openSize.height + 20)
        if panel == nil {
            panel = IslandPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = false
            panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.mainMenuWindow)) + 3)
            panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
            panel.ignoresMouseEvents = true
            panel.hidesOnDeactivate = false
        }
        panel.contentView = NSHostingView(rootView: Island(hive: hive, notch: notch))
        panel.setFrame(NSRect(x: f.midX - size.width / 2, y: f.maxY - size.height, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless()
    }

    /// The island's rect on screen right now (resting: the notch and its wings; open: the card).
    func islandRect() -> NSRect {
        let f = screen.frame
        let s = hive.open ? Island.openSize : CGSize(width: notch.width + 128, height: notch.height)
        return NSRect(x: f.midX - s.width / 2, y: f.maxY - s.height, width: s.width, height: s.height)
    }

    func track() {
        let m = NSEvent.mouseLocation
        let inside = islandRect().insetBy(dx: -6, dy: -6).contains(m)
        if panel.ignoresMouseEvents == inside { panel.ignoresMouseEvents = !inside }
        if inside {
            closeTask?.cancel(); closeTask = nil
            if !hive.open {
                hive.open = true
                hive.refresh()
            }
        } else if hive.open, closeTask == nil {
            // A short grace period, so a quick wobble outside doesn't slam it shut; typing keeps it open.
            closeTask = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 450_000_000)
                guard !Task.isCancelled else { return }
                if !self.islandRect().insetBy(dx: -6, dy: -6).contains(NSEvent.mouseLocation) && self.hive.draft.isEmpty {
                    self.hive.open = false
                    self.panel.ignoresMouseEvents = true
                }
                self.closeTask = nil
            }
        }
        if inside && hive.chatWith != nil && !panel.isKeyWindow { panel.makeKey() }
    }
}

@main
struct HiveNotch {
    @MainActor static func main() {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--dump"), i + 1 < args.count {   // test: print a transcript as the chat shows it
            for l in readTranscript(args[i + 1], limit: 20) { print("[\(l.kind)] \(l.text.prefix(120))") }
            return
        }
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.run()
    }
}
