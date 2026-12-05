import { t, tHtml } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./styles.css";
import type {
  AccountKey,
  AccountRecord,
  AiReplyNotificationPayload,
  CommunityQrInfo,
  CueDirectChatRecord,
  CustomProviderRecord,
  DirectUploadAttachment,
  DownloadNoticeEvent,
  ExternalAgentKind,
  ExternalAgentRecord,
  ExportSyncBundleResponse,
  GroupChatMessage,
  GroupChatRecord,
  GroupMemberRole,
  GroupSharedSkill,
  GroupWorkflowMode,
  ImportSyncBundleResponse,
  InstallUpdateOutcome,
  LanSyncShareInfo,
  ManagerSnapshot,
  NotificationClickTarget,
  PromptTemplate,
  ProviderId,
  ProviderInfo,
  ProxyPool,
  ProxyTestResult,
  QuotaDetail,
  ScanQrResult,
  SiteAdaptersSnapshot,
  SubscriptionNode,
  SyncImportSummary,
  ThemeMode,
  UpdateCheckResult,
  UpdateProgressEvent,
  WebDavPushResult,
  WebDavTestResult,
} from "./types";

type AccountDraft = {
  draft: string;
  proxyDraft: string;
  proxyViaRelayDraft?: boolean;
  customUrlDraft: string;
  timezoneDraft: string;
  cookieDraft?: string;
  cookieImporting?: boolean;
  error?: string;
  saving?: boolean;
  proxyTesting?: boolean;
  proxyTestResult?: ProxyTestResult | null;
  confirmClear?: boolean;
  lightweightChat?: boolean;
  proxyPoolIdDraft?: string;
  proxyPoolNodeIdDraft?: string;
};

const TIMEZONE_PRESETS: Array<{ label: string; value: string }> = [
  { label: "Follow system", value: "" },
  { label: "New York", value: "America/New_York" },
  { label: "Los Angeles", value: "America/Los_Angeles" },
  { label: "London", value: "Europe/London" },
  { label: "Tokyo", value: "Asia/Tokyo" },
  { label: "Singapore", value: "Asia/Singapore" },
  { label: "Shanghai", value: "Asia/Shanghai" },
  { label: "UTC", value: "UTC" },
];
const CANADA_TIMEZONE_PRESETS: Array<{ label: string; value: string }> = [
  { label: "Vancouver (Pacific)", value: "America/Vancouver" },
  { label: "Edmonton (Mountain)", value: "America/Edmonton" },
  { label: "Regina (Saskatchewan; no DST)", value: "America/Regina" },
  { label: "Winnipeg (Central)", value: "America/Winnipeg" },
  { label: "Toronto (Eastern)", value: "America/Toronto" },
  { label: "Halifax (Atlantic)", value: "America/Halifax" },
  { label: "St. John's (Newfoundland)", value: "America/St_Johns" },
  { label: "Whitehorse (Yukon; no DST)", value: "America/Whitehorse" },
];

type ProxyPoolNodeTestResult = {
  nodeId?: string;
  proxy: string;
  ok: boolean;
  latencyMs: number;
  message: string;
};

type ProxyPoolSubLatency = {
  ok: boolean;
  latencyMs: number;
  message: string;
};

type AccountProxyHealthResult = {
  providerId: ProviderId;
  uuid: string;
  configured: boolean;
  ok: boolean;
  latencyMs: number | null;
  message: string;
  routeLabel?: string;
};

const proxyHealthMap = new Map<string, AccountProxyHealthResult>();
let proxyHealthInFlight = false;

function proxyHealthKey(providerId: ProviderId, uuid: string): string {
  return `${providerId}:${uuid}`;
}

function resolvePoolNodeDisplayName(pool: ProxyPool, nodeId: string | null | undefined): string | null {
  const clean = (nodeId ?? "").trim();
  if (!clean) return null;
  if (clean.startsWith("manual:")) {
    return clean.slice("manual:".length);
  }
  const found = (pool.subscriptionNodes ?? []).find((n) => n.enabled && n.id === clean);
  return found ? found.name : null;
}

function resolveAccountPoolSummary(
  snapshot: ManagerSnapshot,
  acc: AccountRecord
): { poolName: string; pinnedNodeName: string | null } | null {
  if (!acc.proxyPoolId) return null;
  const pool = (snapshot.proxyPools ?? []).find((pl) => pl.id === acc.proxyPoolId);
  if (!pool) return null;
  return {
    poolName: pool.name,
    pinnedNodeName: resolvePoolNodeDisplayName(pool, acc.proxyPoolNodeId),
  };
}

function resolveProxyPoolTestProviderId(
  selected: AccountKey[],
  fallback: ProviderId,
  isSubTab: boolean,
  providers: ProviderInfo[]
): ProviderId {
  if (selected.length > 0) return selected[0].providerId;
  // Use the selected platform directly; there is no Xiaodou-specific routing.
  void isSubTab;
  void providers;
  return fallback;
}

async function refreshProxyHealth(providerId: ProviderId): Promise<void> {
  if (proxyHealthInFlight) return;
  proxyHealthInFlight = true;
  try {
    const list = await invoke<AccountProxyHealthResult[]>("check_accounts_proxy_health", {
      providerId,
    });
    for (const item of list) {
      proxyHealthMap.set(proxyHealthKey(item.providerId, item.uuid), item);
    }
    if (modal.kind === "none") {
      rerenderPreservingScroll();
    }
  } catch {
  } finally {
    proxyHealthInFlight = false;
  }
}

const ICON_EXTERNAL = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h6"/></svg>`;
const ICON_PROXY_STATUS = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M2.3 8h11.4"/><path d="M8 2a8.6 8.6 0 0 1 2.4 6A8.6 8.6 0 0 1 8 14a8.6 8.6 0 0 1-2.4-6A8.6 8.6 0 0 1 8 2z"/></svg>`;

type ModalMode =
  | { kind: "none" }
  | ({ kind: "add"; providerId: ProviderId } & AccountDraft)
  | ({ kind: "rename"; account: AccountRecord } & AccountDraft)
  | { kind: "remove"; account: AccountRecord }
  | {
      kind: "proxy-pool";
      poolId: string | null;
      nameDraft: string;
      proxiesDraft: string;
      timezoneDraft: string;
      bypassTunDraft: boolean;
      selectedAccounts: AccountKey[];
      sourceTab: "sub" | "manual";
      subUrlDraft: string;
      subFilterDraft: string;
      subNodes: SubscriptionNode[];
      subFetching?: boolean;
      subError?: string;
      subTestMap?: Record<string, ProxyPoolSubLatency>;
      testing?: boolean;
      testResults?: ProxyPoolNodeTestResult[];
      saving?: boolean;
      error?: string;
      relayEnabledDraft: boolean;
      relayPoolIdDraft: string;
      relayNodeIdDraft: string;
      relayManualUrlDraft: string;
      relayBypassTunDraft: boolean;
      relaySaving?: boolean;
      relayError?: string;
      relaySavedMsg?: string;
    }
  | {
      kind: "group";
      group?: GroupChatRecord;
      nameDraft: string;
      selectedMembers: AccountKey[];
      error?: string;
      saving?: boolean;
    }
  | {
      kind: "group-knowledge";
      group: GroupChatRecord;
      tab: "context" | "skills" | "roles" | "adapters";
      contextDraft: string;
      skillsDraft: GroupSharedSkill[];
      rolesDraft: GroupMemberRole[];
      skillNameDraft: string;
      skillDescDraft: string;
      skillContentDraft: string;
      editingSkillId: string | null;
      adaptersSnap?: SiteAdaptersSnapshot | null;
      adaptersJsonDraft: string;
      adaptersLoaded?: boolean;
      error?: string;
      saving?: boolean;
    }
  | {
      kind: "external-agents";
      editingId: string | null;
      formKind: ExternalAgentKind;
      nameDraft: string;
      baseUrlDraft: string;
      apiKeyDraft: string;
      modelDraft: string;
      commandDraft: string;
      argsDraft: string;
      workdirDraft: string;
      error?: string;
      saving?: boolean;
    }
  | { kind: "delete-group"; group: GroupChatRecord }
  | {
      kind: "settings";
      minimizeToTray: boolean;
      globalShortcut: string;
      autoApprove: boolean;
      isolateSameProxyKeepAlive: boolean;
      silentSyncIntervalMins: number;
      enableProtocolTransport: boolean;
      uiZoomPercent: number;
      replyNotificationEnabled: boolean;
      replySoundEnabled: boolean;
      replySoundPreset: string;
      replySoundVolume: number;
      replySoundCustomName: string | null;
      replySoundCustomDataUrl: string | null;
      clearReplySoundCustom: boolean;
      notifyOnlyWhenBackground: boolean;
      error?: string;
      saving?: boolean;
    }
  | {
      kind: "sync";
      tab: "lan" | "webdav" | "file";
      includeProxy: boolean;
      selectedAccountKeys: string[];
      accountPickerExpanded: boolean;
      relayEnabled: boolean;
      relayUrlDraft: string;
      lanSharePassDraft: string;
      lanShareInfo?: LanSyncShareInfo | null;
      lanShareBusy?: boolean;
      lanPullAddrDraft: string;
      lanPullPassDraft: string;
      lanPullBusy?: boolean;
      lanScanBusy?: boolean;
      webdavUrlDraft: string;
      webdavUserDraft: string;
      webdavPassDraft: string;
      webdavFilenameDraft: string;
      webdavSyncPassDraft: string;
      webdavAutoEnabled: boolean;
      webdavAutoPullStartup: boolean;
      webdavAutoIntervalMins: number;
      webdavAutoIncludeProxy: boolean;
      webdavTestBusy?: boolean;
      webdavPushBusy?: boolean;
      webdavPullBusy?: boolean;
      webdavAutoSaving?: boolean;
      webdavHint?: string;
      fileExportPassDraft: string;
      fileExportResult?: ExportSyncBundleResponse | null;
      fileExportBusy?: boolean;
      fileImportJsonDraft: string;
      fileImportFileName?: string;
      fileImportPassDraft: string;
      fileImportBusy?: boolean;
      importSummary?: SyncImportSummary | null;
      copyHint?: string;
      error?: string;
    }
  | { kind: "update" }
  | { kind: "community"; loading: boolean; data: CommunityQrInfo | null; error?: string }
  | { kind: "cue-auth"; providerId?: ProviderId; uuid: string }
  | {
      kind: "custom-provider";
      nameDraft: string;
      shortNameDraft: string;
      entryUrlDraft: string;
      allowedHostsDraft: string;
      saving?: boolean;
      error?: string;
    }
  | {
      kind: "prompt-templates";
      editingId: string | null;
      shortcutDraft: string;
      titleDraft: string;
      contentDraft: string;
      saving?: boolean;
      error?: string;
    }
  | {
      kind: "dashboard";
      providerFilter: string;
      statusFilter: "all" | "alerts" | "available";
      refreshingAll?: boolean;
    };

let directTopicsOpen = false;
let pendingScrollMessageId: string | null = null;
let dashboardProviderFilter = "all";
let dashboardStatusFilter: "all" | "alerts" | "available" = "all";
let dashboardRefreshingAll = false;

const UNREAD_STORAGE_KEY = "maam_unread_counts_v1";
let unreadCountsMap: Record<string, number> = loadUnreadCountsMap();

function loadUnreadCountsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(UNREAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "number" && v > 0) {
            out[k] = Math.floor(v);
          }
        }
        return out;
      }
    }
  } catch {
  }
  return {};
}

function saveUnreadCountsMap(): void {
  try {
    localStorage.setItem(UNREAD_STORAGE_KEY, JSON.stringify(unreadCountsMap));
  } catch {
  }
}

function unreadKeyForGroup(groupId: string): string {
  return `group:${groupId}`;
}

function unreadKeyForAccount(providerId: string, uuid: string): string {
  return `acc:${providerId}:${uuid}`;
}

function getUnreadCount(key: string): number {
  return unreadCountsMap[key] ?? 0;
}

function totalUnreadCount(): number {
  let sum = 0;
  for (const v of Object.values(unreadCountsMap)) {
    sum += v;
  }
  return sum;
}

function clearUnreadForTarget(key: string): boolean {
  if (!unreadCountsMap[key]) return false;
  delete unreadCountsMap[key];
  saveUnreadCountsMap();
  return true;
}

function incrementUnreadForTarget(key: string): void {
  unreadCountsMap[key] = (unreadCountsMap[key] ?? 0) + 1;
  saveUnreadCountsMap();
}

function clearUnreadForActiveSelection(state: ManagerSnapshot | null): boolean {
  if (!state) return false;
  if (viewMode === "groups" && state.activeGroupId) {
    return clearUnreadForTarget(unreadKeyForGroup(state.activeGroupId));
  }
  if (viewMode === "provider" && state.activeAccount) {
    return clearUnreadForTarget(
      unreadKeyForAccount(state.activeAccount.providerId, state.activeAccount.uuid)
    );
  }
  return false;
}

function renderUnreadBadgeHtml(count: number, cls = "wx-unread-badge"): string {
  if (count <= 0) return "";
  return `<span class="${cls}">${count > 99 ? "99+" : count}</span>`;
}

let cueStageBusy = false;
let cueTokenDraft = "";
let dotCallbackDraft = "";
let dotShowManualPaste = false;
let cueStageError = "";
let cueShowTokenPaste = false;
let cueDirectSending = false;
let directSearchOpen = false;
let directSearchQuery = "";
let groupSearchOpen = false;
let groupSearchQuery = "";
type DirectDraftAttachment = {
  name: string;
  mimeType: string;
  size: number;
  isBinary: boolean;
  textContent?: string;
  dataBase64?: string;
  previewDataUrl?: string;
};
const cueDirectDrafts: Record<string, string> = {};
const directAttachedFiles: Record<string, DirectDraftAttachment[]> = {};

type ProviderLogoSpec = { src: string; fullBleed: boolean; monoDark?: boolean };

const PROVIDER_LOGOS: Record<string, ProviderLogoSpec> = {
  muse: { src: "/logos/muse.png", fullBleed: true },
  cue: { src: "/logos/cue.png", fullBleed: true },
  x: { src: "/logos/x.png", fullBleed: true },
  telegram: { src: "/logos/telegram.svg", fullBleed: true },
  outlook: { src: "/logos/outlook.svg", fullBleed: true },
};

const GROUP_SKILL_PRESETS: Array<Omit<GroupSharedSkill, "id" | "enabled">> = [
  {
    name: "Concise and Direct",
    description: "Ask each member for conclusions and key points directly, without pleasantries or preamble.",
    content: "Respond in Simplified Chinese. Give the conclusion, key evidence, and actionable steps directly; avoid pleasantries and unnecessary preamble.",
  },
  {
    name: "Architecture & Risk Review",
    description: "Review reliability, edge cases, security, and performance.",
    content: "When reviewing a technical design, prioritize edge cases, concurrency, security, and resource usage; clearly identify trade-offs and risks.",
  },
  {
    name: "Cross-check Facts",
    description: "Identify flaws in prior statements or assumptions before adding conclusions.",
    content: "If shared context or earlier messages contain contradictions, flawed assumptions, or omissions, correct them before adding your assessment.",
  },
];

const EXTERNAL_AGENT_PRESETS: Array<{
  label: string;
  kind: ExternalAgentKind;
  name: string;
  baseUrl: string;
  model: string;
  command: string;
  args: string;
}> = [
  {
    label: "OpenAI",
    kind: "openai_api",
    name: "GPT-4o",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o",
    command: "",
    args: "",
  },
  {
    label: "DeepSeek",
    kind: "openai_api",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    command: "",
    args: "",
  },
  {
    label: "Ollama (Local)",
    kind: "openai_api",
    name: "Ollama-Qwen",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:14b",
    command: "",
    args: "",
  },
  {
    label: "Claude CLI",
    kind: "local_cli",
    name: "Claude-Code",
    baseUrl: "",
    model: "",
    command: "claude",
    args: "-p",
  },
  {
    label: "Codex CLI",
    kind: "local_cli",
    name: "Codex-CLI",
    baseUrl: "",
    model: "",
    command: "codex",
    args: "exec {prompt}",
  },
];

const ICON_REFRESH = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>`;
const ICON_EDIT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
const ICON_TRASH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
const ICON_USER_PLUS = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>`;
const ICON_UPDATE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
const ICON_SETTINGS = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
const ICON_THEME_DARK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const ICON_THEME_LIGHT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22" y2="12"/><line x1="6.34" y1="17.66" x2="4.93" y2="19.07"/><line x1="19.07" y1="4.93" x2="17.66" y2="6.34"/></svg>`;
const ICON_THEME_SYSTEM = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
const ICON_BOLT = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
const ICON_SORT = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M6 12h12"/><path d="M10 18h4"/></svg>`;
const ICON_GROUP = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 10h.01"/><path d="M12 10h.01"/><path d="M16 10h.01"/></svg>`;
const ICON_PIN = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><line x1="12" x2="12" y1="7" y2="13"/><line x1="15" x2="9" y1="10" y2="10"/></svg>`;
const ICON_SYNC = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`;
const ICON_QR_SCAN = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" x2="17" y1="12" y2="12"/></svg>`;
const ICON_COPY = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_SEARCH = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
const ICON_EXPORT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`;
const ICON_CONTACTS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
const ICON_ME = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>`;
const ICON_PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const ICON_CHAT_BUBBLE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`;
const ICON_CONTACTS_RAIL = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
const ICON_POOL_RAIL = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M11.5 3a15 15 0 0 0 0 18"/><path d="M12.5 3a15 15 0 0 1 0 18"/></svg>`;
const ICON_MORE_DOTS = `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`;
const ICON_CHEVRON_DOWN = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
const ICON_CHEVRON_RIGHT = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;
const ICON_WIN_MIN = `<svg width="10" height="10" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.4"><line x1="2" y1="6" x2="10" y2="6"/></svg>`;
const ICON_WIN_MAX = `<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2.5" y="2.5" width="7" height="7" rx="0.8"/></svg>`;
const ICON_WIN_CLOSE = `<svg width="10" height="10" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><line x1="2.5" y1="2.5" x2="9.5" y2="9.5"/><line x1="9.5" y1="2.5" x2="2.5" y2="9.5"/></svg>`;
const ICON_DASHBOARD = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`;
const ICON_TEMPLATE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`;

const CUSTOM_SITE_PRESETS: Array<{ name: string; shortName: string; entryUrl: string; allowedHosts: string }> = [
  { name: "ChatGPT", shortName: "GPT", entryUrl: "https://chatgpt.com/", allowedHosts: "auth.openai.com, openai.com" },
  { name: "Claude", shortName: "Claude", entryUrl: "https://claude.ai/", allowedHosts: "accounts.google.com" },
  { name: "Gemini", shortName: "Gemini", entryUrl: "https://gemini.google.com/", allowedHosts: "accounts.google.com" },
  { name: "DeepSeek", shortName: "DS", entryUrl: "https://chat.deepseek.com/", allowedHosts: "" },
  { name: "Kimi", shortName: "Kimi", entryUrl: "https://kimi.moonshot.cn/", allowedHosts: "kimi.com" },
  { name: "Grok", shortName: "Grok", entryUrl: "https://grok.com/", allowedHosts: "x.ai, accounts.x.ai" },
];

function customProviderBadgeColor(providerId: string): string {
  const palette = ["#2563eb", "#7c3aed", "#059669", "#d97706", "#db2777", "#0891b2"];
  let hash = 0;
  for (let i = 0; i < providerId.length; i += 1) {
    hash = (hash * 31 + providerId.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

function findBestAvailableAccount(
  state: ManagerSnapshot,
  providerId: string,
  excludeUuid?: string
): AccountRecord | null {
  const candidates = state.accounts.filter((a) => {
    if (a.providerId !== providerId) return false;
    if (excludeUuid && a.uuid === excludeUuid) return false;
    if (a.authState !== "authenticated") return false;
    if (findAccountPageError(state, a)) return false;
    const presence = resolveAccountPresence(state, a);
    if (presence.state === "limited" || presence.state === "offline") return false;
    return true;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const ra = typeof a.quotaPercent === "number" ? Math.max(0, 100 - a.quotaPercent) : 50;
    const rb = typeof b.quotaPercent === "number" ? Math.max(0, 100 - b.quotaPercent) : 50;
    return rb - ra;
  });
  return candidates[0];
}

interface GlobalSearchHit {
  kind: "group" | "direct";
  groupId?: string;
  providerId?: string;
  accountUuid?: string;
  topicId?: string | null;
  msgId: string;
  title: string;
  badge: string;
  snippet: string;
  createdAtMs: number;
}

function makeSearchSnippet(content: string, queryLower: string): string {
  const flat = content.replace(/\s+/g, " ").trim();
  const idx = flat.toLowerCase().indexOf(queryLower);
  if (idx < 0) return flat.slice(0, 72);
  const start = Math.max(0, idx - 18);
  const end = Math.min(flat.length, idx + queryLower.length + 46);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

function searchAllMessages(state: ManagerSnapshot, rawQuery: string, limit = 24): GlobalSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const hits: GlobalSearchHit[] = [];
  const provMap = new Map(state.providers.map((p) => [p.id, p]));
  const accMap = new Map(state.accounts.map((a) => [`${a.providerId}:${a.uuid}`, a]));
  const extMap = new Map((state.externalAgents ?? []).map((e) => [e.id, e]));

  for (const g of state.groupChats) {
    for (let i = g.messages.length - 1; i >= 0; i -= 1) {
      const m = g.messages[i];
      if (!m.content || !m.content.toLowerCase().includes(q)) continue;
      hits.push({
        kind: "group",
        groupId: g.id,
        msgId: m.id,
        title: g.name,
        badge: m.senderName || (m.role === "user" ? "Me" : "Group chat"),
        snippet: makeSearchSnippet(m.content, q),
        createdAtMs: m.createdAtMs,
      });
    }
  }

  for (const dc of state.cueDirectChats ?? []) {
    const pid = dc.providerId ?? "cue";
    const acc = accMap.get(`${pid}:${dc.accountUuid}`);
    const ext = extMap.get(dc.accountUuid);
    const prov = provMap.get(pid);
    const title = acc?.alias || ext?.name || dc.accountUuid;
    const badge = prov?.shortName || pid;

    for (let i = dc.messages.length - 1; i >= 0; i -= 1) {
      const m = dc.messages[i];
      if (!m.content || !m.content.toLowerCase().includes(q)) continue;
      hits.push({
        kind: "direct",
        providerId: pid,
        accountUuid: dc.accountUuid,
        topicId: null,
        msgId: m.id,
        title,
        badge,
        snippet: makeSearchSnippet(m.content, q),
        createdAtMs: m.createdAtMs,
      });
    }
    for (const topic of dc.archivedTopics ?? []) {
      for (let i = topic.messages.length - 1; i >= 0; i -= 1) {
        const m = topic.messages[i];
        if (!m.content || !m.content.toLowerCase().includes(q)) continue;
        hits.push({
          kind: "direct",
          providerId: pid,
          accountUuid: dc.accountUuid,
          topicId: topic.id,
          msgId: m.id,
          title: `${title} · ${topic.title}`,
          badge,
          snippet: makeSearchSnippet(m.content, q),
          createdAtMs: m.createdAtMs,
        });
      }
    }
  }

  hits.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return hits.slice(0, limit);
}

function collectDashboardAlertItems(state: ManagerSnapshot): Array<{
  acc: AccountRecord;
  providerName: string;
  issueType: "logged_out" | "limited" | "cookie_expired" | "cookie_expiring" | "error";
  issueText: string;
  replacement: AccountRecord | null;
}> {
  const enabledProviders = new Map(
    state.providers.filter((p) => p.enabled).map((p) => [p.id, p])
  );
  const items: Array<{
    acc: AccountRecord;
    providerName: string;
    issueType: "logged_out" | "limited" | "cookie_expired" | "cookie_expiring" | "error";
    issueText: string;
    replacement: AccountRecord | null;
  }> = [];

  for (const acc of state.accounts) {
    const prov = enabledProviders.get(acc.providerId);
    if (!prov) continue;
    const pageError = findAccountPageError(state, acc);
    const presence = resolveAccountPresence(state, acc);
    const cookieInfo = formatCookieExpiry(acc);

    if (acc.authState === "logged_out") {
      items.push({
        acc,
        providerName: prov.shortName,
        issueType: "logged_out",
        issueText: "Session expired",
        replacement: findBestAvailableAccount(state, acc.providerId, acc.uuid),
      });
    } else if (pageError) {
      items.push({
        acc,
        providerName: prov.shortName,
        issueType: "error",
        issueText: pageError,
        replacement: findBestAvailableAccount(state, acc.providerId, acc.uuid),
      });
    } else if (presence.state === "limited") {
      items.push({
        acc,
        providerName: prov.shortName,
        issueType: "limited",
        issueText: `Quota depleted${presence.resetText ? ` (${presence.resetText})` : ""}`,
        replacement: findBestAvailableAccount(state, acc.providerId, acc.uuid),
      });
    } else if (cookieInfo && (cookieInfo.tone === "expired" || cookieInfo.tone === "critical")) {
      items.push({
        acc,
        providerName: prov.shortName,
        issueType: cookieInfo.tone === "expired" ? "cookie_expired" : "cookie_expiring",
        issueText: cookieInfo.shortText,
        replacement: findBestAvailableAccount(state, acc.providerId, acc.uuid),
      });
    }
  }
  return items;
}

const syncingMsgIds = new Set<string>();

const THEME_STORAGE_KEY = "maam_theme_mode";
const systemDarkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const AMOLED_BLACK_STORAGE_KEY = "maam_amoled_black";
function loadSavedAmoledBlack(): boolean {
  try {
    return localStorage.getItem(AMOLED_BLACK_STORAGE_KEY) === "true";
  } catch {
    // ignore storage errors
  }
  return false;
}
let themeMode: ThemeMode = loadSavedThemeMode();
let amoledBlack = loadSavedAmoledBlack();

function loadSavedThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "system";
}

function effectiveTheme(): "light" | "dark" {
  if (themeMode === "system") {
    return systemDarkQuery.matches ? "dark" : "light";
  }
  return themeMode;
}

function applyTheme(): void {
  const effective = effectiveTheme();
  document.documentElement.dataset.theme = effective;
  document.documentElement.dataset.black = String(amoledBlack);
  void invoke("set_app_theme", {
    mode: themeMode,
    effectiveDark: effective === "dark",
  }).catch(() => {});
}

function themeLabel(mode: ThemeMode): string {
  if (mode === "dark") return "Dark";
  if (mode === "light") return "Light";
  return "Follow system";
}

function themeIcon(mode: ThemeMode): string {
  if (mode === "dark") return ICON_THEME_DARK;
  if (mode === "light") return ICON_THEME_LIGHT;
  return ICON_THEME_SYSTEM;
}

function cycleThemeMode(): void {
  themeMode = themeMode === "system" ? "light" : themeMode === "light" ? "dark" : "system";
  try {
    localStorage.setItem(THEME_STORAGE_KEY, themeMode);
  } catch {
    // ignore storage errors
  }
  applyTheme();
  rerenderPreservingScroll();
}

function saveAmoledBlack(enabled: boolean): void {
  amoledBlack = enabled;
  try {
    localStorage.setItem(AMOLED_BLACK_STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
  applyTheme();
}

function setThemeMode(mode: ThemeMode): void {
  themeMode = mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  applyTheme();
}

applyTheme();
systemDarkQuery.addEventListener("change", () => {
  if (themeMode === "system") {
    applyTheme();
    if (snapshot) {
      rerenderPreservingScroll();
    }
  }
});

let snapshot: ManagerSnapshot | null = null;
let initialSnapshotReady = false;
let earlyStartupSnapshot: ManagerSnapshot | null = null;
let modal: ModalMode = { kind: "none" };
let optimisticSwitching: AccountKey | null = null;
let busy = false;
let viewMode: "provider" | "groups" = "provider";
let mobileGroupListOpen = false;
let mobileGroupToolbarCollapsed = false;
type MobileTab = "messages" | "contacts" | "me";
let mobileTab: MobileTab = "messages";
type MobileNavigationRoute =
  | { kind: "root"; tab: MobileTab }
  | { kind: "appearance"; tab: MobileTab }
  | { kind: "group"; tab: MobileTab; groupId: string };
const MOBILE_NAVIGATION_STATE_KEY = "__maamMobileNavigation";
let mobileNavigationRoute: MobileNavigationRoute = { kind: "root", tab: "messages" };
let mobileModalHistoryDepth = 0;
let mobileModalHistoryPopPending = 0;
let mobileModalReturnStack: ModalMode[] = [];
let mobileAppearanceOpen = false;
let appearanceReturnTab: MobileTab = "me";
let appearanceThemeMenuOpen = false;
type MobileTabTransition = { fromLeft: number; fromWidth: number; direction: 1 | -1 };
let mobileTabTransition: MobileTabTransition | null = null;
let mobileGroupStageEnterPending = false;
let mobileGroupListEnterPending = false;
let mobileQuickMenuOpen = false;
let mobileContactQuery = "";
let mobileMessagesQuery = "";
let mobileGroupToolsOpen = false;
const MOBILE_COLLAPSED_GROUPS_KEY = "maam.mobile.collapsedGroups";
const MOBILE_CONTACT_SECTION_ORDER_KEY = "maam.mobile.contactSectionOrder";
const MOBILE_MESSAGES_ACCOUNT_ORDER_KEY = "maam.mobile.messagesAccountOrder";
const MOBILE_CHAT_FILTER_ORDER_KEY = "maam.mobile.chatFilterOrder";
const DESKTOP_COLLAPSED_GROUPS_KEY = "maam.desktop.collapsedGroups";
const DESKTOP_PINNED_IDS_KEY = "maam.desktop.pinnedIds";
const DESKTOP_SIDEBAR_LAYOUT_KEY = "maam_desktop_sidebar_layout_v1";
const DESKTOP_RAIL_DEFAULT_W = 72;
const DESKTOP_RAIL_MIN_W = 52;
const DESKTOP_RAIL_MAX_W = 124;
const DESKTOP_RAIL_COLLAPSE_THRESHOLD = 36;
const DESKTOP_LIST_DEFAULT_W = 268;
const DESKTOP_LIST_MIN_W = 180;
const DESKTOP_LIST_MAX_W = 400;
const DESKTOP_LIST_COLLAPSE_THRESHOLD = 130;

const REPLY_SOUND_PRESETS = [
  { id: "crystal", label: "Crystal", src: "/sounds/crystal.mp3" },
  { id: "pop", label: "Bubble Pop", src: "/sounds/pop.mp3" },
  { id: "marimba", label: "Marimba", src: "/sounds/marimba.mp3" },
  { id: "piano", label: "Soft Piano", src: "/sounds/piano.mp3" },
] as const;

function resolveReplySoundPreset(id?: string | null) {
  const normalized = (id || "").trim().toLowerCase();
  return REPLY_SOUND_PRESETS.find((item) => item.id === normalized) ?? REPLY_SOUND_PRESETS[0];
}

let sharedNotifyAudioCtx: AudioContext | null = null;
let sharedNotifyAudioEl: HTMLAudioElement | null = null;
let sharedNotifyAudioStopTimer: number | null = null;
let lastReplySoundAt = 0;

function ensureNotifyAudioContext(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedNotifyAudioCtx || sharedNotifyAudioCtx.state === "closed") {
      sharedNotifyAudioCtx = new Ctor();
    }
    if (sharedNotifyAudioCtx.state === "suspended") {
      void sharedNotifyAudioCtx.resume().catch(() => {});
    }
    return sharedNotifyAudioCtx;
  } catch {
    return null;
  }
}

async function playBuiltInChime(vol: number): Promise<void> {
  const ctx = ensureNotifyAudioContext();
  if (!ctx || vol <= 0) return;
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
    }
  }
  const t0 = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(1, t0);
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, t0);
  compressor.knee.setValueAtTime(12, t0);
  compressor.ratio.setValueAtTime(6, t0);
  master.connect(compressor);
  compressor.connect(ctx.destination);

  const playNote = (
    freq: number,
    startOffset: number,
    duration: number,
    mainPeak: number,
    harmonicPeak: number
  ) => {
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, t0 + startOffset);
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, t0 + startOffset);

    g1.gain.setValueAtTime(0.0001, t0 + startOffset);
    g1.gain.exponentialRampToValueAtTime(Math.max(0.001, mainPeak), t0 + startOffset + 0.014);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + startOffset + duration);

    g2.gain.setValueAtTime(0.0001, t0 + startOffset);
    g2.gain.exponentialRampToValueAtTime(Math.max(0.001, harmonicPeak), t0 + startOffset + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + startOffset + duration * 0.85);

    osc.connect(g1);
    osc2.connect(g2);
    g1.connect(master);
    g2.connect(master);
    osc.start(t0 + startOffset);
    osc2.start(t0 + startOffset);
    osc.stop(t0 + startOffset + duration + 0.03);
    osc2.stop(t0 + startOffset + duration + 0.03);
  };

  playNote(880, 0, 0.18, 0.58 * vol, 0.24 * vol);
  playNote(1318.51, 0.11, 0.28, 0.62 * vol, 0.24 * vol);
}

function playReplyNotificationSound(
  force = false,
  override?: { volume?: number; preset?: string | null; customDataUrl?: string | null }
): void {
  const now = Date.now();
  if (!force && now - lastReplySoundAt < 1200) return;
  lastReplySoundAt = now;

  const rawVol = override?.volume ?? snapshot?.settings?.replySoundVolume ?? 85;
  const vol = Math.max(0, Math.min(100, rawVol)) / 100;
  if (vol <= 0) return;

  const customDataUrl =
    override && "customDataUrl" in override
      ? override.customDataUrl ?? null
      : snapshot?.settings?.replySoundCustomDataUrl ?? null;

  const preset = resolveReplySoundPreset(
    override && "preset" in override ? override.preset : snapshot?.settings?.replySoundPreset
  );
  const audioSrc =
    customDataUrl && customDataUrl.startsWith("data:audio/") ? customDataUrl : preset.src;

  void (async () => {
    try {
      if (sharedNotifyAudioStopTimer !== null) {
        clearTimeout(sharedNotifyAudioStopTimer);
        sharedNotifyAudioStopTimer = null;
      }
      if (sharedNotifyAudioEl) {
        sharedNotifyAudioEl.pause();
        sharedNotifyAudioEl.currentTime = 0;
      }
      const audio = new Audio(audioSrc);
      audio.volume = vol;
      sharedNotifyAudioEl = audio;
      sharedNotifyAudioStopTimer = window.setTimeout(() => {
        if (sharedNotifyAudioEl === audio) {
          audio.pause();
          audio.currentTime = 0;
        }
        sharedNotifyAudioStopTimer = null;
      }, 4000);
      await audio.play();
      return;
    } catch {
    }
    try {
      const ctx = ensureNotifyAudioContext();
      if (ctx) {
        if (ctx.state === "suspended") await ctx.resume();
        const res = await fetch(audioSrc);
        const buf = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        const gain = ctx.createGain();
        gain.gain.value = vol;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0, 0, Math.min(4, decoded.duration || 4));
        return;
      }
    } catch {
    }
    await playBuiltInChime(vol);
  })();
}

type DesktopSidebarLayout = {
  railVisible: boolean;
  listVisible: boolean;
  railWidth: number;
  listWidth: number;
};

function loadDesktopSidebarLayout(): DesktopSidebarLayout {
  const def: DesktopSidebarLayout = {
    railVisible: true,
    listVisible: true,
    railWidth: DESKTOP_RAIL_DEFAULT_W,
    listWidth: DESKTOP_LIST_DEFAULT_W,
  };
  try {
    const raw = localStorage.getItem(DESKTOP_SIDEBAR_LAYOUT_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<DesktopSidebarLayout>;
    return {
      railVisible: typeof p.railVisible === "boolean" ? p.railVisible : true,
      listVisible: typeof p.listVisible === "boolean" ? p.listVisible : true,
      railWidth:
        typeof p.railWidth === "number" && Number.isFinite(p.railWidth)
          ? Math.max(DESKTOP_RAIL_MIN_W, Math.min(DESKTOP_RAIL_MAX_W, Math.round(p.railWidth)))
          : DESKTOP_RAIL_DEFAULT_W,
      listWidth:
        typeof p.listWidth === "number" && Number.isFinite(p.listWidth)
          ? Math.max(DESKTOP_LIST_MIN_W, Math.min(DESKTOP_LIST_MAX_W, Math.round(p.listWidth)))
          : DESKTOP_LIST_DEFAULT_W,
    };
  } catch {
    return def;
  }
}

let desktopSidebarLayout: DesktopSidebarLayout = loadDesktopSidebarLayout();
let desktopLayoutAnimTimer: number | null = null;
let desktopBackendWidthRaf: number | null = null;
let lastSyncedDesktopLayoutKey = "";

function saveDesktopSidebarLayout(): void {
  try {
    localStorage.setItem(DESKTOP_SIDEBAR_LAYOUT_KEY, JSON.stringify(desktopSidebarLayout));
  } catch {
  }
}

function getEffectiveRailWidth(): number {
  return desktopSidebarLayout.railVisible ? desktopSidebarLayout.railWidth : 0;
}

function getEffectiveListWidth(): number {
  const raw = desktopSidebarLayout.listVisible ? desktopSidebarLayout.listWidth : 0;
  if (raw <= 0) return 0;
  const vw = window.innerWidth;
  if (Number.isFinite(vw) && vw > 320) {
    const rw = getEffectiveRailWidth();
    const maxList = Math.max(0, Math.floor(vw - rw - 260));
    return Math.min(raw, maxList);
  }
  return raw;
}

function getDesktopLeftPaneWidth(): number {
  return getEffectiveRailWidth() + getEffectiveListWidth();
}

const UI_ZOOM_MIN = 70;
const UI_ZOOM_MAX = 150;
const UI_ZOOM_STEP = 5;
const UI_ZOOM_PRESETS = [80, 90, 100, 110, 125] as const;

function clampUiZoomPercent(v?: number | null): number {
  const raw = Number(v);
  if (!Number.isFinite(raw)) return 100;
  return Math.max(UI_ZOOM_MIN, Math.min(UI_ZOOM_MAX, Math.round(raw)));
}

function syncAndroidDocumentZoom(zoomPercent: number): void {
  if (snapshot?.platform !== "android") return;
  const clamped = clampUiZoomPercent(zoomPercent);
  document.documentElement.style.zoom = clamped === 100 ? "" : String(clamped / 100);
}

function scheduleDesktopLayoutSyncAfterZoom(): void {
  if (!snapshot || isMobilePlatform(snapshot.platform)) return;
  lastSyncedDesktopLayoutKey = "";
  requestAnimationFrame(() => {
    syncDesktopLeftPaneWidthToBackend(true);
  });
  window.setTimeout(() => {
    lastSyncedDesktopLayoutKey = "";
    syncDesktopLeftPaneWidthToBackend(true);
  }, 80);
}

async function applyFrontendUiZoom(zoomPercent: number, persist: boolean): Promise<void> {
  const clamped = clampUiZoomPercent(zoomPercent);
  syncAndroidDocumentZoom(clamped);
  try {
    const nextSnap = await invoke<ManagerSnapshot>("set_ui_zoom", {
      zoomPercent: clamped,
      persist,
    });
    if (persist) {
      snapshot = nextSnap;
      syncViewModeFromSnapshot(nextSnap);
      if (modal.kind === "settings") {
        modal.uiZoomPercent = clamped;
      }
      rerenderPreservingScroll();
    }
  } catch {
  }
  scheduleDesktopLayoutSyncAfterZoom();
}

function syncDesktopLeftPaneWidthToBackend(immediate = false): void {
  if (!snapshot || isMobilePlatform(snapshot.platform)) return;
  const push = () => {
    desktopBackendWidthRaf = null;
    if (!snapshot || isMobilePlatform(snapshot.platform)) return;
    const stageEl = document.querySelector<HTMLElement>(".wx-stage");
    const headerEl = document.querySelector<HTMLElement>(".wx-stage-header");
    const rawWidth = stageEl
      ? stageEl.getBoundingClientRect().left
      : getDesktopLeftPaneWidth();
    const rawTop = headerEl ? headerEl.getBoundingClientRect().bottom : 52;
    const width = Number.isFinite(rawWidth) ? Math.max(0, rawWidth) : getDesktopLeftPaneWidth();
    const topOffset = Number.isFinite(rawTop) && rawTop > 0 ? rawTop : 52;
    const vw = Number.isFinite(window.innerWidth) ? window.innerWidth : 0;
    const vh = Number.isFinite(window.innerHeight) ? window.innerHeight : 0;
    const key = `${width.toFixed(1)}|${topOffset.toFixed(1)}|${vw.toFixed(1)}|${vh.toFixed(1)}`;
    if (lastSyncedDesktopLayoutKey === key) return;
    lastSyncedDesktopLayoutKey = key;
    void invoke<void>("set_desktop_left_pane_width", {
      width,
      topOffset,
      viewportWidth: vw > 0 ? vw : undefined,
      viewportHeight: vh > 0 ? vh : undefined,
    }).catch(() => {});
  };
  if (immediate) {
    if (desktopBackendWidthRaf !== null) {
      cancelAnimationFrame(desktopBackendWidthRaf);
      desktopBackendWidthRaf = null;
    }
    push();
    return;
  }
  if (desktopBackendWidthRaf === null) {
    desktopBackendWidthRaf = requestAnimationFrame(push);
  }
}

function applyDesktopSidebarDom(animate = false): void {
  const shell = document.querySelector<HTMLElement>(".desktop-shell.wx-desktop");
  if (!shell) return;
  if (desktopLayoutAnimTimer !== null) {
    clearTimeout(desktopLayoutAnimTimer);
    desktopLayoutAnimTimer = null;
  }
  if (animate) {
    shell.classList.add("wx-layout-animating");
    desktopLayoutAnimTimer = window.setTimeout(() => {
      shell.classList.remove("wx-layout-animating");
      desktopLayoutAnimTimer = null;
    }, 180);
  } else {
    shell.classList.remove("wx-layout-animating");
  }

  const rw = getEffectiveRailWidth();
  const lw = getEffectiveListWidth();
  const isMac = snapshot?.platform === "macos";
  const safePx = isMac ? 78 : 0;
  const listSearchPl = desktopSidebarLayout.listVisible ? Math.max(10, safePx - rw) : 10;
  const stageHeaderPl = desktopSidebarLayout.listVisible
    ? 16
    : Math.max(16, safePx - rw);

  shell.style.setProperty("--wx-rail-w", `${rw}px`);
  shell.style.setProperty("--wx-list-w", `${lw}px`);
  shell.style.setProperty("--wx-list-search-pl", `${listSearchPl}px`);
  shell.style.setProperty("--wx-stage-header-pl", `${stageHeaderPl}px`);

  const rail = shell.querySelector<HTMLElement>(".wx-rail");
  if (rail) {
    rail.classList.toggle("is-collapsed", !desktopSidebarLayout.railVisible);
    rail.classList.toggle("is-compact", rw > 0 && rw <= 58);
    rail.classList.toggle("is-wide", rw >= 95);
  }
  const railResizer = shell.querySelector<HTMLElement>("#wx-rail-resizer");
  if (railResizer) {
    railResizer.style.display = desktopSidebarLayout.railVisible ? "" : "none";
  }

  const listCol = shell.querySelector<HTMLElement>(".wx-middle-col");
  if (listCol) {
    listCol.classList.toggle("is-collapsed", !desktopSidebarLayout.listVisible);
    listCol.classList.toggle("is-narrow", lw > 0 && lw < 215);
  }
  const listResizer = shell.querySelector<HTMLElement>("#wx-list-resizer");
  if (listResizer) {
    listResizer.style.display = desktopSidebarLayout.listVisible ? "" : "none";
  }

  shell.querySelectorAll<HTMLElement>("[data-toggle-desktop-pane='rail']").forEach((btn) => {
    btn.classList.toggle("active", desktopSidebarLayout.railVisible);
  });
  shell.querySelectorAll<HTMLElement>("[data-toggle-desktop-pane='list']").forEach((btn) => {
    btn.classList.toggle("active", desktopSidebarLayout.listVisible);
  });
}

function loadStringSetStorage(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveStringSetStorage(key: string, values: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // ignore storage errors
  }
}

function saveStringArrayStorage(key: string, values: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {
    // ignore storage errors
  }
}

const mobileCollapsedGroups = new Set<string>(loadStringSetStorage(MOBILE_COLLAPSED_GROUPS_KEY));
let mobileContactSectionOrder = loadStringSetStorage(MOBILE_CONTACT_SECTION_ORDER_KEY);
let mobileMessagesAccountOrder = loadStringSetStorage(MOBILE_MESSAGES_ACCOUNT_ORDER_KEY);
let mobileChatFilterOrder = loadStringSetStorage(MOBILE_CHAT_FILTER_ORDER_KEY);
type DesktopTab = "chats" | "contacts" | "pools";
let chatPlatformFilter = "all";
let mobileChatFilterTransitionDirection: 1 | -1 | null = null;
let desktopTab: DesktopTab = "chats";
let desktopSearchQuery = "";
let desktopQuickMenuOpen = false;
let desktopDrawerOpen = false;
let groupTargetPopoverOpen = false;
const desktopCollapsedGroups = new Set<string>(loadStringSetStorage(DESKTOP_COLLAPSED_GROUPS_KEY));
const desktopPinnedIds = new Set<string>(loadStringSetStorage(DESKTOP_PINNED_IDS_KEY));

function canShowDesktopDrawer(): boolean {
  return desktopDrawerOpen && window.innerWidth - getDesktopLeftPaneWidth() >= 620;
}

async function setDesktopDrawerOpen(open: boolean): Promise<void> {
  desktopDrawerOpen = open;
  try {
    await invoke<void>("set_desktop_drawer_open", { open });
  } catch {
  }
  rerenderPreservingScroll();
}

function saveCollapsedMobileGroups(): void {
  saveStringSetStorage(MOBILE_COLLAPSED_GROUPS_KEY, mobileCollapsedGroups);
}

function resolveElementProviderId(el: HTMLElement | null, fallback: ProviderId): ProviderId {
  const pid =
    el?.dataset.providerId ||
    el?.closest<HTMLElement>("[data-provider-id]")?.dataset.providerId;
  return (pid as ProviderId) || fallback;
}
let lastGroupListScroll = 0;
let lastChatFilterBarScrollLeft = 0;
let pendingChatFilterIndicatorTransition: { left: number; width: number; visible: boolean } | null = null;
let shouldAnimateModal = false;
let modalOverlayScrollTop = 0;
let groupMemberPickerScrollTop = 0;
let modalCardScrollTop = 0;

function modalOverlayClass(): string {
  return shouldAnimateModal ? "inline-modal animate-in" : "inline-modal";
}
const groupDrafts: Record<string, string> = {};
const groupTargets: Record<string, AccountKey[]> = {};
const groupAutoChannels: Record<string, string[]> = {};
let newTopicConfirmGroupId: string | null = null;
type ChatScrollState = {
  scrollTop: number;
  atBottom: boolean;
};
const chatScrollStates: Record<string, ChatScrollState> = {};
const forceChatScrollBottomKeys = new Set<string>();
let groupSending = false;
let lastRenderedUpdateStage: string | null = null;
const copyingCookies = new Set<string>();
let downloadToast: DownloadNoticeEvent | null = null;
let downloadToastTimer: number | undefined;
let lastDesktopNoticeText: string | null = null;
let desktopNoticeTimer: number | undefined;
let desktopNoticeHovering = false;
let draggingAccountUuid: string | null = null;
type MobileAccountDragState = {
  row: HTMLElement;
  list: HTMLElement;
  scrollContainer: HTMLElement;
  providerId: ProviderId;
  uuid: string;
  touchId: number;
  startX: number;
  startY: number;
  offsetY: number;
  latestX: number;
  latestY: number;
  holdTimer: number;
  frame: number;
  active: boolean;
  moved: boolean;
  placeholder: HTMLDivElement | null;
  targetRow: HTMLElement | null;
  insertBefore: boolean;
};
let mobileAccountDragState: MobileAccountDragState | null = null;
let suppressedMobileAccountClick: { uuid: string; until: number } | null = null;
type MobileListReorderState = {
  item: HTMLElement;
  list: HTMLElement;
  scrollContainer: HTMLElement;
  itemSelector: string;
  getKey: (item: HTMLElement) => string | null;
  key: string;
  onCommit: (orderedKeys: string[]) => void | Promise<void>;
  touchId: number;
  startX: number;
  startY: number;
  offsetY: number;
  latestX: number;
  latestY: number;
  holdTimer: number;
  frame: number;
  active: boolean;
  moved: boolean;
  placeholder: HTMLDivElement | null;
  targetRow: HTMLElement | null;
  insertBefore: boolean;
  removeGlobalListeners: (() => void) | null;
};
let mobileListReorderState: MobileListReorderState | null = null;
let suppressedMobileListClick: { key: string; until: number } | null = null;

function clearMobileListReorder(drag: MobileListReorderState): void {
  window.clearTimeout(drag.holdTimer);
  if (drag.frame) window.cancelAnimationFrame(drag.frame);
  drag.removeGlobalListeners?.();
  drag.removeGlobalListeners = null;
  drag.targetRow?.classList.remove("mobile-reorder-target-before", "mobile-reorder-target-after");
  drag.placeholder?.remove();
  drag.item.classList.remove("mobile-reorder-dragging");
  drag.item.style.position = "";
  drag.item.style.top = "";
  drag.item.style.left = "";
  drag.item.style.width = "";
  drag.item.style.boxSizing = "";
  drag.item.style.height = "";
  drag.item.style.margin = "";
  drag.item.style.zIndex = "";
  drag.item.style.transition = "";
  drag.item.style.transform = "";
  if (mobileListReorderState === drag) mobileListReorderState = null;
}

function beginMobileListReorder(drag: MobileListReorderState): void {
  if (mobileListReorderState !== drag || !drag.item.isConnected || !drag.list.isConnected) {
    clearMobileListReorder(drag);
    return;
  }
  const rect = drag.item.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || !drag.item.parentElement) {
    clearMobileListReorder(drag);
    return;
  }
  drag.offsetY = drag.startY - rect.top;
  const placeholder = document.createElement("div");
  placeholder.className = "mobile-reorder-placeholder";
  placeholder.setAttribute("aria-hidden", "true");
  placeholder.style.height = `${rect.height}px`;
  placeholder.style.width = `${rect.width}px`;
  drag.placeholder = placeholder;
  drag.item.parentElement.insertBefore(placeholder, drag.item);
  drag.item.classList.add("mobile-reorder-dragging");
  drag.item.style.position = "fixed";
  drag.item.style.top = `${rect.top}px`;
  drag.item.style.left = `${rect.left}px`;
  drag.item.style.width = `${rect.width}px`;
  drag.item.style.height = `${rect.height}px`;
  drag.item.style.boxSizing = "border-box";
  drag.item.style.margin = "0";
  drag.item.style.zIndex = "50";
  drag.item.style.transition = "none";
  drag.item.style.transform = "translate3d(0, 0, 0) scale(1.015)";
  drag.active = true;
  drag.frame = window.requestAnimationFrame(() => animateMobileListReorder(drag));
}

function animateMobileListReorder(drag: MobileListReorderState): void {
  if (mobileListReorderState !== drag || !drag.active || !drag.item.isConnected) {
    clearMobileListReorder(drag);
    return;
  }
  drag.item.style.transform = `translate3d(0, ${drag.latestY - drag.startY}px, 0) scale(1.015)`;
  if (drag.moved) {
    const bounds = drag.scrollContainer.getBoundingClientRect();
    if (drag.latestY < bounds.top + 34) drag.scrollContainer.scrollTop -= 7;
    else if (drag.latestY > bounds.bottom - 34) drag.scrollContainer.scrollTop += 7;
  }

  const bounds = drag.list.getBoundingClientRect();
  const items = Array.from(drag.list.querySelectorAll<HTMLElement>(drag.itemSelector))
    .filter((item) => item !== drag.item);
  let target: HTMLElement | null = null;
  let insertBefore = true;
  if (drag.latestY >= bounds.top && drag.latestY <= bounds.bottom) {
    const hit = document.elementFromPoint(drag.latestX, drag.latestY)
      ?.closest<HTMLElement>(drag.itemSelector) ?? null;
    if (hit && hit !== drag.item && drag.list.contains(hit)) {
      target = hit;
      const rect = hit.getBoundingClientRect();
      insertBefore = drag.latestY < rect.top + rect.height / 2;
    } else {
      for (const item of items) {
        const rect = item.getBoundingClientRect();
        target = item;
        if (drag.latestY < rect.top + rect.height / 2) {
          insertBefore = true;
          break;
        }
        insertBefore = false;
      }
    }
  }
  if (drag.targetRow !== target || drag.insertBefore !== insertBefore) {
    drag.targetRow?.classList.remove("mobile-reorder-target-before", "mobile-reorder-target-after");
    drag.targetRow = target;
    drag.insertBefore = insertBefore;
    if (target) target.classList.add(insertBefore ? "mobile-reorder-target-before" : "mobile-reorder-target-after");
  }
  drag.frame = window.requestAnimationFrame(() => animateMobileListReorder(drag));
}

function bindMobileLongPressReorder(
  item: HTMLElement,
  handle: HTMLElement,
  list: HTMLElement,
  itemSelector: string,
  getKey: (item: HTMLElement) => string | null,
  onCommit: (orderedKeys: string[]) => void | Promise<void>,
  canStart: () => boolean
): void {
  item.addEventListener("click", (event) => {
    if (suppressedMobileListClick?.key !== getKey(item) || Date.now() > suppressedMobileListClick.until) return;
    suppressedMobileListClick = null;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  handle.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || !canStart() || mobileAccountDragState || mobileListReorderState) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("button, a, input, select, textarea")) return;
    const touch = event.changedTouches[0];
    const key = getKey(item);
    if (!touch || !key) return;
    const scrollContainer = item.closest<HTMLElement>(".mobile-im-scroll") ?? list;
    const drag: MobileListReorderState = {
      item,
      list,
      scrollContainer,
      itemSelector,
      getKey,
      key,
      onCommit,
      touchId: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      offsetY: 0,
      latestX: touch.clientX,
      latestY: touch.clientY,
      holdTimer: 0,
      frame: 0,
      active: false,
      moved: false,
      placeholder: null,
      targetRow: null,
      insertBefore: true,
      removeGlobalListeners: null,
    };
    mobileListReorderState = drag;
    drag.holdTimer = window.setTimeout(() => beginMobileListReorder(drag), 440);
    const onTouchMove = (event: TouchEvent): void => {
      if (mobileListReorderState !== drag) return;
      if (event.touches.length > 1) {
        clearMobileListReorder(drag);
        return;
      }
      const touch = Array.from(event.changedTouches).find((entry) => entry.identifier === drag.touchId) ??
        Array.from(event.touches).find((entry) => entry.identifier === drag.touchId);
      if (!touch) return;
      drag.latestX = touch.clientX;
      drag.latestY = touch.clientY;
      const distance = Math.hypot(drag.latestX - drag.startX, drag.latestY - drag.startY);
      if (!drag.active) {
        if (distance > 9) clearMobileListReorder(drag);
        return;
      }
      event.preventDefault();
      if (distance > 6) drag.moved = true;
    };
    const onTouchEnd = (event: TouchEvent): void => {
      if (mobileListReorderState !== drag) return;
      const touch = Array.from(event.changedTouches).find((entry) => entry.identifier === drag.touchId);
      if (!touch) return;
      drag.latestX = touch.clientX;
      drag.latestY = touch.clientY;
      if (Math.hypot(drag.latestX - drag.startX, drag.latestY - drag.startY) > 6) drag.moved = true;
      const target = drag.targetRow;
      if (!drag.active || !drag.moved || !target || !drag.list.contains(target) || !canStart()) {
        clearMobileListReorder(drag);
        return;
      }
      const targetKey = getKey(target);
      if (!targetKey || target === item) {
        clearMobileListReorder(drag);
        return;
      }
      const cardsBefore = Array.from(drag.list.querySelectorAll<HTMLElement>(itemSelector));
      const startTops = new Map<HTMLElement, number>();
      for (const card of cardsBefore) {
        startTops.set(card, card === item ? drag.latestY - drag.offsetY : card.getBoundingClientRect().top);
      }
      window.clearTimeout(drag.holdTimer);
      if (drag.frame) window.cancelAnimationFrame(drag.frame);
      drag.removeGlobalListeners?.();
      drag.removeGlobalListeners = null;
      drag.targetRow?.classList.remove("mobile-reorder-target-before", "mobile-reorder-target-after");
      drag.placeholder?.remove();
      item.classList.remove("mobile-reorder-dragging");
      item.style.position = "";
      item.style.top = "";
      item.style.left = "";
      item.style.width = "";
      item.style.boxSizing = "";
      item.style.height = "";
      item.style.margin = "";
      item.style.zIndex = "";
      item.style.transition = "";
      item.style.transform = "";
      drag.list.insertBefore(item, drag.insertBefore ? target : target.nextSibling);
      mobileListReorderState = null;

      const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200;
      if (duration > 0) {
        const animatedItems: HTMLElement[] = [];
        const cardsAfter = Array.from(drag.list.querySelectorAll<HTMLElement>(itemSelector));
        for (const card of cardsAfter) {
          const startTop = startTops.get(card);
          if (startTop === undefined) continue;
          const deltaY = startTop - card.getBoundingClientRect().top;
          if (Math.abs(deltaY) < 0.5) continue;
          card.style.transition = "none";
          card.style.transform = `translate3d(0, ${deltaY}px, 0)`;
          animatedItems.push(card);
        }
        void drag.list.offsetHeight;
        window.requestAnimationFrame(() => {
          for (const card of animatedItems) {
            card.style.transition = `transform ${duration}ms cubic-bezier(0.22, 0.72, 0.18, 1)`;
            card.style.transform = "translate3d(0, 0, 0)";
          }
          window.setTimeout(() => {
            for (const card of animatedItems) {
              card.style.transition = "";
              card.style.transform = "";
            }
          }, duration + 40);
        });
      }
      suppressedMobileListClick = { key: drag.key, until: Date.now() + 700 };
      const orderedKeys = Array.from(drag.list.querySelectorAll<HTMLElement>(itemSelector))
        .map((card) => getKey(card))
        .filter((key): key is string => Boolean(key));
      void drag.onCommit(orderedKeys);
    };
    const onTouchCancel = (event: TouchEvent): void => {
      if (mobileListReorderState !== drag) return;
      if (Array.from(event.changedTouches).some((entry) => entry.identifier === drag.touchId)) {
        clearMobileListReorder(drag);
      }
    };
    handle.addEventListener("touchmove", onTouchMove, { passive: false });
    handle.addEventListener("touchend", onTouchEnd, { passive: true });
    handle.addEventListener("touchcancel", onTouchCancel, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
    window.addEventListener("touchcancel", onTouchCancel, { passive: true, capture: true });
    drag.removeGlobalListeners = () => {
      window.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("touchend", onTouchEnd, true);
      window.removeEventListener("touchcancel", onTouchCancel, true);
    };
  }, { passive: true });
}

function clearMobileAccountDrag(drag: MobileAccountDragState): void {
  window.clearTimeout(drag.holdTimer);
  if (drag.frame) window.cancelAnimationFrame(drag.frame);
  drag.targetRow?.classList.remove("drag-over-top", "drag-over-bottom");
  drag.placeholder?.remove();
  drag.row.classList.remove("dragging", "mobile-dragging");
  drag.row.style.position = "";
  drag.row.style.top = "";
  drag.row.style.left = "";
  drag.row.style.width = "";
  drag.row.style.boxSizing = "";
  drag.row.style.margin = "";
  drag.row.style.zIndex = "";
  drag.row.style.transition = "";
  drag.row.style.transform = "";
  if (mobileAccountDragState === drag) mobileAccountDragState = null;
}

function beginMobileAccountDrag(drag: MobileAccountDragState): void {
  if (mobileAccountDragState !== drag || !drag.row.isConnected || !drag.list.isConnected) {
    clearMobileAccountDrag(drag);
    return;
  }
  const rect = drag.row.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || !drag.row.parentElement) {
    clearMobileAccountDrag(drag);
    return;
  }
  drag.offsetY = drag.startY - rect.top;
  const placeholder = document.createElement("div");
  placeholder.className = "account-row-placeholder";
  placeholder.setAttribute("aria-hidden", "true");
  placeholder.style.height = `${rect.height}px`;
  placeholder.style.width = `${rect.width}px`;
  drag.placeholder = placeholder;
  drag.row.parentElement.insertBefore(placeholder, drag.row);
  drag.row.classList.add("dragging", "mobile-dragging");
  drag.row.style.position = "fixed";
  drag.row.style.top = `${rect.top}px`;
  drag.row.style.left = `${rect.left}px`;
  drag.row.style.width = `${rect.width}px`;
  drag.row.style.boxSizing = "border-box";
  drag.row.style.margin = "0";
  drag.row.style.zIndex = "50";
  drag.row.style.transition = "none";
  drag.row.style.transform = "translate3d(0, 0, 0) scale(1.015)";
  drag.active = true;
  suppressedMobileAccountClick = { uuid: drag.uuid, until: Date.now() + 700 };
  drag.frame = window.requestAnimationFrame(() => animateMobileAccountDrag(drag));
}

function animateMobileAccountDrag(drag: MobileAccountDragState): void {
  if (mobileAccountDragState !== drag || !drag.active || !drag.row.isConnected) {
    clearMobileAccountDrag(drag);
    return;
  }
  drag.row.style.transform = `translate3d(0, ${drag.latestY - drag.startY}px, 0) scale(1.015)`;
  if (drag.moved) {
    const bounds = drag.scrollContainer.getBoundingClientRect();
    if (drag.latestY < bounds.top + 34) drag.scrollContainer.scrollTop -= 7;
    else if (drag.latestY > bounds.bottom - 34) drag.scrollContainer.scrollTop += 7;
  }

  const bounds = drag.list.getBoundingClientRect();
  let target: HTMLElement | null = null;
  let insertBefore = true;
  if (drag.latestY >= bounds.top && drag.latestY <= bounds.bottom) {
    const hit = document.elementFromPoint(drag.latestX, drag.latestY)
      ?.closest<HTMLElement>(".account-row[data-switch-uuid]") ?? null;
    if (hit && hit !== drag.row && drag.list.contains(hit)) {
      target = hit;
      const rect = hit.getBoundingClientRect();
      insertBefore = drag.latestY < rect.top + rect.height / 2;
    } else {
      const cards = Array.from(drag.list.querySelectorAll<HTMLElement>(".account-row[data-switch-uuid]"))
        .filter((card) => card !== drag.row);
      for (const card of cards) {
        const rect = card.getBoundingClientRect();
        target = card;
        if (drag.latestY < rect.top + rect.height / 2) {
          insertBefore = true;
          break;
        }
        insertBefore = false;
      }
    }
  }
  if (drag.targetRow !== target || drag.insertBefore !== insertBefore) {
    drag.targetRow?.classList.remove("drag-over-top", "drag-over-bottom");
    drag.targetRow = target;
    drag.insertBefore = insertBefore;
    if (target) target.classList.add(insertBefore ? "drag-over-top" : "drag-over-bottom");
  }
  drag.frame = window.requestAnimationFrame(() => animateMobileAccountDrag(drag));
}

function clearDesktopNoticeTimer(): void {
  if (desktopNoticeTimer !== undefined) {
    window.clearTimeout(desktopNoticeTimer);
    desktopNoticeTimer = undefined;
  }
}

function dismissDesktopNoticeNow(): void {
  clearDesktopNoticeTimer();
  desktopNoticeHovering = false;
  lastDesktopNoticeText = null;
  if (snapshot?.notice) {
    snapshot = { ...snapshot, notice: null };
    rerenderPreservingScroll();
  }
  void invoke("dismiss_notice").catch(() => {});
}

function scheduleDesktopNoticeDismiss(text: string): void {
  clearDesktopNoticeTimer();
  const isErr = /\u5931\u8d25|\u9519\u8bef|\u5f02\u5e38|\u62d2\u7edd|\u65e0\u6cd5|\u5931\u6548|\u8d85\u65f6/.test(text);
  const delayMs = isErr ? 5000 : 2800;
  desktopNoticeTimer = window.setTimeout(() => {
    desktopNoticeTimer = undefined;
    if (desktopNoticeHovering) return;
    if (snapshot?.notice?.trim() === text) {
      dismissDesktopNoticeNow();
    }
  }, delayMs);
}

function syncDesktopNoticeAutoDismiss(state: ManagerSnapshot): void {
  const cur = state.notice?.trim() || null;
  if (!cur) {
    clearDesktopNoticeTimer();
    desktopNoticeHovering = false;
    lastDesktopNoticeText = null;
    return;
  }
  if (cur !== lastDesktopNoticeText) {
    lastDesktopNoticeText = cur;
    desktopNoticeHovering = false;
    scheduleDesktopNoticeDismiss(cur);
  }
}

function renderDesktopNoticeToast(state: ManagerSnapshot): string {
  const text = state.notice?.trim();
  if (!text) return "";
  const isErr = /\u5931\u8d25|\u9519\u8bef|\u5f02\u5e38|\u62d2\u7edd|\u65e0\u6cd5|\u5931\u6548|\u8d85\u65f6/.test(text);
  return `
    <div id="wx-top-toast" class="wx-top-toast ${isErr ? "is-error" : "is-info"}" role="status" aria-live="polite">
      <span class="wx-top-toast-dot" aria-hidden="true"></span>
      <span class="wx-top-toast-text" title="${escapeHtml(text)}">${escapeHtml(text)}</span>
      <button id="dismiss-notice-btn" class="wx-top-toast-close" type="button" title="Dismiss notice" aria-label="Dismiss notice">×</button>
    </div>
  `;
}

function clearDownloadToastTimer(): void {
  if (downloadToastTimer !== undefined) {
    window.clearTimeout(downloadToastTimer);
    downloadToastTimer = undefined;
  }
}

function scheduleDownloadToastDismiss(): void {
  clearDownloadToastTimer();
  if (!downloadToast || downloadToast.status === "started") return;
  downloadToastTimer = window.setTimeout(() => {
    downloadToast = null;
    rerenderPreservingScroll();
  }, 12000);
}

const updateState: {
  checking: boolean;
  installing: boolean;
  result: UpdateCheckResult | null;
  progress: UpdateProgressEvent | null;
  error: string | null;
  outcomeStatus: string | null;
  outcomeMessage: string | null;
  lastCheckedAt: number;
  lastFailedAt: number;
} = {
  checking: false,
  installing: false,
  result: null,
  progress: null,
  error: null,
  outcomeStatus: null,
  outcomeMessage: null,
  lastCheckedAt: 0,
  lastFailedAt: 0,
};

const scrollOffsets: Record<string, number> = {};

function toggleDesktopPin(itemId: string): void {
  if (desktopPinnedIds.has(itemId)) {
    desktopPinnedIds.delete(itemId);
  } else {
    desktopPinnedIds.add(itemId);
  }
  saveStringSetStorage(DESKTOP_PINNED_IDS_KEY, desktopPinnedIds);
}

function toggleDesktopCollapsedGroup(groupKey: string): void {
  if (desktopCollapsedGroups.has(groupKey)) {
    desktopCollapsedGroups.delete(groupKey);
  } else {
    desktopCollapsedGroups.add(groupKey);
  }
  saveStringSetStorage(DESKTOP_COLLAPSED_GROUPS_KEY, desktopCollapsedGroups);
}

type AccountPresenceState = "online" | "low" | "limited" | "offline" | "unknown";

function resolveAccountPresence(
  state: ManagerSnapshot,
  acc: AccountRecord
): {
  state: AccountPresenceState;
  label: string;
  resetText: string;
} {
  const pageError = findAccountPageError(state, acc);
  if (acc.authState === "logged_out" || Boolean(pageError)) {
    return {
      state: "offline",
      label: pageError ? "Error" : "Sign-in required",
      resetText: "",
    };
  }
  const quotaState = resolveQuotaState(acc);
  const resetText = formatShortResetText(acc.quotaDetail?.planSubtext ?? null);
  if (quotaState.status === "critical") {
    return {
      state: "limited",
      label: quotaState.label || "Quota reached",
      resetText,
    };
  }
  if (quotaState.status === "low") {
    return {
      state: "low",
      label: quotaState.label || "Low",
      resetText,
    };
  }
  if (acc.authState === "authenticated") {
    return {
      state: "online",
      label: "Online",
      resetText,
    };
  }
  return {
    state: "unknown",
    label: "Checking…",
    resetText,
  };
}

function renderPresencePip(presence: { state: AccountPresenceState; label: string; resetText: string }): string {
  const title = presence.resetText
    ? `${presence.label} · ${presence.resetText}`
    : presence.label;
  if (presence.state === "limited") {
    return `<span class="wx-presence-dot limited" title="${escapeHtml(title)}">Limited</span>`;
  }
  if (presence.state === "offline") {
    return `<span class="wx-presence-dot offline" title="${escapeHtml(title)}">!</span>`;
  }
  if (presence.state === "low") {
    return `<span class="wx-presence-dot low" title="${escapeHtml(title)}"></span>`;
  }
  if (presence.state === "online") {
    return `<span class="wx-presence-dot online" title="${escapeHtml(title)}"></span>`;
  }
  return `<span class="wx-presence-dot unknown" title="${escapeHtml(title)}"></span>`;
}

type SidebarQuotaTone = "normal" | "extra" | "low" | "limited";

interface SidebarQuotaSummary {
  tone: SidebarQuotaTone;
  barPct: number | null;
  wideText: string;
  narrowText: string;
  resetText: string;
  title: string;
}

function formatCompactSidebarReset(raw: string | null): string {
  const short = formatShortResetText(raw);
  if (!short) return "";
  if (!/(\u91cd\u7f6e|\u6709\u6548|\u540e|\u5929|\u5c0f\u65f6|\u5206|\u79d2|reset|expire|valid|\d)/i.test(short)) {
    return "";
  }
  return short.replace(/^\u7ea6\s*/, "").trim();
}

function buildSidebarQuotaSummary(
  acc: AccountRecord,
  presence: { state: AccountPresenceState; label: string; resetText: string },
  quotaState: { status: QuotaStatus; label: string; extraDepleted: boolean }
): SidebarQuotaSummary | null {
  if (presence.state === "offline") return null;
  const d = acc.quotaDetail;
  const hasAnyQuota = Boolean(
    d || (acc.quotaText && acc.quotaText.trim()) || typeof acc.quotaPercent === "number"
  );
  if (!hasAnyQuota) return null;

  const tone: SidebarQuotaTone =
    presence.state === "limited"
      ? "limited"
      : quotaState.status === "extra"
        ? "extra"
        : quotaState.status === "low" || presence.state === "low"
          ? "low"
          : "normal";

  const resetText = formatCompactSidebarReset(d?.planSubtext ?? null);

  if (tone === "limited") {
    const limitedLabel =
      quotaState.label && quotaState.label !== t("Used up") ? quotaState.label : t("At limit");
    return {
      tone: "limited",
      barPct: 100,
      wideText: limitedLabel,
      narrowText: t("At limit"),
      resetText,
      title: [acc.quotaText || limitedLabel, d?.planSubtext].filter(Boolean).join(" · "),
    };
  }

  if (d) {
    const extraIsCap = Boolean(d.extraLabel && /\u6708|\u5468|monthly|weekly/i.test(d.extraLabel));
    if (extraIsCap) {
      const primaryPct =
        typeof d.planUsedPercent === "number"
          ? Math.max(0, Math.min(100, d.planUsedPercent))
          : null;
      const secondaryPct =
        typeof d.extraUsedPercent === "number"
          ? Math.max(0, Math.min(100, d.extraUsedPercent))
          : null;
      const primaryKey = /5\u5c0f\u65f6|5h/i.test(d.planLabel) ? "5h {0}%" : "Day {0}%";
      const secondaryKey = /\u5468|weekly/i.test(d.extraLabel || "") ? "Wk {0}%" : "Mo {0}%";
      const parts: string[] = [];
      if (primaryPct !== null) parts.push(t(primaryKey, primaryPct));
      if (secondaryPct !== null) parts.push(t(secondaryKey, secondaryPct));
      const fallback = splitQuotaValue(d.planValue).main || acc.quotaText || "";
      const wideText = parts.length > 0 ? parts.join(" · ") : fallback;
      const narrowText = primaryPct !== null ? t(primaryKey, primaryPct) : fallback;
      return {
        tone,
        barPct: primaryPct,
        wideText,
        narrowText,
        resetText,
        title: [acc.quotaText || wideText, d.planSubtext].filter(Boolean).join(" · "),
      };
    }

    if (quotaState.status === "extra") {
      const shortExtra = formatShortExtraText(d, quotaState.extraDepleted) || t("Using extra");
      const extraPct =
        typeof d.extraUsedPercent === "number"
          ? Math.max(0, Math.min(100, d.extraUsedPercent))
          : null;
      return {
        tone: "extra",
        barPct: extraPct ?? 100,
        wideText: shortExtra,
        narrowText: extraPct !== null ? t("Extra {0}%", extraPct) : t("Using extra"),
        resetText: formatCompactSidebarReset(d.extraSubtext ?? d.planSubtext ?? null),
        title:
          [d.extraLabel, d.extraValue, d.extraSubtext].filter(Boolean).join(" · ") || shortExtra,
      };
    }

    if (typeof d.planUsedPercent === "number") {
      const usedPct = Math.max(0, Math.min(100, d.planUsedPercent));
      const hasUsableExtra =
        Boolean(d.extraLabel || d.extraValue || d.extraUsedPercent !== null) &&
        !quotaState.extraDepleted;
      const baseText = t("Used {0}%", usedPct);
      const wideText = hasUsableExtra ? `${baseText} · ${t("+Extra")}` : baseText;
      return {
        tone,
        barPct: usedPct,
        wideText,
        narrowText: `${usedPct}%`,
        resetText,
        title: [acc.quotaText || wideText, d.planSubtext].filter(Boolean).join(" · "),
      };
    }

    const parsedMain = splitQuotaValue(d.planValue).main || acc.quotaText || "";
    const pct =
      typeof acc.quotaPercent === "number"
        ? Math.max(0, Math.min(100, acc.quotaPercent))
        : null;
    return {
      tone,
      barPct: pct,
      wideText: parsedMain,
      narrowText: parsedMain,
      resetText,
      title: [acc.quotaText || parsedMain, d.planSubtext].filter(Boolean).join(" · "),
    };
  }

  const remPct =
    typeof acc.quotaPercent === "number"
      ? Math.max(0, Math.min(100, acc.quotaPercent))
      : null;
  const usedBar = remPct !== null ? Math.max(0, Math.min(100, 100 - remPct)) : null;
  const text =
    (acc.quotaText || "").trim() || (usedBar !== null ? t("Used {0}%", usedBar) : "");
  if (!text) return null;
  return {
    tone,
    barPct: usedBar,
    wideText: text,
    narrowText: usedBar !== null ? `${usedBar}%` : text,
    resetText: "",
    title: text,
  };
}

function renderSidebarQuotaStrip(acc: AccountRecord, summary: SidebarQuotaSummary | null): string {
  if (!summary) return "";
  const barHtml =
    summary.barPct !== null
      ? `<span class="wx-quota-bar ${summary.tone}"><i style="width:${summary.barPct}%"></i></span>`
      : "";
  const resetHtml = summary.resetText
    ? `<span class="wx-quota-reset">${escapeHtml(summary.resetText)}</span>`
    : "";
  return `
    <div class="wx-quota-strip ${summary.tone}" data-quota-hover-provider="${escapeHtml(acc.providerId)}" data-quota-hover-uuid="${escapeHtml(acc.uuid)}">
      ${barHtml}
      <span class="wx-quota-text wx-quota-text-wide">${escapeHtml(summary.wideText)}</span>
      <span class="wx-quota-text wx-quota-text-narrow">${escapeHtml(summary.narrowText)}</span>
      ${resetHtml}
    </div>
  `;
}

let activeQuotaHoverKey = "";
let activeQuotaHoverHtml = "";
let suppressQuotaScrollHideUntil = 0;

function hideQuotaHoverPopover(): void {
  activeQuotaHoverKey = "";
  activeQuotaHoverHtml = "";
  const el = document.querySelector<HTMLElement>("#wx-quota-hover-popover");
  if (el) {
    el.style.display = "none";
  }
}

function showQuotaHoverPopover(stripEl: HTMLElement, fromRerender = false): void {
  if (!snapshot || isMobilePlatform(snapshot.platform) || modal.kind !== "none") {
    hideQuotaHoverPopover();
    return;
  }
  const providerId = stripEl.dataset.quotaHoverProvider;
  const uuid = stripEl.dataset.quotaHoverUuid;
  if (!providerId || !uuid) {
    hideQuotaHoverPopover();
    return;
  }
  const acc = snapshot.accounts.find((a) => a.providerId === providerId && a.uuid === uuid);
  if (!acc || (!acc.quotaDetail && !acc.quotaText)) {
    hideQuotaHoverPopover();
    return;
  }
  const key = `${providerId}:${uuid}`;

  let pop = document.querySelector<HTMLElement>("#wx-quota-hover-popover");
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "wx-quota-hover-popover";
    pop.className = "wx-quota-popover";
    document.body.appendChild(pop);
  }

  const prov = snapshot.providers.find((p) => p.id === acc.providerId);
  const quotaState = resolveQuotaState(acc);
  const presence = resolveAccountPresence(snapshot, acc);
  const badgeTone =
    presence.state === "limited"
      ? "limited"
      : quotaState.status === "extra"
        ? "extra"
        : quotaState.status === "low" || presence.state === "low"
          ? "low"
          : "normal";
  const badgeText =
    badgeTone === "limited"
      ? t("At limit")
      : badgeTone === "extra"
        ? t("Using extra")
        : badgeTone === "low"
          ? t("Low quota")
          : t("Available");
  const detailHtml = acc.quotaDetail
    ? `${renderQuotaDetailPanel(acc.quotaDetail, quotaState.status, quotaState.extraDepleted)}${
        acc.quotaDetail.extraSubtext
          ? `<div class="wx-quota-popover-note">${escapeHtml(acc.quotaDetail.extraSubtext)}</div>`
          : ""
      }`
    : `<div class="wx-quota-popover-fallback">${escapeHtml(acc.quotaText || "")}</div>`;

  const nextHtml = `
    <div class="wx-quota-popover-head">
      <div class="wx-quota-popover-title-wrap">
        <span class="wx-quota-popover-title">${escapeHtml(acc.alias)}</span>
        <span class="wx-quota-popover-sub">${escapeHtml(prov?.shortName ?? acc.providerId)}</span>
      </div>
      <span class="wx-quota-popover-badge ${badgeTone}"><i></i>${escapeHtml(badgeText)}</span>
    </div>
    <div class="wx-quota-popover-body">${detailHtml}</div>
  `;

  const rowRect = (stripEl.closest<HTMLElement>(".wx-chat-row, .wx-contact-row") || stripEl).getBoundingClientRect();
  const middleCol = stripEl.closest<HTMLElement>(".wx-middle-col");
  const colRect = middleCol?.getBoundingClientRect() ?? rowRect;
  const left = Math.max(8, Math.round(colRect.left + 8));
  const width = Math.max(168, Math.round(colRect.width - 16));
  const wasVisible = pop.style.display === "block" && pop.style.visibility !== "hidden";

  if (wasVisible && activeQuotaHoverKey === key && activeQuotaHoverHtml === nextHtml && !fromRerender) {
    return;
  }

  activeQuotaHoverKey = key;
  if (activeQuotaHoverHtml !== nextHtml) {
    pop.innerHTML = nextHtml;
    activeQuotaHoverHtml = nextHtml;
  }

  pop.style.left = `${left}px`;
  pop.style.width = `${width}px`;
  if (!wasVisible) {
    pop.style.visibility = "hidden";
    pop.style.display = "block";
  }

  const popHeight = pop.offsetHeight || 96;
  const top =
    rowRect.bottom + 6 + popHeight <= window.innerHeight - 8
      ? Math.round(rowRect.bottom + 6)
      : Math.max(8, Math.round(rowRect.top - popHeight - 6));
  pop.style.top = `${top}px`;
  pop.style.visibility = "visible";
}

function renderGroupAvatarGrid(
  state: ManagerSnapshot,
  group: GroupChatRecord,
  sizeClass = ""
): string {
  const members = group.members.slice(0, 4);
  if (members.length === 0) {
    return `<div class="wx-group-grid-empty ${sizeClass}">Group</div>`;
  }
  const cells = members
    .map((m) => {
      const meta = resolveMemberMeta(state, m);
      const avUrl = resolveAccountAvatarUrl(meta.acc);
      if (avUrl) {
        return `<span class="wx-gg-cell"><img src="${escapeHtml(avUrl)}" alt="" /></span>`;
      }
      const ch = Array.from((meta.alias || "A").trim())[0] || "A";
      const pid = m.providerId;
      const tone =
        pid === "cue"
          ? "cue"
          : pid === "muse"
            ? "muse"
            : pid === "api" || pid === "cli"
              ? "ext"
              : "default";
      return `<span class="wx-gg-cell ${tone}">${escapeHtml(ch.toUpperCase())}</span>`;
    })
    .join("");
  return `<div class="wx-group-grid count-${members.length} ${sizeClass}">${cells}</div>`;
}

async function openCommunityModal(force = false): Promise<void> {
  await setModal({ kind: "community", loading: true, data: null });
  try {
    const data = await invoke<CommunityQrInfo>("get_community_qr", { force });
    if (modal.kind === "community") {
      modal = { kind: "community", loading: false, data };
      rerenderPreservingScroll();
    }
  } catch (err) {
    if (modal.kind === "community") {
      modal = { kind: "community", loading: false, data: null, error: String(err) };
      rerenderPreservingScroll();
    }
  }
}


function renderDesktopLeftRail(state: ManagerSnapshot): string {
  const poolCount = (state.proxyPools ?? []).length;
  const enabledProviders = new Set(state.providers.filter((p) => p.enabled).map((p) => p.id));
  const anyGroupNeedsAuth = state.groupChats.some(groupHasNeedsAuth);
  const needsAuthCount = state.accounts.filter(
    (a) =>
      enabledProviders.has(a.providerId) &&
      (a.authState === "logged_out" || Boolean(findAccountPageError(state, a)))
  ).length;
  const unreadTotal = totalUnreadCount();
  const badgeCount = unreadTotal > 0 ? unreadTotal : (anyGroupNeedsAuth ? 1 : 0) + needsAuthCount;

  return `
    <aside class="wx-rail" data-wx-drag="1">
      <div class="wx-rail-drag-spacer" data-wx-drag="1"></div>
      <div class="wx-rail-brand" data-wx-drag="1" title="Multi-account AI assistant workspace">
        <img src="/logos/app-logo.svg" alt="Multi-Agent Account Manager" class="wx-rail-brand-img" draggable="false" />
      </div>
      <nav class="wx-rail-nav" aria-label="Main navigation">
        <button class="wx-rail-btn ${desktopTab === "chats" ? "active" : ""}" data-desktop-tab="chats" title="Messages and chats" type="button">
          <span class="wx-rail-icon">
            ${ICON_CHAT_BUBBLE}
            ${badgeCount > 0 ? `<span class="wx-badge-dot">${badgeCount > 99 ? "99+" : badgeCount}</span>` : ""}
          </span>
          <span class="wx-rail-label">Chats</span>
        </button>
        <button class="wx-rail-btn ${desktopTab === "contacts" ? "active" : ""}" data-desktop-tab="contacts" title="Contacts (AI platforms and accounts)" type="button">
          <span class="wx-rail-icon">${ICON_CONTACTS_RAIL}</span>
          <span class="wx-rail-label">Contacts</span>
        </button>
        <button class="wx-rail-btn ${desktopTab === "pools" ? "active" : ""}" data-desktop-tab="pools" title="Proxy pool routing" type="button">
          <span class="wx-rail-icon">
            ${ICON_POOL_RAIL}
            ${poolCount > 0 ? `<span class="wx-rail-count-pill">${poolCount}</span>` : ""}
          </span>
          <span class="wx-rail-label">Proxy pools</span>
        </button>
      </nav>
      <div class="wx-rail-footer">
        <button id="sync-btn" class="wx-rail-util-btn" title="Encrypted cross-device sync" type="button">
          ${ICON_SYNC}
          <span>Sync</span>
        </button>
        <button id="theme-toggle-btn" class="wx-rail-util-btn" title="Theme: ${themeLabel(themeMode)} (click to switch)" type="button">
          ${themeIcon(themeMode)}
          <span>${themeLabel(themeMode)}</span>
        </button>
        <button id="check-update-btn" class="wx-rail-util-btn ${updateState.result?.hasUpdate ? "has-update" : ""}" title="${updateState.result?.hasUpdate ? `New version available v${escapeHtml(updateState.result.latestVersion)} (click to update)` : "Check for updates"}" type="button">
          ${ICON_UPDATE}
          <span>${updateState.result?.hasUpdate ? "New" : "Update"}</span>
          ${updateState.result?.hasUpdate ? `<span class="update-dot" aria-hidden="true"></span>` : ""}
        </button>
        <button id="settings-btn" class="wx-rail-util-btn ${state.globalShortcutError ? "has-warn" : ""}" title="${state.globalShortcutError ? escapeHtml(state.globalShortcutError) : "Tray and global shortcut settings"}" type="button">
          ${ICON_SETTINGS}
          <span>Settings</span>
          ${state.globalShortcutError ? `<span class="warn-dot" aria-hidden="true"></span>` : ""}
        </button>
      </div>
    </aside>
    <div id="wx-rail-resizer" class="wx-col-resizer wx-rail-resizer" title="Drag to resize navigation (double-click to reset; drag fully left to hide)"></div>
  `;
}

function renderDesktopPaneToggleGroup(): string {
  return `
    <div class="wx-pane-toggle-group" role="group" aria-label="Sidebar controls">
      <button class="wx-pane-toggle-btn ${desktopSidebarLayout.railVisible ? "active" : ""}" data-toggle-desktop-pane="rail" title="${desktopSidebarLayout.railVisible ? "Collapse navigation and settings" : "Expand navigation and settings"}" type="button">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="8.5" y1="3" x2="8.5" y2="21"/></svg>
        <span>Navigation</span>
      </button>
      <button class="wx-pane-toggle-btn ${desktopSidebarLayout.listVisible ? "active" : ""}" data-toggle-desktop-pane="list" title="${desktopSidebarLayout.listVisible ? "Collapse account and chat list" : "Expand account and chat list"}" type="button">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="11.5" y1="3" x2="11.5" y2="21"/></svg>
        <span>List</span>
      </button>
    </div>
  `;
}

function renderDesktopQuickMenu(state: ManagerSnapshot): string {
  if (!desktopQuickMenuOpen) return "";
  const enabledProviders = state.providers.filter((p) => p.enabled);
  return `
    <div id="desktop-quick-backdrop" class="wx-plus-backdrop"></div>
    <div class="wx-plus-menu" role="menu">
      <button class="wx-plus-item" data-desktop-quick-action="create-group" type="button">
        <span class="wx-plus-icon">${ICON_GROUP}</span>
        <span>Start a multi-AI group chat</span>
      </button>
      <div class="wx-plus-divider"></div>
      ${enabledProviders
        .map(
          (p) => `
        <button class="wx-plus-item" data-desktop-quick-add="${escapeHtml(p.id)}" type="button">
          <span class="wx-plus-icon">${renderProviderLogo(p, "wx-plus-logo")}</span>
          <span>Add ${escapeHtml(p.shortName)} account</span>
        </button>
      `
        )
        .join("")}
      <div class="wx-plus-divider"></div>
      <button class="wx-plus-item" data-desktop-quick-action="custom-provider" type="button">
        <span class="wx-plus-icon">${ICON_PLUS}</span>
        <span>Add custom AI site</span>
      </button>
      <button class="wx-plus-item" data-desktop-quick-action="external" type="button">
        <span class="wx-plus-icon">${ICON_CONTACTS}</span>
        <span>Manage API / CLI agents</span>
      </button>
      <button class="wx-plus-item" data-desktop-quick-action="proxy-pool" type="button">
        <span class="wx-plus-icon">${ICON_POOL_RAIL}</span>
        <span>Manage proxy pools</span>
      </button>
      <button class="wx-plus-item" data-desktop-quick-action="sync" type="button">
        <span class="wx-plus-icon">${ICON_SYNC}</span>
        <span>Encrypted cross-device sync</span>
      </button>
    </div>
  `;
}

type ChatFilterPill = {
  id: string;
  label: string;
  hasUnread: boolean;
  hasAlert: boolean;
};

function buildChatPlatformFilterPills(state: ManagerSnapshot): ChatFilterPill[] {
  const pills: ChatFilterPill[] = [{ id: "all", label: "All", hasUnread: false, hasAlert: false }];
  if (state.groupChats.length > 0) {
    pills.push({
      id: "group",
      label: "Group chat",
      hasUnread: state.groupChats.some((g) => getUnreadCount(unreadKeyForGroup(g.id)) > 0),
      hasAlert: state.groupChats.some((g) => groupHasNeedsAuth(g)),
    });
  }
  const byProvider = new Map<string, AccountRecord[]>();
  for (const acc of state.accounts) {
    const arr = byProvider.get(acc.providerId);
    if (arr) arr.push(acc);
    else byProvider.set(acc.providerId, [acc]);
  }
  for (const prov of state.providers) {
    if (!prov.enabled) continue;
    const accs = byProvider.get(prov.id) ?? [];
    if (prov.isCustom && accs.length === 0) continue;
    pills.push({
      id: prov.id,
      label: prov.shortName,
      hasUnread: accs.some((a) => getUnreadCount(unreadKeyForAccount(a.providerId, a.uuid)) > 0),
      hasAlert: accs.some((a) => {
        const p = resolveAccountPresence(state, a);
        return p.state === "offline" || p.state === "limited";
      }),
    });
  }
  const exts = state.externalAgents ?? [];
  if (exts.length > 0) {
    pills.push({
      id: "external",
      label: "API/CLI",
      hasUnread: exts.some((e) =>
        getUnreadCount(unreadKeyForAccount(e.kind === "openai_api" ? "api" : "cli", e.id)) > 0
      ),
      hasAlert: false,
    });
  }
  if (mobileChatFilterOrder.length > 0) {
    const savedPosition = new Map(mobileChatFilterOrder.map((id, index) => [id, index]));
    pills.sort((left, right) =>
      (savedPosition.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
      (savedPosition.get(right.id) ?? Number.MAX_SAFE_INTEGER)
    );
  }
  return pills;
}

function resolveEffectiveChatFilter(pills: ChatFilterPill[]): string {
  return pills.some((p) => p.id === chatPlatformFilter) ? chatPlatformFilter : "all";
}

function matchesChatFilterForHit(hit: GlobalSearchHit, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "group") return hit.kind === "group";
  if (filter === "external") {
    return hit.kind !== "group" && (hit.providerId === "api" || hit.providerId === "cli");
  }
  return hit.kind !== "group" && hit.providerId === filter;
}

function renderChatPlatformFilterBar(
  state: ManagerSnapshot,
  variant: "desktop" | "mobile"
): string {
  const pills = buildChatPlatformFilterPills(state);
  if (pills.length <= 2) return "";
  const activeId = resolveEffectiveChatFilter(pills);
  const pillsHtml = pills
    .map((p) => {
      const active = p.id === activeId;
      const dotHtml =
        !active && p.hasUnread
          ? `<span class="wx-filter-dot unread"></span>`
          : !active && p.hasAlert
            ? `<span class="wx-filter-dot alert"></span>`
            : "";
      return `<button class="wx-chat-filter-pill ${active ? "active" : ""}" data-chat-filter="${escapeHtml(p.id)}" role="tab" aria-selected="${active}" type="button">${escapeHtml(p.label)}${dotHtml}</button>`;
    })
    .join("");
  return `
    <div class="wx-chat-filter-bar ${variant === "mobile" ? "is-mobile" : ""}"${variant === "desktop" ? ` role="tablist" aria-label="Message filters"` : ""}>
      ${variant === "mobile"
        ? `<div class="wx-chat-filter-track" role="tablist" aria-label="Message filters"><span class="wx-chat-filter-indicator" aria-hidden="true"></span>${pillsHtml}</div>`
        : pillsHtml}
    </div>
  `;
}

function syncMobileChatFilterIndicator(): void {
  const bar = document.querySelector<HTMLElement>(".wx-chat-filter-bar.is-mobile");
  const indicator = bar?.querySelector<HTMLElement>(".wx-chat-filter-indicator");
  const active = bar?.querySelector<HTMLElement>(".wx-chat-filter-pill.active");
  if (!bar || !indicator || !active) {
    pendingChatFilterIndicatorTransition = null;
    return;
  }

  const destinationLeft = active.offsetLeft;
  const destinationWidth = active.offsetWidth;
  const origin = pendingChatFilterIndicatorTransition;
  pendingChatFilterIndicatorTransition = null;
  const distance = origin ? Math.abs(destinationLeft - origin.left) : 0;
  const maxGlideDistance = Math.min(260, bar.clientWidth * 0.7);
  const shouldGlide = Boolean(origin?.visible && distance <= maxGlideDistance);

  indicator.getAnimations().forEach((animation) => animation.cancel());
  indicator.style.transition = "none";
  indicator.style.opacity = "";
  indicator.style.width = `${shouldGlide && origin ? origin.width : destinationWidth}px`;
  indicator.style.transform = `translate3d(${shouldGlide && origin ? origin.left : destinationLeft}px, 0, 0)`;

  if (shouldGlide && origin) {
    void indicator.offsetWidth;
    window.requestAnimationFrame(() => {
      if (!indicator.isConnected) return;
      indicator.style.transition = "";
      indicator.style.width = `${destinationWidth}px`;
      indicator.style.transform = `translate3d(${destinationLeft}px, 0, 0)`;
    });
  } else if (origin) {
    void indicator.offsetWidth;
    indicator.style.transition = "";
    indicator.animate([{ opacity: 0.68 }, { opacity: 1 }], { duration: 110, easing: "ease-out" });
  } else {
    void indicator.offsetWidth;
    indicator.style.transition = "";
  }
}

function getMobileChatFilterAutoScrollTarget(
  bar: HTMLElement,
  selected: HTMLElement,
  direction: 1 | -1 | null
): number | null {
  const track = bar.querySelector<HTMLElement>(".wx-chat-filter-track") ?? bar;
  const pills = Array.from(track.querySelectorAll<HTMLElement>(".wx-chat-filter-pill"));
  const index = pills.indexOf(selected);
  if (index < 0) return null;

  const barRect = bar.getBoundingClientRect();
  const viewportLeft = barRect.left + bar.clientLeft;
  const viewportRight = viewportLeft + bar.clientWidth;
  const style = window.getComputedStyle(bar);
  const leftInset = Number.parseFloat(style.paddingLeft) || 0;
  const rightInset = Number.parseFloat(style.paddingRight) || 0;
  const visibleLeft = viewportLeft + leftInset;
  const visibleRight = viewportRight - rightInset;
  const selectedRect = selected.getBoundingClientRect();
  const edgeThreshold = Math.max(18, Math.min(30, selectedRect.width * 0.25));
  const maxScrollLeft = Math.max(0, bar.scrollWidth - bar.clientWidth);
  const clampScrollLeft = (left: number): number => Math.max(0, Math.min(maxScrollLeft, left));
  const safeLeft = visibleLeft + 4;
  const safeRight = visibleRight - 4;

  if ((direction === 1 || direction === null) && index < pills.length - 1) {
    const nextRect = pills[index + 1].getBoundingClientRect();
    if (selectedRect.right >= visibleRight - edgeThreshold && nextRect.right > visibleRight + 0.5) {
      const previousRect = index > 0 ? pills[index - 1].getBoundingClientRect() : null;
      const step = previousRect ? selectedRect.left - previousRect.left : nextRect.left - selectedRect.left;
      const minShift = Math.max(0, selectedRect.right - safeRight);
      const maxShift = Math.max(0, selectedRect.left - safeLeft);
      const desiredShift = Math.max(step, minShift);
      const shift = maxShift >= minShift ? Math.min(desiredShift, maxShift) : minShift;
      const target = clampScrollLeft(bar.scrollLeft + shift);
      return Number.isFinite(shift) && shift > 0.5 && target > bar.scrollLeft + 0.5 ? target : null;
    }
  }

  if ((direction === -1 || direction === null) && index > 0) {
    const previousRect = pills[index - 1].getBoundingClientRect();
    if (selectedRect.left <= visibleLeft + edgeThreshold && previousRect.left < visibleLeft - 0.5) {
      const step = selectedRect.left - previousRect.left;
      const minShift = Math.max(0, safeLeft - selectedRect.left);
      const maxShift = Math.max(0, safeRight - selectedRect.right);
      const desiredShift = Math.max(step, minShift);
      const shift = maxShift >= minShift ? Math.min(desiredShift, maxShift) : minShift;
      const target = clampScrollLeft(bar.scrollLeft - shift);
      return Number.isFinite(shift) && shift > 0.5 && target < bar.scrollLeft - 0.5 ? target : null;
    }
  }

  const rightOverflow = selectedRect.right - safeRight;
  const leftOverflow = safeLeft - selectedRect.left;
  if (rightOverflow > 0.5 && rightOverflow >= leftOverflow) {
    const target = clampScrollLeft(bar.scrollLeft + rightOverflow);
    if (target > bar.scrollLeft + 0.5) return target;
  } else if (leftOverflow > 0.5) {
    const target = clampScrollLeft(bar.scrollLeft - leftOverflow);
    if (target < bar.scrollLeft - 0.5) return target;
  }

  return null;
}

function scrollMobileChatFilterTo(bar: HTMLElement, left: number): void {
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  bar.scrollTo({ left, behavior });
}
function bindMobileChatFilterSwipe(container: HTMLElement): void {
  let start: { id: number; x: number; y: number } | null = null;
  container.addEventListener("touchstart", (event) => {
    if (mobileTab !== "messages" || modal.kind !== "none" || event.touches.length !== 1) {
      start = null;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("button, a, input, select, textarea, [contenteditable='true']")) {
      start = null;
      return;
    }
    const touch = event.changedTouches[0];
    start = touch ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
  }, { passive: true });
  container.addEventListener("touchend", (event) => {
    const origin = start;
    start = null;
    if (!origin || mobileTab !== "messages" || modal.kind !== "none") return;
    const touch = Array.from(event.changedTouches).find((entry) => entry.identifier === origin.id);
    if (!touch) return;
    const deltaX = touch.clientX - origin.x;
    const deltaY = touch.clientY - origin.y;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.35) return;
    const bar = document.querySelector<HTMLElement>(".wx-chat-filter-bar.is-mobile");
    const pills = Array.from(bar?.querySelectorAll<HTMLElement>(".wx-chat-filter-pill") ?? []);
    const activeIndex = pills.findIndex((pill) => pill.classList.contains("active"));
    if (activeIndex < 0) return;
    pills[activeIndex + (deltaX < 0 ? 1 : -1)]?.click();
  }, { passive: true });
  container.addEventListener("touchcancel", () => {
    start = null;
  }, { passive: true });
}
function bindMobileChatFilterReorder(bar: HTMLElement): void {
  type Drag = {
    item: HTMLButtonElement;
    placeholder: HTMLDivElement;
    startOrder: string[];
    touchId: number;
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    timer: number;
    active: boolean;
    moved: boolean;
    frame: number;
    removeGlobalListeners: (() => void) | null;
  };
  let drag: Drag | null = null;
  let suppressClick: { id: string; until: number } | null = null;
  const track = bar.querySelector<HTMLElement>(".wx-chat-filter-track") ?? bar;
  bar.addEventListener("click", (event) => {
    if (!suppressClick) return;
    if (Date.now() > suppressClick.until) {
      suppressClick = null;
      return;
    }
    const target = event.target instanceof Element
      ? event.target.closest<HTMLElement>(".wx-chat-filter-pill")
      : null;
    if (target?.dataset.chatFilter !== suppressClick.id) return;
    suppressClick = null;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  const clearDrag = (commit: boolean): void => {
    const current = drag;
    if (!current) return;
    drag = null;
    window.clearTimeout(current.timer);
    if (current.frame) window.cancelAnimationFrame(current.frame);
    current.removeGlobalListeners?.();
    current.removeGlobalListeners = null;
    const ordered = current.active && current.moved && commit && current.placeholder.parentElement === track;
    if (ordered) track.insertBefore(current.item, current.placeholder);
    current.placeholder.remove();
    current.item.classList.remove("mobile-reorder-dragging");
    current.item.style.position = "";
    current.item.style.top = "";
    current.item.style.left = "";
    current.item.style.width = "";
    current.item.style.height = "";
    current.item.style.boxSizing = "";
    current.item.style.margin = "";
    current.item.style.zIndex = "";
    current.item.style.transition = "";
    current.item.style.transform = "";
    if (!ordered) return;
    const nextOrder = Array.from(track.querySelectorAll<HTMLElement>(".wx-chat-filter-pill"))
      .map((pill) => pill.dataset.chatFilter)
      .filter((id): id is string => Boolean(id));
    const draggedId = current.item.dataset.chatFilter;
    if (draggedId) suppressClick = { id: draggedId, until: Date.now() + 450 };
    if (nextOrder.join("\u0000") === current.startOrder.join("\u0000")) return;
    saveScrollPosition();
    mobileChatFilterOrder = nextOrder;
    saveStringArrayStorage(MOBILE_CHAT_FILTER_ORDER_KEY, nextOrder);
    window.setTimeout(() => {
      if (mobileTab !== "messages") return;
      render();
      restoreScrollPosition();
    }, 0);
  };
  const updatePlaceholder = (x: number): void => {
    if (!drag) return;
    const candidates = Array.from(track.querySelectorAll<HTMLButtonElement>(".wx-chat-filter-pill"))
      .filter((pill) => pill !== drag?.item);
    const before = candidates.find((pill) => {
      const rect = pill.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    track.insertBefore(drag.placeholder, before ?? null);
  };
  bar.addEventListener("touchstart", (event) => {
    if (mobileTab !== "messages" || modal.kind !== "none" || event.touches.length !== 1 ||
      mobileAccountDragState || mobileListReorderState || drag) return;
    const target = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>(".wx-chat-filter-pill")
      : null;
    if (!target || !bar.contains(target)) return;
    const touch = event.changedTouches[0];
    const filterId = target.dataset.chatFilter;
    if (!touch || !filterId) return;
    const rect = target.getBoundingClientRect();
    const placeholder = document.createElement("div");
    placeholder.className = "mobile-reorder-placeholder wx-chat-filter-reorder-placeholder";
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.style.width = `${rect.width}px`;
    placeholder.style.height = `${rect.height}px`;
    const current: Drag = {
      item: target,
      placeholder,
      startOrder: Array.from(track.querySelectorAll<HTMLElement>(".wx-chat-filter-pill"))
        .map((pill) => pill.dataset.chatFilter)
        .filter((id): id is string => Boolean(id)),
      touchId: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      latestX: touch.clientX,
      latestY: touch.clientY,
      timer: 0,
      active: false,
      moved: false,
      frame: 0,
      removeGlobalListeners: null,
    };
    drag = current;
    const move = (moveEvent: TouchEvent): void => {
      if (drag !== current) return;
      if (moveEvent.touches.length > 1) {
        clearDrag(false);
        return;
      }
      const movedTouch = Array.from(moveEvent.changedTouches).find((entry) => entry.identifier === current.touchId) ??
        Array.from(moveEvent.touches).find((entry) => entry.identifier === current.touchId);
      if (!movedTouch) return;
      current.latestX = movedTouch.clientX;
      current.latestY = movedTouch.clientY;
      const distance = Math.hypot(current.latestX - current.startX, current.latestY - current.startY);
      if (!current.active) {
        if (distance > 9) clearDrag(false);
        return;
      }
      moveEvent.preventDefault();
      if (distance > 6) current.moved = true;
      current.item.style.transform = `translate3d(${current.latestX - current.startX}px, ${current.latestY - current.startY}px, 0) scale(1.015)`;
      const bounds = bar.getBoundingClientRect();
      if (current.latestX < bounds.left + 30) bar.scrollLeft -= 7;
      else if (current.latestX > bounds.right - 30) bar.scrollLeft += 7;
      updatePlaceholder(current.latestX);
    };
    const end = (endEvent: TouchEvent): void => {
      if (drag !== current) return;
      const endedTouch = Array.from(endEvent.changedTouches).find((entry) => entry.identifier === current.touchId);
      if (!endedTouch) return;
      current.latestX = endedTouch.clientX;
      current.latestY = endedTouch.clientY;
      if (Math.hypot(current.latestX - current.startX, current.latestY - current.startY) > 6) current.moved = true;
      clearDrag(true);
    };
    const cancel = (cancelEvent: TouchEvent): void => {
      if (drag === current && Array.from(cancelEvent.changedTouches).some((entry) => entry.identifier === current.touchId)) {
        clearDrag(false);
      }
    };
    current.timer = window.setTimeout(() => {
      if (drag !== current || !current.item.isConnected) {
        clearDrag(false);
        return;
      }
      const itemRect = current.item.getBoundingClientRect();
      track.insertBefore(current.placeholder, current.item);
      current.item.classList.add("mobile-reorder-dragging");
      current.item.style.position = "fixed";
      current.item.style.top = `${itemRect.top}px`;
      current.item.style.left = `${itemRect.left}px`;
      current.item.style.width = `${itemRect.width}px`;
      current.item.style.height = `${itemRect.height}px`;
      current.item.style.boxSizing = "border-box";
      current.item.style.margin = "0";
      current.item.style.zIndex = "50";
      current.item.style.transition = "none";
      current.item.style.transform = "translate3d(0, 0, 0) scale(1.015)";
      current.active = true;
      current.frame = window.requestAnimationFrame(() => {
        if (drag === current && !current.item.isConnected) clearDrag(false);
      });
    }, 440);
    window.addEventListener("touchmove", move, { passive: false, capture: true });
    window.addEventListener("touchend", end, { passive: true, capture: true });
    window.addEventListener("touchcancel", cancel, { passive: true, capture: true });
    current.removeGlobalListeners = () => {
      window.removeEventListener("touchmove", move, true);
      window.removeEventListener("touchend", end, true);
      window.removeEventListener("touchcancel", cancel, true);
    };
  }, { passive: true });
}
function renderDesktopChatsTab(state: ManagerSnapshot, query: string): string {
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  const directChatMap = new Map<string, CueDirectChatRecord>();
  for (const dc of state.cueDirectChats ?? []) {
    directChatMap.set(`${dc.providerId ?? "cue"}:${dc.accountUuid}`, dc);
  }
  const q = query.trim().toLowerCase();
  const effectiveFilter = resolveEffectiveChatFilter(buildChatPlatformFilterPills(state));

  type ChatEntry = {
    id: string;
    pinned: boolean;
    active: boolean;
    orderRank: number;
    timeMs: number;
    html: string;
  };

  const entries: ChatEntry[] = [];

  if (effectiveFilter === "all" || effectiveFilter === "group") {
    for (const g of state.groupChats) {
    const memberNames = g.members
      .map((m) => resolveMemberMeta(state, m).alias)
      .join(" ");
    if (
      q &&
      !g.name.toLowerCase().includes(q) &&
      !memberNames.toLowerCase().includes(q)
    ) {
      continue;
    }
    const lastMsg = g.messages[g.messages.length - 1];
    const lastTs = lastMsg?.createdAtMs ?? g.createdAtMs;
    const rawPreview = lastMsg
      ? lastMsg.content.trim()
        ? `${lastMsg.senderName || (lastMsg.role === "user" ? "Me" : "AI")}: ${lastMsg.content.trim()}`
        : lastMsg.media && lastMsg.media.length > 0
          ? `${lastMsg.senderName || "AI"}: [${lastMsg.media.length} attachment(s)]`
          : `${g.members.length} members collaborating`
      : `${g.members.length} AI members · Click to open`;
    const active = viewMode === "groups" && state.activeGroupId === g.id;
    const needsAuth = groupHasNeedsAuth(g);
    const id = `group:${g.id}`;
    const pinned = desktopPinnedIds.has(id);

    entries.push({
      id,
      pinned,
      active,
      orderRank: 0,
      timeMs: lastTs,
      html: `
        <div class="wx-chat-row ${active ? "active" : ""} ${pinned ? "pinned" : ""}" data-select-group-id="${escapeHtml(g.id)}">
          <div class="wx-chat-avatar wx-group-avatar-wrap">
            ${renderGroupAvatarGrid(state, g)}
            ${needsAuth ? `<span class="wx-presence-dot offline" title="Some members need to sign in again">!</span>` : ""}
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(g.name)}</span>
              <span class="wx-brand-tag group">Group (${g.members.length})</span>
              <span class="wx-chat-time">${escapeHtml(formatShortTime(lastTs))}</span>
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview">${escapeHtml(rawPreview)}</span>
              <button class="wx-pin-btn ${pinned ? "pinned" : ""}" data-desktop-pin-id="${escapeHtml(id)}" title="${pinned ? "Unpin" : "Pin chat"}" type="button">${pinned ? "Pinned" : "Pin"}</button>
            </div>
          </div>
        </div>
      `,
    });
  }
  }

  for (const acc of state.accounts) {
    if (effectiveFilter !== "all" && effectiveFilter !== acc.providerId) continue;
    const prov = providerMap.get(acc.providerId);
    if (!prov || !prov.enabled || isContactsOnlyProvider(acc.providerId)) continue;
    const directChat = directChatMap.get(`${acc.providerId}:${acc.uuid}`);
    const lastDirect = directChat?.messages[directChat.messages.length - 1];
    const pageError = findAccountPageError(state, acc);
    const quotaState = resolveQuotaState(acc);
    if (
      q &&
      !acc.alias.toLowerCase().includes(q) &&
      !prov.name.toLowerCase().includes(q) &&
      !prov.shortName.toLowerCase().includes(q) &&
      !(acc.proxyUrl ?? "").toLowerCase().includes(q)
    ) {
      continue;
    }
    const active = viewMode === "provider" && isSameKey(state.activeAccount, acc);
    const switching = isSameKey(effectiveSwitchingKey(state), acc);
    const lightweight = usesNativeDirectStage(acc);
    const presence = resolveAccountPresence(state, acc);
    const sidebarQuota = buildSidebarQuotaSummary(acc, presence, quotaState);
    const pct =
      presence.state === "limited"
        ? 100
        : typeof acc.quotaPercent === "number"
          ? Math.max(0, Math.min(100, acc.quotaPercent))
          : null;
    const quotaClass = presence.state === "limited" ? "limited" : quotaState.status;
    const id = `acc:${acc.providerId}:${acc.uuid}`;
    const pinned = desktopPinnedIds.has(id);
    const isAlertSub = presence.state === "offline" || presence.state === "limited";
    let preview = lightweight ? "⚡ Lightweight native chat" : "Isolated web session";
    if (presence.state === "offline") {
      preview = pageError || "Session expired. Please sign in again";
    } else if (presence.state === "limited") {
      preview = `Quota reached${presence.resetText ? ` · ${presence.resetText}` : ""}`;
    } else if (lastDirect) {
      preview = lastDirect.content.trim()
        ? `${lastDirect.role === "user" ? "Me: " : ""}${lastDirect.content.trim()}`
        : `[${lastDirect.media?.length ?? 1} attachment(s)]`;
    } else if (!sidebarQuota && acc.quotaText) {
      preview = acc.quotaText;
    } else if (sidebarQuota) {
      preview = lightweight ? t("Click to start chatting") : t("Open conversation");
    }
    const timeMs = lastDirect?.createdAtMs ?? acc.createdAtMs;
    const timeText = lastDirect ? formatShortTime(lastDirect.createdAtMs) : "";
    const unread = getUnreadCount(unreadKeyForAccount(acc.providerId, acc.uuid));

    entries.push({
      id,
      pinned,
      active,
      orderRank: 1,
      timeMs,
      html: `
        <div class="wx-chat-row ${active ? "active" : ""} ${switching ? "switching" : ""} ${pinned ? "pinned" : ""} ${presence.state === "limited" ? "is-limited" : ""}" data-provider-id="${escapeHtml(acc.providerId)}" data-switch-uuid="${escapeHtml(acc.uuid)}">
          <div class="wx-chat-avatar ${isAlertSub ? "warn" : ""}">
            ${(() => {
              const av = resolveAccountAvatarUrl(acc);
              return av ? `<img src="${escapeHtml(av)}" alt="" class="wx-avatar-img" />` : `<span>${escapeHtml(computeAvatarText(acc))}</span>`;
            })()}
            <span class="wx-micro-badge">${renderProviderLogo(prov, "wx-micro-logo")}</span>
            ${unread > 0 ? renderUnreadBadgeHtml(unread) : renderPresencePip(presence)}
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(acc.alias)}</span>
              <span class="wx-brand-tag ${lightweight ? "proto" : "web"}">${escapeHtml(prov.shortName)}${lightweight ? " ⚡ Protocol" : " · Web"}</span>
              ${timeText ? `<span class="wx-chat-time">${escapeHtml(timeText)}</span>` : ""}
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview ${presence.state === "limited" ? "limited" : isAlertSub ? "warn" : ""}">${escapeHtml(preview)}</span>
              ${
                pct !== null
                  ? `<span class="wx-mini-quota ${quotaClass}" title="${presence.state === "limited" ? "Quota reached" : `${pct}% quota remaining`}"><i style="width:${pct}%"></i></span>`
                  : ""
              }
              <button class="wx-pin-btn ${pinned ? "pinned" : ""}" data-desktop-pin-id="${escapeHtml(id)}" title="${pinned ? "Unpin" : "Pin chat"}" type="button">${pinned ? "Pinned" : "Pin"}</button>
            </div>
            ${renderSidebarQuotaStrip(acc, sidebarQuota)}
          </div>
        </div>
      `,
    });
  }

  for (const ext of state.externalAgents ?? []) {
    if (effectiveFilter !== "all" && effectiveFilter !== "external") continue;
    const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
    if (
      q &&
      !ext.name.toLowerCase().includes(q) &&
      !(ext.model || "").toLowerCase().includes(q) &&
      !(ext.command || "").toLowerCase().includes(q)
    ) {
      continue;
    }
    const directChat = directChatMap.get(`${pid}:${ext.id}`);
    const lastDirect = directChat?.messages[directChat.messages.length - 1];
    const active =
      viewMode === "provider" &&
      state.activeAccount?.providerId === pid &&
      state.activeAccount?.uuid === ext.id;
    const id = `ext:${ext.id}`;
    const pinned = desktopPinnedIds.has(id);
    const preview = lastDirect?.content.trim()
      ? `${lastDirect.role === "user" ? "Me: " : ""}${lastDirect.content.trim()}`
      : ext.kind === "openai_api"
        ? ext.model || ext.baseUrl || "OpenAI API"
        : [ext.command, ...ext.args].join(" ") || "Local CLI";
    const timeMs = lastDirect?.createdAtMs ?? ext.createdAtMs;
    const timeText = lastDirect ? formatShortTime(lastDirect.createdAtMs) : "";

    entries.push({
      id,
      pinned,
      active,
      orderRank: 2,
      timeMs,
      html: `
        <div class="wx-chat-row ${active ? "active" : ""} ${pinned ? "pinned" : ""}" data-desktop-ext-id="${escapeHtml(ext.id)}">
          <div class="wx-chat-avatar wx-ext-avatar">
            <span>${escapeHtml(Array.from(ext.name.trim())[0] || "A")}</span>
            ${active ? `<span class="wx-online-pip"></span>` : ""}
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(ext.name)}</span>
              <span class="wx-brand-tag ext">${ext.kind === "openai_api" ? "API" : "CLI"}</span>
              ${timeText ? `<span class="wx-chat-time">${escapeHtml(timeText)}</span>` : ""}
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview">${escapeHtml(preview)}</span>
              <button class="wx-pin-btn ${pinned ? "pinned" : ""}" data-desktop-pin-id="${escapeHtml(id)}" title="${pinned ? "Unpin" : "Pin chat"}" type="button">${pinned ? "Pinned" : "Pin"}</button>
            </div>
          </div>
        </div>
      `,
    });
  }

  entries.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.orderRank !== b.orderRank) return a.orderRank - b.orderRank;
    if (a.orderRank === 0) return b.timeMs - a.timeMs;
    return 0;
  });

  const searchHits = q
    ? searchAllMessages(state, query).filter((h) => matchesChatFilterForHit(h, effectiveFilter))
    : [];
  const hitsHtml =
    searchHits.length > 0
      ? `
        <div class="wx-search-hits-section">
          <div class="wx-search-hits-title">Chat history (${searchHits.length})</div>
          ${searchHits
            .map((h) => {
              const attrs =
                h.kind === "group"
                  ? `data-jump-hit-group="${escapeHtml(h.groupId!)}" data-jump-msg-id="${escapeHtml(h.msgId)}"`
                  : `data-jump-hit-provider="${escapeHtml(h.providerId!)}" data-jump-hit-uuid="${escapeHtml(h.accountUuid!)}" data-jump-hit-topic="${escapeHtml(h.topicId ?? "")}" data-jump-msg-id="${escapeHtml(h.msgId)}"`;
              return `
                <button class="wx-search-hit-row" ${attrs} type="button">
                  <div class="wx-search-hit-top">
                    <span class="wx-search-hit-name">${escapeHtml(h.title)}</span>
                    <span class="wx-brand-tag">${escapeHtml(h.badge)}</span>
                    <span class="wx-chat-time">${escapeHtml(formatShortTime(h.createdAtMs))}</span>
                  </div>
                  <div class="wx-search-hit-snippet">${escapeHtml(h.snippet)}</div>
                </button>
              `;
            })
            .join("")}
        </div>
      `
      : "";

  if (entries.length === 0 && searchHits.length === 0) {
    if (effectiveFilter !== "all") {
      return `
        <div class="wx-empty-col">
          <div class="wx-empty-text">No conversations match this filter</div>
          <div class="wx-empty-actions">
            <button class="wx-pill-btn primary" data-chat-filter="all" type="button">View all conversations</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="wx-empty-col">
        <div class="wx-empty-text">${q ? "No matching chats or accounts" : "No accounts or group chats yet"}</div>
        <div class="wx-empty-actions">
          <button class="wx-pill-btn primary" data-desktop-quick-action="create-group" type="button">+ Start a group chat</button>
          <button class="wx-pill-btn" data-desktop-quick-add="cue" type="button">+ Add account</button>
        </div>
      </div>
    `;
  }

  return `<div class="wx-chat-list">${entries.map((e) => e.html).join("")}${hitsHtml}</div>`;
}

function renderDesktopContactsTab(
  state: ManagerSnapshot,
  provider: ProviderInfo,
  query: string
): string {
  const q = query.trim().toLowerCase();
  const enabledProviders = state.providers.filter((p) => p.enabled);
  const canReorder =
    modal.kind === "none" && state.conflicts.length === 0 && !busy;

  const sectionsHtml = enabledProviders
    .map((p) => {
      const pAccounts = state.accounts.filter((a) => a.providerId === p.id);
      const filtered = q
        ? pAccounts.filter(
            (a) =>
              a.alias.toLowerCase().includes(q) ||
              p.name.toLowerCase().includes(q) ||
              p.shortName.toLowerCase().includes(q) ||
              (a.proxyUrl ?? "").toLowerCase().includes(q)
          )
        : pAccounts;
      if (q && filtered.length === 0 && !p.name.toLowerCase().includes(q)) {
        return "";
      }
      const groupKey = `provider:${p.id}`;
      const collapsed = !q && desktopCollapsedGroups.has(groupKey);
      const isSelectedProv = p.id === provider.id;

      return `
        <div class="wx-contact-section ${isSelectedProv ? "current-prov" : ""}">
          <div class="wx-group-head" data-toggle-desktop-group="${escapeHtml(groupKey)}">
            <span class="wx-chevron">${collapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN}</span>
            <span class="wx-group-logo-wrap">${renderProviderLogo(p, "wx-group-logo")}</span>
            <span class="wx-group-title">${escapeHtml(p.name)}</span>
            <span class="wx-group-count">${filtered.length}</span>
            <button class="wx-group-add-btn" data-desktop-add-provider="${escapeHtml(p.id)}" title="Add ${escapeHtml(p.shortName)} account" type="button">${ICON_PLUS}</button>
          </div>
          ${
            collapsed
              ? ""
              : `<div class="wx-contact-items">
                  ${
                    filtered.length === 0
                      ? `<div class="wx-contact-empty" data-desktop-add-provider="${escapeHtml(p.id)}">Click to add your first ${escapeHtml(p.shortName)} account</div>`
                      : filtered
                          .map((acc) => {
                            const active = viewMode === "provider" && isSameKey(state.activeAccount, acc);
                            const switching = isSameKey(effectiveSwitchingKey(state), acc);
                            const pageError = findAccountPageError(state, acc);
                            const presence = resolveAccountPresence(state, acc);
                            const isAlertSub = presence.state === "offline" || presence.state === "limited";
                            const poolSummary = resolveAccountPoolSummary(state, acc);
                            const poolRouteText = poolSummary
                              ? poolSummary.pinnedNodeName
                                ? `Pool: ${poolSummary.poolName} · ${poolSummary.pinnedNodeName}`
                                : `Pool: ${poolSummary.poolName}`
                              : acc.proxyUrl
                                ? "Individual proxy"
                                : "";
                            const statusSub =
                              presence.state === "offline"
                                ? pageError || "Sign-in required"
                                : presence.state === "limited"
                                  ? `Quota reached${presence.resetText ? ` · ${presence.resetText}` : ""}`
                                  : acc.quotaText || "";
                            const subParts = [
                              statusSub,
                              poolRouteText,
                              usesNativeDirectStage(acc) ? "⚡ Protocol" : "Web",
                            ].filter(Boolean);
                            return `
                              <div class="wx-contact-row account-row ${active ? "active" : ""} ${switching ? "switching" : ""} ${presence.state === "limited" ? "is-limited" : ""}" data-provider-id="${escapeHtml(acc.providerId)}" data-switch-uuid="${escapeHtml(acc.uuid)}" ${isSelectedProv && canReorder ? `draggable="true"` : ""}>
                                <div class="wx-contact-avatar ${isAlertSub ? "warn" : ""}">
                                  ${(() => {
                                    const av = resolveAccountAvatarUrl(acc);
                                    return av ? `<img src="${escapeHtml(av)}" alt="" class="wx-avatar-img" />` : `<span>${escapeHtml(computeAvatarText(acc))}</span>`;
                                  })()}
                                  ${renderPresencePip(presence)}
                                </div>
                                <div class="wx-contact-meta">
                                  <div class="wx-contact-name-row">
                                    <span class="wx-contact-name">${escapeHtml(acc.alias)}</span>
                                  </div>
                                  <div class="wx-contact-sub ${presence.state === "limited" ? "limited" : isAlertSub ? "warn" : ""}">${escapeHtml(subParts.join(" · ") || "Click to open chat")}</div>
                                </div>
                                <div class="wx-row-ops row-ops">
                                  <button class="wx-row-op-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-rename-uuid="${escapeHtml(acc.uuid)}" title="Edit" type="button">${ICON_EDIT}</button>
                                  <button class="wx-row-op-btn danger" data-provider-id="${escapeHtml(acc.providerId)}" data-remove-uuid="${escapeHtml(acc.uuid)}" title="Remove" type="button">${ICON_TRASH}</button>
                                </div>
                              </div>
                            `;
                          })
                          .join("")
                  }
                </div>`
          }
        </div>
      `;
    })
    .join("");

  const extAgents = (state.externalAgents ?? []).filter(
    (e) =>
      !q ||
      e.name.toLowerCase().includes(q) ||
      (e.model || "").toLowerCase().includes(q) ||
      (e.command || "").toLowerCase().includes(q)
  );
  const extCollapsed = !q && desktopCollapsedGroups.has("ext:all");
  const extSectionHtml = `
    <div class="wx-contact-section">
      <div class="wx-group-head" data-toggle-desktop-group="ext:all">
        <span class="wx-chevron">${extCollapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN}</span>
        <span class="wx-group-icon-pill ext">AI</span>
        <span class="wx-group-title">API / CLI agents</span>
        <span class="wx-group-count">${extAgents.length}</span>
        <button class="wx-group-add-btn" data-desktop-quick-action="external" title="Manage API / CLI" type="button">${ICON_EDIT}</button>
      </div>
      ${
        extCollapsed
          ? ""
          : `<div class="wx-contact-items">
              ${
                extAgents.length === 0
                  ? `<div class="wx-contact-empty" data-desktop-quick-action="external">Click to connect an OpenAI API or local CLI agent</div>`
                  : extAgents
                      .map((e) => {
                        const pid: ProviderId = e.kind === "openai_api" ? "api" : "cli";
                        const active =
                          viewMode === "provider" &&
                          state.activeAccount?.providerId === pid &&
                          state.activeAccount?.uuid === e.id;
                        return `
                          <div class="wx-contact-row ${active ? "active" : ""}" data-desktop-ext-id="${escapeHtml(e.id)}">
                            <div class="wx-contact-avatar wx-ext-avatar">
                              <span>${escapeHtml(Array.from(e.name.trim())[0] || "A")}</span>
                              ${active ? `<span class="wx-online-pip"></span>` : ""}
                            </div>
                            <div class="wx-contact-meta">
                              <div class="wx-contact-name-row">
                                <span class="wx-contact-name">${escapeHtml(e.name)}</span>
                                <span class="wx-brand-tag ext">${e.kind === "openai_api" ? "API" : "CLI"}</span>
                              </div>
                              <div class="wx-contact-sub">${escapeHtml(e.kind === "openai_api" ? e.model || e.baseUrl : [e.command, ...e.args].join(" "))}</div>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
              }
            </div>`
      }
    </div>
  `;

  const matchedGroups = state.groupChats.filter(
    (g) => !q || g.name.toLowerCase().includes(q)
  );
  const groupsCollapsed = !q && desktopCollapsedGroups.has("groups:all");
  const groupsSectionHtml = `
    <div class="wx-contact-section">
      <div class="wx-group-head" data-toggle-desktop-group="groups:all">
        <span class="wx-chevron">${groupsCollapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN}</span>
        <span class="wx-group-icon-pill group">${ICON_GROUP}</span>
        <span class="wx-group-title">Multi-AI group chats</span>
        <span class="wx-group-count">${matchedGroups.length}</span>
        <button class="wx-group-add-btn" data-desktop-quick-action="create-group" title="Start a group chat" type="button">${ICON_PLUS}</button>
      </div>
      ${
        groupsCollapsed
          ? ""
          : `<div class="wx-contact-items">
              ${
                matchedGroups.length === 0
                  ? `<div class="wx-contact-empty" data-desktop-quick-action="create-group">Click to start your first multi-AI group chat</div>`
                  : matchedGroups
                      .map((g) => {
                        const active = viewMode === "groups" && state.activeGroupId === g.id;
                        return `
                          <div class="wx-contact-row ${active ? "active" : ""}" data-select-group-id="${escapeHtml(g.id)}">
                            <div class="wx-contact-avatar wx-group-avatar-wrap">
                              ${renderGroupAvatarGrid(state, g, "mini")}
                            </div>
                            <div class="wx-contact-meta">
                              <div class="wx-contact-name-row">
                                <span class="wx-contact-name">${escapeHtml(g.name)}</span>
                              </div>
                              <div class="wx-contact-sub">${g.members.length} members · ${g.messages.length} messages</div>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
              }
            </div>`
      }
    </div>
  `;

  return `
    <div class="wx-contacts-toolbar">
      <button id="smart-switch-btn" class="wx-tool-chip" title="Switch to the ${escapeHtml(provider.shortName)} account with the most quota" type="button">${ICON_BOLT}<span>Smart switch</span></button>
      <button id="sort-quota-btn" class="wx-tool-chip" title="Sort ${escapeHtml(provider.shortName)} by remaining quota" type="button">${ICON_SORT}<span>Sort by quota</span></button>
      <button id="sync-all-btn" class="wx-tool-chip" title="Refresh quota across all platforms" type="button">${ICON_REFRESH}<span>Refresh quota</span></button>
    </div>
    <div class="wx-contacts-scroll-body">
      ${sectionsHtml}
      ${extSectionHtml}
      ${groupsSectionHtml}
    </div>
  `;
}

function renderDesktopPoolsTab(state: ManagerSnapshot, query: string): string {
  const pools = state.proxyPools ?? [];
  const q = query.trim().toLowerCase();
  const filtered = q
    ? pools.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.proxies.some((x) => x.toLowerCase().includes(q)) ||
          (p.subscriptionUrl ?? "").toLowerCase().includes(q) ||
          (p.subscriptionNodes ?? []).some((n) => n.name.toLowerCase().includes(q)) ||
          (p.timezone ?? "").toLowerCase().includes(q)
      )
    : pools;
  const boundCountByPool = new Map<string, AccountRecord[]>();
  for (const acc of state.accounts) {
    if (acc.proxyPoolId) {
      const arr = boundCountByPool.get(acc.proxyPoolId) ?? [];
      arr.push(acc);
      boundCountByPool.set(acc.proxyPoolId, arr);
    }
  }
  const directCustomProxies = state.accounts.filter(
    (a) =>
      !a.proxyPoolId &&
      a.proxyUrl &&
      (!q ||
        a.alias.toLowerCase().includes(q) ||
        a.proxyUrl.toLowerCase().includes(q))
  );

  return `
    <div class="wx-pools-col">
      <div class="wx-pools-head-card">
        <div>
          <div class="wx-pools-title">Global proxy pools</div>
          <div class="wx-pools-sub">${pools.length} proxy pools · Automatic health checks and rotation isolation</div>
        </div>
        <button id="proxy-pool-btn" class="wx-pill-btn primary" type="button">Manage proxy pools</button>
      </div>
      ${
        filtered.length === 0
          ? `<div class="wx-empty-col">
               <div class="wx-empty-text">${q ? "No matching proxy pools" : "No proxy pools created yet"}</div>
               <button class="wx-pill-btn primary" data-desktop-quick-action="proxy-pool" type="button">+ Create proxy pool</button>
             </div>`
          : `<div class="wx-pool-list">
              ${filtered
                .map((pool) => {
                  const bound = boundCountByPool.get(pool.id) ?? [];
                  const subCount = (pool.subscriptionNodes ?? []).filter((n) => n.enabled).length;
                  const totalNodes = pool.proxies.length + subCount;
                  return `
                    <div class="wx-pool-card" data-desktop-quick-action="proxy-pool">
                      <div class="wx-pool-card-top">
                        <span class="wx-pool-name">${escapeHtml(pool.name)}</span>
                        <span class="wx-brand-tag">${totalNodes} nodes</span>
                      </div>
                      <div class="wx-pool-meta">
                        <span>Timezone: ${escapeHtml(pool.timezone || "Follow system")}</span>
                        <span>${bound.length} linked accounts</span>
                      </div>
                      ${
                        bound.length > 0
                          ? `<div class="wx-pool-accounts">${bound
                              .slice(0, 4)
                              .map((a) => `<span class="wx-pool-acc-chip">${escapeHtml(a.alias)}</span>`)
                              .join("")}${bound.length > 4 ? `<span class="wx-pool-acc-chip">+${bound.length - 4}</span>` : ""}</div>`
                          : ""
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>`
      }
      ${
        directCustomProxies.length > 0
          ? `<div class="wx-pool-standalone">
               <div class="wx-group-title">Accounts with individual proxies (${directCustomProxies.length})</div>
               ${directCustomProxies
                 .map(
                   (a) => `
                 <div class="wx-contact-row" data-provider-id="${escapeHtml(a.providerId)}" data-switch-uuid="${escapeHtml(a.uuid)}">
                   <div class="wx-contact-avatar"><span>${escapeHtml(computeAvatarText(a))}</span></div>
                   <div class="wx-contact-meta">
                     <div class="wx-contact-name">${escapeHtml(a.alias)}</div>
                     <div class="wx-contact-sub">${escapeHtml(a.proxyUrl || "")}</div>
                   </div>
                 </div>
               `
                 )
                 .join("")}
             </div>`
          : ""
      }
    </div>
  `;
}

function renderDesktopMiddleColumn(state: ManagerSnapshot, provider: ProviderInfo): string {
  let bodyHtml = "";
  if (desktopTab === "chats") {
    bodyHtml = renderDesktopChatsTab(state, desktopSearchQuery);
  } else if (desktopTab === "contacts") {
    bodyHtml = renderDesktopContactsTab(state, provider, desktopSearchQuery);
  } else {
    bodyHtml = renderDesktopPoolsTab(state, desktopSearchQuery);
  }
  const placeholder =
    desktopTab === "chats"
      ? "Search chats, AI, or groups…"
      : desktopTab === "contacts"
        ? "Search platforms, accounts, or proxies…"
        : "Search proxy pools or nodes…";

  return `
    <section class="middle-column wx-middle-col">
      <div class="wx-search-bar" data-wx-drag="1">
        <div class="wx-search-box">
          <span class="wx-search-icon">${ICON_SEARCH}</span>
          <input id="desktop-search-input" class="wx-search-input" type="text" placeholder="${placeholder}" value="${escapeHtml(desktopSearchQuery)}" autocomplete="off" />
          ${desktopSearchQuery ? `<button id="desktop-search-clear" class="wx-search-clear" title="Clear search" type="button">×</button>` : ""}
        </div>
        <button id="desktop-quick-plus-btn" class="wx-plus-btn ${desktopQuickMenuOpen ? "active" : ""}" title="Quick create / manage" type="button">${ICON_PLUS}</button>
      </div>
      ${renderDesktopQuickMenu(state)}
      ${desktopTab === "chats" ? renderChatPlatformFilterBar(state, "desktop") : ""}
      ${renderConflictsHtml(state)}
      <div class="wx-list-scroll account-list">
        ${bodyHtml}
      </div>
      <div id="wx-list-resizer" class="wx-col-resizer wx-list-resizer" title="Drag to resize account list (double-click to reset; drag fully left to hide)"></div>
    </section>
  `;
}

function renderDesktopDetailDrawer(
  state: ManagerSnapshot,
  _provider: ProviderInfo,
  isGroupsView: boolean
): string {
  const closeHeader = `
    <div class="wx-drawer-header">
      <span>Details</span>
      <button id="desktop-drawer-close-btn" class="wx-drawer-close" title="Close details" type="button">×</button>
    </div>
  `;

  if (isGroupsView) {
    const group =
      state.groupChats.find((g) => g.id === state.activeGroupId) ??
      state.groupChats[0] ??
      null;
    if (!group) return "";
    const modeLabel =
      group.workflowMode === "review"
        ? "Sequential cross-review"
        : group.workflowMode === "a2a_relay"
          ? "Relay collaboration (A2A)"
          : "Parallel broadcast";
    return `
      <aside class="wx-detail-drawer">
        ${closeHeader}
        <div class="wx-drawer-body">
          <div class="wx-drawer-card">
            <div class="wx-drawer-title-row">
              <span class="wx-drawer-name">${escapeHtml(group.name)}</span>
              <span class="wx-brand-tag group">${escapeHtml(modeLabel)}</span>
            </div>
            <div class="wx-drawer-kv"><span>Members</span><strong>${group.members.length}</strong></div>
            <div class="wx-drawer-kv"><span>Total messages</span><strong>${group.messages.length}</strong></div>
            <div class="wx-drawer-kv"><span>Shared skills</span><strong>${group.sharedSkills.filter((s) => s.enabled).length} enabled</strong></div>
          </div>
          <div class="wx-drawer-section-title">Group members (${group.members.length})</div>
          <div class="wx-drawer-member-grid">
            ${group.members
              .map((m) => {
                const meta = resolveMemberMeta(state, m);
                const role = group.memberRoles.find(
                  (r) => sameAccountKey(r.member, m)
                )?.role;
                const memberAttr = isExternalProviderId(m.providerId)
                  ? `data-desktop-ext-id="${escapeHtml(m.uuid)}"`
                  : `data-provider-id="${escapeHtml(m.providerId)}" data-switch-uuid="${escapeHtml(m.uuid)}"`;
                const ch = Array.from((meta.alias || "A").trim())[0] || "A";
                const accRec = !isExternalProviderId(m.providerId) ? findAccountRecord(state, m) : undefined;
                const mPresence = accRec ? resolveAccountPresence(state, accRec) : null;
                return `
                  <button class="wx-drawer-grid-item" ${memberAttr} title="${escapeHtml(`${meta.alias} (${meta.providerShort})${role ? ` · ${role}` : ""}`)}" type="button">
                    <span class="wx-drawer-grid-avatar">
                      ${(() => {
                        const av = resolveAccountAvatarUrl(accRec);
                        return av ? `<img src="${escapeHtml(av)}" alt="" class="wx-avatar-img" />` : `<span>${escapeHtml(ch.toUpperCase())}</span>`;
                      })()}
                      ${mPresence ? renderPresencePip(mPresence) : ""}
                    </span>
                    <span class="wx-drawer-grid-name">${escapeHtml(meta.alias)}</span>
                  </button>
                `;
              })
              .join("")}
            <button id="drawer-group-edit-add-btn" class="wx-drawer-grid-item add" title="Add / manage group members" type="button">
              <span class="wx-drawer-grid-avatar add">${ICON_PLUS}</span>
              <span class="wx-drawer-grid-name">Manage</span>
            </button>
          </div>
          ${
            group.sharedContext.trim()
              ? `<div class="wx-drawer-section-title">Shared context</div>
                 <div class="wx-drawer-context-box">${escapeHtml(group.sharedContext.trim())}</div>`
              : ""
          }
          <div class="wx-drawer-section-title">Group actions</div>
          <div class="wx-drawer-actions">
            <button id="drawer-group-edit-btn" class="wx-drawer-btn" type="button">Edit group name and members</button>
            <button id="drawer-group-knowledge-btn" class="wx-drawer-btn" type="button">Configure shared context and skills</button>
            <button class="wx-drawer-btn" data-desktop-pin-id="${escapeHtml(`group:${group.id}`)}" type="button">${desktopPinnedIds.has(`group:${group.id}`) ? "Unpin group chat" : "Pin group chat"}</button>
            <button id="drawer-group-export-btn" class="wx-drawer-btn" type="button" ${group.messages.length === 0 ? "disabled" : ""}>Export chat history (MD)</button>
            <button id="drawer-group-clear-btn" class="wx-drawer-btn" type="button" ${group.messages.length === 0 ? "disabled" : ""}>Clear group history</button>
            <button id="drawer-group-delete-btn" class="wx-drawer-btn danger" type="button">Delete group chat</button>
          </div>
        </div>
      </aside>
    `;
  }

  if (!state.activeAccount) return "";
  if (isExternalProviderId(state.activeAccount.providerId)) {
    const ext = findExternalAgent(state, state.activeAccount);
    if (!ext) return "";
    const pinId = `ext:${ext.id}`;
    return `
      <aside class="wx-detail-drawer">
        ${closeHeader}
        <div class="wx-drawer-body">
          <div class="wx-drawer-card">
            <div class="wx-drawer-title-row">
              <span class="wx-drawer-name">${escapeHtml(ext.name)}</span>
              <span class="wx-brand-tag ext">${ext.kind === "openai_api" ? "OpenAI API" : "Local CLI"}</span>
            </div>
            ${
              ext.kind === "openai_api"
                ? `<div class="wx-drawer-kv"><span>Model</span><strong>${escapeHtml(ext.model || "-")}</strong></div>
                   <div class="wx-drawer-kv"><span>API endpoint</span><strong>${escapeHtml(ext.baseUrl || "-")}</strong></div>`
                : `<div class="wx-drawer-kv"><span>Command</span><strong>${escapeHtml(ext.command)}</strong></div>
                   <div class="wx-drawer-kv"><span>Working directory</span><strong>${escapeHtml(ext.workdir || "Default")}</strong></div>`
            }
          </div>
          <div class="wx-drawer-section-title">Agent actions</div>
          <div class="wx-drawer-actions">
            <button class="wx-drawer-btn" data-desktop-pin-id="${escapeHtml(pinId)}" type="button">${desktopPinnedIds.has(pinId) ? "Unpin" : "Pin chat"}</button>
            <button id="drawer-ext-edit-btn" class="wx-drawer-btn" type="button">Edit direct connection</button>
            <button class="wx-drawer-btn" data-desktop-quick-action="external" type="button">Manage all API / CLI agents</button>
          </div>
        </div>
      </aside>
    `;
  }

  const acc = findAccountRecord(state, state.activeAccount);
  if (!acc) return "";
  const prov = state.providers.find((p) => p.id === acc.providerId);
  const quotaState = resolveQuotaState(acc);
  const cookieExp = formatCookieExpiry(acc);
  const poolSummary = resolveAccountPoolSummary(state, acc);
  const drawerHealth = proxyHealthMap.get(proxyHealthKey(acc.providerId, acc.uuid));
  const drawerProxyText = poolSummary
    ? drawerHealth?.routeLabel
      ? drawerHealth.routeLabel
      : poolSummary.pinnedNodeName
        ? `Pool · ${poolSummary.poolName} · ${poolSummary.pinnedNodeName} (Pinned)`
        : `Pool · ${poolSummary.poolName} (Automatic)`
    : acc.proxyUrl || "Direct connection";
  const pinId = `acc:${acc.providerId}:${acc.uuid}`;
  const lightweight = usesNativeDirectStage(acc);
  const presence = resolveAccountPresence(state, acc);
  const canToggleLightweight =
    acc.providerId === "muse" &&
    (acc.authState === "authenticated" || Boolean(acc.lightweightChat));

  return `
    <aside class="wx-detail-drawer">
      ${closeHeader}
      <div class="wx-drawer-body">
        <div class="wx-drawer-card">
          <div class="wx-drawer-title-row">
            <span class="wx-drawer-name" title="${escapeHtml(acc.alias)}">${escapeHtml(acc.alias)}</span>
            <span class="wx-brand-tag">${escapeHtml(prov?.shortName ?? acc.providerId)}</span>
          </div>
          <div class="wx-drawer-kv"><span>Run mode</span><strong>${acc.providerId === "cue" ? "⚡ Pure native protocol" : lightweight ? "⚡ Lightweight native protocol" : "Isolated web mode"}</strong></div>
          <div class="wx-drawer-kv"><span>Account status</span><strong class="${presence.state === "offline" || presence.state === "limited" ? "text-warn" : ""}">${escapeHtml(presence.label)}${presence.resetText ? ` (${escapeHtml(presence.resetText)})` : ""}</strong></div>
          ${cookieExp ? `<div class="wx-drawer-kv"><span>Cookie</span><strong class="${cookieExp.tone === "critical" || cookieExp.tone === "expired" ? "text-warn" : ""}" title="${escapeHtml(cookieExp.tooltip)}">${escapeHtml(cookieExp.shortText)}</strong></div>` : ""}
        </div>

        ${
          acc.quotaDetail
            ? `<div class="wx-drawer-section-title">Quota and plan</div>
               <div class="wx-drawer-card">${renderQuotaDetailPanel(acc.quotaDetail, quotaState.status, quotaState.extraDepleted)}</div>`
            : acc.quotaText
              ? `<div class="wx-drawer-section-title">Available quota</div>
                 <div class="wx-drawer-card"><div class="wx-drawer-kv"><span>Status</span><strong>${escapeHtml(acc.quotaText)}</strong></div></div>`
              : ""
        }

        <div class="wx-drawer-section-title">Network and isolation</div>
        <div class="wx-drawer-card">
          <div class="wx-drawer-kv"><span>Proxy routing</span><strong>${escapeHtml(drawerProxyText)}</strong></div>
          <div class="wx-drawer-kv"><span>Emulated timezone</span><strong>${escapeHtml(acc.timezone || "Follow system")}</strong></div>
        </div>

        <div class="wx-drawer-section-title">Quick actions</div>
        <div class="wx-drawer-actions">
          <button class="wx-drawer-btn" data-desktop-pin-id="${escapeHtml(pinId)}" type="button">${desktopPinnedIds.has(pinId) ? "Unpin" : "Pin account"}</button>
          <button class="wx-drawer-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-rename-uuid="${escapeHtml(acc.uuid)}" type="button">Edit name / proxy / cookie</button>
          ${
            canToggleLightweight
              ? `<button class="wx-drawer-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-toggle-lightweight-uuid="${escapeHtml(acc.uuid)}" data-lightweight-enabled="${lightweight ? "1" : "0"}" type="button">${lightweight ? "Switch to isolated web mode" : "Switch to lightweight native chat"}</button>`
              : ""
          }
          ${
            acc.providerId !== "cue" &&
            (supportsAccountProxy(state.platform) || isMobilePlatform(state.platform))
              ? `<button class="wx-drawer-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-copy-cookie-uuid="${escapeHtml(acc.uuid)}" type="button">Copy cookie</button>`
              : ""
          }
          <button class="wx-drawer-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-reload-uuid="${escapeHtml(acc.uuid)}" type="button">Refresh account page</button>
          <button class="wx-drawer-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-relogin-uuid="${escapeHtml(acc.uuid)}" type="button">Clear session and sign in again</button>
          ${
            acc.providerId === "cue"
              ? `<button id="cue-browser-login-btn" class="wx-drawer-btn" type="button" ${cueStageBusy ? "disabled" : ""}>Reauthorize</button>
                 <button id="cue-toggle-paste-btn" class="wx-drawer-btn" type="button">Paste token / cookie</button>
                 <button id="cue-logout-btn" class="wx-drawer-btn danger" type="button" ${cueStageBusy ? "disabled" : ""}>Sign out</button>`
              : ""
          }
          <button class="wx-drawer-btn danger" data-provider-id="${escapeHtml(acc.providerId)}" data-remove-uuid="${escapeHtml(acc.uuid)}" type="button">Remove account</button>
        </div>
      </div>
    </aside>
  `;
}

function renderWindowsCaptionControls(platform: ManagerSnapshot["platform"]): string {
  if (platform !== "windows") return "";
  return `
    <div class="wx-win-controls">
      <button id="win-minimize-btn" class="wx-win-btn" title="Minimize" aria-label="Minimize" type="button">${ICON_WIN_MIN}</button>
      <button id="win-maximize-btn" class="wx-win-btn" title="Maximize / restore" aria-label="Maximize" type="button">${ICON_WIN_MAX}</button>
      <button id="win-close-btn" class="wx-win-btn close" title="Close" aria-label="Close" type="button">${ICON_WIN_CLOSE}</button>
    </div>
  `;
}

function renderDesktopStageArea(
  state: ManagerSnapshot,
  provider: ProviderInfo,
  isGroupsView: boolean
): string {
  const drawerOpen = canShowDesktopDrawer();
  const activeAcc = !isGroupsView ? findAccountRecord(state, state.activeAccount) : undefined;
  const activeExt = !isGroupsView ? findExternalAgent(state, state.activeAccount) : undefined;
  const activeGroup = isGroupsView
    ? (state.groupChats.find((g) => g.id === state.activeGroupId) ?? state.groupChats[0])
    : undefined;
  const isWebViewStage =
    !isGroupsView &&
    Boolean(activeAcc) &&
    !usesNativeDirectStage(activeAcc) &&
    !effectiveSwitchingKey(state) &&
    state.conflicts.length === 0;
  const winControls = renderWindowsCaptionControls(state.platform);

  if (isWebViewStage && activeAcc) {
    const prov = state.providers.find((p) => p.id === activeAcc.providerId) ?? provider;
    const quotaState = resolveQuotaState(activeAcc);
    const presence = resolveAccountPresence(state, activeAcc);
    const poolName = (state.proxyPools ?? []).find((pl) => pl.id === activeAcc.proxyPoolId)?.name;
    const routeLabel = poolName ? `Proxy pool: ${poolName}` : activeAcc.proxyUrl ? "Individual proxy" : "";
    const supportsLightweight =
      activeAcc.providerId === "muse" &&
      (activeAcc.authState === "authenticated" || Boolean(activeAcc.lightweightChat));
    const modeHtml = supportsLightweight
      ? `
        <div class="wx-mode-seg" role="group" aria-label="Chat mode">
          <button class="wx-mode-opt" data-provider-id="${escapeHtml(activeAcc.providerId)}" data-toggle-lightweight-uuid="${escapeHtml(activeAcc.uuid)}" data-lightweight-enabled="0" title="Switch to lightweight native protocol chat" type="button">⚡ Protocol</button>
          <span class="wx-mode-opt active">Web</span>
        </div>
      `
      : `<span class="wx-stage-mode-pill webview">Isolated web</span>`;
    return `
      <main class="wx-stage wx-stage-webview">
        <header class="wx-stage-header" data-wx-drag="1">
          <div class="wx-stage-title-wrap" data-wx-drag="1">
            ${renderDesktopPaneToggleGroup()}
            <span class="wx-hdr-presence ${presence.state}" title="${escapeHtml(presence.label)}"></span>
            <span class="wx-stage-title">${escapeHtml(activeAcc.alias)}</span>
            <span class="wx-brand-tag">${escapeHtml(prov.shortName)}</span>
            ${modeHtml}
            ${
              presence.state === "limited"
                ? `<button class="wx-limit-switch-btn" data-smart-switch-provider="${escapeHtml(activeAcc.providerId)}" type="button" title="This account has reached its quota. Click to switch to an account with quota remaining">Quota reached${presence.resetText ? ` · ${escapeHtml(presence.resetText)}` : ""} · Smart switch</button>`
                : activeAcc.quotaText
                  ? `<span class="wx-stage-quota-pill ${quotaState.status}">${escapeHtml(activeAcc.quotaText)}</span>`
                  : ""
            }
            ${routeLabel ? `<span class="wx-stage-route-pill">${escapeHtml(routeLabel)}</span>` : ""}
          </div>
          <div class="wx-stage-actions">
            <button class="icon-only" data-provider-id="${escapeHtml(activeAcc.providerId)}" data-reload-uuid="${escapeHtml(activeAcc.uuid)}" type="button" title="Refresh page">${ICON_REFRESH}</button>
            <button id="desktop-drawer-toggle-btn" class="icon-only ${drawerOpen ? "active" : ""}" type="button" title="${drawerOpen ? "Close details panel" : "Open details panel"}">${ICON_MORE_DOTS}</button>
            ${winControls}
          </div>
        </header>
        <div class="wx-stage-split">
          <div class="wx-webview-mount-hole"></div>
          ${drawerOpen ? renderDesktopDetailDrawer(state, provider, false) : ""}
        </div>
      </main>
    `;
  }

  const hasTarget = isGroupsView ? Boolean(activeGroup) : Boolean(activeAcc || activeExt);
  const stageBodyHtml = isGroupsView ? renderGroupRightStage(state) : renderRightStage(state, provider);
  const hasTopHeader =
    stageBodyHtml.includes("wx-direct-header") || stageBodyHtml.includes("wx-group-header");
  return `
    <main class="wx-stage">
      <div class="wx-stage-split">
        <div class="wx-stage-primary">
          ${hasTopHeader ? "" : `<div class="wx-stage-drag-bar" data-wx-drag="1">${renderDesktopPaneToggleGroup()}</div>`}
          ${stageBodyHtml}
          ${winControls}
          ${
            hasTarget && state.conflicts.length === 0
              ? `<button id="desktop-drawer-toggle-btn" class="wx-drawer-corner-btn ${drawerOpen ? "active" : ""}" type="button" title="${drawerOpen ? "Close details panel" : "Open details panel"}">${ICON_MORE_DOTS}</button>`
              : ""
          }
        </div>
        ${drawerOpen && hasTarget && state.conflicts.length === 0 ? renderDesktopDetailDrawer(state, provider, isGroupsView) : ""}
      </div>
    </main>
  `;
}

function isSameKey(a: AccountKey | null, b: AccountRecord): boolean {
  return Boolean(a && a.providerId === b.providerId && a.uuid === b.uuid);
}

function sameAccountKey(a: AccountKey, b: AccountKey): boolean {
  return a.providerId === b.providerId && a.uuid === b.uuid;
}

function isMobilePlatform(platform: ManagerSnapshot["platform"] | undefined): boolean {
  return platform === "android" || platform === "ios";
}

function syncViewModeFromSnapshot(state: ManagerSnapshot | null): void {
  if (!state) return;
  if (state.activeGroupId) {
    viewMode = "groups";
  } else if (state.activeAccount || state.switchingAccount) {
    viewMode = "provider";
  }
}

function findAccountPageError(
  state: ManagerSnapshot | null,
  key: AccountKey
): string | null {
  if (!state?.accountErrors) return null;
  const hit = state.accountErrors.find(
    (e) => e.providerId === key.providerId && e.uuid === key.uuid
  );
  return hit && hit.message.trim() ? hit.message.trim() : null;
}

function isAccountGroupEligible(state: ManagerSnapshot, acc: AccountRecord): boolean {
  if (isContactsOnlyProvider(acc.providerId)) return false;
  const provider = state.providers.find((p) => p.id === acc.providerId);
  if (!provider || !provider.enabled) return false;
  if (acc.authState !== "authenticated") return false;
  if (typeof acc.cookieExpiresAtMs === "number" && acc.cookieExpiresAtMs <= Date.now()) {
    return false;
  }
  if (findAccountPageError(state, acc)) return false;
  return true;
}

function formatShortTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatChatDividerTime(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const timeStr = formatShortTime(ms);
  const sameYear = d.getFullYear() === now.getFullYear();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);
  if (diffDays === 0) return timeStr;
  if (diffDays === 1) return `Yesterday ${timeStr}`;
  if (sameYear) return `${d.getMonth() + 1}/${d.getDate()} ${timeStr}`;
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${timeStr}`;
}

function shouldShowChatTimeDivider(prevMs: number | null, currMs: number): boolean {
  if (prevMs === null) return true;
  if (currMs - prevMs >= 5 * 60 * 1000) return true;
  const p = new Date(prevMs);
  const c = new Date(currMs);
  return (
    p.getFullYear() !== c.getFullYear() ||
    p.getMonth() !== c.getMonth() ||
    p.getDate() !== c.getDate()
  );
}

function renderUserAvatarHtml(): string {
  return `<div class="chat-user-avatar" aria-hidden="true">${ICON_ME}</div>`;
}

function groupHasNeedsAuth(group: GroupChatRecord): boolean {
  return group.messages.some((m) => m.status === "needs_auth");
}

function isExternalProviderId(providerId: ProviderId): boolean {
  return providerId === "api" || providerId === "cli";
}

function isContactsOnlyProvider(providerId: ProviderId): boolean {
  return providerId === "twitter" || providerId === "telegram";
}

function findAccountRecord(state: ManagerSnapshot, key: AccountKey | null): AccountRecord | undefined {
  if (!key || isExternalProviderId(key.providerId)) return undefined;
  return state.accounts.find((a) => a.providerId === key.providerId && a.uuid === key.uuid);
}

function findExternalAgent(state: ManagerSnapshot, key: AccountKey | null): ExternalAgentRecord | undefined {
  if (!key || !isExternalProviderId(key.providerId)) return undefined;
  return (state.externalAgents ?? []).find((e) => e.id === key.uuid);
}

function resolveMemberMeta(
  state: ManagerSnapshot,
  key: AccountKey
): {
  key: AccountKey;
  isExternal: boolean;
  acc?: AccountRecord;
  ext?: ExternalAgentRecord;
  alias: string;
  providerShort: string;
  loggedOut: boolean;
  pageError: string | null;
  warm: boolean;
} {
  if (isExternalProviderId(key.providerId)) {
    const ext = findExternalAgent(state, key);
    return {
      key,
      isExternal: true,
      ext,
      alias: ext?.name ?? key.uuid.slice(0, 6),
      providerShort: key.providerId === "api" ? "API" : "CLI",
      loggedOut: !ext,
      pageError: null,
      warm: Boolean(ext),
    };
  }
  const acc = findAccountRecord(state, key);
  const pInfo = state.providers.find((p) => p.id === key.providerId);
  const loggedOut = !acc || acc.authState === "logged_out";
  return {
    key,
    isExternal: false,
    acc,
    alias: acc?.alias ?? key.uuid.slice(0, 6),
    providerShort: pInfo?.shortName ?? "Archived",
    loggedOut,
    pageError: loggedOut ? null : findAccountPageError(state, key),
    warm: state.warmAccounts.some((w) => sameAccountKey(w, key)),
  };
}

function resolveMemberCategory(
  state: ManagerSnapshot,
  key: AccountKey
): { id: string; label: string } {
  if (key.providerId === "api") {
    return { id: "api", label: "OpenAI API" };
  }
  if (key.providerId === "cli") {
    return { id: "cli", label: "Local CLI" };
  }
  const pInfo = state.providers.find((p) => p.id === key.providerId);
  return {
    id: pInfo?.id ?? "archived",
    label: pInfo?.shortName ?? "Archived member",
  };
}

function groupByMemberCategory<T extends { key: AccountKey }>(
  state: ManagerSnapshot,
  items: T[]
): Array<{ id: string; label: string; items: T[] }> {
  const buckets = new Map<string, { id: string; label: string; items: T[] }>();
  for (const item of items) {
    const cat = resolveMemberCategory(state, item.key);
    let bucket = buckets.get(cat.id);
    if (!bucket) {
      bucket = { ...cat, items: [] };
      buckets.set(cat.id, bucket);
    }
    bucket.items.push(item);
  }
  const orderedIds: string[] = [
    ...state.providers.map((p) => p.id),
    "api",
    "cli",
  ];
  const result: Array<{ id: string; label: string; items: T[] }> = [];
  for (const id of orderedIds) {
    const b = buckets.get(id);
    if (b && b.items.length > 0) {
      result.push(b);
      buckets.delete(id);
    }
  }
  for (const b of buckets.values()) {
    if (b.items.length > 0) {
      result.push(b);
    }
  }
  return result;
}

function resolveGroupMessageSenderName(state: ManagerSnapshot, msg: GroupChatMessage): string {
  if (msg.sender && isExternalProviderId(msg.sender.providerId)) {
    return findExternalAgent(state, msg.sender)?.name || msg.senderName;
  }
  const acc = findAccountRecord(state, msg.sender);
  return acc ? displayAccountAlias(acc) : msg.senderName;
}

function resolveAccountAvatarUrl(
  acc?: { providerId?: string; avatarUrl?: string | null } | null
): string | undefined {
  if (acc?.avatarUrl) return acc.avatarUrl;
  if (acc?.providerId === "dot") return "/logos/dot.png";
  return undefined;
}

function renderMemberAvatarNode(
  _state: ManagerSnapshot,
  acc: AccountRecord | undefined,
  fallbackName: string,
  extraClass = "",
  externalKind?: ExternalAgentKind
): string {
  if (externalKind) {
    const extCls = externalKind === "openai_api" ? "ext-api" : "ext-cli";
    const badge = externalKind === "openai_api" ? "API" : "CLI";
    return `<div class="avatar ${extCls} ${escapeHtml(extraClass)}">${badge}</div>`;
  }
  const avUrl = resolveAccountAvatarUrl(acc);
  if (avUrl) {
    return `<div class="avatar has-photo ${escapeHtml(extraClass)}"><img src="${escapeHtml(avUrl)}" class="avatar-photo" alt="" draggable="false" /></div>`;
  }
  const cls = acc ? acc.providerId : "custom";
  const label = acc ? displayAccountAlias(acc) : fallbackName;
  const initial = Array.from(label.trim())[0]?.toUpperCase() || "#";
  return `<div class="avatar ${cls} ${escapeHtml(extraClass)}">${escapeHtml(initial)}</div>`;
}

function effectiveSwitchingKey(state: ManagerSnapshot): AccountKey | null {
  return state.switchingAccount ?? optimisticSwitching;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderProviderLogo(provider: ProviderInfo, extraClass = ""): string {
  const cfg = PROVIDER_LOGOS[provider.id];
  if (cfg) {
    const cls = `${extraClass} ${cfg.fullBleed ? "full-bleed" : ""} ${cfg.monoDark ? "mono-dark-logo" : ""}`.trim();
    return `<img src="${cfg.src}" alt="${escapeHtml(provider.shortName)}" class="${cls}" draggable="false" />`;
  }
  const initial = Array.from(provider.shortName.trim())[0]?.toUpperCase() || "A";
  const color = provider.isCustom ? customProviderBadgeColor(provider.id) : "";
  const styleAttr = color ? ` style="background:${color};color:#fff"` : "";
  return `<span class="group-provider-tag ${escapeHtml(extraClass)}"${styleAttr}>${escapeHtml(initial)}</span>`;
}

function renderCategoryIcon(
  state: ManagerSnapshot,
  cat: { id: string; label: string }
): string {
  if (cat.id === "api") {
    return `<span class="cat-ext-icon ext-api" aria-hidden="true">API</span>`;
  }
  if (cat.id === "cli") {
    return `<span class="cat-ext-icon ext-cli" aria-hidden="true">&gt;_</span>`;
  }
  const provider = state.providers.find((p) => p.id === cat.id);
  if (provider) {
    return renderProviderLogo(provider, "cat-logo-img");
  }
  const initial = Array.from(cat.label.trim())[0]?.toUpperCase() || "A";
  return `<span class="group-provider-tag">${escapeHtml(initial)}</span>`;
}

function computeAvatarText(acc: AccountRecord): string {
  if (acc.autoAlias) {
    return "@";
  }
  const clean = acc.alias.trim();
  const first = Array.from(clean)[0];
  return first ? first.toUpperCase() : "#";
}

function displayAccountAlias(acc: AccountRecord): string {
  if (!acc.autoAlias) return acc.alias;
  if (acc.alias === "\u5df2\u767b\u5f55\u8d26\u53f7") return "Signed-in account";
  if (acc.alias === "\u5f85\u767b\u5f55\u8d26\u53f7") return "Account awaiting sign-in";
  return acc.alias;
}

function displayMemberAlias(meta: { acc?: AccountRecord | null; alias: string }): string {
  return meta.acc ? displayAccountAlias(meta.acc) : meta.alias;
}

function splitQuotaValue(raw: string): { main: string; note: string | null } {
  const m = raw.trim().match(/^(.*?)\s*[ ((]([^）)]+)[）)]\s*$/);
  if (m && m[1].trim()) {
    return { main: m[1].trim(), note: m[2].trim() };
  }
  return { main: raw.trim(), note: null };
}

function formatQuotaTextForDisplay(raw: string, fallback: string): string {
  const translated = raw
    .trim()
    .replace(/\u534f\u8bae\u5df2\u8fde\u63a5/g, "Protocol connected")
    .replace(/\u5269\u4f59\u989d\u5ea6/g, "Remaining quota")
    .replace(/\u5269\u4f59/g, "Remaining ")
    .replace(/\u4e0d\u9650\u91cf|\u65e0\u9650(?:\u989d\u5ea6)?/g, "Unlimited")
    .replace(/(?:\u7528\u5c3d|\u8017\u5c3d)/g, "Depleted")
    .replace(/(?:\u7528\u91cf)?\u504f\u4f4e/g, "Low")
    .replace(/\u5df2\u4f7f\u7528|\u5df2\u7528/g, "Used")
    .replace(/\u5df2\u6ee1/g, "Full");
  return /[\u3400-\u9fff]/.test(translated) ? fallback : translated;
}

type QuotaStatus = "normal" | "extra" | "low" | "critical";

function resolveQuotaState(acc: AccountRecord): {
  status: QuotaStatus;
  label: string;
  extraDepleted: boolean;
} {
  if (acc.quotaDetail) {
    const d = acc.quotaDetail;
    const planUsed = d.planUsedPercent;
    const planVal = d.planValue || "";
    const planDepleted =
      (planUsed !== null && planUsed >= 100) ||
      planVal.includes("Used up") ||
      planVal.includes("DEPLETED");
    const planLow =
      !planDepleted &&
      ((planUsed !== null && planUsed >= 85) ||
        planVal.includes("Low") ||
        planVal.includes("LOW"));
    const hasExtra = Boolean(
      d.extraLabel || d.extraValue || d.extraUsedPercent !== null
    );
    const extraUsed = d.extraUsedPercent;
    const extraVal = d.extraValue || "";
    const extraDepleted =
      hasExtra &&
      ((extraUsed !== null && extraUsed >= 100) ||
        extraVal.includes("Used up") ||
        extraVal.includes("\u8017\u5c3d") ||
        extraVal.includes("DEPLETED") ||
        /\u5269\u4f59\s*0(\s|\u4e2a|\u53e3|$)/.test(extraVal));
    const extraLow =
      hasExtra &&
      !extraDepleted &&
      ((extraUsed !== null && extraUsed >= 85) ||
        extraVal.includes("Low") ||
        extraVal.includes("LOW"));
    const extraIsCap = Boolean(d.extraLabel && /\u6708|\u5468|monthly|weekly/i.test(d.extraLabel));

    if (extraIsCap) {
      if (planDepleted) {
        return { status: "critical", label: "Daily limit reached", extraDepleted };
      }
      if (extraDepleted) {
        return { status: "critical", label: "Monthly limit reached", extraDepleted };
      }
      if (planLow || extraLow) {
        return { status: "low", label: "Low", extraDepleted };
      }
      return { status: "normal", label: "", extraDepleted };
    }

    if (planDepleted) {
      if (!hasExtra || extraDepleted) {
        return { status: "critical", label: "Depleted", extraDepleted };
      }
      if (extraLow) {
        return { status: "low", label: "Low", extraDepleted };
      }
      return { status: "extra", label: "Using extra quota", extraDepleted };
    }
    if (planLow) {
      if (!hasExtra || extraDepleted) {
        return { status: "low", label: "Low", extraDepleted };
      }
      return { status: "normal", label: "", extraDepleted };
    }
    return { status: "normal", label: "", extraDepleted };
  }

  if (acc.quotaPercent === 0 || Boolean(acc.quotaText?.includes("Used up"))) {
    return { status: "critical", label: "Depleted", extraDepleted: false };
  }
  if (
    (typeof acc.quotaPercent === "number" && acc.quotaPercent <= 15) ||
    Boolean(acc.quotaText?.includes("Low"))
  ) {
    return { status: "low", label: "Low", extraDepleted: false };
  }
  return { status: "normal", label: "", extraDepleted: false };
}

function scoreAccountAvailability(
  acc: AccountRecord,
  pageError?: string | null
): {
  tier: number;
  score: number;
  available: boolean;
} {
  if (acc.authState === "logged_out" || pageError) {
    return { tier: 0, score: -1, available: false };
  }
  const q = resolveQuotaState(acc);
  if (q.status === "critical") {
    return { tier: 1, score: 0, available: false };
  }
  const d = acc.quotaDetail;
  if (d) {
    if (d.planUsedPercent === null && /\u65e0\u9650|UNLIMITED/i.test(d.planValue)) {
      return { tier: 6, score: 100, available: true };
    }
    const extraIsCap = Boolean(d.extraLabel && /\u6708|\u5468|monthly|weekly/i.test(d.extraLabel));
    if (q.status === "extra") {
      const extraRem =
        typeof d.extraUsedPercent === "number" ? Math.max(0, 100 - d.extraUsedPercent) : 50;
      return { tier: 2, score: 200 + extraRem, available: true };
    }
    let rem =
      typeof d.planUsedPercent === "number"
        ? Math.max(0, 100 - d.planUsedPercent)
        : typeof acc.quotaPercent === "number"
          ? acc.quotaPercent
          : 50;
    if (extraIsCap && typeof d.extraUsedPercent === "number") {
      rem = Math.min(rem, Math.max(0, 100 - d.extraUsedPercent));
    }
    return { tier: q.status === "low" ? 3 : 5, score: rem, available: true };
  }
  if (typeof acc.quotaPercent === "number") {
    return { tier: q.status === "low" ? 3 : 5, score: acc.quotaPercent, available: true };
  }
  if (acc.authState === "authenticated") {
    return { tier: 4, score: 50, available: true };
  }
  return { tier: 2, score: 50, available: true };
}

function compareAccountAvailability(
  a: AccountRecord,
  b: AccountRecord,
  state?: ManagerSnapshot | null
): number {
  const sa = scoreAccountAvailability(a, state ? findAccountPageError(state, a) : null);
  const sb = scoreAccountAvailability(b, state ? findAccountPageError(state, b) : null);
  if (sb.tier !== sa.tier) return sb.tier - sa.tier;
  return sb.score - sa.score;
}

function formatShortResetText(raw: string | null): string {
  const clean = (raw ?? "").trim();
  if (!clean) return "";
  const m = clean.match(/^(?:\u6bcf\u5468\u9650\u989d\u5c06\u5728|\u5468\u9650\u989d\u91cd\u7f6e\u65f6\u95f4[:：]?|\u5c06\u5728)\s*(.+?)\s*$/);
  if (m && m[1]) {
    const inner = m[1].trim().replace(/\u91cd\u7f6e$/, "").trim();
    return `${inner} reset`;
  }
  return clean;
}

function formatShortExtraText(
  detail: QuotaDetail,
  extraDepleted: boolean
): string | null {
  if (
    !detail.extraLabel &&
    !detail.extraValue &&
    detail.extraUsedPercent === null
  ) {
    return null;
  }
  const prefix = detail.extraLabel && /\u6708|monthly/i.test(detail.extraLabel) ? "Monthly" : "Extra";
  if (extraDepleted) {
    return `${prefix} 100% · Depleted`;
  }
  const parsed = splitQuotaValue(detail.extraValue ?? "");
  const pctPart =
    typeof detail.extraUsedPercent === "number"
      ? `${detail.extraUsedPercent}%`
      : parsed.main.replace(/^\u5df2\u4f7f\u7528\s*/, "").trim();
  const notePart = parsed.note
    ? parsed.note
        .replace(/^\u5269\u4f59\s*/, "Remaining ")
        .replace(/\u4e2a?\u53e3\u4ee4$/, "")
        .replace(/\s*tokens?$/i, "")
        .trim()
    : "";
  if (pctPart && notePart) {
    return `${prefix} ${pctPart} · ${notePart}`;
  }
  if (notePart) {
    return `${prefix} · ${notePart}`;
  }
  if (pctPart) {
    return `${prefix} ${pctPart}`;
  }
  return detail.extraLabel ?? "Extra quota";
}

type CookieExpiryTone = "normal" | "warn" | "critical" | "expired" | "session";

interface CookieExpiryDisplay {
  tone: CookieExpiryTone;
  shortText: string;
  detailText: string;
  tooltip: string;
}

function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatCookieExpiry(acc: AccountRecord): CookieExpiryDisplay | null {
  if (acc.authState === "logged_out") return null;

  if (typeof acc.cookieExpiresAtMs === "number") {
    const diffMs = acc.cookieExpiresAtMs - Date.now();
    const absStr = formatLocalDateTime(acc.cookieExpiresAtMs);
    if (diffMs <= 0) {
      return {
        tone: "expired",
        shortText: "Cookie expired",
        detailText: `Cookie expired on ${absStr} (sign in again or refresh)`,
        tooltip: `Cookie expiration: ${absStr}`,
      };
    }

    const days = Math.floor(diffMs / 86_400_000);
    const hours = Math.floor((diffMs % 86_400_000) / 3_600_000);
    const mins = Math.max(1, Math.floor((diffMs % 3_600_000) / 60_000));

    const shortText =
      days >= 365
        ? `Cookie expires in about ${(days / 365).toFixed(1).replace(/\.0$/, "")} years`
        : days >= 1
          ? `Cookie expires in ${days} days`
          : hours >= 1
            ? `Cookie expires in ${hours} hours`
            : `Cookie expires in ${mins} minutes`;

    const fullRem =
      days >= 1 && hours > 0
        ? `${days} days ${hours} hours`
        : days >= 1
          ? `${days} days`
          : hours >= 1
            ? `${hours} hours ${mins} minutes`
            : `${mins} minutes`;

    const tone: CookieExpiryTone =
      diffMs <= 24 * 3_600_000
        ? "critical"
        : diffMs <= 7 * 86_400_000
          ? "warn"
          : "normal";

    return {
      tone,
      shortText,
      detailText: `Cookie expires on ${absStr} (${fullRem} remaining)`,
      tooltip: `Cookie expires on ${absStr}`,
    };
  }

  if (acc.cookieSessionOnly) {
    return {
      tone: "session",
      shortText: "Session only",
      detailText: "Session cookie (you may need to sign in again after closing the app)",
      tooltip: "Browser session cookie; no fixed expiration is set",
    };
  }

  return null;
}

function renderQuotaDetailPanel(
  detail: QuotaDetail,
  status: QuotaStatus,
  extraDepleted: boolean
): string {
  const shortVal =
    typeof detail.planUsedPercent === "number"
      ? `${detail.planUsedPercent}%`
      : splitQuotaValue(detail.planValue).main;
  const clamped =
    typeof detail.planUsedPercent === "number"
      ? Math.max(0, Math.min(100, detail.planUsedPercent))
      : null;
  const barHtml =
    clamped !== null
      ? `<div class="quota-bar-track ${status}"><div class="quota-bar-fill ${status} ${clamped > 0 ? "has-fill" : ""}" style="width:${clamped}%"></div></div>`
      : `<div class="quota-compact-spacer"></div>`;

  const rawReset = detail.planSubtext ?? "";
  const shortReset = formatShortResetText(rawReset);
  const shortExtra = formatShortExtraText(detail, extraDepleted);
  const fullExtraTitle = [
    detail.extraLabel,
    detail.extraValue,
    detail.extraSubtext,
  ]
    .filter(Boolean)
    .join(" · ");

  const metaHtml =
    shortReset || shortExtra
      ? `
        <div class="quota-compact-meta">
          <span class="quota-sub-text" title="${escapeHtml(rawReset)}">${escapeHtml(shortReset)}</span>
          ${shortExtra ? `<span class="quota-extra-pill ${status}" title="${escapeHtml(fullExtraTitle)}">${escapeHtml(shortExtra)}</span>` : ""}
        </div>
      `
      : "";

  return `
    <div class="quota-compact-main">
      <span class="quota-plan-label ${status}">${escapeHtml(detail.planLabel)}</span>
      ${barHtml}
      <span class="quota-val ${status}">${escapeHtml(shortVal)}</span>
    </div>
    ${metaHtml}
  `;
}

function saveChatMessageScrollPositions(): void {
  document.querySelectorAll<HTMLElement>(".group-messages[data-chat-scroll-key]").forEach((msgEl) => {
    const key = msgEl.dataset.chatScrollKey;
    if (!key || msgEl.clientHeight <= 0) return;
    const atBottom = msgEl.scrollHeight - msgEl.scrollTop - msgEl.clientHeight <= 64;
    chatScrollStates[key] = {
      scrollTop: msgEl.scrollTop,
      atBottom,
    };
  });
}

function restoreChatMessageScrollPositions(): void {
  document.querySelectorAll<HTMLElement>(".group-messages[data-chat-scroll-key]").forEach((msgEl) => {
    const key = msgEl.dataset.chatScrollKey;
    if (!key) return;
    const saved = chatScrollStates[key];
    const forceBottom = forceChatScrollBottomKeys.has(key);
    if (forceBottom || !saved || saved.atBottom) {
      msgEl.scrollTop = msgEl.scrollHeight;
      if (forceBottom && msgEl.clientHeight > 0) {
        forceChatScrollBottomKeys.delete(key);
      }
      if (msgEl.clientHeight > 0) {
        chatScrollStates[key] = {
          scrollTop: msgEl.scrollTop,
          atBottom: true,
        };
      }
    } else {
      msgEl.scrollTop = saved.scrollTop;
    }
  });
  if (pendingScrollMessageId) {
    const targetId = pendingScrollMessageId;
    const hitEl = document.querySelector<HTMLElement>(`.group-msg[data-msg-id="${CSS.escape(targetId)}"]`);
    if (hitEl) {
      pendingScrollMessageId = null;
      hitEl.scrollIntoView({ behavior: "smooth", block: "center" });
      hitEl.classList.add("is-search-hit");
      window.setTimeout(() => {
        hitEl.classList.remove("is-search-hit");
      }, 2200);
    }
  }
}

function saveScrollPosition(): void {
  if (!snapshot) return;
  const listEl = document.querySelector<HTMLElement>(".account-list");
  if (listEl) {
    if (viewMode === "groups") {
      lastGroupListScroll = listEl.scrollTop;
    } else {
      scrollOffsets[snapshot.selectedProviderId] = listEl.scrollTop;
    }
  }
  const mobileScrollEl = document.querySelector<HTMLElement>(".mobile-im-scroll");
  if (mobileScrollEl) {
    scrollOffsets[`mobile:${mobileTab}`] = mobileScrollEl.scrollTop;
  }
  const desktopScrollEl = document.querySelector<HTMLElement>(".wx-list-scroll");
  if (desktopScrollEl) {
    scrollOffsets[`desktop:${desktopTab}`] = desktopScrollEl.scrollTop;
  }
  const chatFilterBarEl = document.querySelector<HTMLElement>(".wx-chat-filter-bar");
  if (chatFilterBarEl) {
    lastChatFilterBarScrollLeft = chatFilterBarEl.scrollLeft;
  }
  saveChatMessageScrollPositions();
  const modalOverlayEl = document.querySelector<HTMLElement>(".inline-modal");
  if (modalOverlayEl) {
    modalOverlayScrollTop = modalOverlayEl.scrollTop;
  }
  const pickerEl = document.querySelector<HTMLElement>(".group-member-picker");
  if (pickerEl) {
    groupMemberPickerScrollTop = pickerEl.scrollTop;
  }
  const modalCardEl = document.querySelector<HTMLElement>(".modal-card");
  if (modalCardEl) {
    modalCardScrollTop = modalCardEl.scrollTop;
  }
}

function restoreScrollPosition(): void {
  if (!snapshot) return;
  suppressQuotaScrollHideUntil = Date.now() + 180;
  const listEl = document.querySelector<HTMLElement>(".account-list");
  if (listEl) {
    listEl.scrollTop =
      viewMode === "groups"
        ? lastGroupListScroll
        : (scrollOffsets[snapshot.selectedProviderId] ?? 0);
  }
  const mobileScrollEl = document.querySelector<HTMLElement>(".mobile-im-scroll");
  if (mobileScrollEl) {
    mobileScrollEl.scrollTop = scrollOffsets[`mobile:${mobileTab}`] ?? 0;
  }
  const desktopScrollEl = document.querySelector<HTMLElement>(".wx-list-scroll");
  if (desktopScrollEl) {
    desktopScrollEl.scrollTop = scrollOffsets[`desktop:${desktopTab}`] ?? 0;
  }
  const chatFilterBarEl = document.querySelector<HTMLElement>(".wx-chat-filter-bar");
  if (chatFilterBarEl) {
    chatFilterBarEl.scrollLeft = lastChatFilterBarScrollLeft;
  }
  restoreChatMessageScrollPositions();
  if (modal.kind !== "none") {
    const modalOverlayEl = document.querySelector<HTMLElement>(".inline-modal");
    if (modalOverlayEl) {
      modalOverlayEl.scrollTop = modalOverlayScrollTop;
    }
    const pickerEl = document.querySelector<HTMLElement>(".group-member-picker");
    if (pickerEl) {
      pickerEl.scrollTop = groupMemberPickerScrollTop;
    }
    const modalCardEl = document.querySelector<HTMLElement>(".modal-card");
    if (modalCardEl) {
      modalCardEl.scrollTop = modalCardScrollTop;
    }
  }
}

function rerenderPreservingScroll(): void {
  saveScrollPosition();
  render();
  restoreScrollPosition();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(1)} ${units[idx]}`;
}

function formatProgressSummary(evt: UpdateProgressEvent): string {
  if (evt.stage === "verifying") return "Verifying…";
  if (evt.stage === "installing") return "Replacing…";
  if (evt.stage === "ready") return "Complete";
  if (evt.stage === "needs_permission") return "Authorization required";
  const pct = typeof evt.percent === "number" ? `${evt.percent}%` : "";
  const transferred = evt.total
    ? `${formatBytes(evt.downloaded)} / ${formatBytes(evt.total)}`
    : evt.downloaded > 0
      ? formatBytes(evt.downloaded)
      : "";
  if (pct && transferred) return `${pct} · ${transferred}`;
  return pct || transferred;
}

async function runCheckForUpdates(silent: boolean): Promise<void> {
  if (updateState.checking || updateState.installing) return;
  updateState.checking = true;
  if (!silent) {
    updateState.error = null;
    updateState.outcomeStatus = null;
    updateState.outcomeMessage = null;
    if (modal.kind === "update") {
      rerenderPreservingScroll();
    }
  }
  try {
    const res = await invoke<UpdateCheckResult>("check_for_updates");
    updateState.result = res;
    updateState.error = null;
    updateState.lastCheckedAt = Date.now();
    updateState.lastFailedAt = 0;
  } catch (err) {
    updateState.lastFailedAt = Date.now();
    if (!silent) {
      updateState.error = String(err);
    }
  } finally {
    updateState.checking = false;
    if (!silent || updateState.result?.hasUpdate || modal.kind === "update") {
      rerenderPreservingScroll();
    }
  }
}

async function maybeAutoCheckForUpdates(): Promise<void> {
  if (updateState.checking || updateState.installing) return;
  const now = Date.now();
  if (updateState.lastCheckedAt === 0) {
    if (updateState.lastFailedAt === 0 || now - updateState.lastFailedAt >= 2 * 60 * 1000) {
      await runCheckForUpdates(true);
    }
    return;
  }
  const interval = updateState.result?.hasUpdate ? 2 * 60 * 60 * 1000 : 30 * 60 * 1000;
  if (now - updateState.lastCheckedAt >= interval) {
    await runCheckForUpdates(true);
  }
}

async function runDownloadAndInstall(): Promise<void> {
  const res = updateState.result;
  if (!res?.downloadUrl || updateState.checking || updateState.installing) return;
  updateState.installing = true;
  updateState.error = null;
  updateState.outcomeStatus = null;
  updateState.outcomeMessage = null;
  lastRenderedUpdateStage = "downloading";
  updateState.progress = {
    stage: "downloading",
    downloaded: 0,
    total: res.size,
    percent: 0,
    message: "Preparing download…",
  };
  rerenderPreservingScroll();
  try {
    const outcome = await invoke<InstallUpdateOutcome>("download_and_install_update", {
      request: {
        version: res.latestVersion,
        downloadUrl: res.downloadUrl,
        sha256: res.sha256,
        filename: res.filename,
      },
    });
    updateState.outcomeStatus = outcome.status;
    updateState.outcomeMessage = outcome.message;
  } catch (err) {
    updateState.error = String(err);
  } finally {
    updateState.installing = false;
    rerenderPreservingScroll();
  }
}

async function setModal(
  next: ModalMode,
  fromMobileHistory = false
): Promise<void> {
  if (modal.kind === "sync" && next.kind !== "sync" && modal.lanShareInfo) {
    void invoke("stop_lan_sync_share").catch(() => {});
  }
  const restoredMobileModalParent =
    next.kind === "none" &&
    modal.kind === "external-agents" &&
    mobileModalReturnStack.length > 0;
  if (restoredMobileModalParent) {
    next = mobileModalReturnStack.pop()!;
  }
  const prevKind = modal.kind;
  const wasActive = prevKind !== "none";
  const isActive = next.kind !== "none";
  const isMobile = Boolean(snapshot && isMobilePlatform(snapshot.platform));
  const shouldPushMobileModalHistory =
    !fromMobileHistory &&
    isMobile &&
    ((!wasActive &&
      isActive &&
      (mobileTab === "me" ||
        (mobileTab === "contacts" &&
          (next.kind === "add" || next.kind === "external-agents")) ||
        next.kind === "group")) ||
      (prevKind === "group" && next.kind === "external-agents"));
  const shouldPopMobileModalHistory =
    !fromMobileHistory &&
    mobileModalHistoryDepth > 0 &&
    ((wasActive && !isActive) || restoredMobileModalParent);
  if (shouldPushMobileModalHistory) {
    const currentState = window.history.state;
    const baseState =
      currentState && typeof currentState === "object"
        ? (currentState as Record<string, unknown>)
        : {};
    window.history.pushState(baseState, "");
    if (modal.kind === "group" && next.kind === "external-agents") {
      mobileModalReturnStack.push(modal);
    }
    mobileModalHistoryDepth += 1;
  }
  if (shouldPopMobileModalHistory) {
    mobileModalHistoryDepth -= 1;
    mobileModalHistoryPopPending += 1;
  }
  if (next.kind !== prevKind) {
    if (prevKind === "settings" && modal.kind === "settings" && next.kind !== "settings") {
      const savedZoom = clampUiZoomPercent(snapshot?.settings?.uiZoomPercent);
      if (modal.uiZoomPercent !== savedZoom) {
        void applyFrontendUiZoom(savedZoom, false);
      }
    }
    shouldAnimateModal = isActive;
    modalOverlayScrollTop = 0;
    groupMemberPickerScrollTop = 0;
    modalCardScrollTop = 0;
  }
  modal = next;
  if (wasActive !== isActive) {
    try {
      snapshot = await invoke<ManagerSnapshot>("set_modal_active", {
        active: isActive,
      });
    } catch (err) {
      if (snapshot) {
        snapshot = { ...snapshot, notice: String(err) };
      }
    }
  }
  render();
  if (shouldPopMobileModalHistory) {
    window.history.back();
  }
  if (next.kind === "add" || next.kind === "rename") {
    const input = document.querySelector<HTMLInputElement>("#modal-alias-input");
    if (input) {
      input.focus();
      input.select();
    }
  } else if (next.kind === "group") {
    const input = document.querySelector<HTMLInputElement>("#modal-group-name-input");
    if (input) {
      input.focus();
      input.select();
    }
  } else if (next.kind === "group-knowledge") {
    document.querySelector<HTMLTextAreaElement>("#modal-group-context-input")?.focus();
  } else if (next.kind === "settings") {
    document.querySelector<HTMLInputElement>("#modal-shortcut-input")?.focus();
  } else if (next.kind === "remove" || next.kind === "delete-group") {
    document.querySelector<HTMLButtonElement>("#modal-confirm-btn")?.focus();
  }
}

let navSwitchGen = 0;

async function callCommand(
  cmd: string,
  args: Record<string, unknown> = {},
  optimisticTarget: AccountKey | null = null,
  minRenderDelayMs = 0
): Promise<boolean> {
  const isNavCmd =
    cmd === "switch_account" || cmd === "select_group_chat" || cmd === "select_provider";
  const isGroupSendCmd = cmd === "send_group_message";
  if (isNavCmd) {
    const myGen = ++navSwitchGen;
    saveScrollPosition();
    if (optimisticTarget) {
      optimisticSwitching = optimisticTarget;
      if (snapshot) {
        snapshot = { ...snapshot, activeAccount: null };
      }
      render();
      restoreScrollPosition();
    }
    try {
      const nextSnap = await invoke<ManagerSnapshot>(cmd, args);
      if (myGen !== navSwitchGen) return true;
      snapshot = nextSnap;
      syncViewModeFromSnapshot(snapshot);
      return true;
    } catch (err) {
      if (myGen === navSwitchGen && snapshot) {
        snapshot = { ...snapshot, notice: String(err) };
      }
      return false;
    } finally {
      if (myGen === navSwitchGen) {
        optimisticSwitching = null;
        render();
        restoreScrollPosition();
      }
    }
  }
  if (isGroupSendCmd) {
    saveScrollPosition();
    try {
      snapshot = await invoke<ManagerSnapshot>(cmd, args);
      syncViewModeFromSnapshot(snapshot);
      return true;
    } catch (err) {
      if (snapshot) {
        snapshot = { ...snapshot, notice: String(err) };
      }
      return false;
    } finally {
      render();
      restoreScrollPosition();
    }
  }
  if (busy) return false;
  busy = true;
  saveScrollPosition();
  const commandStartedAt = performance.now();
  if (optimisticTarget) {
    optimisticSwitching = optimisticTarget;
    if (snapshot) {
      snapshot = { ...snapshot, activeAccount: null };
    }
    render();
    restoreScrollPosition();
  }
  try {
    const commandArgs = cmd === "switch_account" ? { ...args, themeMode } : args;
    snapshot = await invoke<ManagerSnapshot>(cmd, commandArgs);
    syncViewModeFromSnapshot(snapshot);
    return true;
  } catch (err) {
    if (
      (cmd === "add_account" && modal.kind === "add") ||
      (cmd === "rename_account" && modal.kind === "rename") ||
      (cmd === "clear_account_data" && modal.kind === "rename") ||
      (cmd === "import_account_cookies" && modal.kind === "rename") ||
      ((cmd === "create_group_chat" || cmd === "update_group_chat") && modal.kind === "group") ||
      ((cmd === "update_group_knowledge" || cmd === "reset_group_thread_binding") &&
        modal.kind === "group-knowledge") ||
      ((cmd === "upsert_external_agent" || cmd === "delete_external_agent") &&
        modal.kind === "external-agents") ||
      (cmd === "update_app_settings" && modal.kind === "settings")
    ) {
      modal.error = String(err);
    } else if (snapshot) {
      snapshot = { ...snapshot, notice: String(err) };
    }
    return false;
  } finally {
    const remainingDelay = minRenderDelayMs - (performance.now() - commandStartedAt);
    if (remainingDelay > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remainingDelay));
    }
    optimisticSwitching = null;
    busy = false;
    render();
    restoreScrollPosition();
  }
}

function currentProvider(state: ManagerSnapshot): ProviderInfo {
  return (
    state.providers.find((p) => p.id === state.selectedProviderId) ??
    state.providers[0]
  );
}

function renderUpdateModal(): string {
  const res = updateState.result;
  const curVer = res ? res.currentVersion : "...";
  const hasUpdate = Boolean(res?.hasUpdate);
  const title = hasUpdate
    ? `New version available v${escapeHtml(res!.latestVersion)}`
    : "Check for updates";

  const versionRow = res
    ? `
      <div class="update-version-row">
        <span class="update-version-pill">Current v${escapeHtml(curVer)}</span>
        ${
          hasUpdate
            ? `<span>→</span><span class="update-version-pill latest">Latest v${escapeHtml(res.latestVersion)}</span>`
            : ""
        }
        ${res.size ? `<span class="update-size-label">${escapeHtml(formatBytes(res.size))}</span>` : ""}
      </div>
    `
    : `<div class="modal-desc">Connecting to GitHub Releases to check for updates…</div>`;

  let bodyHtml = "";
  if (updateState.checking && !res) {
    bodyHtml = `
      <div class="update-progress-wrap">
        <div class="update-progress-track"><div class="update-progress-fill indeterminate"></div></div>
      </div>
    `;
  } else if (res) {
    const noteText = res.releaseNotes.trim();
    if (hasUpdate) {
      bodyHtml += `<div class="update-notes">${escapeHtml(noteText || "Includes stability improvements and bug fixes.")}</div>`;
      if (!res.downloadUrl) {
        bodyHtml += `<div class="modal-desc">This release has no installer for this platform. Click “Release page” to download it manually.</div>`;
      }
    } else {
      bodyHtml += `<div class="modal-desc">${escapeHtml(noteText || "You’re up to date.")}</div>`;
    }
  }

  const prog = updateState.progress;
  const showProgress =
    prog &&
    prog.stage !== "error" &&
    (updateState.installing ||
      updateState.outcomeStatus === "restarting" ||
      prog.stage === "ready");
  if (showProgress) {
    lastRenderedUpdateStage = prog.stage;
    const isIndeterminate = prog.percent === null;
    const widthStyle = isIndeterminate ? "" : `style="width:${Math.max(0, Math.min(100, prog.percent!))}%"`;
    bodyHtml += `
      <div class="update-progress-wrap">
        <div class="update-progress-meta">
          <span id="update-progress-text">${escapeHtml(prog.message)}</span>
          <span id="update-progress-pct" class="update-progress-pct">${escapeHtml(formatProgressSummary(prog))}</span>
        </div>
        <div class="update-progress-track">
          <div id="update-progress-bar" class="update-progress-fill ${isIndeterminate ? "indeterminate" : ""}" ${widthStyle}></div>
        </div>
      </div>
    `;
  }

  if (updateState.outcomeMessage) {
    bodyHtml += `<div class="update-outcome-box">${escapeHtml(updateState.outcomeMessage)}</div>`;
  }
  if (updateState.error) {
    bodyHtml += `<div class="update-error-box">${escapeHtml(updateState.error)}</div>`;
  }

  const canInstall = hasUpdate && Boolean(res?.downloadUrl);
  const disablePrimary =
    updateState.checking ||
    updateState.installing ||
    updateState.outcomeStatus === "restarting";
  const primaryBtn = canInstall
    ? `<button id="update-install-btn" class="btn primary" type="button" ${disablePrimary ? "disabled" : ""}>${
        updateState.installing
          ? "Updating…"
          : updateState.outcomeStatus === "needs_permission"
            ? "Authorized; continue installation"
            : snapshot?.platform === "ios"
              ? "Download IPA"
              : "Download and update now"
      }</button>`
    : `<button id="update-recheck-btn" class="btn primary" type="button" ${disablePrimary ? "disabled" : ""}>${
        updateState.checking ? "Checking…" : "Check again"
      }</button>`;

  const pageBtn = res?.releasePageUrl
    ? `<button id="update-open-page-btn" class="btn" type="button">Release page</button>`
    : "";

  return `
    <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
      <div class="modal-card">
        <div class="modal-title">${title}</div>
        ${versionRow}
        ${bodyHtml}
        <div class="modal-footer">
          <button id="modal-cancel-btn" class="btn" type="button" ${updateState.installing ? "disabled" : ""}>Close</button>
          <button id="update-community-btn" class="btn" type="button">Community</button>
          ${pageBtn}
          ${primaryBtn}
        </div>
      </div>
    </div>
  `;
}

function supportsAccountProxy(platform: ManagerSnapshot["platform"]): boolean {
  return (
    platform === "macos" ||
    platform === "windows" ||
    platform === "ios" ||
    platform === "android"
  );
}

function formatGroupPickerHint(
  eligibleCount: number,
  ineligibleCount: number,
  selectedCount: number,
  hasPickerContent: boolean
): string {
  if (eligibleCount === 0 && !hasPickerContent) {
    return "No eligible members. Sign in to a web account or add an API / CLI member.";
  }
  if (ineligibleCount > 0) {
    return `Automatically filtered ${ineligibleCount}  signed-out or expired web accounts ( ${selectedCount}/30 selected).`;
  }
  return `Web accounts and API / CLI members can work together ( ${selectedCount}/30 selected).`;
}

function renderModal(state: ManagerSnapshot, provider: ProviderInfo): string {
  const platform = state.platform;
  if (modal.kind === "none") return "";
  if (modal.kind === "update") {
    return renderUpdateModal();
  }
  if (modal.kind === "community") {
    const info = modal.data;
    const qqQrSrc = info?.qrDataUrl || "/community-qr.jpg";
    const groupNumber = info?.wechatId || "1134249277";
    const qrBody = modal.loading
      ? `<div class="community-qr-placeholder"><div class="community-spinner"></div><span>Loading the latest community QR code…</span></div>`
      : `<div class="community-qr-frame"><img src="${escapeHtml(qqQrSrc)}" alt="AI community QR code" class="community-qr-img" /></div>`;

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card community-modal-card">
          <div class="modal-title">${escapeHtml(info?.title || "Join the Multi-Agent Account Manager AI community")}</div>
          <div class="modal-desc">${escapeHtml(info?.subtitle || "Report issues · Request new AI platform integrations · Discuss multi-account workflows")}</div>
          <div class="community-qr-stage">${qrBody}</div>
          <div class="community-tip-box">${escapeHtml(info?.groupTip || "Scan with QQ on your phone to join, or search for group 1134249277.")}</div>
          <div class="community-wechat-row">
            <span>QQ group: <code>${escapeHtml(groupNumber)}</code></span>
            <button id="community-copy-wechat-btn" class="btn mini-test-btn" data-copy-wechat="${escapeHtml(groupNumber)}" type="button">Copy group number</button>
          </div>
          ${info?.updatedAt ? `<div class="modal-hint">Updated: ${escapeHtml(info.updatedAt)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button">Close</button>
            <button id="community-open-github-btn" class="btn" data-github-url="${escapeHtml(info?.githubUrl || "https://github.com/ldjx7/multi-agent-account-manager/discussions")}" type="button">GitHub discussions</button>
            <button id="community-refresh-btn" class="btn primary" type="button" ${modal.loading ? "disabled" : ""}>${modal.loading ? "Refreshing…" : "Refresh QR code"}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "sync") {
    const busyAny = Boolean(
      modal.lanShareBusy ||
        modal.lanPullBusy ||
        modal.lanScanBusy ||
        modal.webdavTestBusy ||
        modal.webdavPushBusy ||
        modal.webdavPullBusy ||
        modal.webdavAutoSaving ||
        modal.fileExportBusy ||
        modal.fileImportBusy
    );
    const shareInfo = modal.lanShareInfo;
    const isRelayActive = shareInfo?.mode === "relay";
    const exportRes = modal.fileExportResult;
    const summary = modal.importSummary;
    const selectedKeySet = new Set(modal.selectedAccountKeys.map((k) => k.toLowerCase()));
    const totalSyncAccounts = state.accounts.length;
    const selectedSyncAccounts = state.accounts.filter((a) =>
      selectedKeySet.has(`${a.providerId}:${a.uuid}`.toLowerCase())
    ).length;
    const syncAccountPickerHtml =
      totalSyncAccounts > 0
        ? `
          <div class="sync-account-picker">
            <div class="sync-account-picker-head">
              <span id="sync-account-picker-count">Accounts to sync/export: ${selectedSyncAccounts === totalSyncAccounts ? `All ${totalSyncAccounts}` : `${selectedSyncAccounts} of ${totalSyncAccounts} selected`}</span>
              <button id="sync-account-picker-toggle" class="mini-btn" type="button" ${busyAny ? "disabled" : ""}>${modal.accountPickerExpanded ? "Collapse" : "Choose accounts"}</button>
            </div>
            ${
              modal.accountPickerExpanded
                ? `
              <div class="sync-account-picker-actions">
                <button id="sync-account-select-all" class="mini-btn" type="button" ${busyAny ? "disabled" : ""}>Select all</button>
                <button id="sync-account-select-none" class="mini-btn" type="button" ${busyAny ? "disabled" : ""}>Clear selection</button>
              </div>
              <div class="sync-account-picker-list">
                ${state.accounts
                  .map((acc) => {
                    const key = `${acc.providerId}:${acc.uuid}`;
                    const checked = selectedKeySet.has(key.toLowerCase());
                    const providerLabel = acc.providerId === "muse" ? "Muse" : acc.providerId === "cue" ? "Cue" : acc.providerId;
                    const authLabel = acc.authState === "authenticated" ? "Signed in" : "Not signed in";
                    return `
                      <label class="sync-account-pick-item">
                        <input class="sync-account-pick-cb" type="checkbox" data-account-key="${escapeHtml(key)}" ${checked ? "checked" : ""} ${busyAny ? "disabled" : ""} />
                        <span class="sync-account-pick-tag">${escapeHtml(providerLabel)}</span>
                        <span class="sync-account-pick-name">${escapeHtml(displayAccountAlias(acc))}</span>
                        <span class="sync-account-pick-auth ${acc.authState === "authenticated" ? "ok" : ""}">${authLabel}</span>
                      </label>
                    `;
                  })
                  .join("")}
              </div>
            `
                : ""
            }
          </div>
        `
        : "";
    const tabBody =
      modal.tab === "lan"
        ? `
          <div class="sync-section">
            <div class="sync-section-title">Sender (create temporary encrypted share)</div>
            <label class="sync-relay-toggle">
              <input id="sync-relay-toggle" type="checkbox" ${modal.relayEnabled ? "checked" : ""} ${busyAny ? "disabled" : ""} />
              <span>Enable the official / Cloudflare encrypted relay (off by default; useful across networks or with a proxy)</span>
            </label>
            ${
              modal.relayEnabled
                ? `
              <div class="sync-privacy-note">No user data is collected. Each sync generates a random, one-time 256-bit key locally for AES-256-GCM end-to-end encryption. The key is included only in the QR code/sync string and is never uploaded to the server. The server temporarily stores ciphertext only and cannot decrypt it; it is destroyed after 3 minutes or as soon as it is fetched.</div>
              <div class="sync-inline-row">
                <input id="sync-relay-url" class="modal-input" maxlength="260" placeholder="Official or custom Cloudflare Worker URL (https://...)" value="${escapeHtml(modal.relayUrlDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
                <button id="sync-lan-start-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.lanShareBusy ? "Uploading encrypted data…" : isRelayActive ? "Generate again" : "Generate encrypted relay code"}</button>
              </div>
            `
                : `
              <div class="modal-hint">By default, sharing uses a direct local network connection (closes after 3 minutes or 3 fetches).</div>
              <div class="sync-inline-row">
                <input id="sync-lan-share-pass" class="modal-input" maxlength="64" placeholder="Passphrase (leave blank to generate a 6-digit PIN)" value="${escapeHtml(modal.lanSharePassDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
                <button id="sync-lan-start-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.lanShareBusy ? "Starting…" : shareInfo && !isRelayActive ? "Restart" : "Start sharing"}</button>
              </div>
            `
            }
            ${
              shareInfo
                ? `
              <div class="sync-qr-wrap">
                <div class="sync-qr-box">${shareInfo.qrSvg}</div>
                <div class="sync-meta-grid">
                  <span class="sync-meta-label">${isRelayActive ? "Relay" : "Local network address"}</span>
                  <span class="sync-meta-val">${escapeHtml(shareInfo.address)}</span>
                  <span class="sync-meta-label">${isRelayActive ? "End-to-end encryption" : "Sync passphrase"}</span>
                  <span class="sync-meta-val">${escapeHtml(shareInfo.passphrase)}</span>
                  <span class="sync-meta-label">Included data</span>
                  <span>${shareInfo.accountCount}  accounts (including  ${shareInfo.cookieAccountCount}  signed-in states)</span>
                  <span class="sync-meta-label">${isRelayActive ? "Destruction policy" : "Expiration"}</span>
                  <span>About 3 minutes / up to ${shareInfo.maxDownloads} fetches${isRelayActive ? " then destroyed automatically" : ""}</span>
                </div>
                <div class="sync-ops-row">
                  <button id="sync-lan-copy-uri-btn" class="mini-btn" type="button">Copy sync string</button>
                  <button id="sync-lan-stop-btn" class="mini-btn danger-btn" type="button">${isRelayActive ? "Destroy and stop now" : "Stop sharing"}</button>
                </div>
              </div>
            `
                : ""
            }
          </div>
          <div class="sync-section">
            <div class="sync-section-title">Receiver (scan or enter a sync string to fetch)</div>
            ${
              isMobilePlatform(state.platform)
                ? `<button id="sync-lan-scan-btn" class="btn primary sync-scan-btn" type="button" ${busyAny ? "disabled" : ""}>${ICON_QR_SCAN}<span>${modal.lanScanBusy ? "Recognizing and syncing…" : "Scan to sync"}</span></button>`
                : ""
            }
            <input id="sync-lan-pull-addr" class="modal-input" maxlength="512" placeholder="Enter a local network address or paste a maam-sync:// sync string (LAN and relay codes supported)" value="${escapeHtml(modal.lanPullAddrDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
            <div class="sync-inline-row">
              <input id="sync-lan-pull-pass" class="modal-input" maxlength="128" placeholder="Passphrase or end-to-end key fragment from QR code" value="${escapeHtml(modal.lanPullPassDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
              <button id="sync-lan-pull-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.lanPullBusy ? "Fetching…" : "Fetch and merge"}</button>
            </div>
          </div>
        `
        : modal.tab === "webdav"
          ? `
          <div class="sync-section">
            <div class="sync-section-title">WebDAV server settings</div>
            <div class="modal-hint">Works with standard WebDAV services such as Nutstore, Nextcloud, AList / OpenList, and NAS. Public servers require HTTPS; HTTP is allowed on a local network. The address and credentials are saved automatically after a successful connection or sync.</div>
            <input id="sync-webdav-url" class="modal-input" maxlength="512" placeholder="WebDAV URL (e.g., https://dav.jianguoyun.com/dav/maam/)" value="${escapeHtml(modal.webdavUrlDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
            <div class="sync-inline-row">
              <input id="sync-webdav-user" class="modal-input" maxlength="128" placeholder="Username / email" value="${escapeHtml(modal.webdavUserDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
              <input id="sync-webdav-pass" class="modal-input" type="password" maxlength="256" placeholder="App password" value="${escapeHtml(modal.webdavPassDraft)}" autocomplete="off" ${busyAny ? "disabled" : ""} />
            </div>
            <div class="sync-inline-row">
              <input id="sync-webdav-filename" class="modal-input" maxlength="128" placeholder="Sync filename (default: maam-sync.maam)" value="${escapeHtml(modal.webdavFilenameDraft)}" autocomplete="off" spellcheck="false" ${busyAny ? "disabled" : ""} />
              <button id="sync-webdav-test-btn" class="btn" type="button" ${busyAny ? "disabled" : ""}>${modal.webdavTestBusy ? "Testing…" : "Test connection"}</button>
            </div>
            ${modal.webdavHint ? `<div class="modal-hint">${escapeHtml(modal.webdavHint)}</div>` : ""}
          </div>
          <div class="sync-section">
            <div class="sync-section-title">End-to-end encrypted upload and incremental download</div>
            <div class="sync-privacy-note">Accounts, time zones, group chats, and Cookies (plus proxy settings if enabled above) are encrypted locally with AES-256-GCM before upload. WebDAV stores ciphertext only; the passphrase is never saved or uploaded. Downloads merge incrementally and do not delete accounts already on this device.</div>
            <input id="sync-webdav-sync-pass" class="modal-input" type="password" maxlength="128" placeholder="Set or enter an end-to-end passphrase (at least 4 characters; use the same on both devices)" value="${escapeHtml(modal.webdavSyncPassDraft)}" autocomplete="off" ${busyAny ? "disabled" : ""} />
            <div class="sync-ops-row">
              <button id="sync-webdav-push-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.webdavPushBusy ? "Encrypting and uploading…" : "Encrypt and upload to WebDAV"}</button>
              <button id="sync-webdav-pull-btn" class="btn" type="button" ${busyAny ? "disabled" : ""}>${modal.webdavPullBusy ? "Pulling and decrypting…" : "Pull from WebDAV and merge"}</button>
            </div>
          </div>
          <div class="sync-section webdav-auto-box">
            <div class="sync-section-title">Automatic background sync</div>
            <div class="modal-hint">When enabled, pull the latest cloud changes on startup. After account, chat, or proxy changes, encrypt and silently sync them in the background; pull and merge remote updates before pushing to avoid overwriting newer data.</div>
            <label class="sync-relay-toggle">
              <input id="sync-webdav-auto-enabled" type="checkbox" ${modal.webdavAutoEnabled ? "checked" : ""} ${busyAny ? "disabled" : ""} />
              <span>Enable scheduled background sync</span>
            </label>
            <label class="sync-relay-toggle">
              <input id="sync-webdav-auto-pull" type="checkbox" ${modal.webdavAutoPullStartup ? "checked" : ""} ${busyAny ? "disabled" : ""} />
              <span>Automatically pull and merge from WebDAV on app launch</span>
            </label>
            <label class="sync-relay-toggle">
              <input id="sync-webdav-auto-proxy" type="checkbox" ${modal.webdavAutoIncludeProxy ? "checked" : ""} ${busyAny ? "disabled" : ""} />
              <span>Include proxy settings in automatic sync</span>
            </label>
            <div class="sync-inline-row">
              <label class="modal-desc" for="sync-webdav-auto-interval">Sync interval (minutes)</label>
              <select id="sync-webdav-auto-interval" class="modal-input webdav-interval-select" ${busyAny ? "disabled" : ""}>
                ${(() => {
                  const intervalMins = modal.webdavAutoIntervalMins;
                  return [5, 15, 30, 60]
                    .map(
                      (m) =>
                        `<option value="${m}" ${intervalMins === m ? "selected" : ""}>Every ${m} minutes</option>`
                    )
                    .join("");
                })()}
              </select>
              <button id="sync-webdav-auto-save-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.webdavAutoSaving ? "Saving..." : "Save auto-sync settings"}</button>
            </div>
            ${
              state.settings.webdav?.lastSyncStatus
                ? `<div class="modal-hint">Last sync:${escapeHtml(state.settings.webdav.lastSyncStatus)}${state.settings.webdav.lastSyncAtMs ? ` (${escapeHtml(formatLocalDateTime(state.settings.webdav.lastSyncAtMs))})` : ""}</div>`
                : ""
            }
          </div>
        `
          : `
          <div class="sync-section">
            <div class="sync-section-title">Export encrypted backup (.maam)</div>
            <div class="modal-hint">AES-256-GCM end-to-end encryption includes all accounts, time zones, group chats, and Cookie-based sign-in sessions (plus proxy settings if enabled above).</div>
            <div class="sync-inline-row">
              <input id="sync-file-export-pass" class="modal-input" type="password" maxlength="128" placeholder="Set an encryption passphrase (at least 4 characters)" value="${escapeHtml(modal.fileExportPassDraft)}" autocomplete="off" ${busyAny ? "disabled" : ""} />
              <button id="sync-file-export-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.fileExportBusy ? "Exporting…" : "Export backup"}</button>
            </div>
            ${
              exportRes
                ? `
              <div class="modal-hint">Encrypted  ${exportRes.accountCount}  accounts (${exportRes.cookieAccountCount} with Cookies).${exportRes.savedPath ? `<br/>Saved: <code>${escapeHtml(exportRes.savedPath)}</code>` : ""}</div>
              <div class="sync-ops-row">
                ${exportRes.downloadId != null ? `<button id="sync-file-reveal-btn" class="mini-btn" type="button">Show in folder</button>` : ""}
                <button id="sync-file-download-btn" class="mini-btn" type="button">Save .maam file</button>
                <button id="sync-file-copy-btn" class="mini-btn" type="button">Copy encrypted data</button>
              </div>
            `
                : ""
            }
          </div>
          <div class="sync-section">
            <div class="sync-section-title">Import and decrypt backup</div>
            <input id="sync-file-picker" class="sync-file-input" type="file" accept=".maam,.json,application/json,text/plain" ${busyAny ? "disabled" : ""} />
            ${modal.fileImportFileName ? `<div class="modal-hint">File loaded: ${escapeHtml(modal.fileImportFileName)}</div>` : ""}
            <textarea id="sync-file-import-json" class="modal-textarea compact-cookie-textarea" rows="3" placeholder="Or paste the full .maam encrypted backup here" spellcheck="false" ${busyAny ? "disabled" : ""}>${escapeHtml(modal.fileImportJsonDraft)}</textarea>
            <div class="sync-inline-row">
              <input id="sync-file-import-pass" class="modal-input" type="password" maxlength="128" placeholder="Enter the passphrase used to encrypt the backup" value="${escapeHtml(modal.fileImportPassDraft)}" autocomplete="off" ${busyAny ? "disabled" : ""} />
              <button id="sync-file-import-btn" class="btn primary" type="button" ${busyAny ? "disabled" : ""}>${modal.fileImportBusy ? "Importing…" : "Decrypt and import"}</button>
            </div>
          </div>
        `;
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card sync-modal-card">
          <div class="modal-title">Encrypted sync across devices</div>
          <div class="sync-tabs">
            <button id="sync-tab-lan" class="sync-tab-btn ${modal.tab === "lan" ? "active" : ""}" type="button" ${busyAny ? "disabled" : ""}>QR / Local network</button>
            <button id="sync-tab-webdav" class="sync-tab-btn ${modal.tab === "webdav" ? "active" : ""}" type="button" ${busyAny ? "disabled" : ""}>WebDAV cloud sync</button>
            <button id="sync-tab-file" class="sync-tab-btn ${modal.tab === "file" ? "active" : ""}" type="button" ${busyAny ? "disabled" : ""}>Encrypted backup file</button>
          </div>
          <label class="sync-relay-toggle">
            <input id="sync-include-proxy-toggle" type="checkbox" ${modal.includeProxy ? "checked" : ""} ${busyAny ? "disabled" : ""} />
            <span>Include account proxy settings in sync/export (off by default; recommended off across devices)</span>
          </label>
          ${syncAccountPickerHtml}
          ${tabBody}
          ${
            summary
              ? `<div class="sync-summary-box">Sync complete: added ${summary.addedAccounts} accounts, updated ${summary.updatedAccounts} accounts, imported ${summary.importedCookieAccounts} signed-in states${summary.mergedGroups > 0 ? `; merged ${summary.mergedGroups} group chats` : ""}${summary.skippedCookieAccounts > 0 ? ` (${summary.skippedCookieAccounts} Cookie imports skipped)` : ""}</div>`
              : ""
          }
          ${modal.copyHint ? `<div class="modal-hint">${escapeHtml(modal.copyHint)}</div>` : ""}
          ${modal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(modal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button" ${busyAny ? "disabled" : ""}>Close</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "settings") {
    const saving = Boolean(modal.saving);
    const uiZoomPercent = modal.uiZoomPercent;
    const shortcutPresets = [
      { label: "Default", val: "CommandOrControl+Shift+M" },
      { label: "Alt+Space", val: "Alt+Space" },
      { label: "Cmd/Ctrl+Alt+A", val: "CommandOrControl+Alt+A" },
      { label: "Disabled", val: "" },
    ];
    const statusText = state.globalShortcutActive
      ? "Shortcut is active"
      : state.globalShortcutError
        ? state.globalShortcutError
        : state.settings.globalShortcut
          ? "Inactive"
          : "Disabled";
    const intervalPresets = [
      { label: "5 minutes", val: 5 },
      { label: "15 minutes", val: 15 },
      { label: "30 minutes", val: 30 },
      { label: "Manual only", val: 0 },
    ];
    const isMobile = isMobilePlatform(state.platform);
    const supportsProxy = supportsAccountProxy(state.platform);
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card">
          <div class="modal-title">${isMobile ? "Settings" : "Desktop Settings"}</div>
          ${!isMobile ? `
          <label class="setting-row" for="modal-tray-checkbox">
            <span class="setting-label">Minimize to system tray when closing the main window</span>
            <input id="modal-tray-checkbox" class="setting-checkbox" type="checkbox" ${modal.minimizeToTray ? "checked" : ""} ${saving ? "disabled" : ""} />
          </label>
          ` : ""}
          <label class="setting-row" for="modal-auto-approve-checkbox">
            <span class="setting-label">${isMobile ? "Auto-approve tool actions (protocol mode)" : "Auto-approve tool actions (active and background accounts)"}</span>
            <input id="modal-auto-approve-checkbox" class="setting-checkbox" type="checkbox" ${modal.autoApprove ? "checked" : ""} ${saving ? "disabled" : ""} />
          </label>
          <div class="modal-hint">${isMobile ? "Automatically approve tool actions in direct and group chats, except high-risk actions such as delete, sign out, and payment." : "Automatically approve tool actions in direct and group chats and active web views, except high-risk actions such as delete, sign out, and payment."}</div>
          ${!isMobile ? `
          <label class="setting-row" for="modal-isolate-proxy-checkbox">
            <span class="setting-label">Keep only the current account active per proxy (avoid rate limits from multiple accounts on one IP)</span>
            <input id="modal-isolate-proxy-checkbox" class="setting-checkbox" type="checkbox" ${modal.isolateSameProxyKeepAlive ? "checked" : ""} ${saving ? "disabled" : ""} />
          </label>
          <div class="modal-hint">When enabled, accounts on the same platform without a dedicated proxy or sharing one proxy keep only the active window open; switching accounts releases the previous window. Disable to keep all accounts warm in the background.</div>
          ` : ""}
          <label class="setting-row">
            <span class="setting-label">Enable direct protocol acceleration (Muse / Cue; falls back to WebView on failure)</span>
            <input id="modal-protocol-transport-checkbox" class="setting-checkbox" type="checkbox" ${modal.enableProtocolTransport ? "checked" : ""} ${saving ? "disabled" : ""} />
          </label>
          <div class="setting-field">
            <div class="notify-sound-panel">
              <div class="notify-sound-row">
                <span class="notify-sound-label">Font and interface zoom</span>
                <div class="notify-sound-controls">
                  <input id="modal-ui-zoom-slider" class="notify-volume-slider" type="range" min="${UI_ZOOM_MIN}" max="${UI_ZOOM_MAX}" step="${UI_ZOOM_STEP}" value="${escapeHtml(String(uiZoomPercent))}" ${saving ? "disabled" : ""} />
                  <span id="modal-ui-zoom-pct" class="notify-volume-pct">${escapeHtml(String(uiZoomPercent))}%</span>
                  <button id="modal-ui-zoom-reset-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>Reset</button>
                </div>
              </div>
              <div class="notify-sound-row">
                <span class="notify-sound-label">Common presets</span>
                <div class="notify-sound-presets">
                  ${UI_ZOOM_PRESETS.map((pct) => `<button class="notify-preset-btn${uiZoomPercent === pct ? " active" : ""}" type="button" data-ui-zoom-preset="${pct}" ${saving ? "disabled" : ""}>${pct}%</button>`).join("")}
                </div>
              </div>
              <div class="modal-hint">Adjust in-app text and layout size. Desktop also supports Ctrl/Cmd + +, -, and 0.</div>
            </div>
          </div>
          <div class="setting-field">
            <div class="setting-field-head">
              <span class="modal-desc">Message notifications and sound (protocol direct and group replies)</span>
              <button id="modal-test-notify-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>Test notification</button>
            </div>
            <label class="setting-row" for="modal-reply-notification-checkbox">
              <span class="setting-label">Show a system notification when AI replies</span>
              <input id="modal-reply-notification-checkbox" class="setting-checkbox" type="checkbox" ${modal.replyNotificationEnabled ? "checked" : ""} ${saving ? "disabled" : ""} />
            </label>
            <label class="setting-row" for="modal-reply-sound-checkbox">
              <span class="setting-label">Play a sound when AI replies</span>
              <input id="modal-reply-sound-checkbox" class="setting-checkbox" type="checkbox" ${modal.replySoundEnabled ? "checked" : ""} ${saving ? "disabled" : ""} />
            </label>
            <div class="notify-sound-panel">
              <div class="notify-sound-row">
                <span class="notify-sound-label">${tHtml("Sound volume")}</span>
                <div class="notify-sound-controls">
                  <input id="modal-reply-sound-volume" class="notify-volume-slider" type="range" min="10" max="100" step="5" value="${escapeHtml(String(modal.replySoundVolume))}" ${saving ? "disabled" : ""} />
                  <span id="modal-reply-sound-volume-pct" class="notify-volume-pct">${escapeHtml(String(modal.replySoundVolume))}%</span>
                  <button id="modal-preview-sound-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>${tHtml("Preview")}</button>
                </div>
              </div>
              <div class="notify-sound-row">
                <span class="notify-sound-label">${tHtml("Built-in sounds")}</span>
                <div class="notify-sound-presets">
                  ${(() => {
                    const currentPreset = modal.replySoundPreset;
                    const hasCustomSound = Boolean(modal.replySoundCustomDataUrl);
                    return REPLY_SOUND_PRESETS.map((preset) => {
                      const active = !hasCustomSound && currentPreset === preset.id;
                      return `<button class="notify-preset-btn${active ? " active" : ""}" type="button" data-reply-sound-preset="${preset.id}" ${saving ? "disabled" : ""}>${tHtml(preset.label)}</button>`;
                    }).join("");
                  })()}
                </div>
              </div>
              <div class="notify-sound-row">
                <span class="notify-sound-label">${tHtml("Alert sound")}</span>
                ${(() => {
                  const soundTitle = modal.replySoundCustomDataUrl
                    ? modal.replySoundCustomName || t("Custom alert sound")
                    : `${t("Built-in")} · ${t(resolveReplySoundPreset(modal.replySoundPreset).label)}`;
                  return `<span class="notify-sound-name" title="${escapeHtml(soundTitle)}">${escapeHtml(soundTitle)}</span>`;
                })()}
                <div class="notify-sound-actions">
                  <input id="modal-reply-sound-file" type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm" hidden />
                  <button id="modal-pick-sound-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>${tHtml("Choose audio")}</button>
                  ${modal.replySoundCustomDataUrl ? `<button id="modal-clear-sound-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>${tHtml("Reset default")}</button>` : ""}
                </div>
              </div>
              <div class="modal-hint">${tHtml("Includes 4 built-in alert sounds, or upload a custom MP3 / WAV / M4A / OGG file (up to 2 MB).")}</div>
            </div>
            <label class="setting-row" for="modal-notify-background-only-checkbox">
              <span class="setting-label">Notify only when this window is in the background or another conversation is active</span>
              <input id="modal-notify-background-only-checkbox" class="setting-checkbox" type="checkbox" ${modal.notifyOnlyWhenBackground ? "checked" : ""} ${saving ? "disabled" : ""} />
            </label>
            <div class="modal-hint">Applies to AI replies in protocol direct and group chats. Notifications and sounds can be disabled at any time; this does not apply in web mode.</div>
          </div>
          ${!isMobile ? `
          <div class="setting-field">
            <div class="setting-field-head">
              <label class="modal-desc" for="modal-sync-interval-input">Background keep-alive / quota check interval (minutes)</label>
            </div>
            <input id="modal-sync-interval-input" class="modal-input" type="number" min="0" max="120" step="1" value="${escapeHtml(String(modal.silentSyncIntervalMins))}" ${saving ? "disabled" : ""} />
            <div class="preset-chips">
              ${intervalPresets
                .map(
                  (p) =>
                    `<button class="preset-chip" data-sync-interval-preset="${p.val}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.label)}</button>`
                )
                .join("")}
            </div>
            <div class="modal-hint">Returning to a window and scheduled checks are limited by this interval; set to 0 for manual refresh only.</div>
          </div>
          <div class="setting-field">
            <div class="setting-field-head">
              <label class="modal-desc" for="modal-shortcut-input">Global show / hide shortcut</label>
              <span class="shortcut-status-pill ${state.globalShortcutActive ? "ok" : state.globalShortcutError ? "err" : ""}" title="${escapeHtml(statusText)}">${escapeHtml(state.globalShortcutActive ? "Active" : state.globalShortcutError ? "Registration failed" : "Disabled")}</span>
            </div>
            <input id="modal-shortcut-input" class="modal-input" maxlength="80" placeholder="CommandOrControl+Shift+M (leave blank to disable)" value="${escapeHtml(modal.globalShortcut)}" autocomplete="off" spellcheck="false" ${saving ? "disabled" : ""} />
            <div class="preset-chips">
              ${shortcutPresets
                .map(
                  (p) =>
                    `<button class="preset-chip" data-shortcut-preset="${escapeHtml(p.val)}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.label)}</button>`
                )
                .join("")}
            </div>
            ${state.globalShortcutError && !modal.error ? `<div class="modal-hint error-hint">${escapeHtml(state.globalShortcutError)}</div>` : `<div class="modal-hint">Press the shortcut in any app to show or hide the main window; use the tray menu to quit completely.</div>`}
          </div>
          ` : ""}
          ${supportsProxy ? `
          <div class="setting-field">
            <div class="setting-field-head">
              <span class="modal-desc">Proxy pool for multiple accounts (router mode)</span>
              <button id="settings-open-proxy-pool-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>Manage proxy pools (${(state.proxyPools ?? []).length})</button>
            </div>
            <div class="modal-hint">You can also open Proxy pool from the account toolbar. Supports HTTP / SOCKS5 (including credentials) and automatic failover.</div>
          </div>
          ` : ""}
          ${!isMobile ? `
          <div class="setting-field">
            <label class="setting-row" for="modal-proto-capture-checkbox">
              <span class="setting-label">Protocol capture diagnostics (debug authorization prompts and uploads)</span>
              <input id="modal-proto-capture-checkbox" class="setting-checkbox" type="checkbox" ${state.protocolCaptureEnabled ? "checked" : ""} ${saving ? "disabled" : ""} />
            </label>
            <div class="setting-field-head">
              <span class="modal-hint">After enabling, trigger an Allow/Deny action or image upload in the account web view, then export. Cookies and keys are automatically redacted.</span>
              <button id="modal-export-proto-capture-btn" class="btn mini-test-btn" type="button" ${saving ? "disabled" : ""}>Export capture</button>
            </div>
          </div>
          ` : ""}
          ${modal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(modal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button" ${saving ? "disabled" : ""}>Cancel</button>
            <button id="modal-confirm-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${saving ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "add" || modal.kind === "rename") {
    const creating = modal.kind === "add";
    const saving = Boolean(modal.saving);
    const proxyTesting = Boolean(modal.proxyTesting);
    const supportsProxy = supportsAccountProxy(platform);
    const title = creating
      ? `Add ${escapeHtml(provider.shortName)} account`
      : "Account settings";
    const aliasPlaceholder = creating
      ? "Display name (leave blank to use the sign-in email)"
      : "Display name (leave blank to keep the current name)";
    const testRes = modal.proxyTestResult;
    const renameAcc = modal.kind === "rename" ? modal.account : null;
    const currentAcc = renameAcc
      ? (state.accounts.find(
          (a) => a.providerId === renameAcc.providerId && a.uuid === renameAcc.uuid
        ) ?? renameAcc)
      : null;
    const cookieInfo = currentAcc ? formatCookieExpiry(currentAcc) : null;
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card">
          <div class="modal-title">${title}</div>
          <input id="modal-alias-input" class="modal-input" maxlength="60" placeholder="${aliasPlaceholder}" aria-label="Display name" value="${escapeHtml(modal.draft)}" ${saving ? "disabled" : ""} />
          <label class="modal-desc" for="modal-custom-url-input">Custom HTTPS URL (leave blank to use the service default)</label>
          <input id="modal-custom-url-input" class="modal-input" type="url" maxlength="2048" placeholder="https://example.com/" value="${escapeHtml(modal.customUrlDraft)}" autocomplete="off" spellcheck="false" ${saving ? "disabled" : ""} />
          <div class="modal-hint">Opens in this account’s isolated browser with its existing cookies and time zone.</div>
          ${supportsProxy ? `
            <label class="modal-desc" for="modal-proxy-input">Dedicated proxy (HTTP / SOCKS5; leave blank to use the system connection)</label>
            <div class="proxy-input-row">
              <input id="modal-proxy-input" class="modal-input" maxlength="512" placeholder="http://127.0.0.1:7890 or socks5://user:pass@ip:port" value="${escapeHtml(modal.proxyDraft)}" autocomplete="off" spellcheck="false" ${saving ? "disabled" : ""} />
              <button id="proxy-test-btn" class="btn mini-test-btn" type="button" ${saving || proxyTesting ? "disabled" : ""}>${proxyTesting ? "Testing…" : "Test connection"}</button>
            </div>
            ${testRes ? `<div id="proxy-test-result" class="proxy-test-box ${testRes.ok ? "ok" : "err"}">${escapeHtml(testRes.message)}</div>` : ""}
            <div class="modal-hint">Applies only to the embedded web view and direct protocol connections (not external browsers or update checks). Supports Resin sticky templates <code>{account}</code>, <code>{provider}</code>, and <code>{short_uuid}</code>.</div>
          ` : ""}
          <label class="modal-desc" for="modal-timezone-input">Custom time zone (leave blank to follow system)</label>
          <input id="modal-timezone-input" class="modal-input" maxlength="64" placeholder="IANA time zone (e.g. America/New_York, Asia/Tokyo)" value="${escapeHtml(modal.timezoneDraft)}" autocomplete="off" spellcheck="false" ${saving ? "disabled" : ""} />
          <div class="preset-chips">
            ${TIMEZONE_PRESETS.map(
              (p) =>
                `<button class="preset-chip" data-timezone-preset="${escapeHtml(p.value)}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.label)}</button>`
            ).join("")}
          </div>
          <div class="modal-desc">Canada time zones</div>
          <div class="preset-chips">
            ${CANADA_TIMEZONE_PRESETS.map(
              (p) =>
                `<button class="preset-chip" data-timezone-preset="${escapeHtml(p.value)}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.label)}</button>`
            ).join("")}
          </div>
          <div class="modal-hint">${platform === "windows" ? "Applies per account through the native WebView2 interface. Leave blank to use the system time zone." : "Injected into this account’s web view before the page loads. Supports daylight saving time. Leave blank to use the system time zone."}</div>
          ${!creating && currentAcc?.providerId === "muse" ? `
            <label class="modal-check-row">
              <input id="modal-lightweight-toggle" class="setting-checkbox" type="checkbox" ${modal.lightweightChat ? "checked" : ""} ${saving ? "disabled" : ""} />
              <span>Lightweight direct chat (uses protocol-based chat and frees web view memory; switch back to the web view for authorization or complex web actions)</span>
            </label>
          ` : ""}
          ${cookieInfo ? `<div class="cookie-detail-box ${cookieInfo.tone}" title="${escapeHtml(cookieInfo.tooltip)}"><span class="cookie-expiry-dot"></span><span>${escapeHtml(cookieInfo.detailText)}</span></div>` : ""}
          <div class="cookie-import-section">
            <label class="modal-desc" for="modal-cookie-import-input">${creating ? "Import cookies (optional; paste after signing in through a browser such as Chrome)" : "Import cookies (paste after signing in through a browser such as Chrome)"}</label>
            <textarea id="modal-cookie-import-input" class="modal-textarea compact-cookie-textarea" rows="3" placeholder="Paste a Cookie request header (a=1; b=2), Netscape cookies.txt, or a browser-exported JSON array…" ${saving ? "disabled" : ""}>${escapeHtml(modal.cookieDraft ?? "")}</textarea>
            ${creating ? `
              <div class="modal-hint">Leave blank to sign in manually after creation; paste cookies and click “Create & Open” to import them directly and sign in.</div>
            ` : `
              <div class="cookie-import-actions">
                <span class="modal-hint">For cases where Google OAuth cannot sign in directly in the built-in window; importing automatically refreshes the current account.</span>
                <button id="modal-import-cookie-btn" class="btn mini-test-btn" type="button" ${saving || modal.cookieImporting ? "disabled" : ""}>${modal.cookieImporting ? "Importing…" : "Import cookies"}</button>
              </div>
            `}
          </div>
          ${modal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(modal.error)}</div>` : ""}
          <div class="modal-footer">
            ${!creating ? `<button id="modal-clear-data-btn" class="btn danger-outline left-action" type="button" ${saving ? "disabled" : ""}>${modal.confirmClear ? "Confirm clear?" : "Clear sign-in cache"}</button>` : ""}
            <button id="modal-cancel-btn" class="btn" type="button" ${saving ? "disabled" : ""}>Cancel</button>
            <button id="modal-confirm-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${saving ? (creating ? "Creating…" : "Saving…") : (creating ? "Create & Open" : "Save")}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "group") {
    const gModal = modal;
    const editing = Boolean(gModal.group);
    const saving = Boolean(gModal.saving);
    const extAgents = state.externalAgents ?? [];
    const eligibleCount =
      state.accounts.filter((a) => isAccountGroupEligible(state, a)).length + extAgents.length;
    const ineligibleCount = state.accounts.length + extAgents.length - eligibleCount;

    const providerGroupsHtml = state.providers
      .filter((p) => p.enabled && p.id !== "hark" && !isContactsOnlyProvider(p.id))
      .map((p) => {
        const accs = state.accounts.filter((a) => {
          if (a.providerId !== p.id) return false;
          if (isAccountGroupEligible(state, a)) return true;
          return Boolean(
            editing &&
              a.authState !== "logged_out" &&
              gModal.selectedMembers.some((m) => m.providerId === a.providerId && m.uuid === a.uuid)
          );
        });
        if (accs.length === 0) return "";
        return `
          <div class="group-picker-section">
            <div class="group-picker-provider">${renderProviderLogo(p, "group-picker-plogo")}<span>${escapeHtml(p.shortName)}</span></div>
            <div class="group-member-list">
              ${accs
                .map((acc) => {
                  const checked = gModal.selectedMembers.some(
                    (m) => m.providerId === acc.providerId && m.uuid === acc.uuid
                  );
                  const cookieHint = formatCookieExpiry(acc);
                  return `
                    <button
                      class="group-member-option ${checked ? "selected" : ""}"
                      data-toggle-group-member="1"
                      data-member-provider="${escapeHtml(acc.providerId)}"
                      data-member-uuid="${escapeHtml(acc.uuid)}"
                      type="button"
                      ${saving ? "disabled" : ""}
                    >
                      <span class="group-check-box">${checked ? "✓" : ""}</span>
                      ${renderMemberAvatarNode(state, acc, displayAccountAlias(acc), "mini")}
                      <span class="group-option-meta">
                        <span class="group-option-name">${escapeHtml(displayAccountAlias(acc))}</span>
                        ${cookieHint ? `<span class="group-option-sub">${escapeHtml(cookieHint.shortText)}</span>` : ""}
                      </span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join("");

    const extKindGroups: Array<{ kind: ExternalAgentKind; title: string; pid: "api" | "cli" }> = [
      { kind: "openai_api", title: "OpenAI API", pid: "api" },
      { kind: "local_cli", title: "Local CLI", pid: "cli" },
    ];
    const externalGroupHtml = extKindGroups
      .map(({ kind, title, pid }) => {
        const list = extAgents.filter((e) => e.kind === kind);
        if (list.length === 0) return "";
        return `
          <div class="group-picker-section">
            <div class="group-picker-provider"><span>${escapeHtml(title)}</span><span class="group-provider-tag">Direct</span></div>
            <div class="group-member-list">
              ${list
                .map((ext) => {
                  const checked = gModal.selectedMembers.some(
                    (m) => m.providerId === pid && m.uuid === ext.id
                  );
                  const sub =
                    ext.kind === "openai_api"
                      ? ext.model
                      : ext.command;
                  return `
                    <button
                      class="group-member-option ${checked ? "selected" : ""}"
                      data-toggle-group-member="1"
                      data-member-provider="${pid}"
                      data-member-uuid="${escapeHtml(ext.id)}"
                      type="button"
                      ${saving ? "disabled" : ""}
                    >
                      <span class="group-check-box">${checked ? "✓" : ""}</span>
                      ${renderMemberAvatarNode(state, undefined, ext.name, "mini", ext.kind)}
                      <span class="group-option-meta">
                        <span class="group-option-name">${escapeHtml(ext.name)}</span>
                        <span class="group-option-sub">${escapeHtml(sub)}</span>
                      </span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join("");

    const pickerContent = `${providerGroupsHtml}${externalGroupHtml}`;
    const hintText = formatGroupPickerHint(
      eligibleCount,
      ineligibleCount,
      gModal.selectedMembers.length,
      Boolean(pickerContent)
    );

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card group-modal-card">
          <div class="modal-title">${editing ? `Edit “${escapeHtml(gModal.group!.name)}”` : "Create group chat"}</div>
          <input id="modal-group-name-input" class="modal-input" maxlength="32" placeholder="Group chat name (e.g. Product brainstorming)" aria-label="Group chat name" value="${escapeHtml(gModal.nameDraft)}" ${saving ? "disabled" : ""} />
          <div class="group-picker-head-row">
            <div class="modal-desc">Select web accounts or API / CLI members to include in the group chat</div>
            <button id="open-external-agents-from-group-btn" class="mini-btn primary-text" type="button" ${saving ? "disabled" : ""}>+ Manage API/CLI</button>
          </div>
          <div class="group-member-picker">
            ${pickerContent || `<div class="group-picker-empty">No members are available. Sign in on the web or click the top-right button to add API / CLI members.</div>`}
          </div>
          <div id="modal-group-hint" class="modal-hint">${escapeHtml(hintText)}</div>
          ${gModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(gModal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button" ${saving ? "disabled" : ""}>Cancel</button>
            <button id="modal-confirm-btn" class="btn primary" type="button" ${saving || gModal.selectedMembers.length === 0 ? "disabled" : ""}>${saving ? (editing ? "Saving…" : "Creating…") : (editing ? "Save" : "Create group chat")}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "group-knowledge") {
    const kModal = modal;
    const saving = Boolean(kModal.saving);
    const enabledCount = kModal.skillsDraft.filter((s) => s.enabled).length;
    const latestGroup = state.groupChats.find((g) => g.id === kModal.group.id) ?? kModal.group;

    let tabBody = "";
    if (kModal.tab === "context") {
      tabBody = `
        <div class="modal-desc">All members invoked with @ automatically sync this context incrementally on first entry or after configuration changes; API / CLI members include it in every turn.</div>
        <textarea
          id="modal-group-context-input"
          class="modal-textarea"
          rows="8"
          maxlength="8000"
          placeholder="For example: The project uses Tauri + Rust + TypeScript; the key constraint is low memory; currently investigating…"
          ${saving ? "disabled" : ""}
        >${escapeHtml(kModal.contextDraft)}</textarea>
        <div class="modal-hint"><span id="modal-group-context-count">${kModal.contextDraft.length}</span>/8000 characters · You can also click “Save as context” on a message or “Save this round’s conclusions” at the top</div>
      `;
    } else if (kModal.tab === "skills") {
      const presetsHtml = GROUP_SKILL_PRESETS.map((p, idx) => {
        const added = kModal.skillsDraft.some((s) => s.name === p.name);
        return `<button class="skill-preset-chip" data-add-skill-preset="${idx}" type="button" ${saving || added ? "disabled" : ""}>${added ? `✓ ${escapeHtml(p.name)}` : `+ ${escapeHtml(p.name)}`}</button>`;
      }).join("");

      const skillsHtml =
        kModal.skillsDraft.length === 0
          ? `<div class="group-picker-empty">No shared skills added yet. Choose a preset above or add a custom skill below.</div>`
          : kModal.skillsDraft
              .map(
                (s) => `
              <div class="skill-card ${s.enabled ? "" : "disabled"}">
                <div class="skill-card-head">
                  <label class="skill-toggle-label">
                    <input type="checkbox" data-toggle-skill-id="${escapeHtml(s.id)}" ${s.enabled ? "checked" : ""} ${saving ? "disabled" : ""} />
                    <span class="skill-card-name">${escapeHtml(s.name)}</span>
                  </label>
                  <div class="skill-card-ops">
                    <button class="mini-btn" data-edit-skill-id="${escapeHtml(s.id)}" type="button" ${saving ? "disabled" : ""}>Edit</button>
                    <button class="mini-btn danger-text" data-delete-skill-id="${escapeHtml(s.id)}" type="button" ${saving ? "disabled" : ""}>Delete</button>
                  </div>
                </div>
                <div class="skill-card-desc">${escapeHtml(s.description || s.content)}</div>
              </div>
            `
              )
              .join("");

      tabBody = `
        <div class="skill-presets-row">
          <span class="skill-presets-label">Presets:</span>
          ${presetsHtml}
        </div>
        <div class="skills-list">${skillsHtml}</div>
        <div class="skill-editor-box">
          <div class="skill-editor-title">${kModal.editingSkillId ? "Edit shared skills" : "Add custom skill"}</div>
          <input id="modal-skill-name-input" class="modal-input" maxlength="48" placeholder="Skill name (e.g. Code review guidelines)" value="${escapeHtml(kModal.skillNameDraft)}" ${saving ? "disabled" : ""} />
          <input id="modal-skill-desc-input" class="modal-input" maxlength="120" placeholder="Short description (optional)" value="${escapeHtml(kModal.skillDescDraft)}" ${saving ? "disabled" : ""} />
          <textarea id="modal-skill-content-input" class="modal-textarea" rows="3" maxlength="2000" placeholder="Enter the skill instructions to provide to each AI member…" ${saving ? "disabled" : ""}>${escapeHtml(kModal.skillContentDraft)}</textarea>
          <div class="skill-editor-actions">
            ${kModal.editingSkillId ? `<button id="modal-skill-cancel-edit-btn" class="mini-btn" type="button" ${saving ? "disabled" : ""}>Cancel editing</button>` : ""}
            <button id="modal-skill-save-btn" class="mini-btn primary-text" type="button" ${saving ? "disabled" : ""}>${kModal.editingSkillId ? "Update skill" : "+ Add skill"}</button>
          </div>
        </div>
      `;
    } else if (kModal.tab === "roles") {
      const roleRowsHtml = latestGroup.members
        .map((m) => {
          const meta = resolveMemberMeta(state, m);
          const roleRec = kModal.rolesDraft.find((r) => sameAccountKey(r.member, m));
          const curRole = roleRec?.role ?? "";
          const curCueAgentUid = roleRec?.cueAgentUid ?? "";
          const cueAgentsList =
            !meta.isExternal && meta.acc?.providerId === "cue" ? (meta.acc.cueAgents ?? []) : [];
          const cueRoleSelectHtml =
            cueAgentsList.length > 0
              ? `
                <select
                  class="modal-input modal-select role-cue-agent-select"
                  data-role-cue-agent-provider="${escapeHtml(m.providerId)}"
                  data-role-cue-agent-uuid="${escapeHtml(m.uuid)}"
                  ${saving ? "disabled" : ""}
                >
                  <option value="" ${!curCueAgentUid ? "selected" : ""}>${tHtml("Default Cue Agent (auto by group chat)")}</option>
                  ${cueAgentsList
                    .map(
                      (ag) =>
                        `<option value="${escapeHtml(ag.agentUid)}" ${curCueAgentUid === ag.agentUid ? "selected" : ""}>${tHtml("Cue role: {0}", escapeHtml(ag.name))}</option>`
                    )
                    .join("")}
                </select>
              `
              : "";
          const binding = !meta.isExternal
            ? (latestGroup.threadBindings ?? []).find((tb) => sameAccountKey(tb.member, m))
            : undefined;
          let boundShort = "";
          if (binding) {
            try {
              const u = new URL(binding.threadUrl);
              boundShort = `${u.hostname}${u.pathname}`;
            } catch {
              boundShort = binding.threadUrl;
            }
          }
          const bindingHtml = meta.isExternal
            ? `<div class="role-thread-row"><span class="thread-stateless-tag">Stateless direct connection (full context included in every turn)</span></div>`
            : binding
              ? `
                <div class="role-thread-row">
                  <span class="thread-bound-pill" title="${escapeHtml(binding.threadUrl)}">Dedicated session bound · ${escapeHtml(boundShort)}</span>
                  <button class="mini-btn" data-reset-thread-provider="${escapeHtml(m.providerId)}" data-reset-thread-uuid="${escapeHtml(m.uuid)}" type="button" ${saving ? "disabled" : ""}>Reset session</button>
                </div>
              `
              : `<div class="role-thread-row"><span class="thread-unbound-tag">A dedicated session is created automatically when you send the first message (keeps regular chats separate)</span></div>`;

          return `
            <div class="role-row">
              <div class="role-member-meta">
                ${renderMemberAvatarNode(state, meta.acc, meta.alias, "mini", meta.ext?.kind)}
                <span class="role-member-name">${escapeHtml(displayMemberAlias(meta))}</span>
                <span class="group-provider-tag">${escapeHtml(meta.providerShort)}</span>
              </div>
              <input
                class="modal-input role-input"
                maxlength="120"
                data-role-provider="${escapeHtml(m.providerId)}"
                data-role-uuid="${escapeHtml(m.uuid)}"
                placeholder="Member role (e.g. frontend performance optimization and interaction review)"
                value="${escapeHtml(curRole)}"
                ${saving ? "disabled" : ""}
              />
              ${cueRoleSelectHtml}
              ${bindingHtml}
            </div>
          `;
        })
        .join("");

      tabBody = `
        <div class="modal-desc">Configure role instructions for each member, and view or reset the group chat session URL bound to web members.</div>
        <div class="role-list">${roleRowsHtml || `<div class="group-picker-empty">No members</div>`}</div>
      `;
    } else {
      const snap = kModal.adaptersSnap;
      const chipsHtml = (snap?.adapters ?? [])
        .map(
          (a) =>
            `<span class="adapter-chip" title="${escapeHtml(a.hostPatterns.join(", "))}">${escapeHtml(a.name)} (${escapeHtml(a.id)})</span>`
        )
        .join("");
      tabBody = `
        <div class="modal-desc">Declarative website adapters (built-in Muse rules, with selectors that can be overridden at runtime) work alongside read-only Fetch/SSE hooks.</div>
        <div class="adapter-chip-row">${chipsHtml || `<span class="modal-hint">Loading rules…</span>`}</div>
        <div class="modal-hint">Override rules file (changes take effect immediately on save; no recompilation required):<code>${escapeHtml(snap?.overridePath ?? "site_adapters.json")}</code></div>
        <textarea
          id="modal-adapters-json-input"
          class="modal-textarea code"
          rows="7"
          placeholder='Optional: enter a JSON array to override built-in rules, for example [{"id":"muse","name":"Muse","hostPatterns":["muse.ai"],"composerSelectors":["textarea"]}]'
          ${saving ? "disabled" : ""}
        >${escapeHtml(kModal.adaptersJsonDraft)}</textarea>
        <div class="skill-editor-actions">
          <button id="modal-adapters-reset-btn" class="mini-btn" type="button" ${saving || !snap?.hasOverrides ? "disabled" : ""}>Restore built-in defaults</button>
        </div>
      `;
    }

    const confirmLabel =
      kModal.tab === "adapters"
        ? saving ? "Saving…" : "Save and apply immediately"
        : saving ? "Saving…" : "Save settings";

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card group-knowledge-modal-card">
          <div class="modal-title">Shared context & Skills · ${escapeHtml(latestGroup.name)}</div>
          <div class="knowledge-tabs">
            <button class="knowledge-tab ${kModal.tab === "context" ? "active" : ""}" data-knowledge-tab="context" type="button" ${saving ? "disabled" : ""}>Shared context</button>
            <button class="knowledge-tab ${kModal.tab === "skills" ? "active" : ""}" data-knowledge-tab="skills" type="button" ${saving ? "disabled" : ""}>Shared skills (${enabledCount})</button>
            <button class="knowledge-tab ${kModal.tab === "roles" ? "active" : ""}" data-knowledge-tab="roles" type="button" ${saving ? "disabled" : ""}>Roles &amp; sessions</button>
            <button class="knowledge-tab ${kModal.tab === "adapters" ? "active" : ""}" data-knowledge-tab="adapters" type="button" ${saving ? "disabled" : ""}>Site rules${kModal.adaptersSnap?.hasOverrides ? " *" : ""}</button>
          </div>
          ${tabBody}
          ${kModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(kModal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button" ${saving ? "disabled" : ""}>Cancel</button>
            <button id="modal-confirm-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${confirmLabel}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "external-agents") {
    const eModal = modal;
    const saving = Boolean(eModal.saving);
    const agents = state.externalAgents ?? [];
    const presetsHtml = EXTERNAL_AGENT_PRESETS.map(
      (p, idx) =>
        `<button class="skill-preset-chip" data-ext-preset-idx="${idx}" type="button" ${saving ? "disabled" : ""}>+ ${escapeHtml(p.label)}</button>`
    ).join("");
    const listHtml =
      agents.length === 0
        ? `<div class="group-picker-empty">No API or local CLI members configured. Choose a preset below or add one manually.</div>`
        : agents
            .map((ext) => {
              const desc =
                ext.kind === "openai_api"
                  ? `${ext.model} · ${ext.baseUrl}`
                  : `${ext.command} ${ext.args.join(" ")}`.trim();
              return `
                <div class="ext-agent-card">
                  <div class="ext-agent-main">
                    ${renderMemberAvatarNode(state, undefined, ext.name, "mini", ext.kind)}
                    <div class="ext-agent-meta">
                      <div class="ext-agent-name">${escapeHtml(ext.name)}</div>
                      <div class="ext-agent-sub">${escapeHtml(desc)}</div>
                    </div>
                  </div>
                  <div class="skill-card-ops">
                    <button class="mini-btn primary-text" data-ext-direct-id="${escapeHtml(ext.id)}" type="button" ${saving ? "disabled" : ""}>Direct chat</button>
                    <button class="mini-btn" data-edit-ext-id="${escapeHtml(ext.id)}" type="button" ${saving ? "disabled" : ""}>Edit</button>
                    <button class="mini-btn danger-text" data-delete-ext-id="${escapeHtml(ext.id)}" type="button" ${saving ? "disabled" : ""}>Delete</button>
                  </div>
                </div>
              `;
            })
            .join("");

    const fieldsHtml =
      eModal.formKind === "openai_api"
        ? `
          <input id="ext-agent-url-input" class="modal-input" maxlength="260" placeholder="Base URL (e.g. https://api.deepseek.com/v1 or http://127.0.0.1:11434/v1)" value="${escapeHtml(eModal.baseUrlDraft)}" ${saving ? "disabled" : ""} />
          <input id="ext-agent-key-input" class="modal-input" maxlength="512" type="password" placeholder="API key (can be left blank for local Ollama)" value="${escapeHtml(eModal.apiKeyDraft)}" ${saving ? "disabled" : ""} />
          <input id="ext-agent-model-input" class="modal-input" maxlength="120" placeholder="Model name (e.g. gpt-4o / deepseek-chat / qwen2.5:14b)" value="${escapeHtml(eModal.modelDraft)}" ${saving ? "disabled" : ""} />
        `
        : `
          <input id="ext-agent-cmd-input" class="modal-input" maxlength="260" placeholder="CLI command (e.g. claude / codex / gemini)" value="${escapeHtml(eModal.commandDraft)}" ${saving ? "disabled" : ""} />
          <input id="ext-agent-args-input" class="modal-input" maxlength="400" placeholder="Command arguments, separated by spaces (e.g. -p or exec {prompt}; uses stdin when {prompt} is absent)" value="${escapeHtml(eModal.argsDraft)}" ${saving ? "disabled" : ""} />
          <input id="ext-agent-workdir-input" class="modal-input" maxlength="260" placeholder="Working directory (optional, e.g. /Users/name/project)" value="${escapeHtml(eModal.workdirDraft)}" ${saving ? "disabled" : ""} />
        `;

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card group-knowledge-modal-card">
          <div class="modal-title">API / local CLI mixed members</div>
          <div class="modal-desc">Configure a direct OpenAI-compatible endpoint or local CLI (such as Claude Code / Codex) and combine them with web accounts in one group chat.</div>
          <div class="ext-agent-list">${listHtml}</div>
          <div class="skill-presets-row">
            <span class="skill-presets-label">Quick fill:</span>
            ${presetsHtml}
          </div>
          <div class="skill-editor-box">
            <div class="ext-form-head">
              <span class="skill-editor-title">${eModal.editingId ? "Edit members" : "Add direct member"}</span>
              <div class="ext-kind-switch">
                <button class="mini-btn ${eModal.formKind === "openai_api" ? "primary-text" : ""}" data-ext-kind="openai_api" type="button" ${saving ? "disabled" : ""}>OpenAI API</button>
                <button class="mini-btn ${eModal.formKind === "local_cli" ? "primary-text" : ""}" data-ext-kind="local_cli" type="button" ${saving ? "disabled" : ""}>Local CLI</button>
              </div>
            </div>
            <input id="ext-agent-name-input" class="modal-input" maxlength="40" placeholder="Name shown in the group chat (e.g. Claude-Code / DeepSeek)" value="${escapeHtml(eModal.nameDraft)}" ${saving ? "disabled" : ""} />
            ${fieldsHtml}
            <div class="skill-editor-actions">
              ${eModal.editingId ? `<button id="ext-agent-cancel-edit-btn" class="mini-btn" type="button" ${saving ? "disabled" : ""}>Cancel editing</button>` : ""}
              <button id="ext-agent-save-btn" class="mini-btn primary-text" type="button" ${saving ? "disabled" : ""}>${saving ? "Saving…" : eModal.editingId ? "Update member" : "+ Save member"}</button>
            </div>
          </div>
          ${eModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(eModal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>Done</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "delete-group") {
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card">
          <div class="modal-title">Delete group chat “${escapeHtml(modal.group.name)}”</div>
          <div class="modal-desc">This will delete the group chat and its local records. Member accounts and their native web history will not be affected.</div>
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn" type="button">Cancel</button>
            <button id="modal-confirm-btn" class="btn danger" type="button">Confirm delete</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "proxy-pool") {
    const ppModal = modal;
    const pools = state.proxyPools ?? [];
    const saving = Boolean(ppModal.saving);
    const testing = Boolean(ppModal.testing);
    const subFetching = Boolean(ppModal.subFetching);
    const busyPool = saving || testing || subFetching;
    const editing = Boolean(ppModal.poolId);
    const poolAccounts = state.accounts.filter(
      (acc) => acc.providerId !== "hark" && acc.providerId !== "xiaodou"
    );
    const providerMap = new Map(state.providers.map((p) => [p.id, p.shortName]));
    const isDesktop = !isMobilePlatform(platform);
    const activeTab: "sub" | "manual" = isDesktop ? ppModal.sourceTab : "manual";
    const testTargetProviderId = resolveProxyPoolTestProviderId(
      ppModal.selectedAccounts,
      provider.id,
      activeTab === "sub",
      state.providers
    );
    const testTargetShortName = providerMap.get(testTargetProviderId) ?? testTargetProviderId;
    const manualCount = ppModal.proxiesDraft
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("#")).length;
    const filterTerms = ppModal.subFilterDraft
      .split(/[|,，\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const matchesSubFilter = (name: string) =>
      filterTerms.length === 0 || filterTerms.some((term) => name.toLowerCase().includes(term));
    const visibleSubNodes = ppModal.subNodes.filter((n) => matchesSubFilter(n.name));
    const enabledSubCount = ppModal.subNodes.filter((n) => n.enabled).length;
    const hasSubLatencies = Object.keys(ppModal.subTestMap ?? {}).length > 0;
    const renderSubLatency = (n: SubscriptionNode) => {
      if (testing && n.enabled) {
        return `<span class="pool-sub-latency pending">Testing…</span>`;
      }
      const t = ppModal.subTestMap?.[n.id];
      if (!t) return "";
      if (t.ok) {
        const cls = t.latencyMs < 300 ? "fast" : t.latencyMs <= 1000 ? "medium" : "slow";
        return `<span class="pool-sub-latency ${cls}" title="${escapeHtml(t.message || `${t.latencyMs}ms`)}">${t.latencyMs}ms</span>`;
      }
      const shortErr = /403|451|\u53d7\u9650|\u5c01\u9501|\u62e6\u622a/.test(t.message)
        ? "Restricted"
        : /429|\u9650\u6d41/.test(t.message)
          ? "Rate limited"
          : /407|\u9274\u6743/.test(t.message)
            ? "Auth"
            : /timeout|\u8d85\u65f6/i.test(t.message)
              ? "Timeout"
              : "Failed";
      return `<span class="pool-sub-latency err" title="${escapeHtml(t.message)}">${shortErr}</span>`;
    };

    const relayPool = ppModal.relayPoolIdDraft
      ? pools.find((p) => p.id === ppModal.relayPoolIdDraft) ?? null
      : null;
    const relayPoolNodeOpts = relayPool
      ? [
          ...(relayPool.subscriptionNodes ?? [])
            .filter((n) => n.enabled)
            .map((n) => ({
              id: n.id,
              label: `[${n.protocol.toUpperCase()}] ${n.name}`,
            })),
          ...relayPool.proxies.map((p) => ({
            id: `manual:${p}`,
            label: t("[Manual] {0}", p),
          })),
        ]
      : [];
    const relayBusy = Boolean(ppModal.relaySaving);

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card proxy-pool-modal">
          <div class="modal-title">Proxy pool (many-to-many assignments)</div>
          ${isDesktop ? `
            <div class="relay-proxy-card">
              <div class="relay-proxy-head">
                <label class="relay-proxy-title-row">
                  <input id="relay-enabled-checkbox" type="checkbox" ${ppModal.relayEnabledDraft ? "checked" : ""} ${relayBusy ? "disabled" : ""} />
                  <span>Desktop upstream relay (two-hop proxy)</span>
                </label>
                <button id="relay-save-btn" class="btn mini-test-btn" type="button" ${relayBusy ? "disabled" : ""}>${relayBusy ? "Saving…" : "Save relay"}</button>
              </div>
              <div class="relay-proxy-grid">
                <div>
                  <label class="modal-desc" for="relay-pool-select">Choose a relay pool or enter a node manually</label>
                  <select id="relay-pool-select" class="modal-input modal-select" ${relayBusy ? "disabled" : ""}>
                    <option value="" ${!relayPool ? "selected" : ""}>Manual node address</option>
                    ${pools.map((p) => `<option value="${escapeHtml(p.id)}" ${ppModal.relayPoolIdDraft === p.id ? "selected" : ""}>Pool · ${escapeHtml(p.name)}</option>`).join("")}
                  </select>
                </div>
                ${relayPool ? `
                  <div>
                    <label class="modal-desc" for="relay-node-select">Relay pool node (optional)</label>
                    <select id="relay-node-select" class="modal-input modal-select" ${relayBusy ? "disabled" : ""}>
                      <option value="" ${!ppModal.relayNodeIdDraft ? "selected" : ""}>Automatically choose an available node</option>
                      ${relayPoolNodeOpts.map((opt) => `<option value="${escapeHtml(opt.id)}" ${ppModal.relayNodeIdDraft === opt.id ? "selected" : ""}>${escapeHtml(opt.label)}</option>`).join("")}
                    </select>
                  </div>
                ` : `
                  <div>
                    <label class="modal-desc" for="relay-manual-url-input">Manual node address</label>
                    <input id="relay-manual-url-input" class="modal-input" maxlength="512" placeholder="http://127.0.0.1:7890 / socks5://..." value="${escapeHtml(ppModal.relayManualUrlDraft)}" autocomplete="off" spellcheck="false" ${relayBusy ? "disabled" : ""} />
                  </div>
                `}
              </div>
              <label class="pool-bypass-tun-row" style="margin-top:0">
                <input id="relay-bypass-tun-checkbox" type="checkbox" ${ppModal.relayBypassTunDraft ? "checked" : ""} ${relayBusy ? "disabled" : ""} />
                <span>Bypass system TUN for the relay node to avoid double-proxy routing.</span>
              </label>
              ${ppModal.relayError ? `<div class="update-error-box" role="alert">${escapeHtml(ppModal.relayError)}</div>` : ""}
              ${ppModal.relaySavedMsg ? `<div class="relay-proxy-status">${escapeHtml(ppModal.relaySavedMsg)}</div>` : ""}
            </div>
          ` : ""}
          <div class="pool-tabs-row">
            ${pools
              .map((p) => {
                const cnt = p.proxies.length + (p.subscriptionNodes ?? []).filter((n) => n.enabled).length;
                return `<button class="pool-tab-btn ${ppModal.poolId === p.id ? "active" : ""}" data-select-pool="${escapeHtml(p.id)}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.name)} <span>(${cnt})</span></button>`;
              })
              .join("")}
            <button id="pool-new-tab-btn" class="pool-tab-btn ${!ppModal.poolId ? "active" : ""}" type="button" ${saving ? "disabled" : ""}>+ New pool</button>
          </div>
          <div class="proxy-pool-grid">
            <div class="proxy-pool-col">
              <label class="modal-desc" for="pool-name-input">Proxy pool name</label>
              <input id="pool-name-input" class="modal-input" maxlength="40" placeholder="e.g. US West residential pool" value="${escapeHtml(ppModal.nameDraft)}" ${saving ? "disabled" : ""} />
              <div class="pool-source-box">
                <div class="pool-source-header">
                  ${
                    isDesktop
                      ? `
                        <div class="pool-source-tabs" role="tablist">
                          <button class="pool-source-tab ${activeTab === "sub" ? "active" : ""}" data-pool-source-tab="sub" type="button" role="tab" aria-selected="${activeTab === "sub"}" ${busyPool ? "disabled" : ""}>Subscription nodes <span>(${enabledSubCount})</span></button>
                          <button class="pool-source-tab ${activeTab === "manual" ? "active" : ""}" data-pool-source-tab="manual" type="button" role="tab" aria-selected="${activeTab === "manual"}" ${busyPool ? "disabled" : ""}>Manual nodes <span id="pool-manual-count">(${manualCount})</span></button>
                        </div>
                      `
                      : `<span class="modal-desc">Manual nodes (HTTP / SOCKS5)</span>`
                  }
                  <button id="pool-test-btn" class="btn mini-test-btn" type="button" title="${escapeHtml(`Test via the ${testTargetShortName} endpoint`)}" ${busyPool ? "disabled" : ""}>${testing ? "Testing…" : "Test"}</button>
                </div>
                ${
                  activeTab === "sub"
                    ? `
                      <div class="sync-inline-row">
                        <input id="pool-sub-url-input" class="modal-input" maxlength="2048" placeholder="Subscription URL (Clash/Base64) or vless:// / ss:// node link" value="${escapeHtml(ppModal.subUrlDraft)}" autocomplete="off" spellcheck="false" ${busyPool ? "disabled" : ""} />
                        <button id="pool-sub-fetch-btn" class="btn mini-test-btn" type="button" ${busyPool ? "disabled" : ""}>${subFetching ? "Parsing…" : "Fetch & parse"}</button>
                      </div>
                      ${ppModal.subError ? `<div class="update-error-box pool-sub-error" role="alert">${escapeHtml(ppModal.subError)}</div>` : ""}
                      ${
                        ppModal.subNodes.length > 0
                          ? `
                            <div class="sync-inline-row pool-sub-filter-row">
                              <input id="pool-sub-filter-input" class="modal-input" maxlength="80" placeholder="Filter by region or keyword, e.g. US|Japan|Singapore" value="${escapeHtml(ppModal.subFilterDraft)}" ${busyPool ? "disabled" : ""} />
                              <button id="pool-sub-select-matched-btn" class="mini-link-btn" type="button" ${busyPool ? "disabled" : ""}>Select matches</button>
                              <button id="pool-sub-select-all-btn" class="mini-link-btn" type="button" ${busyPool ? "disabled" : ""}>Select all</button>
                              <button id="pool-sub-clear-btn" class="mini-link-btn" type="button" ${busyPool ? "disabled" : ""}>Clear</button>
                              ${hasSubLatencies ? `<button id="pool-sub-keep-ok-btn" class="mini-link-btn" type="button" ${busyPool ? "disabled" : ""}>Keep working</button><button id="pool-sub-sort-btn" class="mini-link-btn" type="button" ${busyPool ? "disabled" : ""}>Sort by latency</button>` : ""}
                            </div>
                            <div class="pool-sub-list">
                              ${
                                visibleSubNodes.length === 0
                                  ? `<div class="modal-hint">No nodes match “${escapeHtml(ppModal.subFilterDraft)}”.</div>`
                                  : visibleSubNodes
                                      .map(
                                        (n) => `
                                      <label class="pool-sub-item ${n.enabled ? "checked" : ""}">
                                        <input type="checkbox" data-sub-node-id="${escapeHtml(n.id)}" ${n.enabled ? "checked" : ""} ${busyPool ? "disabled" : ""} />
                                        <span class="pool-proto-tag">${escapeHtml(n.protocol.toUpperCase())}</span>
                                        <span class="pool-sub-name" title="${escapeHtml(`${n.server}:${n.port}`)}">${escapeHtml(n.name)}</span>
                                        ${renderSubLatency(n)}
                                      </label>
                                    `
                                      )
                                      .join("")
                              }
                            </div>
                          `
                          : `<div class="modal-hint">Supports vmess, vless, Shadowsocks, Trojan, Hysteria2 and TUIC. Routes are bound to selected accounts and do not change the system proxy.</div>`
                      }
                    `
                    : `
                      <textarea id="pool-proxies-input" class="modal-input pool-textarea" rows="4" placeholder="http://{account}:TOKEN@127.0.0.1:2260&#10;http://127.0.0.1:17891-17895&#10;socks5://user:pass@1.2.3.4:1080" spellcheck="false" ${busyPool ? "disabled" : ""}>${escapeHtml(ppModal.proxiesDraft)}</textarea>
                      ${
                        ppModal.testResults && ppModal.testResults.length > 0
                          ? `<div class="pool-test-list">
                              ${ppModal.testResults
                                .map(
                                  (r) =>
                                    `<div class="pool-test-item ${r.ok ? "ok" : "err"}"><span class="pool-test-url">${escapeHtml(r.proxy)}</span><span>${r.ok ? `${r.latencyMs}ms` : escapeHtml(r.message)}</span></div>`
                                )
                                .join("")}
                            </div>`
                          : ""
                      }
                    `
                }
              </div>
              <label class="modal-desc" for="pool-timezone-input">Default time zone (optional)</label>
              <input id="pool-timezone-input" class="modal-input" maxlength="64" placeholder="e.g. America/Los_Angeles (applied to newly assigned accounts)" value="${escapeHtml(ppModal.timezoneDraft)}" ${saving ? "disabled" : ""} />
              <div class="preset-chips">
                ${TIMEZONE_PRESETS.map(
                  (p) =>
                    `<button class="preset-chip" data-pool-timezone-preset="${escapeHtml(p.value)}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(p.label)}</button>`
                ).join("")}
              </div>
              <label class="pool-bypass-tun-row">
                <input id="pool-bypass-tun-checkbox" type="checkbox" ${ppModal.bypassTunDraft ? "checked" : ""} ${saving ? "disabled" : ""} />
                <span>Bypass system TUN for proxy nodes to avoid double-proxy routing.</span>
              </label>
            </div>
            <div class="proxy-pool-col">
              <div class="pool-label-row">
                <span class="modal-desc">Assign accounts (${ppModal.selectedAccounts.length} / ${poolAccounts.length} selected)</span>
                <div class="pool-quick-actions">
                  <button id="pool-select-all-btn" class="mini-link-btn" type="button" ${saving ? "disabled" : ""}>Select all</button>
                  <button id="pool-select-unassigned-btn" class="mini-link-btn" type="button" ${saving ? "disabled" : ""}>Unassigned only</button>
                  <button id="pool-clear-select-btn" class="mini-link-btn" type="button" ${saving ? "disabled" : ""}>Clear</button>
                </div>
              </div>
              <div class="pool-account-list">
                ${
                  poolAccounts.length === 0
                    ? `<div class="modal-hint">No accounts available to assign</div>`
                    : poolAccounts
                        .map((acc) => {
                          const checked = ppModal.selectedAccounts.some((k) => isSameKey(k, acc));
                          const pShort = providerMap.get(acc.providerId) ?? acc.providerId;
                          const currentPoolObj = ppModal.poolId
                            ? pools.find((p) => p.id === ppModal.poolId)
                            : undefined;
                          const pinnedName =
                            acc.proxyPoolId === ppModal.poolId && currentPoolObj
                              ? resolvePoolNodeDisplayName(currentPoolObj, acc.proxyPoolNodeId)
                              : null;
                          const otherPool =
                            acc.proxyPoolId && acc.proxyPoolId !== ppModal.poolId
                              ? pools.find((p) => p.id === acc.proxyPoolId)?.name
                              : null;
                          const badge = otherPool
                            ? `<span class="pool-acc-tag">Pool:${escapeHtml(otherPool)}</span>`
                            : pinnedName
                              ? `<span class="pool-acc-tag" title="This node is pinned in account settings">Pinned: ${escapeHtml(pinnedName)}</span>`
                              : acc.proxyUrl
                              ? `<span class="pool-acc-tag">Dedicated proxy</span>`
                              : "";
                          return `
                            <label class="pool-account-item ${checked ? "checked" : ""}">
                              <input type="checkbox" data-pool-account-provider="${escapeHtml(acc.providerId)}" data-pool-account-uuid="${escapeHtml(acc.uuid)}" ${checked ? "checked" : ""} ${saving ? "disabled" : ""} />
                              <span class="pool-acc-tag">${escapeHtml(pShort)}</span>
                              <span class="pool-acc-name">${escapeHtml(displayAccountAlias(acc))}</span>
                              ${badge}
                            </label>
                          `;
                        })
                        .join("")
                }
              </div>
              <div class="modal-hint">Port ranges and Resin sticky session templates are supported. Use <code>{account}</code> (automatically derived as <code>platform.account_id</code>), <code>{provider}</code>, <code>{short_uuid}</code>, or <code>{alias}</code>. Automatically fail over to another pool node. If all nodes are unavailable, direct connections are blocked.</div>
            </div>
          </div>
          ${ppModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(ppModal.error)}</div>` : ""}
          <div class="modal-footer">
            ${editing ? `<button id="pool-delete-btn" class="btn danger-outline left-action" type="button" ${saving ? "disabled" : ""}>Delete pool</button>` : ""}
            <button id="modal-cancel-btn" class="btn" type="button" ${saving ? "disabled" : ""}>Cancel</button>
            <button id="modal-confirm-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${saving ? "Saving…" : "Save and apply"}</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "custom-provider") {
    const cpModal = modal;
    const saving = Boolean(cpModal.saving);
    const customList: CustomProviderRecord[] = state.customProviders ?? [];
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card group-knowledge-modal-card">
          <div class="modal-title">Custom isolated sites</div>
          <div class="modal-desc">Add any AI website (HTTPS required) with isolated cookies and independent proxy routing for each account.</div>
          <div class="skill-presets-row custom-site-presets">
            <span class="skill-presets-label">Common site presets:</span>
            ${CUSTOM_SITE_PRESETS.map(
              (preset, idx) =>
                `<button class="preset-chip" data-custom-site-preset="${idx}" type="button" ${saving ? "disabled" : ""}>${escapeHtml(preset.name)}</button>`
            ).join("")}
          </div>
          <div class="skill-editor-box">
            <div class="sync-inline-row">
              <input id="custom-site-name" class="modal-input" maxlength="32" placeholder="Site name (e.g. ChatGPT)" value="${escapeHtml(cpModal.nameDraft)}" ${saving ? "disabled" : ""} />
              <input id="custom-site-short" class="modal-input" maxlength="12" placeholder="Short name (e.g. GPT)" value="${escapeHtml(cpModal.shortNameDraft)}" ${saving ? "disabled" : ""} />
            </div>
            <input id="custom-site-url" class="modal-input" maxlength="256" placeholder="URL (e.g. https://chatgpt.com/)" value="${escapeHtml(cpModal.entryUrlDraft)}" ${saving ? "disabled" : ""} />
            <input id="custom-site-hosts" class="modal-input" maxlength="256" placeholder="Additional sign-in domains, comma-separated (optional, e.g. accounts.google.com)" value="${escapeHtml(cpModal.allowedHostsDraft)}" ${saving ? "disabled" : ""} />
            <div class="skill-editor-actions">
              <button id="custom-site-save-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${saving ? "Adding..." : "+ Add custom site"}</button>
            </div>
          </div>
          ${
            customList.length > 0
              ? `<div class="ext-agent-list">
                  ${customList
                    .map(
                      (cp) => `
                    <div class="ext-agent-item">
                      <div class="ext-agent-main">
                        <div class="ext-agent-title">
                          <span>${escapeHtml(cp.name)}</span>
                          <span class="group-provider-tag" style="background:${customProviderBadgeColor(cp.id)};color:#fff">${escapeHtml(cp.shortName)}</span>
                        </div>
                        <div class="ext-agent-sub">${escapeHtml(cp.entryUrl)}</div>
                      </div>
                      <button class="mini-btn danger" data-delete-custom-provider="${escapeHtml(cp.id)}" type="button" ${saving ? "disabled" : ""}>Delete</button>
                    </div>
                  `
                    )
                    .join("")}
                </div>`
              : `<div class="modal-hint">No custom sites added yet</div>`
          }
          ${cpModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(cpModal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>Done</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "prompt-templates") {
    const tModal = modal;
    const saving = Boolean(tModal.saving);
    const templates: PromptTemplate[] = state.promptTemplates ?? [];
    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card group-knowledge-modal-card">
          <div class="modal-title">Prompt shortcut templates</div>
          <div class="modal-desc">Type <code>/</code> in a direct or group chat to filter templates by shortcut and insert one in a single click.</div>
          <div class="tpl-list">
            ${
              templates.length === 0
                ? `<div class="modal-hint">No templates yet. Add one below.</div>`
                : templates
                    .map(
                      (t) => `
                    <div class="tpl-item">
                      <div class="tpl-item-main">
                        <div class="tpl-item-head">
                          <code class="tpl-shortcut">/${escapeHtml(t.shortcut)}</code>
                          <span class="tpl-title">${escapeHtml(t.title)}</span>
                        </div>
                        <div class="tpl-preview">${escapeHtml(t.content)}</div>
                      </div>
                      <div class="tpl-item-ops">
                        <button class="mini-btn" data-edit-tpl-id="${escapeHtml(t.id)}" type="button" ${saving ? "disabled" : ""}>Edit</button>
                        <button class="mini-btn danger" data-delete-tpl-id="${escapeHtml(t.id)}" type="button" ${saving ? "disabled" : ""}>Delete</button>
                      </div>
                    </div>
                  `
                    )
                    .join("")
            }
          </div>
          <div class="skill-editor-box">
            <div class="ext-form-head">
              <span class="skill-editor-title">${tModal.editingId ? "Edit template" : "New template"}</span>
            </div>
            <div class="sync-inline-row">
              <input id="tpl-shortcut-input" class="modal-input" maxlength="24" placeholder="Shortcut (e.g. sum / tr / code)" value="${escapeHtml(tModal.shortcutDraft)}" ${saving ? "disabled" : ""} />
              <input id="tpl-title-input" class="modal-input" maxlength="40" placeholder="Template name (e.g. Summarize key points)" value="${escapeHtml(tModal.titleDraft)}" ${saving ? "disabled" : ""} />
            </div>
            <textarea id="tpl-content-input" class="modal-textarea" rows="3" maxlength="2000" placeholder="Enter the prompt text…" ${saving ? "disabled" : ""}>${escapeHtml(tModal.contentDraft)}</textarea>
            <div class="skill-editor-actions">
              ${tModal.editingId ? `<button id="tpl-cancel-edit-btn" class="mini-btn" type="button" ${saving ? "disabled" : ""}>Cancel editing</button>` : ""}
              <button id="tpl-save-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>${saving ? "Saving..." : tModal.editingId ? "Save changes" : "+ New template"}</button>
            </div>
          </div>
          ${tModal.error ? `<div id="modal-error-box" class="update-error-box" role="alert">${escapeHtml(tModal.error)}</div>` : ""}
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn primary" type="button" ${saving ? "disabled" : ""}>Done</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "dashboard") {
    const dModal = modal;
    const enabledProvs = state.providers.filter((p) => p.enabled);
    const enabledSet = new Set(enabledProvs.map((p) => p.id));
    const provMap = new Map(enabledProvs.map((p) => [p.id, p]));
    const allAccs = state.accounts.filter((a) => enabledSet.has(a.providerId));
    const alerts = collectDashboardAlertItems(state);
    let availableCount = 0;
    let alertAccCount = 0;
    let expiringCookieCount = 0;

    for (const a of allAccs) {
      const pres = resolveAccountPresence(state, a);
      const err = findAccountPageError(state, a);
      const ck = formatCookieExpiry(a);
      if (a.authState === "authenticated" && !err && pres.state !== "limited") {
        availableCount += 1;
      } else {
        alertAccCount += 1;
      }
      if (ck && (ck.tone === "critical" || ck.tone === "expired")) {
        expiringCookieCount += 1;
      }
    }

    const filteredAccs = allAccs.filter((a) => {
      if (dModal.providerFilter !== "all" && a.providerId !== dModal.providerFilter) {
        return false;
      }
      const pres = resolveAccountPresence(state, a);
      const err = findAccountPageError(state, a);
      const ck = formatCookieExpiry(a);
      const hasIssue =
        a.authState !== "authenticated" ||
        Boolean(err) ||
        pres.state === "limited" ||
        (ck && (ck.tone === "critical" || ck.tone === "expired"));
      if (dModal.statusFilter === "alerts") return Boolean(hasIssue);
      if (dModal.statusFilter === "available") {
        return a.authState === "authenticated" && !err && pres.state !== "limited";
      }
      return true;
    });

    return `
      <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
        <div class="modal-card dashboard-modal-card">
          <div class="dash-head-row">
            <div>
              <div class="modal-title">Quota and sign-in overview</div>
              <div class="modal-desc">Monitor account quotas, reset times, and cookie expiry across platforms; for alerts, switch to the best available account in one tap.</div>
            </div>
            <button id="dash-refresh-all-btn" class="btn primary" type="button" ${dModal.refreshingAll ? "disabled" : ""}>${dModal.refreshingAll ? "Refreshing..." : "Refresh all quotas"}</button>
          </div>
          <div class="dash-kpi-grid">
            <div class="dash-kpi-card">
              <div class="dash-kpi-label">Total accounts</div>
              <div class="dash-kpi-val">${allAccs.length}</div>
            </div>
            <div class="dash-kpi-card ok">
              <div class="dash-kpi-label">Available accounts</div>
              <div class="dash-kpi-val">${availableCount}</div>
            </div>
            <div class="dash-kpi-card ${alertAccCount > 0 ? "warn" : ""}">
              <div class="dash-kpi-label">Limited / alerts</div>
              <div class="dash-kpi-val">${alertAccCount}</div>
            </div>
            <div class="dash-kpi-card ${expiringCookieCount > 0 ? "danger" : ""}">
              <div class="dash-kpi-label">Cookies expiring/expired</div>
              <div class="dash-kpi-val">${expiringCookieCount}</div>
            </div>
          </div>
          ${
            alerts.length > 0
              ? `
                <div class="dash-alerts-box">
                  <div class="dash-alerts-title">Accounts needing attention (${alerts.length})</div>
                  <div class="dash-alerts-list">
                    ${alerts
                      .map(
                        (al) => `
                      <div class="dash-alert-item">
                        <div class="dash-alert-info">
                          <span class="wx-brand-tag">${escapeHtml(al.providerName)}</span>
                          <span class="dash-alert-alias">${escapeHtml(al.acc.alias)}</span>
                          <span class="dash-alert-msg">${escapeHtml(al.issueText)}</span>
                        </div>
                        <div class="dash-alert-ops">
                          ${
                            al.replacement
                              ? `<button class="btn mini-test-btn primary" data-dash-switch-provider="${escapeHtml(al.replacement.providerId)}" data-dash-switch-uuid="${escapeHtml(al.replacement.uuid)}" type="button">Switch to ${escapeHtml(al.replacement.alias)}</button>`
                              : `<button class="btn mini-test-btn" data-dash-switch-provider="${escapeHtml(al.acc.providerId)}" data-dash-switch-uuid="${escapeHtml(al.acc.uuid)}" type="button">Resolve</button>`
                          }
                        </div>
                      </div>
                    `
                      )
                      .join("")}
                  </div>
                </div>
              `
              : ""
          }
          <div class="dash-filters-row">
            <div class="dash-filter-group">
              <button class="wx-tool-chip ${dModal.statusFilter === "all" ? "active" : ""}" data-dash-status="all" type="button">All statuses</button>
              <button class="wx-tool-chip ${dModal.statusFilter === "available" ? "active" : ""}" data-dash-status="available" type="button">Available only</button>
              <button class="wx-tool-chip ${dModal.statusFilter === "alerts" ? "active" : ""}" data-dash-status="alerts" type="button">Alerts only (${alerts.length})</button>
            </div>
            <div class="dash-filter-group">
              <button class="wx-tool-chip ${dModal.providerFilter === "all" ? "active" : ""}" data-dash-provider="all" type="button">All platforms</button>
              ${enabledProvs
                .map(
                  (p) =>
                    `<button class="wx-tool-chip ${dModal.providerFilter === p.id ? "active" : ""}" data-dash-provider="${escapeHtml(p.id)}" type="button">${escapeHtml(p.shortName)}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="dash-table-wrap">
            ${
              filteredAccs.length === 0
                ? `<div class="modal-hint">No accounts match the current filters.</div>`
                : `<table class="dash-table">
                    <thead>
                      <tr>
                        <th>Platform / account</th>
                        <th>Sign-in status</th>
                        <th>Quota / reset</th>
                        <th>Cookie validity</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filteredAccs
                        .map((acc) => {
                          const prov = provMap.get(acc.providerId);
                          const pres = resolveAccountPresence(state, acc);
                          const err = findAccountPageError(state, acc);
                          const ck = formatCookieExpiry(acc);
                          const statusTxt =
                            acc.authState === "logged_out"
                              ? "Expired"
                              : err
                                ? "Error"
                                : pres.state === "limited"
                                  ? "At limit"
                                  : "Normal";
                          const statusCls =
                            acc.authState === "logged_out" || err
                              ? "err"
                              : pres.state === "limited"
                                ? "warn"
                                : "ok";
                          return `
                            <tr>
                              <td data-label="Platform / account">
                                <div class="dash-acc-cell">
                                  <span class="wx-brand-tag">${escapeHtml(prov?.shortName ?? acc.providerId)}</span>
                                  <span>${escapeHtml(acc.alias)}</span>
                                </div>
                              </td>
                              <td data-label="Sign-in status"><span class="dash-status-pill ${statusCls}">${escapeHtml(statusTxt)}</span></td>
                              <td data-label="Quota / reset">
                                <div>${escapeHtml(acc.quotaText || (pres.state === "limited" ? "Used up" : "—"))}</div>
                                ${pres.resetText ? `<div class="dash-sub-note">Reset: ${escapeHtml(pres.resetText)}</div>` : ""}
                              </td>
                              <td data-label="Cookie validity"><span class="dash-cookie-pill ${ck?.tone ?? "normal"}">${escapeHtml(ck?.shortText ?? (acc.authState === "logged_out" ? "Not signed in" : "Valid/unknown"))}</span></td>
                              <td data-label="Actions"><button class="mini-btn" data-dash-switch-provider="${escapeHtml(acc.providerId)}" data-dash-switch-uuid="${escapeHtml(acc.uuid)}" type="button">Switch</button></td>
                            </tr>
                          `;
                        })
                        .join("")}
                    </tbody>
                  </table>`
            }
          </div>
          <div class="modal-footer">
            <button id="modal-cancel-btn" class="btn primary" type="button">Close</button>
          </div>
        </div>
      </div>
    `;
  }
  if (modal.kind === "cue-auth") {
    const cueModal = modal;
    const modalPid = cueModal.providerId ?? "cue";
    const fullscreenOverlay = isMobilePlatform(state.platform)
      ? "direct-fullscreen-overlay"
      : "";
    if (modalPid === "api" || modalPid === "cli") {
      const ext = (state.externalAgents ?? []).find((e) => e.id === cueModal.uuid);
      if (!ext) return "";
      return `
        <div class="${modalOverlayClass()} ${fullscreenOverlay}" role="dialog" aria-modal="true">
          ${renderExternalDirectStageCard(state, ext, true)}
        </div>
      `;
    }
    const acc = state.accounts.find(
      (a) => a.providerId === modalPid && a.uuid === cueModal.uuid
    );
    if (!acc) return "";
    const accProvider = state.providers.find((p) => p.id === acc.providerId) ?? provider;
    const directOverlay =
      acc.authState === "authenticated" ? fullscreenOverlay : "";
    return `
      <div class="${modalOverlayClass()} ${directOverlay}" role="dialog" aria-modal="true">
        ${renderNativeDirectStageCard(state, accProvider, acc, true)}
      </div>
    `;
  }
  return `
    <div class="${modalOverlayClass()}" role="dialog" aria-modal="true">
      <div class="modal-card">
        <div class="modal-title">Remove “${escapeHtml(modal.account.alias)}”</div>
        <div class="modal-desc">This will close this view and permanently clear its local browsing data (cookies and storage). Your cloud account and conversation history will still be retained by the provider.</div>
        <div class="modal-footer">
          <button id="modal-cancel-btn" class="btn" type="button">Cancel</button>
          <button id="modal-confirm-btn" class="btn danger" type="button">Confirm remove</button>
        </div>
      </div>
    </div>
  `;
}

function renderAccountRowHtml(
  state: ManagerSnapshot,
  acc: AccountRecord,
  idx: number,
  totalCount: number,
  isMobile: boolean,
  canReorder: boolean,
  supportsProxy: boolean,
  supportsCookieCopy: boolean
): string {
  const switchingKey = effectiveSwitchingKey(state);
  const switching = isSameKey(switchingKey, acc);
  const active = !switching && isSameKey(state.activeAccount, acc);
  const avatarText = computeAvatarText(acc);
  const isLoggedOut = acc.authState === "logged_out";
  const pageError = isLoggedOut ? null : findAccountPageError(state, acc);
  const hasPageError = Boolean(pageError);
  const hasDetail = !isLoggedOut && !hasPageError && Boolean(acc.quotaDetail);
  const cookieInfo = isLoggedOut || hasPageError ? null : formatCookieExpiry(acc);

  const quotaState =
    isLoggedOut || hasPageError
      ? { status: "normal" as QuotaStatus, label: "", extraDepleted: false }
      : resolveQuotaState(acc);
  const {
    status: alertStatus,
    label: alertLabel,
    extraDepleted,
  } = quotaState;

  const isMac = navigator.userAgent.includes("Mac");
  const shortcutHint =
    !isMobile && idx < 9
      ? `<span class="shortcut-pill" title="Switch accounts">${isMac ? "⌘" : "^"}${idx + 1}</span>`
      : "";
  const boundPool = acc.proxyPoolId
    ? (state.proxyPools ?? []).find((p) => p.id === acc.proxyPoolId)
    : undefined;
  const hasConfiguredProxy = Boolean(boundPool || acc.proxyUrl);
  const health = proxyHealthMap.get(proxyHealthKey(acc.providerId, acc.uuid));
  let proxyBadgeHtml = "";
  if (supportsProxy) {
    if (!hasConfiguredProxy) {
      proxyBadgeHtml = `<span class="proxy-status-icon is-system" title="No dedicated proxy configured (using system connection)">${ICON_PROXY_STATUS}</span>`;
    } else if (!health) {
      const label = boundPool ? `Checking proxy pool “${boundPool.name}”…` : `Checking dedicated proxy… (${acc.proxyUrl})`;
      proxyBadgeHtml = `<span class="proxy-status-icon is-pending" title="${escapeHtml(label)}">${ICON_PROXY_STATUS}</span>`;
    } else if (health.ok) {
      const msText = typeof health.latencyMs === "number" ? `${health.latencyMs}ms` : "Connected";
      const label = boundPool
        ? `${health.message}`
        : `Proxy connected · ${msText} (${acc.proxyUrl})`;
      proxyBadgeHtml = `<span class="proxy-status-icon is-ok" title="${escapeHtml(label)}">${ICON_PROXY_STATUS}</span>`;
    } else {
      const label = boundPool ? health.message : `Proxy error · ${health.message} (${acc.proxyUrl})`;
      proxyBadgeHtml = `<span class="proxy-status-icon is-err" title="${escapeHtml(label)}">${ICON_PROXY_STATUS}</span>`;
    }
  }
  const shortTimezone = acc.timezone ? (acc.timezone.split("/").pop() ?? acc.timezone) : "";
  const timezoneBadgeHtml = acc.timezone
    ? `<span class="proxy-pill tz-pill" title="Time zone:${escapeHtml(acc.timezone)}">${escapeHtml(shortTimezone)}</span>`
    : "";
  const alertBadgeHtml = switching
    ? `<span class="loading-status-badge">Loading…</span>`
    : isLoggedOut
      ? `<span class="auth-status-badge">Signed out</span>`
      : hasPageError
        ? `<span class="auth-status-badge error">Status error</span>`
        : alertStatus !== "normal"
          ? `<span class="quota-warning-badge ${alertStatus}">${alertLabel}</span>`
          : "";

  let compactSubHtml = "";
  if (switching && !hasDetail && !hasPageError) {
    compactSubHtml = `<div class="account-sub loading-text"><span class="quota-label-text">Loading…</span></div>`;
  } else if (isLoggedOut) {
    const loginHint = active
      ? isMobile
        ? "Session expired. Click to sign in again"
        : "Session expired. Sign in again in the web view"
      : acc.autoAlias
        ? "Not signed in. Click to sign in"
        : "Session expired. Click to sign in again";
    compactSubHtml = `<div class="account-sub auth-logged-out"><span class="auth-dot-inline"></span><span class="quota-label-text">${loginHint}</span></div>`;
  } else if (hasPageError) {
    compactSubHtml = `<div class="account-sub auth-page-error"><span class="auth-dot-inline error"></span><span class="quota-label-text">${escapeHtml(pageError!)}</span><button class="inline-relogin-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-relogin-uuid="${escapeHtml(acc.uuid)}" type="button">Clear session and sign in again</button></div>`;
  } else if (!hasDetail) {
    const fallbackLabel = acc.autoAlias
      ? "Quota syncs automatically after sign-in"
      : "Syncing quota details…";
    const quotaLabel = acc.quotaText
      ? formatQuotaTextForDisplay(
          acc.quotaText,
          resolveQuotaState(acc).label || "Quota details available"
        )
      : fallbackLabel;
    const isEmpty =
      acc.quotaPercent === 0 || Boolean(acc.quotaText?.includes("Used up"));
    const isLow =
      !isEmpty &&
      ((typeof acc.quotaPercent === "number" && acc.quotaPercent <= 20) ||
        Boolean(acc.quotaText?.includes("Low")));
    const subClass = isEmpty
      ? "account-sub quota-empty"
      : isLow
        ? "account-sub quota-low"
        : "account-sub";
    const barHtml =
      typeof acc.quotaPercent === "number"
        ? `<span class="mini-quota-track"><span class="mini-quota-fill ${isEmpty ? "empty" : isLow ? "low" : ""}" style="width:${Math.max(0, Math.min(100, acc.quotaPercent))}%"></span></span>`
        : "";
    compactSubHtml = `<div class="${subClass}">${barHtml}<span class="quota-label-text">${escapeHtml(quotaLabel)}</span></div>`;
  }

  const rowClass = [
    "account-row",
    hasDetail ? "has-detail" : "",
    active ? "active" : "",
    switching ? "switching" : "",
    isLoggedOut ? "logged-out" : "",
    hasPageError ? "has-page-error" : "",
    alertStatus !== "normal" ? `alert-${alertStatus}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const avatarClass = [
    "avatar",
    acc.autoAlias ? "pending-identity" : acc.providerId,
  ].join(" ");

  const resolvedAvatarUrl = resolveAccountAvatarUrl(acc);
  const avatarNodeHtml = resolvedAvatarUrl
    ? `<div class="avatar has-photo"><img src="${escapeHtml(resolvedAvatarUrl)}" class="avatar-photo" alt="" draggable="false" /></div>`
    : `<div class="${avatarClass}">${escapeHtml(avatarText)}</div>`;

  const showManualAliasHint =
    !isLoggedOut &&
    !hasPageError &&
    acc.authState === "authenticated" &&
    acc.autoAlias &&
    displayAccountAlias(acc) === "Signed-in account";
  const displayAlias = displayAccountAlias(acc);

  return `
    <div class="${rowClass}" data-provider-id="${escapeHtml(acc.providerId)}" data-switch-uuid="${escapeHtml(acc.uuid)}" ${!isMobile && canReorder ? `draggable="true"` : ""}>
      <div class="account-header">
        <div class="avatar-wrap">
          ${avatarNodeHtml}
          ${active ? `<span class="status-dot ${isLoggedOut ? "offline" : hasPageError ? "error" : ""}"></span>` : ""}
        </div>
        <div class="account-meta">
          <div class="account-alias-row">
            <span class="account-alias" title="${escapeHtml(displayAlias)}">${escapeHtml(displayAlias)}</span>
            ${proxyBadgeHtml}
            ${acc.providerId === "muse" && acc.lightweightChat ? `<span class="proxy-badge lightweight-pill" title="Lightweight direct chat enabled">Lightweight</span>` : ""}
            ${shortcutHint}
            ${timezoneBadgeHtml}
            ${alertBadgeHtml}
          </div>
          ${showManualAliasHint ? `<div class="alias-manual-hint"><span>Email not found</span><button class="inline-rename-link" data-provider-id="${escapeHtml(acc.providerId)}" data-rename-uuid="${escapeHtml(acc.uuid)}" type="button">Rename manually</button></div>` : ""}
          ${compactSubHtml}
          ${!hasDetail && !isLoggedOut && !hasPageError && !switching && cookieInfo ? `<div class="cookie-expiry-line inline ${cookieInfo.tone}" title="${escapeHtml(cookieInfo.tooltip)}"><span class="cookie-expiry-dot"></span><span>${escapeHtml(cookieInfo.shortText)}</span></div>` : ""}
        </div>
        <div class="row-ops">
          ${canReorder ? `
            <div class="reorder-stack">
              <button class="reorder-btn" data-move-uuid="${escapeHtml(acc.uuid)}" data-move-dir="up" title="Move up" aria-label="Move up" type="button" ${idx === 0 ? "disabled" : ""}>▲</button>
              <button class="reorder-btn" data-move-uuid="${escapeHtml(acc.uuid)}" data-move-dir="down" title="Move down" aria-label="Move down" type="button" ${idx === totalCount - 1 ? "disabled" : ""}>▼</button>
            </div>
          ` : ""}
          ${!isMobile ? `
            <button class="action-icon-btn ${switching ? "spinning" : ""}" data-provider-id="${escapeHtml(acc.providerId)}" data-reload-uuid="${escapeHtml(acc.uuid)}" title="Force refresh web view" type="button" ${switching ? "disabled" : ""}>${ICON_REFRESH}</button>
          ` : ""}
          ${acc.providerId === "muse" && (acc.authState === "authenticated" || acc.lightweightChat) ? `
            <button class="action-icon-btn lightweight-toggle-btn ${acc.lightweightChat ? "active" : ""}" data-provider-id="${escapeHtml(acc.providerId)}" data-toggle-lightweight-uuid="${escapeHtml(acc.uuid)}" data-lightweight-enabled="${acc.lightweightChat ? "1" : "0"}" title="${acc.lightweightChat ? "Lightweight direct chat is active. Click to switch to the web view" : "Enable lightweight direct chat (saves memory and prevents overlays)"}" aria-label="Toggle lightweight direct chat" type="button">${ICON_BOLT}</button>
          ` : ""}
          ${supportsCookieCopy ? `
            <button class="action-icon-btn copy-cookie-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-copy-cookie-uuid="${escapeHtml(acc.uuid)}" data-copy-label="Copy Cookie" aria-label="Copy Cookie" type="button">
              <span class="copy-cookie-icon" aria-hidden="true"></span>
            </button>
          ` : ""}
          <button class="action-icon-btn" data-provider-id="${escapeHtml(acc.providerId)}" data-rename-uuid="${escapeHtml(acc.uuid)}" title="Account settings" type="button">${ICON_EDIT}</button>
          <button class="action-icon-btn danger" data-provider-id="${escapeHtml(acc.providerId)}" data-remove-uuid="${escapeHtml(acc.uuid)}" title="Remove from this device" type="button">${ICON_TRASH}</button>
        </div>
      </div>
      ${!isLoggedOut && !hasPageError && acc.quotaDetail ? renderQuotaDetailPanel(acc.quotaDetail, alertStatus, extraDepleted) : ""}
      ${hasDetail && cookieInfo ? `<div class="cookie-expiry-line ${cookieInfo.tone}" title="${escapeHtml(cookieInfo.tooltip)}"><span class="cookie-expiry-dot"></span><span>${escapeHtml(cookieInfo.shortText)}</span></div>` : ""}
    </div>
  `;
}

function renderNoticeBarHtml(state: ManagerSnapshot): string {
  return state.notice
    ? `
      <div class="notice-bar">
        <span>${escapeHtml(state.notice)}</span>
        <button id="dismiss-notice-btn" class="notice-close" type="button" title="Dismiss notice">✕</button>
      </div>
    `
    : "";
}

function renderConflictsHtml(state: ManagerSnapshot): string {
  return state.conflicts
    .map(
      (c) => `
      <div class="conflict-box">
        <div>UUID ownership conflict detected (${escapeHtml(c.uuid.slice(0, 8))}…). Choose which provider to keep as the owner:</div>
        <div class="conflict-actions">
          ${c.providers
            .map(
              (pid) =>
                `<button class="mini-btn" data-resolve-uuid="${escapeHtml(c.uuid)}" data-resolve-provider="${escapeHtml(pid)}" type="button">Owner: ${escapeHtml(pid.toUpperCase())}</button>`
            )
            .join("")}
        </div>
      </div>
    `
    )
    .join("");
}

function renderMobileQuickMenu(state: ManagerSnapshot): string {
  if (!mobileQuickMenuOpen) return "";
  const enabledProviders = state.providers.filter((p) => p.enabled && p.id !== "hark");
  return `
    <div id="mobile-quick-backdrop" class="mobile-quick-backdrop"></div>
    <div class="mobile-quick-menu" role="menu">
      <button class="mobile-quick-item" data-quick-action="create-group" type="button">${ICON_GROUP}<span>Start group chat</span></button>
      ${enabledProviders
        .map(
          (p) =>
            `<button class="mobile-quick-item" data-quick-add-provider="${escapeHtml(p.id)}" type="button">${renderProviderLogo(p, "mobile-quick-logo")}<span>Add ${escapeHtml(p.shortName)} account</span></button>`
        )
        .join("")}
      <button class="mobile-quick-item" data-quick-action="external" type="button">${ICON_USER_PLUS}<span>API / CLI members</span></button>
      <button class="mobile-quick-item" data-quick-action="sync" type="button">${ICON_SYNC}<span>Encrypted sync across devices</span></button>
    </div>
  `;
}

function renderMobileMessagesTab(
  state: ManagerSnapshot,
  filterTransitionDirection: 1 | -1 | null = null
): string {
  const conflictsHtml = renderConflictsHtml(state);
  const q = mobileMessagesQuery.trim().toLowerCase();
  const effectiveFilter = resolveEffectiveChatFilter(buildChatPlatformFilterPills(state));
  const providerMap = new Map(state.providers.map((p) => [p.id, p]));
  const directChatMap = new Map(
    (state.cueDirectChats ?? []).map((c) => [`${c.providerId ?? "cue"}:${c.accountUuid}`, c])
  );
  const hasGroupChatMessageOrder = mobileMessagesAccountOrder.some((key) => key.startsWith("group:"));

  type ImEntry = {
    sortMs: number;
    rank: number;
    html: string;
    orderKey?: string;
  };
  const entries: ImEntry[] = [];

  if (effectiveFilter === "all" || effectiveFilter === "group") {
    for (const g of state.groupChats) {
    const memberNames = g.members
      .map((m) => resolveMemberMeta(state, m).alias)
      .filter(Boolean)
      .join(" ");
    if (
      q &&
      !g.name.toLowerCase().includes(q) &&
      !memberNames.toLowerCase().includes(q)
    ) {
      continue;
    }
    const active = state.activeGroupId === g.id && viewMode === "groups";
    const hasNeedsAuth = groupHasNeedsAuth(g);
    const isStreaming = g.messages.some(
      (m) => m.status === "queued" || m.status === "sending" || m.status === "streaming"
    );
    const lastMsg = g.messages[g.messages.length - 1];
    const lastSenderName = lastMsg ? resolveGroupMessageSenderName(state, lastMsg) : "";
    const preview = lastMsg
      ? lastMsg.status === "needs_auth"
        ? `[Authorization needed] ${lastSenderName}`
        : lastMsg.role === "user"
          ? `Me: ${lastMsg.content}`
          : lastMsg.status === "queued"
            ? `${lastSenderName}: Waiting in queue…`
            : lastMsg.content
              ? `${lastSenderName}: ${lastMsg.content}`
              : lastMsg.media && lastMsg.media.length > 0
                ? `${lastSenderName}: [${lastMsg.media.length} attachment(s)]`
                : `${lastSenderName} is replying…`
      : `${g.members.length} members · Click to start a group chat`;
    const timeText = lastMsg ? formatShortTime(lastMsg.createdAtMs) : "";

    entries.push({
      sortMs: lastMsg?.createdAtMs ?? g.createdAtMs,
      rank: hasGroupChatMessageOrder ? 2 : lastMsg ? 0 : 1,
      orderKey: `group:${g.id}`,
      html: `
        <div class="im-chat-row im-group-chat-row wx-chat-row wx-mob-chat-row ${active ? "active" : ""}" data-mobile-message-order-item="group:${escapeHtml(g.id)}" data-select-group-id="${escapeHtml(g.id)}">
          <div class="wx-chat-avatar wx-group-avatar-wrap">
            ${renderGroupAvatarGrid(state, g)}
            ${hasNeedsAuth ? `<span class="wx-presence-dot offline" title="Some members need to sign in again">!</span>` : ""}
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(g.name)}</span>
              <span class="wx-brand-tag group">Group (${g.members.length})</span>
              ${isStreaming ? `<span class="loading-status-badge">Replying…</span>` : ""}
              ${timeText ? `<span class="wx-chat-time">${escapeHtml(timeText)}</span>` : ""}
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview ${hasNeedsAuth ? "warn" : ""}">${escapeHtml(preview)}</span>
            </div>
          </div>
        </div>
      `,
    });
  }
  }

  for (const acc of state.accounts) {
    if (effectiveFilter !== "all" && effectiveFilter !== acc.providerId) continue;
    const prov = providerMap.get(acc.providerId);
    if (!prov || !prov.enabled || acc.providerId === "hark" || isContactsOnlyProvider(acc.providerId)) continue;
    if (
      q &&
      !acc.alias.toLowerCase().includes(q) &&
      !prov.name.toLowerCase().includes(q) &&
      !prov.shortName.toLowerCase().includes(q) &&
      !(acc.quotaText ?? "").toLowerCase().includes(q)
    ) {
      continue;
    }
    const directChat = directChatMap.get(`${acc.providerId}:${acc.uuid}`);
    const lastMsg = directChat?.messages[directChat.messages.length - 1];
    const active = viewMode === "provider" && isSameKey(state.activeAccount, acc);
    const switching = isSameKey(effectiveSwitchingKey(state), acc);
    const lightweight = usesNativeDirectStage(acc);
    const presence = resolveAccountPresence(state, acc);
    const quotaState = resolveQuotaState(acc);
    const pageError = findAccountPageError(state, acc);
    const isAlertSub = presence.state === "offline" || presence.state === "limited";
    const sidebarQuota = buildSidebarQuotaSummary(acc, presence, quotaState);
    const pct =
      presence.state === "limited"
        ? 100
        : typeof acc.quotaPercent === "number"
          ? Math.max(0, Math.min(100, acc.quotaPercent))
          : null;
    const quotaClass = presence.state === "limited" ? "limited" : quotaState.status;

    let preview = lightweight ? "⚡ Lightweight native chat" : "Isolated web session";
    if (presence.state === "offline") {
      preview = pageError || "Session expired; sign in again";
    } else if (presence.state === "limited") {
      preview = `Limit reached${presence.resetText ? ` · ${presence.resetText}` : ""}`;
    } else if (lastMsg) {
      preview =
        lastMsg.role === "user"
          ? `Me: ${lastMsg.content}`
          : lastMsg.content.trim() ||
            (lastMsg.media && lastMsg.media.length > 0
              ? `[${lastMsg.media.length} attachment(s)]`
              : lastMsg.status === "error"
                ? `[Failed] ${lastMsg.error ?? "Send failed"}`
                : "Replying…");
    } else if (!sidebarQuota && acc.quotaText) {
      preview = acc.quotaText;
    } else if (sidebarQuota) {
      preview = lightweight ? t("Click to start chatting") : t("Open conversation");
    }

    const timeText = lastMsg ? formatShortTime(lastMsg.createdAtMs) : "";
    const unread = getUnreadCount(unreadKeyForAccount(acc.providerId, acc.uuid));

    entries.push({
      sortMs: lastMsg?.createdAtMs ?? acc.createdAtMs,
      rank: mobileMessagesAccountOrder.length > 0 ? 2 : lastMsg ? 0 : 2,
      orderKey: `${acc.providerId}:${acc.uuid}`,
      html: `
        <div class="wx-chat-row wx-mob-chat-row ${active ? "active" : ""} ${switching ? "switching" : ""} ${presence.state === "limited" ? "is-limited" : ""}" data-provider-id="${escapeHtml(acc.providerId)}" data-switch-uuid="${escapeHtml(acc.uuid)}" data-mobile-message-order-item="${escapeHtml(`${acc.providerId}:${acc.uuid}`)}">
          <div class="wx-chat-avatar ${isAlertSub ? "warn" : ""}">
            ${(() => {
              const av = resolveAccountAvatarUrl(acc);
              return av ? `<img src="${escapeHtml(av)}" alt="" class="wx-avatar-img" draggable="false" />` : `<span>${escapeHtml(computeAvatarText(acc))}</span>`;
            })()}
            <span class="wx-micro-badge">${renderProviderLogo(prov, "wx-micro-logo")}</span>
            ${unread > 0 ? renderUnreadBadgeHtml(unread) : renderPresencePip(presence)}
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(acc.alias)}</span>
              <span class="wx-brand-tag ${lightweight ? "proto" : "web"}">${escapeHtml(prov.shortName)}${lightweight ? " ⚡ Protocol" : " · Web"}</span>
              ${timeText ? `<span class="wx-chat-time">${escapeHtml(timeText)}</span>` : ""}
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview ${presence.state === "limited" ? "limited" : isAlertSub ? "warn" : ""}">${escapeHtml(preview)}</span>
              ${
                pct !== null
                  ? `<span class="wx-mini-quota ${quotaClass}" title="${presence.state === "limited" ? "Limit reached" : `Quota remaining ${pct}%`}"><i style="width:${pct}%"></i></span>`
                  : ""
              }
            </div>
            ${renderSidebarQuotaStrip(acc, sidebarQuota)}
          </div>
        </div>
      `,
    });
  }

  for (const ext of state.externalAgents ?? []) {
    if (effectiveFilter !== "all" && effectiveFilter !== "external") continue;
    const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
    if (
      q &&
      !ext.name.toLowerCase().includes(q) &&
      !(ext.model ?? "").toLowerCase().includes(q) &&
      !(ext.command ?? "").toLowerCase().includes(q)
    ) {
      continue;
    }
    const directChat = directChatMap.get(`${pid}:${ext.id}`);
    const lastMsg = directChat?.messages[directChat.messages.length - 1];
    const orderKey = `external:${pid}:${ext.id}`;
    const preview = lastMsg
      ? lastMsg.role === "user"
        ? `Me: ${lastMsg.content}`
        : lastMsg.content.trim() ||
          (lastMsg.status === "error" ? `[Failed] ${lastMsg.error ?? "Send failed"}` : "Replying…")
      : ext.kind === "openai_api"
        ? ext.model || ext.baseUrl || "OpenAI API"
        : `${ext.command} ${ext.args.join(" ")}`.trim() || "Local CLI";
    const timeText = lastMsg ? formatShortTime(lastMsg.createdAtMs) : "";

    entries.push({
      sortMs: lastMsg?.createdAtMs ?? ext.createdAtMs,
      rank: mobileMessagesAccountOrder.length > 0 ? 2 : lastMsg ? 0 : 3,
      orderKey,
      html: `
        <div class="wx-chat-row wx-mob-chat-row" data-mobile-ext-chat-id="${escapeHtml(ext.id)}" data-mobile-message-order-item="${escapeHtml(orderKey)}">
          <div class="wx-chat-avatar wx-ext-avatar">
            <span>${escapeHtml(Array.from(ext.name.trim())[0] || "A")}</span>
          </div>
          <div class="wx-chat-body">
            <div class="wx-chat-top">
              <span class="wx-chat-name">${escapeHtml(ext.name)}</span>
              <span class="wx-brand-tag ext">${ext.kind === "openai_api" ? "API" : "CLI"}</span>
              ${timeText ? `<span class="wx-chat-time">${escapeHtml(timeText)}</span>` : ""}
            </div>
            <div class="wx-chat-sub">
              <span class="wx-chat-preview">${escapeHtml(preview)}</span>
            </div>
          </div>
        </div>
      `,
    });
  }

  const messageOrder = new Map(mobileMessagesAccountOrder.map((key, index) => [key, index]));
  entries.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.orderKey && b.orderKey) {
      const aOrder = messageOrder.get(a.orderKey);
      const bOrder = messageOrder.get(b.orderKey);
      if (aOrder !== undefined || bOrder !== undefined) {
        return (aOrder ?? Number.MAX_SAFE_INTEGER) - (bOrder ?? Number.MAX_SAFE_INTEGER);
      }
    }
    if (a.rank === 0) return b.sortMs - a.sortMs;
    return 0;
  });

  const mobSearchHits = q
    ? searchAllMessages(state, mobileMessagesQuery).filter((h) =>
        matchesChatFilterForHit(h, effectiveFilter)
      )
    : [];
  const mobHitsHtml =
    mobSearchHits.length > 0
      ? `
        <div class="wx-search-hits-section">
          <div class="wx-search-hits-title">Matching messages (${mobSearchHits.length})</div>
          ${mobSearchHits
            .map((h) => {
              const attrs =
                h.kind === "group"
                  ? `data-jump-hit-group="${escapeHtml(h.groupId!)}" data-jump-msg-id="${escapeHtml(h.msgId)}"`
                  : `data-jump-hit-provider="${escapeHtml(h.providerId!)}" data-jump-hit-uuid="${escapeHtml(h.accountUuid!)}" data-jump-hit-topic="${escapeHtml(h.topicId ?? "")}" data-jump-msg-id="${escapeHtml(h.msgId)}"`;
              return `
                <button class="wx-search-hit-row" ${attrs} type="button">
                  <div class="wx-search-hit-top">
                    <span class="wx-search-hit-name">${escapeHtml(h.title)}</span>
                    <span class="wx-brand-tag">${escapeHtml(h.badge)}</span>
                    <span class="wx-chat-time">${escapeHtml(formatShortTime(h.createdAtMs))}</span>
                  </div>
                  <div class="wx-search-hit-snippet">${escapeHtml(h.snippet)}</div>
                </button>
              `;
            })
            .join("")}
        </div>
      `
      : "";

  const bodyHtml =
    entries.length === 0 && mobSearchHits.length === 0
      ? effectiveFilter !== "all"
        ? (() => {
            return `
        <div class="empty-list">
          <div class="empty-icon-circle">${ICON_GROUP}</div>
          <div>No conversations match this filter</div>
          <div>${q ? "Choose All or try another search" : "View all conversations below"}</div>
          <div class="im-empty-actions">
            <button class="btn primary" data-chat-filter="all" type="button">View all conversations</button>
          </div>
        </div>
      `;
          })()
        : `
        <div class="empty-list">
          <div class="empty-icon-circle">${ICON_GROUP}</div>
          <div>${q ? "No matching chats or accounts found" : "No chats or accounts yet"}</div>
          <div>${q ? "Try a different search term" : "Click + to add an AI account or start a group chat"}</div>
          <div class="im-empty-actions">
            <button id="mobile-goto-contacts-btn" class="btn" type="button">Go to Contacts</button>
            <button id="create-group-btn" class="btn primary" type="button">+ Start group chat</button>
          </div>
        </div>
      `
      : `<div class="im-chat-list wx-mob-chat-list${state.groupChats.length > 0 ? " has-group-cards" : ""}">${entries.map((e) => e.html).join("")}${mobHitsHtml}</div>`;

  return `
    <div class="mobile-im-header wx-mob-header">
      <div class="mobile-im-title">Messages</div>
      <div class="mobile-im-header-actions">
        <button id="mobile-quick-menu-btn" class="ghost-icon-btn mobile-plus-btn" type="button" title="Quick menu" aria-label="Quick menu">${ICON_PLUS}</button>
      </div>
      ${renderMobileQuickMenu(state)}
    </div>
    <div class="mobile-search-bar wx-mob-search-bar">
      <span class="mobile-search-icon">${ICON_SEARCH}</span>
      <input id="mobile-messages-search" class="mobile-search-input" type="search" placeholder="Search chats, accounts, or groups" value="${escapeHtml(mobileMessagesQuery)}" />
      ${mobileMessagesQuery ? `<button id="mobile-messages-search-clear" class="mini-link-btn" type="button">Clear</button>` : ""}
    </div>
    ${renderChatPlatformFilterBar(state, "mobile")}
    ${conflictsHtml}
    <div class="mobile-im-scroll${filterTransitionDirection ? ` mobile-tab-page-enter mobile-tab-page-enter-${filterTransitionDirection > 0 ? "forward" : "backward"}` : ""}">${bodyHtml}</div>
  `;
}

function renderMobileContactsTab(state: ManagerSnapshot): string {
  const conflictsHtml = renderConflictsHtml(state);
  const query = mobileContactQuery.trim().toLowerCase();
  const forceExpand = query.length > 0;
  const enabledProviders = state.providers.filter((p) => p.enabled && p.id !== "hark");

  const filteredGroups = query
    ? state.groupChats.filter((g) => g.name.toLowerCase().includes(query))
    : state.groupChats;
  const groupsCollapsed = !forceExpand && mobileCollapsedGroups.has("groups");
  const groupsHtml = `
    <div class="qq-section" data-mobile-contact-section="groups">
      <div class="qq-section-head" data-toggle-qq-group="groups" aria-expanded="${!groupsCollapsed}">
        <span class="qq-chevron ${groupsCollapsed ? "collapsed" : ""}">▾</span>
        <span class="qq-section-icon">${ICON_GROUP}</span>
        <span class="qq-section-title">My group chats</span>
        <span class="qq-section-count">${filteredGroups.length}</span>
        <button id="create-group-btn" class="qq-head-add-btn" type="button" title="Create group chat" aria-label="Create group chat">${ICON_PLUS}</button>
      </div>
      <div class="qq-section-body ${groupsCollapsed ? "is-collapsed" : ""}">
        <div class="qq-section-inner">
          ${
                filteredGroups.length === 0
                  ? `<div class="qq-empty-hint">${query ? "No matching group chats" : "No group chats yet. Click + to create one"}</div>`
                  : filteredGroups
                      .map((g) => {
                        const active = state.activeGroupId === g.id;
                        const hasNeedsAuth = groupHasNeedsAuth(g);
                        const avatarStack = g.members
                          .slice(0, 3)
                          .map((m) => {
                            const meta = resolveMemberMeta(state, m);
                            return renderMemberAvatarNode(
                              state,
                              meta.acc,
                              meta.alias || "Member",
                              "group-mini-avatar",
                              meta.ext?.kind
                            );
                          })
                          .join("");
                        return `
                          <div class="group-row qq-group-item ${active ? "active" : ""}" data-select-group-id="${escapeHtml(g.id)}">
                            <div class="group-avatar-stack">
                              ${avatarStack || `<div class="avatar custom group-mini-avatar">Group</div>`}
                            </div>
                            <div class="group-row-meta">
                              <div class="group-row-top">
                                <span class="account-alias">${escapeHtml(g.name)}</span>
                                <span class="group-count-pill">${g.members.length} members</span>
                                ${hasNeedsAuth ? `<span class="quota-warning-badge low">Authorization needed</span>` : ""}
                              </div>
                            </div>
                            <div class="row-ops">
                              <button class="action-icon-btn" data-edit-group-id="${escapeHtml(g.id)}" title="Edit group members and name" type="button">${ICON_EDIT}</button>
                              <button class="action-icon-btn danger" data-delete-group-id="${escapeHtml(g.id)}" title="Delete group chat" type="button">${ICON_TRASH}</button>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
          }
        </div>
      </div>
    </div>
  `;

  const providerSectionItems = enabledProviders
    .map((p) => {
      const groupKey = `provider:${p.id}`;
      const allProviderAccs = state.accounts.filter((a) => a.providerId === p.id);
      const filteredAccs = query
        ? allProviderAccs.filter(
            (a) =>
              a.alias.toLowerCase().includes(query) ||
              (a.quotaText ?? "").toLowerCase().includes(query)
          )
        : allProviderAccs;
      if (query && filteredAccs.length === 0) return null;
      const collapsed = !forceExpand && mobileCollapsedGroups.has(groupKey);
      const authedCount = allProviderAccs.filter((a) => a.authState === "authenticated").length;
      const countText =
        allProviderAccs.length > 0 ? `${authedCount}/${allProviderAccs.length}` : "0";
      return {
        key: groupKey,
        html: `
        <div class="qq-section" data-provider-section="${escapeHtml(p.id)}" data-mobile-contact-section="${escapeHtml(groupKey)}">
          <div class="qq-section-head" data-toggle-qq-group="${escapeHtml(groupKey)}" aria-expanded="${!collapsed}">
            <span class="qq-chevron ${collapsed ? "collapsed" : ""}">▾</span>
            <span class="qq-section-logo">${renderProviderLogo(p, "qq-logo-img")}</span>
            <span class="qq-section-title">${escapeHtml(p.name)}</span>
            <span class="qq-section-count">${countText}</span>
            <button class="qq-head-add-btn" data-quick-add-provider="${escapeHtml(p.id)}" type="button" title="Add ${escapeHtml(p.shortName)} account" aria-label="Add account">${ICON_PLUS}</button>
          </div>
          <div class="qq-section-body ${collapsed ? "is-collapsed" : ""}">
            <div class="qq-section-inner">
              ${
                    filteredAccs.length === 0
                      ? `<div class="qq-empty-hint">No accounts yet. Click + to add one</div>`
                      : filteredAccs
                          .map((acc, idx) =>
                            renderAccountRowHtml(
                              state,
                              acc,
                              idx,
                              filteredAccs.length,
                              true,
                              false,
                              false,
                              false
                            )
                          )
                          .join("")
              }
            </div>
          </div>
        </div>
      `,
      };
    })
    .filter((section): section is { key: string; html: string } => section !== null);

  const extAgents = state.externalAgents ?? [];
  const filteredExts = query
    ? extAgents.filter(
        (e) =>
          e.name.toLowerCase().includes(query) ||
          (e.model ?? "").toLowerCase().includes(query)
      )
    : extAgents;
  const extCollapsed = !forceExpand && mobileCollapsedGroups.has("external");
  const extSectionHtml =
    query && filteredExts.length === 0
      ? null
      : {
          key: "external",
          html: `
        <div class="qq-section" data-mobile-contact-section="external">
          <div class="qq-section-head" data-toggle-qq-group="external" aria-expanded="${!extCollapsed}">
            <span class="qq-chevron ${extCollapsed ? "collapsed" : ""}">▾</span>
            <span class="qq-section-icon">${ICON_USER_PLUS}</span>
            <span class="qq-section-title">API / CLI members</span>
            <span class="qq-section-count">${filteredExts.length}</span>
            <button id="manage-external-agents-btn" class="qq-head-manage-btn" type="button">Manage</button>
          </div>
          <div class="qq-section-body ${extCollapsed ? "is-collapsed" : ""}">
            <div class="qq-section-inner">
              ${
                    filteredExts.length === 0
                      ? `<div class="qq-empty-hint">No external members. Click Manage to add an OpenAI API member</div>`
                      : filteredExts
                          .map(
                            (ext) => `
                            <div class="im-chat-row qq-ext-item" data-mobile-ext-chat-id="${escapeHtml(ext.id)}">
                              <div class="avatar-wrap">${renderMemberAvatarNode(state, undefined, ext.name, "", ext.kind)}</div>
                              <div class="im-chat-main">
                                <div class="im-chat-top">
                                  <span class="im-chat-name">${escapeHtml(ext.name)}</span>
                                  <span class="group-count-pill">${ext.kind === "openai_api" ? "API" : "CLI"}</span>
                                </div>
                                <div class="im-chat-preview">${escapeHtml(ext.kind === "openai_api" ? `${ext.model} · ${ext.baseUrl}` : `${ext.command} ${ext.args.join(" ")}`.trim())}</div>
                              </div>
                            </div>
                          `
                          )
                          .join("")
              }
            </div>
          </div>
        </div>
      `,
        };

  const sectionItems = [
    { key: "groups", html: groupsHtml },
    ...providerSectionItems,
    ...(extSectionHtml ? [extSectionHtml] : []),
  ];
  const defaultSectionOrder = new Map(sectionItems.map((section, index) => [section.key, index]));
  const savedSectionOrder = new Map(mobileContactSectionOrder.map((key, index) => [key, index]));
  sectionItems.sort((a, b) => {
    const aSaved = savedSectionOrder.get(a.key);
    const bSaved = savedSectionOrder.get(b.key);
    if (aSaved !== undefined || bSaved !== undefined) {
      if (aSaved === undefined) return 1;
      if (bSaved === undefined) return -1;
      return aSaved - bSaved;
    }
    return (defaultSectionOrder.get(a.key) ?? 0) - (defaultSectionOrder.get(b.key) ?? 0);
  });
  const contactSectionsHtml = sectionItems.map((section) => section.html).join("");

  return `
    <div class="mobile-im-header wx-mob-header">
      <div class="mobile-im-title">Contacts</div>
      <div class="mobile-im-header-actions">
        <button id="mobile-quick-menu-btn" class="ghost-icon-btn mobile-plus-btn" type="button" title="Quick menu" aria-label="Quick menu">${ICON_PLUS}</button>
      </div>
      ${renderMobileQuickMenu(state)}
    </div>
    <div class="mobile-search-bar wx-mob-search-bar">
      <span class="mobile-search-icon">${ICON_SEARCH}</span>
      <input id="mobile-contact-search" class="mobile-search-input" type="search" placeholder="Search accounts or group chats…" value="${escapeHtml(mobileContactQuery)}" />
      ${mobileContactQuery ? `<button id="mobile-contact-search-clear" class="mini-link-btn" type="button">Clear</button>` : ""}
    </div>
    ${conflictsHtml}
    <div class="mobile-im-scroll">
      <div class="qq-group-list">
        ${contactSectionsHtml}
      </div>
    </div>
  `;
}

function renderMobileMeTab(state: ManagerSnapshot): string {
  const hasUpdate = Boolean(updateState.result?.hasUpdate);
  const supportsPool = supportsAccountProxy(state.platform);
  const poolCount = (state.proxyPools ?? []).length;
  const extCount = (state.externalAgents ?? []).length;

  return `
    <div class="mobile-im-header wx-mob-header">
      <div class="mobile-im-title">Me</div>
    </div>
    <div class="mobile-im-scroll">
      <div class="me-scroll-content">
        <div class="me-profile-card">
          <img src="/logos/quick-switch.svg" alt="Account Manager" class="me-profile-logo" draggable="false" />
          <div class="me-profile-meta">
            <div class="me-profile-name">Account Manager</div>
            <div class="me-profile-sub">${state.accounts.length} accounts · ${state.groupChats.length} group chats · ${extCount} API/CLI</div>
          </div>
        </div>

        <div class="me-group-card">
        <div class="me-section-title">Accounts & collaboration</div>
        <div class="me-section">
          <button id="open-dashboard-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_DASHBOARD}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Quota and sign-in dashboard</span>
              <span class="me-cell-sub">Remaining quota, cookie validity, and one-tap switching</span>
            </span>
            ${collectDashboardAlertItems(state).length > 0 ? `<span class="me-update-badge">${collectDashboardAlertItems(state).length} alerts</span>` : ""}
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="open-custom-provider-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_PLUS}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Custom isolated sites</span>
              <span class="me-cell-sub">Add ChatGPT, Claude, Gemini, or any AI website</span>
            </span>
            <span class="me-cell-val">${(state.customProviders ?? []).length}</span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="open-prompt-templates-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_TEMPLATE}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Prompt shortcut templates</span>
              <span class="me-cell-sub">Type / in a chat to quickly insert a saved prompt</span>
            </span>
            <span class="me-cell-val">${(state.promptTemplates ?? []).length}</span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="sync-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_SYNC}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Encrypted sync across devices</span>
              <span class="me-cell-sub">LAN / WebDAV / file import and export</span>
            </span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="manage-external-agents-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_USER_PLUS}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">External API / CLI members</span>
              <span class="me-cell-sub">Manage OpenAI-compatible API members</span>
            </span>
            <span class="me-cell-val">${extCount}</span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="create-group-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_GROUP}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Start a multi-account group chat</span>
              <span class="me-cell-sub">Parallel models / reviews / A2A relay</span>
            </span>
            <span class="me-cell-arrow">›</span>
          </button>
          ${
            supportsPool
              ? `
                <button id="proxy-pool-btn" class="me-cell" type="button">
                  <span class="me-cell-icon">${ICON_PROXY_STATUS}</span>
                  <span class="me-cell-main">
                    <span class="me-cell-label">Manage proxy pools</span>
                    <span class="me-cell-sub">Assign proxy pools to protocol requests and accounts</span>
                  </span>
                  <span class="me-cell-val">${poolCount}</span>
                  <span class="me-cell-arrow">›</span>
                </button>
              `
              : ""
          }
        </div>

        </div>
        <div class="me-group-card">
        <div class="me-section-title">Preferences & system</div>
        <div class="me-section">
          <button id="settings-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_SETTINGS}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Settings</span>
              <span class="me-cell-sub">${supportsPool ? "Auto-approve · Direct protocol · Proxy pool" : "Auto-approve · Direct protocol"}</span>
            </span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="theme-toggle-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${themeIcon(themeMode)}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Appearance</span>
            </span>
            <span class="me-cell-val">${themeLabel(themeMode)}</span>
            <span class="me-cell-arrow">›</span>
          </button>
          <button id="check-update-btn" class="me-cell" type="button">
            <span class="me-cell-icon">${ICON_UPDATE}</span>
            <span class="me-cell-main">
              <span class="me-cell-label">Check for updates</span>
            </span>
            ${hasUpdate ? `<span class="me-update-badge">v${escapeHtml(updateState.result!.latestVersion)}</span>` : ""}
            <span class="me-cell-arrow">›</span>
          </button>
        </div>
        </div>
      </div>
    </div>
  `;
}

function renderMobileAppearancePage(): string {
  const themeOptions = appearanceThemeMenuOpen
    ? `
      <div class="appearance-theme-menu" role="group" aria-label="Theme mode">
        ${(["system", "light", "dark"] as ThemeMode[]).map((mode) => `
          <button class="appearance-theme-option ${themeMode === mode ? "selected" : ""}" data-theme-mode="${mode}" type="button" aria-pressed="${themeMode === mode}">
            <span>${themeLabel(mode)}</span>
            ${themeMode === mode ? `<span class="appearance-option-check" aria-hidden="true">✓</span>` : ""}
          </button>
        `).join("")}
      </div>
    `
    : "";
  return `
    <div class="appearance-page">
      <header class="mobile-im-header wx-mob-header appearance-header">
        <button id="appearance-back-btn" class="appearance-back-btn" type="button" aria-label="Back">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
        </button>
        <div class="appearance-header-title">Appearance</div>
      </header>
      <main class="mobile-im-scroll appearance-scroll">
        <div class="appearance-content">
          <div class="appearance-eyebrow">Theme</div>
          <div class="appearance-settings">
            <button id="appearance-theme-select" class="appearance-setting-row" type="button" aria-expanded="${appearanceThemeMenuOpen}">
              <span class="appearance-setting-icon">${ICON_THEME_SYSTEM}</span>
              <span class="appearance-setting-copy">
                <span class="appearance-setting-title">Theme</span>
                <span class="appearance-setting-description">${themeLabel(themeMode)}</span>
              </span>
              <span class="appearance-setting-chevron" aria-hidden="true">›</span>
            </button>
            ${themeOptions}
            <div class="appearance-setting-row appearance-black-row">
              <span class="appearance-setting-icon">${ICON_THEME_DARK}</span>
              <span class="appearance-setting-copy">
                <span class="appearance-setting-title">Black</span>
                <span class="appearance-setting-description">Uses less power on AMOLED screens</span>
              </span>
              <button id="appearance-black-toggle" class="appearance-switch ${amoledBlack ? "is-on" : ""}" type="button" role="switch" aria-label="Black AMOLED theme" aria-checked="${amoledBlack}">
                <span class="appearance-switch-thumb"></span>
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  `;
}

function renderMiddleContent(state: ManagerSnapshot, provider: ProviderInfo): string {
  const providerAccounts = state.accounts.filter((a) => a.providerId === provider.id);
  const isMobile = isMobilePlatform(state.platform);
  const supportsProxy = supportsAccountProxy(state.platform);
  const supportsCookieCopy = supportsProxy || isMobile;
  const canReorder = providerAccounts.length > 1 && state.conflicts.length === 0;

  const noticeHtml = renderNoticeBarHtml(state);
  const conflictsHtml = renderConflictsHtml(state);

  const hasUpdate = Boolean(updateState.result?.hasUpdate);
  const mobileSyncBtn = isMobile
    ? `<button id="sync-btn" class="ghost-icon-btn" type="button" title="Encrypted sync across devices">${ICON_SYNC}</button>`
    : "";
  const mobileThemeBtn = isMobile
    ? `<button id="theme-toggle-btn" class="ghost-icon-btn" type="button" title="Theme: ${themeLabel(themeMode)} (click to switch)">${themeIcon(themeMode)}</button>`
    : "";
  const mobileSettingsBtn = isMobile
    ? `<button id="settings-btn" class="ghost-icon-btn" type="button" title="Settings">${ICON_SETTINGS}</button>`
    : "";
  const mobileUpdateBtn = isMobile
    ? `<button id="check-update-btn" class="ghost-icon-btn update-trigger-btn ${hasUpdate ? "has-update" : ""}" type="button" title="${hasUpdate ? `New version v${escapeHtml(updateState.result!.latestVersion)}` : "Check for updates"}">${ICON_UPDATE}${hasUpdate ? `<span class="update-dot"></span>` : ""}</button>`
    : "";

  const poolCount = (state.proxyPools ?? []).length;
  const headerBtnHtml = provider.enabled
    ? `
      ${mobileSyncBtn}
      ${mobileThemeBtn}
      ${mobileSettingsBtn}
      ${mobileUpdateBtn}
      ${!isMobile ? `<button id="sync-all-btn" class="ghost-icon-btn" type="button" title="Refresh quotas for ready accounts">${ICON_REFRESH}</button>` : ""}
      <button id="open-site-btn" class="ghost-icon-btn" type="button" title="Open ${escapeHtml(provider.shortName)} website in browser">${ICON_EXTERNAL}</button>
      <button id="add-account-btn" class="icon-btn primary" type="button">+ Add</button>
    `
    : `${mobileSyncBtn}${mobileThemeBtn}${mobileSettingsBtn}${mobileUpdateBtn}<button id="open-site-btn" class="icon-btn primary" type="button">Open website ${ICON_EXTERNAL}</button>`;

  const showSmartTools = provider.enabled && providerAccounts.length >= 2 && state.conflicts.length === 0;
  const showPoolTool = provider.enabled && supportsProxy && state.conflicts.length === 0;
  const listToolbarHtml =
    showSmartTools || showPoolTool
      ? `
        <div class="list-toolbar">
          ${
            showSmartTools
              ? `
            <button id="smart-switch-btn" class="toolbar-chip" type="button" title="Switch to the account with the most available quota">
              ${ICON_BOLT}<span>Most quota</span>
            </button>
            <button id="sort-quota-btn" class="toolbar-chip" type="button" title="Sort by available quota, highest first">
              ${ICON_SORT}<span>By quota</span>
            </button>
          `
              : ""
          }
          ${
            showPoolTool
              ? `<button id="proxy-pool-btn" class="toolbar-chip" type="button" title="Configure a proxy pool for multiple accounts"><span>Proxy pool${poolCount > 0 ? ` (${poolCount})` : ""}</span></button>`
              : ""
          }
        </div>
      `
      : "";

  let listBody = "";
  if (!provider.enabled) {
    listBody = `
      <div class="empty-list">
        <div class="empty-icon-circle">${renderProviderLogo(provider)}</div>
        <div><strong>${escapeHtml(provider.name)}</strong> Embedded sessions are not available yet</div>
        <div>Available after verifying the official web sign-in flow and embedding terms. Click the top-right button to visit the website.</div>
      </div>
    `;
  } else if (providerAccounts.length === 0) {
    listBody = `
      <div class="empty-list">
        <div class="empty-icon-circle">${ICON_USER_PLUS}</div>
        <div>No ${escapeHtml(provider.shortName)} accounts yet</div>
        <div>Click + at the top right to create an isolated sign-in session</div>
      </div>
    `;
  } else {
    listBody = providerAccounts
      .map((acc, idx) =>
        renderAccountRowHtml(
          state,
          acc,
          idx,
          providerAccounts.length,
          isMobile,
          canReorder,
          supportsProxy,
          supportsCookieCopy
        )
      )
      .join("");
  }

  return `
    <div class="column-header">
      <div class="provider-title-wrap">
        <span class="provider-title">${escapeHtml(provider.name)}</span>
        ${
          !provider.enabled
            ? `<span class="status-pill">${escapeHtml(provider.statusText)}</span>`
            : providerAccounts.length > 0
              ? `<span class="count-badge">${providerAccounts.length}</span>`
              : ""
        }
      </div>
      <div class="header-actions">${headerBtnHtml}</div>
    </div>
    ${listToolbarHtml}
    ${noticeHtml}
    ${conflictsHtml}
    <div class="account-list">${listBody}</div>
    ${renderDownloadToast()}
    ${renderModal(state, provider)}
  `;
}

function renderDownloadToast(): string {
  if (!downloadToast) return "";
  const isStarted = downloadToast.status === "started";
  const isDone = downloadToast.status === "completed";
  const isFail = downloadToast.status === "failed";
  const label = isStarted
    ? `Downloading: ${downloadToast.filename}`
    : isDone
      ? `Download complete: ${downloadToast.filename}`
      : `Download failed: ${downloadToast.filename}${downloadToast.error ? ` (${downloadToast.error})` : ""}`;
  return `
    <div id="download-toast" class="download-toast ${isFail ? "error" : isDone ? "success" : ""}" role="status" aria-live="polite">
      <span class="download-toast-text" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
      ${isDone ? `<button id="download-reveal-btn" class="download-toast-action" data-download-id="${downloadToast.id}" type="button">Show in folder</button>` : ""}
      <button id="download-close-btn" class="download-toast-close" type="button" aria-label="Close download notification">✕</button>
    </div>
  `;
}

function usesNativeDirectStage(acc: AccountRecord | undefined): boolean {
  if (!acc) return false;
  if (acc.authState !== "authenticated") return false;
  return (
    acc.providerId === "cue" ||
    acc.providerId === "dot" ||
    (acc.providerId === "muse" && Boolean(acc.lightweightChat))
  );
}

type DirectShellConfig = {
  providerId: ProviderId;
  uuid: string;
  displayName: string;
  avatarHtml: string;
  badgeHtml: string;
  subHtml: string;
  presenceDotHtml?: string;
  modeSegHtml?: string;
  quotaPillHtml?: string;
  limitBannerHtml?: string;
  cueAgentBarHtml?: string;
  extraHeaderActionsHtml: string;
  drawerHtml?: string;
  emptyTitle: string;
  emptyDesc: string;
  isModal: boolean;
  canSwitchWebView: boolean;
  logoutBtnHtml?: string;
};

async function copyTextWithFlash(text: string, btn: HTMLElement | null, doneLabel = "Copied"): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = doneLabel;
      setTimeout(() => {
        if (btn.isConnected && prev !== null) {
          btn.textContent = prev;
        }
      }, 1200);
    }
  } catch {
    // ignore clipboard failures in restricted views
  }
}

function formatConversationMarkdown(title: string, messages: GroupChatMessage[]): string {
  const exportedAt = new Date().toLocaleString("en-GB");
  const lines: string[] = [`# ${title}`, "", `> Exported: ${exportedAt}`, ""];
  for (const m of messages) {
    const timeStr = new Date(m.createdAtMs).toLocaleString("en-GB");
    const who = m.role === "user" ? "Me" : m.senderName || "Assistant";
    lines.push(`### ${who} (${timeStr})`, "");
    if (m.content.trim()) {
      lines.push(m.content.trim(), "");
    }
    if ((m.media ?? []).length > 0) {
      for (const att of m.media ?? []) {
        lines.push(`- Attachment: ${att.name || att.kind} (${att.url})`);
      }
      lines.push("");
    }
    if (m.error) {
      lines.push(`> Status: ${m.error}`, "");
    }
    lines.push("---", "");
  }
  return lines.join("\n");
}

async function exportConversationMarkdown(
  filename: string,
  title: string,
  messages: GroupChatMessage[],
  onStatus?: (msg: string) => void
): Promise<void> {
  if (messages.length === 0) return;
  const content = formatConversationMarkdown(title, messages);
  try {
    const res = await invoke<{
      filename: string;
      savedPath: string | null;
      downloadId: number | null;
    }>("export_chat_markdown", { filename, content });
    if (res.savedPath) {
      if (snapshot) {
        snapshot.notice = `Exported to: ${res.savedPath}`;
        rerenderPreservingScroll();
      }
      return;
    }
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename || filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    await navigator.clipboard.writeText(content).catch(() => {});
    if (snapshot) {
      snapshot.notice = "Markdown exported and copied to clipboard";
      rerenderPreservingScroll();
    }
  } catch (err) {
    onStatus?.(String(err));
  }
}

let cueRoleComposerOpen = false;
let cueRoleNameDraft = "";
let cueRoleSessionDraft = "";
let cueRolePromptDraft = "";

function renderDirectChatShell(state: ManagerSnapshot, cfg: DirectShellConfig): string {
  const directChat: CueDirectChatRecord | undefined = (state.cueDirectChats ?? []).find(
    (c) => (c.providerId ?? "cue") === cfg.providerId && c.accountUuid === cfg.uuid
  );
  const allMessages = directChat?.messages ?? [];
  const q = directSearchQuery.trim().toLowerCase();
  const messages = q
    ? allMessages.filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          (m.senderName ?? "").toLowerCase().includes(q)
      )
    : allMessages;
  const draftKey = `${cfg.providerId}:${cfg.uuid}`;
  const draftVal = cueDirectDrafts[draftKey] ?? "";
  const attached = directAttachedFiles[draftKey] ?? [];
  const supportsBinaryUpload = cfg.providerId === "muse";
  const hasBusyMsg = allMessages.some(
    (m) => m.status === "sending" || m.status === "streaming" || m.status === "queued"
  );

  const isMobile = isMobilePlatform(state.platform);
  let prevDirectMsgMs: number | null = null;
  const msgsHtml =
    allMessages.length === 0
      ? `
        <div class="group-empty-chat">
          <div class="group-empty-title">${escapeHtml(cfg.emptyTitle)}</div>
          <div class="group-empty-desc">${escapeHtml(cfg.emptyDesc)}</div>
        </div>
      `
      : messages.length === 0
        ? `
          <div class="group-empty-chat">
            <div class="group-empty-title">No matching messages</div>
            <div class="group-empty-desc">No results for “${escapeHtml(directSearchQuery)}”.</div>
          </div>
        `
        : messages
            .map((msg) => {
              const showTimeDivider = shouldShowChatTimeDivider(prevDirectMsgMs, msg.createdAtMs);
              prevDirectMsgMs = msg.createdAtMs;
              const timeDividerHtml = showTimeDivider
                ? `<div class="chat-time-divider"><span>${escapeHtml(formatChatDividerTime(msg.createdAtMs))}</span></div>`
                : "";
              if (msg.role === "user") {
                const userMedia = msg.media ?? [];
                const userMediaHtml =
                  userMedia.length > 0
                    ? `<div class="direct-user-media">
                        ${userMedia
                          .map((m) =>
                            m.kind === "image" && m.url
                              ? `<img class="direct-user-img" src="${escapeHtml(m.url)}" alt="${escapeHtml(m.name || "Image")}" loading="lazy" />`
                              : `<span class="direct-user-file-pill">${escapeHtml(m.name || "Attachment")}</span>`
                          )
                          .join("")}
                      </div>`
                    : "";
                return `
                  ${timeDividerHtml}
                  <div class="group-msg user" data-msg-id="${escapeHtml(msg.id)}">
                    <div class="group-msg-user-col">
                      <div class="group-bubble user">
                        ${userMediaHtml}
                        ${msg.content.trim() ? `<div class="group-msg-text md-rendered">${renderMessageTextWithMentions(msg.content, [])}</div>` : ""}
                        ${msg.content.trim() ? `<div class="chat-msg-actions user"><button class="mini-link-btn" data-copy-direct-msg-id="${escapeHtml(msg.id)}" type="button">Copy</button></div>` : ""}
                      </div>
                    </div>
                    ${renderUserAvatarHtml()}
                  </div>
                `;
              }
              const statusPill =
                msg.status === "sending"
                  ? `<span class="group-status-pill sending">Thinking…</span>`
                  : msg.status === "streaming"
                    ? `<span class="group-status-pill streaming">Typing…</span>`
                    : msg.status === "waiting_approval"
                      ? `<span class="group-status-pill warn">Authorization required</span>`
                      : msg.status === "needs_auth"
                        ? `<span class="group-status-pill warn">Authorization required again</span>`
                        : msg.status === "error"
                          ? `<span class="group-status-pill err">Send failed</span>`
                          : "";
              const mediaItems = msg.media ?? [];
              const mediaHtml =
                mediaItems.length > 0
                  ? `<div class="group-msg-media">
                      ${mediaItems
                        .map((m) => {
                          if (m.kind === "image") {
                            return `<a class="group-media-img-link" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer"><img class="group-media-img" src="${escapeHtml(m.url)}" alt="${escapeHtml(m.name || "Generated image")}" loading="lazy" /></a>`;
                          }
                          if (m.kind === "video") {
                            return `<video class="group-media-video" src="${escapeHtml(m.url)}" controls preload="metadata"></video>`;
                          }
                          return `<a class="group-media-file" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.name || "View attachment")}</a>`;
                        })
                        .join("")}
                    </div>`
                  : "";
              const bodyContent =
                msg.content.trim() || mediaHtml
                  ? `${msg.content.trim() ? `<div class="group-msg-text md-rendered">${renderMessageTextWithMentions(msg.content, [])}</div>` : ""}${mediaHtml}`
                  : msg.status === "sending"
                    ? `<div class="group-msg-pending">Connected. Thinking…</div>`
                    : msg.status === "streaming"
                      ? `<div class="group-msg-pending">Typing a reply…</div>`
                      : "";
              const approvalHtml =
                msg.status === "waiting_approval" && msg.pendingApproval
                  ? `<div class="direct-approval-card">
                      <div class="direct-approval-title">Authorization required</div>
                      <div class="direct-approval-summary">${escapeHtml(msg.pendingApproval.summary)}</div>
                      <div class="direct-approval-actions">
                        ${msg.pendingApproval.options
                          .map(
                            (opt) =>
                              `<button class="btn mini-test-btn direct-approve-action-btn ${opt.destructive ? "danger-outline" : "primary"}" data-approve-msg-id="${escapeHtml(msg.id)}" data-approve-decision="${escapeHtml(opt.decision)}" type="button" ${cueStageBusy ? "disabled" : ""}>${escapeHtml(opt.label)}</button>`
                          )
                          .join("")}
                        ${cfg.canSwitchWebView ? `<button class="btn mini-test-btn direct-switch-webview-btn" type="button" ${cueStageBusy ? "disabled" : ""}>Continue in web view</button>` : ""}
                      </div>
                    </div>`
                  : "";
              const errHtml =
                msg.status === "error" || msg.status === "needs_auth"
                  ? `<div class="group-error-box">
                      ${msg.error ? `<span>${escapeHtml(msg.error)}</span>` : ""}
                      <div class="direct-error-inline-actions">
                        <button class="btn mini-test-btn" data-direct-retry-msg-id="${escapeHtml(msg.id)}" type="button" ${cueStageBusy ? "disabled" : ""}>Retry</button>
                        ${cfg.canSwitchWebView ? `<button class="btn mini-test-btn direct-switch-webview-btn" type="button" ${cueStageBusy ? "disabled" : ""}>Continue in web view</button>` : ""}
                      </div>
                    </div>`
                  : "";
              const cancelBtnHtml =
                msg.status === "sending" || msg.status === "streaming" || msg.status === "queued"
                  ? `<button class="mini-link-btn" data-direct-cancel-msg-id="${escapeHtml(msg.id)}" type="button">Stop</button>`
                  : "";
              const copyBtnHtml = msg.content.trim()
                ? `<button class="mini-link-btn" data-copy-direct-msg-id="${escapeHtml(msg.id)}" type="button">Copy</button>`
                : "";
              const metaParts = [
                !isMobile ? `<span class="group-msg-name">${escapeHtml(cfg.displayName)}</span>` : "",
                statusPill,
                cancelBtnHtml,
              ]
                .filter(Boolean)
                .join("");
              return `
                ${timeDividerHtml}
                <div class="group-msg assistant" data-msg-id="${escapeHtml(msg.id)}">
                  <div class="group-msg-avatar">${cfg.avatarHtml}</div>
                  <div class="group-msg-main">
                    ${metaParts ? `<div class="group-msg-meta">${metaParts}</div>` : ""}
                    <div class="group-bubble assistant ${msg.status === "needs_auth" || msg.status === "waiting_approval" ? "needs-auth" : msg.status === "error" ? "has-error" : ""}">
                      ${bodyContent}
                      ${approvalHtml}
                      ${errHtml}
                      ${copyBtnHtml ? `<div class="chat-msg-actions assistant">${copyBtnHtml}</div>` : ""}
                    </div>
                  </div>
                </div>
              `;
            })
            .join("");

  const canNewTopic = allMessages.length > 0 || Boolean(directChat?.threadUrl);
  const wrapTag = cfg.isModal ? "div" : "main";
  const attachRowHtml =
    attached.length > 0
      ? `<div class="direct-attach-row">${attached
          .map(
            (f, idx) =>
              `<span class="direct-attach-chip">${f.previewDataUrl ? `<img class="direct-attach-thumb" src="${escapeHtml(f.previewDataUrl)}" alt="" />` : ""}<span>${escapeHtml(f.name)}</span><button class="direct-attach-remove" data-remove-attach-idx="${idx}" type="button" aria-label="Remove attachment">×</button></span>`
          )
          .join("")}</div>`
      : "";
  const fileAcceptAttr = supportsBinaryUpload
    ? ""
    : ' accept=".txt,.md,.markdown,.json,.yaml,.yml,.toml,.xml,.csv,.log,.ts,.tsx,.js,.jsx,.rs,.py,.go,.java,.kt,.swift,.c,.cpp,.h,.css,.scss,.html,.sql,.sh,.zsh,.env,.conf,.ini"';
  const attachTitle = supportsBinaryUpload
    ? "Attach images, files, or text/code (up to 3 files; max 8 MB each)"
    : "Attach text or code files (up to 3 files; max 60 KB each)";
  const inputPlaceholder = isMobile
    ? `Message ${cfg.displayName}…`
    : supportsBinaryUpload
      ? `Message ${cfg.displayName} (drop images/files or paste a screenshot; Enter to send, Shift+Enter for a new line)`
      : `Message ${cfg.displayName} (drop code/text files; Enter to send, Shift+Enter for a new line)`;

  const wrapClass = cfg.isModal
    ? "modal-card cue-stage-modal cue-direct-modal"
    : "group-chat-stage cue-direct-stage";
  const headerHtml =
    !isMobile && !cfg.isModal
      ? `
      <div class="group-chat-header cue-direct-header wx-direct-header" data-wx-drag="1">
        <div class="cue-direct-identity wx-direct-ident" data-wx-drag="1">
          ${renderDesktopPaneToggleGroup()}
          ${cfg.presenceDotHtml ?? ""}
          <span class="cue-direct-name">${escapeHtml(cfg.displayName)}</span>
          ${cfg.modeSegHtml ?? cfg.badgeHtml}
          ${cfg.quotaPillHtml ?? ""}
        </div>
        <div class="group-header-actions cue-direct-actions">
          <button id="direct-search-toggle-btn" class="btn ${directSearchOpen ? "primary" : ""}" type="button" title="Search this chat">${ICON_SEARCH}</button>
          <button id="direct-export-md-btn" class="btn" type="button" title="Export as Markdown" ${allMessages.length === 0 ? "disabled" : ""}>${ICON_EXPORT}</button>
          <button id="cue-direct-new-topic-btn" class="btn" type="button" ${!canNewTopic || cueStageBusy ? "disabled" : ""}>New chat</button>
          ${cfg.extraHeaderActionsHtml}
          ${cfg.logoutBtnHtml ?? ""}
        </div>
      </div>
      ${cfg.limitBannerHtml ?? ""}
      `
      : `
      <div class="group-chat-header cue-direct-header wx-mob-chat-header">
        <div class="cue-direct-identity wx-mob-direct-ident">
          ${isMobile && cfg.isModal ? `<button id="modal-cancel-btn" class="ghost-icon-btn mobile-chat-back-btn" type="button" aria-label="Back">←</button>` : ""}
          ${cfg.presenceDotHtml ?? ""}
          <div class="cue-direct-title-col">
            <div class="cue-direct-title-row">
              <span class="cue-direct-name">${escapeHtml(cfg.displayName)}</span>
              ${cfg.modeSegHtml ?? cfg.badgeHtml}
            </div>
            ${cfg.quotaPillHtml ? `<div class="cue-direct-sub">${cfg.quotaPillHtml}</div>` : cfg.subHtml ? `<div class="cue-direct-sub">${cfg.subHtml}</div>` : ""}
          </div>
        </div>
        <div class="group-header-actions cue-direct-actions wx-mob-hdr-ops">
          <button id="direct-search-toggle-btn" class="wx-hdr-btn icon-only ${directSearchOpen ? "active" : ""}" type="button" title="Search this chat">${ICON_SEARCH}</button>
          <button id="direct-export-md-btn" class="wx-hdr-btn icon-only" type="button" title="Export as Markdown" ${allMessages.length === 0 ? "disabled" : ""}>${ICON_EXPORT}</button>
          <button id="cue-direct-new-topic-btn" class="wx-hdr-btn" type="button" ${!canNewTopic || cueStageBusy ? "disabled" : ""}>New chat</button>
          ${cfg.extraHeaderActionsHtml}
          ${cfg.logoutBtnHtml ?? ""}
          ${cfg.isModal && !isMobile ? `<button id="modal-cancel-btn" class="ghost-icon-btn" type="button" aria-label="Close">✕</button>` : ""}
        </div>
      </div>
      ${cfg.limitBannerHtml ?? ""}
      `;

  return `
    <${wrapTag} class="${wrapClass}" data-direct-provider="${escapeHtml(cfg.providerId)}" data-cue-uuid="${escapeHtml(cfg.uuid)}">
      ${headerHtml}
      ${directSearchOpen ? `<div class="chat-search-bar">
        <input id="direct-search-input" class="chat-search-input" placeholder="Search messages in this chat…" value="${escapeHtml(directSearchQuery)}" />
        ${q ? `<span class="chat-search-count">${messages.length} / ${allMessages.length} matches</span>` : ""}
        <button id="direct-search-clear-btn" class="mini-link-btn" type="button">Close</button>
      </div>` : ""}
      ${cfg.drawerHtml ?? ""}
      ${cueStageError ? `<div class="update-error-box cue-direct-err" role="alert">${escapeHtml(cueStageError)}</div>` : ""}
      <div class="group-messages" data-chat-scroll-key="direct:${escapeHtml(cfg.providerId)}:${escapeHtml(cfg.uuid)}">${msgsHtml}</div>
      <div class="group-composer cue-direct-composer">
        ${attachRowHtml}
        <input id="direct-file-input" type="file"${fileAcceptAttr} multiple hidden />
        <div id="direct-slash-menu" class="group-mention-menu slash-menu" hidden></div>
        <div class="group-input-row">
          <button id="direct-attach-btn" class="btn direct-attach-btn" type="button" title="${escapeHtml(attachTitle)}" ${cueDirectSending ? "disabled" : ""}>+</button>
          <textarea id="cue-direct-input" class="group-chat-input" rows="${isMobile ? 1 : 2}" maxlength="20000" placeholder="${escapeHtml(inputPlaceholder)}">${escapeHtml(draftVal)}</textarea>
          ${hasBusyMsg
            ? `<button id="cue-direct-stop-btn" class="btn danger-outline group-send-btn" type="button" data-stop-msg-id="${escapeHtml(allMessages.slice().reverse().find((m) => m.status === "sending" || m.status === "streaming" || m.status === "queued")?.id ?? "")}">Stop</button>`
            : `<button id="cue-direct-send-btn" class="btn primary group-send-btn" type="button" ${cueDirectSending ? "disabled" : ""}>${cueDirectSending ? "Sending…" : "Send"}</button>`}
        </div>
      </div>
    </${wrapTag}>
  `;
}

function renderExternalDirectStageCard(
  state: ManagerSnapshot,
  ext: ExternalAgentRecord,
  isModal: boolean
): string {
  const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
  const badgeHtml = `<span class="cue-proto-pill ok">${ext.kind === "openai_api" ? "Direct OpenAI API connection" : "Direct local CLI connection"}</span>`;
  const subLabel =
    ext.kind === "openai_api"
      ? `${ext.model} · ${ext.baseUrl}`
      : `${ext.command} ${ext.args.join(" ")}`.trim();
  const avatarHtml = renderMemberAvatarNode(state, undefined, ext.name, "mini", ext.kind);
  return renderDirectChatShell(state, {
    providerId: pid,
    uuid: ext.id,
    displayName: ext.name,
    avatarHtml,
    badgeHtml,
    subHtml: `<span>${escapeHtml(subLabel)}</span>`,
    extraHeaderActionsHtml: `<button id="ext-direct-edit-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Configure</button>`,
    emptyTitle: `Direct chat with ${ext.name} is ready`,
    emptyDesc:
      ext.kind === "openai_api"
        ? "Chat directly with this OpenAI-compatible API, with streaming, conversation context, Markdown, and file attachments."
        : "Chat directly with a local CLI member (desktop supports live output and interruption).",
    isModal,
    canSwitchWebView: false,
  });
}

function renderNativeDirectStageCard(
  state: ManagerSnapshot,
  provider: ProviderInfo,
  acc: AccountRecord,
  isModal: boolean
): string {
  const isCue = acc.providerId === "cue";
  const isDot = acc.providerId === "dot";
  const isPureNative = isCue || isDot;
  const supportsNativeSheet =
    state.platform === "macos" ||
    state.platform === "windows" ||
    state.platform === "ios" ||
    state.platform === "android";
  const isAuthed = acc.authState === "authenticated";
  const cookieInfo = formatCookieExpiry(acc);
  const boundPool = acc.proxyPoolId
    ? (state.proxyPools ?? []).find((p) => p.id === acc.proxyPoolId)
    : undefined;
  const effectiveProxy = boundPool
    ? `Proxy pool: ${boundPool.name}`
    : acc.proxyUrl ?? "";
  const stageAvatarUrl = resolveAccountAvatarUrl(acc);
  const avatarHtml = stageAvatarUrl
    ? `<img src="${escapeHtml(stageAvatarUrl)}" alt="" class="cue-stage-avatar-img" />`
    : `<div class="stage-logo-tile">${renderProviderLogo(provider)}</div>`;

  const authBadge = isAuthed
    ? `<span class="cue-proto-pill ok">${isPureNative ? "Protocol connected" : "Lightweight protocol mode"}</span>`
    : `<span class="cue-proto-pill warn">Sign-in authorization required</span>`;

  const pasteSection =
    isCue && (!isAuthed || cueShowTokenPaste)
      ? `
        <div class="cue-token-box">
          <div class="cue-token-head">
            <span>Paste Cue token / callback URL / Cookie</span>
            ${isAuthed ? `<button id="cue-toggle-paste-btn" class="mini-link-btn" type="button">Collapse</button>` : ""}
          </div>
          <textarea id="cue-token-input" class="modal-textarea compact-cookie-textarea" rows="2" placeholder="Paste cue://...token=..., cue_session_id, or Cookie JSON" ${cueStageBusy ? "disabled" : ""}>${escapeHtml(cueTokenDraft)}</textarea>
          <div class="cue-token-actions">
            <button id="cue-import-token-btn" class="btn mini-test-btn" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? "Verifying…" : "Verify and save"}</button>
          </div>
        </div>
      `
      : "";

  const dotPasteSection =
    isDot && dotShowManualPaste
      ? `
        <div class="cue-token-box">
          <div class="cue-token-head">
            <span>${tHtml("Paste callback URL or OpenAI token")}</span>
            <button id="dot-toggle-paste-btn" class="mini-link-btn" type="button">${tHtml("Collapse")}</button>
          </div>
          <textarea id="dot-callback-input" class="modal-textarea compact-cookie-textarea" rows="2" placeholder="${tHtml("Paste http://localhost:1455/auth/callback?code=... or an access token")}" ${cueStageBusy ? "disabled" : ""}>${escapeHtml(dotCallbackDraft)}</textarea>
          <div class="cue-token-actions">
            <button id="dot-complete-callback-btn" class="btn mini-test-btn" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? t("Verifying...") : t("Verify and save")}</button>
          </div>
        </div>
      `
      : "";

  if (isAuthed) {
    const headerAvatarUrl = resolveAccountAvatarUrl(acc);
    const headerAvatar = headerAvatarUrl
      ? `<img src="${escapeHtml(headerAvatarUrl)}" alt="" class="cue-direct-avatar" />`
      : `<div class="cue-direct-logo">${renderProviderLogo(provider)}</div>`;
    const cueQuotaLabel = acc.quotaDetail
      ? [
          acc.quotaDetail.planLabel,
          acc.quotaDetail.planSubtext || acc.quotaDetail.planValue,
          acc.quotaDetail.extraValue ? `Extra ${acc.quotaDetail.extraValue}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : acc.quotaText && acc.quotaText !== "Protocol connected" && acc.quotaText !== "\u534f\u8bae\u5df2\u8fde\u63a5"
        ? formatQuotaTextForDisplay(acc.quotaText, "Quota details available")
        : "";
    const cueQuotaTitle = acc.quotaDetail?.extraSubtext || cueQuotaLabel;
    const subHtml = [
      cookieInfo
        ? `<span class="cue-sub-pill ${cookieInfo.tone}" title="${escapeHtml(cookieInfo.detailText)}">${escapeHtml(cookieInfo.shortText)}</span>`
        : "",
      cueQuotaLabel
        ? `<span class="cue-sub-pill" title="${escapeHtml(cueQuotaTitle)}">${escapeHtml(cueQuotaLabel)}</span>`
        : "",
      effectiveProxy ? `<span>Proxy:${escapeHtml(effectiveProxy)}</span>` : "",
    ]
      .filter(Boolean)
      .join("");
    const extraActions = `
      <button id="cue-refresh-status-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? "Checking…" : "Refresh"}</button>
      ${
        isCue
          ? `
            <button id="cue-browser-login-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Reauthorize</button>
            <button id="cue-toggle-paste-btn" class="btn" type="button">Token</button>
          `
          : isDot
            ? ""
            : `<button id="direct-switch-webview-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Switch to web view</button>`
      }
    `;
    const presence = resolveAccountPresence(state, acc);
    const presenceDotHtml = `<span class="wx-hdr-presence ${presence.state}" title="${escapeHtml(presence.label)}"></span>`;
    const modeSegHtml = isPureNative
      ? `<span class="wx-stage-mode-pill proto" title="${isDot ? "Dot" : "Cue"} native protocol channel">⚡ Native protocol</span>`
      : `
        <div class="wx-mode-seg" role="group" aria-label="Chat mode">
          <span class="wx-mode-opt active">⚡ Protocol</span>
          <button id="direct-switch-webview-btn" class="wx-mode-opt" type="button" title="Switch to isolated web mode" ${cueStageBusy ? "disabled" : ""}>Web</button>
        </div>
      `;
    const quotaPillHtml =
      presence.state === "limited"
        ? `<span class="wx-stage-quota-pill critical">Quota reached${presence.resetText ? ` · ${escapeHtml(presence.resetText)}` : ""}</span>`
        : cueQuotaLabel
          ? `<span class="wx-stage-quota-pill ${presence.state === "low" ? "low" : ""}" title="${escapeHtml(cueQuotaTitle)}">${escapeHtml(cueQuotaLabel)}</span>`
          : "";
    const limitBannerHtml =
      presence.state === "limited"
        ? `
          <div class="wx-limit-banner">
            <span>This account has run out of quota${presence.resetText ? ` (${escapeHtml(presence.resetText)})` : ""}. Switch to another account on this platform with quota remaining.</span>
            <button class="wx-limit-switch-btn" data-smart-switch-provider="${escapeHtml(acc.providerId)}" type="button">Smart switch</button>
          </div>
        `
        : "";

    const cueAgents = isCue ? (acc.cueAgents ?? []) : [];
    const activeCueUid =
      acc.activeCueAgentUid && cueAgents.some((p) => p.agentUid === acc.activeCueAgentUid)
        ? acc.activeCueAgentUid
        : cueAgents[0]?.agentUid ?? "";
    const cueAgentBarHtml = isCue
      ? `
        <div class="cue-agent-bar">
          <div class="cue-agent-pills">
            <span class="cue-agent-bar-label">${tHtml("Role")}</span>
            ${
              cueAgents.length === 0
                ? `<span class="cue-agent-empty">${tHtml("No Agents synced yet. Click Sync or send a message to initialize.")}</span>`
                : cueAgents
                    .map((ag) => {
                      const active = ag.agentUid === activeCueUid;
                      const kindTag = ag.isCustom ? t("Custom") : ag.isManus ? "Manus" : "Agent";
                      return `
                        <div class="cue-agent-pill-wrap ${active ? "active" : ""}">
                          <button class="cue-agent-pill-btn ${active ? "active" : ""}" data-select-cue-agent="${escapeHtml(ag.agentUid)}" type="button" title="${escapeHtml(ag.rolePrompt || ag.description || ag.name)}" ${cueStageBusy ? "disabled" : ""}>
                            <span class="cue-agent-tag">${escapeHtml(kindTag)}</span>
                            <span>${escapeHtml(ag.name)}</span>
                          </button>
                          ${
                            ag.isCustom
                              ? `<button class="cue-agent-del-btn" data-delete-cue-role="${escapeHtml(ag.agentUid)}" type="button" title="${tHtml("Delete custom role")}" ${cueStageBusy ? "disabled" : ""}>×</button>`
                              : ""
                          }
                        </div>
                      `;
                    })
                    .join("")
            }
          </div>
          <div class="cue-agent-bar-ops">
            <button id="cue-sync-agents-btn" class="mini-link-btn" type="button" ${cueStageBusy ? "disabled" : ""}>${tHtml("Sync Agents")}</button>
            <button id="cue-toggle-role-form-btn" class="mini-link-btn" type="button" ${cueStageBusy ? "disabled" : ""}>${cueRoleComposerOpen ? t("Collapse") : t("+ Role")}</button>
          </div>
        </div>
        ${
          cueRoleComposerOpen
            ? `
              <div class="cue-role-composer">
                <div class="cue-role-composer-row">
                  <input id="cue-role-name-input" class="modal-input" maxlength="48" placeholder="${tHtml("Role name (e.g. PM / Auditor)")}" value="${escapeHtml(cueRoleNameDraft)}" ${cueStageBusy ? "disabled" : ""} />
                  ${
                    cueAgents.filter((a) => !a.isCustom).length > 0
                      ? `
                        <select id="cue-role-session-select" class="modal-input modal-select" ${cueStageBusy ? "disabled" : ""}>
                          <option value="">${tHtml("Reuse current Agent session")}</option>
                          ${cueAgents
                            .filter((a) => !a.isCustom)
                            .map(
                              (a) =>
                                `<option value="${escapeHtml(a.sessionUid)}" ${cueRoleSessionDraft === a.sessionUid ? "selected" : ""}>${tHtml("Bind Agent: {0}", escapeHtml(a.name))}</option>`
                            )
                            .join("")}
                        </select>
                      `
                      : ""
                  }
                </div>
                <textarea id="cue-role-prompt-input" class="modal-textarea" rows="2" maxlength="2000" placeholder="${tHtml("Role prompt (optional, e.g. Review strictly for edge cases and bottlenecks)")}" ${cueStageBusy ? "disabled" : ""}>${escapeHtml(cueRolePromptDraft)}</textarea>
                <div class="cue-role-composer-actions">
                  <button id="cue-role-cancel-btn" class="mini-btn" type="button">${tHtml("Cancel")}</button>
                  <button id="cue-role-save-btn" class="btn mini-test-btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>${tHtml("Create & Switch")}</button>
                </div>
              </div>
            `
            : ""
        }
      `
      : "";

    return renderDirectChatShell(state, {
      providerId: acc.providerId,
      uuid: acc.uuid,
      displayName: displayAccountAlias(acc),
      avatarHtml: headerAvatar,
      badgeHtml: authBadge,
      subHtml,
      presenceDotHtml,
      modeSegHtml,
      quotaPillHtml,
      limitBannerHtml,
      cueAgentBarHtml,
      extraHeaderActionsHtml: extraActions,
      drawerHtml:
        isCue && cueShowTokenPaste
          ? `<div class="cue-direct-drawer">${pasteSection}</div>`
          : isDot && dotShowManualPaste
            ? `<div class="cue-direct-drawer">${dotPasteSection}</div>`
            : "",
      emptyTitle: isDot ? "Dot native direct chat is ready" : `${provider.shortName} ${isCue ? "native" : "lightweight"} direct chat is ready`,
      emptyDesc: isDot
        ? "Send a message to chat directly with this Dot account, or switch to Group chat for multi-model collaboration."
        : isCue
          ? "Send a message to chat one-on-one with this account using streaming protocol replies, or switch to Group chat for multi-model collaboration."
          : "The web view is hidden to save memory and prevent overlays.",
      isModal,
      canSwitchWebView: !isPureNative,
      logoutBtnHtml: isCue
        ? `<button id="cue-logout-btn" class="btn danger-outline" type="button" ${cueStageBusy ? "disabled" : ""}>Sign out</button>`
        : isDot
          ? `<button id="dot-logout-btn" class="btn danger-outline" type="button" ${cueStageBusy ? "disabled" : ""}>Sign out</button>`
          : "",
    });
  }

  if (isDot) {
    const isWaiting = state.dotBrowserWaitingUuid === acc.uuid;
    return `
      <div class="${isModal ? "modal-card cue-stage-modal" : "stage-card cue-stage-card"}" data-dot-uuid="${escapeHtml(acc.uuid)}">
        ${isModal ? `<div class="cue-modal-top"><span class="cue-modal-title">ChatGPT · Dot account</span><button id="modal-cancel-btn" class="ghost-icon-btn" type="button" aria-label="Close">✕</button></div>` : ""}
        ${isWaiting ? `<div class="stage-logo-orbit"><span class="stage-orbit-ring"></span>${avatarHtml}</div>` : avatarHtml}
        <div class="cue-stage-heading">
          <div class="placeholder-title">${escapeHtml(acc.alias)}</div>
          ${authBadge}
        </div>
        <div class="placeholder-desc">${isWaiting
          ? "Finish OpenAI / ChatGPT sign-in in the system browser. The authorization returns to localhost:1455 and connects Dot automatically."
          : "OpenAI does not allow embedded WebView sign-in. Start the official OAuth flow in your system browser, or paste a callback URL or access token."}</div>
        ${isWaiting ? `<div class="progress-track"><div class="progress-bar"></div></div>` : ""}
        <div class="cue-meta-rows">${effectiveProxy ? `<div class="modal-hint">Protocol proxy: <code>${escapeHtml(effectiveProxy)}</code></div>` : ""}</div>
        ${cueStageError ? `<div class="update-error-box" role="alert">${escapeHtml(cueStageError)}</div>` : ""}
        <div class="cue-stage-actions">
          ${isWaiting
            ? `<button id="dot-browser-login-btn" class="btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>Reopen browser</button>
               ${state.dotOauthAuthorizeUrl ? `<button id="dot-copy-oauth-url-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Copy authorization link</button>` : ""}
               <button id="dot-cancel-waiting-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Cancel wait</button>`
            : `<button id="dot-browser-login-btn" class="btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? "Starting authorization…" : "Sign in with system browser"}</button>
               <button id="dot-toggle-paste-btn" class="btn" type="button">Paste callback / token</button>`}
        </div>
        ${isWaiting && !dotShowManualPaste ? `<div class="cue-stage-actions"><button id="dot-toggle-paste-btn" class="mini-link-btn" type="button">Browser did not return? Paste callback or token</button></div>` : ""}
        ${dotPasteSection}
      </div>
    `;
  }

  const primaryActions = supportsNativeSheet
    ? `
        <div class="cue-stage-actions">
          <button id="cue-browser-login-btn" class="btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? "Waiting for authorization in the default browser…" : "Sign in using the default browser"}</button>
          <button id="cue-open-ext-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Open sign-in page manually</button>
        </div>
      `
    : `
        <div class="cue-stage-actions">
          <button id="cue-open-ext-btn" class="btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>Sign in using system browser</button>
        </div>
      `;

  return `
    <div class="${isModal ? "modal-card cue-stage-modal" : "stage-card cue-stage-card"}" data-cue-uuid="${escapeHtml(acc.uuid)}">
      ${isModal ? `<div class="cue-modal-top"><span class="cue-modal-title">Cue protocol account</span><button id="modal-cancel-btn" class="ghost-icon-btn" type="button" aria-label="Close">✕</button></div>` : ""}
      ${avatarHtml}
      <div class="cue-stage-heading">
        <div class="placeholder-title">${escapeHtml(displayAccountAlias(acc))}</div>
        ${authBadge}
      </div>
      <div class="placeholder-desc">
        ${
          supportsNativeSheet
            ? state.platform === "ios"
              ? "Cue has no web app. Click below to open the system authorization prompt; credentials will be returned automatically."
              : "Cue has no web app. Click below to authorize in a new tab in your default browser (you can reuse a Google account signed in to Chrome); credentials will be returned automatically."
            : "Cue has no web app. Sign in in your system browser, then paste the cue_session_id or callback URL to connect the protocol."
        }
      </div>
      <div class="cue-meta-rows">
        ${cookieInfo ? `<div class="cookie-detail-box ${cookieInfo.tone}" title="${escapeHtml(cookieInfo.tooltip)}"><span class="cookie-expiry-dot"></span><span>${escapeHtml(cookieInfo.detailText)}</span></div>` : ""}
        ${effectiveProxy ? `<div class="modal-hint">Protocol proxy:<code>${escapeHtml(effectiveProxy)}</code></div>` : ""}
      </div>
      ${cueStageError ? `<div class="update-error-box" role="alert">${escapeHtml(cueStageError)}</div>` : ""}
      ${primaryActions}
      ${pasteSection}
    </div>
  `;
}

function renderRightStage(state: ManagerSnapshot, provider: ProviderInfo): string {
  const switchingKey = effectiveSwitchingKey(state);
  const switchingAcc = switchingKey
    ? state.accounts.find(
        (a) => a.providerId === switchingKey.providerId && a.uuid === switchingKey.uuid
      )
    : undefined;

  if (switchingKey) {
    const targetName = switchingAcc?.alias ?? provider.shortName;
    return `
      <main class="right-placeholder">
        <div class="stage-card">
          <div class="stage-logo-orbit">
            <span class="stage-orbit-ring"></span>
            <div class="stage-logo-tile">${renderProviderLogo(provider)}</div>
          </div>
          <div class="placeholder-title">Loading “${escapeHtml(targetName)}”</div>
          <div class="placeholder-desc">Loading the ${escapeHtml(provider.shortName)} page for the first time. Subsequent switches will open instantly…</div>
          <div class="progress-track"><div class="progress-bar"></div></div>
        </div>
      </main>
    `;
  }

  if (state.activeAccount?.providerId === "api" || state.activeAccount?.providerId === "cli") {
    const activeExt = (state.externalAgents ?? []).find(
      (e) => e.id === state.activeAccount?.uuid
    );
    if (activeExt) {
      return renderExternalDirectStageCard(state, activeExt, false);
    }
  }

  if (provider.id === "cue" && state.activeAccount?.providerId === "cue") {
    const activeCue = state.accounts.find(
      (a) => a.providerId === "cue" && a.uuid === state.activeAccount?.uuid
    );
    if (activeCue) {
      if (activeCue.authState === "authenticated") {
        return renderNativeDirectStageCard(state, provider, activeCue, false);
      }
      if (state.cueBrowserWaitingUuid === activeCue.uuid) {
        return `
          <main class="right-placeholder">
            <div class="stage-card cue-stage-card" data-cue-uuid="${escapeHtml(activeCue.uuid)}">
              <div class="stage-logo-orbit">
                <span class="stage-orbit-ring"></span>
                <div class="stage-logo-tile">${renderProviderLogo(provider)}</div>
              </div>
              <div class="placeholder-title">Waiting for Google authorization in the system browser…</div>
              <div class="placeholder-desc">Choose a Google account in your default browser and confirm the return to Account Manager. Native protocol direct chat will connect automatically.</div>
              <div class="progress-track"><div class="progress-bar"></div></div>
              ${cueStageError ? `<div class="update-error-box" role="alert">${escapeHtml(cueStageError)}</div>` : ""}
              <div class="cue-stage-actions">
                <button id="cue-cancel-waiting-btn" class="btn primary" type="button" ${cueStageBusy ? "disabled" : ""}>Back to sign-in</button>
                <button id="cue-browser-login-btn" class="btn" type="button" ${cueStageBusy ? "disabled" : ""}>Reopen default browser</button>
                <button id="cue-toggle-paste-btn" class="btn" type="button">Paste token</button>
              </div>
              ${
                cueShowTokenPaste
                  ? `
                    <div class="cue-token-box">
                      <div class="cue-token-head">
                        <span>Paste Cue token / callback URL / Cookie</span>
                        <button id="cue-toggle-paste-btn-close" class="mini-link-btn" type="button">Collapse</button>
                      </div>
                      <textarea id="cue-token-input" class="modal-textarea compact-cookie-textarea" rows="2" placeholder="Paste cue://...token=..., cue_session_id, or Cookie JSON" ${cueStageBusy ? "disabled" : ""}>${escapeHtml(cueTokenDraft)}</textarea>
                      <div class="cue-token-actions">
                        <button id="cue-import-token-btn" class="btn mini-test-btn" type="button" ${cueStageBusy ? "disabled" : ""}>${cueStageBusy ? "Verifying…" : "Verify and save"}</button>
                      </div>
                    </div>
                  `
                  : ""
              }
            </div>
          </main>
        `;
      }
    }
  }

  if (provider.id === "dot" && state.activeAccount?.providerId === "dot") {
    const activeDot = state.accounts.find(
      (a) => a.providerId === "dot" && a.uuid === state.activeAccount?.uuid
    );
    if (activeDot) {
      if (activeDot.authState === "authenticated") {
        return renderNativeDirectStageCard(state, provider, activeDot, false);
      }
      return `
        <main class="right-placeholder">
          ${renderNativeDirectStageCard(state, provider, activeDot, false)}
        </main>
      `;
    }
  }

  if (
    provider.id === "muse" &&
    state.activeAccount?.providerId === provider.id
  ) {
    const activeAcc = state.accounts.find(
      (a) => a.providerId === provider.id && a.uuid === state.activeAccount?.uuid
    );
    if (usesNativeDirectStage(activeAcc)) {
      return renderNativeDirectStageCard(state, provider, activeAcc!, false);
    }
  }

  if (!provider.enabled) {
    return `
      <main class="right-placeholder">
        <div class="stage-card">
          <div class="stage-logo-tile">${renderProviderLogo(provider)}</div>
          <div class="placeholder-title">${escapeHtml(provider.name)} · Coming soon</div>
          <div class="placeholder-desc">Embedded sessions are not available yet. Visiting the website will not overwrite the previously opened account session.</div>
          <button id="stage-open-site-btn" class="btn primary" type="button">Open ${escapeHtml(provider.shortName)} website</button>
        </div>
      </main>
    `;
  }

  return `
    <main class="right-placeholder">
      <div class="stage-card">
        <div class="stage-logo-tile">${renderProviderLogo(provider)}</div>
        <div class="placeholder-title">${escapeHtml(provider.name)}</div>
        <div class="placeholder-desc">Select an account on the left to start chatting, or add an account for an isolated sign-in session.</div>
        <button id="stage-add-btn" class="btn primary" type="button">+ Add ${escapeHtml(provider.shortName)} account</button>
      </div>
    </main>
  `;
}

async function openCreateGroupModal(state: ManagerSnapshot): Promise<void> {
  await setModal({
    kind: "group",
    nameDraft: `Group chat ${state.groupChats.length + 1}`,
    selectedMembers: [],
  });
}

async function openEditGroupModal(group: GroupChatRecord): Promise<void> {
  await setModal({
    kind: "group",
    group,
    nameDraft: group.name,
    selectedMembers: group.members.map((m) => ({ providerId: m.providerId, uuid: m.uuid })),
  });
}

async function openGroupKnowledgeModal(
  group: GroupChatRecord,
  tab: "context" | "skills" | "roles" | "adapters" = "context"
): Promise<void> {
  await setModal({
    kind: "group-knowledge",
    group,
    tab,
    contextDraft: group.sharedContext ?? "",
    skillsDraft: (group.sharedSkills ?? []).map((s) => ({ ...s })),
    rolesDraft: (group.memberRoles ?? []).map((r) => ({
      member: { ...r.member },
      role: r.role,
      cueAgentUid: r.cueAgentUid ?? null,
    })),
    skillNameDraft: "",
    skillDescDraft: "",
    skillContentDraft: "",
    editingSkillId: null,
    adaptersSnap: null,
    adaptersJsonDraft: "",
    adaptersLoaded: false,
  });
}

async function openExternalAgentsModal(editAgent?: ExternalAgentRecord): Promise<void> {
  await setModal({
    kind: "external-agents",
    editingId: editAgent?.id ?? null,
    formKind: editAgent?.kind ?? "openai_api",
    nameDraft: editAgent?.name ?? "",
    baseUrlDraft: editAgent?.baseUrl ?? "",
    apiKeyDraft: editAgent?.apiKey ?? "",
    modelDraft: editAgent?.model ?? "",
    commandDraft: editAgent?.command ?? "",
    argsDraft: editAgent ? editAgent.args.join(" ") : "",
    workdirDraft: editAgent?.workdir ?? "",
  });
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /^[A-Za-z0-9_]$/.test(ch));
}

const ALL_MENTION_KEYWORDS = ["All members", "Everyone", "Everyone", "all"];

function memberProviderTag(providerId: string): string {
  if (providerId === "muse") return "Muse";
  if (providerId === "cue") return "Cue";
  if (providerId === "api") return "API";
  if (providerId === "cli") return "CLI";
  return providerId;
}

function scanTextMentions<T extends { alias: string; providerShort?: string; key?: AccountKey }>(
  text: string,
  members: T[]
): Array<{ start: number; end: number; isAll: boolean; member?: T }> {
  const tokenEntries: Array<{ token: string; member: T }> = [];
  for (const m of members) {
    const trimmed = m.alias.trim();
    if (!trimmed) continue;
    const tag = m.providerShort ?? (m.key ? memberProviderTag(m.key.providerId) : "");
    if (tag) {
      tokenEntries.push({ token: `${trimmed}(${tag})`, member: m });
      tokenEntries.push({ token: `${tag}:${trimmed}`, member: m });
    }
    tokenEntries.push({ token: trimmed, member: m });
  }
  tokenEntries.sort((a, b) => b.token.length - a.token.length);
  const hits: Array<{ start: number; end: number; isAll: boolean; member?: T }> = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "@" || (i > 0 && isAsciiWordChar(text[i - 1]))) {
      i += 1;
      continue;
    }
    const rest = text.slice(i + 1);
    const restLower = rest.toLowerCase();
    let matched = false;
    for (const kw of ALL_MENTION_KEYWORDS) {
      if (restLower.startsWith(kw)) {
        const after = rest[kw.length];
        if (!isAsciiWordChar(after)) {
          hits.push({ start: i, end: i + 1 + kw.length, isAll: true });
          i += 1 + kw.length;
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;
    for (const item of tokenEntries) {
      const alias = item.token;
      if (restLower.startsWith(alias.toLowerCase())) {
        const after = rest[alias.length];
        const lastAliasChar = alias[alias.length - 1];
        if (!(isAsciiWordChar(lastAliasChar) && isAsciiWordChar(after))) {
          hits.push({ start: i, end: i + 1 + alias.length, isAll: false, member: item.member });
          i += 1 + alias.length;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      i += 1;
    }
  }
  return hits;
}

function extractComposerAtMentions(
  text: string,
  members: Array<{ key: AccountKey; alias: string; providerShort?: string }>
): { hasMention: boolean; isAll: boolean; targets: AccountKey[]; labels: string[] } {
  const hits = scanTextMentions(text, members);
  if (hits.length === 0) {
    return { hasMention: false, isAll: false, targets: [], labels: [] };
  }
  if (hits.some((h) => h.isAll)) {
    return { hasMention: true, isAll: true, targets: [], labels: ["Everyone"] };
  }
  const aliasCounts = new Map<string, number>();
  for (const m of members) {
    const k = m.alias.trim().toLowerCase();
    aliasCounts.set(k, (aliasCounts.get(k) ?? 0) + 1);
  }
  const targets: AccountKey[] = [];
  const labels: string[] = [];
  for (const h of hits) {
    if (h.member && !targets.some((t) => sameAccountKey(t, h.member!.key))) {
      targets.push(h.member.key);
      const dup = (aliasCounts.get(h.member.alias.trim().toLowerCase()) ?? 0) > 1;
      const tag = h.member.providerShort ?? memberProviderTag(h.member.key.providerId);
      labels.push(dup ? `${h.member.alias}(${tag})` : h.member.alias);
    }
  }
  return { hasMention: targets.length > 0, isAll: false, targets, labels };
}

function renderPlainTextWithMentions(content: string, memberAliases: string[]): string {
  const hits = scanTextMentions(
    content,
    memberAliases.map((alias) => ({ alias }))
  );
  if (hits.length === 0) {
    return escapeHtml(content);
  }
  let out = "";
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start > cursor) {
      out += escapeHtml(content.slice(cursor, hit.start));
    }
    out += `<span class="group-mention-tag">${escapeHtml(content.slice(hit.start, hit.end))}</span>`;
    cursor = hit.end;
  }
  if (cursor < content.length) {
    out += escapeHtml(content.slice(cursor));
  }
  return out;
}

function renderInlineMarkdown(text: string, memberAliases: string[]): string {
  const codeSegments = text.split(/(`[^`\n]+`)/g);
  return codeSegments
    .map((seg) => {
      if (seg.startsWith("`") && seg.endsWith("`") && seg.length >= 2) {
        return `<code class="md-inline-code">${escapeHtml(seg.slice(1, -1))}</code>`;
      }
      const linkSegments = seg.split(/(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g);
      return linkSegments
        .map((part) => {
          const lm = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
          if (lm) {
            return `<a class="md-link" href="${escapeHtml(lm[2])}" target="_blank" rel="noopener noreferrer">${renderPlainTextWithMentions(lm[1], memberAliases)}</a>`;
          }
          const urlSegments = part.split(/(https?:\/\/[^\s<>\]"']+)/g);
          return urlSegments
            .map((uSeg) => {
              if (/^https?:\/\//i.test(uSeg)) {
                let cleanUrl = uSeg;
                let tail = "";
                const punctMatch = /([.,;:!?。，；：！？】）》」』>]+)$/.exec(cleanUrl);
                if (punctMatch) {
                  cleanUrl = cleanUrl.slice(0, -punctMatch[1].length);
                  tail = punctMatch[1];
                }
                while (cleanUrl.endsWith(")")) {
                  const opens = (cleanUrl.match(/\(/g) ?? []).length;
                  const closes = (cleanUrl.match(/\)/g) ?? []).length;
                  if (closes > opens) {
                    cleanUrl = cleanUrl.slice(0, -1);
                    tail = ")" + tail;
                  } else {
                    break;
                  }
                }
                if (/^https?:\/\/\S+$/i.test(cleanUrl)) {
                  return `<a class="md-link" href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cleanUrl)}</a>${escapeHtml(tail)}`;
                }
              }
              let html = renderPlainTextWithMentions(uSeg, memberAliases);
              html = html.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
              html = html.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
              html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
              return html;
            })
            .join("");
        })
        .join("");
    })
    .join("");
}

function renderMarkdownBlocks(segment: string, memberAliases: string[]): string {
  const lines = segment.split("\n");
  const out: string[] = [];
  let i = 0;
  const isTableRow = (s: string) => /^\s*\|.+\|\s*$/.test(s);
  const isTableSep = (s: string) => /^\s*\|?[\s:|-]+\|\s*$/.test(s);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
      out.push(`<hr class="md-hr" />`);
      i++;
      continue;
    }
    const hm = /^\s*(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (hm) {
      const level = hm[1].length;
      out.push(`<h${level} class="md-h md-h${level}">${renderInlineMarkdown(hm[2], memberAliases)}</h${level}>`);
      i++;
      continue;
    }
    if (i + 1 < lines.length && isTableRow(line) && isTableSep(lines[i + 1])) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      out.push(
        `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers
          .map((h) => `<th>${renderInlineMarkdown(h, memberAliases)}</th>`)
          .join("")}</tr></thead><tbody>${rows
          .map(
            (r) =>
              `<tr>${headers
                .map((_, idx) => `<td>${renderInlineMarkdown(r[idx] ?? "", memberAliases)}</td>`)
                .join("")}</tr>`
          )
          .join("")}</tbody></table></div>`
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push(`<blockquote class="md-quote">${renderInlineMarkdown(qLines.join("\n"), memberAliases)}</blockquote>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      out.push(
        `<ul class="md-list">${items
          .map((it) => `<li>${renderInlineMarkdown(it, memberAliases)}</li>`)
          .join("")}</ul>`
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push(
        `<ol class="md-list">${items
          .map((it) => `<li>${renderInlineMarkdown(it, memberAliases)}</li>`)
          .join("")}</ol>`
      );
      continue;
    }
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+|(?:-{3,}|_{3,}|\*{3,})\s*$)/.test(lines[i]) &&
      !(i + 1 < lines.length && isTableRow(lines[i]) && isTableSep(lines[i + 1]))
    ) {
      pLines.push(lines[i]);
      i++;
    }
    out.push(`<p class="md-p">${renderInlineMarkdown(pLines.join("\n"), memberAliases)}</p>`);
  }
  return out.join("");
}

function renderMessageTextWithMentions(content: string, memberAliases: string[]): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const fenceRegex = /```([a-zA-Z0-9_.+-]*)[ \t]*\n([\s\S]*?)```/g;
  let out = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(normalized)) !== null) {
    if (match.index > cursor) {
      out += renderMarkdownBlocks(normalized.slice(cursor, match.index), memberAliases);
    }
    const lang = match[1]?.trim() || "text";
    const code = match[2].replace(/\n$/, "");
    out += `<div class="md-code-block"><div class="md-code-head"><span class="md-code-lang">${escapeHtml(lang)}</span><button class="md-copy-code-btn" type="button">Copy code</button></div><pre class="md-pre"><code>${escapeHtml(code)}</code></pre></div>`;
    cursor = match.index + match[0].length;
  }
  const tail = normalized.slice(cursor);
  const openMatch = /```([a-zA-Z0-9_.+-]*)[ \t]*\n([\s\S]*)$/.exec(tail);
  if (openMatch) {
    const before = tail.slice(0, openMatch.index);
    if (before) {
      out += renderMarkdownBlocks(before, memberAliases);
    }
    const lang = openMatch[1]?.trim() || "text";
    const code = openMatch[2];
    out += `<div class="md-code-block"><div class="md-code-head"><span class="md-code-lang">${escapeHtml(lang)}</span><button class="md-copy-code-btn" type="button">Copy code</button></div><pre class="md-pre"><code>${escapeHtml(code)}</code></pre></div>`;
  } else if (tail) {
    out += renderMarkdownBlocks(tail, memberAliases);
  }
  return out || renderPlainTextWithMentions(content, memberAliases);
}

function formatReviewStageChain(labels: string[]): string {
  if (labels.length < 2) return "";
  return labels
    .map((label, idx) => {
      const stage =
        idx === 0
          ? "Draft"
          : idx === labels.length - 1 && labels.length >= 3
            ? "Final synthesis"
            : "Cross-review";
      return `${label} (${stage})`;
    })
    .join(" → ");
}

function formatComposerHintText(
  draft: string,
  selectedTargets: AccountKey[],
  members: Array<{ key: AccountKey; alias: string; categoryId: string }>,
  workflowMode: GroupWorkflowMode = "parallel",
  maxRelayHops = 2,
  selectedAutoChannels: Array<{ id: string; label: string }> = []
): string {
  const inline = extractComposerAtMentions(draft, members);
  const modeSuffix =
    workflowMode === "review"
      ? " · Review flow (draft → review → final)"
      : workflowMode === "a2a_relay"
        ? ` · A2A relay (up to ${maxRelayHops} hops)`
        : "";
  if (inline.hasMention) {
    if (inline.isAll) {
      return `Detected @all: forwarding to all members with queue-based rate limiting${modeSuffix}`;
    }
    const inlineCats = new Set(
      inline.targets
        .map((tk) => members.find((m) => sameAccountKey(m.key, tk))?.categoryId)
        .filter((x): x is string => Boolean(x))
    );
    const extraAuto = selectedAutoChannels.filter((c) => !inlineCats.has(c.id));
    if (workflowMode === "review") {
      const reviewLabels = [
        ...inline.labels.map((l) => `@${l}`),
        ...extraAuto.map((c) => `${c.label} (automatically)`),
      ];
      if (reviewLabels.length >= 2) {
        return `Detected @ in message; review workflow order: ${formatReviewStageChain(reviewLabels)}`;
      }
    }
    if (extraAuto.length > 0) {
      return `Detected @ in message: ${inline.labels.map((label) => `@${label}`).join(", ")}; will also forward to ${extraAuto
        .map((c) => `${c.label} (auto-select)`)
        .join(", ")}${modeSuffix}`;
    }
    return `Detected @ in message: ${inline.labels.map((label) => `@${label}`).join(", ")}; will forward only to mentioned members${modeSuffix}`;
  }
  const hasExplicit = selectedTargets.length > 0;
  const hasAuto = selectedAutoChannels.length > 0;
  if (hasExplicit || hasAuto) {
    const parts: string[] = [];
    for (const t of selectedTargets) {
      parts.push(
        `@${members.find((m) => sameAccountKey(m.key, t))?.alias ?? t.uuid.slice(0, 6)}`
      );
    }
    for (const ac of selectedAutoChannels) {
      parts.push(`${ac.label} (auto-select by quota)`);
    }
    if (workflowMode === "review" && parts.length >= 2) {
      return `Review workflow order: ${formatReviewStageChain(parts)}`;
    }
    return `Send only to ${parts.join(", ")}${modeSuffix}`;
  }
  if (workflowMode === "review") {
    return "Review workflow mode: run members sequentially (Draft → cross-review → final synthesis); click members above in order or mention them in that order to customize the sequence.";
  }
  if (workflowMode === "a2a_relay") {
    return `A2A relay mode: a member reply containing @member automatically triggers the next hop (limit ${maxRelayHops} hops)`;
  }
  return "Send to all members (type @ to mention someone, Enter to send, Shift+Enter for a new line)";
}

function renderGroupMiddleContent(state: ManagerSnapshot, provider: ProviderInfo): string {
  const noticeHtml = renderNoticeBarHtml(state);

  const extCount = (state.externalAgents ?? []).length;

  const listBody =
    state.groupChats.length === 0
      ? `
        <div class="empty-list">
          <div class="empty-icon-circle">${ICON_GROUP}</div>
          <div>No group chats yet</div>
          <div>Click “+ Create group chat” in the top right to collaborate with a mix of web accounts and API / CLI members</div>
        </div>
      `
      : state.groupChats
          .map((g) => {
            const active = state.activeGroupId === g.id;
            const hasNeedsAuth = groupHasNeedsAuth(g);
            const isStreaming = g.messages.some(
              (m) => m.status === "queued" || m.status === "sending" || m.status === "streaming"
            );
            const lastMsg = g.messages[g.messages.length - 1];
            const lastSenderName = lastMsg
              ? resolveGroupMessageSenderName(state, lastMsg)
              : "";
            const preview = lastMsg
              ? lastMsg.status === "needs_auth"
                ? `[Authorization needed] ${lastSenderName}`
                : lastMsg.role === "user"
                  ? `Me: ${lastMsg.content}`
                  : lastMsg.status === "queued"
                    ? `${lastSenderName}: Queued; waiting for a reply…`
                    : lastMsg.content
                      ? `${lastSenderName}: ${lastMsg.content}`
                      : `${lastSenderName} is replying…`
              : `${g.members.length} members · Click to start a group chat`;

            const avatarStack = g.members
              .slice(0, 3)
              .map((m) => {
                const meta = resolveMemberMeta(state, m);
                return renderMemberAvatarNode(
                  state,
                  meta.acc,
                  meta.alias || "Member",
                  "group-mini-avatar",
                  meta.ext?.kind
                );
              })
              .join("");

            return `
              <div class="group-row ${active ? "active" : ""}" data-select-group-id="${escapeHtml(g.id)}">
                <div class="group-avatar-stack">
                  ${avatarStack || `<div class="avatar custom group-mini-avatar">Group</div>`}
                </div>
                <div class="group-row-meta">
                  <div class="group-row-top">
                    <span class="account-alias">${escapeHtml(g.name)}</span>
                    <span class="group-count-pill">${g.members.length} people</span>
                    ${hasNeedsAuth ? `<span class="quota-warning-badge low">Authorization needed</span>` : isStreaming ? `<span class="loading-status-badge">Replying</span>` : ""}
                  </div>
                  <div class="group-row-preview">${escapeHtml(preview)}</div>
                </div>
                <div class="row-ops">
                  <button class="action-icon-btn" data-edit-group-id="${escapeHtml(g.id)}" title="Edit group members and name" type="button">${ICON_EDIT}</button>
                  <button class="action-icon-btn danger" data-delete-group-id="${escapeHtml(g.id)}" title="Delete group chat" type="button">${ICON_TRASH}</button>
                </div>
              </div>
            `;
          })
          .join("");

  return `
    <div class="column-header">
      <div class="provider-title-wrap">
        <span class="provider-title">Multi-account group chat</span>
        ${state.groupChats.length > 0 ? `<span class="count-badge">${state.groupChats.length}</span>` : ""}
      </div>
      <div class="header-actions">
        ${isMobilePlatform(state.platform) ? `<button id="settings-btn" class="ghost-icon-btn" type="button" title="Settings">${ICON_SETTINGS}</button>` : ""}
        <button id="manage-external-agents-btn" class="icon-btn ext-header-btn" type="button" title="Manage direct OpenAI API and local CLI members">API/CLI${extCount > 0 ? ` (${extCount})` : ""}</button>
        <button id="create-group-btn" class="icon-btn primary" type="button">+ Create group chat</button>
      </div>
    </div>
    ${noticeHtml}
    <div class="account-list">${listBody}</div>
    ${renderDownloadToast()}
    ${renderModal(state, provider)}
  `;
}

function getLatestRoundCompletedReplies(
  state: ManagerSnapshot,
  group: GroupChatRecord
): { userText: string; replies: Array<{ speaker: string; text: string }> } | null {
  let lastUserIdx = -1;
  for (let i = group.messages.length - 1; i >= 0; i -= 1) {
    if (group.messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return null;
  const replies = group.messages
    .slice(lastUserIdx + 1)
    .filter((m) => m.role === "assistant" && m.status === "done" && m.content.trim().length > 0)
    .map((m) => ({
      speaker: resolveGroupMessageSenderName(state, m),
      text: m.content.trim(),
    }));
  if (replies.length === 0) return null;
  return { userText: group.messages[lastUserIdx].content.trim(), replies };
}

function renderGroupRightStage(state: ManagerSnapshot): string {
  const activeGroup = state.activeGroupId
    ? state.groupChats.find((g) => g.id === state.activeGroupId)
    : undefined;

  if (!activeGroup) {
    return `
      <main class="right-placeholder">
        <div class="stage-card">
          <div class="stage-logo-tile group-stage-icon">${ICON_GROUP}</div>
          <div class="placeholder-title">Create your cross-service AI group chat</div>
          <div class="placeholder-desc">Combine Muse and Cue web accounts with OpenAI API / local CLI members in one group, with parallel, review workflow, A2A relay, and dedicated conversation binding built in.</div>
          <div class="stage-card-actions">
            <button id="stage-create-group-btn" class="btn primary" type="button">+ Create group chat</button>
          </div>
        </div>
      </main>
    `;
  }

  const workflowMode: GroupWorkflowMode = activeGroup.workflowMode ?? "parallel";
  const maxRelayHops = activeGroup.maxRelayHops ?? 2;
  const draftVal = groupDrafts[activeGroup.id] ?? "";
  const selectedTargets = (groupTargets[activeGroup.id] ?? []).filter((t) =>
    activeGroup.members.some((m) => sameAccountKey(m, t))
  );
  const memberEntries = activeGroup.members.map((m) => {
    const meta = resolveMemberMeta(state, m);
    const isNeedsAuth = activeGroup.messages.some(
      (msg) =>
        msg.status === "needs_auth" && msg.sender && sameAccountKey(msg.sender, m)
    );
    const isBusy = activeGroup.messages.some(
      (msg) =>
        (msg.status === "queued" || msg.status === "sending" || msg.status === "streaming") &&
        msg.sender &&
        sameAccountKey(msg.sender, m)
    );
    const hasBinding = !meta.isExternal && Boolean(
      (activeGroup.threadBindings ?? []).some((tb) => sameAccountKey(tb.member, m))
    );
    return {
      key: m,
      isExternal: meta.isExternal,
      acc: meta.acc,
      ext: meta.ext,
      providerShort: meta.providerShort,
      alias: meta.alias,
      loggedOut: meta.loggedOut,
      warm: meta.warm,
      isNeedsAuth,
      isBusy,
      hasBinding,
    };
  });

  const targetCategories = groupByMemberCategory(
    state,
    memberEntries.filter((m) => !m.loggedOut)
  );
  const explicitTargetCats = new Set(
    selectedTargets.map((t) => resolveMemberCategory(state, t).id)
  );
  const selectedAutoIds = (groupAutoChannels[activeGroup.id] ?? []).filter(
    (catId) =>
      !explicitTargetCats.has(catId) &&
      targetCategories.some((c) => c.id === catId && c.items.length >= 2)
  );
  if ((groupAutoChannels[activeGroup.id] ?? []).length !== selectedAutoIds.length) {
    groupAutoChannels[activeGroup.id] = selectedAutoIds;
  }
  const selectedAutoChannels = selectedAutoIds
    .map((id) => {
      const cat = targetCategories.find((c) => c.id === id);
      return cat ? { id: cat.id, label: cat.label } : null;
    })
    .filter((x): x is { id: string; label: string } => Boolean(x));

  const groupAliasCounts = new Map<string, number>();
  for (const m of memberEntries) {
    const k = m.alias.trim().toLowerCase();
    groupAliasCounts.set(k, (groupAliasCounts.get(k) ?? 0) + 1);
  }
  const memberAliases = memberEntries.flatMap((m) => {
    const tag = memberProviderTag(m.key.providerId);
    return [`${m.alias}(${tag})`, `${tag}:${m.alias}`, m.alias];
  });
  const composerMembers = memberEntries.map((m) => ({
    key: m.key,
    alias: m.alias,
    providerShort: memberProviderTag(m.key.providerId),
    categoryId: resolveMemberCategory(state, m.key).id,
  }));
  const targetHint = formatComposerHintText(
    draftVal,
    selectedTargets,
    composerMembers,
    workflowMode,
    maxRelayHops,
    selectedAutoChannels
  );
  const knowledgeCount =
    (activeGroup.sharedContext?.trim() ? 1 : 0) +
    (activeGroup.sharedSkills ?? []).filter((s) => s.enabled).length;
  const canPinRound = Boolean(getLatestRoundCompletedReplies(state, activeGroup));

  const groupQ = groupSearchQuery.trim().toLowerCase();
  const visibleGroupMessages = groupQ
    ? activeGroup.messages.filter(
        (m) =>
          m.content.toLowerCase().includes(groupQ) ||
          (m.senderName ?? "").toLowerCase().includes(groupQ)
      )
    : activeGroup.messages;

  let prevGroupMsgMs: number | null = null;
  const msgsHtml =
    activeGroup.messages.length === 0
      ? `
        <div class="group-empty-chat">
          <div class="group-empty-title">Group chat is ready</div>
          <div class="group-empty-desc">Switch between “Parallel,” “Review workflow,” or “A2A relay” below; type @ to search for a member, and web members will be automatically bound to a dedicated conversation.</div>
        </div>
      `
      : visibleGroupMessages.length === 0
        ? `
          <div class="group-empty-chat">
            <div class="group-empty-title">No matching messages</div>
            <div class="group-empty-desc">No results for “${escapeHtml(groupSearchQuery)}”.</div>
          </div>
        `
        : visibleGroupMessages
            .map((msg: GroupChatMessage) => {
            const showTimeDivider = shouldShowChatTimeDivider(prevGroupMsgMs, msg.createdAtMs);
            prevGroupMsgMs = msg.createdAtMs;
            const timeDividerHtml = showTimeDivider
              ? `<div class="chat-time-divider"><span>${escapeHtml(formatChatDividerTime(msg.createdAtMs))}</span></div>`
              : "";
            if (msg.role === "user") {
              const targetSummary =
                msg.targets.length > 0 && msg.targets.length < activeGroup.members.length
                  ? `<div class="group-msg-targets">@${msg.targets
                      .map((t) => {
                        const meta = resolveMemberMeta(state, t);
                        const isDup =
                          (groupAliasCounts.get(meta.alias.trim().toLowerCase()) ?? 0) > 1;
                        return isDup
                          ? `${displayMemberAlias(meta)} (${memberProviderTag(t.providerId)})`
                          : displayMemberAlias(meta);
                      })
                      .map(escapeHtml)
                      .join(" · @")}</div>`
                  : "";
              return `
                ${timeDividerHtml}
                <div class="group-msg user" data-msg-id="${escapeHtml(msg.id)}">
                  <div class="group-msg-user-col">
                    <div class="group-bubble user">
                      ${targetSummary}
                      <div class="group-msg-text md-rendered">${renderMessageTextWithMentions(msg.content, memberAliases)}</div>
                      <div class="group-save-ctx-wrap">
                        <button class="group-pin-icon-btn" data-copy-group-msg-id="${escapeHtml(msg.id)}" data-tooltip="Copy message" aria-label="Copy message" type="button">${ICON_COPY}</button>
                        <button class="group-pin-icon-btn" data-pin-msg-id="${escapeHtml(msg.id)}" data-tooltip="Save to shared context" aria-label="Save to shared context" type="button">${ICON_PIN}</button>
                      </div>
                    </div>
                  </div>
                  ${renderUserAvatarHtml()}
                </div>
              `;
            }

            const senderKey = msg.sender;
            const meta = senderKey ? resolveMemberMeta(state, senderKey) : null;
            const senderDisplayName = resolveGroupMessageSenderName(state, msg);
            const jumpAttrs = senderKey
              ? meta?.isExternal
                ? `data-open-ext-agent-id="${escapeHtml(senderKey.uuid)}"`
                : `data-jump-provider="${escapeHtml(senderKey.providerId)}" data-jump-uuid="${escapeHtml(senderKey.uuid)}"`
              : "";
            const statusPill =
              msg.status === "queued"
                ? `<span class="group-status-pill queued">Queued</span>`
                : msg.status === "sending"
                  ? `<span class="group-status-pill sending">Thinking…</span>`
                  : msg.status === "streaming"
                    ? `<span class="group-status-pill streaming">Typing…</span>`
                    : msg.status === "needs_auth"
                      ? `<span class="group-status-pill warn">Sign in again</span>`
                      : msg.status === "error"
                        ? `<span class="group-status-pill err">Sending blocked</span>`
                        : "";
            const stagePill = msg.stageLabel
              ? `<span class="group-stage-pill">${escapeHtml(msg.stageLabel)}</span>`
              : "";

            const mediaItems = msg.media ?? [];
            const mediaHtml =
              mediaItems.length > 0
                ? `<div class="group-msg-media">
                    ${mediaItems
                      .map((m) => {
                        if (m.kind === "image") {
                          return `<a class="group-media-img-link" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(m.name || "Click to view full size")}"><img class="group-media-img" src="${escapeHtml(m.url)}" alt="${escapeHtml(m.name || "Generated image")}" loading="lazy" /></a>`;
                        }
                        if (m.kind === "video") {
                          return `<video class="group-media-video" src="${escapeHtml(m.url)}" controls preload="metadata"></video>`;
                        }
                        return `<a class="group-media-file" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.name || "View attachment")}</a>`;
                      })
                      .join("")}
                  </div>`
                : "";

            const bodyContent =
              msg.content.trim() || mediaHtml
                ? `${msg.content.trim() ? `<div class="group-msg-text md-rendered">${renderMessageTextWithMentions(msg.content, memberAliases)}</div>` : ""}${mediaHtml}`
                : msg.status === "queued"
                  ? `<div class="group-msg-pending">Coordinating member order. They will join shortly…</div>`
                  : msg.status === "sending"
                    ? `<div class="group-msg-pending">Question received. Organizing thoughts…</div>`
                    : msg.status === "streaming"
                      ? `<div class="group-msg-pending">Typing a reply…</div>`
                      : "";

            const canSyncReply = Boolean(
              senderKey &&
                !meta?.isExternal &&
                msg.status !== "queued" &&
                msg.status !== "sending" &&
                msg.status !== "streaming"
            );
            const isSyncing = syncingMsgIds.has(msg.id);
            const syncBtnHtml = canSyncReply
              ? `<button class="group-pin-icon-btn ${isSyncing ? "is-spinning" : ""}" data-sync-msg-id="${escapeHtml(msg.id)}" data-tooltip="Sync latest reply (without resending)" aria-label="Sync latest reply" type="button" ${isSyncing ? "disabled" : ""}>${ICON_REFRESH}</button>`
              : "";
            const pinBtnHtml = msg.content.trim()
              ? `<button class="group-pin-icon-btn" data-pin-msg-id="${escapeHtml(msg.id)}" data-tooltip="Save to shared context" aria-label="Save to shared context" type="button">${ICON_PIN}</button>`
              : "";
            const copyBtnHtml = msg.content.trim()
              ? `<button class="group-pin-icon-btn" data-copy-group-msg-id="${escapeHtml(msg.id)}" data-tooltip="Copy message" aria-label="Copy message" type="button">${ICON_COPY}</button>`
              : "";
            const pinHoverAction =
              syncBtnHtml || pinBtnHtml || copyBtnHtml
                ? `<div class="group-save-ctx-wrap ${isSyncing ? "is-active" : ""}">${copyBtnHtml}${syncBtnHtml}${pinBtnHtml}</div>`
                : "";

            const authCard =
              msg.status === "needs_auth"
                ? `
                  <div class="group-auth-card">
                    <span>${escapeHtml(msg.error || "A security authorization prompt was detected. Switch to that account, confirm, then retry.")}</span>
                    <div class="group-error-ops">
                      <button class="mini-btn primary-text" data-retry-msg-id="${escapeHtml(msg.id)}" type="button">Retry</button>
                      ${canSyncReply ? `<button class="mini-btn" data-sync-msg-id="${escapeHtml(msg.id)}" type="button" ${isSyncing ? "disabled" : ""}>${isSyncing ? "Syncing…" : "Sync reply"}</button>` : ""}
                      ${senderKey ? `<button class="mini-btn warn-btn" type="button" ${jumpAttrs}>Go to that account to authorize →</button>` : ""}
                    </div>
                  </div>
                `
                : msg.status === "error" && msg.error
                  ? `
                    <div class="group-error-box">
                      <span>${escapeHtml(msg.error)}</span>
                      <div class="group-error-ops">
                        <button class="mini-btn primary-text" data-retry-msg-id="${escapeHtml(msg.id)}" type="button">Retry</button>
                        ${canSyncReply ? `<button class="mini-btn" data-sync-msg-id="${escapeHtml(msg.id)}" type="button" ${isSyncing ? "disabled" : ""}>${isSyncing ? "Syncing…" : "Sync reply"}</button>` : ""}
                        ${senderKey ? `<button class="mini-btn" type="button" ${jumpAttrs}>${meta?.isExternal ? "Check configuration" : "Go to view"}</button>` : ""}
                      </div>
                    </div>
                  `
                  : "";

            return `
              ${timeDividerHtml}
              <div class="group-msg assistant">
                <button class="group-msg-avatar-btn" type="button" title="${meta?.isExternal ? `Click to edit configuration for “${escapeHtml(senderDisplayName)}”` : `Click to switch to the native conversation page for “${escapeHtml(senderDisplayName)}”`}" ${jumpAttrs}>
                  ${renderMemberAvatarNode(state, meta?.acc, senderDisplayName, "", meta?.ext?.kind)}
                </button>
                <div class="group-msg-col">
                  <div class="group-msg-head">
                    <span class="group-msg-name">${escapeHtml(senderDisplayName)}</span>
                    ${meta ? `<span class="group-provider-tag">${escapeHtml(meta.providerShort)}</span>` : ""}
                    ${msg.autoRoutedChannel ? `<span class="group-auto-pill" title="Auto-selected by channel based on remaining quota">Auto-select</span>` : ""}
                    ${stagePill}
                    ${statusPill}
                  </div>
                  <div class="group-bubble assistant ${msg.status === "needs_auth" ? "needs-auth" : msg.status === "error" ? "has-error" : ""}">
                    ${bodyContent}
                    ${authCard}
                    ${pinHoverAction}
                  </div>
                </div>
              </div>
            `;
          })
          .join("");

  return `
    <main class="group-chat-stage">
      <div class="group-chat-header">
        <div class="group-header-main">
          <div class="group-header-title-row">
            ${isMobilePlatform(state.platform) ? `<button id="mobile-group-back-btn" class="ghost-icon-btn mobile-group-back-btn" type="button" title="Back to group chats">←</button>` : ""}
            <h2 class="group-chat-title">${escapeHtml(activeGroup.name)}</h2>
            <span class="count-badge">${activeGroup.members.length} members</span>
            ${isMobilePlatform(state.platform) ? `
              <button id="group-toolbar-collapse-btn" class="ghost-icon-btn group-toolbar-collapse-btn" type="button" aria-controls="group-header-actions" aria-expanded="${mobileGroupToolbarCollapsed ? "false" : "true"}" aria-label="${mobileGroupToolbarCollapsed ? "Show group chat controls" : "Hide group chat controls"}" title="${mobileGroupToolbarCollapsed ? "Show group chat controls" : "Hide group chat controls"}">
                <span class="group-toolbar-collapse-icon ${mobileGroupToolbarCollapsed ? "" : "is-up"}" aria-hidden="true">${ICON_CHEVRON_DOWN}</span>
              </button>
            ` : ""}
          </div>
          <div class="group-member-bar">
            ${groupByMemberCategory(state, memberEntries)
              .map(
                (cat) => `
                  <div class="member-category-group">
                    <span class="member-category-badge" title="${escapeHtml(cat.label)}" aria-label="${escapeHtml(cat.label)}">${renderCategoryIcon(state, cat)}</span>
                    ${cat.items
                      .map((m) => {
                        const chipAttrs = m.isExternal
                          ? `data-open-ext-agent-id="${escapeHtml(m.key.uuid)}"`
                          : `data-jump-provider="${escapeHtml(m.key.providerId)}" data-jump-uuid="${escapeHtml(m.key.uuid)}"`;
                        const chipTitle = m.isExternal
                          ? `Click to edit direct connection settings for “${escapeHtml(m.alias)}”`
                          : m.hasBinding
                            ? `Bound to a group-specific conversation · Click to open “${escapeHtml(m.alias)}” (${escapeHtml(cat.label)}) page`
                            : `Click to open the native conversation page for “${escapeHtml(m.alias)}” (${escapeHtml(cat.label)})`;
                        return `
                          <button
                            class="group-member-chip ${m.isNeedsAuth ? "warn" : m.isBusy ? "busy" : m.loggedOut ? "offline" : m.warm ? "warm" : ""}"
                            ${chipAttrs}
                            title="${chipTitle}"
                            type="button"
                          >
                            <span class="group-chip-dot"></span>
                            <span class="group-chip-name">${escapeHtml(m.alias)}</span>
                            ${m.hasBinding ? `<span class="group-chip-provider">Session</span>` : ""}
                          </button>
                        `;
                      })
                      .join("")}
                  </div>
                `
              )
              .join("")}
          </div>
        </div>
        <div id="group-header-actions" class="group-header-actions ${isMobilePlatform(state.platform) && mobileGroupToolbarCollapsed ? "is-collapsed" : ""}">
          ${newTopicConfirmGroupId === activeGroup.id
            ? `
              <div class="new-topic-confirm">
                <span class="new-topic-confirm-label">Start a new topic:</span>
                <button id="group-new-topic-keep-btn" class="btn primary" type="button" title="Clear history and start a new conversation for each web member, keeping shared context and skills">Keep shared context</button>
                <button id="group-new-topic-clean-btn" class="btn" type="button" title="Clear history and shared context, and start new conversations for each web member (skills and roles are kept)">Clear all</button>
                <button id="group-new-topic-cancel-btn" class="btn" type="button">Cancel</button>
              </div>
            `
            : `
          <button id="group-search-toggle-btn" class="btn ${groupSearchOpen ? "primary" : ""}" type="button" title="Search group chat messages">${ICON_SEARCH}</button>
          <button id="group-export-md-btn" class="btn" type="button" title="Export as Markdown" ${activeGroup.messages.length === 0 ? "disabled" : ""}>${ICON_EXPORT}</button>
          <button id="group-new-topic-btn" class="btn" type="button" title="Clear history and start a fresh native chat with all web-view members">New topic</button>
          ${canPinRound ? `<button id="group-pin-round-btn" class="btn knowledge-btn" type="button" title="Summarize the latest completed replies and add them to shared context">${ICON_PIN}<span>Save round summary</span></button>` : ""}
          <button id="group-knowledge-btn" class="btn knowledge-btn" type="button">Shared context &amp; skills${knowledgeCount > 0 ? `<span class="count-badge">${knowledgeCount}</span>` : ""}</button>
          <button id="group-edit-members-btn" class="btn" type="button">Edit members</button>
          <button id="group-clear-msgs-btn" class="btn" type="button" ${activeGroup.messages.length === 0 ? "disabled" : ""}>Clear history</button>
            `}
        </div>
      </div>
      ${
        groupSearchOpen
          ? `<div class="chat-search-bar">
              <input id="group-search-input" class="chat-search-input" placeholder="Search group chat messages or member names…" value="${escapeHtml(groupSearchQuery)}" />
              ${groupQ ? `<span class="chat-search-count">${visibleGroupMessages.length} / ${activeGroup.messages.length} matches</span>` : ""}
              <button id="group-search-clear-btn" class="mini-link-btn" type="button">Close</button>
            </div>`
          : ""
      }
      <div class="group-messages" data-chat-scroll-key="group:${escapeHtml(activeGroup.id)}">${msgsHtml}</div>
      <div class="group-composer">
        <div class="group-workflow-bar">
          <div class="workflow-mode-group">
            <span class="workflow-label">Mode</span>
            <button class="workflow-mode-btn ${workflowMode === "parallel" ? "active" : ""}" data-workflow-mode="parallel" type="button">Parallel</button>
            <button class="workflow-mode-btn ${workflowMode === "review" ? "active" : ""}" data-workflow-mode="review" type="button">Review workflow</button>
            <button class="workflow-mode-btn ${workflowMode === "a2a_relay" ? "active" : ""}" data-workflow-mode="a2a_relay" type="button">A2A relay</button>
          </div>
          ${workflowMode === "a2a_relay" ? `
            <div class="workflow-hops-group">
              <span class="workflow-label">Relay limit</span>
              <button class="workflow-hop-btn ${maxRelayHops === 1 ? "active" : ""}" data-relay-hops="1" type="button">1 hop</button>
              <button class="workflow-hop-btn ${maxRelayHops === 2 ? "active" : ""}" data-relay-hops="2" type="button">2 hops</button>
              <button class="workflow-hop-btn ${maxRelayHops === 3 ? "active" : ""}" data-relay-hops="3" type="button">3 hops</button>
            </div>
          ` : ""}
        </div>
        <div class="group-target-chips grouped">
          <button class="group-target-chip ${selectedTargets.length === 0 && selectedAutoIds.length === 0 ? "active" : ""}" data-group-target="all" type="button">All members</button>
          ${targetCategories
            .map((cat) => {
              const allCatSelected =
                cat.items.length > 0 &&
                cat.items.every((m) => selectedTargets.some((t) => sameAccountKey(t, m.key)));
              const isAutoActive = selectedAutoIds.includes(cat.id);
              const autoBtnHtml =
                cat.items.length >= 2
                  ? `<button
                      class="group-target-chip target-auto-chip ${isAutoActive ? "active" : ""}"
                      data-group-target-auto="${escapeHtml(cat.id)}"
                      title="${escapeHtml(cat.label)} Automatically rotate selections based on remaining quota (mutually exclusive with specifically @-mentioning this category)"
                      type="button"
                    >Automatically</button>`
                  : "";
              return `
                <div class="target-category-group">
                  <button
                    class="target-category-badge ${allCatSelected || isAutoActive ? "active" : ""}"
                    data-group-target-cat="${escapeHtml(cat.id)}"
                    title="${escapeHtml(cat.label)} · Click to select or deselect all members in this category"
                    aria-label="${escapeHtml(cat.label)}"
                    type="button"
                  >${renderCategoryIcon(state, cat)}</button>
                  <div class="target-category-items">
                    ${autoBtnHtml}
                    ${cat.items
                      .map((m) => {
                        const selectedIdx = selectedTargets.findIndex((t) =>
                          sameAccountKey(t, m.key)
                        );
                        const activeTarget = selectedIdx >= 0;
                        const orderPrefix =
                          workflowMode === "review" && activeTarget
                            ? `${selectedIdx + 1}·`
                            : "";
                        return `
                          <button
                            class="group-target-chip ${activeTarget ? "active" : ""}"
                            data-group-target-provider="${escapeHtml(m.key.providerId)}"
                            data-group-target-uuid="${escapeHtml(m.key.uuid)}"
                            type="button"
                          >${orderPrefix}@${escapeHtml(m.alias)}</button>
                        `;
                      })
                      .join("")}
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
        <div id="group-target-hint" class="group-composer-hint">${escapeHtml(targetHint)}</div>
        <div class="group-input-wrap">
          <div id="group-mention-menu" class="group-mention-menu" hidden></div>
          <div id="group-slash-menu" class="group-mention-menu slash-menu" hidden></div>
          <div class="group-input-row">
            <button id="group-template-btn" class="btn direct-attach-btn" type="button" title="Prompt shortcuts (type / to open)">${ICON_TEMPLATE}</button>
            <textarea
              id="group-chat-input"
              class="group-chat-input"
              rows="${isMobilePlatform(state.platform) ? 1 : 2}"
              maxlength="4000"
              placeholder="${isMobilePlatform(state.platform) ? "Type a message; use @ to mention a member…" : "Type a message; use @ to mention a member (Enter to send, Shift+Enter for a new line)"}"
            >${escapeHtml(draftVal)}</textarea>
            <button id="group-send-btn" class="btn primary group-send-btn" type="button" ${groupSending ? "disabled" : ""}>${groupSending ? "Sending…" : "Send"}</button>
          </div>
        </div>
      </div>
    </main>
  `;
}

function transitionMobileTabTo(next: MobileTab): void {
  if (mobileTab === next) return;
  const nav = document.querySelector<HTMLElement>(".mobile-bottom-nav");
  const indicator = nav?.querySelector<HTMLElement>(".mobile-nav-indicator");
  const currentRect =
    indicator?.getBoundingClientRect() ??
    nav?.querySelector<HTMLElement>(".mobile-nav-item.active")?.getBoundingClientRect();
  const navRect = nav?.getBoundingClientRect();
  const tabOrder: MobileTab[] = ["messages", "contacts", "me"];
  mobileTabTransition = {
    fromLeft: currentRect && navRect ? currentRect.left - navRect.left : 0,
    fromWidth: currentRect?.width ?? 0,
    direction: tabOrder.indexOf(next) > tabOrder.indexOf(mobileTab) ? 1 : -1,
  };
  mobileTab = next;
  writeMobileNavigationRoute({ kind: "root", tab: next }, true);
}

function readMobileNavigationRoute(state: unknown): MobileNavigationRoute | null {
  if (!state || typeof state !== "object") return null;
  const raw = (state as Record<string, unknown>)[MOBILE_NAVIGATION_STATE_KEY];
  if (!raw || typeof raw !== "object") return null;
  const route = raw as Record<string, unknown>;
  const tab = route.tab;
  if (tab !== "messages" && tab !== "contacts" && tab !== "me") return null;
  if (route.kind === "root") return { kind: "root", tab };
  if (route.kind === "appearance") return { kind: "appearance", tab };
  if (route.kind === "group" && typeof route.groupId === "string") {
    return { kind: "group", tab, groupId: route.groupId };
  }
  return null;
}

function writeMobileNavigationRoute(route: MobileNavigationRoute, replace: boolean): void {
  mobileNavigationRoute = route;
  if (!snapshot || !isMobilePlatform(snapshot.platform)) return;
  const currentState = window.history.state;
  const baseState =
    currentState && typeof currentState === "object"
      ? (currentState as Record<string, unknown>)
      : {};
  const nextState = { ...baseState, [MOBILE_NAVIGATION_STATE_KEY]: route };
  if (replace) {
    window.history.replaceState(nextState, "");
  } else {
    window.history.pushState(nextState, "");
  }
}

function restoreMobileNavigationRoute(
  route: MobileNavigationRoute,
  previous: MobileNavigationRoute
): void {
  mobileNavigationRoute = route;
  mobileTab = route.tab;
  mobileQuickMenuOpen = false;
  mobileGroupToolsOpen = false;
  appearanceThemeMenuOpen = false;
  mobileAppearanceOpen = route.kind === "appearance";

  if (route.kind === "root") {
    mobileGroupListOpen = true;
    mobileGroupStageEnterPending = false;
    mobileGroupListEnterPending = previous.kind === "group";
    render();
    return;
  }

  if (route.kind === "appearance") {
    appearanceReturnTab = route.tab;
    mobileGroupListOpen = true;
    mobileGroupStageEnterPending = false;
    mobileGroupListEnterPending = false;
    render();
    return;
  }

  mobileAppearanceOpen = false;
  mobileGroupListOpen = false;
  mobileGroupStageEnterPending = previous.kind !== "group";
  mobileGroupListEnterPending = false;
  viewMode = "groups";
  if (!snapshot) return;
  if (snapshot.activeGroupId !== route.groupId) {
    const groupId = route.groupId;
    void callCommand("select_group_chat", { groupId }).then((selected) => {
      if (
        !selected &&
        mobileNavigationRoute.kind === "group" &&
        mobileNavigationRoute.groupId === groupId
      ) {
        window.history.back();
      }
    });
  } else {
    render();
  }
}

function backMobileNavigation(fallback: MobileNavigationRoute): void {
  const currentRoute = readMobileNavigationRoute(window.history.state);
  if (currentRoute && currentRoute.kind !== "root") {
    window.history.back();
    return;
  }
  const previous = mobileNavigationRoute;
  writeMobileNavigationRoute(fallback, true);
  restoreMobileNavigationRoute(fallback, previous);
}

function initializeMobileNavigationHistory(): void {
  const initialRoute: MobileNavigationRoute = { kind: "root", tab: mobileTab };
  writeMobileNavigationRoute(initialRoute, true);
  window.addEventListener("popstate", (event) => {
    if (!snapshot || !isMobilePlatform(snapshot.platform)) return;
    if (mobileModalHistoryPopPending > 0) {
      mobileModalHistoryPopPending -= 1;
    } else if (modal.kind !== "none" && mobileModalHistoryDepth > 0) {
      mobileModalHistoryDepth -= 1;
      void setModal({ kind: "none" }, true);
    }
    const previous = mobileNavigationRoute;
    const savedRoute = readMobileNavigationRoute(event.state);
    const next = savedRoute ?? { kind: "root" as const, tab: mobileTab };
    if (!savedRoute) writeMobileNavigationRoute(next, true);
    restoreMobileNavigationRoute(next, previous);
  });
}

function render(): void {
  void renderMiddleContent;
  void renderGroupMiddleContent;
  const root = document.querySelector<HTMLElement>("#app");
  if (!root || !snapshot) return;
  const isInitialRender = root.dataset.initialized !== "true";
  saveChatMessageScrollPositions();

  const focusedInput = document.activeElement;
  const preservedInputIds = new Set([
    "modal-alias-input",
    "modal-proxy-input",
    "modal-timezone-input",
    "modal-shortcut-input",
    "modal-group-name-input",
    "modal-group-context-input",
    "modal-skill-name-input",
    "modal-skill-desc-input",
    "modal-skill-content-input",
    "modal-adapters-json-input",
    "ext-agent-name-input",
    "ext-agent-url-input",
    "ext-agent-key-input",
    "ext-agent-model-input",
    "ext-agent-cmd-input",
    "ext-agent-args-input",
    "ext-agent-workdir-input",
    "group-chat-input",
    "group-search-input",
    "cue-direct-input",
    "direct-search-input",
    "cue-token-input",
    "mobile-messages-search",
    "mobile-contact-search",
    "desktop-search-input",
    "custom-site-name",
    "custom-site-short",
    "custom-site-url",
    "custom-site-hosts",
    "tpl-shortcut-input",
    "tpl-title-input",
    "tpl-content-input",
    "pool-name-input",
    "pool-proxies-input",
    "pool-timezone-input",
    "pool-sub-url-input",
    "pool-sub-filter-input",
  ]);
  const accountInputSelection =
    (focusedInput instanceof HTMLInputElement || focusedInput instanceof HTMLTextAreaElement) &&
    preservedInputIds.has(focusedInput.id)
      ? {
          id: focusedInput.id,
          start: focusedInput.selectionStart,
          end: focusedInput.selectionEnd,
          direction: focusedInput.selectionDirection,
        }
      : null;

  const provider = currentProvider(snapshot);
  const isMobile = isMobilePlatform(snapshot.platform);
  const isGroupsView = viewMode === "groups";
  const anyGroupNeedsAuth = snapshot.groupChats.some(groupHasNeedsAuth);
  const hasAppUpdate = Boolean(updateState.result?.hasUpdate);
  const showMobileGroupStage =
    isMobile &&
    !mobileAppearanceOpen &&
    isGroupsView &&
    !mobileGroupListOpen &&
    Boolean(snapshot.activeGroupId && snapshot.groupChats.some((g) => g.id === snapshot!.activeGroupId));

  let tabTransition: MobileTabTransition | null = null;
  if (isMobile) {
    syncDesktopNoticeAutoDismiss(snapshot);
    if (showMobileGroupStage) {
      root.innerHTML = `
        <div class="mobile-shell wx-mobile${mobileGroupStageEnterPending ? " mobile-group-stage-enter" : isInitialRender ? " mobile-startup-enter" : ""}">
          ${renderGroupRightStage(snapshot)}
          ${renderDesktopNoticeToast(snapshot)}
          ${renderDownloadToast()}
          ${renderModal(snapshot, provider)}
        </div>
      `;
    } else {
      const filterTransitionDirection = mobileTab === "messages"
        ? mobileChatFilterTransitionDirection
        : null;
      mobileChatFilterTransitionDirection = null;
      const mobileBodyHtml = mobileAppearanceOpen
        ? renderMobileAppearancePage()
        : mobileTab === "messages"
          ? renderMobileMessagesTab(snapshot, filterTransitionDirection)
          : mobileTab === "me"
            ? renderMobileMeTab(snapshot)
          : renderMobileContactsTab(snapshot);
      tabTransition = mobileAppearanceOpen ? null : mobileTabTransition;
      mobileTabTransition = null;
      root.innerHTML = `
        <div class="mobile-shell mobile-im-shell wx-mobile${isInitialRender ? " mobile-startup-enter" : ""}">
          <div class="mobile-im-body${tabTransition ? ` mobile-tab-page-enter mobile-tab-page-enter-${tabTransition.direction > 0 ? "forward" : "backward"}` : ""}${mobileGroupListEnterPending ? " mobile-group-list-enter" : ""}">${mobileBodyHtml}</div>
          ${mobileAppearanceOpen ? "" : `
          <nav class="mobile-bottom-nav" aria-label="Main navigation">
            <span class="mobile-nav-indicator${tabTransition ? " is-moving" : ""}" aria-hidden="true"${tabTransition ? ` style="width:${tabTransition.fromWidth.toFixed(2)}px;transform:translate3d(${tabTransition.fromLeft.toFixed(2)}px,0,0)"` : ""}></span>
            <button class="mobile-nav-item ${mobileTab === "messages" ? "active" : ""} ${tabTransition && mobileTab === "messages" ? "tab-selected" : ""}" data-mobile-tab="messages" type="button">
              <span class="mobile-nav-icon">${ICON_GROUP}${anyGroupNeedsAuth ? `<span class="warn-dot" aria-hidden="true"></span>` : ""}</span>
              <span class="mobile-nav-label">Messages</span>
            </button>
            <button class="mobile-nav-item ${mobileTab === "contacts" ? "active" : ""} ${tabTransition && mobileTab === "contacts" ? "tab-selected" : ""}" data-mobile-tab="contacts" type="button">
              <span class="mobile-nav-icon">${ICON_CONTACTS}</span>
              <span class="mobile-nav-label">Contacts</span>
            </button>
            <button class="mobile-nav-item ${mobileTab === "me" ? "active" : ""} ${tabTransition && mobileTab === "me" ? "tab-selected" : ""}" data-mobile-tab="me" type="button">
              <span class="mobile-nav-icon">${ICON_ME}${hasAppUpdate ? `<span class="update-dot" aria-hidden="true"></span>` : ""}</span>
              <span class="mobile-nav-label">Me</span>
            </button>
          </nav>
          `}
          ${renderDesktopNoticeToast(snapshot)}
          ${renderDownloadToast()}
          ${renderModal(snapshot, provider)}
        </div>
      `;
    }
  } else {
    syncDesktopNoticeAutoDismiss(snapshot);
    root.innerHTML = `
      <div class="desktop-shell wx-desktop-shell">
        ${renderDesktopLeftRail(snapshot)}
        ${renderDesktopMiddleColumn(snapshot, provider)}
        ${renderDesktopStageArea(snapshot, provider, isGroupsView)}
        ${renderDesktopNoticeToast(snapshot)}
        ${renderDownloadToast()}
        ${renderModal(snapshot, provider)}
      </div>
    `;
    applyDesktopSidebarDom(false);
    syncDesktopLeftPaneWidthToBackend(false);
  }

  root.dataset.initialized = "true";
  mobileGroupStageEnterPending = false;
  mobileGroupListEnterPending = false;

  if (isMobile && !showMobileGroupStage) {
    const nav = root.querySelector<HTMLElement>(".mobile-bottom-nav");
    const indicator = nav?.querySelector<HTMLElement>(".mobile-nav-indicator");
    const activeButton = nav?.querySelector<HTMLElement>(".mobile-nav-item.active");
    if (nav && indicator && activeButton) {
      const navRect = nav.getBoundingClientRect();
      const activeRect = activeButton.getBoundingClientRect();
      const targetLeft = activeRect.left - navRect.left;
      const targetWidth = activeRect.width;
      if (tabTransition) {
        void indicator.offsetWidth;
        requestAnimationFrame(() => {
          if (!indicator.isConnected) return;
          indicator.style.width = `${targetWidth}px`;
          indicator.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
        });
      } else {
        indicator.style.width = `${targetWidth}px`;
        indicator.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
      }
    }
  }

  syncMobileChatFilterIndicator();
  bindEvents(snapshot, provider);
  if (accountInputSelection) {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `#${accountInputSelection.id}`
    );
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(
      accountInputSelection.start,
      accountInputSelection.end,
      accountInputSelection.direction ?? undefined
    );
  }
  restoreChatMessageScrollPositions();
  shouldAnimateModal = false;
  if (
    activeQuotaHoverKey &&
    snapshot &&
    !isMobilePlatform(snapshot.platform) &&
    modal.kind === "none"
  ) {
    const colonIdx = activeQuotaHoverKey.indexOf(":");
    const hoverPid = colonIdx > 0 ? activeQuotaHoverKey.slice(0, colonIdx) : "";
    const hoverUuid = colonIdx > 0 ? activeQuotaHoverKey.slice(colonIdx + 1) : "";
    const hoveredStrip = Array.from(
      document.querySelectorAll<HTMLElement>("[data-quota-hover-provider][data-quota-hover-uuid]")
    ).find(
      (el) => el.dataset.quotaHoverProvider === hoverPid && el.dataset.quotaHoverUuid === hoverUuid
    );
    if (hoveredStrip) {
      showQuotaHoverPopover(hoveredStrip, true);
    } else {
      hideQuotaHoverPopover();
    }
  } else if (activeQuotaHoverKey) {
    hideQuotaHoverPopover();
  }
}

function showMobileAccountTapRipple(row: HTMLElement, event: MouseEvent): void {
  const bounds = row.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;

  const isKeyboardActivation = event.type === "click" && event.detail === 0;
  const x = isKeyboardActivation
    ? bounds.width / 2
    : Math.max(0, Math.min(bounds.width, event.clientX - bounds.left));
  const y = isKeyboardActivation
    ? bounds.height / 2
    : Math.max(0, Math.min(bounds.height, event.clientY - bounds.top));
  const radius = Math.ceil(Math.max(
    Math.hypot(x, y),
    Math.hypot(bounds.width - x, y),
    Math.hypot(x, bounds.height - y),
    Math.hypot(bounds.width - x, bounds.height - y)
  ));
  const diameter = radius * 2;
  const clip = document.createElement("span");
  clip.className = "mobile-account-tap-ripple";
  clip.setAttribute("aria-hidden", "true");
  clip.style.left = `${bounds.left}px`;
  clip.style.top = `${bounds.top}px`;
  clip.style.width = `${bounds.width}px`;
  clip.style.height = `${bounds.height}px`;
  clip.style.borderRadius = window.getComputedStyle(row).borderRadius;
  const wave = document.createElement("span");
  wave.className = "mobile-account-tap-ripple-wave";
  wave.style.width = `${diameter}px`;
  wave.style.height = `${diameter}px`;
  wave.style.left = `${x - radius}px`;
  wave.style.top = `${y - radius}px`;
  clip.appendChild(wave);
  document.body.appendChild(clip);
  window.setTimeout(() => clip.remove(), 300);
}

function findMobileAccountTapRippleRow(target: EventTarget | null): HTMLElement | null {
  const element = target instanceof Element ? target : null;
  if (!element || element.closest("button, a, input, select, textarea")) return null;
  return element.closest<HTMLElement>(
    ".wx-mobile .wx-mob-chat-row[data-mobile-message-order-item][data-switch-uuid], " +
    ".wx-mobile .qq-section[data-provider-section] [data-provider-id][data-switch-uuid], " +
    ".wx-mobile .qq-section[data-mobile-contact-section='groups'] .qq-group-item[data-select-group-id], " +
    ".wx-mobile .qq-section[data-mobile-contact-section='external'] .qq-ext-item[data-mobile-ext-chat-id]"
  );
}

let lastMobileAccountRipplePointerDown: { row: HTMLElement; at: number } | null = null;

document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !event.isPrimary) return;
  const row = findMobileAccountTapRippleRow(event.target);
  if (!row) return;
  showMobileAccountTapRipple(row, event);
  lastMobileAccountRipplePointerDown = { row, at: performance.now() };
}, true);

document.addEventListener("click", (event) => {
  if (event.button !== 0) return;
  const row = findMobileAccountTapRippleRow(event.target);
  if (!row) return;
  const alreadyShownOnPointerDown = lastMobileAccountRipplePointerDown?.row === row &&
    performance.now() - lastMobileAccountRipplePointerDown.at < 800;
  lastMobileAccountRipplePointerDown = null;
  if (!alreadyShownOnPointerDown) showMobileAccountTapRipple(row, event);
}, true);

function bindEvents(state: ManagerSnapshot, provider: ProviderInfo): void {
  const openSyncModal = async () => {
    if (modal.kind !== "none") return;
    let savedRelay = "";
    try {
      savedRelay = localStorage.getItem("maam_sync_relay_url") || "";
    } catch {
    }
    await setModal({
      kind: "sync",
      tab: "lan",
      includeProxy: false,
      selectedAccountKeys: state.accounts.map((a) => `${a.providerId}:${a.uuid}`),
      accountPickerExpanded: false,
      relayEnabled: false,
      relayUrlDraft: savedRelay || snapshot?.officialRelayUrl || "",
      lanSharePassDraft: "",
      lanShareInfo: null,
      lanPullAddrDraft: "",
      lanPullPassDraft: "",
      webdavUrlDraft: state.settings.webdav?.url ?? "",
      webdavUserDraft: state.settings.webdav?.username ?? "",
      webdavPassDraft: state.settings.webdav?.password ?? "",
      webdavFilenameDraft: state.settings.webdav?.filename || "maam-sync.maam",
      webdavSyncPassDraft: state.settings.webdav?.syncPassphrase ?? "",
      webdavAutoEnabled: Boolean(state.settings.webdav?.autoSyncEnabled),
      webdavAutoPullStartup: state.settings.webdav?.autoPullOnStartup ?? true,
      webdavAutoIntervalMins: state.settings.webdav?.autoPushIntervalMins ?? 15,
      webdavAutoIncludeProxy: Boolean(state.settings.webdav?.autoIncludeProxy),
      webdavHint: undefined,
      fileExportPassDraft: "",
      fileExportResult: null,
      fileImportJsonDraft: "",
      fileImportPassDraft: "",
      importSummary: null,
    });
  };

  const openAddModalForProvider = async (targetPid: ProviderId) => {
    await setModal({
      kind: "add",
      providerId: targetPid,
      draft: "",
      proxyDraft: "",
      proxyViaRelayDraft: false,
      proxyPoolIdDraft: "",
      proxyPoolNodeIdDraft: "",
      customUrlDraft: "",
      timezoneDraft: "",
      cookieDraft: "",
    });
  };

  const openAccountSession = async (targetPid: ProviderId, uuid: string) => {
    if (modal.kind !== "none" || state.conflicts.length > 0) return;
    clearUnreadForTarget(unreadKeyForAccount(targetPid, uuid));
    directTopicsOpen = false;
    if (
      viewMode === "provider" &&
      !state.activeGroupId &&
      state.activeAccount?.providerId === targetPid &&
      state.activeAccount?.uuid === uuid &&
      !isMobilePlatform(state.platform)
    ) {
      rerenderPreservingScroll();
      return;
    }
    const targetAccount = state.accounts.find(
      (a) => a.providerId === targetPid && a.uuid === uuid
    );
    const alreadyWarm = state.warmAccounts.some(
      (k) => k.providerId === targetPid && k.uuid === uuid
    );
    if (usesNativeDirectStage(targetAccount)) {
      cueStageError = "";
    }
    const ok = await callCommand(
      "switch_account",
      { providerId: targetPid, uuid },
      alreadyWarm || usesNativeDirectStage(targetAccount)
        ? null
        : { providerId: targetPid, uuid }
    );
    if (ok && isMobilePlatform(state.platform)) {
      const refreshed = snapshot?.accounts.find(
        (a) => a.providerId === targetPid && a.uuid === uuid
      );
      if (usesNativeDirectStage(refreshed)) {
        await setModal({ kind: "cue-auth", providerId: targetPid, uuid });
      }
    }
  };

  const openExternalDirectSession = async (ext: ExternalAgentRecord) => {
    const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
    clearUnreadForTarget(unreadKeyForAccount(pid, ext.id));
    directTopicsOpen = false;
    cueStageError = "";
    viewMode = "provider";
    const ok = await callCommand("switch_account", { providerId: pid, uuid: ext.id }, null);
    if (ok) {
      await setModal({ kind: "cue-auth", providerId: pid, uuid: ext.id });
    }
  };

  document.querySelectorAll<HTMLElement>("[data-mobile-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.mobileTab as MobileTab | undefined;
      if (!next || mobileTab === next) return;
      transitionMobileTabTo(next);
      mobileQuickMenuOpen = false;
      mobileGroupToolsOpen = false;
      mobileGroupListOpen = true;
      render();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-toggle-qq-group]").forEach((head) => {
    head.addEventListener("click", () => {
      const groupKey = head.dataset.toggleQqGroup;
      if (!groupKey || mobileContactQuery.trim()) return;
      const collapsed = !mobileCollapsedGroups.has(groupKey);
      if (mobileCollapsedGroups.has(groupKey)) {
        mobileCollapsedGroups.delete(groupKey);
      } else {
        mobileCollapsedGroups.add(groupKey);
      }
      saveCollapsedMobileGroups();
      head.setAttribute("aria-expanded", String(!collapsed));
      head.querySelector<HTMLElement>(".qq-chevron")?.classList.toggle("collapsed", collapsed);
      head.parentElement
        ?.querySelector<HTMLElement>(":scope > .qq-section-body")
        ?.classList.toggle("is-collapsed", collapsed);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-mobile-contact-section]").forEach((section) => {
    const handle = section.querySelector<HTMLElement>(".qq-section-head");
    const list = section.closest<HTMLElement>(".qq-group-list");
    if (!handle || !list) return;
    bindMobileLongPressReorder(
      section,
      handle,
      list,
      ".qq-section[data-mobile-contact-section]",
      (item) => item.dataset.mobileContactSection ?? null,
      (orderedKeys) => {
        mobileContactSectionOrder = orderedKeys;
        saveStringArrayStorage(MOBILE_CONTACT_SECTION_ORDER_KEY, orderedKeys);
      },
      () =>
        isMobilePlatform(state.platform) &&
        mobileTab === "contacts" &&
        modal.kind === "none" &&
        !busy &&
        state.conflicts.length === 0 &&
        !mobileContactQuery.trim() &&
        list.querySelectorAll("[data-mobile-contact-section]").length > 1
    );
  });

  document.querySelectorAll<HTMLElement>("[data-mobile-message-order-item]").forEach((row) => {
    const list = row.closest<HTMLElement>(".im-chat-list");
    if (!list) return;
    bindMobileLongPressReorder(
      row,
      row,
      list,
      ".wx-mob-chat-row[data-mobile-message-order-item]",
      (item) => item.dataset.mobileMessageOrderItem ?? null,
      (orderedKeys) => {
        mobileMessagesAccountOrder = orderedKeys;
        saveStringArrayStorage(MOBILE_MESSAGES_ACCOUNT_ORDER_KEY, orderedKeys);
      },
      () =>
        isMobilePlatform(state.platform) &&
        mobileTab === "messages" &&
        modal.kind === "none" &&
        !busy &&
        state.conflicts.length === 0 &&
        !mobileMessagesQuery.trim() &&
        list.querySelectorAll("[data-mobile-message-order-item]").length > 1
    );
  });

  document.querySelector("#mobile-quick-menu-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    mobileQuickMenuOpen = !mobileQuickMenuOpen;
    rerenderPreservingScroll();
  });

  document.querySelector("#mobile-quick-backdrop")?.addEventListener("click", () => {
    mobileQuickMenuOpen = false;
    rerenderPreservingScroll();
  });

  document.querySelectorAll<HTMLElement>("[data-quick-add-provider]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const targetPid = btn.dataset.quickAddProvider as ProviderId | undefined;
      mobileQuickMenuOpen = false;
      if (!targetPid) return;
      await openAddModalForProvider(targetPid);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-quick-action]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const action = btn.dataset.quickAction;
      mobileQuickMenuOpen = false;
      if (action === "create-group") {
        await openCreateGroupModal(state);
      } else if (action === "external") {
        await openExternalAgentsModal();
      } else if (action === "sync") {
        await openSyncModal();
      }
    });
  });

  const mobileMsgSearchInput = document.querySelector<HTMLInputElement>("#mobile-messages-search");
  mobileMsgSearchInput?.addEventListener("input", () => {
    mobileMessagesQuery = mobileMsgSearchInput.value;
    rerenderPreservingScroll();
  });

  const mobileChatScroll = document.querySelector<HTMLElement>(".mobile-im-scroll");
  if (mobileChatScroll && mobileTab === "messages") {
    bindMobileChatFilterSwipe(mobileChatScroll);
  }
  const mobileChatFilterBar = document.querySelector<HTMLElement>(".wx-chat-filter-bar.is-mobile");
  if (mobileChatFilterBar && mobileTab === "messages") {
    bindMobileChatFilterReorder(mobileChatFilterBar);
  }

  document.querySelector("#mobile-messages-search-clear")?.addEventListener("click", () => {
    mobileMessagesQuery = "";
    rerenderPreservingScroll();
  });

  const mobileSearchInput = document.querySelector<HTMLInputElement>("#mobile-contact-search");
  mobileSearchInput?.addEventListener("input", () => {
    mobileContactQuery = mobileSearchInput.value;
    rerenderPreservingScroll();
  });

  document.querySelector("#mobile-contact-search-clear")?.addEventListener("click", () => {
    mobileContactQuery = "";
    rerenderPreservingScroll();
  });

  document.querySelector("#mobile-goto-contacts-btn")?.addEventListener("click", () => {
    transitionMobileTabTo("contacts");
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-mobile-ext-chat-id]").forEach((row) => {
    row.addEventListener("click", async () => {
      if (modal.kind !== "none") return;
      const eid = row.dataset.mobileExtChatId;
      const ext = (state.externalAgents ?? []).find((e) => e.id === eid);
      if (ext) {
        await openExternalDirectSession(ext);
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.desktopTab as DesktopTab | undefined;
      if (!next || desktopTab === next) return;
      desktopTab = next;
      desktopQuickMenuOpen = false;
      rerenderPreservingScroll();
    });
  });

    document.querySelectorAll<HTMLElement>("[data-chat-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.chatFilter;
        if (!next) return;
        const selectionChanged = chatPlatformFilter !== next;
        saveScrollPosition();
        const bar = btn.closest<HTMLElement>(".wx-chat-filter-bar");
        if (bar) lastChatFilterBarScrollLeft = bar.scrollLeft;
        if (!selectionChanged) {
          pendingChatFilterIndicatorTransition = null;
          if (bar?.classList.contains("is-mobile")) {
            const edgeScrollTarget = getMobileChatFilterAutoScrollTarget(bar, btn, null);
            if (edgeScrollTarget !== null) {
              lastChatFilterBarScrollLeft = edgeScrollTarget;
              scrollMobileChatFilterTo(bar, edgeScrollTarget);
            }
          }
          return;
        }
        mobileChatFilterTransitionDirection = null;
        let mobileFilterDirection: 1 | -1 | null = null;
        if (bar?.classList.contains("is-mobile")) {
          const pills = Array.from(bar.querySelectorAll<HTMLElement>(".wx-chat-filter-pill"));
          const activeIndex = pills.findIndex((pill) => pill.classList.contains("active"));
          const nextIndex = pills.findIndex((pill) => pill.dataset.chatFilter === next);
          if (activeIndex >= 0 && nextIndex >= 0 && activeIndex !== nextIndex) {
            mobileFilterDirection = nextIndex > activeIndex ? 1 : -1;
            mobileChatFilterTransitionDirection = mobileFilterDirection;
          }
          const active = bar.querySelector<HTMLElement>(".wx-chat-filter-pill.active");
          if (active) {
            const activeRect = active.getBoundingClientRect();
            const barRect = bar.getBoundingClientRect();
            const viewportLeft = barRect.left + bar.clientLeft;
            const viewportRight = viewportLeft + bar.clientWidth;
            const visibleWidth = Math.max(
              0,
              Math.min(activeRect.right, viewportRight) - Math.max(activeRect.left, viewportLeft),
            );
            pendingChatFilterIndicatorTransition = {
              left: active.offsetLeft,
              width: active.offsetWidth,
              visible: visibleWidth >= activeRect.width * 0.75,
            };
          } else {
            pendingChatFilterIndicatorTransition = null;
          }
        }
        chatPlatformFilter = next;
        scrollOffsets["desktop:chats"] = 0;
        scrollOffsets["mobile:messages"] = 0;
        render();
        restoreScrollPosition();
        if (mobileFilterDirection !== null) {
          const renderedBar = document.querySelector<HTMLElement>(".wx-chat-filter-bar.is-mobile");
          if (renderedBar) {
            const renderedPills = Array.from(renderedBar.querySelectorAll<HTMLElement>(".wx-chat-filter-pill"));
            const renderedSelected = renderedPills.find((pill) => pill.dataset.chatFilter === next);
            const edgeScrollTarget = renderedSelected
              ? getMobileChatFilterAutoScrollTarget(renderedBar, renderedSelected, mobileFilterDirection)
              : null;
            if (edgeScrollTarget !== null) {
              lastChatFilterBarScrollLeft = edgeScrollTarget;
              scrollMobileChatFilterTo(renderedBar, edgeScrollTarget);
            }
          }
        }
    });
  });

  const desktopSearchInput = document.querySelector<HTMLInputElement>("#desktop-search-input");
  desktopSearchInput?.addEventListener("input", () => {
    desktopSearchQuery = desktopSearchInput.value;
    rerenderPreservingScroll();
  });

  document.querySelector("#desktop-search-clear")?.addEventListener("click", () => {
    desktopSearchQuery = "";
    rerenderPreservingScroll();
  });

  document.querySelector("#desktop-quick-plus-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    desktopQuickMenuOpen = !desktopQuickMenuOpen;
    rerenderPreservingScroll();
  });

  document.querySelector("#desktop-quick-backdrop")?.addEventListener("click", () => {
    desktopQuickMenuOpen = false;
    rerenderPreservingScroll();
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-quick-add]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const targetPid = btn.dataset.desktopQuickAdd as ProviderId | undefined;
      desktopQuickMenuOpen = false;
      if (!targetPid) return;
      await openAddModalForProvider(targetPid);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-add-provider]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const targetPid = btn.dataset.desktopAddProvider as ProviderId | undefined;
      if (!targetPid) return;
      await openAddModalForProvider(targetPid);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-quick-action]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const action = btn.dataset.desktopQuickAction;
      desktopQuickMenuOpen = false;
      if (action === "create-group") {
        await openCreateGroupModal(state);
      } else if (action === "custom-provider") {
        await setModal({
          kind: "custom-provider",
          nameDraft: "",
          shortNameDraft: "",
          entryUrlDraft: "",
          allowedHostsDraft: "",
        });
      } else if (action === "external") {
        await openExternalAgentsModal();
      } else if (action === "proxy-pool") {
        await openProxyPoolModal();
      } else if (action === "sync") {
        await openSyncModal();
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-toggle-desktop-group]").forEach((head) => {
    head.addEventListener("click", () => {
      const groupKey = head.dataset.toggleDesktopGroup;
      if (!groupKey) return;
      toggleDesktopCollapsedGroup(groupKey);
      rerenderPreservingScroll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-pin-id]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const itemId = btn.dataset.desktopPinId;
      if (!itemId) return;
      toggleDesktopPin(itemId);
      rerenderPreservingScroll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-desktop-ext-id]").forEach((row) => {
    row.addEventListener("click", async () => {
      if (modal.kind !== "none") return;
      const eid = row.dataset.desktopExtId;
      const ext = (state.externalAgents ?? []).find((e) => e.id === eid);
      if (!ext) return;
      const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
      clearUnreadForTarget(unreadKeyForAccount(pid, ext.id));
      directTopicsOpen = false;
      cueStageError = "";
      viewMode = "provider";
      await callCommand("switch_account", { providerId: pid, uuid: ext.id }, null);
    });
  });

  document.querySelector("#desktop-drawer-toggle-btn")?.addEventListener("click", () => {
    void setDesktopDrawerOpen(!desktopDrawerOpen);
  });

  document.querySelector("#desktop-drawer-close-btn")?.addEventListener("click", () => {
    void setDesktopDrawerOpen(false);
  });

  const syncDrawerIfNeeded = () => {
    if (!desktopDrawerOpen) return;
    const hasDrawerEl = Boolean(document.querySelector(".wx-detail-drawer"));
    if (canShowDesktopDrawer() !== hasDrawerEl) {
      rerenderPreservingScroll();
    }
  };

  document.querySelectorAll<HTMLButtonElement>("[data-toggle-desktop-pane]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const pane = btn.dataset.toggleDesktopPane;
      if (pane === "rail") {
        desktopSidebarLayout.railVisible = !desktopSidebarLayout.railVisible;
      } else if (pane === "list") {
        desktopSidebarLayout.listVisible = !desktopSidebarLayout.listVisible;
      } else {
        return;
      }
      saveDesktopSidebarLayout();
      applyDesktopSidebarDom(true);
      syncDesktopLeftPaneWidthToBackend(true);
      syncDrawerIfNeeded();
    });
  });

  const attachColResizer = (
    el: HTMLElement | null,
    onMove: (dx: number, startRail: number, startList: number) => void,
    onReset: () => void
  ) => {
    if (!el) return;
    el.addEventListener("dblclick", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onReset();
      saveDesktopSidebarLayout();
      applyDesktopSidebarDom(true);
      syncDesktopLeftPaneWidthToBackend(true);
      syncDrawerIfNeeded();
    });
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || modal.kind !== "none") return;
      ev.preventDefault();
      ev.stopPropagation();
      el.setPointerCapture(ev.pointerId);
      el.classList.add("dragging");
      document.body.classList.add("wx-col-resizing");
      const startX = ev.clientX;
      const startRail = desktopSidebarLayout.railWidth;
      const startList = desktopSidebarLayout.listWidth;
      const handleMove = (mv: PointerEvent) => {
        onMove(mv.clientX - startX, startRail, startList);
        applyDesktopSidebarDom(false);
        syncDesktopLeftPaneWidthToBackend(false);
      };
      const handleUp = () => {
        el.classList.remove("dragging");
        document.body.classList.remove("wx-col-resizing");
        el.removeEventListener("pointermove", handleMove);
        el.removeEventListener("pointerup", handleUp);
        el.removeEventListener("pointercancel", handleUp);
        saveDesktopSidebarLayout();
        applyDesktopSidebarDom(false);
        syncDesktopLeftPaneWidthToBackend(true);
        syncDrawerIfNeeded();
      };
      el.addEventListener("pointermove", handleMove);
      el.addEventListener("pointerup", handleUp);
      el.addEventListener("pointercancel", handleUp);
    });
  };

  attachColResizer(
    document.querySelector<HTMLElement>("#wx-rail-resizer"),
    (dx, startRail) => {
      const raw = startRail + dx;
      if (raw < DESKTOP_RAIL_COLLAPSE_THRESHOLD) {
        desktopSidebarLayout.railVisible = false;
      } else {
        desktopSidebarLayout.railVisible = true;
        desktopSidebarLayout.railWidth = Math.max(
          DESKTOP_RAIL_MIN_W,
          Math.min(DESKTOP_RAIL_MAX_W, Math.round(raw))
        );
      }
    },
    () => {
      desktopSidebarLayout.railVisible = true;
      desktopSidebarLayout.railWidth = DESKTOP_RAIL_DEFAULT_W;
    }
  );

  attachColResizer(
    document.querySelector<HTMLElement>("#wx-list-resizer"),
    (dx, _startRail, startList) => {
      const raw = startList + dx;
      if (raw < DESKTOP_LIST_COLLAPSE_THRESHOLD) {
        desktopSidebarLayout.listVisible = false;
      } else {
        desktopSidebarLayout.listVisible = true;
        desktopSidebarLayout.listWidth = Math.max(
          DESKTOP_LIST_MIN_W,
          Math.min(DESKTOP_LIST_MAX_W, Math.round(raw))
        );
      }
    },
    () => {
      desktopSidebarLayout.listVisible = true;
      desktopSidebarLayout.listWidth = DESKTOP_LIST_DEFAULT_W;
    }
  );

  document.querySelector("#drawer-group-edit-btn")?.addEventListener("click", async () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g) await openEditGroupModal(g);
  });

  document.querySelector("#drawer-group-edit-add-btn")?.addEventListener("click", async () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g) await openEditGroupModal(g);
  });

  document.querySelector("#drawer-group-knowledge-btn")?.addEventListener("click", async () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g) await openGroupKnowledgeModal(g);
  });

  document.querySelector("#drawer-group-export-btn")?.addEventListener("click", () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g && g.messages.length > 0) {
      void exportConversationMarkdown(`${g.name}.md`, `Group chat: ${g.name}`, g.messages);
    }
  });

  document.querySelector("#drawer-group-clear-btn")?.addEventListener("click", async () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g) await callCommand("clear_group_messages", { groupId: g.id });
  });

  document.querySelector("#drawer-group-delete-btn")?.addEventListener("click", async () => {
    const g =
      state.groupChats.find((x) => x.id === state.activeGroupId) ??
      state.groupChats[0];
    if (g) await setModal({ kind: "delete-group", group: g });
  });

  document.querySelector("#drawer-ext-edit-btn")?.addEventListener("click", async () => {
    const ext = findExternalAgent(state, state.activeAccount);
    if (ext) await openExternalAgentsModal(ext);
  });

  document.querySelector("#wx-group-target-popover-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    groupTargetPopoverOpen = !groupTargetPopoverOpen;
    rerenderPreservingScroll();
  });

  document.querySelector("#wx-target-popover-close")?.addEventListener("click", () => {
    groupTargetPopoverOpen = false;
    rerenderPreservingScroll();
  });


  document.querySelector("#update-community-btn")?.addEventListener("click", () => {
    void openCommunityModal(false);
  });

  document.querySelector("#community-refresh-btn")?.addEventListener("click", () => {
    if (modal.kind === "community" && !modal.loading) {
      void openCommunityModal(true);
    }
  });

  document.querySelector("#community-copy-wechat-btn")?.addEventListener("click", (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    const wechatId = btn.dataset.copyWechat ?? "";
    void copyTextWithFlash(wechatId, btn, "Group number copied");
  });

  document.querySelector("#community-copy-telegram-btn")?.addEventListener("click", (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    const telegramUrl = btn.dataset.copyTelegram ?? "";
    void copyTextWithFlash(telegramUrl, btn, "Link copied");
  });

  document.querySelector("#community-open-telegram-btn")?.addEventListener("click", async (ev) => {
    const url = (ev.currentTarget as HTMLButtonElement).dataset.telegramUrl;
    if (!url) return;
    await invoke("open_external_url", { url }).catch(() => {});
  });

  document.querySelector("#community-open-github-btn")?.addEventListener("click", async (ev) => {
    const url = (ev.currentTarget as HTMLButtonElement).dataset.githubUrl;
    if (!url) return;
    await invoke("open_external_url", { url }).catch(() => {});
  });

  document.querySelectorAll<HTMLElement>("[data-wx-drag]").forEach((el) => {
    el.addEventListener("mousedown", (ev) => {
      if (isMobilePlatform(state.platform) || ev.button !== 0 || modal.kind !== "none") return;
      const target = ev.target as HTMLElement | null;
      if (
        target?.closest(
          "button, a, input, textarea, select, [role='button'], [role='menu'], .wx-search-box, .wx-mode-seg, .wx-pane-toggle-group, .wx-col-resizer"
        )
      ) {
        return;
      }
      if (ev.detail === 2) {
        void invoke("window_control", { action: "toggle_maximize" }).catch(() => {});
      } else {
        void invoke("window_control", { action: "start_dragging" }).catch(() => {});
      }
    });
  });

  document.querySelector("#win-minimize-btn")?.addEventListener("click", () => {
    void invoke("window_control", { action: "minimize" }).catch(() => {});
  });
  document.querySelector("#win-maximize-btn")?.addEventListener("click", () => {
    void invoke("window_control", { action: "toggle_maximize" }).catch(() => {});
  });
  document.querySelector("#win-close-btn")?.addEventListener("click", () => {
    void invoke("window_control", { action: "close" }).catch(() => {});
  });

  document.querySelector("#group-chat-rail-btn")?.addEventListener("click", async () => {
    if (viewMode === "groups") {
      if (isMobilePlatform(state.platform) && !mobileGroupListOpen) {
        backMobileNavigation({ kind: "root", tab: mobileTab });
      }
      return;
    }
    if (modal.kind !== "none") {
      await setModal({ kind: "none" });
    }
    viewMode = "groups";
    mobileGroupListOpen = isMobilePlatform(state.platform) && !state.activeGroupId;
    const targetId = state.activeGroupId ?? state.groupChats[0]?.id ?? null;
    mobileGroupStageEnterPending = isMobilePlatform(state.platform) && Boolean(targetId);
    if (isMobilePlatform(state.platform) && targetId && !mobileGroupListOpen) {
      writeMobileNavigationRoute({ kind: "group", tab: mobileTab, groupId: targetId }, false);
    }
    const selected = await callCommand("select_group_chat", { groupId: targetId });
    if (!selected && isMobilePlatform(state.platform)) {
      backMobileNavigation({ kind: "root", tab: mobileTab });
    }
  });

  document.querySelector("#mobile-group-back-btn")?.addEventListener("click", () => {
    backMobileNavigation({ kind: "root", tab: mobileTab });
  });

  document.querySelector("#mobile-group-tools-toggle-btn")?.addEventListener("click", () => {
    mobileGroupToolsOpen = !mobileGroupToolsOpen;
    rerenderPreservingScroll();
  });

  document.querySelectorAll<HTMLElement>("[data-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextId = btn.dataset.provider as ProviderId;
      if (!nextId || (viewMode === "provider" && nextId === state.selectedProviderId)) return;
      if (modal.kind !== "none") {
        await setModal({ kind: "none" });
      }
      viewMode = "provider";
      await callCommand("select_provider", { providerId: nextId });
    });
  });

  const handleOpenCreateGroup = async (ev: Event) => {
    ev.stopPropagation();
    await openCreateGroupModal(state);
  };
  document.querySelector("#create-group-btn")?.addEventListener("click", handleOpenCreateGroup);
  document.querySelector("#stage-create-group-btn")?.addEventListener("click", handleOpenCreateGroup);

  const handleOpenExternalAgents = async (ev: Event) => {
    ev.stopPropagation();
    await openExternalAgentsModal();
  };
  document
    .querySelector("#manage-external-agents-btn")
    ?.addEventListener("click", handleOpenExternalAgents);
  document
    .querySelector("#open-external-agents-from-group-btn")
    ?.addEventListener("click", handleOpenExternalAgents);

  document.querySelectorAll<HTMLElement>("[data-open-ext-agent-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none") return;
      const eid = btn.dataset.openExtAgentId;
      const ext = (state.externalAgents ?? []).find((a) => a.id === eid);
      if (ext) {
        await openExternalAgentsModal(ext);
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-edit-group-id]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const gid = btn.dataset.editGroupId;
      const g = state.groupChats.find((x) => x.id === gid);
      if (g) {
        await openEditGroupModal(g);
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-delete-group-id]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const gid = btn.dataset.deleteGroupId;
      const g = state.groupChats.find((x) => x.id === gid);
      if (g) {
        await setModal({ kind: "delete-group", group: g });
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-select-group-id]").forEach((row) => {
    row.addEventListener("click", async () => {
      if (modal.kind !== "none") return;
      const gid = row.dataset.selectGroupId;
      if (!gid) return;
      clearUnreadForTarget(unreadKeyForGroup(gid));
      if (isMobilePlatform(state.platform)) {
        viewMode = "groups";
        mobileQuickMenuOpen = false;
        mobileGroupStageEnterPending = true;
        mobileGroupListEnterPending = false;
        writeMobileNavigationRoute({ kind: "group", tab: mobileTab, groupId: gid }, false);
      }
      mobileGroupListOpen = false;
      if (gid === state.activeGroupId) {
        render();
        return;
      }
      forceChatScrollBottomKeys.add(`group:${gid}`);
      const selected = await callCommand("select_group_chat", { groupId: gid });
      if (!selected && isMobilePlatform(state.platform)) {
        backMobileNavigation({ kind: "root", tab: mobileTab });
      }
    });
  });

  document.querySelector("#group-knowledge-btn")?.addEventListener("click", async () => {
    const activeGroup = state.activeGroupId
      ? state.groupChats.find((g) => g.id === state.activeGroupId)
      : undefined;
    if (activeGroup) {
      await openGroupKnowledgeModal(activeGroup);
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-pin-msg-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none" || !state.activeGroupId) return;
      const msgId = btn.dataset.pinMsgId;
      const activeGroup = state.groupChats.find((g) => g.id === state.activeGroupId);
      const msg = activeGroup?.messages.find((m) => m.id === msgId);
      if (!msg || !msg.content.trim()) return;
      const prefix =
        msg.role === "user"
          ? "[User]"
          : `[${resolveGroupMessageSenderName(state, msg)}]`;
      await callCommand("append_group_shared_context", {
        groupId: state.activeGroupId,
        snippet: `${prefix}: ${msg.content.trim()}`,
      });
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-retry-msg-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none" || !state.activeGroupId) return;
      const msgId = btn.dataset.retryMsgId;
      if (!msgId) return;
      await callCommand("retry_group_message", {
        groupId: state.activeGroupId,
        msgId,
      });
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-sync-msg-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none" || !state.activeGroupId || busy) return;
      const msgId = btn.dataset.syncMsgId;
      if (!msgId || syncingMsgIds.has(msgId)) return;
      syncingMsgIds.add(msgId);
      rerenderPreservingScroll();
      try {
        await callCommand("sync_group_message_reply", {
          groupId: state.activeGroupId,
          msgId,
        });
      } finally {
        syncingMsgIds.delete(msgId);
        rerenderPreservingScroll();
      }
    });
  });

  document.querySelector("#group-edit-members-btn")?.addEventListener("click", async () => {
    const activeGroup = state.activeGroupId
      ? state.groupChats.find((g) => g.id === state.activeGroupId)
      : undefined;
    if (activeGroup) {
      await openEditGroupModal(activeGroup);
    }
  });

  document.querySelector("#group-clear-msgs-btn")?.addEventListener("click", async () => {
    if (!state.activeGroupId) return;
    await callCommand("clear_group_messages", { groupId: state.activeGroupId });
  });

  document.querySelector("#group-search-toggle-btn")?.addEventListener("click", () => {
    groupSearchOpen = !groupSearchOpen;
    if (!groupSearchOpen) {
      groupSearchQuery = "";
    }
    rerenderPreservingScroll();
    if (groupSearchOpen) {
      document.querySelector<HTMLInputElement>("#group-search-input")?.focus();
    }
  });

  document.querySelector<HTMLInputElement>("#group-search-input")?.addEventListener("input", (ev) => {
    groupSearchQuery = (ev.currentTarget as HTMLInputElement).value;
    rerenderPreservingScroll();
  });

  document.querySelector("#group-search-clear-btn")?.addEventListener("click", () => {
    groupSearchOpen = false;
    groupSearchQuery = "";
    rerenderPreservingScroll();
  });

  document.querySelector<HTMLButtonElement>("#group-toolbar-collapse-btn")?.addEventListener("click", () => {
    mobileGroupToolbarCollapsed = !mobileGroupToolbarCollapsed;
    rerenderPreservingScroll();
  });

  document.querySelector("#group-export-md-btn")?.addEventListener("click", () => {
    const activeGroup = state.activeGroupId
      ? state.groupChats.find((g) => g.id === state.activeGroupId)
      : undefined;
    if (!activeGroup) return;
    void exportConversationMarkdown(
      `${activeGroup.name}.md`,
      `Group chat: ${activeGroup.name}`,
      activeGroup.messages
    );
  });

  document.querySelectorAll<HTMLButtonElement>("[data-copy-group-msg-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mid = btn.dataset.copyGroupMsgId;
      const activeGroup = state.activeGroupId
        ? state.groupChats.find((g) => g.id === state.activeGroupId)
        : undefined;
      const msg = activeGroup?.messages.find((m) => m.id === mid);
      if (msg?.content) {
        void copyTextWithFlash(msg.content, null);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".md-copy-code-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const codeEl = btn.closest(".md-code-block")?.querySelector("code");
      if (codeEl?.textContent) {
        void copyTextWithFlash(codeEl.textContent, btn);
      }
    });
  });

  document.querySelector("#group-new-topic-btn")?.addEventListener("click", () => {
    if (modal.kind !== "none" || !state.activeGroupId) return;
    newTopicConfirmGroupId = state.activeGroupId;
    rerenderPreservingScroll();
  });

  document.querySelector("#group-new-topic-cancel-btn")?.addEventListener("click", () => {
    newTopicConfirmGroupId = null;
    rerenderPreservingScroll();
  });

  const startNewTopic = async (keepSharedContext: boolean) => {
    const gid = state.activeGroupId;
    newTopicConfirmGroupId = null;
    if (!gid) return;
    groupDrafts[gid] = "";
    groupTargets[gid] = [];
    groupAutoChannels[gid] = [];
    await callCommand("start_group_new_topic", { groupId: gid, keepSharedContext });
  };

  document.querySelector("#group-new-topic-keep-btn")?.addEventListener("click", () => {
    void startNewTopic(true);
  });

  document.querySelector("#group-new-topic-clean-btn")?.addEventListener("click", () => {
    void startNewTopic(false);
  });

  document.querySelector("#group-pin-round-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "none" || !state.activeGroupId) return;
    const activeGroup = state.groupChats.find((g) => g.id === state.activeGroupId);
    if (!activeGroup) return;
    const round = getLatestRoundCompletedReplies(state, activeGroup);
    if (!round) return;
    const head = round.userText
      ? `Existing conclusions (topic: ${round.userText.replace(/\s+/g, " ").slice(0, 80)})`
      : "Existing conclusions";
    const lines = round.replies.map(
      (r, i) => `- Viewpoint${i + 1}: ${r.text.replace(/\s+/g, " ").slice(0, 280)}`
    );
    const snippet = `${head}\n${lines.join("\n")}`.slice(0, 1800);
    await callCommand("append_group_shared_context", {
      groupId: state.activeGroupId,
      snippet,
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-workflow-mode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none" || !state.activeGroupId) return;
      const mode = btn.dataset.workflowMode as GroupWorkflowMode | undefined;
      const activeGroup = state.groupChats.find((g) => g.id === state.activeGroupId);
      if (!mode || !activeGroup || (activeGroup.workflowMode ?? "parallel") === mode) return;
      await callCommand("update_group_workflow", {
        groupId: activeGroup.id,
        workflowMode: mode,
        maxRelayHops: activeGroup.maxRelayHops ?? 2,
      });
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-relay-hops]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none" || !state.activeGroupId) return;
      const hops = Number(btn.dataset.relayHops ?? "2");
      const activeGroup = state.groupChats.find((g) => g.id === state.activeGroupId);
      if (!activeGroup || !Number.isFinite(hops) || (activeGroup.maxRelayHops ?? 2) === hops) {
        return;
      }
      await callCommand("update_group_workflow", {
        groupId: activeGroup.id,
        workflowMode: activeGroup.workflowMode ?? "a2a_relay",
        maxRelayHops: hops,
      });
    });
  });

  document.querySelectorAll<HTMLElement>("[data-jump-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "none") return;
      const pid = btn.dataset.jumpProvider;
      const uuid = btn.dataset.jumpUuid;
      if (!pid || !uuid) return;
      viewMode = "provider";
      const alreadyWarm = state.warmAccounts.some(
        (k) => k.providerId === pid && k.uuid === uuid
      );
      const ok = await callCommand(
        "switch_account",
        { providerId: pid, uuid },
        alreadyWarm ? null : { providerId: pid, uuid }
      );
      if (ok && isMobilePlatform(state.platform)) {
        const refreshed = snapshot?.accounts.find(
          (a) => a.providerId === pid && a.uuid === uuid
        );
        if (usesNativeDirectStage(refreshed)) {
          await setModal({ kind: "cue-auth", providerId: pid as ProviderId, uuid });
        }
      }
    });
  });

  document.querySelector('[data-group-target="all"]')?.addEventListener("click", () => {
    if (!state.activeGroupId) return;
    groupTargets[state.activeGroupId] = [];
    groupAutoChannels[state.activeGroupId] = [];
    rerenderPreservingScroll();
  });

  document.querySelectorAll<HTMLElement>("[data-group-target-auto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gid = state.activeGroupId;
      const catId = btn.dataset.groupTargetAuto;
      if (!gid || !catId) return;
      const currentAuto = [...(groupAutoChannels[gid] ?? [])];
      const idx = currentAuto.indexOf(catId);
      if (idx >= 0) {
        currentAuto.splice(idx, 1);
      } else {
        currentAuto.push(catId);
        // Same-channel mutual exclusion: enabling channel auto clears any @account in that channel
        groupTargets[gid] = (groupTargets[gid] ?? []).filter(
          (t) => resolveMemberCategory(state, t).id !== catId
        );
      }
      groupAutoChannels[gid] = currentAuto;
      rerenderPreservingScroll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-group-target-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gid = state.activeGroupId;
      const catId = btn.dataset.groupTargetCat;
      if (!gid || !catId) return;
      const activeGroup = state.groupChats.find((g) => g.id === gid);
      if (!activeGroup) return;
      const catMembers = activeGroup.members.filter((m) => {
        const meta = resolveMemberMeta(state, m);
        return !meta.loggedOut && resolveMemberCategory(state, m).id === catId;
      });
      if (catMembers.length === 0) return;
      const current = [...(groupTargets[gid] ?? [])];
      const allSelected = catMembers.every((cm) =>
        current.some((cur) => sameAccountKey(cur, cm))
      );
      if (allSelected) {
        groupTargets[gid] = current.filter(
          (cur) => !catMembers.some((cm) => sameAccountKey(cur, cm))
        );
      } else {
        for (const cm of catMembers) {
          if (!current.some((cur) => sameAccountKey(cur, cm))) {
            current.push({ providerId: cm.providerId, uuid: cm.uuid });
          }
        }
        groupTargets[gid] = current;
        groupAutoChannels[gid] = (groupAutoChannels[gid] ?? []).filter((c) => c !== catId);
      }
      rerenderPreservingScroll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-group-target-provider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const gid = state.activeGroupId;
      const pid = btn.dataset.groupTargetProvider;
      const uuid = btn.dataset.groupTargetUuid;
      if (!gid || !pid || !uuid) return;
      const current = [...(groupTargets[gid] ?? [])];
      const idx = current.findIndex((k) => k.providerId === pid && k.uuid === uuid);
      if (idx >= 0) {
        current.splice(idx, 1);
      } else {
        current.push({ providerId: pid, uuid });
        const catId = resolveMemberCategory(state, { providerId: pid, uuid }).id;
        groupAutoChannels[gid] = (groupAutoChannels[gid] ?? []).filter((c) => c !== catId);
      }
      groupTargets[gid] = current;
      rerenderPreservingScroll();
    });
  });

  const submitGroupMessage = async () => {
    const gid = state.activeGroupId;
    if (!gid || groupSending) return;
    const raw = (groupDrafts[gid] ?? "").trim();
    if (!raw) return;
    const group = state.groupChats.find((g) => g.id === gid);
    const chosen = (groupTargets[gid] ?? []).filter((t) =>
      group?.members.some((m) => sameAccountKey(m, t))
    );
    const membersForMention = (group?.members ?? []).map((m) => ({
      key: m,
      alias: resolveMemberMeta(state, m).alias,
      providerShort: memberProviderTag(m.providerId),
    }));
    const inline = extractComposerAtMentions(raw, membersForMention);
    let chosenAutoChannels: string[] = [];
    if (!inline.isAll) {
      const explicitForConflict = inline.hasMention ? inline.targets : chosen;
      const conflictCats = new Set(
        explicitForConflict.map((t) => resolveMemberCategory(state, t).id)
      );
      chosenAutoChannels = (groupAutoChannels[gid] ?? []).filter(
        (catId) =>
          !conflictCats.has(catId) &&
          (group?.members ?? []).some((m) => {
            const meta = resolveMemberMeta(state, m);
            return !meta.loggedOut && resolveMemberCategory(state, m).id === catId;
          })
      );
      groupAutoChannels[gid] = chosenAutoChannels;
    }
    groupSending = true;
    forceChatScrollBottomKeys.add(`group:${gid}`);
    groupDrafts[gid] = "";
    render();
    restoreScrollPosition();
    let ok = false;
    try {
      ok = await callCommand("send_group_message", {
        groupId: gid,
        content: raw,
        targetMembers: chosen.length > 0 ? chosen : null,
        autoChannels: chosenAutoChannels.length > 0 ? chosenAutoChannels : null,
      });
      if (ok) {
        forceChatScrollBottomKeys.add(`group:${gid}`);
      }
    } finally {
      groupSending = false;
      if (!ok && !groupDrafts[gid]) {
        groupDrafts[gid] = raw;
      }
      render();
      restoreScrollPosition();
    }
  };

  const bindSlashTemplateMenu = (
    inputEl: HTMLTextAreaElement | null,
    menuEl: HTMLElement | null,
    onDraftChange: (nextVal: string) => void
  ): { isOpen: () => boolean; handleKeyDown: (ev: KeyboardEvent) => boolean } => {
    const templates = state.promptTemplates ?? [];
    let activeStart = -1;
    let activeIdx = 0;
    let filtered: PromptTemplate[] = [];

    const hide = () => {
      activeStart = -1;
      activeIdx = 0;
      filtered = [];
      if (menuEl) {
        menuEl.hidden = true;
        menuEl.innerHTML = "";
      }
    };

    const applyCandidate = (idx: number) => {
      const picked = filtered[idx];
      if (!picked || !inputEl || activeStart < 0) return;
      const cursor = inputEl.selectionStart ?? inputEl.value.length;
      const val = inputEl.value;
      const nextVal = val.slice(0, activeStart) + picked.content + val.slice(cursor);
      inputEl.value = nextVal;
      onDraftChange(nextVal);
      const nextCursor = activeStart + picked.content.length;
      inputEl.setSelectionRange(nextCursor, nextCursor);
      hide();
    };

    const renderMenu = () => {
      if (!menuEl || filtered.length === 0) {
        hide();
        return;
      }
      if (activeIdx >= filtered.length) activeIdx = 0;
      if (activeIdx < 0) activeIdx = filtered.length - 1;
      menuEl.innerHTML =
        `<div class="group-mention-group-title">Prompt templates (↑↓ to navigate · Enter to insert)</div>` +
        filtered
          .map(
            (t, i) => `
          <button class="group-mention-item ${i === activeIdx ? "active" : ""}" data-slash-idx="${i}" type="button">
            <span class="group-mention-item-label">/${escapeHtml(t.shortcut)} · ${escapeHtml(t.title)}</span>
            <span class="group-mention-item-sub">${escapeHtml(t.content.slice(0, 48))}</span>
          </button>
        `
          )
          .join("");
      menuEl.hidden = false;
      menuEl.querySelectorAll<HTMLButtonElement>("[data-slash-idx]").forEach((btn) => {
        btn.addEventListener("mousedown", (ev) => {
          ev.preventDefault();
          const idx = Number(btn.dataset.slashIdx ?? "-1");
          if (idx >= 0) applyCandidate(idx);
        });
      });
      menuEl
        .querySelector<HTMLElement>(".group-mention-item.active")
        ?.scrollIntoView({ block: "nearest" });
    };

    const sync = () => {
      if (!inputEl || !menuEl || templates.length === 0) {
        hide();
        return;
      }
      const cursor = inputEl.selectionStart ?? inputEl.value.length;
      const before = inputEl.value.slice(0, cursor);
      const m = /(?:^|\s)\/([^\s]*)$/.exec(before);
      if (!m) {
        hide();
        return;
      }
      const queryLower = m[1].toLowerCase();
      const slashStart = m.index + (m[0].startsWith("/") ? 0 : 1);
      const matched = templates.filter(
        (t) =>
          !queryLower ||
          t.shortcut.toLowerCase().includes(queryLower) ||
          t.title.toLowerCase().includes(queryLower) ||
          t.content.toLowerCase().includes(queryLower)
      );
      if (matched.length === 0) {
        hide();
        return;
      }
      activeStart = slashStart;
      filtered = matched.slice(0, 12);
      activeIdx = 0;
      renderMenu();
    };

    inputEl?.addEventListener("input", sync);
    inputEl?.addEventListener("click", sync);
    inputEl?.addEventListener("blur", () => {
      window.setTimeout(hide, 120);
    });

    return {
      isOpen: () => Boolean(menuEl && !menuEl.hidden && filtered.length > 0),
      handleKeyDown: (ev: KeyboardEvent) => {
        if (!menuEl || menuEl.hidden || filtered.length === 0) return false;
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          activeIdx = (activeIdx + 1) % filtered.length;
          renderMenu();
          return true;
        }
        if (ev.key === "ArrowUp") {
          ev.preventDefault();
          activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
          renderMenu();
          return true;
        }
        if ((ev.key === "Enter" && !ev.isComposing) || ev.key === "Tab") {
          ev.preventDefault();
          applyCandidate(activeIdx);
          return true;
        }
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          hide();
          return true;
        }
        return false;
      },
    };
  };

  const groupInputEl = document.querySelector<HTMLTextAreaElement>("#group-chat-input");
  if (groupInputEl && state.activeGroupId) {
    const activeGid = state.activeGroupId;
    const activeGroup = state.groupChats.find((g) => g.id === activeGid);
    const mentionMenuEl = document.querySelector<HTMLElement>("#group-mention-menu");
    const targetHintEl = document.querySelector<HTMLElement>("#group-target-hint");
    type MentionCandidate = { label: string; sub: string; insert: string; groupLabel?: string };
    const composerAliasCounts = new Map<string, number>();
    for (const m of activeGroup?.members ?? []) {
      const a = resolveMemberMeta(state, m).alias.trim().toLowerCase();
      composerAliasCounts.set(a, (composerAliasCounts.get(a) ?? 0) + 1);
    }
    const composerMembers = (activeGroup?.members ?? []).map((m) => ({
      key: m,
      alias: resolveMemberMeta(state, m).alias,
      providerShort: memberProviderTag(m.providerId),
      categoryId: resolveMemberCategory(state, m).id,
    }));
    const activeWorkflowMode: GroupWorkflowMode = activeGroup?.workflowMode ?? "parallel";
    const activeRelayHops = activeGroup?.maxRelayHops ?? 2;
    const composerCategories = activeGroup
      ? groupByMemberCategory(
          state,
          activeGroup.members
            .filter((m) => !resolveMemberMeta(state, m).loggedOut)
            .map((m) => ({ key: m }))
        )
      : [];
    const mentionCandidates: MentionCandidate[] = activeGroup
      ? [
          {
            label: "Everyone",
            sub: "Send to all eligible members",
            insert: "Everyone",
          },
          ...groupByMemberCategory(
            state,
            activeGroup.members.map((m) => ({ key: m }))
          ).flatMap((cat) =>
            cat.items.map(({ key: m }) => {
              const meta = resolveMemberMeta(state, m);
              const tag = memberProviderTag(m.providerId);
              const isDupAlias =
                (composerAliasCounts.get(meta.alias.trim().toLowerCase()) ?? 0) > 1;
              const roleText = (activeGroup.memberRoles ?? []).find((r) =>
                sameAccountKey(r.member, m)
              )?.role;
              return {
                label: isDupAlias ? `${displayMemberAlias(meta)} (${tag})` : displayMemberAlias(meta),
                sub: meta.loggedOut
                  ? `${cat.label} · Not signed in`
                  : meta.pageError
                    ? `${cat.label} · Status error`
                    : roleText
                      ? `${cat.label} · ${roleText}`
                      : cat.label,
                insert: isDupAlias ? `${meta.alias}(${tag})` : meta.alias,
                groupLabel: cat.label,
              };
            })
          ),
        ]
      : [];

    let filteredMentions: MentionCandidate[] = [];
    let activeMentionStart = -1;
    let activeMentionIdx = 0;

    const findActiveAtQuery = (
      val: string,
      cursor: number
    ): { start: number; query: string } | null => {
      const before = val.slice(0, cursor);
      for (let i = before.length - 1; i >= 0; i -= 1) {
        const ch = before[i];
        if (/\s/.test(ch)) return null;
        if (ch === "@") {
          if (i > 0 && isAsciiWordChar(before[i - 1])) return null;
          return { start: i, query: before.slice(i + 1) };
        }
      }
      return null;
    };

    const syncInlineMentionAutoExclusion = () => {
      if (!activeGroup) return;
      const inline = extractComposerAtMentions(groupInputEl.value, composerMembers);
      if (!inline.hasMention) return;
      const prevAuto = groupAutoChannels[activeGid] ?? [];
      if (prevAuto.length === 0) return;

      let nextAuto = prevAuto;
      if (inline.isAll) {
        nextAuto = [];
      } else {
        const conflictCats = new Set(
          inline.targets.map((t) => resolveMemberCategory(state, t).id)
        );
        nextAuto = prevAuto.filter((catId) => !conflictCats.has(catId));
      }

      if (nextAuto.length !== prevAuto.length) {
        groupAutoChannels[activeGid] = nextAuto;
        const removed = prevAuto.filter((c) => !nextAuto.includes(c));
        for (const catId of removed) {
          document
            .querySelector(`[data-group-target-auto="${CSS.escape(catId)}"]`)
            ?.classList.remove("active");
          const catInfo = composerCategories.find((c) => c.id === catId);
          const allSelected = Boolean(
            catInfo &&
              catInfo.items.length > 0 &&
              catInfo.items.every((m) =>
                (groupTargets[activeGid] ?? []).some((t) => sameAccountKey(t, m.key))
              )
          );
          if (!allSelected) {
            document
              .querySelector(`[data-group-target-cat="${CSS.escape(catId)}"]`)
              ?.classList.remove("active");
          }
        }
        const validSelected = (groupTargets[activeGid] ?? []).filter((t) =>
          activeGroup.members.some((m) => sameAccountKey(m, t))
        );
        if (validSelected.length === 0 && nextAuto.length === 0) {
          document.querySelector('[data-group-target="all"]')?.classList.add("active");
        }
      }
    };

    const updateComposerHint = () => {
      if (!targetHintEl || !activeGroup) return;
      const validSelected = (groupTargets[activeGid] ?? []).filter((t) =>
        activeGroup.members.some((m) => sameAccountKey(m, t))
      );
      const validAutoLabels = (groupAutoChannels[activeGid] ?? [])
        .map((id) => {
          const cat = composerCategories.find((c) => c.id === id);
          return cat ? { id: cat.id, label: cat.label } : null;
        })
        .filter((x): x is { id: string; label: string } => Boolean(x));
      targetHintEl.textContent = formatComposerHintText(
        groupInputEl.value,
        validSelected,
        composerMembers,
        activeWorkflowMode,
        activeRelayHops,
        validAutoLabels
      );
    };

    const hideMentionMenu = () => {
      filteredMentions = [];
      activeMentionStart = -1;
      activeMentionIdx = 0;
      if (mentionMenuEl) {
        mentionMenuEl.hidden = true;
        mentionMenuEl.innerHTML = "";
      }
    };

    const applyMentionCandidate = (idx: number) => {
      const picked = filteredMentions[idx];
      if (!picked || activeMentionStart < 0) return;
      const cursor = groupInputEl.selectionStart ?? groupInputEl.value.length;
      const val = groupInputEl.value;
      const inserted = `@${picked.insert} `;
      const nextVal = val.slice(0, activeMentionStart) + inserted + val.slice(cursor);
      groupInputEl.value = nextVal;
      groupDrafts[activeGid] = nextVal;
      const nextCursor = activeMentionStart + inserted.length;
      groupInputEl.setSelectionRange(nextCursor, nextCursor);
      hideMentionMenu();
      syncInlineMentionAutoExclusion();
      updateComposerHint();
    };

    const renderMentionMenu = () => {
      if (!mentionMenuEl || filteredMentions.length === 0) {
        hideMentionMenu();
        return;
      }
      if (activeMentionIdx >= filteredMentions.length) activeMentionIdx = 0;
      if (activeMentionIdx < 0) activeMentionIdx = filteredMentions.length - 1;
      let prevGroup = "";
      mentionMenuEl.innerHTML = filteredMentions
        .map((c, i) => {
          let headerHtml = "";
          if (c.groupLabel && c.groupLabel !== prevGroup) {
            prevGroup = c.groupLabel;
            headerHtml = `<div class="group-mention-group-title">${escapeHtml(c.groupLabel)}</div>`;
          }
          return `
            ${headerHtml}
            <button
              class="group-mention-item ${i === activeMentionIdx ? "active" : ""}"
              data-mention-idx="${i}"
              type="button"
            >
              <span class="group-mention-item-label">@${escapeHtml(c.label)}</span>
              <span class="group-mention-item-sub">${escapeHtml(c.sub)}</span>
            </button>
          `;
        })
        .join("");
      mentionMenuEl.hidden = false;
      mentionMenuEl.querySelectorAll<HTMLButtonElement>("[data-mention-idx]").forEach((btn) => {
        btn.addEventListener("mousedown", (ev) => {
          ev.preventDefault();
          const idx = Number(btn.dataset.mentionIdx ?? "-1");
          if (idx >= 0) applyMentionCandidate(idx);
        });
      });
      mentionMenuEl
        .querySelector<HTMLElement>(".group-mention-item.active")
        ?.scrollIntoView({ block: "nearest" });
    };

    const syncMentionMenu = () => {
      if (!mentionMenuEl || mentionCandidates.length === 0) {
        hideMentionMenu();
        return;
      }
      const cursor = groupInputEl.selectionStart ?? groupInputEl.value.length;
      const activeAt = findActiveAtQuery(groupInputEl.value, cursor);
      if (!activeAt) {
        hideMentionMenu();
        return;
      }
      const q = activeAt.query.trim().toLowerCase();
      const matched = mentionCandidates.filter(
        (c) =>
          !q ||
          c.label.toLowerCase().includes(q) ||
          c.sub.toLowerCase().includes(q)
      );
      if (matched.length === 0) {
        hideMentionMenu();
        return;
      }
      activeMentionStart = activeAt.start;
      filteredMentions = matched;
      activeMentionIdx = 0;
      renderMentionMenu();
    };

    const groupSlashMenuCtrl = bindSlashTemplateMenu(
      groupInputEl,
      document.querySelector<HTMLElement>("#group-slash-menu"),
      (nextVal) => {
        groupDrafts[activeGid] = nextVal;
      }
    );

    groupInputEl.addEventListener("input", () => {
      groupDrafts[activeGid] = groupInputEl.value;
      syncInlineMentionAutoExclusion();
      updateComposerHint();
      syncMentionMenu();
    });
    groupInputEl.addEventListener("click", () => {
      syncMentionMenu();
    });
    groupInputEl.addEventListener("blur", () => {
      window.setTimeout(hideMentionMenu, 120);
    });
    groupInputEl.addEventListener("keydown", (ev) => {
      if (mentionMenuEl && !mentionMenuEl.hidden && filteredMentions.length > 0) {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          activeMentionIdx = (activeMentionIdx + 1) % filteredMentions.length;
          renderMentionMenu();
          return;
        }
        if (ev.key === "ArrowUp") {
          ev.preventDefault();
          activeMentionIdx =
            (activeMentionIdx - 1 + filteredMentions.length) % filteredMentions.length;
          renderMentionMenu();
          return;
        }
        if ((ev.key === "Enter" && !ev.isComposing) || ev.key === "Tab") {
          ev.preventDefault();
          applyMentionCandidate(activeMentionIdx);
          return;
        }
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          hideMentionMenu();
          return;
        }
      }
      if (groupSlashMenuCtrl.handleKeyDown(ev)) {
        return;
      }
      if (ev.key === "Enter" && !ev.isComposing && (!ev.shiftKey || ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        void submitGroupMessage();
      }
    });
  }

  document.querySelector("#group-send-btn")?.addEventListener("click", () => {
    void submitGroupMessage();
  });

  document.querySelector("#theme-toggle-btn")?.addEventListener("click", () => {
    if (isMobilePlatform(state.platform)) {
      appearanceReturnTab = mobileTab;
      writeMobileNavigationRoute({ kind: "appearance", tab: mobileTab }, false);
      mobileAppearanceOpen = true;
      appearanceThemeMenuOpen = false;
      mobileTabTransition = null;
      render();
      return;
    }
    cycleThemeMode();
  });

  document.querySelector("#appearance-back-btn")?.addEventListener("click", () => {
    backMobileNavigation({ kind: "root", tab: appearanceReturnTab });
  });

  document.querySelector("#appearance-theme-select")?.addEventListener("click", () => {
    appearanceThemeMenuOpen = !appearanceThemeMenuOpen;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-theme-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      const mode = button.dataset.themeMode;
      if (mode !== "system" && mode !== "light" && mode !== "dark") return;
      setThemeMode(mode);
      appearanceThemeMenuOpen = false;
      render();
    });
  });

  document.querySelector("#appearance-black-toggle")?.addEventListener("click", () => {
    saveAmoledBlack(!amoledBlack);
    render();
  });

  document.querySelector("#settings-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "none") return;
    await setModal({
      kind: "settings",
      minimizeToTray: state.settings.minimizeToTray,
      globalShortcut: state.settings.globalShortcut,
      autoApprove: Boolean(state.settings.autoApprove),
      isolateSameProxyKeepAlive: state.settings.isolateSameProxyKeepAlive ?? true,
      silentSyncIntervalMins: state.settings.silentSyncIntervalMins ?? 15,
      enableProtocolTransport: state.settings.enableProtocolTransport ?? true,
      uiZoomPercent: clampUiZoomPercent(state.settings.uiZoomPercent),
      replyNotificationEnabled: state.settings.replyNotificationEnabled ?? true,
      replySoundEnabled: state.settings.replySoundEnabled ?? true,
      replySoundPreset: resolveReplySoundPreset(state.settings.replySoundPreset).id,
      replySoundVolume: Math.max(10, Math.min(100, state.settings.replySoundVolume ?? 85)),
      replySoundCustomName: state.settings.replySoundCustomName ?? null,
      replySoundCustomDataUrl: state.settings.replySoundCustomDataUrl ?? null,
      clearReplySoundCustom: false,
      notifyOnlyWhenBackground: Boolean(state.settings.notifyOnlyWhenBackground),
    });
  });

  document.querySelector("#sync-btn")?.addEventListener("click", () => {
    void openSyncModal();
  });

  document.querySelector("#sync-account-picker-toggle")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.accountPickerExpanded = !modal.accountPickerExpanded;
    render();
  });

  document.querySelector("#sync-account-select-all")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.selectedAccountKeys = state.accounts.map((a) => `${a.providerId}:${a.uuid}`);
    modal.error = undefined;
    render();
  });

  document.querySelector("#sync-account-select-none")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.selectedAccountKeys = [];
    modal.error = undefined;
    render();
  });

  document.querySelectorAll<HTMLInputElement>(".sync-account-pick-cb").forEach((cb) => {
    cb.addEventListener("change", (ev) => {
      if (modal.kind !== "sync") return;
      const el = ev.currentTarget as HTMLInputElement;
      const key = (el.dataset.accountKey || "").trim();
      if (!key) return;
      const lower = key.toLowerCase();
      const next = modal.selectedAccountKeys.filter((k) => k.toLowerCase() !== lower);
      if (el.checked) {
        next.push(key);
      }
      modal.selectedAccountKeys = next;
      modal.error = undefined;
      const countEl = document.querySelector("#sync-account-picker-count");
      if (countEl) {
        const set = new Set(next.map((k) => k.toLowerCase()));
        const total = state.accounts.length;
        const selected = state.accounts.filter((a) =>
          set.has(`${a.providerId}:${a.uuid}`.toLowerCase())
        ).length;
        countEl.textContent =
          selected === total ? `Accounts to sync/export: All ${total}` : `Accounts to sync/export: ${selected} of ${total} selected`;
      }
    });
  });

  document.querySelector<HTMLInputElement>("#sync-include-proxy-toggle")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.includeProxy = Boolean((ev.currentTarget as HTMLInputElement).checked);
    modal.error = undefined;
    modal.copyHint = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-relay-toggle")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.relayEnabled = Boolean((ev.currentTarget as HTMLInputElement).checked);
    modal.error = undefined;
    modal.copyHint = undefined;
    render();
  });

  document.querySelector<HTMLInputElement>("#sync-relay-url")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    const val = (ev.currentTarget as HTMLInputElement).value;
    modal.relayUrlDraft = val;
    try {
      const trimmed = val.trim();
      if (trimmed) {
        localStorage.setItem("maam_sync_relay_url", trimmed);
      } else {
        localStorage.removeItem("maam_sync_relay_url");
      }
    } catch {
    }
    modal.error = undefined;
  });

  document.querySelector("#sync-tab-lan")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.tab = "lan";
    modal.error = undefined;
    modal.copyHint = undefined;
    modal.webdavHint = undefined;
    render();
  });

  document.querySelector("#sync-tab-webdav")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.tab = "webdav";
    modal.error = undefined;
    modal.copyHint = undefined;
    modal.webdavHint = undefined;
    render();
  });

  document.querySelector("#sync-tab-file")?.addEventListener("click", () => {
    if (modal.kind !== "sync") return;
    modal.tab = "file";
    modal.error = undefined;
    modal.copyHint = undefined;
    modal.webdavHint = undefined;
    render();
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-url")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavUrlDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
    modal.webdavHint = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-user")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavUserDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavPassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-filename")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavFilenameDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-sync-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavSyncPassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector("#sync-webdav-test-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.webdavTestBusy) return;
    cur.webdavTestBusy = true;
    cur.error = undefined;
    cur.webdavHint = undefined;
    render();
    try {
      const res = await invoke<WebDavTestResult>("test_webdav_sync", {
        url: cur.webdavUrlDraft.trim(),
        username: cur.webdavUserDraft.trim(),
        password: cur.webdavPassDraft,
        filename: cur.webdavFilenameDraft.trim() || null,
      });
      if (modal === cur) {
        cur.webdavHint = res.message;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.webdavTestBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-webdav-push-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.webdavPushBusy || cur.webdavPullBusy) return;
    if ((snapshot?.accounts.length ?? 0) > 0 && cur.selectedAccountKeys.length === 0) {
      cur.error = "Select at least one account to sync.";
      render();
      return;
    }
    cur.webdavPushBusy = true;
    cur.error = undefined;
    cur.webdavHint = undefined;
    cur.importSummary = null;
    render();
    try {
      const res = await invoke<WebDavPushResult>("push_webdav_sync", {
        url: cur.webdavUrlDraft.trim(),
        username: cur.webdavUserDraft.trim(),
        password: cur.webdavPassDraft,
        filename: cur.webdavFilenameDraft.trim() || null,
        passphrase: cur.webdavSyncPassDraft,
        includeProxy: cur.includeProxy,
        accountKeys: cur.selectedAccountKeys,
      });
      if (modal === cur) {
        const kb = Math.max(1, Math.round(res.sizeBytes / 1024));
        cur.webdavHint = `Encrypted and uploaded ${res.accountCount} accounts (including ${res.cookieAccountCount} signed-in sessions, about ${kb} KB) to WebDAV`;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.webdavPushBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-webdav-pull-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.webdavPullBusy || cur.webdavPushBusy) return;
    cur.webdavPullBusy = true;
    cur.error = undefined;
    cur.webdavHint = undefined;
    cur.importSummary = null;
    render();
    try {
      const res = await invoke<ImportSyncBundleResponse>("pull_webdav_sync", {
        url: cur.webdavUrlDraft.trim(),
        username: cur.webdavUserDraft.trim(),
        password: cur.webdavPassDraft,
        filename: cur.webdavFilenameDraft.trim() || null,
        passphrase: cur.webdavSyncPassDraft,
        includeProxy: cur.includeProxy,
      });
      snapshot = res.snapshot;
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.importSummary = res.summary;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.webdavPullBusy = false;
        render();
      }
    }
  });

  document.querySelector<HTMLInputElement>("#sync-webdav-auto-enabled")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavAutoEnabled = (ev.currentTarget as HTMLInputElement).checked;
  });
  document.querySelector<HTMLInputElement>("#sync-webdav-auto-pull")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavAutoPullStartup = (ev.currentTarget as HTMLInputElement).checked;
  });
  document.querySelector<HTMLInputElement>("#sync-webdav-auto-proxy")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavAutoIncludeProxy = (ev.currentTarget as HTMLInputElement).checked;
  });
  document.querySelector<HTMLSelectElement>("#sync-webdav-auto-interval")?.addEventListener("change", (ev) => {
    if (modal.kind !== "sync") return;
    modal.webdavAutoIntervalMins = Number((ev.currentTarget as HTMLSelectElement).value) || 15;
  });
  document.querySelector("#sync-webdav-auto-save-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.webdavAutoSaving) return;
    cur.webdavAutoSaving = true;
    cur.error = undefined;
    cur.webdavHint = undefined;
    render();
    try {
      snapshot = await invoke<ManagerSnapshot>("update_webdav_auto_sync", {
        url: cur.webdavUrlDraft.trim(),
        username: cur.webdavUserDraft.trim(),
        password: cur.webdavPassDraft,
        filename: cur.webdavFilenameDraft.trim() || null,
        syncPassphrase: cur.webdavSyncPassDraft,
        autoSyncEnabled: cur.webdavAutoEnabled,
        autoPullOnStartup: cur.webdavAutoPullStartup,
        autoPushIntervalMins: cur.webdavAutoIntervalMins,
        autoIncludeProxy: cur.webdavAutoIncludeProxy,
      });
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.webdavHint = "Auto-sync settings saved";
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.webdavAutoSaving = false;
        render();
      }
    }
  });

  document.querySelector<HTMLInputElement>("#sync-lan-share-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.lanSharePassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-lan-pull-addr")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    const val = (ev.currentTarget as HTMLInputElement).value;
    modal.lanPullAddrDraft = val;
    const hashIdx = val.indexOf("#");
    if (val.trim().startsWith("maam-sync://") && hashIdx > 0) {
      const addrPart = val.slice(0, hashIdx).trim();
      const frag = val.slice(hashIdx + 1).trim();
      if (frag) {
        try {
          modal.lanPullAddrDraft = addrPart;
          modal.lanPullPassDraft = decodeURIComponent(frag);
          (ev.currentTarget as HTMLInputElement).value = modal.lanPullAddrDraft;
          const passEl = document.querySelector<HTMLInputElement>("#sync-lan-pull-pass");
          if (passEl) passEl.value = modal.lanPullPassDraft;
        } catch {
        }
      }
    }
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-lan-pull-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.lanPullPassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-file-export-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.fileExportPassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-file-import-pass")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.fileImportPassDraft = (ev.currentTarget as HTMLInputElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLTextAreaElement>("#sync-file-import-json")?.addEventListener("input", (ev) => {
    if (modal.kind !== "sync") return;
    modal.fileImportJsonDraft = (ev.currentTarget as HTMLTextAreaElement).value;
    modal.error = undefined;
  });

  document.querySelector<HTMLInputElement>("#sync-file-picker")?.addEventListener("change", async (ev) => {
    const cur = modal;
    if (cur.kind !== "sync") return;
    const inputEl = ev.currentTarget as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (modal !== cur) return;
      cur.fileImportFileName = file.name;
      cur.fileImportJsonDraft = text;
      cur.error = undefined;
      render();
    } catch (err) {
      if (modal !== cur) return;
      cur.error = `Failed to read backup file: ${String(err)}`;
      render();
    }
  });

  document.querySelector("#sync-lan-start-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.lanShareBusy) return;
    if ((snapshot?.accounts.length ?? 0) > 0 && cur.selectedAccountKeys.length === 0) {
      cur.error = "Select at least one account to sync.";
      render();
      return;
    }
    cur.lanShareBusy = true;
    cur.error = undefined;
    cur.copyHint = undefined;
    render();
    try {
      const info = cur.relayEnabled
        ? await invoke<LanSyncShareInfo>("start_relay_sync_share", {
            relayUrl: cur.relayUrlDraft.trim() || null,
            includeProxy: cur.includeProxy,
            accountKeys: cur.selectedAccountKeys,
          })
        : await invoke<LanSyncShareInfo>("start_lan_sync_share", {
            passphrase: cur.lanSharePassDraft.trim() || null,
            includeProxy: cur.includeProxy,
            accountKeys: cur.selectedAccountKeys,
          });
      if (modal === cur) {
        cur.lanShareInfo = info;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.lanShareBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-lan-stop-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync") return;
    await invoke("stop_lan_sync_share").catch(() => {});
    if (modal === cur) {
      cur.lanShareInfo = null;
      cur.copyHint = undefined;
      render();
    }
  });

  document.querySelector("#sync-lan-copy-uri-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || !cur.lanShareInfo) return;
    try {
      await navigator.clipboard.writeText(cur.lanShareInfo.syncUri);
      cur.copyHint = "Sync string copied (paste it directly into the address bar on another device)";
    } catch {
      cur.copyHint = "Copy failed. Please copy the address and passphrase manually";
    }
    render();
  });

  document.querySelector("#sync-lan-scan-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.lanScanBusy || cur.lanPullBusy) return;
    cur.lanScanBusy = true;
    cur.error = undefined;
    cur.copyHint = undefined;
    cur.importSummary = null;
    render();
    try {
      const scanned = await invoke<ScanQrResult>("scan_sync_qr_code");
      if (modal !== cur || scanned.cancelled) return;
      const raw = (scanned.content || "").trim();
      if (!raw) {
        cur.error = "No valid sync QR code content was detected";
        return;
      }
      let parsedAddr = raw;
      let parsedPass = cur.lanPullPassDraft.trim();
      const hashIdx = raw.indexOf("#");
      if (hashIdx > 0) {
        parsedAddr = raw.slice(0, hashIdx).trim();
        const frag = raw.slice(hashIdx + 1).trim();
        if (frag) {
          try {
            parsedPass = decodeURIComponent(frag);
          } catch {
            parsedPass = frag;
          }
        }
      }
      cur.lanPullAddrDraft = parsedAddr;
      if (parsedPass) {
        cur.lanPullPassDraft = parsedPass;
      }
      if (!parsedPass) {
        cur.copyHint = "Sync address recognized. Enter the passphrase, then click “Fetch and merge”.";
        return;
      }
      cur.lanPullBusy = true;
      render();
      const res = await invoke<ImportSyncBundleResponse>("pull_lan_sync_share", {
        address: parsedAddr,
        passphrase: parsedPass,
        includeProxy: cur.includeProxy,
      });
      snapshot = res.snapshot;
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.importSummary = res.summary;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.lanScanBusy = false;
        cur.lanPullBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-lan-pull-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.lanPullBusy) return;
    cur.lanPullBusy = true;
    cur.error = undefined;
    cur.importSummary = null;
    render();
    try {
      const res = await invoke<ImportSyncBundleResponse>("pull_lan_sync_share", {
        address: cur.lanPullAddrDraft.trim(),
        passphrase: cur.lanPullPassDraft.trim(),
        includeProxy: cur.includeProxy,
      });
      snapshot = res.snapshot;
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.importSummary = res.summary;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.lanPullBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-file-export-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.fileExportBusy) return;
    if ((snapshot?.accounts.length ?? 0) > 0 && cur.selectedAccountKeys.length === 0) {
      cur.error = "Select at least one account to sync.";
      render();
      return;
    }
    cur.fileExportBusy = true;
    cur.error = undefined;
    cur.copyHint = undefined;
    render();
    try {
      const res = await invoke<ExportSyncBundleResponse>("export_sync_bundle", {
        passphrase: cur.fileExportPassDraft,
        includeProxy: cur.includeProxy,
        accountKeys: cur.selectedAccountKeys,
      });
      if (modal === cur) {
        cur.fileExportResult = res;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.fileExportBusy = false;
        render();
      }
    }
  });

  document.querySelector("#sync-file-reveal-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "sync" || modal.fileExportResult?.downloadId == null) return;
    await invoke("reveal_downloaded_file", {
      downloadId: modal.fileExportResult.downloadId,
    }).catch(() => {});
  });

  document.querySelector("#sync-file-download-btn")?.addEventListener("click", () => {
    if (modal.kind !== "sync" || !modal.fileExportResult) return;
    const res = modal.fileExportResult;
    const blob = new Blob([res.bundleJson], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.querySelector("#sync-file-copy-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || !cur.fileExportResult) return;
    try {
      await navigator.clipboard.writeText(cur.fileExportResult.bundleJson);
      cur.copyHint = "Encrypted backup copied";
    } catch {
      cur.copyHint = "Copy failed. Click Save to save the .maam file";
    }
    render();
  });

  document.querySelector("#sync-file-import-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "sync" || cur.fileImportBusy) return;
    cur.fileImportBusy = true;
    cur.error = undefined;
    cur.importSummary = null;
    render();
    try {
      const res = await invoke<ImportSyncBundleResponse>("import_sync_bundle", {
        bundleJson: cur.fileImportJsonDraft,
        passphrase: cur.fileImportPassDraft,
        includeProxy: cur.includeProxy,
      });
      snapshot = res.snapshot;
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.importSummary = res.summary;
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.fileImportBusy = false;
        render();
      }
    }
  });

  const defaultProxyPoolSourceTab = (pool?: ProxyPool): "sub" | "manual" => {
    if (isMobilePlatform(state.platform)) return "manual";
    if (!pool) return "sub";
    const hasSub =
      (pool.subscriptionNodes?.length ?? 0) > 0 || Boolean(pool.subscriptionUrl?.trim());
    if (hasSub || pool.proxies.length === 0) return "sub";
    return "manual";
  };

  const openProxyPoolModal = async () => {
    const pools = state.proxyPools ?? [];
    const firstPool: ProxyPool | undefined = pools[0];
    const selectedAccounts = firstPool
      ? state.accounts
          .filter((a) => a.proxyPoolId === firstPool.id)
          .map((a) => ({ providerId: a.providerId, uuid: a.uuid }))
      : [];
    const relayCfg = state.settings.relayProxy;
    await setModal({
      kind: "proxy-pool",
      poolId: firstPool ? firstPool.id : null,
      nameDraft: firstPool ? firstPool.name : "Default proxy pool",
      proxiesDraft: firstPool ? firstPool.proxies.join("\n") : "",
      timezoneDraft: firstPool?.timezone ?? "",
      bypassTunDraft: firstPool?.bypassTun ?? true,
      selectedAccounts,
      sourceTab: defaultProxyPoolSourceTab(firstPool),
      subUrlDraft: firstPool?.subscriptionUrl ?? "",
      subFilterDraft: firstPool?.nodeFilter ?? "",
      subNodes: (firstPool?.subscriptionNodes ?? []).map((n) => ({ ...n })),
      relayEnabledDraft: Boolean(relayCfg?.enabled),
      relayPoolIdDraft: relayCfg?.poolId ?? "",
      relayNodeIdDraft: relayCfg?.nodeId ?? "",
      relayManualUrlDraft: relayCfg?.manualUrl ?? "",
      relayBypassTunDraft: relayCfg?.bypassTun ?? true,
    });
  };

  document.querySelector("#proxy-pool-btn")?.addEventListener("click", openProxyPoolModal);
  document.querySelector("#settings-open-proxy-pool-btn")?.addEventListener("click", openProxyPoolModal);

  if (modal.kind === "proxy-pool") {
    document.querySelector<HTMLInputElement>("#relay-enabled-checkbox")?.addEventListener("change", (ev) => {
      if (modal.kind !== "proxy-pool" || modal.relaySaving) return;
      modal.relayEnabledDraft = (ev.currentTarget as HTMLInputElement).checked;
      modal.relayError = undefined;
      modal.relaySavedMsg = undefined;
      render();
    });
    document.querySelector<HTMLSelectElement>("#relay-pool-select")?.addEventListener("change", (ev) => {
      if (modal.kind !== "proxy-pool" || modal.relaySaving) return;
      modal.relayPoolIdDraft = (ev.currentTarget as HTMLSelectElement).value;
      modal.relayNodeIdDraft = "";
      modal.relayError = undefined;
      modal.relaySavedMsg = undefined;
      render();
    });
    document.querySelector<HTMLSelectElement>("#relay-node-select")?.addEventListener("change", (ev) => {
      if (modal.kind !== "proxy-pool" || modal.relaySaving) return;
      modal.relayNodeIdDraft = (ev.currentTarget as HTMLSelectElement).value;
      modal.relayError = undefined;
      modal.relaySavedMsg = undefined;
    });
    document.querySelector<HTMLInputElement>("#relay-manual-url-input")?.addEventListener("input", (ev) => {
      if (modal.kind !== "proxy-pool" || modal.relaySaving) return;
      modal.relayManualUrlDraft = (ev.currentTarget as HTMLInputElement).value;
      modal.relayError = undefined;
      modal.relaySavedMsg = undefined;
    });
    document.querySelector<HTMLInputElement>("#relay-bypass-tun-checkbox")?.addEventListener("change", (ev) => {
      if (modal.kind !== "proxy-pool" || modal.relaySaving) return;
      modal.relayBypassTunDraft = (ev.currentTarget as HTMLInputElement).checked;
      modal.relayError = undefined;
      modal.relaySavedMsg = undefined;
    });
    document.querySelector("#relay-save-btn")?.addEventListener("click", async () => {
      const cur = modal;
      if (cur.kind !== "proxy-pool" || cur.relaySaving) return;
      cur.relaySaving = true;
      cur.relayError = undefined;
      cur.relaySavedMsg = undefined;
      render();
      try {
        const nextState = await invoke<ManagerSnapshot>("update_relay_proxy_settings", {
          enabled: cur.relayEnabledDraft,
          poolId: cur.relayPoolIdDraft.trim() || null,
          nodeId: cur.relayPoolIdDraft.trim() ? (cur.relayNodeIdDraft.trim() || null) : null,
          manualUrl: cur.relayPoolIdDraft.trim() ? null : (cur.relayManualUrlDraft.trim() || null),
          bypassTun: cur.relayBypassTunDraft,
        });
        snapshot = nextState;
        if (modal === cur) {
          cur.relaySavedMsg = t("Global relay proxy saved");
        }
      } catch (err) {
        if (modal === cur) {
          cur.relayError = String(err);
        }
      } finally {
        cur.relaySaving = false;
        if (modal === cur) {
          render();
        }
      }
    });

    document.querySelectorAll<HTMLButtonElement>("[data-select-pool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (modal.kind !== "proxy-pool" || modal.saving || modal.subFetching) return;
        const pid = btn.dataset.selectPool;
        const found = (state.proxyPools ?? []).find((p) => p.id === pid);
        if (!found) return;
        modal = {
          kind: "proxy-pool",
          poolId: found.id,
          nameDraft: found.name,
          proxiesDraft: found.proxies.join("\n"),
          timezoneDraft: found.timezone ?? "",
          bypassTunDraft: found.bypassTun ?? true,
          selectedAccounts: state.accounts
            .filter((a) => a.proxyPoolId === found.id)
            .map((a) => ({ providerId: a.providerId, uuid: a.uuid })),
          sourceTab: defaultProxyPoolSourceTab(found),
          subUrlDraft: found.subscriptionUrl ?? "",
          subFilterDraft: found.nodeFilter ?? "",
          subNodes: (found.subscriptionNodes ?? []).map((n) => ({ ...n })),
          relayEnabledDraft: modal.relayEnabledDraft,
          relayPoolIdDraft: modal.relayPoolIdDraft,
          relayNodeIdDraft: modal.relayNodeIdDraft,
          relayManualUrlDraft: modal.relayManualUrlDraft,
          relayBypassTunDraft: modal.relayBypassTunDraft,
          relaySavedMsg: modal.relaySavedMsg,
        };
        render();
      });
    });

    document.querySelector("#pool-new-tab-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool" || modal.saving || modal.subFetching) return;
      modal = {
        kind: "proxy-pool",
        poolId: null,
        nameDraft: `Proxy pool ${(state.proxyPools ?? []).length + 1}`,
        proxiesDraft: "",
        timezoneDraft: "",
        bypassTunDraft: true,
        selectedAccounts: [],
        sourceTab: defaultProxyPoolSourceTab(),
        subUrlDraft: "",
        subFilterDraft: "",
        subNodes: [],
        relayEnabledDraft: modal.relayEnabledDraft,
        relayPoolIdDraft: modal.relayPoolIdDraft,
        relayNodeIdDraft: modal.relayNodeIdDraft,
        relayManualUrlDraft: modal.relayManualUrlDraft,
        relayBypassTunDraft: modal.relayBypassTunDraft,
        relaySavedMsg: modal.relaySavedMsg,
      };
      render();
    });

    document.querySelectorAll<HTMLButtonElement>("[data-pool-source-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (modal.kind !== "proxy-pool" || modal.saving || modal.testing || modal.subFetching) {
          return;
        }
        const tab = btn.dataset.poolSourceTab === "manual" ? "manual" : "sub";
        if (modal.sourceTab === tab) return;
        modal.sourceTab = tab;
        modal.error = undefined;
        render();
      });
    });

    document.querySelector<HTMLInputElement>("#pool-sub-url-input")?.addEventListener("input", (ev) => {
      if (modal.kind === "proxy-pool") {
        modal.subUrlDraft = (ev.currentTarget as HTMLInputElement).value;
        modal.subError = undefined;
        modal.error = undefined;
      }
    });
    document.querySelector<HTMLInputElement>("#pool-sub-filter-input")?.addEventListener("input", (ev) => {
      if (modal.kind !== "proxy-pool") return;
      modal.subFilterDraft = (ev.currentTarget as HTMLInputElement).value;
      render();
    });
    document.querySelector("#pool-sub-fetch-btn")?.addEventListener("click", async () => {
      const cur = modal;
      if (cur.kind !== "proxy-pool" || cur.subFetching || cur.saving || cur.testing) return;
      const source = cur.subUrlDraft.trim();
      if (!source) {
        cur.subError = "Enter a subscription URL or a shared node link";
        render();
        return;
      }
      cur.subFetching = true;
      cur.subError = undefined;
      cur.error = undefined;
      render();
      try {
        const fetched = await invoke<SubscriptionNode[]>("fetch_subscription_nodes", { source });
        const terms = cur.subFilterDraft
          .split(/[|,，\s]+/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const mapped = fetched.map((n, idx) => ({
          ...n,
          enabled:
            terms.length > 0
              ? terms.some((t) => n.name.toLowerCase().includes(t))
              : idx < 40,
        }));
        if (modal === cur) {
          cur.subNodes = mapped;
          cur.subTestMap = undefined;
        }
      } catch (err) {
        if (modal === cur) cur.subError = String(err);
      } finally {
        if (modal === cur) {
          cur.subFetching = false;
          render();
        }
      }
    });
    document.querySelector("#pool-sub-select-matched-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      const terms = modal.subFilterDraft
        .split(/[|,，\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      modal.subNodes = modal.subNodes.map((n) => ({
        ...n,
        enabled:
          terms.length === 0 || terms.some((t) => n.name.toLowerCase().includes(t)),
      }));
      render();
    });
    document.querySelector("#pool-sub-select-all-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      modal.subNodes = modal.subNodes.map((n) => ({ ...n, enabled: true }));
      render();
    });
    document.querySelector("#pool-sub-clear-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      modal.subNodes = modal.subNodes.map((n) => ({ ...n, enabled: false }));
      render();
    });
    document.querySelector("#pool-sub-keep-ok-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      const map = modal.subTestMap ?? {};
      modal.subNodes = modal.subNodes.map((n) => ({
        ...n,
        enabled: Boolean(map[n.id]?.ok),
      }));
      render();
    });
    document.querySelector("#pool-sub-sort-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      const map = modal.subTestMap ?? {};
      const rank = (n: SubscriptionNode) => {
        const r = map[n.id];
        if (!r) return Number.MAX_SAFE_INTEGER;
        if (!r.ok) return Number.MAX_SAFE_INTEGER - 1;
        return r.latencyMs;
      };
      modal.subNodes = [...modal.subNodes].sort((a, b) => rank(a) - rank(b));
      render();
    });
    document.querySelectorAll<HTMLInputElement>("[data-sub-node-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (modal.kind !== "proxy-pool") return;
        const nid = cb.dataset.subNodeId;
        const node = modal.subNodes.find((n) => n.id === nid);
        if (node) {
          node.enabled = cb.checked;
        }
        render();
      });
    });

    document.querySelector<HTMLInputElement>("#pool-name-input")?.addEventListener("input", (e) => {
      if (modal.kind === "proxy-pool") {
        modal.nameDraft = (e.currentTarget as HTMLInputElement).value;
      }
    });
    document.querySelector<HTMLTextAreaElement>("#pool-proxies-input")?.addEventListener("input", (e) => {
      if (modal.kind === "proxy-pool") {
        modal.proxiesDraft = (e.currentTarget as HTMLTextAreaElement).value;
        modal.testResults = undefined;
        const cntEl = document.querySelector("#pool-manual-count");
        if (cntEl) {
          const cnt = modal.proxiesDraft
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter((s) => s && !s.startsWith("#")).length;
          cntEl.textContent = `(${cnt})`;
        }
      }
    });
    document.querySelector<HTMLInputElement>("#pool-timezone-input")?.addEventListener("input", (e) => {
      if (modal.kind === "proxy-pool") {
        modal.timezoneDraft = (e.currentTarget as HTMLInputElement).value;
      }
    });
    document
      .querySelector<HTMLInputElement>("#pool-bypass-tun-checkbox")
      ?.addEventListener("change", (e) => {
        if (modal.kind === "proxy-pool") {
          modal.bypassTunDraft = (e.currentTarget as HTMLInputElement).checked;
        }
      });
    document.querySelectorAll<HTMLButtonElement>("[data-pool-timezone-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (modal.kind !== "proxy-pool") return;
        modal.timezoneDraft = btn.dataset.poolTimezonePreset ?? "";
        render();
      });
    });

    document.querySelector("#pool-select-all-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      modal.selectedAccounts = state.accounts
        .filter((a) => a.providerId !== "hark" && a.providerId !== "xiaodou")
        .map((a) => ({ providerId: a.providerId, uuid: a.uuid }));
      render();
    });
    document.querySelector("#pool-select-unassigned-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      modal.selectedAccounts = state.accounts
        .filter(
          (a) =>
            a.providerId !== "hark" &&
            a.providerId !== "xiaodou" &&
            !a.proxyPoolId &&
            !a.proxyUrl
        )
        .map((a) => ({ providerId: a.providerId, uuid: a.uuid }));
      render();
    });
    document.querySelector("#pool-clear-select-btn")?.addEventListener("click", () => {
      if (modal.kind !== "proxy-pool") return;
      modal.selectedAccounts = [];
      render();
    });

    document.querySelectorAll<HTMLInputElement>("[data-pool-account-uuid]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (modal.kind !== "proxy-pool") return;
        const uuid = cb.dataset.poolAccountUuid ?? "";
        const pid = (cb.dataset.poolAccountProvider as ProviderId) || provider.id;
        const key: AccountKey = { providerId: pid, uuid };
        if (cb.checked) {
          if (!modal.selectedAccounts.some((k) => k.providerId === key.providerId && k.uuid === key.uuid)) {
            modal.selectedAccounts = [...modal.selectedAccounts, key];
          }
        } else {
          modal.selectedAccounts = modal.selectedAccounts.filter(
            (k) => !(k.providerId === key.providerId && k.uuid === key.uuid)
          );
        }
        render();
      });
    });

    document.querySelector("#pool-test-btn")?.addEventListener("click", async () => {
      const cur = modal;
      if (cur.kind !== "proxy-pool" || cur.testing || cur.subFetching) return;
      const targetTab: "sub" | "manual" = isMobilePlatform(state.platform) ? "manual" : cur.sourceTab;
      if (targetTab === "sub") {
        if (!cur.subNodes.some((n) => n.enabled)) {
          cur.subError = "Select at least one subscription node";
          render();
          return;
        }
      } else {
        const lines = cur.proxiesDraft
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => s && !s.startsWith("#"));
        if (lines.length === 0) {
          cur.error = "Enter at least one proxy address";
          render();
          return;
        }
      }
      const targetProviderId = resolveProxyPoolTestProviderId(
        cur.selectedAccounts,
        provider.id,
        targetTab === "sub",
        state.providers
      );
      cur.testing = true;
      cur.error = undefined;
      if (targetTab === "sub") {
        cur.subError = undefined;
      }
      render();
      try {
        if (targetTab === "sub") {
          const res = await invoke<ProxyPoolNodeTestResult[]>("test_proxy_pool", {
            providerId: targetProviderId,
            rawProxies: [],
            subscriptionNodes: cur.subNodes,
            bypassTun: cur.bypassTunDraft,
          });
          if (modal === cur) {
            const nextMap: Record<string, ProxyPoolSubLatency> = {};
            for (const r of res) {
              if (r.nodeId) {
                nextMap[r.nodeId] = {
                  ok: r.ok,
                  latencyMs: r.latencyMs,
                  message: r.message,
                };
              }
            }
            cur.subTestMap = nextMap;
          }
        } else {
          const lines = cur.proxiesDraft.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          const res = await invoke<ProxyPoolNodeTestResult[]>("test_proxy_pool", {
            providerId: targetProviderId,
            rawProxies: lines,
            subscriptionNodes: null,
            bypassTun: cur.bypassTunDraft,
          });
          if (modal === cur) {
            cur.testResults = res;
          }
        }
      } catch (err) {
        if (modal === cur) {
          if (targetTab === "sub") {
            cur.subError = String(err);
          } else {
            cur.error = String(err);
          }
        }
      } finally {
        if (modal === cur) {
          cur.testing = false;
          render();
        }
      }
    });

    document.querySelector("#pool-delete-btn")?.addEventListener("click", async () => {
      if (modal.kind !== "proxy-pool" || !modal.poolId || modal.saving) return;
      modal.saving = true;
      render();
      const ok = await callCommand("delete_proxy_pool", { poolId: modal.poolId });
      if (ok) {
        await setModal({ kind: "none" });
      } else if (modal.kind === "proxy-pool") {
        modal.saving = false;
        render();
      }
    });
  }

  const handleSmartSwitchProvider = async (targetPid: ProviderId) => {
    if (modal.kind !== "none" || state.conflicts.length > 0) return;
    const candidates = state.accounts.filter((a) => a.providerId === targetPid);
    if (candidates.length === 0) return;
    const ranked = [...candidates]
      .filter((a) => scoreAccountAvailability(a, findAccountPageError(state, a)).available)
      .sort((a, b) => compareAccountAvailability(a, b, state));
    const best = ranked[0];
    if (!best) {
      if (snapshot) {
        snapshot = { ...snapshot, notice: "No available online accounts. Sign in or wait for sync." };
        rerenderPreservingScroll();
      }
      return;
    }
    if (isSameKey(state.activeAccount, best)) {
      if (snapshot) {
        snapshot = {
          ...snapshot,
          notice: "This account already has the most available quota",
        };
        rerenderPreservingScroll();
      }
      return;
    }
    const alreadyWarm = state.warmAccounts.some(
      (k) => k.providerId === best.providerId && k.uuid === best.uuid
    );
    await callCommand(
      "switch_account",
      { providerId: best.providerId, uuid: best.uuid },
      alreadyWarm ? null : { providerId: best.providerId, uuid: best.uuid }
    );
  };

  document.querySelector("#smart-switch-btn")?.addEventListener("click", async () => {
    await handleSmartSwitchProvider(provider.id);
  });

  document.querySelectorAll<HTMLElement>("[data-smart-switch-provider]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const targetPid = (btn.dataset.smartSwitchProvider as ProviderId) || provider.id;
      await handleSmartSwitchProvider(targetPid);
    });
  });

  document.querySelector("#sort-quota-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "none" || state.conflicts.length > 0) return;
    const candidates = state.accounts.filter((a) => a.providerId === provider.id);
    if (candidates.length <= 1) return;
    const sorted = [...candidates].sort((a, b) => compareAccountAvailability(a, b, state));
    const orderedUuids = sorted.map((a) => a.uuid);
    const changed = orderedUuids.some((u, idx) => u !== candidates[idx].uuid);
    if (!changed) {
      if (snapshot) {
        snapshot = {
          ...snapshot,
          notice: "Already sorted by available quota, highest first",
        };
        rerenderPreservingScroll();
      }
      return;
    }
    await callCommand("reorder_accounts", {
      providerId: provider.id,
      orderedUuids,
    });
  });

  const openOfficial = async () => {
    await callCommand("open_official_site", { providerId: provider.id });
  };
  document.querySelector("#open-site-btn")?.addEventListener("click", openOfficial);
  document.querySelector("#stage-open-site-btn")?.addEventListener("click", openOfficial);

  document.querySelector("#sync-all-btn")?.addEventListener("click", async () => {
    const btn = document.querySelector("#sync-all-btn");
    btn?.classList.add("spinning");
    try {
      await callCommand("trigger_quota_sync");
    } finally {
      setTimeout(() => btn?.classList.remove("spinning"), 650);
    }
  });

  const openAddModal = async () => {
    await setModal({ kind: "add", providerId: provider.id, draft: "", proxyDraft: "", customUrlDraft: "", timezoneDraft: "", cookieDraft: "" });
  };
  document.querySelector("#add-account-btn")?.addEventListener("click", openAddModal);
  document.querySelector("#stage-add-btn")?.addEventListener("click", openAddModal);

  const cueAuthModal = modal.kind === "cue-auth" ? modal : null;
  const activeDirectTarget = (() => {
    if (cueAuthModal) {
      const pid = cueAuthModal.providerId ?? "cue";
      if (pid === "api" || pid === "cli") {
        const ext = (state.externalAgents ?? []).find((e) => e.id === cueAuthModal.uuid);
        return ext
          ? {
              providerId: pid as ProviderId,
              uuid: ext.id,
              displayName: ext.name,
              isExternal: true,
              externalAgent: ext,
            }
          : null;
      }
      const acc = state.accounts.find((a) => a.providerId === pid && a.uuid === cueAuthModal.uuid);
      return acc
        ? {
            providerId: acc.providerId,
            uuid: acc.uuid,
            displayName: displayAccountAlias(acc),
            isExternal: false,
            account: acc,
          }
        : null;
    }
    if (!state.activeAccount) return null;
    if (state.activeAccount.providerId === "api" || state.activeAccount.providerId === "cli") {
      const ext = (state.externalAgents ?? []).find((e) => e.id === state.activeAccount?.uuid);
      return ext
        ? {
            providerId: state.activeAccount.providerId,
            uuid: ext.id,
            displayName: ext.name,
            isExternal: true,
            externalAgent: ext,
          }
        : null;
    }
    const candidate = state.accounts.find(
      (a) =>
        a.providerId === state.activeAccount?.providerId &&
        a.uuid === state.activeAccount?.uuid
    );
    if (!candidate) return null;
    if (candidate.providerId === "cue" || candidate.providerId === "dot" || usesNativeDirectStage(candidate)) {
      return {
        providerId: candidate.providerId,
        uuid: candidate.uuid,
        displayName: candidate.alias,
        isExternal: false,
        account: candidate,
      };
    }
    return null;
  })();

  if (activeDirectTarget) {
    const activeCueUuid = activeDirectTarget.uuid;
    const activeDirectPid = activeDirectTarget.providerId;
    const activeDraftKey = `${activeDirectPid}:${activeCueUuid}`;
    const runCueStageAction = async (fn: () => Promise<void>) => {
      if (cueStageBusy) return;
      cueStageBusy = true;
      cueStageError = "";
      rerenderPreservingScroll();
      try {
        await fn();
      } catch (err) {
        cueStageError = String(err);
      } finally {
        cueStageBusy = false;
        rerenderPreservingScroll();
      }
    };

    document.querySelector("#direct-search-toggle-btn")?.addEventListener("click", () => {
      directSearchOpen = !directSearchOpen;
      if (!directSearchOpen) {
        directSearchQuery = "";
      }
      rerenderPreservingScroll();
      if (directSearchOpen) {
        document.querySelector<HTMLInputElement>("#direct-search-input")?.focus();
      }
    });
    document.querySelector<HTMLInputElement>("#direct-search-input")?.addEventListener("input", (ev) => {
      directSearchQuery = (ev.currentTarget as HTMLInputElement).value;
      rerenderPreservingScroll();
    });
    document.querySelector("#direct-search-clear-btn")?.addEventListener("click", () => {
      directSearchOpen = false;
      directSearchQuery = "";
      rerenderPreservingScroll();
    });
    document.querySelector("#direct-export-md-btn")?.addEventListener("click", () => {
      const chat = (state.cueDirectChats ?? []).find(
        (c) => (c.providerId ?? "cue") === activeDirectPid && c.accountUuid === activeCueUuid
      );
      if (!chat || chat.messages.length === 0) return;
      void exportConversationMarkdown(
        `${activeDirectTarget.displayName}-chat-history.md`,
        `${activeDirectTarget.displayName} direct chat history`,
        chat.messages,
        (err) => {
          cueStageError = err;
          rerenderPreservingScroll();
        }
      );
    });
    document.querySelectorAll<HTMLButtonElement>("[data-copy-direct-msg-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mid = btn.dataset.copyDirectMsgId;
        const chat = (state.cueDirectChats ?? []).find(
          (c) => (c.providerId ?? "cue") === activeDirectPid && c.accountUuid === activeCueUuid
        );
        const msg = chat?.messages.find((m) => m.id === mid);
        if (msg?.content) {
          void copyTextWithFlash(msg.content, btn);
        }
      });
    });
    document.querySelector("#ext-direct-edit-btn")?.addEventListener("click", async () => {
      if (activeDirectTarget.externalAgent) {
        await openExternalAgentsModal(activeDirectTarget.externalAgent);
      }
    });

    const readFileBase64 = (file: File): Promise<{ dataUrl: string; base64: string }> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          const comma = dataUrl.indexOf(",");
          resolve({
            dataUrl,
            base64: comma >= 0 ? dataUrl.slice(comma + 1) : "",
          });
        };
        reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
        reader.readAsDataURL(file);
      });

    const appendDirectFiles = async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const canBinary = activeDirectPid === "muse";
      const maxSize = canBinary ? 8 * 1024 * 1024 : 60 * 1024;
      const current = directAttachedFiles[activeDraftKey] ?? [];
      for (const file of Array.from(files)) {
        if (current.length >= 3) {
          cueStageError = "You can attach up to 3 files at a time";
          break;
        }
        if (file.size > maxSize) {
          cueStageError = `File “${file.name}” exceeds the ${canBinary ? "8MB" : "60KB"} limit`;
          continue;
        }
        const mime = (file.type || "application/octet-stream").trim();
        const isImg = mime.startsWith("image/");
        try {
          if (isImg && canBinary) {
            const { dataUrl, base64 } = await readFileBase64(file);
            current.push({
              name: file.name || `image-${Date.now()}.png`,
              mimeType: mime,
              size: file.size,
              isBinary: true,
              dataBase64: base64,
              previewDataUrl: file.size <= 4 * 1024 * 1024 ? dataUrl : undefined,
            });
            continue;
          }
          if (file.size <= 60 * 1024 && !isImg) {
            const text = await file.text();
            if (!text.includes("\u0000")) {
              current.push({
                name: file.name,
                mimeType: mime,
                size: file.size,
                isBinary: false,
                textContent: text,
              });
              continue;
            }
          }
          if (!canBinary) {
            cueStageError = `“${file.name}” is a binary file. Only code/text attachments are supported.`;
            continue;
          }
          const { base64 } = await readFileBase64(file);
          current.push({
            name: file.name || `file-${Date.now()}.bin`,
            mimeType: mime,
            size: file.size,
            isBinary: true,
            dataBase64: base64,
          });
        } catch {
          cueStageError = `Failed to read file “${file.name}”`;
        }
      }
      directAttachedFiles[activeDraftKey] = current;
      rerenderPreservingScroll();
    };
    document.querySelector("#direct-attach-btn")?.addEventListener("click", () => {
      document.querySelector<HTMLInputElement>("#direct-file-input")?.click();
    });
    document.querySelector<HTMLInputElement>("#direct-file-input")?.addEventListener("change", (ev) => {
      const input = ev.currentTarget as HTMLInputElement;
      void appendDirectFiles(input.files);
      input.value = "";
    });
    document.querySelectorAll<HTMLButtonElement>("[data-remove-attach-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.removeAttachIdx ?? "-1");
        const arr = directAttachedFiles[activeDraftKey] ?? [];
        if (idx >= 0 && idx < arr.length) {
          arr.splice(idx, 1);
          directAttachedFiles[activeDraftKey] = arr;
          rerenderPreservingScroll();
        }
      });
    });

    document.querySelector("#dot-browser-login-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("start_dot_browser_login", {
          uuid: activeCueUuid,
        });
      });
    });
    document.querySelector("#dot-cancel-waiting-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("cancel_dot_browser_login", {
          uuid: activeCueUuid,
        });
      });
    });
    document.querySelector("#dot-copy-oauth-url-btn")?.addEventListener("click", async () => {
      const url = snapshot?.dotOauthAuthorizeUrl;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        if (snapshot) {
          snapshot = { ...snapshot, notice: "Copied the OpenAI authorization link." };
          rerenderPreservingScroll();
        }
      } catch (err) {
        cueStageError = String(err);
        rerenderPreservingScroll();
      }
    });
    document.querySelector("#dot-toggle-paste-btn")?.addEventListener("click", () => {
      dotShowManualPaste = !dotShowManualPaste;
      cueStageError = "";
      rerenderPreservingScroll();
    });
    const dotCallbackInput = document.querySelector<HTMLTextAreaElement>("#dot-callback-input");
    dotCallbackInput?.addEventListener("input", () => {
      dotCallbackDraft = dotCallbackInput.value;
      cueStageError = "";
    });
    document.querySelector("#dot-complete-callback-btn")?.addEventListener("click", () => {
      const raw = dotCallbackDraft.trim();
      if (!raw) {
        cueStageError = "Paste a callback URL or OpenAI access token first.";
        rerenderPreservingScroll();
        return;
      }
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("complete_dot_oauth_callback", {
          uuid: activeCueUuid,
          input: raw,
        });
        dotCallbackDraft = "";
        dotShowManualPaste = false;
      });
    });
    document.querySelector("#dot-logout-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        dotCallbackDraft = "";
        dotShowManualPaste = false;
        snapshot = await invoke<ManagerSnapshot>("logout_dot_account", {
          uuid: activeCueUuid,
        });
      });
    });

    document.querySelector("#cue-browser-login-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("start_cue_browser_login", {
          uuid: activeCueUuid,
        });
      });
    });

    document.querySelector("#cue-open-ext-btn")?.addEventListener("click", async () => {
      try {
        await invoke<void>("open_external_url", {
          url: "https://cue.im/login",
        });
      } catch (err) {
        cueStageError = String(err);
        rerenderPreservingScroll();
      }
    });

    const cueTokenInput = document.querySelector<HTMLTextAreaElement>("#cue-token-input");
    cueTokenInput?.addEventListener("input", () => {
      cueTokenDraft = cueTokenInput.value;
      cueStageError = "";
    });

    document.querySelector("#cue-import-token-btn")?.addEventListener("click", () => {
      const raw = cueTokenDraft.trim();
      if (!raw) {
        cueStageError = "Paste a Cue token, callback URL, or Cookie first";
        rerenderPreservingScroll();
        return;
      }
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("import_cue_token_or_cookies", {
          uuid: activeCueUuid,
          rawInput: raw,
        });
        cueTokenDraft = "";
        cueShowTokenPaste = false;
      });
    });

    document.querySelector("#cue-toggle-paste-btn")?.addEventListener("click", () => {
      cueShowTokenPaste = !cueShowTokenPaste;
      cueStageError = "";
      rerenderPreservingScroll();
    });

    document.querySelector("#cue-refresh-status-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        if (activeDirectPid === "cue") {
          snapshot = await invoke<ManagerSnapshot>("refresh_cue_account_status", {
            uuid: activeCueUuid,
          });
        } else {
          snapshot = await invoke<ManagerSnapshot>("reload_account", {
            providerId: activeDirectPid,
            uuid: activeCueUuid,
          });
        }
      });
    });

    const switchBackToWebView = async () => {
      if (modal.kind === "cue-auth") {
        await setModal({ kind: "none" });
      }
      await runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("set_account_lightweight_chat", {
          providerId: activeDirectPid,
          uuid: activeCueUuid,
          enabled: false,
        });
      });
    };

    document.querySelector("#direct-switch-webview-btn")?.addEventListener("click", () => {
      void switchBackToWebView();
    });
    document.querySelectorAll<HTMLButtonElement>(".direct-switch-webview-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        void switchBackToWebView();
      });
    });

    const cancelDirectMsg = (msgId: string) => {
      if (!msgId) return;
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("cancel_direct_message", {
          providerId: activeDirectPid,
          uuid: activeCueUuid,
          msgId,
        });
      });
    };
    document.querySelector("#cue-direct-stop-btn")?.addEventListener("click", (ev) => {
      const msgId = (ev.currentTarget as HTMLButtonElement).dataset.stopMsgId ?? "";
      cancelDirectMsg(msgId);
    });
    document.querySelectorAll<HTMLButtonElement>("[data-direct-cancel-msg-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cancelDirectMsg(btn.dataset.directCancelMsgId ?? "");
      });
    });
    document.querySelectorAll<HTMLButtonElement>("[data-direct-retry-msg-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msgId = btn.dataset.directRetryMsgId ?? "";
        if (!msgId) return;
        void runCueStageAction(async () => {
          snapshot = await invoke<ManagerSnapshot>("retry_direct_message", {
            providerId: activeDirectPid,
            uuid: activeCueUuid,
            msgId,
          });
        });
      });
    });
    document.querySelectorAll<HTMLButtonElement>("[data-approve-msg-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msgId = btn.dataset.approveMsgId ?? "";
        const decision = btn.dataset.approveDecision ?? "";
        if (!msgId || !decision) return;
        void runCueStageAction(async () => {
          snapshot = await invoke<ManagerSnapshot>("resolve_direct_approval", {
            providerId: activeDirectPid,
            uuid: activeCueUuid,
            msgId,
            decision,
          });
        });
      });
    });

    document.querySelector("#cue-goto-group-btn")?.addEventListener("click", async () => {
      if (modal.kind === "cue-auth") {
        await setModal({ kind: "none" });
      }
      if (isMobilePlatform(state.platform)) {
        transitionMobileTabTo("messages");
        mobileGroupListOpen = true;
      }
      viewMode = "groups";
      rerenderPreservingScroll();
    });

    document.querySelector("#cue-cancel-waiting-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("cancel_cue_browser_waiting", {
          uuid: activeCueUuid,
        });
      });
    });

    document.querySelector("#cue-toggle-paste-btn-close")?.addEventListener("click", () => {
      cueShowTokenPaste = false;
      cueStageError = "";
      rerenderPreservingScroll();
    });

    document.querySelector("#cue-logout-btn")?.addEventListener("click", () => {
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("logout_cue_account", {
          uuid: activeCueUuid,
        });
      });
    });

    const cueDirectInput = document.querySelector<HTMLTextAreaElement>("#cue-direct-input");
    const submitCueDirect = async () => {
      if (cueDirectSending || document.querySelector("#cue-direct-stop-btn")) return;
      const baseText = (cueDirectDrafts[activeDraftKey] ?? cueDirectInput?.value ?? "").trim();
      const files = directAttachedFiles[activeDraftKey] ?? [];
      if (!baseText && files.length === 0) return;
      const textFiles = files.filter((f) => !f.isBinary && f.textContent != null);
      const binFiles = files.filter((f) => f.isBinary && f.dataBase64);
      const attachBlock = textFiles
        .map((f) => {
          const ext = f.name.includes(".") ? f.name.split(".").pop()?.toLowerCase() ?? "text" : "text";
          return `[Attachment: ${f.name}]\n\`\`\`${ext}\n${(f.textContent ?? "").trimEnd()}\n\`\`\``;
        })
        .join("\n\n");
      const text = [baseText, attachBlock].filter(Boolean).join("\n\n");
      const uploadAttachments: DirectUploadAttachment[] = binFiles.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        dataBase64: f.dataBase64!,
        size: f.size,
      }));
      const directScrollKey = `direct:${activeDirectPid}:${activeCueUuid}`;
      cueDirectSending = true;
      cueStageError = "";
      forceChatScrollBottomKeys.add(directScrollKey);
      rerenderPreservingScroll();
      try {
        snapshot = await invoke<ManagerSnapshot>("send_direct_message", {
          providerId: activeDirectPid,
          uuid: activeCueUuid,
          content: text,
          attachments: uploadAttachments.length > 0 ? uploadAttachments : undefined,
        });
        forceChatScrollBottomKeys.add(directScrollKey);
        cueDirectDrafts[activeDraftKey] = "";
        directAttachedFiles[activeDraftKey] = [];
      } catch (err) {
        cueStageError = String(err);
      } finally {
        cueDirectSending = false;
        rerenderPreservingScroll();
      }
    };

    cueDirectInput?.addEventListener("input", () => {
      cueDirectDrafts[activeDraftKey] = cueDirectInput.value;
    });
    cueDirectInput?.addEventListener("dragover", (e) => {
      e.preventDefault();
    });
    cueDirectInput?.addEventListener("drop", (e) => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        void appendDirectFiles(e.dataTransfer.files);
      }
    });
    cueDirectInput?.addEventListener("paste", (e) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const pasted: File[] = [];
      if (cd.files?.length) {
        pasted.push(...Array.from(cd.files));
      } else if (cd.items?.length) {
        for (const item of Array.from(cd.items)) {
          if (item.kind === "file") {
            const f = item.getAsFile();
            if (f) pasted.push(f);
          }
        }
      }
      if (pasted.length > 0 && activeDirectPid === "muse") {
        e.preventDefault();
        void appendDirectFiles(pasted);
      }
    });
    const cueSlashCtrl = bindSlashTemplateMenu(
      cueDirectInput,
      document.querySelector<HTMLElement>("#direct-slash-menu"),
      (nextVal) => {
        cueDirectDrafts[activeDraftKey] = nextVal;
      }
    );
    cueDirectInput?.addEventListener("keydown", (e) => {
      if (cueSlashCtrl.handleKeyDown(e)) {
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void submitCueDirect();
      }
    });
    document.querySelector("#cue-direct-send-btn")?.addEventListener("click", () => {
      void submitCueDirect();
    });
    document.querySelector("#direct-topics-toggle-btn")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      directTopicsOpen = !directTopicsOpen;
      rerenderPreservingScroll();
    });
    document.querySelector("#direct-topics-close-btn")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      directTopicsOpen = false;
      rerenderPreservingScroll();
    });
    document.querySelectorAll<HTMLElement>("[data-switch-topic-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const topicId = btn.dataset.switchTopicId;
        if (!topicId) return;
        directTopicsOpen = false;
        void runCueStageAction(async () => {
          snapshot = await invoke<ManagerSnapshot>("switch_direct_chat_topic", {
            providerId: activeDirectPid,
            uuid: activeCueUuid,
            topicId,
          });
        });
      });
    });
    document.querySelectorAll<HTMLElement>("[data-delete-topic-id]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const topicId = btn.dataset.deleteTopicId;
        if (!topicId) return;
        void runCueStageAction(async () => {
          snapshot = await invoke<ManagerSnapshot>("delete_direct_chat_topic", {
            providerId: activeDirectPid,
            uuid: activeCueUuid,
            topicId,
          });
          if (topicId === "__current__") {
            directTopicsOpen = false;
          }
        });
      });
    });
    document.querySelector("#cue-direct-new-topic-btn")?.addEventListener("click", () => {
      directTopicsOpen = false;
      void runCueStageAction(async () => {
        snapshot = await invoke<ManagerSnapshot>("clear_direct_chat", {
          providerId: activeDirectPid,
          uuid: activeCueUuid,
        });
      });
    });
  }

  document.querySelector("#dismiss-notice-btn")?.addEventListener("click", async () => {
    await callCommand("dismiss_notice");
  });

  const topToastEl = document.querySelector("#wx-top-toast");
  if (topToastEl) {
    topToastEl.addEventListener("mouseenter", () => {
      desktopNoticeHovering = true;
      clearDesktopNoticeTimer();
    });
    topToastEl.addEventListener("mouseleave", () => {
      desktopNoticeHovering = false;
      const cur = snapshot?.notice?.trim();
      if (cur) {
        scheduleDesktopNoticeDismiss(cur);
      }
    });
  }

  const toastEl = document.querySelector("#download-toast");
  if (toastEl) {
    toastEl.addEventListener("mouseenter", () => {
      clearDownloadToastTimer();
    });
    toastEl.addEventListener("mouseleave", () => {
      scheduleDownloadToastDismiss();
    });
  }
  document.querySelector<HTMLButtonElement>("#download-reveal-btn")?.addEventListener("click", async (ev) => {
    const rawId = (ev.currentTarget as HTMLButtonElement).dataset.downloadId;
    const downloadId = rawId ? Number(rawId) : NaN;
    if (!Number.isFinite(downloadId)) return;
    try {
      await invoke<void>("reveal_downloaded_file", { downloadId });
    } catch (err) {
      if (snapshot) {
        snapshot = { ...snapshot, notice: String(err) };
        rerenderPreservingScroll();
      }
    }
  });
  document.querySelector("#download-close-btn")?.addEventListener("click", () => {
    clearDownloadToastTimer();
    downloadToast = null;
    rerenderPreservingScroll();
  });

  document.querySelector("#check-update-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "none") return;
    await setModal({ kind: "update" });
    const stale =
      !updateState.result ||
      (!updateState.result.hasUpdate && Date.now() - updateState.lastCheckedAt > 5 * 60 * 1000);
    if (stale && !updateState.checking && !updateState.installing) {
      await runCheckForUpdates(false);
    }
  });

  document.querySelector("#update-recheck-btn")?.addEventListener("click", async () => {
    await runCheckForUpdates(false);
  });

  document.querySelector("#update-install-btn")?.addEventListener("click", async () => {
    await runDownloadAndInstall();
  });

  document.querySelector("#update-open-page-btn")?.addEventListener("click", async () => {
    const pageUrl = updateState.result?.releasePageUrl;
    if (!pageUrl) return;
    try {
      await invoke("open_external_url", { url: pageUrl });
    } catch (err) {
      updateState.error = String(err);
      rerenderPreservingScroll();
    }
  });

  document.querySelectorAll<HTMLElement>("[data-resolve-uuid]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uuid = btn.dataset.resolveUuid;
      const keepProviderId = btn.dataset.resolveProvider;
      if (uuid && keepProviderId) {
        await callCommand("resolve_uuid_conflict", { keepProviderId, uuid });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-copy-cookie-uuid]").forEach((button) => {
    let feedbackTimer: number | undefined;
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const uuid = button.dataset.copyCookieUuid;
      if (!uuid) return;
      const targetPid = resolveElementProviderId(button, provider.id);
      const copyKey = `${targetPid}:${uuid}`;
      if (copyingCookies.has(copyKey)) return;
      copyingCookies.add(copyKey);
      window.clearTimeout(feedbackTimer);
      const isIconBtn = button.classList.contains("copy-cookie-btn");
      const defaultText = button.dataset.origLabel ?? (button.textContent?.trim() || "Copy cookie");
      if (!isIconBtn && !button.dataset.origLabel) {
        button.dataset.origLabel = defaultText;
      }
      button.classList.remove("copied");
      button.dataset.copyLabel = "Copying…";
      try {
        await invoke<void>("copy_account_cookie", { providerId: targetPid, uuid });
        button.dataset.copyLabel = "Cookie copied";
        button.classList.add("copied");
        feedbackTimer = window.setTimeout(() => {
          button.classList.remove("copied");
          button.dataset.copyLabel = "Copy Cookie";
        }, 1800);
      } catch (err) {
        button.dataset.copyLabel = "Copy Cookie";
        if (snapshot) {
          snapshot = { ...snapshot, notice: String(err) };
          rerenderPreservingScroll();
        }
      } finally {
        copyingCookies.delete(copyKey);
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-reload-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const uuid = btn.dataset.reloadUuid;
      if (!uuid) return;
      const targetPid = resolveElementProviderId(btn, provider.id);
      const isActive =
        snapshot?.activeAccount?.providerId === targetPid &&
        snapshot?.activeAccount?.uuid === uuid;
      const optimistic = isActive ? { providerId: targetPid, uuid } : null;
      await callCommand("reload_account", { providerId: targetPid, uuid }, optimistic);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-relogin-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const uuid = btn.dataset.reloginUuid;
      if (!uuid) return;
      const targetPid = resolveElementProviderId(btn, provider.id);
      await callCommand(
        "clear_account_data",
        { providerId: targetPid, uuid },
        { providerId: targetPid, uuid }
      );
    });
  });

  document.querySelectorAll<HTMLElement>("[data-rename-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const uuid = btn.dataset.renameUuid;
      const targetPid = resolveElementProviderId(btn, provider.id);
      const acc = state.accounts.find((a) => a.providerId === targetPid && a.uuid === uuid);
      if (acc) {
        await setModal({
          kind: "rename",
          account: acc,
          draft: acc.autoAlias ? "" : acc.alias,
          proxyDraft: acc.proxyUrl ?? "",
      proxyPoolIdDraft: acc.proxyPoolId ?? "",
      proxyPoolNodeIdDraft: acc.proxyPoolNodeId ?? "",
          customUrlDraft: acc.customUrl ?? "",
          timezoneDraft: acc.timezone ?? "",
          cookieDraft: "",
          lightweightChat: Boolean(acc.lightweightChat),
        });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-toggle-lightweight-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const uuid = btn.dataset.toggleLightweightUuid;
      if (!uuid) return;
      const targetPid = resolveElementProviderId(btn, provider.id);
      const enabled = btn.dataset.lightweightEnabled !== "1";
      cueStageError = "";
      await callCommand("set_account_lightweight_chat", {
        providerId: targetPid,
        uuid,
        enabled,
      });
    });
  });

  document.querySelectorAll<HTMLElement>("[data-remove-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const uuid = btn.dataset.removeUuid;
      const targetPid = resolveElementProviderId(btn, provider.id);
      const acc = state.accounts.find((a) => a.providerId === targetPid && a.uuid === uuid);
      if (acc) {
        await setModal({ kind: "remove", account: acc });
      }
    });
  });

  document.querySelectorAll<HTMLElement>(".row-ops").forEach((ops) => {
    ops.addEventListener("click", (ev) => {
      ev.stopPropagation();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-move-uuid]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      if (modal.kind !== "none" || state.conflicts.length > 0) return;
      const uuid = btn.dataset.moveUuid;
      const dir = btn.dataset.moveDir;
      if (!uuid || (dir !== "up" && dir !== "down")) return;
      const ordered = state.accounts
        .filter((a) => a.providerId === provider.id)
        .map((a) => a.uuid);
      const idx = ordered.indexOf(uuid);
      if (idx === -1) return;
      const targetIdx = dir === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= ordered.length) return;
      [ordered[idx], ordered[targetIdx]] = [ordered[targetIdx], ordered[idx]];
      await callCommand("reorder_accounts", {
        providerId: provider.id,
        orderedUuids: ordered,
      });
    });
  });

  const mobileReorderEnabled = isMobilePlatform(state.platform) && state.conflicts.length === 0;
  document.querySelectorAll<HTMLElement>("[data-switch-uuid]").forEach((row) => {
    const rowProviderId = resolveElementProviderId(row, provider.id);
    row.addEventListener("dragstart", (ev) => {
      if (
        row.getAttribute("draggable") !== "true" ||
        isMobilePlatform(state.platform) ||
        modal.kind !== "none" ||
        state.conflicts.length > 0 ||
        busy
      ) {
        ev.preventDefault();
        return;
      }
      const uuid = row.dataset.switchUuid;
      if (!uuid) {
        ev.preventDefault();
        return;
      }
      draggingAccountUuid = uuid;
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", uuid);
      }
      requestAnimationFrame(() => row.classList.add("dragging"));
    });

    row.addEventListener("dragover", (ev) => {
      if (!draggingAccountUuid) return;
      const targetUuid = row.dataset.switchUuid;
      if (!targetUuid || targetUuid === draggingAccountUuid) return;
      ev.preventDefault();
      if (ev.dataTransfer) {
        ev.dataTransfer.dropEffect = "move";
      }
      const rect = row.getBoundingClientRect();
      const insertBefore = ev.clientY < rect.top + rect.height / 2;
      row.classList.toggle("drag-over-top", insertBefore);
      row.classList.toggle("drag-over-bottom", !insertBefore);
    });

    row.addEventListener("dragleave", (ev) => {
      if (row.contains(ev.relatedTarget as Node | null)) return;
      row.classList.remove("drag-over-top", "drag-over-bottom");
    });

    row.addEventListener("drop", async (ev) => {
      if (!draggingAccountUuid) return;
      ev.preventDefault();
      ev.stopPropagation();
      const srcUuid = draggingAccountUuid;
      const targetUuid = row.dataset.switchUuid;
      const insertBefore = row.classList.contains("drag-over-top");
      row.classList.remove("drag-over-top", "drag-over-bottom");
      if (!targetUuid || targetUuid === srcUuid) return;
      const ordered = state.accounts
        .filter((a) => a.providerId === provider.id)
        .map((a) => a.uuid);
      const fromIdx = ordered.indexOf(srcUuid);
      if (fromIdx === -1) return;
      ordered.splice(fromIdx, 1);
      const toIdx = ordered.indexOf(targetUuid);
      if (toIdx === -1) return;
      ordered.splice(insertBefore ? toIdx : toIdx + 1, 0, srcUuid);
      draggingAccountUuid = null;
      await callCommand("reorder_accounts", {
        providerId: provider.id,
        orderedUuids: ordered,
      });
    });

    row.addEventListener("dragend", () => {
      draggingAccountUuid = null;
      document
        .querySelectorAll<HTMLElement>(".account-row.dragging, .account-row.drag-over-top, .account-row.drag-over-bottom")
        .forEach((el) => {
          el.classList.remove("dragging", "drag-over-top", "drag-over-bottom");
        });
    });

    if (
      mobileReorderEnabled &&
      row.classList.contains("account-row") &&
      !mobileContactQuery.trim() &&
      state.accounts.filter((account) => account.providerId === rowProviderId).length > 1
    ) {
      row.addEventListener("touchstart", (ev) => {
        if (ev.touches.length !== 1 || modal.kind !== "none" || busy || mobileAccountDragState) return;
        const target = ev.target instanceof Element ? ev.target : null;
        if (target?.closest("button, a, input, select, textarea")) return;
        const touch = ev.changedTouches[0];
        const uuid = row.dataset.switchUuid;
        const list = row.closest<HTMLElement>(".qq-section-inner, .account-list");
        const scrollContainer = row.closest<HTMLElement>(".mobile-im-scroll") ?? list;
        if (!touch || !uuid || !list || !scrollContainer) return;
        const drag: MobileAccountDragState = {
          row,
          list,
          scrollContainer,
          providerId: rowProviderId,
          uuid,
          touchId: touch.identifier,
          startX: touch.clientX,
          startY: touch.clientY,
          offsetY: 0,
          latestX: touch.clientX,
          latestY: touch.clientY,
          holdTimer: 0,
          frame: 0,
          active: false,
          moved: false,
          placeholder: null,
          targetRow: null,
          insertBefore: true,
        };
        mobileAccountDragState = drag;
        drag.holdTimer = window.setTimeout(() => beginMobileAccountDrag(drag), 440);
      }, { passive: true });

      row.addEventListener("touchmove", (ev) => {
        const drag = mobileAccountDragState;
        if (!drag || drag.row !== row) return;
        if (ev.touches.length > 1) {
          clearMobileAccountDrag(drag);
          return;
        }
        const touch = Array.from(ev.changedTouches).find((entry) => entry.identifier === drag.touchId) ??
          Array.from(ev.touches).find((entry) => entry.identifier === drag.touchId);
        if (!touch) return;
        drag.latestX = touch.clientX;
        drag.latestY = touch.clientY;
        const distance = Math.hypot(drag.latestX - drag.startX, drag.latestY - drag.startY);
        if (!drag.active) {
          if (distance > 9) clearMobileAccountDrag(drag);
          return;
        }
        ev.preventDefault();
        if (distance > 6) drag.moved = true;
      }, { passive: false });

      row.addEventListener("touchend", async (ev) => {
        const drag = mobileAccountDragState;
        if (!drag || drag.row !== row) return;
        const touch = Array.from(ev.changedTouches).find((entry) => entry.identifier === drag.touchId);
        if (touch) {
          drag.latestX = touch.clientX;
          drag.latestY = touch.clientY;
          if (Math.hypot(drag.latestX - drag.startX, drag.latestY - drag.startY) > 6) drag.moved = true;
        }
        if (!drag.active || busy || modal.kind !== "none" || state.conflicts.length > 0) {
          clearMobileAccountDrag(drag);
          return;
        }
        const targetRow = drag.targetRow;
        const targetUuid = targetRow?.dataset.switchUuid;
        if (!drag.moved || !targetRow || !targetUuid || targetUuid === drag.uuid || !drag.list.contains(targetRow)) {
          clearMobileAccountDrag(drag);
          return;
        }
        const ordered = state.accounts
          .filter((account) => account.providerId === drag.providerId)
          .map((account) => account.uuid);
        const fromIdx = ordered.indexOf(drag.uuid);
        if (fromIdx === -1) {
          clearMobileAccountDrag(drag);
          return;
        }
        ordered.splice(fromIdx, 1);
        const toIdx = ordered.indexOf(targetUuid);
        if (toIdx === -1) {
          clearMobileAccountDrag(drag);
          return;
        }
        ordered.splice(drag.insertBefore ? toIdx : toIdx + 1, 0, drag.uuid);
        const originalOrder = state.accounts
          .filter((account) => account.providerId === drag.providerId)
          .map((account) => account.uuid);
        if (ordered.every((uuid, index) => uuid === originalOrder[index])) {
          clearMobileAccountDrag(drag);
          return;
        }

        const cardsBefore = Array.from(drag.list.querySelectorAll<HTMLElement>(".account-row[data-switch-uuid]"));
        const startTops = new Map<HTMLElement, number>();
        for (const card of cardsBefore) {
          startTops.set(card, card === row ? drag.latestY - drag.offsetY : card.getBoundingClientRect().top);
        }
        window.clearTimeout(drag.holdTimer);
        if (drag.frame) window.cancelAnimationFrame(drag.frame);
        drag.targetRow?.classList.remove("drag-over-top", "drag-over-bottom");
        drag.placeholder?.remove();
        row.classList.remove("dragging", "mobile-dragging");
        row.style.position = "";
        row.style.top = "";
        row.style.left = "";
        row.style.width = "";
        row.style.boxSizing = "";
        row.style.margin = "";
        row.style.zIndex = "";
        row.style.transition = "";
        row.style.transform = "";
        const insertAt = drag.insertBefore ? targetRow : targetRow.nextSibling;
        drag.list.insertBefore(row, insertAt);
        mobileAccountDragState = null;

        const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170;
        if (duration > 0) {
          const animatedRows: HTMLElement[] = [];
          const cardsAfter = Array.from(drag.list.querySelectorAll<HTMLElement>(".account-row[data-switch-uuid]"));
          for (const card of cardsAfter) {
            const startTop = startTops.get(card);
            if (startTop === undefined) continue;
            const deltaY = startTop - card.getBoundingClientRect().top;
            if (Math.abs(deltaY) < 0.5) continue;
            card.style.transition = "none";
            card.style.transform = `translate3d(0, ${deltaY}px, 0)`;
            animatedRows.push(card);
          }
          void drag.list.offsetHeight;
          window.requestAnimationFrame(() => {
            for (const card of animatedRows) {
              card.style.transition = `transform ${duration}ms cubic-bezier(0.22, 0.72, 0.18, 1)`;
              card.style.transform = "translate3d(0, 0, 0)";
            }
            window.setTimeout(() => {
              for (const card of animatedRows) {
                card.style.transition = "";
                card.style.transform = "";
              }
            }, duration + 40);
          });
        }
        suppressedMobileAccountClick = { uuid: drag.uuid, until: Date.now() + 700 };
        await callCommand("reorder_accounts", {
          providerId: drag.providerId,
          orderedUuids: ordered,
        }, null, duration + 30);
      }, { passive: true });

      row.addEventListener("touchcancel", () => {
        const drag = mobileAccountDragState;
        if (drag?.row === row) clearMobileAccountDrag(drag);
      }, { passive: true });
    }

    row.addEventListener("click", async () => {
      const uuid = row.dataset.switchUuid;
      if (!uuid) return;
      if (suppressedMobileAccountClick?.uuid === uuid) {
        if (Date.now() <= suppressedMobileAccountClick.until) {
          suppressedMobileAccountClick = null;
          return;
        }
        suppressedMobileAccountClick = null;
      }
      const targetPid = resolveElementProviderId(row, provider.id);
      await openAccountSession(targetPid, uuid);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-shortcut-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "settings" || modal.saving) return;
      modal.globalShortcut = btn.dataset.shortcutPreset ?? "";
      modal.error = undefined;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-timezone-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if ((modal.kind !== "add" && modal.kind !== "rename") || modal.saving) return;
      modal.timezoneDraft = btn.dataset.timezonePreset ?? "";
      modal.error = undefined;
      render();
    });
  });

  document.querySelector<HTMLSelectElement>("#modal-proxy-pool-select")?.addEventListener("change", (ev) => {
    if (modal.kind !== "add" && modal.kind !== "rename") return;
    modal.proxyPoolIdDraft = (ev.currentTarget as HTMLSelectElement).value;
    modal.proxyPoolNodeIdDraft = "";
    modal.proxyTestResult = null;
    modal.error = undefined;
    render();
  });

  document.querySelector<HTMLSelectElement>("#modal-proxy-pool-node-select")?.addEventListener("change", (ev) => {
    if (modal.kind !== "add" && modal.kind !== "rename") return;
    modal.proxyPoolNodeIdDraft = (ev.currentTarget as HTMLSelectElement).value;
    modal.proxyTestResult = null;
    modal.error = undefined;
    render();
  });

  document.querySelector<HTMLInputElement>("#modal-proxy-via-relay-toggle")?.addEventListener("change", (ev) => {
    if (modal.kind !== "add" && modal.kind !== "rename") return;
    modal.proxyViaRelayDraft = (ev.currentTarget as HTMLInputElement).checked;
    modal.proxyTestResult = null;
    modal.error = undefined;
    render();
  });

  document.querySelector("#proxy-test-btn")?.addEventListener("click", async () => {
    const currentModal = modal;
    if (currentModal.kind !== "add" && currentModal.kind !== "rename") return;
    if (currentModal.saving || currentModal.proxyTesting) return;
    const pid =
      currentModal.kind === "add" ? currentModal.providerId : currentModal.account.providerId;
    currentModal.proxyTesting = true;
    currentModal.proxyTestResult = null;
    currentModal.error = undefined;
    render();
    try {
      const res = await invoke<ProxyTestResult>("test_account_proxy", {
        providerId: pid,
        proxyUrl: currentModal.proxyDraft.trim(),
        accountUuid: currentModal.kind === "rename" ? currentModal.account.uuid : null,
        proxyPoolId: (currentModal.proxyPoolIdDraft ?? "").trim() || null,
        proxyPoolNodeId: (currentModal.proxyPoolNodeIdDraft ?? "").trim() || null,
      });
      if (modal === currentModal) {
        currentModal.proxyTestResult = res;
      }
    } catch (err) {
      if (modal === currentModal) {
        currentModal.error = String(err);
      }
    } finally {
      currentModal.proxyTesting = false;
      if (modal === currentModal) {
        render();
      }
    }
  });

  document.querySelector("#modal-clear-data-btn")?.addEventListener("click", async () => {
    const currentModal = modal;
    if (currentModal.kind !== "rename" || currentModal.saving) return;
    if (!currentModal.confirmClear) {
      currentModal.confirmClear = true;
      render();
      return;
    }
    currentModal.error = undefined;
    currentModal.saving = true;
    render();
    let cleared = false;
    try {
      cleared = await callCommand("clear_account_data", {
        providerId: currentModal.account.providerId,
        uuid: currentModal.account.uuid,
      });
    } finally {
      currentModal.saving = false;
      if (modal === currentModal && !cleared) {
        currentModal.confirmClear = false;
        render();
      }
    }
    if (cleared && modal === currentModal) {
      await setModal({ kind: "none" });
    }
  });

  document.querySelector<HTMLInputElement>("#modal-tray-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.minimizeToTray = (ev.currentTarget as HTMLInputElement).checked;
    }
  });

  document.querySelector<HTMLInputElement>("#modal-auto-approve-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.autoApprove = (ev.currentTarget as HTMLInputElement).checked;
    }
  });

  document.querySelector<HTMLInputElement>("#modal-isolate-proxy-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.isolateSameProxyKeepAlive = (ev.currentTarget as HTMLInputElement).checked;
    }
  });
  document.querySelector<HTMLInputElement>("#modal-protocol-transport-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.enableProtocolTransport = (ev.currentTarget as HTMLInputElement).checked;
    }
  });
  const applyZoomPreview = (zoomPercent: number) => {
    if (modal.kind !== "settings" || modal.saving) return;
    const value = clampUiZoomPercent(zoomPercent);
    modal.uiZoomPercent = value;
    const slider = document.querySelector<HTMLInputElement>("#modal-ui-zoom-slider");
    if (slider) slider.value = String(value);
    const pctEl = document.querySelector("#modal-ui-zoom-pct");
    if (pctEl) pctEl.textContent = `${value}%`;
    document.querySelectorAll<HTMLButtonElement>("[data-ui-zoom-preset]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.uiZoomPreset) === value);
    });
    void applyFrontendUiZoom(value, false);
  };
  document.querySelector<HTMLInputElement>("#modal-ui-zoom-slider")?.addEventListener("input", (ev) => {
    applyZoomPreview(Number((ev.currentTarget as HTMLInputElement).value));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-ui-zoom-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyZoomPreview(Number(btn.dataset.uiZoomPreset));
    });
  });
  document.querySelector("#modal-ui-zoom-reset-btn")?.addEventListener("click", () => {
    applyZoomPreview(100);
  });
  document.querySelector<HTMLInputElement>("#modal-reply-notification-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.replyNotificationEnabled = (ev.currentTarget as HTMLInputElement).checked;
    }
  });
  document.querySelector<HTMLInputElement>("#modal-reply-sound-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.replySoundEnabled = (ev.currentTarget as HTMLInputElement).checked;
      if (modal.replySoundEnabled) ensureNotifyAudioContext();
    }
  });
  document.querySelector<HTMLInputElement>("#modal-reply-sound-volume")?.addEventListener("input", (ev) => {
    if (modal.kind !== "settings") return;
    const val = Math.max(10, Math.min(100, Number((ev.currentTarget as HTMLInputElement).value) || 85));
    modal.replySoundVolume = val;
    const pctEl = document.querySelector("#modal-reply-sound-volume-pct");
    if (pctEl) pctEl.textContent = `${val}%`;
  });
  document.querySelectorAll<HTMLButtonElement>("[data-reply-sound-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "settings" || modal.saving) return;
      const presetId = resolveReplySoundPreset(btn.dataset.replySoundPreset).id;
      modal.replySoundPreset = presetId;
      modal.replySoundCustomName = null;
      modal.replySoundCustomDataUrl = null;
      modal.clearReplySoundCustom = true;
      modal.replySoundEnabled = true;
      modal.error = undefined;
      ensureNotifyAudioContext();
      render();
      playReplyNotificationSound(true, {
        volume: modal.replySoundVolume,
        preset: presetId,
        customDataUrl: null,
      });
    });
  });
  document.querySelector("#modal-preview-sound-btn")?.addEventListener("click", () => {
    if (modal.kind !== "settings") return;
    ensureNotifyAudioContext();
    playReplyNotificationSound(true, {
      volume: modal.replySoundVolume,
      preset: modal.replySoundPreset,
      customDataUrl: modal.replySoundCustomDataUrl,
    });
  });
  document.querySelector("#modal-pick-sound-btn")?.addEventListener("click", () => {
    if (modal.kind !== "settings" || modal.saving) return;
    document.querySelector<HTMLInputElement>("#modal-reply-sound-file")?.click();
  });
  document.querySelector<HTMLInputElement>("#modal-reply-sound-file")?.addEventListener("change", (ev) => {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    const currentModal = modal;
    if (!file || currentModal.kind !== "settings") return;
    const isAudioMime = file.type.toLowerCase().startsWith("audio/");
    const hasAudioExt = /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i.test(file.name);
    if (!isAudioMime && !hasAudioExt) {
      currentModal.error = t("Choose a supported audio file (MP3, WAV, OGG, M4A, etc.).");
      render();
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      currentModal.error = t("Custom alert sound is too large; choose an audio file under 2 MB.");
      render();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (modal !== currentModal) return;
      const result = typeof reader.result === "string" ? reader.result : "";
      const b64Idx = result.indexOf(",");
      if (!result.startsWith("data:") || b64Idx === -1) {
        currentModal.error = t("Failed to read the audio file. Please try again.");
        render();
        return;
      }
      let normalized = result;
      if (!result.startsWith("data:audio/")) {
        const ext = file.name.split(".").pop()?.toLowerCase();
        const mime =
          ext === "wav"
            ? "audio/wav"
            : ext === "ogg" || ext === "opus"
              ? "audio/ogg"
              : ext === "m4a"
                ? "audio/mp4"
                : ext === "flac"
                  ? "audio/flac"
                  : ext === "webm"
                    ? "audio/webm"
                    : "audio/mpeg";
        normalized = `data:${mime};base64,${result.slice(b64Idx + 1)}`;
      }
      currentModal.error = undefined;
      currentModal.replySoundCustomName = file.name;
      currentModal.replySoundCustomDataUrl = normalized;
      currentModal.clearReplySoundCustom = false;
      currentModal.replySoundEnabled = true;
      render();
      playReplyNotificationSound(true, {
        volume: currentModal.replySoundVolume,
        customDataUrl: normalized,
      });
    };
    reader.onerror = () => {
      if (modal !== currentModal) return;
      currentModal.error = t("Failed to read the audio file. Please try again.");
      render();
    };
    reader.readAsDataURL(file);
  });
  document.querySelector("#modal-clear-sound-btn")?.addEventListener("click", () => {
    if (modal.kind !== "settings" || modal.saving) return;
    modal.replySoundCustomName = null;
    modal.replySoundCustomDataUrl = null;
    modal.clearReplySoundCustom = true;
    modal.error = undefined;
    render();
  });
  document.querySelector<HTMLInputElement>("#modal-notify-background-only-checkbox")?.addEventListener("change", (ev) => {
    if (modal.kind === "settings") {
      modal.notifyOnlyWhenBackground = (ev.currentTarget as HTMLInputElement).checked;
    }
  });
  document.querySelector("#modal-test-notify-btn")?.addEventListener("click", async () => {
    const currentModal = modal;
    if (currentModal.kind !== "settings" || currentModal.saving) return;
    currentModal.error = undefined;
    if (currentModal.replySoundEnabled) {
      ensureNotifyAudioContext();
      playReplyNotificationSound(true, {
        volume: currentModal.replySoundVolume,
        preset: currentModal.replySoundPreset,
        customDataUrl: currentModal.replySoundCustomDataUrl,
      });
    }
    try {
      await invoke("test_reply_notification", {
        enablePopup: currentModal.replyNotificationEnabled,
        enableSound: false,
      });
    } catch (err) {
      if (modal === currentModal) {
        currentModal.error = String(err);
        render();
      }
    }
  });
  document.querySelector<HTMLInputElement>("#modal-proto-capture-checkbox")?.addEventListener("change", async (ev) => {
    const enabled = (ev.currentTarget as HTMLInputElement).checked;
    await callCommand("set_protocol_capture_enabled", { enabled });
  });
  document.querySelector("#modal-export-proto-capture-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "settings" || modal.saving) return;
    modal.saving = true;
    modal.error = undefined;
    render();
    try {
      const res = await invoke<{
        filename: string;
        savedPath: string | null;
        appDataPath: string;
        entryCount: number;
        scriptHintCount: number;
      }>("export_protocol_capture");
      if (snapshot) {
        snapshot.notice = `Capture exported (${res.entryCount} requests/frames, ${res.scriptHintCount} script hints):${res.savedPath || res.appDataPath}`;
      }
      await setModal({ kind: "none" });
    } catch (err) {
      if (modal.kind === "settings") {
        modal.error = String(err);
      }
    } finally {
      if (modal.kind === "settings") {
        modal.saving = false;
        render();
      }
    }
  });

  document.querySelector<HTMLInputElement>("#modal-sync-interval-input")?.addEventListener("input", (ev) => {
    if (modal.kind === "settings") {
      const parsed = Number.parseInt((ev.currentTarget as HTMLInputElement).value, 10);
      modal.silentSyncIntervalMins = Number.isFinite(parsed)
        ? Math.min(120, Math.max(0, parsed))
        : 0;
    }
  });

  document.querySelectorAll<HTMLElement>("[data-sync-interval-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "settings" || modal.saving) return;
      const parsed = Number.parseInt(btn.dataset.syncIntervalPreset ?? "15", 10);
      modal.silentSyncIntervalMins = Number.isFinite(parsed)
        ? Math.min(120, Math.max(0, parsed))
        : 15;
      const input = document.querySelector<HTMLInputElement>("#modal-sync-interval-input");
      if (input) input.value = String(modal.silentSyncIntervalMins);
    });
  });

  document.querySelector<HTMLTextAreaElement>("#modal-cookie-import-input")?.addEventListener("input", (ev) => {
    if (modal.kind === "add" || modal.kind === "rename") {
      modal.cookieDraft = (ev.currentTarget as HTMLTextAreaElement).value;
      if (modal.error) {
        modal.error = undefined;
        document.querySelector("#modal-error-box")?.remove();
      }
    }
  });

  document.querySelector("#modal-import-cookie-btn")?.addEventListener("click", async () => {
    const currentModal = modal;
    if (currentModal.kind !== "rename" || currentModal.saving || currentModal.cookieImporting) return;
    const raw = (currentModal.cookieDraft ?? "").trim();
    if (!raw) {
      currentModal.error = "Paste the Cookie content to import first";
      render();
      return;
    }
    currentModal.error = undefined;
    currentModal.saving = true;
    currentModal.cookieImporting = true;
    render();
    let imported = false;
    try {
      imported = await callCommand("import_account_cookies", {
        providerId: currentModal.account.providerId,
        uuid: currentModal.account.uuid,
        rawCookies: raw,
      });
    } finally {
      currentModal.saving = false;
      currentModal.cookieImporting = false;
      if (modal === currentModal && !imported) {
        render();
      }
    }
    if (imported && modal === currentModal) {
      await setModal({ kind: "none" });
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-toggle-group-member]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "group" || modal.saving) return;
      const pid = btn.dataset.memberProvider;
      const uuid = btn.dataset.memberUuid;
      if (!pid || !uuid) return;
      const idx = modal.selectedMembers.findIndex(
        (m) => m.providerId === pid && m.uuid === uuid
      );
      let nowChecked = false;
      if (idx >= 0) {
        modal.selectedMembers.splice(idx, 1);
        nowChecked = false;
      } else {
        if (modal.selectedMembers.length >= 30) {
          modal.error = "A group chat can have up to 30 members";
          rerenderPreservingScroll();
          return;
        }
        modal.selectedMembers.push({ providerId: pid, uuid });
        nowChecked = true;
      }
      modal.error = undefined;
      btn.classList.toggle("selected", nowChecked);
      const checkBoxEl = btn.querySelector<HTMLElement>(".group-check-box");
      if (checkBoxEl) {
        checkBoxEl.textContent = nowChecked ? "✓" : "";
      }
      const hintEl = document.querySelector<HTMLElement>("#modal-group-hint");
      if (hintEl) {
        const extCount = (state.externalAgents ?? []).length;
        const eligibleCount =
          state.accounts.filter((a) => isAccountGroupEligible(state, a)).length + extCount;
        const ineligibleCount = state.accounts.length + extCount - eligibleCount;
        hintEl.textContent = formatGroupPickerHint(
          eligibleCount,
          ineligibleCount,
          modal.selectedMembers.length,
          true
        );
      }
      const confirmBtn = document.querySelector<HTMLButtonElement>("#modal-confirm-btn");
      if (confirmBtn) {
        confirmBtn.disabled = modal.selectedMembers.length === 0;
      }
      document.querySelector("#modal-error-box")?.remove();
    });
  });

  const commitKnowledgeSkillDraft = (
    kModal: Extract<ModalMode, { kind: "group-knowledge" }>
  ): boolean => {
    const name = kModal.skillNameDraft.trim();
    const desc = kModal.skillDescDraft.trim();
    const content = kModal.skillContentDraft.trim();
    if (!name || !content) {
      kModal.error = !name ? "Enter a skill name" : "Enter the skill instructions";
      return false;
    }
    if (kModal.editingSkillId) {
      const idx = kModal.skillsDraft.findIndex((s) => s.id === kModal.editingSkillId);
      if (idx >= 0) {
        kModal.skillsDraft[idx] = {
          ...kModal.skillsDraft[idx],
          name,
          description: desc,
          content,
        };
      }
    } else {
      if (kModal.skillsDraft.length >= 30) {
        kModal.error = "A group chat can have up to 30 shared skills";
        return false;
      }
      kModal.skillsDraft.push({
        id: `skill_${Date.now()}_${kModal.skillsDraft.length}`,
        name,
        description: desc,
        content,
        enabled: true,
      });
    }
    kModal.skillNameDraft = "";
    kModal.skillDescDraft = "";
    kModal.skillContentDraft = "";
    kModal.editingSkillId = null;
    kModal.error = undefined;
    return true;
  };

  document.querySelectorAll<HTMLButtonElement>("[data-knowledge-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const nextTab = btn.dataset.knowledgeTab as
        | "context"
        | "skills"
        | "roles"
        | "adapters"
        | undefined;
      if (nextTab && modal.tab !== nextTab) {
        modal.tab = nextTab;
        modal.error = undefined;
        render();
        if (nextTab === "adapters" && !modal.adaptersLoaded) {
          const currentModal = modal;
          try {
            const snap = await invoke<SiteAdaptersSnapshot>("get_site_adapters");
            if (modal === currentModal) {
              currentModal.adaptersSnap = snap;
              currentModal.adaptersJsonDraft = snap.overrideJson ?? "";
              currentModal.adaptersLoaded = true;
              render();
            }
          } catch (err) {
            if (modal === currentModal) {
              currentModal.error = String(err);
              currentModal.adaptersLoaded = true;
              render();
            }
          }
        }
      }
    });
  });

  const contextInputEl = document.querySelector<HTMLTextAreaElement>("#modal-group-context-input");
  contextInputEl?.addEventListener("input", () => {
    if (modal.kind !== "group-knowledge") return;
    modal.contextDraft = contextInputEl.value;
    const countEl = document.querySelector<HTMLElement>("#modal-group-context-count");
    if (countEl) {
      countEl.textContent = String(contextInputEl.value.length);
    }
    if (modal.error) {
      modal.error = undefined;
      document.querySelector("#modal-error-box")?.remove();
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-add-skill-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const idx = Number(btn.dataset.addSkillPreset ?? "-1");
      const preset = GROUP_SKILL_PRESETS[idx];
      if (!preset) return;
      if (modal.skillsDraft.some((s) => s.name === preset.name)) return;
      if (modal.skillsDraft.length >= 30) {
        modal.error = "A group chat can have up to 30 shared skills";
        render();
        return;
      }
      modal.skillsDraft.push({
        id: `skill_${Date.now()}_${idx}`,
        name: preset.name,
        description: preset.description,
        content: preset.content,
        enabled: true,
      });
      modal.error = undefined;
      render();
    });
  });

  document.querySelectorAll<HTMLInputElement>("[data-toggle-skill-id]").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const sid = cb.dataset.toggleSkillId;
      const target = modal.skillsDraft.find((s) => s.id === sid);
      if (target) {
        target.enabled = cb.checked;
        modal.error = undefined;
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-edit-skill-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const sid = btn.dataset.editSkillId;
      const target = modal.skillsDraft.find((s) => s.id === sid);
      if (!target) return;
      modal.editingSkillId = target.id;
      modal.skillNameDraft = target.name;
      modal.skillDescDraft = target.description;
      modal.skillContentDraft = target.content;
      modal.error = undefined;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-delete-skill-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const sid = btn.dataset.deleteSkillId;
      modal.skillsDraft = modal.skillsDraft.filter((s) => s.id !== sid);
      if (modal.editingSkillId === sid) {
        modal.editingSkillId = null;
        modal.skillNameDraft = "";
        modal.skillDescDraft = "";
        modal.skillContentDraft = "";
      }
      modal.error = undefined;
      render();
    });
  });

  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "#modal-skill-name-input, #modal-skill-desc-input, #modal-skill-content-input"
    )
    .forEach((el) => {
      el.addEventListener("input", () => {
        if (modal.kind !== "group-knowledge") return;
        if (el.id === "modal-skill-name-input") modal.skillNameDraft = el.value;
        else if (el.id === "modal-skill-desc-input") modal.skillDescDraft = el.value;
        else modal.skillContentDraft = el.value;
        if (modal.error) {
          modal.error = undefined;
          document.querySelector("#modal-error-box")?.remove();
        }
      });
    });

  document.querySelector("#modal-skill-save-btn")?.addEventListener("click", () => {
    if (modal.kind !== "group-knowledge" || modal.saving) return;
    commitKnowledgeSkillDraft(modal);
    render();
  });

  document.querySelector("#modal-skill-cancel-edit-btn")?.addEventListener("click", () => {
    if (modal.kind !== "group-knowledge" || modal.saving) return;
    modal.editingSkillId = null;
    modal.skillNameDraft = "";
    modal.skillDescDraft = "";
    modal.skillContentDraft = "";
    modal.error = undefined;
    render();
  });

  document.querySelectorAll<HTMLInputElement>("[data-role-provider]").forEach((input) => {
    input.addEventListener("input", () => {
      if (modal.kind !== "group-knowledge") return;
      const pid = input.dataset.roleProvider;
      const uuid = input.dataset.roleUuid;
      if (!pid || !uuid) return;
      const key: AccountKey = { providerId: pid, uuid };
      const existing = modal.rolesDraft.find((r) => sameAccountKey(r.member, key));
      if (existing) {
        existing.role = input.value;
      } else {
        modal.rolesDraft.push({ member: key, role: input.value, cueAgentUid: null });
      }
      if (modal.error) {
        modal.error = undefined;
        document.querySelector("#modal-error-box")?.remove();
      }
    });
  });

  document.querySelectorAll<HTMLSelectElement>("[data-role-cue-agent-provider]").forEach((sel) => {
    sel.addEventListener("change", () => {
      if (modal.kind !== "group-knowledge") return;
      const pid = sel.dataset.roleCueAgentProvider;
      const uuid = sel.dataset.roleCueAgentUuid;
      if (!pid || !uuid) return;
      const key: AccountKey = { providerId: pid, uuid };
      const nextUid = sel.value.trim() || null;
      const existing = modal.rolesDraft.find((r) => sameAccountKey(r.member, key));
      if (existing) {
        existing.cueAgentUid = nextUid;
      } else {
        modal.rolesDraft.push({ member: key, role: "", cueAgentUid: nextUid });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-reset-thread-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "group-knowledge" || modal.saving) return;
      const providerId = btn.dataset.resetThreadProvider;
      const uuid = btn.dataset.resetThreadUuid;
      if (!providerId || !uuid) return;
      const currentModal = modal;
      currentModal.saving = true;
      currentModal.error = undefined;
      render();
      try {
        await callCommand("reset_group_thread_binding", {
          groupId: currentModal.group.id,
          member: { providerId, uuid },
        });
      } finally {
        currentModal.saving = false;
        render();
      }
    });
  });

  const adaptersJsonEl = document.querySelector<HTMLTextAreaElement>("#modal-adapters-json-input");
  adaptersJsonEl?.addEventListener("input", () => {
    if (modal.kind !== "group-knowledge") return;
    modal.adaptersJsonDraft = adaptersJsonEl.value;
    if (modal.error) {
      modal.error = undefined;
      document.querySelector("#modal-error-box")?.remove();
    }
  });

  document.querySelector("#modal-adapters-reset-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "group-knowledge" || modal.saving) return;
    const currentModal = modal;
    currentModal.saving = true;
    currentModal.error = undefined;
    render();
    try {
      const snap = await invoke<SiteAdaptersSnapshot>("reset_site_adapter_overrides");
      if (modal === currentModal) {
        currentModal.adaptersSnap = snap;
        currentModal.adaptersJsonDraft = snap.overrideJson ?? "";
      }
    } catch (err) {
      if (modal === currentModal) {
        currentModal.error = String(err);
      }
    } finally {
      currentModal.saving = false;
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-ext-kind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "external-agents" || modal.saving) return;
      const nextKind = btn.dataset.extKind as ExternalAgentKind | undefined;
      if (nextKind && modal.formKind !== nextKind) {
        modal.formKind = nextKind;
        modal.error = undefined;
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-ext-preset-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "external-agents" || modal.saving) return;
      const idx = Number(btn.dataset.extPresetIdx ?? "-1");
      const preset = EXTERNAL_AGENT_PRESETS[idx];
      if (!preset) return;
      modal.formKind = preset.kind;
      modal.nameDraft = preset.name;
      modal.baseUrlDraft = preset.baseUrl ?? "";
      modal.modelDraft = preset.model ?? "";
      modal.commandDraft = preset.command ?? "";
      modal.argsDraft = preset.args ?? "";
      modal.error = undefined;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-ext-direct-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "external-agents" || modal.saving) return;
      const eid = btn.dataset.extDirectId;
      const ext = (state.externalAgents ?? []).find((a) => a.id === eid);
      if (!ext) return;
      const pid: ProviderId = ext.kind === "openai_api" ? "api" : "cli";
      cueStageError = "";
      viewMode = "provider";
      await setModal({ kind: "none" });
      const ok = await callCommand("switch_account", { providerId: pid, uuid: ext.id }, null);
      if (ok && isMobilePlatform(state.platform)) {
        await setModal({ kind: "cue-auth", providerId: pid, uuid: ext.id });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-edit-ext-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "external-agents" || modal.saving) return;
      const eid = btn.dataset.editExtId;
      const ext = (state.externalAgents ?? []).find((a) => a.id === eid);
      if (!ext) return;
      modal.editingId = ext.id;
      modal.formKind = ext.kind;
      modal.nameDraft = ext.name;
      modal.baseUrlDraft = ext.baseUrl;
      modal.apiKeyDraft = ext.apiKey;
      modal.modelDraft = ext.model;
      modal.commandDraft = ext.command;
      modal.argsDraft = ext.args.join(" ");
      modal.workdirDraft = ext.workdir ?? "";
      modal.error = undefined;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-delete-ext-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (modal.kind !== "external-agents" || modal.saving) return;
      const eid = btn.dataset.deleteExtId;
      if (!eid) return;
      const currentModal = modal;
      currentModal.saving = true;
      currentModal.error = undefined;
      render();
      try {
        const deleted = await callCommand("delete_external_agent", { id: eid });
        if (deleted && modal === currentModal && currentModal.editingId === eid) {
          currentModal.editingId = null;
          currentModal.nameDraft = "";
          currentModal.baseUrlDraft = "";
          currentModal.apiKeyDraft = "";
          currentModal.modelDraft = "";
          currentModal.commandDraft = "";
          currentModal.argsDraft = "";
          currentModal.workdirDraft = "";
        }
      } finally {
        currentModal.saving = false;
        render();
      }
    });
  });

  document.querySelector("#ext-agent-cancel-edit-btn")?.addEventListener("click", () => {
    if (modal.kind !== "external-agents" || modal.saving) return;
    modal.editingId = null;
    modal.nameDraft = "";
    modal.baseUrlDraft = "";
    modal.apiKeyDraft = "";
    modal.modelDraft = "";
    modal.commandDraft = "";
    modal.argsDraft = "";
    modal.workdirDraft = "";
    modal.error = undefined;
    render();
  });

  document
    .querySelector<HTMLInputElement>("#modal-lightweight-toggle")
    ?.addEventListener("change", (ev) => {
      if (modal.kind !== "rename") return;
      modal.lightweightChat = (ev.target as HTMLInputElement).checked;
    });

  document
    .querySelectorAll<HTMLInputElement>(
      "#ext-agent-name-input, #ext-agent-url-input, #ext-agent-key-input, #ext-agent-model-input, #ext-agent-cmd-input, #ext-agent-args-input, #ext-agent-workdir-input"
    )
    .forEach((input) => {
      input.addEventListener("input", () => {
        if (modal.kind !== "external-agents") return;
        if (input.id === "ext-agent-name-input") modal.nameDraft = input.value;
        else if (input.id === "ext-agent-url-input") modal.baseUrlDraft = input.value;
        else if (input.id === "ext-agent-key-input") modal.apiKeyDraft = input.value;
        else if (input.id === "ext-agent-model-input") modal.modelDraft = input.value;
        else if (input.id === "ext-agent-cmd-input") modal.commandDraft = input.value;
        else if (input.id === "ext-agent-args-input") modal.argsDraft = input.value;
        else if (input.id === "ext-agent-workdir-input") modal.workdirDraft = input.value;
        if (modal.error) {
          modal.error = undefined;
          document.querySelector("#modal-error-box")?.remove();
        }
      });
    });

  document.querySelector("#ext-agent-save-btn")?.addEventListener("click", async () => {
    if (modal.kind !== "external-agents" || modal.saving) return;
    const currentModal = modal;
    currentModal.saving = true;
    currentModal.error = undefined;
    render();
    try {
      const args = currentModal.argsDraft.trim()
        ? currentModal.argsDraft.trim().split(/\s+/)
        : [];
      const saved = await callCommand("upsert_external_agent", {
        id: currentModal.editingId,
        kind: currentModal.formKind,
        name: currentModal.nameDraft.trim(),
        baseUrl: currentModal.baseUrlDraft.trim(),
        apiKey: currentModal.apiKeyDraft.trim(),
        model: currentModal.modelDraft.trim(),
        command: currentModal.commandDraft.trim(),
        args,
        workdir: currentModal.workdirDraft.trim() || null,
      });
      if (saved && modal === currentModal) {
        currentModal.editingId = null;
        currentModal.nameDraft = "";
        currentModal.baseUrlDraft = "";
        currentModal.apiKeyDraft = "";
        currentModal.modelDraft = "";
        currentModal.commandDraft = "";
        currentModal.argsDraft = "";
        currentModal.workdirDraft = "";
      }
    } finally {
      currentModal.saving = false;
      render();
    }
  });

  document
    .querySelectorAll<HTMLInputElement>(
      "#modal-alias-input, #modal-proxy-input, #modal-custom-url-input, #modal-timezone-input, #modal-shortcut-input, #modal-group-name-input"
    )
    .forEach((input) => {
      input.addEventListener("input", () => {
        if (modal.kind === "add" || modal.kind === "rename") {
          if (input.id === "modal-proxy-input") {
            modal.proxyDraft = input.value;
            modal.proxyTestResult = null;
            document.querySelector("#proxy-test-result")?.remove();
          } else if (input.id === "modal-timezone-input") {
            modal.timezoneDraft = input.value;
          } else if (input.id === "modal-custom-url-input") {
            modal.customUrlDraft = input.value;
          } else {
            modal.draft = input.value;
          }
          if (modal.error) {
            modal.error = undefined;
            document.querySelector("#modal-error-box")?.remove();
          }
        } else if (modal.kind === "group") {
          modal.nameDraft = input.value;
          if (modal.error) {
            modal.error = undefined;
            document.querySelector("#modal-error-box")?.remove();
          }
        } else if (modal.kind === "settings") {
          modal.globalShortcut = input.value;
          if (modal.error) {
            modal.error = undefined;
            document.querySelector("#modal-error-box")?.remove();
          }
        }
      });
      input.addEventListener("keydown", async (ev) => {
        if (ev.key === "Enter" && !ev.isComposing) {
          ev.preventDefault();
          document.querySelector<HTMLButtonElement>("#modal-confirm-btn")?.click();
        } else if (ev.key === "Escape") {
          if (
            (modal.kind === "add" ||
              modal.kind === "rename" ||
              modal.kind === "group" ||
              modal.kind === "settings") &&
            modal.saving
          ) {
            return;
          }
          ev.preventDefault();
          ev.stopPropagation();
          await setModal({ kind: "none" });
        }
      });
    });

  document.querySelector("#modal-cancel-btn")?.addEventListener("click", async () => {
    if (modal.kind === "update" && updateState.installing) return;
    if (
      modal.kind === "sync" &&
      (modal.lanShareBusy ||
        modal.lanPullBusy ||
        modal.lanScanBusy ||
        modal.fileExportBusy ||
        modal.fileImportBusy)
    ) {
      return;
    }
    if (
      (modal.kind === "add" ||
        modal.kind === "rename" ||
        modal.kind === "group" ||
        modal.kind === "group-knowledge" ||
        modal.kind === "external-agents" ||
        modal.kind === "settings") &&
      modal.saving
    ) {
      return;
    }
    await setModal({ kind: "none" });
  });

  document.querySelector("#modal-confirm-btn")?.addEventListener("click", async () => {
    const currentModal = modal;
    if (currentModal.kind === "add" || currentModal.kind === "rename") {
      if (currentModal.saving) return;
      const supportsProxy = supportsAccountProxy(state.platform);
      const alias = currentModal.draft.trim();
      const proxyUrl = supportsProxy ? currentModal.proxyDraft.trim() : undefined;
      const customUrl = currentModal.customUrlDraft.trim();
      const timezone = currentModal.timezoneDraft.trim();
      const proxyPoolId = (currentModal.proxyPoolIdDraft ?? "").trim();
      const proxyPoolNodeId = (currentModal.proxyPoolNodeIdDraft ?? "").trim();
      currentModal.error = undefined;
      currentModal.saving = true;
      render();
      let saved = false;
      try {
        const rawCookies = (currentModal.cookieDraft ?? "").trim();
        const proxyViaRelay = supportsProxy && !proxyPoolId ? Boolean(currentModal.proxyViaRelayDraft) : undefined;
        saved = currentModal.kind === "add"
          ? await callCommand("add_account", {
            providerId: currentModal.providerId,
            alias,
            proxyUrl,
            customUrl,
            timezone,
            rawCookies: rawCookies || undefined,
            proxyPoolId: proxyPoolId || undefined,
            proxyPoolNodeId: proxyPoolNodeId || undefined,
            proxyViaRelay,
          })
          : await callCommand("rename_account", {
            providerId: currentModal.account.providerId,
            uuid: currentModal.account.uuid,
            alias,
            proxyUrl,
            customUrl,
            timezone,
            proxyPoolId: supportsProxy ? proxyPoolId ?? "" : undefined,
            proxyPoolNodeId: supportsProxy ? proxyPoolNodeId ?? "" : undefined,
            proxyViaRelay,
          });
        if (
          saved &&
          currentModal.kind === "rename" &&
          currentModal.account.providerId === "muse" &&
          Boolean(currentModal.lightweightChat) !== Boolean(currentModal.account.lightweightChat)
        ) {
          saved = await callCommand("set_account_lightweight_chat", {
            providerId: currentModal.account.providerId,
            uuid: currentModal.account.uuid,
            enabled: Boolean(currentModal.lightweightChat),
          });
        }
      } finally {
        currentModal.saving = false;
        if (modal === currentModal && !saved) {
          render();
        }
      }
      if (saved && modal === currentModal) {
        await setModal({ kind: "none" });
      }
    } else if (currentModal.kind === "settings") {
      if (currentModal.saving) return;
      currentModal.error = undefined;
      currentModal.saving = true;
      render();
      let saved = false;
      try {
        saved = await callCommand("update_app_settings", {
          minimizeToTray: currentModal.minimizeToTray,
          globalShortcut: currentModal.globalShortcut.trim(),
          autoApprove: currentModal.autoApprove,
          isolateSameProxyKeepAlive: currentModal.isolateSameProxyKeepAlive,
          silentSyncIntervalMins: currentModal.silentSyncIntervalMins,
          enableProtocolTransport: currentModal.enableProtocolTransport,
          uiZoomPercent: currentModal.uiZoomPercent,
          replyNotificationEnabled: currentModal.replyNotificationEnabled,
          replySoundEnabled: currentModal.replySoundEnabled,
          replySoundPreset: currentModal.replySoundPreset,
          replySoundVolume: currentModal.replySoundVolume,
          replySoundCustomName: currentModal.clearReplySoundCustom
            ? null
            : currentModal.replySoundCustomName,
          replySoundCustomDataUrl: currentModal.clearReplySoundCustom
            ? null
            : currentModal.replySoundCustomDataUrl,
          clearReplySoundCustom: currentModal.clearReplySoundCustom,
          notifyOnlyWhenBackground: currentModal.notifyOnlyWhenBackground,
        });
      } finally {
        currentModal.saving = false;
        if (modal === currentModal && !saved) {
          render();
        }
      }
      if (saved && modal === currentModal) {
        await setModal({ kind: "none" });
      }
    } else if (currentModal.kind === "group") {
      if (currentModal.saving) return;
      currentModal.error = undefined;
      currentModal.saving = true;
      render();
      let saved = false;
      try {
        if (currentModal.group) {
          saved = await callCommand("update_group_chat", {
            groupId: currentModal.group.id,
            name: currentModal.nameDraft.trim(),
            members: currentModal.selectedMembers,
          });
        } else {
          viewMode = "groups";
          saved = await callCommand("create_group_chat", {
            name: currentModal.nameDraft.trim(),
            members: currentModal.selectedMembers,
          });
        }
      } finally {
        currentModal.saving = false;
        if (modal === currentModal && !saved) {
          render();
        }
      }
      if (saved && modal === currentModal) {
        await setModal({ kind: "none" });
      }
    } else if (currentModal.kind === "group-knowledge") {
      if (currentModal.saving) return;
      if (currentModal.tab === "adapters") {
        currentModal.saving = true;
        currentModal.error = undefined;
        render();
        let saved = false;
        try {
          const snap = await invoke<SiteAdaptersSnapshot>("save_site_adapter_overrides", {
            rawJson: currentModal.adaptersJsonDraft,
          });
          if (modal === currentModal) {
            currentModal.adaptersSnap = snap;
            currentModal.adaptersJsonDraft = snap.overrideJson ?? "";
            saved = true;
          }
        } catch (err) {
          if (modal === currentModal) {
            currentModal.error = String(err);
          }
        } finally {
          currentModal.saving = false;
          if (modal === currentModal && !saved) {
            render();
          }
        }
        if (saved && modal === currentModal) {
          await setModal({ kind: "none" });
        }
        return;
      }
      if (currentModal.skillNameDraft.trim() || currentModal.skillContentDraft.trim()) {
        if (!commitKnowledgeSkillDraft(currentModal)) {
          render();
          return;
        }
      }
      currentModal.saving = true;
      currentModal.error = undefined;
      render();
      let saved = false;
      try {
        saved = await callCommand("update_group_knowledge", {
          groupId: currentModal.group.id,
          sharedContext: currentModal.contextDraft.trim(),
          sharedSkills: currentModal.skillsDraft,
          memberRoles: currentModal.rolesDraft
            .map((r) => ({
              member: r.member,
              role: r.role.trim(),
              cueAgentUid: r.cueAgentUid || null,
            }))
            .filter((r) => r.role.length > 0 || Boolean(r.cueAgentUid)),
        });
      } finally {
        currentModal.saving = false;
        if (modal === currentModal && !saved) {
          render();
        }
      }
      if (saved && modal === currentModal) {
        await setModal({ kind: "none" });
      }
    } else if (currentModal.kind === "delete-group") {
      await setModal({ kind: "none" });
      await callCommand("delete_group_chat", { groupId: currentModal.group.id });
    } else if (currentModal.kind === "proxy-pool") {
      if (currentModal.saving) return;
      const lines = currentModal.proxiesDraft
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      currentModal.error = undefined;
      currentModal.saving = true;
      render();
      let saved = false;
      try {
        saved = await callCommand("save_proxy_pool", {
          id: currentModal.poolId,
          name: currentModal.nameDraft.trim(),
          rawProxies: lines,
          timezone: currentModal.timezoneDraft.trim() || null,
          accountKeys: currentModal.selectedAccounts,
          subscriptionUrl: currentModal.subUrlDraft.trim() || null,
          nodeFilter: currentModal.subFilterDraft.trim() || null,
          subscriptionNodes:
            currentModal.subNodes.length > 0 ? currentModal.subNodes : null,
          bypassTun: currentModal.bypassTunDraft,
        });
      } finally {
        currentModal.saving = false;
        if (modal === currentModal && !saved) {
          render();
        }
      }
      if (saved && modal === currentModal) {
        await setModal({ kind: "none" });
        void refreshProxyHealth(provider.id);
      }
    } else if (currentModal.kind === "remove") {
      await setModal({ kind: "none" });
      await callCommand("remove_account", {
        providerId: currentModal.account.providerId,
        uuid: currentModal.account.uuid,
      });
    }
  });

  const openDashboardModal = async () => {
    if (modal.kind !== "none") return;
    await setModal({
      kind: "dashboard",
      providerFilter: dashboardProviderFilter,
      statusFilter: dashboardStatusFilter,
      refreshingAll: dashboardRefreshingAll,
    });
  };

  const openCustomProviderModal = async () => {
    if (modal.kind !== "none") return;
    await setModal({
      kind: "custom-provider",
      nameDraft: "",
      shortNameDraft: "",
      entryUrlDraft: "",
      allowedHostsDraft: "",
    });
  };

  const openPromptTemplatesModal = async () => {
    if (modal.kind !== "none") return;
    await setModal({
      kind: "prompt-templates",
      editingId: null,
      shortcutDraft: "",
      titleDraft: "",
      contentDraft: "",
    });
  };

  document.querySelector("#open-dashboard-btn")?.addEventListener("click", () => {
    void openDashboardModal();
  });
  document.querySelector("#open-custom-provider-btn")?.addEventListener("click", () => {
    void openCustomProviderModal();
  });
  document.querySelector("#open-prompt-templates-btn")?.addEventListener("click", () => {
    void openPromptTemplatesModal();
  });
  document.querySelector("#direct-template-btn")?.addEventListener("click", () => {
    void openPromptTemplatesModal();
  });
  document.querySelector("#group-template-btn")?.addEventListener("click", () => {
    void openPromptTemplatesModal();
  });

  document.querySelectorAll<HTMLElement>("[data-delete-custom-provider]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const providerId = btn.dataset.deleteCustomProvider;
      if (!providerId) return;
      if (modal.kind === "custom-provider") {
        if (modal.saving) return;
        modal.saving = true;
        modal.error = undefined;
        render();
        try {
          snapshot = await invoke<ManagerSnapshot>("delete_custom_provider", { providerId });
          syncViewModeFromSnapshot(snapshot);
        } catch (err) {
          if (modal.kind === "custom-provider") modal.error = String(err);
        } finally {
          if (modal.kind === "custom-provider") {
            modal.saving = false;
            render();
          }
        }
      } else {
        await callCommand("delete_custom_provider", { providerId });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-custom-site-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "custom-provider" || modal.saving) return;
      const idx = Number(btn.dataset.customSitePreset ?? "-1");
      const preset = CUSTOM_SITE_PRESETS[idx];
      if (!preset) return;
      modal.nameDraft = preset.name;
      modal.shortNameDraft = preset.shortName;
      modal.entryUrlDraft = preset.entryUrl;
      modal.allowedHostsDraft = preset.allowedHosts;
      modal.error = undefined;
      render();
    });
  });
  document.querySelector<HTMLInputElement>("#custom-site-name")?.addEventListener("input", (ev) => {
    if (modal.kind === "custom-provider") modal.nameDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector<HTMLInputElement>("#custom-site-short")?.addEventListener("input", (ev) => {
    if (modal.kind === "custom-provider") modal.shortNameDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector<HTMLInputElement>("#custom-site-url")?.addEventListener("input", (ev) => {
    if (modal.kind === "custom-provider") modal.entryUrlDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector<HTMLInputElement>("#custom-site-hosts")?.addEventListener("input", (ev) => {
    if (modal.kind === "custom-provider") modal.allowedHostsDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector("#custom-site-save-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "custom-provider" || cur.saving) return;
    cur.saving = true;
    cur.error = undefined;
    render();
    try {
      const hosts = cur.allowedHostsDraft
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      snapshot = await invoke<ManagerSnapshot>("add_custom_provider", {
        name: cur.nameDraft.trim(),
        shortName: cur.shortNameDraft.trim(),
        entryUrl: cur.entryUrlDraft.trim(),
        allowedHosts: hosts,
      });
      syncViewModeFromSnapshot(snapshot);
      if (modal === cur) {
        cur.nameDraft = "";
        cur.shortNameDraft = "";
        cur.entryUrlDraft = "";
        cur.allowedHostsDraft = "";
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.saving = false;
        render();
      }
    }
  });

  document.querySelector<HTMLInputElement>("#tpl-shortcut-input")?.addEventListener("input", (ev) => {
    if (modal.kind === "prompt-templates") modal.shortcutDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector<HTMLInputElement>("#tpl-title-input")?.addEventListener("input", (ev) => {
    if (modal.kind === "prompt-templates") modal.titleDraft = (ev.currentTarget as HTMLInputElement).value;
  });
  document.querySelector<HTMLTextAreaElement>("#tpl-content-input")?.addEventListener("input", (ev) => {
    if (modal.kind === "prompt-templates") modal.contentDraft = (ev.currentTarget as HTMLTextAreaElement).value;
  });
  document.querySelector("#tpl-cancel-edit-btn")?.addEventListener("click", () => {
    if (modal.kind !== "prompt-templates" || modal.saving) return;
    modal.editingId = null;
    modal.shortcutDraft = "";
    modal.titleDraft = "";
    modal.contentDraft = "";
    modal.error = undefined;
    render();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-edit-tpl-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "prompt-templates" || modal.saving) return;
      const tpl = (state.promptTemplates ?? []).find((t) => t.id === btn.dataset.editTplId);
      if (!tpl) return;
      modal.editingId = tpl.id;
      modal.shortcutDraft = tpl.shortcut;
      modal.titleDraft = tpl.title;
      modal.contentDraft = tpl.content;
      modal.error = undefined;
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-delete-tpl-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cur = modal;
      if (cur.kind !== "prompt-templates" || cur.saving) return;
      const id = btn.dataset.deleteTplId;
      if (!id) return;
      cur.saving = true;
      cur.error = undefined;
      render();
      try {
        snapshot = await invoke<ManagerSnapshot>("delete_prompt_template", { id });
        if (cur.editingId === id) {
          cur.editingId = null;
          cur.shortcutDraft = "";
          cur.titleDraft = "";
          cur.contentDraft = "";
        }
      } catch (err) {
        if (modal === cur) cur.error = String(err);
      } finally {
        if (modal === cur) {
          cur.saving = false;
          render();
        }
      }
    });
  });
  document.querySelector("#tpl-save-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "prompt-templates" || cur.saving) return;
    cur.saving = true;
    cur.error = undefined;
    render();
    try {
      snapshot = await invoke<ManagerSnapshot>("save_prompt_template", {
        id: cur.editingId,
        shortcut: cur.shortcutDraft.trim(),
        title: cur.titleDraft.trim(),
        content: cur.contentDraft.trim(),
      });
      if (modal === cur) {
        cur.editingId = null;
        cur.shortcutDraft = "";
        cur.titleDraft = "";
        cur.contentDraft = "";
      }
    } catch (err) {
      if (modal === cur) cur.error = String(err);
    } finally {
      if (modal === cur) {
        cur.saving = false;
        render();
      }
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-dash-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "dashboard") return;
      const next = btn.dataset.dashStatus as "all" | "alerts" | "available" | undefined;
      if (!next) return;
      dashboardStatusFilter = next;
      modal.statusFilter = next;
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-dash-provider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (modal.kind !== "dashboard") return;
      const next = btn.dataset.dashProvider ?? "all";
      dashboardProviderFilter = next;
      modal.providerFilter = next;
      render();
    });
  });
  document.querySelector("#dash-refresh-all-btn")?.addEventListener("click", async () => {
    const cur = modal;
    if (cur.kind !== "dashboard" || cur.refreshingAll) return;
    dashboardRefreshingAll = true;
    cur.refreshingAll = true;
    render();
    try {
      snapshot = await invoke<ManagerSnapshot>("trigger_quota_sync");
    } catch {
    } finally {
      dashboardRefreshingAll = false;
      if (modal === cur) {
        cur.refreshingAll = false;
        render();
      }
    }
  });
  document.querySelectorAll<HTMLElement>("[data-dash-switch-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pid = btn.dataset.dashSwitchProvider as ProviderId | undefined;
      const uuid = btn.dataset.dashSwitchUuid;
      if (!pid || !uuid) return;
      await setModal({ kind: "none" });
      viewMode = "provider";
      clearUnreadForTarget(unreadKeyForAccount(pid, uuid));
      const ok = await callCommand("switch_account", { providerId: pid, uuid });
      if (ok && isMobilePlatform(state.platform)) {
        const refreshed = snapshot?.accounts.find((a) => a.providerId === pid && a.uuid === uuid);
        if (usesNativeDirectStage(refreshed)) {
          await setModal({ kind: "cue-auth", providerId: pid, uuid });
        }
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-jump-hit-group]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const gid = btn.dataset.jumpHitGroup;
      const msgId = btn.dataset.jumpMsgId;
      if (!gid || !msgId) return;
      pendingScrollMessageId = msgId;
      desktopSearchQuery = "";
      mobileMessagesQuery = "";
      clearUnreadForTarget(unreadKeyForGroup(gid));
      if (isMobilePlatform(state.platform)) {
        viewMode = "groups";
        mobileGroupListOpen = false;
      }
      await callCommand("select_group_chat", { groupId: gid });
    });
  });
  document.querySelectorAll<HTMLElement>("[data-jump-hit-provider]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pid = btn.dataset.jumpHitProvider as ProviderId | undefined;
      const uuid = btn.dataset.jumpHitUuid;
      const topicId = btn.dataset.jumpHitTopic;
      const msgId = btn.dataset.jumpMsgId;
      if (!pid || !uuid || !msgId) return;
      pendingScrollMessageId = msgId;
      desktopSearchQuery = "";
      mobileMessagesQuery = "";
      clearUnreadForTarget(unreadKeyForAccount(pid, uuid));
      directTopicsOpen = false;
      if (topicId) {
        try {
          snapshot = await invoke<ManagerSnapshot>("switch_direct_chat_topic", {
            providerId: pid,
            uuid,
            topicId,
          });
        } catch {
        }
      }
      await callCommand("switch_account", { providerId: pid, uuid });
      if (isMobilePlatform(state.platform)) {
        const refreshed = snapshot?.accounts.find((a) => a.providerId === pid && a.uuid === uuid);
        const ext = (snapshot?.externalAgents ?? []).find((e) => e.id === uuid);
        if (usesNativeDirectStage(refreshed) || ext) {
          await setModal({ kind: "cue-auth", providerId: pid, uuid });
        }
      }
    });
  });
}

function groupModalVisualSignature(s: ManagerSnapshot): string {
  return JSON.stringify({
    selectedProviderId: s.selectedProviderId,
    activeGroupId: s.activeGroupId,
    notice: s.notice,
    conflicts: s.conflicts,
    providers: s.providers.map((p) => [p.id, p.enabled, p.shortName]),
    accounts: s.accounts.map((a) => [
      a.providerId,
      a.uuid,
      a.alias,
      a.authState,
      a.avatarUrl,
      a.cookieExpiresAtMs,
      a.cookieSessionOnly,
    ]),
    accountErrors: s.accountErrors,
    externalAgents: (s.externalAgents ?? []).map((e) => [
      e.id,
      e.kind,
      e.name,
      e.model,
      e.command,
    ]),
    groupChats: s.groupChats.map((g) => {
      const lastMsg = g.messages[g.messages.length - 1];
      return [
        g.id,
        g.name,
        g.members.length,
        g.messages.length,
        lastMsg ? [lastMsg.id, lastMsg.status, lastMsg.content.length] : null,
      ];
    }),
  });
}

async function bootstrap(): Promise<void> {
  await listen<ManagerSnapshot>("manager-state-changed", (event) => {
    const prevSnapshot = snapshot;
    const nextSnapshot = event.payload;
    if (!initialSnapshotReady) {
      earlyStartupSnapshot = nextSnapshot;
      snapshot = nextSnapshot;
      syncViewModeFromSnapshot(snapshot);
      return;
    }
    if (
      modal.kind === "group" &&
      !modal.saving &&
      prevSnapshot &&
      groupModalVisualSignature(prevSnapshot) === groupModalVisualSignature(nextSnapshot)
    ) {
      snapshot = nextSnapshot;
      syncViewModeFromSnapshot(snapshot);
      if (snapshot.activeAccount || !snapshot.switchingAccount) {
        optimisticSwitching = null;
      }
      return;
    }
    saveScrollPosition();
    snapshot = nextSnapshot;
    syncAndroidDocumentZoom(clampUiZoomPercent(snapshot.settings.uiZoomPercent));
    syncViewModeFromSnapshot(snapshot);
    if (snapshot.activeAccount || !snapshot.switchingAccount) {
      optimisticSwitching = null;
    }
    render();
    restoreScrollPosition();
  });

  await listen<DownloadNoticeEvent>("download-event", (event) => {
    downloadToast = event.payload;
    clearDownloadToastTimer();
    rerenderPreservingScroll();
    scheduleDownloadToastDismiss();
  });

  const navigateNotificationTarget = async (target: NotificationClickTarget) => {
    if (!target) return;
    if (modal.kind !== "none") {
      await setModal({ kind: "none" });
    }
    if (target.kind === "group" && target.groupId) {
      clearUnreadForTarget(unreadKeyForGroup(target.groupId));
      viewMode = "groups";
      if (snapshot && isMobilePlatform(snapshot.platform)) {
        mobileTab = "messages";
        mobileGroupListOpen = false;
      } else {
        desktopTab = "chats";
      }
      forceChatScrollBottomKeys.add(`group:${target.groupId}`);
      await callCommand("select_group_chat", { groupId: target.groupId });
      return;
    }
    if (target.kind === "direct" && target.providerId && target.accountUuid) {
      const pid = target.providerId as ProviderId;
      clearUnreadForTarget(unreadKeyForAccount(pid, target.accountUuid));
      viewMode = "provider";
      directTopicsOpen = false;
      if (snapshot && !isMobilePlatform(snapshot.platform)) {
        desktopTab = "chats";
      }
      const ok = await callCommand("switch_account", {
        providerId: pid,
        uuid: target.accountUuid,
      });
      if (ok && snapshot && isMobilePlatform(snapshot.platform)) {
        const refreshed = snapshot.accounts.find(
          (a) => a.providerId === pid && a.uuid === target.accountUuid
        );
        const ext = (snapshot.externalAgents ?? []).find((e) => e.id === target.accountUuid);
        if (usesNativeDirectStage(refreshed) || ext) {
          await setModal({ kind: "cue-auth", providerId: pid, uuid: target.accountUuid });
        }
      }
    }
  };

  await listen<NotificationClickTarget>("notification-open-target", (event) => {
    void navigateNotificationTarget(event.payload);
  });

  await listen<AiReplyNotificationPayload>("ai-reply-notify", (event) => {
    const p = event.payload;
    const isFocused = document.hasFocus();
    const viewingSameGroup = Boolean(
      snapshot &&
        p.kind === "group" &&
        p.groupId &&
        viewMode === "groups" &&
        snapshot.activeGroupId === p.groupId &&
        (!isMobilePlatform(snapshot.platform) || !mobileGroupListOpen)
    );
    const viewingSameDirect = Boolean(
      snapshot &&
        p.kind === "direct" &&
        p.providerId &&
        p.accountUuid &&
        viewMode === "provider" &&
        snapshot.activeAccount?.providerId === p.providerId &&
        snapshot.activeAccount?.uuid === p.accountUuid &&
        (!isMobilePlatform(snapshot.platform) || modal.kind === "cue-auth")
    );
    if (p.kind !== "test") {
      const shouldAddUnread =
        p.kind === "group"
          ? !(isFocused && viewingSameGroup)
          : p.kind === "direct"
            ? !(isFocused && viewingSameDirect)
            : false;
      if (shouldAddUnread) {
        if (p.kind === "group" && p.groupId) {
          incrementUnreadForTarget(unreadKeyForGroup(p.groupId));
          rerenderPreservingScroll();
        } else if (p.kind === "direct" && p.providerId && p.accountUuid) {
          incrementUnreadForTarget(unreadKeyForAccount(p.providerId, p.accountUuid));
          rerenderPreservingScroll();
        }
      }
    }
    if (p.kind !== "test" && p.onlyWhenBackground && isFocused && (viewingSameGroup || viewingSameDirect)) {
      return;
    }
    if (p.playSound) {
      playReplyNotificationSound(p.kind === "test");
    }
  });

  await listen<UpdateProgressEvent>("update-progress", (event) => {
    const evt = event.payload;
    updateState.progress = evt;
    if (evt.stage === "error") {
      updateState.error = evt.message;
    }
    if (modal.kind !== "update") {
      return;
    }
    const barEl = document.querySelector<HTMLElement>("#update-progress-bar");
    const textEl = document.querySelector<HTMLElement>("#update-progress-text");
    const pctEl = document.querySelector<HTMLElement>("#update-progress-pct");
    if (barEl && textEl && pctEl && lastRenderedUpdateStage === evt.stage && evt.stage !== "error") {
      textEl.textContent = evt.message;
      pctEl.textContent = formatProgressSummary(evt);
      if (evt.percent === null) {
        barEl.classList.add("indeterminate");
        barEl.style.width = "";
      } else {
        barEl.classList.remove("indeterminate");
        barEl.style.width = `${Math.max(0, Math.min(100, evt.percent))}%`;
      }
      return;
    }
    lastRenderedUpdateStage = evt.stage;
    rerenderPreservingScroll();
  });

  document.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>("a.md-link[href], a.group-media-file[href], a.group-media-img-link[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(href)) {
      ev.preventDefault();
      void invoke("open_external_url", { url: href });
    }
  });

  window.addEventListener("keydown", async (ev) => {
    if (
      snapshot &&
      !isMobilePlatform(snapshot.platform) &&
      (ev.metaKey || ev.ctrlKey) &&
      !ev.altKey
    ) {
      const isZoomIn =
        ev.key === "=" || ev.key === "+" || ev.code === "Equal" || ev.code === "NumpadAdd";
      const isZoomOut =
        ev.key === "-" || ev.key === "_" || ev.code === "Minus" || ev.code === "NumpadSubtract";
      const isZoomReset = ev.key === "0" || ev.code === "Digit0" || ev.code === "Numpad0";
      if ((isZoomIn || isZoomOut || isZoomReset) && (!ev.shiftKey || isZoomIn)) {
        ev.preventDefault();
        const baseZoom =
          modal.kind === "settings"
            ? modal.uiZoomPercent
            : clampUiZoomPercent(snapshot.settings.uiZoomPercent);
        const nextZoom = isZoomReset
          ? 100
          : clampUiZoomPercent(baseZoom + (isZoomIn ? UI_ZOOM_STEP : -UI_ZOOM_STEP));
        if (modal.kind === "settings") {
          modal.uiZoomPercent = nextZoom;
          const slider = document.querySelector<HTMLInputElement>("#modal-ui-zoom-slider");
          if (slider) slider.value = String(nextZoom);
          const pctEl = document.querySelector("#modal-ui-zoom-pct");
          if (pctEl) pctEl.textContent = `${nextZoom}%`;
          document.querySelectorAll<HTMLButtonElement>("[data-ui-zoom-preset]").forEach((btn) => {
            btn.classList.toggle("active", Number(btn.dataset.uiZoomPreset) === nextZoom);
          });
        }
        void applyFrontendUiZoom(nextZoom, true);
        return;
      }
    }
    if (modal.kind !== "none") {
      if (
        ev.key === "Escape" &&
        !(modal.kind === "add" && modal.saving) &&
        !(modal.kind === "rename" && modal.saving) &&
        !(modal.kind === "group" && modal.saving) &&
        !(modal.kind === "group-knowledge" && modal.saving) &&
        !(modal.kind === "external-agents" && modal.saving) &&
        !(modal.kind === "custom-provider" && modal.saving) &&
        !(modal.kind === "prompt-templates" && modal.saving) &&
        !(modal.kind === "settings" && modal.saving) &&
        !(
          modal.kind === "sync" &&
          (modal.lanShareBusy ||
            modal.lanPullBusy ||
            modal.lanScanBusy ||
            modal.webdavAutoSaving ||
            modal.fileExportBusy ||
            modal.fileImportBusy)
        ) &&
        !(modal.kind === "update" && updateState.installing)
      ) {
        ev.preventDefault();
        await setModal({ kind: "none" });
      }
      return;
    }
    const target = ev.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && !ev.altKey) {
      const digit = parseInt(ev.key, 10);
      if (!isNaN(digit) && digit >= 1 && digit <= 9) {
        ev.preventDefault();
        if (!snapshot) return;
        const providerAccounts = snapshot.accounts.filter(
          (a) => a.providerId === snapshot!.selectedProviderId
        );
        const targetAcc = providerAccounts[digit - 1];
        if (targetAcc && !isSameKey(snapshot.activeAccount, targetAcc)) {
          const alreadyWarm = snapshot.warmAccounts.some(
            (k) =>
              k.providerId === targetAcc.providerId && k.uuid === targetAcc.uuid
          );
          await callCommand(
            "switch_account",
            { providerId: targetAcc.providerId, uuid: targetAcc.uuid },
            alreadyWarm ? null : { providerId: targetAcc.providerId, uuid: targetAcc.uuid }
          );
        }
        return;
      }
      if (
        ev.key === "ArrowUp" ||
        ev.key === "ArrowDown" ||
        ev.key === "[" ||
        ev.key === "]"
      ) {
        ev.preventDefault();
        if (!snapshot) return;
        const providerAccounts = snapshot.accounts.filter(
          (a) => a.providerId === snapshot!.selectedProviderId
        );
        if (providerAccounts.length <= 1) return;
        const curIdx = providerAccounts.findIndex((a) =>
          isSameKey(snapshot!.activeAccount, a)
        );
        const delta = ev.key === "ArrowUp" || ev.key === "[" ? -1 : 1;
        const nextIdx =
          (curIdx + delta + providerAccounts.length) % providerAccounts.length;
        const targetAcc = providerAccounts[nextIdx];
        if (targetAcc && !isSameKey(snapshot.activeAccount, targetAcc)) {
          const alreadyWarm = snapshot.warmAccounts.some(
            (k) =>
              k.providerId === targetAcc.providerId && k.uuid === targetAcc.uuid
          );
          await callCommand(
            "switch_account",
            { providerId: targetAcc.providerId, uuid: targetAcc.uuid },
            alreadyWarm ? null : { providerId: targetAcc.providerId, uuid: targetAcc.uuid }
          );
        }
      }
    }
  });

  const loadedSnapshot = await invoke<ManagerSnapshot>("get_manager_state");
  snapshot = earlyStartupSnapshot ?? loadedSnapshot;
  initialSnapshotReady = true;
  applyTheme();
  syncViewModeFromSnapshot(snapshot);
  if (isMobilePlatform(snapshot.platform)) {
    mobileTab = "messages";
    mobileGroupListOpen = true;
    initializeMobileNavigationHistory();
  }
  render();
  syncDesktopLeftPaneWidthToBackend(true);
  scheduleDesktopLayoutSyncAfterZoom();
  let lastDesktopDrawerEligible = canShowDesktopDrawer();
  const handleDesktopLayoutChange = () => {
    if (!snapshot || isMobilePlatform(snapshot.platform)) return;
    const nextEligible = canShowDesktopDrawer();
    if (nextEligible !== lastDesktopDrawerEligible) {
      lastDesktopDrawerEligible = nextEligible;
      rerenderPreservingScroll();
    } else {
      applyDesktopSidebarDom(false);
    }
    syncDesktopLeftPaneWidthToBackend(false);
  };
  window.addEventListener("resize", handleDesktopLayoutChange);
  window.visualViewport?.addEventListener("resize", handleDesktopLayoutChange);
  void refreshProxyHealth(snapshot.selectedProviderId);
  setTimeout(() => {
    void runCheckForUpdates(true);
  }, 3000);
  window.setInterval(() => {
    void maybeAutoCheckForUpdates();
  }, 30 * 60 * 1000);
  window.addEventListener("focus", () => {
    if (clearUnreadForActiveSelection(snapshot)) {
      rerenderPreservingScroll();
    }
    void maybeAutoCheckForUpdates();
  });
  window.addEventListener("blur", () => {
    hideQuotaHoverPopover();
  });
  document.addEventListener("mousedown", () => {
    hideQuotaHoverPopover();
  });
  document.addEventListener(
    "scroll",
    (ev) => {
      if (!activeQuotaHoverKey || Date.now() < suppressQuotaScrollHideUntil) return;
      const target = ev.target as HTMLElement | null;
      if (target && target.closest?.(".wx-list-scroll, .account-list")) {
        hideQuotaHoverPopover();
      }
    },
    true
  );
  document.addEventListener("mouseover", (ev) => {
    if (!snapshot || isMobilePlatform(snapshot.platform)) return;
    const strip = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-quota-hover-provider][data-quota-hover-uuid]"
    );
    if (!strip) return;
    showQuotaHoverPopover(strip);
  });
  document.addEventListener("mouseout", (ev) => {
    if (!activeQuotaHoverKey) return;
    const strip = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-quota-hover-provider][data-quota-hover-uuid]"
    );
    if (!strip || !strip.isConnected) return;
    const rel = ev.relatedTarget as HTMLElement | null;
    if (rel && strip.contains(rel)) return;
    hideQuotaHoverPopover();
  });

  window.addEventListener("online", () => {
    void maybeAutoCheckForUpdates();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (clearUnreadForActiveSelection(snapshot)) {
        rerenderPreservingScroll();
      }
      void maybeAutoCheckForUpdates();
    }
  });
}

void bootstrap();
