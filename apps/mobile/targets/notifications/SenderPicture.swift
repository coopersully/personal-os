import Intents
import UIKit

/// A sender's picture as Mail shows it in the app: their company's icon, or their initial.
enum SenderPicture {
  private static let size = CGSize(width: 192, height: 192)
  /// Mail, Tasks, information, success and warning from @personal-os/design-tokens, light theme.
  private static let colors: [UIColor] = [
    UIColor(red: 0xd4 / 255, green: 0x00 / 255, blue: 0x5a / 255, alpha: 1),
    UIColor(red: 0x79 / 255, green: 0x28 / 255, blue: 0xff / 255, alpha: 1),
    UIColor(red: 0x23 / 255, green: 0x5e / 255, blue: 0xc5 / 255, alpha: 1),
    UIColor(red: 0x23 / 255, green: 0x78 / 255, blue: 0x4f / 255, alpha: 1),
    UIColor(red: 0x89 / 255, green: 0x50 / 255, blue: 0x1b / 255, alpha: 1),
  ]

  static func image(for sender: AlertSender) async -> INImage? {
    let picture: UIImage?
    if let icon = await companyIcon(sender.icon) {
      picture = draw(icon)
    } else {
      picture = initial(of: sender)
    }
    return picture?.pngData().map(INImage.init(imageData:))
  }

  /// iOS gives the extension about 30 seconds, so a slow icon gives way to the initial.
  private static func companyIcon(_ raw: String?) async -> UIImage? {
    guard let url = raw.flatMap(URL.init(string:)), url.scheme == "https",
      url.host == "icons.duckduckgo.com"
    else { return nil }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpCookieStorage = nil
    configuration.timeoutIntervalForRequest = 4
    configuration.timeoutIntervalForResource = 6
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    guard let (data, response) = try? await session.data(from: url),
      (response as? HTTPURLResponse)?.statusCode == 200, data.count <= 512 * 1024,
      let icon = UIImage(data: data), icon.size.width * icon.scale >= 32
    else { return nil }
    return icon
  }

  /// iOS crops the picture to a circle, so an icon sits inside it on white.
  private static func draw(_ icon: UIImage) -> UIImage {
    UIGraphicsImageRenderer(size: size).image { context in
      UIColor.white.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      let room = size.width * 0.62
      let scale = room / max(icon.size.width, icon.size.height)
      let fitted = CGSize(width: icon.size.width * scale, height: icon.size.height * scale)
      icon.draw(
        in: CGRect(
          x: (size.width - fitted.width) / 2, y: (size.height - fitted.height) / 2,
          width: fitted.width, height: fitted.height))
    }
  }

  private static func initial(of sender: AlertSender) -> UIImage? {
    guard let initial = sender.initial else { return nil }
    return UIGraphicsImageRenderer(size: size).image { context in
      sender.color(from: colors).setFill()
      context.fill(CGRect(origin: .zero, size: size))
      let text = NSAttributedString(
        string: initial,
        attributes: [
          .font: UIFont.systemFont(ofSize: size.width * 0.45, weight: .semibold),
          .foregroundColor: UIColor.white,
        ])
      let box = text.size()
      text.draw(at: CGPoint(x: (size.width - box.width) / 2, y: (size.height - box.height) / 2))
    }
  }
}
