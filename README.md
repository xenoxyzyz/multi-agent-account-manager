# Account Manager (Multi-Agent Account Manager)

[![LINUX DO](https://img.shields.io/badge/Community-LINUX%20DO-0064e0?style=flat-square)](https://linux.do/)

## Join the Account Manager AI Community

<p>
  <img src="public/community-qr.jpg" alt="Account Manager AI community QR code" width="220" />
</p>

> Feedback · Request new AI platform integrations · Discuss multi-account workflows | Scan with the QQ mobile app to join, or search for group ID **`1134249277`**

A cross-platform AI assistant multi-account isolation and fast-switching tool built with Tauri 2 (macOS / Windows / Android / iOS). The installed app is named **Account Manager**.

## Supported Services and Core Features

| Service | Status | Description |
| --- | --- | --- |
| **Muse · Meta** | Enabled | Isolated sessions, native Noise/Protobuf protocol channel (including rich-media callbacks), email detection, detailed quota and bonus quota synchronization, Space preview |
| **Cue (`cue.im`)** | Enabled | Native RPC + Socket.IO streaming protocol for direct and group chats, Google OAuth login via the system browser without copy-and-paste, daily/bonus credit quota synchronization |
| **X / Twitter** | Enabled | Independent official web sessions in Contacts; native direct messages and group chats are not integrated |
| **Telegram** | Enabled | Independent Telegram Web sessions in Contacts; native message threads and group chats are not integrated |
| **External API / CLI Agent** | Direct and group chats available | OpenAI-compatible APIs support direct and group chats on all platforms; local CLI tools support direct chats and mixed group chats on desktop |

- **Native-grade multi-account isolation**: macOS and iOS (iOS 17+) use independent UUID `WKWebsiteDataStore` instances, Windows uses an independent WebView2 `UserDataFolder`, and Android uses independent WebView `MULTI_PROFILE` instances.
- **Native lightweight direct chat and protocol-connected channels (all platforms)**:
  - **Muse**: Direct conversations and multimedia callbacks over a GraphQL gateway and encrypted `Noise_XX_25519_AESGCM_SHA256` WebSocket + Protobuf protocol; automatically falls back to WebView when restricted or encountering errors.
  - **Cue (`cue.im`)**: Native direct chat, group chat, and credit quota synchronization via `UserService` / `SessionService` RPC and a Socket.IO streaming channel; supports Google OAuth using the system default browser / `ASWebAuthenticationSession`, as well as quick connection via Token / Cookie.
- **Mobile WeChat / QQ-style layout (iOS / Android)**:
- **Mobile contact and message sorting**: Contact service groups support smooth expand/collapse and long-press sorting; accounts within groups can be sorted by long-press, as can account cards on the Messages page.
- **Multi-account group collaboration (all platforms)**:
  - Desktop supports mixing web and protocol members. Mobile (iOS / Android) can participate in group chats through native protocol connections and OpenAI APIs. Supports `@member(channel)` to disambiguate accounts with the same name across channels, and direct display and download of multimedia attachments on protocol channels.
  - Supports three collaboration modes: **Parallel Discussion**, **Review Flow**, and **A2A Handoff**. Supports directed routing with `@member`, `@channel`, and `@everyone`; automatic account selection by channel intelligently uses remaining quota and supports automatic cooldown-based switching after failures.
  - Advanced orchestration includes **Shared Context & Skills**, **Member Role Settings**, **Save This Round’s Conclusions**, **New Topic**, and **Custom Site Selector Adapter Overrides**. Windows WebView2 supports file drag-and-drop and download interception.
- **Cross-device end-to-end encrypted sync (interoperable across all four platforms)**:
  - **Direct LAN transfer via QR code**: Automatically filters proxy TUN / virtual network adapters and identifies the actual physical LAN IP. Uses `AES-256-GCM` end-to-end encryption and shuts down automatically after 3 minutes or at most 3 fetches. iOS / Android support one-tap fetch and merge by scanning with the native camera, without manual copying.
  - **Optional Cloudflare zero-knowledge encrypted relay (disabled by default)**: Can be enabled manually when devices are on different networks or a proxy makes direct LAN connection inconvenient (default endpoint `https://sync.ldjx7.qzz.io`; you can also self-host [`relay-worker/`](relay-worker)). Each transfer generates a random, single-use 256-bit key locally, included only in the QR code / sync string. No user data is collected; the server temporarily stores ciphertext only and cannot decrypt it. Data is destroyed immediately after 3 minutes or when fetched.
  - **WebDAV end-to-end encrypted cloud sync**: Supports standard WebDAV services such as Jianguoyun, Nextcloud, AList / OpenList, and NAS (HTTPS is required on public networks; HTTP is supported on private LANs). Data is encrypted locally with `AES-256-GCM` before upload; the encryption password is neither saved nor uploaded. Supports connection testing and incremental fetch-and-merge.
  - **`.maam` encrypted backup file**: Import and export account settings, proxies, time zones, group chats, and Cookie login states from isolated containers. On-disk merging is incremental and additive only, preserving existing local data.
- **Cookie import login and email detection (all platforms)**:
  - Paste a **JSON array**, **Netscape `cookies.txt`**, or an **HTTP `Cookie:` request header** in the “Add Account” or “Account Settings” dialog to import cookies into that account’s isolated container (supported on macOS / Windows / Android / iOS).
  - Cookies imported during account creation are validated and written before the page opens, taking the account directly to its logged-in state.
  - Automatically extracts the actual email from cookies, page data, and Meta Accounts Center (`accountscenter.meta.com`). If imported cookies do not include `.meta.com` credentials and the email cannot be read, the account is labeled “Logged-in account” and a **“Email not found · Rename manually”** shortcut button is shown below.
- **Keepalive and detection rate controls to prevent rate limits on shared proxies (configurable on desktop)**:
  - Enable **Keep alive only the current account on the same proxy** in **Settings** (enabled by default): accounts on the same platform without their own proxy or sharing the same proxy keep only the currently active window alive; switching accounts releases the previous window. Disable this option to resume keepalive prewarming for all accounts in the background.
  - Customize the **Background silent keepalive / quota check interval** (15 minutes by default; supports `0–120` minutes, with `0` meaning manual refresh only). When manually refreshing multiple accounts with independent proxies, requests are automatically staggered by 1.2 seconds.
- **Automatic tool permission approval (all platforms)**:
- **Login-state validation and recovery from abnormal states**:
  - Actively and passively checks login-state validity and automatically clears invalid sessions after disconnection. Detects error or restricted pages and marks them red as “Abnormal state,” with one-tap **Clear and log in again**. Group chats and automatic account selection skip abnormal accounts.
- **Quick account switching, system tray, proxies, and dark mode**:
  - Supports `⌘1~9` / `Ctrl+1~9` and `⌘↑`/`⌘↓`/`⌘[`/`⌘]` shortcuts for switching accounts, a global show/hide shortcut, minimizing to the system tray on close, and following the system dark-mode setting.
  - Supports per-account HTTP CONNECT / SOCKS5 proxies (with or without authentication, including username/password) and a **cross-channel router proxy pool** (supports `{account}` sticky-session templates, port-range expansion, batch latency testing, status icons, and automatic failover). Supported on macOS / Windows / iOS. Displays the remaining validity of authentication cookies, provides one-click copying of the current account’s cookies, and supports in-app GitHub Releases updates verified with `SHA-256`.

---

## Core Feature Guide

### 1. Multi-account Group Collaboration

1. On desktop, click **“Group Chats” → “+ Create Group Chat”** in the left sidebar (on mobile, start from **“Contacts → My Group Chats +”** or the top `+` menu), then select participants or add external models via **“API/CLI.”**
2. In the top toolbar, you can set **Shared Context & Skills**, edit member roles, **Save This Round’s Conclusions**, start a **New Topic**, or configure **Site Adapters**.
3. Select **Parallel / Review Flow / A2A Handoff** beneath the input box, then enter a message and use `@member`, `@channel`, or `Everyone` to ask a collaborative question.

### 2. Import Cookies to Log In (for Google OAuth That Cannot Be Embedded)

1. **Differences between the two Cookie import methods (Muse · Meta)**:
   - **Import only `muse.ai` cookies** (for example, copy the `Cookie:` request header or export only the `muse.ai` domain): You can **log in and use Muse conversations, Space, and quota synchronization normally**. However, because the `muse.ai` page itself does not return an email and there are no `.meta.com` credentials, **the email cannot be detected automatically** (clicking “Meta Account” in Muse settings will also show a logged-out state). The account will appear as “Logged-in account”; you can enter a note when adding it or click **“Rename manually”** below the account card.
   - **Import cookies for both `muse.ai` + `meta.com` (recommended)**: You can use Muse normally, and the app will **automatically identify and update the actual email through Meta Accounts Center (`accountscenter.meta.com`)**. “Meta Account” will also remain logged in when opened.
2. **Exporting cookies for multiple domains**: We recommend the Chrome extension **Get cookies.txt LOCALLY**. Click **Export All Cookies** (or click **Copy** in the upper-right corner of the `muse.ai` and `accountscenter.meta.com` pages separately and concatenate the results) to obtain Netscape `cookies.txt` or a JSON array, then paste it directly. The app automatically filters the cookies and imports only those for domains allowed by the current service (such as `.muse.ai`, `.meta.com`), so there is no need to worry about including cookies from other sites.
3. **Where to import**: Click **“+ Add”** in the upper-right of the service bar, paste into **“Import Cookies (optional)”**, and click **“Create and Open”** to go directly to the logged-in state. You can also paste in **“Account Settings (edit icon)”** for an existing account and click **“Import Cookies”** to replace the cookies.

### 3. Cross-device Encrypted Sync (Desktop ↔ iOS / Android)

1. **Direct LAN transfer via QR code (default)**:
   - On the sending device, click **“Sync”** on desktop or **“My → Cross-device Encrypted Sync”** on mobile, then click **“Enable Sharing.”** The app skips proxy TUN / virtual adapters and automatically selects the actual physical LAN IP, then generates a QR code containing the password (automatically closed after 3 minutes or at most 3 fetches).
   - On iOS / Android, while on the same LAN, click **“Scan to Sync Directly”** to identify, fetch, decrypt, and incrementally merge the data (Cue and lightweight protocol account states are automatically verified after sync). On desktop, you can also paste a `maam-sync://...` sync string to fetch.
2. **Official site / Cloudflare encrypted relay (disabled by default; enable as needed)**:
   - When devices are on different networks or proxy restrictions prevent direct LAN connection, manually check **“Enable official site / Cloudflare encrypted relay”** on the sending device (the built-in default endpoint is `https://sync.ldjx7.qzz.io`; you can also enter a self-hosted Worker address).
   - Each sync generates a random, single-use 256-bit key locally for `AES-256-GCM` end-to-end encryption. The key is included only in the `#` fragment of the QR code / sync string and is never uploaded to the server. The relay server collects no user data and cannot decrypt the ciphertext; it is permanently destroyed when it expires (3 minutes) or reaches the fetch limit.
   - To self-host a relay, run `npx wrangler deploy` in the `relay-worker/` directory to deploy a Cloudflare Workers + Durable Objects instance.
3. **WebDAV cloud sync**:
   - Switch to the **“WebDAV Cloud Sync”** tab and enter the WebDAV URL (for Jianguoyun, a subdirectory is recommended, e.g. `https://dav.jianguoyun.com/dav/diehao/`), username, and application password. You can first click **“Test Connection”** to verify the directory and permissions.
   - Enter an end-to-end encryption password of at least 4 characters (the password must match on both devices, is not persistently saved locally, and is not uploaded). Click **“Encrypt and Upload to WebDAV”** to back up the ciphertext, or on the target device click **“Fetch and Merge from WebDAV”** to complete incremental sync.
4. **`.maam` encrypted backup file**:
   - Switch to the **“Encrypted Backup File”** tab and set a password to export / import an encrypted `.maam` package. During merging, accounts, group chats, and external Agents are added incrementally; existing data on the receiving device is not deleted.

### 4. Keepalive and Frequency Settings for Shared Proxies (Desktop)

1. Click **“Settings”** in the lower-left corner to configure **“Keep alive only the current account on the same proxy (prevent rate limits for multiple accounts on one IP)”** (enabled by default) and **“Background silent keepalive / quota check interval (minutes)”** (15 minutes by default; supports `5 / 15 / 30 / Manual only (0)`).
2. When multiple Muse accounts share a proxy or all use the system default proxy, keeping the default setting enabled helps avoid IP rate limiting caused by concurrent requests from multiple instances. If each account has its own independent egress proxy, disable isolation to resume background prewarming for all accounts.
3. On iOS / Android, only the current account session is opened at a time and it closes on return; there is no background keepalive or periodic polling, so no additional configuration is needed.

### 5. Configure a Separate Proxy for Each Account (Proxy Pool / Resin / Clash Verge)

#### Method 1: Built-in “Router Proxy Pool” (recommended; supports many-to-many binding and sticky routing)

1. At the top of the relevant service list, click **“Proxy Pool” → “+ New Pool”** and enter the node list (one per line; supports port-range expansion and `{account}` sticky-session templates):

   ```text
   http://{account}:TOKEN@127.0.0.1:2260
   http://127.0.0.1:17891-17895
   socks5://user:pass@1.2.3.4:1080
   ```

2. Click **“Test All”** to batch-check node latency, select the accounts to bind (supports automatically applying the default time zone in conjunction), and save.
3. Account Manager preferentially assigns a fixed egress node to accounts in the same pool (sticky routing) and automatically fails over when a node is abnormal. The icon on each account card clearly shows whether its proxy is online, offline, or unconfigured. With the [Resin](https://github.com/Resinat/Resin) proxy-pool gateway’s `http://{account}:TOKEN@host:port` format, you can avoid manually maintaining multi-port policy scripts.

#### Method 2: Bind individual accounts to multiple Clash Verge ports (Windows / macOS)

1. **Add a global extension script**: Open **Clash Verge**, go to **“Subscriptions”** in the left sidebar, find **“Global Extension Script,”** right-click and select **“Edit File,”** then enter this script:

   <p align="center">
     <img src="docs/screenshots/clash-verge-script.jpg" alt="Right-click to edit the Clash Verge global extension script" width="76%" />
   </p>

   ```js
   function main(config) {
     const count = 5;          // Change the number of proxies as needed
     const startPort = 17891;  // Change the starting port as needed
     const allNames = (config.proxies || []).map(p => p.name);

     const accGroups = [];
     const accListeners = [];
     for (let i = 1; i <= count; i++) {
       const name = `Account ${i} Egress`;
       accGroups.push({ name, type: "select", proxies: [...allNames] });
       accListeners.push({
         name: `acc${i}`,
         type: "http",
         port: startPort + i - 1,
         listen: "127.0.0.1",
         proxy: name,
       });
     }

     config["proxy-groups"] = [...accGroups, ...(config["proxy-groups"] || [])];
     config.listeners = [...(config.listeners || []), ...accListeners];
     return config;
   }
   ```

2. **Select a node for each egress group**: After saving and enabling the script, the **“Proxies”** page in the Clash Verge left sidebar will show policy groups such as `Account 1 Egress` and `Account 2 Egress`. Select a different proxy node for each group.

   <p align="center">
     <img src="docs/screenshots/clash-verge-groups.jpg" alt="Select different nodes for each account policy group in Clash Verge" width="76%" />
   </p>
3. **Bind and test the ports in Account Manager**: Open **“Account Settings”** for the relevant account in Account Manager and enter the corresponding local proxy address under **“HTTP CONNECT Proxy”** (for example, `http://127.0.0.1:17891` through `http://127.0.0.1:17895`; each port corresponds to one egress node). Click **“Test Connection”** and confirm it succeeds. You can also pair this with **“Custom Time Zone”** below as needed.

> **Platform note**: Due to system limitations, Android does not currently support configuring a separate proxy for each account. On macOS / iOS, Shadowrocket cannot route by port; use a Clash-class client that supports multiple `listeners` inbound connections, configured in essentially the same way.

<p align="center">
  <img src="docs/screenshots/proxy-muse1.jpg" alt="Independent proxy configuration for Muse1" width="240" />
  <img src="docs/screenshots/proxy-muse2.jpg" alt="Independent proxy configuration for Muse2" width="240" />
  <img src="docs/screenshots/proxy-muse3.jpg" alt="Independent proxy configuration for Muse3" width="240" />
</p>

---

## Interface Preview

### Core Features (Desktop)

<p align="center">
  <img src="docs/screenshots/desktop-group-chat.png" alt="Multi-account group collaboration (A2A handoff and external Agent)" width="32%" />
  <img src="docs/screenshots/desktop-cookie-import.png" alt="Import cookies directly when adding an account" width="32%" />
  <img src="docs/screenshots/desktop-auto-approve-settings.png" alt="Desktop settings and automatic tool permission approval" width="32%" />
</p>

### macOS

<p align="center">
  <img src="docs/screenshots/macos-muse.png" alt="Multi-account Muse management and quota sync on macOS" width="49%" />
</p>

### Windows

<p align="center">
  <img src="docs/screenshots/windows-muse.png" alt="Multi-account Muse management and quota sync on Windows" width="49%" />
</p>

### Android

<p align="center">
  <img src="docs/screenshots/android-muse-accounts.png" alt="Multiple Muse accounts and quotas on Android" width="210" />
  <img src="docs/screenshots/android-muse-chat.png" alt="Android isolated session interface" width="210" />
  <img src="docs/screenshots/android-update-modal.png" alt="Check for updates in the Android app" width="210" />
</p>

---

## Download and Install

Visit [GitHub Releases](https://github.com/ldjx7/multi-agent-account-manager/releases) to download the installer for your platform:

| Platform | Download file | Architecture / system requirements |
| --- | --- | --- |
| macOS | `account-manager-macos-universal.dmg` | Apple Silicon & Intel (macOS 14.0+) |
| Windows | `account-manager-windows-x64-setup.exe` | x64 (Windows 10 / 11) |
| Android | `account-manager-android-universal-release.apk` | Universal ABI (Android 7.0+) |
| iOS | `account-manager-ios-unsigned.ipa` | Unsigned arm64 package (iOS 17.0+; requires self-signing) |

> `account-manager-macos-universal.app.tar.gz` is only for in-app updates on macOS; for the initial installation, download the `.dmg`.

### macOS Installation Notes

1. **Drag the app into the Applications folder**: After opening `account-manager-macos-universal.dmg`, be sure to drag `Account Manager.app` into `/Applications` (the Applications folder) before launching it. Do not run it directly from the mounted DMG image; otherwise, the app cannot write the replacement, and in-app updates will instead open the extracted directory and prompt you to replace it manually.
2. **“Account Manager is damaged and can’t be opened” or “developer cannot be verified”**:
   - Because the app is not signed and notarized with a paid Apple Developer certificate, macOS Gatekeeper adds the quarantine attribute `com.apple.quarantine` to apps downloaded through a browser, which triggers the “damaged” blocking message.
   - **Solution 1 (recommended: remove the quarantine attribute in Terminal)**:

     ```bash
     xattr -rd com.apple.quarantine /Applications/Account Manager.app
     ```

     If you get a permissions error, use:

     ```bash
     sudo xattr -rd com.apple.quarantine /Applications/Account Manager.app
     ```

   - **Solution 2 (allow it in System Settings)**: Click “Cancel” once, then open **System Settings → Privacy & Security**, find the blocked-app notice at the bottom of the page, and click **“Open Anyway.”**
   - If opening the `.dmg` directly also reports an issue, run `xattr -d com.apple.quarantine ~/Downloads/account-manager-macos-universal.dmg` on the `.dmg` in Terminal first.
3. **Data retention**: Account settings are stored in `~/Library/Application Support/com.ldjx.accountmanager/`, and web login states are stored in the system `WKWebsiteDataStore`. Subsequent over-installations or in-app updates will not lose logged-in accounts.

### Windows Installation Notes

1. **SmartScreen security warning (“Windows protected your PC”)**:
   - Because the installer is not signed with a paid EV/OV code-signing certificate, Microsoft Defender SmartScreen may show a blocking dialog the first time you run `account-manager-windows-x64-setup.exe`.
   - Click **“More info”** in the dialog, then click **“Run anyway”** to install normally.
2. **False positives from security software and verification**:
   - If antivirus software incorrectly blocks the installer, check the official hash in `platforms.windows.sha256` in `latest.json` on the Release page. Verify that it matches your local installer before allowing it:

     ```powershell
     Get-FileHash .\account-manager-windows-x64-setup.exe -Algorithm SHA256
     ```

3. **WebView2 runtime dependency**:
   - The app depends on the system’s Microsoft Edge WebView2 Runtime. Windows 11 includes it by default. If a stripped-down or older Windows 10 installation opens to a blank screen or fails to start, visit the [official Microsoft Edge WebView2 download page](https://developer.microsoft.com/microsoft-edge/webview2/) and install the “Evergreen Standalone Installer (x64).”
4. **Installation permissions and data retention**:
   - Installing in a system-protected directory may require UAC authorization. Account settings and each account’s independent WebView2 data directory are stored in `%APPDATA%\com.ldjx.accountmanager\`; over-installations or in-app updates will not clear existing login states.

### Android Installation Notes

1. **Allow installation from unknown sources**: When installing an `.apk` for the first time or using in-app updates, the system will request permission to “Allow installation from unknown sources.” After granting permission, return to the app to launch the system installer and update in place.
2. **WebView engine requirement**: Multi-account isolation depends on the `MULTI_PROFILE` capability in Android System WebView. If you are told it is unsupported, upgrade Android System WebView (or Chrome) through the app store or system update.
3. **Signature consistency**: All Release APKs are signed with the fixed release key, so they can be installed over an existing version while fully preserving multi-account login states.

### iOS Installation Notes

1. **Self-signing and installation**: `account-manager-ios-unsigned.ipa` is an unsigned build. You can use **Sideloadly / SideStore / AltStore** with a personal Apple ID to self-sign and install it on an iPhone (requires iOS 17.0+).
2. **Trust the certificate on first launch**: If you see an “Untrusted Developer” message the first time you open the app after installation, go to **Settings → General → VPN & Device Management** and trust the relevant developer certificate. On iOS 16+, if prompted to enable Developer Mode, go to **Settings → Privacy & Security → Developer Mode**, enable it, and restart.
3. **7-day renewal and data retention**: A free personal Apple ID signature is valid for 7 days. Before it expires, re-sign / renew in place using the same tool and account to preserve local accounts and login states (SideStore can also renew wirelessly).
4. **Permissions**: When using QR-code direct-transfer sync, grant **Camera** and **Local Network** permissions when prompted by the system.

---

## In-app Updates and Releases

- **Check for updates in the client**: On desktop, click the **Update** button at the bottom of the left sidebar. On mobile, check for the latest version under **My → Check for Updates**. You can download, verify, and install with one tap (iOS opens the release page to download the latest IPA). The app also silently checks once at startup and displays a red-dot notification.
- **Publishing a new version (maintainers)**:
  1. Update the app version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.
  2. Commit and push a `v*` tag (GitHub Actions automatically builds installers for all four platforms (macOS / Windows / Android / iOS), generates `latest.json`, and creates a Release):

     ```bash
     git tag v0.3.0
     git push origin v0.3.0
     ```

---

## Local Development

Requirements: Node.js 22+ and Rust 1.85+; Android builds require Android SDK and NDK 26+; iOS builds require Xcode installed on macOS.

```bash
npm ci
npm run tauri -- dev
npm run tauri -- build
bash scripts/build-ios-ipa.sh
cd relay-worker && npx wrangler deploy
```

---

## References and Acknowledgements

- [Resinat/Resin](https://github.com/Resinat/Resin): Its proxy-pool gateway’s sticky routing (Sticky Session) and `{account}` session-routing design informed the built-in router proxy pool and automatic failover mechanism in Account Manager.
- This project has joined and thanks the [LINUX DO](https://linux.do/) open-source community. It is open source under the [Apache-2.0](LICENSE) license.
