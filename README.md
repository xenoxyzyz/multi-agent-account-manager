# Multi-Agent Account Manager

[![LINUX DO](https://img.shields.io/badge/Community-LINUX%20DO-0064e0?style=flat-square)](https://linux.do/)

A cross-platform (macOS / Windows / Android / iOS) AI assistant multi-account isolation and quick-switching tool built with Tauri 2. The installed app is named **Multi-Agent Account Manager**.

## Supported Services and Key Features

| Service | Status | Description |
| --- | --- | --- |
| **Muse · Meta** | Enabled | Isolated sessions, email identification, usage details and bonus-usage sync, and Space previews |
| **Hark** | Enabled | Isolated sessions, email identification, and daily/monthly dual-limit usage sync |
| **External APIs / CLI Agents** | Available in group chats (desktop) | Connect OpenAI-compatible APIs and local CLI tools to mixed group chats |

- **Native-grade multi-account isolation**: macOS and iOS (iOS 17+) use independent UUID `WKWebsiteDataStore` instances; Windows uses separate WebView2 `UserDataFolder` directories; Android uses WebView `MULTI_PROFILE`.
- **Multi-account group collaboration (desktop)**:
  - Create, edit, and delete group chats, with Muse, Hark, external OpenAI-compatible APIs, and local CLI Agents collaborating in the same chat.
  - Three collaboration modes: **Parallel Discussion**, **Review Flow**, and **A2A Handoff**. Route prompts to `@members`, `@channels`, or `@everyone`. When selecting an account automatically by channel, the app considers remaining usage and supports automatic cooldown-based failover.
  - Advanced orchestration includes **Shared Context & Skills**, **Member Roles**, **Save This Round's Conclusions**, **New Topic**, and **custom site-selector adapter overrides**.
- **End-to-end encrypted sync across four platforms**:
  - **Direct LAN transfer by QR code**: Automatically filters proxy TUN and virtual network adapters and identifies the physical LAN IP. Uses `AES-256-GCM` end-to-end encryption and closes automatically after 3 minutes or at most 3 pulls. iOS and Android can scan with the native camera to pull and merge in one step, without manual copying.
  - **Optional Cloudflare zero-knowledge encrypted relay (off by default)**: Enable manually when devices are on different networks or a proxy prevents direct LAN connections. The default relay is `https://sync.ldjx7.qzz.io`; you can also host your own [`relay-worker/`](relay-worker). A one-time random 256-bit key is generated locally for each transfer and included only in the QR code/sync string. No user data is collected; the server temporarily stores ciphertext and cannot decrypt it. Data is destroyed after 3 minutes or when pulled.
  - **WebDAV end-to-end encrypted cloud sync**: Works with standard WebDAV services such as Nutstore, Nextcloud, AList / OpenList, and NAS. Public servers must use HTTPS; HTTP is allowed only on a private local network. Data is encrypted locally with `AES-256-GCM`; the encryption passphrase is never saved or uploaded. Supports connection testing and incremental merging.
  - **`.maam` encrypted backup files**: Export and import account settings, proxies, time zones, group chats, and isolated-container Cookie login sessions. Import uses additive merging and preserves existing local data.
- **Cookie login import and email identification (all platforms)**:
  - In the **Add Account** or **Account Settings** dialog, paste a **JSON array**, Netscape `cookies.txt`, or an HTTP `Cookie:` request header to import into the account's isolated container (macOS / Windows / Android / iOS supported).
  - Cookies imported during account creation are validated and written before the page opens, so the account starts logged in.
  - The app extracts the actual email from Cookies, page data, and Meta Accounts Center (`accountscenter.meta.com`). If imported Cookies do not include `.meta.com` credentials and the email cannot be read, the account is labeled **Logged-in account** and a **Email not found · Rename manually** shortcut is shown below.
- **Same-proxy rate-limit protection and polling controls (configurable on desktop)**:
  - In **Settings**, enable **Keep only the current account active per proxy** (on by default). Accounts on the same platform that have no dedicated proxy or share one proxy keep only the current window active; switching accounts releases the previous window. Turn this off to resume background keep-alive for all accounts.
  - Set the **Background keep-alive / usage check interval** (15 minutes by default; `0–120` minutes; `0` means manual refresh only). When manually refreshing multiple accounts on separate proxies, requests are staggered by 1.2 seconds.
- **Automatic approval of tool permissions (desktop)**:
  - Enable **Automatically approve permission requests (foreground and background keep-alive accounts)** in **Settings** at the lower left. The current page and background-warmed accounts detect authorization cards/dialogs and prioritize one-time approval buttons (such as “Allow once,” “Allow,” or “Approve”). High-risk actions such as deletion, account closure, sign-out, payment, and password changes are strictly blocked.
- **Login-state validation and recovery**:
  - Proactively and passively checks login validity and clears expired sessions when disconnected. Error or restricted pages are detected and marked **Abnormal status**, with a one-click **Clear and sign in again** action. Group chats and automatic account selection skip abnormal accounts.
- **Quick switching, system tray, proxies, and dark mode**:
  - Supports `⌘1~9` / `Ctrl+1~9` and `⌘↑`/`⌘↓`/`⌘[`/`⌘]` account-switching shortcuts, global show/hide shortcuts, minimizing to the system tray on close, and following the system dark-mode setting.
  - Supports an independent HTTP CONNECT proxy per account (`http://host:port`; macOS / Windows / iOS) with one-click speed tests, remaining authentication Cookie lifetime display, one-click copying of the current account's Cookie, and in-app GitHub Releases updates with `SHA-256` verification.

| **Cue (`cue.im`)** | Enabled | Native RPC + Socket.IO direct messaging/group chat, browser Google OAuth, and daily/bonus credits sync |

---

## How to Use Core Features

### 1. Multi-account group collaboration (desktop)

1. Click **Group Chats → + Create Group Chat** in the left sidebar, select the accounts to participate, or click **API/CLI** to add an external model or local command-line tool.
2. Use the top toolbar to configure **Shared Context & Skills**, edit member roles, **Save This Round's Conclusions**, start a **New Topic**, or configure **Site Adapters**.
3. Select **Parallel / Review Flow / A2A Handoff** below the input box, enter a message, and use `@member`, `@channel`, or `everyone` to direct the collaboration prompt.

### 2. Import Cookie login (for Google OAuth sign-in that cannot be embedded)

1. **Difference between the two Cookie import methods (Muse · Meta)**:
   - **Import only `muse.ai` Cookies** (for example, copy a `Cookie:` request header or export only the `muse.ai` domain): Muse chat, Spaces, and usage sync work normally. However, because the `muse.ai` page does not return an email and `.meta.com` credentials are missing, **the email cannot be identified automatically** (the **Meta account** view in Muse settings will also show as signed out). The account is displayed as **Logged-in account**; enter a note when adding it or click **Rename manually** below the account card.
   - **Import Cookies for both `muse.ai` and `meta.com` (recommended)**: Muse works normally, and the app **automatically identifies and updates the actual email through Meta Accounts Center** (`accountscenter.meta.com`). The **Meta account** view will also remain signed in.
2. **Export Cookies from multiple domains**: The recommended Chrome extension is **Get cookies.txt LOCALLY**. Click **Export All Cookies** (or click **Copy** in the upper-right corner of the `muse.ai` and `accountscenter.meta.com` pages and concatenate the results) to get Netscape `cookies.txt` or a JSON array, then paste it into the app. The app filters the data and imports only Cookies for domains allowed by the current service (such as `.muse.ai` and `.meta.com`), so Cookies from other websites are safe to include.
3. **Where to import**: Click **+ Add** at the upper-right of the service section. Paste into **Import Cookies (optional)** and click **Create and Open** to open the account already signed in. For an existing account, open **Account Settings (edit icon)**, paste the Cookies, and click **Import Cookies** to replace them.

### 3. Encrypted sync across devices (desktop ↔ iOS / Android)

1. **Direct LAN transfer by QR code (default)**:
   - On the sender, click **Sync → Start Sharing**. The app skips proxy TUN/virtual adapters, selects the physical LAN IP automatically, and creates a QR code containing the passphrase. Sharing closes after 3 minutes or at most 3 pulls.
   - On iOS / Android on the same LAN, click **Scan to Sync** to recognize, pull, decrypt, and merge incrementally. On desktop, you can also paste a `maam-sync://...` sync string to pull.
2. **Website / Cloudflare encrypted relay (off by default; enable when needed)**:
   - When devices are on different networks or a proxy prevents a direct LAN connection, manually select **Enable Website / Cloudflare Encrypted Relay** on the sender (the built-in relay is `https://sync.ldjx7.qzz.io`; you can also enter your own Worker URL).
   - Each sync generates a one-time random 256-bit key locally for `AES-256-GCM` end-to-end encryption. The key is included only in the QR code/sync string `#` fragment and is never uploaded to the server. The relay collects no user data and cannot decrypt the ciphertext; it destroys the data when the 3-minute validity period expires or the pull limit is reached.
   - To host your own relay, run `npx wrangler deploy` in the `relay-worker/` directory to deploy a Cloudflare Workers + Durable Objects instance.
3. **WebDAV cloud sync**:
   - Open the **WebDAV Cloud Sync** tab and enter the server URL, username, and app password. For Nutstore, use a dedicated folder such as `https://dav.jianguoyun.com/dav/maam/`. Select **Test connection** to check the directory and permissions.
   - Enter an end-to-end encryption passphrase of at least 4 characters; use the same passphrase on both devices. Choose **Encrypt and upload to WebDAV** to back up encrypted data, or **Pull from WebDAV and merge** on the receiving device. The passphrase is not stored persistently or uploaded.
4. **`.maam` encrypted backup files**:
   - Switch to the **Encrypted Backup File** tab and set a passphrase to export/import an encrypted `.maam` package. Merge adds accounts, group chats, and external Agents without deleting existing data on the receiving device.

### 4. Keep-alive and polling settings for shared proxies (desktop)

1. Click **Settings** at the lower left to configure **Keep only the current account active per proxy (prevent rate limits from multiple accounts on one IP)** (on by default) and **Background keep-alive / usage check interval (minutes)** (15 minutes by default; supports `5 / 15 / 30 / Manual only (0)`).
2. When multiple Muse accounts share a proxy or use the system default proxy, leaving the option on helps prevent IP rate limits from concurrent requests. If each account has its own dedicated proxy, turn off isolation to keep all accounts warmed in the background.
3. On iOS / Android, only the current account session is open at a time and closes when you return. There is no background keep-alive or scheduled polling, so no extra configuration is needed.

### 5. Configure account proxies (proxy pools / Resin / Clash Verge)

#### Built-in router-style proxy pools (recommended)

Create a pool from the provider toolbar, enter one proxy per line (supports port ranges and `{account}` sticky templates), test nodes in bulk, bind accounts, and save. Pool routing prefers a stable egress node and fails over when a node is unhealthy. SOCKS5 and authenticated proxies are supported.

#### Individual proxy with Clash Verge (Windows / macOS)

1. **Add a global extension script**: Open **Clash Verge**, select **Subscriptions** in the left sidebar, find **Global Extension Script**, right-click it, choose **Edit file**, and add the following script:

   <p align="center">
     <img src="docs/screenshots/clash-verge-script.jpg" alt="Right-click to edit the Clash Verge global extension script" width="76%" />
   </p>

   ```js
   function main(config) {
     const count = 5;          // Change the number of account proxies as needed
     const startPort = 17891;  // Change the starting port as needed
     const allNames = (config.proxies || []).map(p => p.name);

     const accGroups = [];
     const accListeners = [];
     for (let i = 1; i <= count; i++) {
       const name = `Account ${i} Egress`;
       accGroups.push({ name, type: "select", proxies: [...allNames] });
       accListeners.push({
         name: `account${i}`,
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

2. **Choose a node for each proxy group**: After saving and enabling the script, the **Proxies** page in Clash Verge will show groups such as `Account 1 Egress` and `Account 2 Egress`. Select a different proxy node for each group.

   <p align="center">
     <img src="docs/screenshots/clash-verge-groups.jpg" alt="Choose different proxy nodes for each account group in Clash Verge" width="76%" />
   </p>
3. **Bind and test the ports in the app**: Open **Account Settings** for the relevant account and enter the corresponding local proxy address under **HTTP CONNECT Proxy** (for example, `http://127.0.0.1:17891` to `http://127.0.0.1:17895`; each port maps to one egress node). Select **Test connection** and confirm it succeeds. You can also set a **Custom time zone** below, or choose a Canadian regional preset such as Vancouver, Toronto, or St. John’s.

> **Platform note**: Android does not currently support per-account proxies because of system limitations. On macOS / iOS, Shadowrocket cannot route traffic by port; use a Clash-style client that supports multiple `listeners` instead. The configuration approach is similar.

<p align="center">
  <img src="docs/screenshots/proxy-muse1.jpg" alt="Configure a dedicated proxy for Muse account 1" width="240" />
  <img src="docs/screenshots/proxy-muse2.jpg" alt="Configure a dedicated proxy for Muse account 2" width="240" />
  <img src="docs/screenshots/proxy-muse3.jpg" alt="Configure a dedicated proxy for Muse account 3" width="240" />
</p>
---

## Screenshots

### Core features (desktop)

<p align="center">
  <img src="docs/screenshots/desktop-group-chat.png" alt="Multi-account group collaboration (A2A handoff and external Agents)" width="32%" />
  <img src="docs/screenshots/desktop-cookie-import.png" alt="Import Cookies directly when adding an account" width="32%" />
  <img src="docs/screenshots/desktop-auto-approve-settings.png" alt="Desktop settings and automatic tool-permission approval" width="32%" />
</p>

### macOS

<p align="center">
  <img src="docs/screenshots/macos-muse.png" alt="Manage multiple Muse accounts and sync usage on macOS" width="49%" />
  <img src="docs/screenshots/macos-hark.png" alt="Manage Hark accounts and dual-limit usage on macOS" width="49%" />
</p>

### Windows

<p align="center">
  <img src="docs/screenshots/windows-muse.png" alt="Manage multiple Muse accounts and sync usage on Windows" width="49%" />
  <img src="docs/screenshots/windows-hark.png" alt="Manage Hark accounts and dual-limit usage on Windows" width="49%" />
</p>

### Android

<p align="center">
  <img src="docs/screenshots/android-muse-accounts.png" alt="Multiple Muse accounts and usage on Android" width="210" />
  <img src="docs/screenshots/android-hark-accounts.png" alt="Hark accounts and dual-limit usage on Android" width="210" />
  <img src="docs/screenshots/android-muse-chat.png" alt="Isolated session interface on Android" width="210" />
  <img src="docs/screenshots/android-update-modal.png" alt="Check for updates in the Android app" width="210" />
</p>

---

## Download and Installation

Visit [GitHub Releases](https://github.com/ldjx7/multi-agent-account-manager/releases) to download the installer for your platform:

| Platform | Download | Architecture / Requirements |
| --- | --- | --- |
| macOS | `account-manager-macos-universal.dmg` | Apple Silicon & Intel (macOS 14.0+) |
| Windows | `account-manager-windows-x64-setup.exe` | x64 (Windows 10 / 11) |
| Android | `account-manager-android-universal-release.apk` | Universal ABI (Android 7.0+) |
| iOS | `account-manager-ios-unsigned.ipa` | Unsigned arm64 package (iOS 17.0+; self-signing required) |

> `account-manager-macos-universal.app.tar.gz` is used only for in-app macOS updates. For a first installation, download the `.dmg`.

### macOS installation notes

1. **Move the app to Applications**: After opening `account-manager-macos-universal.dmg`, drag `Multi-Agent Account Manager.app` into `/Applications` before launching it. Do not run it directly from the mounted DMG; updates cannot replace the app there, and the in-app updater will instead open the extracted folder and ask you to replace it manually.
2. **“Multi-Agent Account Manager is damaged” or “cannot verify the developer” warning**:
   - Because the app has not been signed and notarized with a paid Apple Developer certificate, macOS Gatekeeper may attach the `com.apple.quarantine` attribute to browser downloads and show a “damaged” warning.
   - **Recommended solution (remove quarantine in Terminal)**:

     ```bash
     xattr -rd com.apple.quarantine "/Applications/Multi-Agent Account Manager.app"
     ```

     If you receive a permissions error, run:

     ```bash
     sudo xattr -rd com.apple.quarantine "/Applications/Multi-Agent Account Manager.app"
     ```

   - **Alternative (allow it in System Settings)**: Click **Cancel** once, then open **System Settings → Privacy & Security**, find the blocked-app notice at the bottom, and click **Open Anyway**.
   - If opening the `.dmg` itself triggers a warning, run `xattr -d com.apple.quarantine ~/Downloads/account-manager-macos-universal.dmg` in Terminal first.
3. **Data retention**: Account settings are stored in `~/Library/Application Support/com.ldjx.accountmanager/`, and Web login sessions are stored in the system `WKWebsiteDataStore`. Reinstalling over the app or updating in-app will not remove signed-in accounts.

### Windows installation notes

1. **SmartScreen warning (“Windows protected your PC”)**:
   - Since the installer is not signed with a paid EV/OV code-signing certificate, Microsoft Defender SmartScreen may show a warning the first time you run `account-manager-windows-x64-setup.exe`.
   - Click **More info**, then **Run anyway** to install.
2. **Antivirus false positives and verification**:
   - If antivirus software blocks the installer as a false positive, check the official hash in `platforms.windows.sha256` in `latest.json` on the Release page and compare it with the local installer before allowing it:

     ```powershell
     Get-FileHash .\account-manager-windows-x64-setup.exe -Algorithm SHA256
     ```

3. **WebView2 runtime dependency**:
   - The app requires the Microsoft Edge WebView2 Runtime included with Windows. Windows 11 includes it by default. If a stripped-down or older Windows 10 installation opens a blank window or fails to launch, install the **Evergreen Standalone Installer (x64)** from the [official Microsoft Edge WebView2 download page](https://developer.microsoft.com/microsoft-edge/webview2/).
4. **Installation permissions and data retention**:
   - Installing in a protected system directory may require UAC authorization. Account settings and each account's isolated WebView2 data directory are stored in `%APPDATA%\com.ldjx.accountmanager\`; updates will not clear existing login sessions.

### Android installation notes

1. **Allow apps from unknown sources**: On first `.apk` installation and when using in-app updates, Android asks permission to **Allow installation of unknown apps**. Grant permission and return to launch the system installer for the update.
2. **WebView engine requirement**: Multi-account isolation requires the `MULTI_PROFILE` capability in Android System WebView. If unsupported, update Android System WebView (or Chrome) through the app store or system updates.
3. **Signature consistency**: All Release APKs are signed with the same fixed release key, so they can be installed over the existing version while preserving multi-account login sessions.

### iOS installation notes

1. **Self-signing**: `account-manager-ios-unsigned.ipa` is an unsigned build. Use **Sideloadly / SideStore / AltStore** with a personal Apple ID to self-sign and install it on an iPhone (iOS 17.0+ required).
2. **Trust the certificate on first launch**: If **Untrusted Developer** appears on first launch, go to **Settings → General → VPN & Device Management** and trust the developer certificate. On iOS 16+, if prompted to enable Developer Mode, go to **Settings → Privacy & Security → Developer Mode**, enable it, and restart.
3. **Seven-day renewal and data retention**: A free personal Apple ID signature is valid for 7 days. Before it expires, re-sign/renew in place with the same tool and account to preserve local accounts and login sessions (SideStore can also renew wirelessly).
4. **Permissions**: When using QR-code direct-transfer sync, grant **Camera** and **Local Network** permissions in the system prompts.

---

## In-App Updates and Releases

- **Check for updates in the app**: On desktop, click **Updates** at the bottom of the left sidebar. On Android, click the download icon in the upper right. The app checks for the latest version, downloads it, verifies it, and installs it. It also checks silently at startup and displays a notification dot.
- **Maintainers: publish a new release**:
  1. Update the app version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.
  2. Commit and push a `v*` tag (GitHub Actions automatically builds installers for macOS / Windows / Android / iOS, generates `latest.json`, and creates a Release):

     ```bash
     git tag v0.2.0
     git push origin v0.2.0
     ```

---

## Local Development

Requirements: Node.js 22+, Rust 1.85+; Android builds require the Android SDK and NDK 26+; iOS builds require Xcode on macOS.

```bash
npm ci
npm run tauri -- dev
npm run tauri -- build
bash scripts/build-ios-ipa.sh
cd relay-worker && npx wrangler deploy
```

---

## Community and License

This project is a member of and gratefully acknowledges the [LINUX DO](https://linux.do/) open-source community.

This project is open source under the [Apache-2.0](LICENSE) license.

- **Credits and protocol capture**: Native Muse, Hark, and Cue transports, protocol capture controls/export, Cue/Muse protocol chat, and media attachments are available alongside web sessions.
- **Mobile controls**: iOS and Android provide Messages / Contacts / Me navigation, contact search and collapsible provider groups, app settings, proxy-pool management, sync and update controls.
- **Proxy pools and protocol proxies**: In addition to per-account HTTP CONNECT, configure HTTP or SOCKS5 proxy pools with sticky routing, bulk latency tests, health indicators and automatic failover. Protocol transports honor applicable proxy settings.
