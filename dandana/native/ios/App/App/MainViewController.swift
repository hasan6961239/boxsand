import UIKit
import WebKit
import Capacitor

/// The web view that hosts دندنة, with the app's own native plugins attached.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        DandanaAudioPlugin.shared.eventListeners?.removeAllObjects() // of a page that is gone
        bridge?.registerPluginInstance(DandanaAudioPlugin.shared)
        bridge?.registerPluginInstance(DandanaFilesPlugin())
        bridge?.registerPluginInstance(DandanaWebPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let bg = UIColor(red: 12 / 255, green: 10 / 255, blue: 16 / 255, alpha: 1)
        view.backgroundColor = bg
        webView?.isOpaque = false
        webView?.backgroundColor = bg
        webView?.scrollView.backgroundColor = bg
        webView?.scrollView.bounces = false
        webView?.allowsBackForwardNavigationGestures = false
        if #available(iOS 16.4, *) { webView?.isInspectable = true }
    }
}
