import AuthenticationServices
import Foundation
import Tauri
import UIKit
import WebKit

private struct SubscribeEventsArgs: Decodable {
  let channel: Channel
}

private struct OpenSessionArgs: Decodable {
  let providerId: String
  let providerName: String
  let uuid: String
  let alias: String
  let autoAlias: Bool
  let entryUrl: String
  let allowedHosts: [String]
  let proxyUrl: String?
  let timezone: String?
  let timezoneInitScript: String?
  let switchSeq: UInt64
  let viewInstanceId: UInt64
  let isColdStart: Bool
}

private struct UpdateTitleArgs: Decodable {
  let switchSeq: UInt64
  let title: String
}

private struct CloseSessionArgs: Decodable {
  let switchSeq: UInt64
}

private struct DeleteProfileArgs: Decodable {
  let uuid: String
}

private struct CopyProfileCookieArgs: Decodable {
  let uuid: String
  let url: String
  let text: String?
}

private struct MobileCookieSpecArg: Decodable {
  let name: String
  let value: String
  let domain: String
  let path: String
  let secure: Bool
  let httpOnly: Bool
  let sameSite: String?
  let maxAgeSecs: Int64?
}

private struct ImportProfileCookiesArgs: Decodable {
  let uuid: String
  let url: String
  let cookies: [String]
  let cookieSpecs: [MobileCookieSpecArg]?
}

private struct ExportProfileCookiesArgs: Decodable {
  let uuid: String
  let allowedHosts: [String]
  let urls: [String]?
}

private struct ExportedCookieItem: Encodable {
  let name: String
  let value: String
  let domain: String
  let path: String
  let secure: Bool
  let httpOnly: Bool
  let sameSite: String?
  let maxAgeSecs: Int64?
}

private struct ExportProfileCookiesResult: Encodable {
  let cookies: [ExportedCookieItem]
}

private struct OpenExternalUrlArgs: Decodable {
  let url: String
}

private struct AuthenticateWebSessionArgs: Decodable {
  let url: String
  let callbackScheme: String
  let ephemeral: Bool?
}

private struct AuthenticateWebSessionResult: Encodable {
  let callbackUrl: String
}

private struct FetchTextArgs: Decodable {
  let url: String
  let userAgent: String
  let accept: String?
}

private struct HttpRequestArgs: Decodable {
  let method: String
  let url: String
  let headers: [String: String]?
  let body: String?
}

private struct CapabilitiesResult: Encodable {
  let multiProfileSupported: Bool
  let profileNames: [String]
}

private struct FetchTextResult: Encodable {
  let status: UInt16
  let body: String
}

private struct ScanQrCodeResult: Encodable {
  let content: String
  let cancelled: Bool
}

@_cdecl("init_plugin_account_session")
func initPlugin() -> Plugin {
  return AccountSessionPlugin()
}

