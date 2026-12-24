import ExpoModulesCore
import QuickLook
import QuickLookThumbnailing
import WebKit

public final class MailPresentationModule: Module {
  private var preview: AttachmentPreview?

  public func definition() -> ModuleDefinition {
    Name("MailPresentation")
    View(MailDocumentView.self) {
      Events("onHeight", "onLink")
      Prop("document") { (view: MailDocumentView, document: String) in
        view.load(document)
      }
    }
    View(MailStatusBlurView.self) {}

    // Shows one downloaded attachment in the iPhone's own viewer, which also shares, saves and
    // prints it. Resolves when the person closes it, so the caller can delete the file.
    AsyncFunction("previewFile") { (file: URL, title: String, promise: Promise) in
      guard self.preview == nil, file.isFileURL,
            let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_PREVIEW_UNAVAILABLE", "The attachment viewer can't open right now.")
        return
      }
      let preview = AttachmentPreview(file: file, title: title) { [weak self] in
        self?.preview = nil
        promise.resolve(nil)
      }
      self.preview = preview
      preview.present(from: presenter)
    }
    .runOnQueue(.main)

    // Draws the first page or the picture of one downloaded attachment, as a PNG data address.
    AsyncFunction("thumbnailFile") { (file: URL, width: Double, promise: Promise) in
      guard file.isFileURL else {
        promise.reject("ERR_THUMBNAIL_UNAVAILABLE", "The attachment can't be drawn.")
        return
      }
      let request = QLThumbnailGenerator.Request(
        fileAt: file,
        size: CGSize(width: width, height: width * 1.4),
        scale: 2,
        representationTypes: .thumbnail
      )
      QLThumbnailGenerator.shared.generateBestRepresentation(for: request) { thumbnail, _ in
        guard let image = thumbnail?.uiImage.pngData() else {
          promise.reject("ERR_THUMBNAIL_UNAVAILABLE", "The attachment can't be drawn.")
          return
        }
        promise.resolve("data:image/png;base64," + image.base64EncodedString())
      }
    }
  }
}

// Quick Look holds its data source and delegate weakly, so the module keeps this until it closes.
private final class AttachmentPreview: NSObject, QLPreviewControllerDataSource,
                                       QLPreviewControllerDelegate {
  private final class Item: NSObject, QLPreviewItem {
    let previewItemURL: URL?
    let previewItemTitle: String?

    init(file: URL, title: String) {
      previewItemURL = file
      previewItemTitle = title
    }
  }

  private let item: Item
  private let closed: () -> Void

  init(file: URL, title: String, closed: @escaping () -> Void) {
    item = Item(file: file, title: title)
    self.closed = closed
  }

  func present(from presenter: UIViewController) {
    let controller = QLPreviewController()
    controller.dataSource = self
    controller.delegate = self
    presenter.present(controller, animated: true)
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

  func previewController(_ controller: QLPreviewController,
                         previewItemAt index: Int) -> QLPreviewItem { item }

  func previewControllerDidDismiss(_ controller: QLPreviewController) { closed() }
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
