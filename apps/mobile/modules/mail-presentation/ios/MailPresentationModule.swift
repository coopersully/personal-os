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
    View(MailStatusBlurView.self) {}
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

// A UIKit backdrop samples sibling views beneath the overlay, including the scrolling inbox.
final class MailStatusBlurView: ExpoView {
  private let backdrop = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
  private let feather = UIView()
  private let gradient = CAGradientLayer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    gradient.colors = [1.0, 1.0, 0.84, 0.45, 0.12, 0.0].map {
      UIColor.black.withAlphaComponent($0).cgColor
    }
    // Keep the entire measured summary opaque to the blur, then feather its 72-point tail.
    feather.layer.addSublayer(gradient)
    addSubview(backdrop)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    backdrop.frame = bounds
    feather.frame = backdrop.bounds
    gradient.frame = feather.bounds
    let height = max(bounds.height, 1)
    gradient.locations = [0, 72, 57, 38, 18, 0].enumerated().map { index, remaining in
      NSNumber(value: index == 0 ? 0 : Double(max(0, 1 - CGFloat(remaining) / height)))
    }
    backdrop.mask = feather
  }
}