public class AccountSessionPlugin: Plugin {
  @objc public func subscribeEvents(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(SubscribeEventsArgs.self)
      AccountSessionCoordinator.shared.setEventChannel(args.channel)
      invoke.resolve()
    } catch {
      invoke.reject("Failed to subscribe to the event channel: \(error.localizedDescription)")
    }
  }

  @objc public func checkCapabilities(_ invoke: Invoke) {
    DispatchQueue.main.async {
      if #available(iOS 17.0, *) {
        WKWebsiteDataStore.fetchAllDataStoreIdentifiers { uuids in
          let names = uuids.map { $0.uuidString.lowercased() }
          invoke.resolve(CapabilitiesResult(multiProfileSupported: true, profileNames: names))
        }
      } else {
        invoke.resolve(CapabilitiesResult(multiProfileSupported: false, profileNames: []))
      }
    }
  }

  @objc public func openAccountSession(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(OpenSessionArgs.self)
      let spec = MobileAccountSessionSpec(
        providerId: args.providerId,
        providerName: args.providerName,
        uuid: args.uuid.lowercased(),
        alias: args.alias,
        autoAlias: args.autoAlias,
        entryUrl: args.entryUrl,
        allowedHosts: args.allowedHosts,
        proxyUrl: args.proxyUrl,
        timezone: args.timezone,
        timezoneInitScript: args.timezoneInitScript,
        switchSeq: args.switchSeq,
        viewInstanceId: args.viewInstanceId,
        isColdStart: args.isColdStart
      )
      guard #available(iOS 17.0, *) else {
        invoke.reject("Multi-account isolation requires iOS 17.0 or later")
        return
      }
      guard let parsedUuid = UUID(uuidString: spec.uuid) else {
        invoke.reject("Invalid account profile UUID")
        return
      }

      DispatchQueue.main.async {
        let proceedOpen = {
          let existing = AccountSessionCoordinator.shared.beginSession(spec)
          guard AccountSessionCoordinator.shared.isCurrent(spec.switchSeq, spec.viewInstanceId) else {
            invoke.reject("The session switch request has expired")
            return
          }
          if let vc = existing, vc.presentingViewController != nil || vc.view.window != nil {
            vc.bindSessionSpec(spec)
            invoke.resolve()
            return
          }
          guard let hostVC = self.resolvePresenterViewController() else {
            invoke.reject("Unable to obtain the iOS root view controller")
            return
          }
          let vc = AccountWebViewController(initialSpec: spec)
          vc.modalPresentationStyle = .fullScreen
          AccountSessionCoordinator.shared.attachController(vc)
          hostVC.present(vc, animated: true) {
            invoke.resolve()
          }
        }

        if spec.isColdStart {
          WKWebsiteDataStore.fetchAllDataStoreIdentifiers { uuids in
            let found = uuids.contains { $0 == parsedUuid }
            if !found {
              invoke.reject("The committed account profile does not exist")
              return
            }
            proceedOpen()
          }
        } else {
          proceedOpen()
        }
      }
    } catch {
      invoke.reject("Failed to parse session parameters: \(error.localizedDescription)")
    }
  }

  @objc public func updateAccountTitle(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(UpdateTitleArgs.self)
      DispatchQueue.main.async {
        AccountSessionCoordinator.shared.markCommittedAndReveal(args.switchSeq, title: args.title)
        invoke.resolve()
      }
    } catch {
      invoke.reject("Invalid title update parameters")
    }
  }

  @objc public func closeActiveSession(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(CloseSessionArgs.self)
      DispatchQueue.main.async {
        let controller = AccountSessionCoordinator.shared.invalidateAndClose(args.switchSeq)
        controller?.closeFromManager()
        invoke.resolve()
      }
    } catch {
      invoke.reject("Invalid session close parameters")
    }
  }

  @objc public func deleteProfile(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(DeleteProfileArgs.self)
      let normUuid = args.uuid.lowercased()
      guard #available(iOS 17.0, *) else {
        invoke.resolve()
        return
      }
      guard let parsedUuid = UUID(uuidString: normUuid) else {
        invoke.reject("Invalid account profile UUID")
        return
      }
      DispatchQueue.main.async {
        if AccountSessionCoordinator.shared.isUuidActive(normUuid) {
          invoke.reject("The target profile view has not been destroyed")
          return
        }
        WKWebsiteDataStore.fetchAllDataStoreIdentifiers { uuids in
          guard uuids.contains(parsedUuid) else {
            invoke.resolve()
            return
          }
          WKWebsiteDataStore.remove(forIdentifier: parsedUuid) { err in
            if let err = err {
              invoke.reject("Failed to delete the isolated iOS profile: \(err.localizedDescription)")
            } else {
              invoke.resolve()
            }
          }
        }
      }
    } catch {
      invoke.reject("Invalid profile deletion parameters")
    }
  }

  @objc public func copyProfileCookie(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(CopyProfileCookieArgs.self)
      if let text = args.text, !text.isEmpty {
        DispatchQueue.main.async {
          UIPasteboard.general.setItems(
            [["public.utf8-plain-text": text]],
            options: [.localOnly: true]
          )
          invoke.resolve()
        }
        return
      }
      guard #available(iOS 17.0, *) else {
        invoke.reject("Cookie isolation requires iOS 17.0 or later")
        return
      }
      guard let parsedUuid = UUID(uuidString: args.uuid),
            let entryUrl = URL(string: args.url),
            let entryHost = entryUrl.host?.lowercased() else {
        invoke.reject("Invalid account profile identifier or entry URL")
        return
      }

      DispatchQueue.main.async {
        let store = WKWebsiteDataStore(forIdentifier: parsedUuid)
        store.httpCookieStore.getAllCookies { cookies in
          let now = Date()
          var pairs: [String] = []
          for cookie in cookies {
            if let exp = cookie.expiresDate, exp <= now {
              continue
            }
            let domain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased()
            if domain.isEmpty || entryHost == domain || entryHost.hasSuffix("." + domain) {
              pairs.append("\(cookie.name)=\(cookie.value)")
            }
          }
          if pairs.isEmpty {
            invoke.reject("No cookies are available to copy for this account. Please sign in first.")
            return
          }
          let header = pairs.joined(separator: "; ")
          UIPasteboard.general.setItems(
            [["public.utf8-plain-text": header]],
            options: [.localOnly: true]
          )
          invoke.resolve()
        }
      }
    } catch {
      invoke.reject("Failed to copy cookies: \(error.localizedDescription)")
    }
  }

  @objc public func importProfileCookies(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(ImportProfileCookiesArgs.self)
      guard #available(iOS 17.0, *) else {
        invoke.reject("Importing cookies requires iOS 17.0 or later")
        return
      }
      guard let parsedUuid = UUID(uuidString: args.uuid),
            let defaultUrl = URL(string: args.url) else {
        invoke.reject("Invalid account profile identifier or service URL")
        return
      }

      DispatchQueue.main.async {
        let store = WKWebsiteDataStore(forIdentifier: parsedUuid)
        var parsedCookies: [HTTPCookie] = []
        var replaceConflicts: [(String, String)] = []
        if let specs = args.cookieSpecs, !specs.isEmpty {
          for spec in specs {
            let name = spec.name.trimmingCharacters(in: .whitespacesAndNewlines)
            if name.isEmpty { continue }
            let path = spec.path.isEmpty ? "/" : spec.path
            let domain = spec.domain.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if domain.isEmpty { continue }
            if domain.hasPrefix(".") {
              replaceConflicts.append((name, String(domain.dropFirst())))
            } else {
              replaceConflicts.append((name, "." + domain))
            }
            let ttl = min(max(spec.maxAgeSecs ?? 604800, 60), 365 * 86400)
            var props: [HTTPCookiePropertyKey: Any] = [
              .name: name,
              .value: spec.value,
              .path: path,
              .domain: domain,
              .expires: Date(timeIntervalSinceNow: TimeInterval(ttl)),
            ]
            if spec.secure {
              props[.secure] = "TRUE"
            }
            if spec.httpOnly {
              props[HTTPCookiePropertyKey("HttpOnly")] = "TRUE"
            }
            if let ss = spec.sameSite?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
              if ss == "lax" {
                props[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteLax
              } else if ss == "strict" {
                props[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteStrict
              }
            }
            if let ck = HTTPCookie(properties: props) {
              parsedCookies.append(ck)
            }
          }
        } else {
          for header in args.cookies {
            let trimmed = header.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            let targetUrl = Self.resolveTargetUrl(fromSetCookieHeader: trimmed, fallback: defaultUrl)
            let list = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": trimmed], for: targetUrl)
            parsedCookies.append(contentsOf: list)
          }
        }
        if parsedCookies.isEmpty {
          invoke.reject("No cookies were generated for the iOS container. Check the pasted format.")
          return
        }

        store.httpCookieStore.getAllCookies { existing in
          let deleteGroup = DispatchGroup()
          for old in existing {
            let oldName = old.name
            let oldDom = old.domain.lowercased()
            if replaceConflicts.contains(where: { $0.0 == oldName && $0.1 == oldDom }) {
              deleteGroup.enter()
              store.httpCookieStore.delete(old) {
                deleteGroup.leave()
              }
            }
          }
          deleteGroup.notify(queue: .main) {
            let setGroup = DispatchGroup()
            for cookie in parsedCookies {
              setGroup.enter()
              store.httpCookieStore.setCookie(cookie) {
                setGroup.leave()
              }
            }
            setGroup.notify(queue: .main) {
              store.httpCookieStore.getAllCookies { _ in
                _ = store
                invoke.resolve()
              }
            }
          }
        }
      }
    } catch {
      invoke.reject("Failed to import cookies: \(error.localizedDescription)")
    }
  }

  @objc public func exportProfileCookies(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(ExportProfileCookiesArgs.self)
      guard #available(iOS 17.0, *) else {
        invoke.reject("Exporting cookies requires iOS 17.0 or later")
        return
      }
      guard let parsedUuid = UUID(uuidString: args.uuid) else {
        invoke.reject("Invalid account profile identifier")
        return
      }
      let allowed = args.allowedHosts.map { $0.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() }.filter { !$0.isEmpty }
      DispatchQueue.main.async {
        let store = WKWebsiteDataStore(forIdentifier: parsedUuid)
        store.httpCookieStore.getAllCookies { cookies in
          let now = Date()
          var items: [ExportedCookieItem] = []
          for cookie in cookies {
            if let exp = cookie.expiresDate, exp <= now {
              continue
            }
            let rawDomain = cookie.domain.lowercased()
            let normDomain = rawDomain.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            if normDomain.isEmpty { continue }
            let matched = allowed.isEmpty || allowed.contains { ah in
              normDomain == ah || normDomain.hasSuffix("." + ah) || ah.hasSuffix("." + normDomain)
            }
            if !matched { continue }
            var maxAge: Int64? = nil
            if let exp = cookie.expiresDate {
              let secs = Int64(exp.timeIntervalSince(now))
              if secs > 0 {
                maxAge = min(secs, 365 * 86400)
              }
            }
            var sameSite: String? = nil
            if let ss = cookie.sameSitePolicy?.rawValue.lowercased() {
              if ss == "lax" || ss == "strict" {
                sameSite = ss
              }
            }
            items.append(ExportedCookieItem(
              name: cookie.name,
              value: cookie.value,
              domain: rawDomain.hasPrefix(".") ? rawDomain : normDomain,
              path: cookie.path.isEmpty ? "/" : cookie.path,
              secure: cookie.isSecure,
              httpOnly: cookie.isHTTPOnly,
              sameSite: sameSite,
              maxAgeSecs: maxAge
            ))
          }
          invoke.resolve(ExportProfileCookiesResult(cookies: items))
        }
      }
    } catch {
      invoke.reject("Failed to export cookies: \(error.localizedDescription)")
    }
  }

  @objc public func openExternalUrl(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(OpenExternalUrlArgs.self)
      guard let url = URL(string: args.url),
            let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https" else {
        invoke.reject("Only external HTTP/HTTPS links can be opened")
        return
      }
      DispatchQueue.main.async {
        UIApplication.shared.open(url, options: [:]) { ok in
          if ok {
            invoke.resolve()
          } else {
            invoke.reject("Unable to open the link in Safari")
          }
        }
      }
    } catch {
      invoke.reject("Invalid external URL parameters")
    }
  }

  private var activeAuthSession: ASWebAuthenticationSession?
  private var activeAuthAnchor: IosWebAuthPresentationAnchor?

  @objc public func authenticateWebSession(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(AuthenticateWebSessionArgs.self)
      guard let url = URL(string: args.url), url.scheme?.lowercased() == "https" else {
        invoke.reject("Invalid authentication URL")
        return
      }
      let scheme = args.callbackScheme.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !scheme.isEmpty else {
        invoke.reject("Invalid callback scheme")
        return
      }
      DispatchQueue.main.async { [weak self] in
        guard let self = self else {
          invoke.reject("The plugin is no longer available")
          return
        }
        let anchorWindow = UIApplication.shared.connectedScenes
          .compactMap { $0 as? UIWindowScene }
          .flatMap { $0.windows }
          .first { $0.isKeyWindow }
          ?? UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first
        let anchor = IosWebAuthPresentationAnchor(window: anchorWindow)
        let session = ASWebAuthenticationSession(
          url: url,
          callbackURLScheme: scheme
        ) { [weak self] callbackURL, error in
          DispatchQueue.main.async {
            self?.activeAuthSession = nil
            self?.activeAuthAnchor = nil
          }
          if let callbackURL = callbackURL {
            invoke.resolve(AuthenticateWebSessionResult(callbackUrl: callbackURL.absoluteString))
            return
          }
          if let nsErr = error as NSError?,
             nsErr.domain == ASWebAuthenticationSessionErrorDomain,
             nsErr.code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
            invoke.reject("Cue system browser sign-in was canceled")
            return
          }
          invoke.reject("System browser sign-in failed: \(error?.localizedDescription ?? "Unknown error")")
        }
        session.presentationContextProvider = anchor
        session.prefersEphemeralWebBrowserSession = args.ephemeral ?? true
        self.activeAuthAnchor = anchor
        self.activeAuthSession = session
        if !session.start() {
          self.activeAuthSession = nil
          self.activeAuthAnchor = nil
          invoke.reject("Unable to open the iOS system sign-in window")
        }
      }
    } catch {
      invoke.reject("Failed to parse system authentication parameters")
    }
  }

  @objc public func fetchText(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(FetchTextArgs.self)
      guard let url = URL(string: args.url),
            url.scheme?.lowercased() == "https" else {
        invoke.reject("Only HTTPS update URLs are allowed")
        return
      }
      var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
      if !args.userAgent.isEmpty {
        req.setValue(args.userAgent, forHTTPHeaderField: "User-Agent")
      }
      if let accept = args.accept, !accept.isEmpty {
        req.setValue(accept, forHTTPHeaderField: "Accept")
      }

      let delegate = HttpsOnlyRedirectDelegate()
      let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
      let task = session.dataTask(with: req) { data, response, err in
        session.finishTasksAndInvalidate()
        if let err = err {
          invoke.reject("Network request failed: \(err.localizedDescription)")
          return
        }
        guard let httpResp = response as? HTTPURLResponse,
              httpResp.url?.scheme?.lowercased() == "https" else {
          invoke.reject("The update response redirected to a non-HTTPS URL")
          return
        }
        let payload = data ?? Data()
        if payload.count > 2 * 1024 * 1024 {
          invoke.reject("Response content is too large")
          return
        }
        let body = String(data: payload, encoding: .utf8) ?? ""
        invoke.resolve(FetchTextResult(status: UInt16(httpResp.statusCode), body: body))
      }
      task.resume()
    } catch {
      invoke.reject("Failed to parse network request parameters")
    }
  }

  @objc public func httpRequest(_ invoke: Invoke) {
    do {
      let args = try invoke.parseArgs(HttpRequestArgs.self)
      let method = args.method.uppercased()
      let allowedMethods: Set<String> = ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "MKCOL", "PROPFIND"]
      guard allowedMethods.contains(method) else {
        invoke.reject("Unsupported HTTP method")
        return
      }
      guard let url = URL(string: args.url),
            let scheme = url.scheme?.lowercased() else {
        invoke.reject("Invalid network request URL")
        return
      }
      let allowLocalHttp = scheme == "http" && Self.isPrivateOrLocalHost(url.host ?? "")
      guard scheme == "https" || allowLocalHttp else {
        invoke.reject("Only HTTPS or LAN WebDAV URLs are allowed")
        return
      }
      var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
      req.httpMethod = method
      if let headers = args.headers {
        for (k, v) in headers {
          req.setValue(v, forHTTPHeaderField: k)
        }
      }
      if let body = args.body, method == "POST" || method == "PUT" {
        req.httpBody = body.data(using: .utf8)
      }

      let delegate = NoRedirectDelegate()
      let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
      let task = session.dataTask(with: req) { data, response, err in
        session.finishTasksAndInvalidate()
        if let err = err {
          invoke.reject("Network request failed: \(err.localizedDescription)")
          return
        }
        guard let httpResp = response as? HTTPURLResponse else {
          invoke.reject("Invalid HTTP response")
          return
        }
        if !allowLocalHttp && httpResp.url?.scheme?.lowercased() != "https" {
          invoke.reject("The response redirected to a non-HTTPS URL")
          return
        }
        let payload = data ?? Data()
        if payload.count > 16 * 1024 * 1024 {
          invoke.reject("Response content is too large")
          return
        }
        let body = String(data: payload, encoding: .utf8) ?? ""
        invoke.resolve(FetchTextResult(status: UInt16(httpResp.statusCode), body: body))
      }
      task.resume()
    } catch {
      invoke.reject("Failed to parse network request parameters")
    }
  }

  private static func isPrivateOrLocalHost(_ host: String) -> Bool {
    let lower = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if lower == "localhost" || lower.hasSuffix(".local") || lower == "127.0.0.1" || lower == "::1" || lower == "[::1]" {
      return true
    }
    let parts = lower.split(separator: ".").compactMap { Int($0) }
    guard parts.count == 4, parts.allSatisfy({ (0...255).contains($0) }) else {
      return false
    }
    if parts[0] == 10 || parts[0] == 127 {
      return true
    }
    if parts[0] == 192 && parts[1] == 168 {
      return true
    }
    if parts[0] == 172 && (16...31).contains(parts[1]) {
      return true
    }
    if parts[0] == 169 && parts[1] == 254 {
      return true
    }
    return false
  }

  @objc public func scanQrCode(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, let presenter = self.resolvePresenterViewController() else {
        invoke.reject("Unable to open the QR scanner")
        return
      }
      let vc = QrScannerViewController { content, cancelled, error in
        if let error = error {
          invoke.reject(error)
        } else if cancelled {
          invoke.resolve(ScanQrCodeResult(content: "", cancelled: true))
        } else {
          invoke.resolve(ScanQrCodeResult(content: content ?? "", cancelled: false))
        }
      }
      presenter.present(vc, animated: true)
    }
  }

  private func resolvePresenterViewController() -> UIViewController? {
    var topVC: UIViewController? = manager.viewController
    if topVC == nil {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      topVC = scenes
        .flatMap { $0.windows }
        .first { $0.isKeyWindow }?
        .rootViewController
    }
    while let presented = topVC?.presentedViewController {
      topVC = presented
    }
    return topVC
  }

  private static func resolveTargetUrl(fromSetCookieHeader header: String, fallback: URL) -> URL {
    for part in header.split(separator: ";").dropFirst() {
      let kv = part.trimmingCharacters(in: .whitespacesAndNewlines)
      if kv.lowercased().hasPrefix("domain=") {
        let rawDomain = String(kv.dropFirst("domain=".count))
          .trimmingCharacters(in: CharacterSet(charactersIn: " .\""))
        if !rawDomain.isEmpty, let url = URL(string: "https://\(rawDomain)/") {
          return url
        }
      }
    }
    return fallback
  }
}

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

private final class IosWebAuthPresentationAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
  private weak var window: UIWindow?

  init(window: UIWindow?) {
    self.window = window
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    if let window = window {
      return window
    }
    return UIWindow()
  }
}

private final class HttpsOnlyRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    if request.url?.scheme?.lowercased() == "https" {
      completionHandler(request)
    } else {
      completionHandler(nil)
    }
  }
}
