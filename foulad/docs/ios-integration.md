# iOS integration guide (Swift, Xcode)

Target: iOS 17+, SwiftUI, async/await, no third-party networking library needed.
Optional: [GoogleSignIn-iOS](https://github.com/google/GoogleSignIn-iOS) via Swift Package Manager.

## Xcode setup

1. **Signing & Capabilities:** add *Sign in with Apple* and *Push Notifications* (and
   *Background Modes → Remote notifications* if you want silent refresh).
2. **Bundle ID** (e.g. `com.foulad.os`): send it to us; it goes into `APPLE_AUDIENCES`
   and `APNS_BUNDLE_ID` on the server.
3. **Google:** create an *iOS* OAuth client in Google Cloud, add its reversed client ID as
   a URL scheme, and send us the client ID (goes into `GOOGLE_AUDIENCES`).
4. **Push:** create an APNs **Auth Key (.p8)** in the Apple Developer portal; the server
   needs `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID`.

## Sign in with Apple (with nonce)

```swift
import AuthenticationServices
import CryptoKit

func randomNonce(_ length: Int = 32) -> String {
    let chars = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
    var bytes = [UInt8](repeating: 0, count: length)
    _ = SecRandomCopyBytes(kSecRandomDefault, length, &bytes)
    return String(bytes.map { chars[Int($0) % chars.count] })
}
func sha256(_ s: String) -> String {
    SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
}

// In your view:
@State private var nonce = randomNonce()

SignInWithAppleButton(.signIn) { request in
    request.requestedScopes = [.fullName, .email]
    request.nonce = sha256(nonce)                      // hashed to Apple
} onCompletion: { result in
    guard case .success(let auth) = result,
          let cred = auth.credential as? ASAuthorizationAppleIDCredential,
          let tokenData = cred.identityToken,
          let idToken = String(data: tokenData, encoding: .utf8) else { return }
    let name = [cred.fullName?.givenName, cred.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
    Task {
        try await api.signIn(path: "/auth/apple", body: [
            "identity_token": idToken, "nonce": nonce,   // raw nonce to Sedra
            "full_name": name, "device_name": UIDevice.current.name,
        ])
    }
}
```

## Google Sign-In

```swift
import GoogleSignIn
let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: rootViewController)
guard let idToken = result.user.idToken?.tokenString else { return }
try await api.signIn(path: "/auth/google", body: ["id_token": idToken, "device_name": UIDevice.current.name])
```

## API client with Keychain + refresh

```swift
struct Tokens: Codable { let access_token: String; let refresh_token: String; let expires_in: Int }

actor FouladAPI {
    let base = URL(string: "https://api.sedra.one/sedra/app")!
    private var tokens: Tokens? = Keychain.load()

    func signIn(path: String, body: [String: String]) async throws {
        tokens = try await post(path, body, auth: false)
        Keychain.save(tokens!)
    }

    func request<T: Decodable>(_ method: String, _ path: String, _ body: Encodable? = nil) async throws -> T {
        do { return try await send(method, path, body) }
        catch APIError.unauthorized {
            try await refresh()                  // one retry after rotating tokens
            return try await send(method, path, body)
        }
    }

    private func refresh() async throws {
        guard let rt = tokens?.refresh_token else { throw APIError.signedOut }
        do { tokens = try await post("/auth/refresh", ["refresh_token": rt], auth: false); Keychain.save(tokens!) }
        catch { tokens = nil; Keychain.clear(); throw APIError.signedOut }   // show sign-in
    }
    // send(...) sets "Authorization: Bearer \(tokens!.access_token)", JSON-encodes the body,
    // maps HTTP 401 to APIError.unauthorized and decodes { error: { code, message } } otherwise.
}
```

Store tokens with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. Never log tokens.

## Choosing the experience

```swift
struct Me: Decodable {
    let status: String          // active | application_pending | application_rejected | no_access
    let experience: String      // super_admin | merchant | applicant
    let businesses: [Business]
}
let me: Me = try await api.request("GET", "/me")
switch me.experience {
case "super_admin": SuperAdminHome()
case "merchant":    MerchantHome(businesses: me.businesses)   // vendor seats have business.vendor != nil
default:            me.status == "application_pending" ? WaitingListView() : ApplyToSellView()
}
```

## Running operations

```swift
// Home screen
let briefing: Envelope<Briefing> = try await api.request("POST", "/invoke/reports.daily_briefing",
    ["tenant": business.handle, "input": [:]])

// A write: one UUID per user action, reused if the user retries
let key = UUID().uuidString
try await api.request("POST", "/invoke/inventory.levels.set",
    ["tenant": business.handle, "idempotency_key": key,
     "input": ["variant_id": v.id, "location_id": loc.id, "adjust_by": 5]])

// Sensitive actions return HTTP 202 + approval_id; managers approve in the Approvals tab:
try await api.request("POST", "/approvals/\(id)/decide", ["decision": "approve"])
```

## Push

```swift
UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { ok, _ in
    if ok { DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() } }
}
func application(_ app: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
    let hex = token.map { String(format: "%02x", $0) }.joined()
    #if DEBUG
    let env = "sandbox"
    #else
    let env = "production"
    #endif
    Task { try await api.request("POST", "/push/register", ["token": hex, "environment": env]) }
}
```
Notification payload keys: `type` = `approval` / `application` / `order`, plus `approval_id`,
`application_id` or `order_id` and `tenant_id` for deep links.

## Simulator testing without Apple/Google keys

Debug builds can call `POST /auth/dev { secret, email }` (the secret is in Railway
`FOULAD_DEV_AUTH_SECRET`). Wrap it in `#if DEBUG` and never include it in release builds.
Against a local server any email works and `superadmin@foulad-os.test` is a platform admin.
On production (since 2026-11-29) it accepts only reserved test addresses (`*.test`,
`example.com`, …). Those sessions are never platform admin and see only test businesses.
`superadmin@foulad-os.test` is there the owner of the test businesses (qa-shop, qa-market, …).
Real businesses (Foulad Store, Midad Store, Sedra Marketplace) and Platform Admin are reached
only by signing in with Apple or Google on a real account.
