import ExpoModulesCore
import WebKit

public final class MailPresentationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MailPresentation")
    View(MailDocumentView.self) {
      Events("onHeight", "onLink")
      Prop("document") { (view: MailDocumentView, document: String) in
        view.load(document)
      }
    }
  }
}

// Each body gets an ephemeral browser with no app session, script bridge, or page scripts.
final class MailDocumentView: ExpoView, WKNavigationDelegate {
  let onHeight = EventDispatcher()
  let onLink = EventDispatcher()
  private let browser: WKWebView
  private var observation: NSKeyValueObservation?
  private var document: String?

  required init(appContext: AppContext? = nil) {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.defaultWebpagePreferences.allowsContentJavaScript = false
    browser = WKWebView(frame: .zero, configuration: config)
    super.init(appContext: appContext)
    browser.navigationDelegate = self
    browser.scrollView.isScrollEnabled = false
    browser.scrollView.contentInsetAdjustmentBehavior = .never
    browser.allowsLinkPreview = false
    addSubview(browser)
    observation = browser.scrollView.observe(\.contentSize, options: [.new]) { [weak self] scroll, _ in
      self?.onHeight(["height": ceil(scroll.contentSize.height)])
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    browser.frame = bounds
  }

  func load(_ html: String) {
    guard document != html else { return }
    document = html
    browser.loadHTMLString(html, baseURL: nil)
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if action.navigationType == .linkActivated,
       let url = action.request.url, ["https", "http", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "") {
      onLink(["url": url.absoluteString])
    }
    let localDocument = action.navigationType == .other && action.targetFrame?.isMainFrame == true
      && action.request.url?.absoluteString == "about:blank"
    decisionHandler(localDocument ? .allow : .cancel)
  }
}
