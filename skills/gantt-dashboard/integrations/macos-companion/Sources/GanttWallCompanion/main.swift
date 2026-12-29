import AppKit
import WebKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var panel: NSPanel!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private let wallURL = URL(string: "http://127.0.0.1:4317/wall")!

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupStatusItem()
        setupPanel()
        showWall()
    }

    private func setupPanel() {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1180, max(860, screen.width - 80))
        let height = min(760, max(620, screen.height - 80))
        let frame = NSRect(x: screen.maxX - width - 18, y: screen.maxY - height - 8, width: width, height: height)
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary]
        panel.becomesKeyOnlyIfNeeded = true

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        webView = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: configuration)
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")
        webView.layer?.cornerRadius = 18
        webView.layer?.masksToBounds = true
        webView.layer?.backgroundColor = NSColor(calibratedRed: 0.918, green: 0.945, blue: 0.953, alpha: 1).cgColor
        panel.contentView = webView
        webView.load(URLRequest(url: wallURL))
    }

    private func setupStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "tshirt", accessibilityDescription: "进展墙")
        let menu = NSMenu()
        menu.addItem(withTitle: "显示 / 隐藏进展墙", action: #selector(toggleWall), keyEquivalent: "w").target = self
        menu.addItem(withTitle: "重新载入", action: #selector(reloadWall), keyEquivalent: "r").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出", action: #selector(quit), keyEquivalent: "q").target = self
        statusItem.menu = menu
    }

    @objc private func showWall() {
        panel.orderFrontRegardless()
    }

    @objc private func toggleWall() {
        if panel.isVisible { panel.orderOut(nil) } else { showWall() }
    }

    @objc private func reloadWall() {
        webView.load(URLRequest(url: wallURL))
        showWall()
    }

    @objc private func quit() { NSApp.terminate(nil) }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.accessory)
    withExtendedLifetime(delegate) { app.run() }
}
