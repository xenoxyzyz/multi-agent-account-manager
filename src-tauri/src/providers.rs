use serde::{Deserialize, Serialize};
use std::sync::{OnceLock, RwLock};
use url::Url;

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ProviderId(String);

impl ProviderId {
  pub fn muse() -> Self {
    Self("muse".to_string())
  }

  pub fn cue() -> Self {
    Self("cue".to_string())
  }

  pub fn twitter() -> Self {
    Self("twitter".to_string())
  }

  pub fn telegram() -> Self {
    Self("telegram".to_string())
  }

  pub fn outlook() -> Self {
    Self("outlook".to_string())
  }

  pub fn dot() -> Self {
    Self("dot".to_string())
  }

  pub fn api() -> Self {
    Self("api".to_string())
  }

  pub fn cli() -> Self {
    Self("cli".to_string())
  }

  pub fn as_str(&self) -> &str {
    &self.0
  }

  pub fn is_muse(&self) -> bool {
    self.0 == "muse"
  }

  pub fn is_cue(&self) -> bool {
    self.0 == "cue"
  }

  pub fn is_twitter(&self) -> bool {
    self.0 == "twitter"
  }

  pub fn is_telegram(&self) -> bool {
    self.0 == "telegram"
  }

  pub fn is_outlook(&self) -> bool {
    self.0 == "outlook"
  }

  pub fn is_dot(&self) -> bool {
    self.0 == "dot"
  }

  pub fn is_api(&self) -> bool {
    self.0 == "api"
  }

  pub fn is_cli(&self) -> bool {
    self.0 == "cli"
  }

  #[cfg_attr(not(desktop), allow(dead_code))]
  pub fn is_external(&self) -> bool {
    self.is_api() || self.is_cli()
  }

  pub fn is_builtin(&self) -> bool {
    self.is_muse()
      || self.is_cue()
      || self.is_dot()
      || self.is_twitter()
      || self.is_telegram()
      || self.is_outlook()
  }

  pub fn is_custom(&self) -> bool {
    self.0.starts_with("custom-") && self.0.len() > "custom-".len()
  }

  pub fn parse(value: &str) -> Option<Self> {
    let clean = value.trim().to_ascii_lowercase();
    if clean == "muse"
      || clean == "cue"
      || clean == "dot"
      || clean == "api"
      || clean == "cli"
      || clean == "twitter"
      || clean == "telegram"
      || clean == "outlook"
    {
      Some(Self(clean))
    } else if let Some(suffix) = clean.strip_prefix("custom-") {
      if (2..=40).contains(&suffix.len())
        && suffix
          .bytes()
          .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
      {
        Some(Self(clean))
      } else {
        None
      }
    } else {
      None
    }
  }

  /// Decode persisted identifiers without re-enabling retired providers.
  pub(crate) fn parse_stored(value: &str) -> Option<Self> {
    let clean = value.trim().to_ascii_lowercase();
    if clean == "hark" || clean == "xiaodou" {
      Some(Self(clean))
    } else {
      Self::parse(value)
    }
  }
  /// Legacy storage hook retained for compatibility; retired IDs are never registered providers.
  pub(crate) fn is_retired_legacy(&self) -> bool {
    self.0 == "hark" || self.0 == "xiaodou"
  }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
  pub id: ProviderId,
  pub name: String,
  pub short_name: String,
  pub enabled: bool,
  pub status_text: String,
  pub entry_url: String,
  pub homepage_url: String,
  pub callback_origins: Vec<String>,
  pub verified_methods: Vec<String>,
  #[serde(default)]
  pub is_custom: bool,
}

#[derive(Debug, Clone)]
pub struct ProviderSpec {
  pub info: ProviderInfo,
  pub allowed_hosts: Vec<String>,
}

pub fn builtin_provider_specs() -> Vec<ProviderSpec> {
  vec![
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::muse(),
        name: "Muse · Meta".to_string(),
        short_name: "Muse".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://muse.ai/".to_string(),
        homepage_url: "https://muse.ai/".to_string(),
        callback_origins: vec![
          "https://muse.ai".to_string(),
          "https://www.muse.ai".to_string(),
        ],
        verified_methods: vec!["email".to_string(), "phone".to_string()],
        is_custom: false,
      },
      allowed_hosts: vec![
        "muse.ai".to_string(),
        "metaaivm.com".to_string(),
        "meta.com".to_string(),
        "meta.ai".to_string(),
        "metaaiusercontent.com".to_string(),
        "ecto1usercontent.com".to_string(),
        "meta-agents-apps.workers.dev".to_string(),
        "facebook.com".to_string(),
        "fbsbx.com".to_string(),
        "fbcdn.net".to_string(),
        "instagram.com".to_string(),
        "cdninstagram.com".to_string(),
        "fb.com".to_string(),
        "appleid.apple.com".to_string(),
        "idmsa.apple.com".to_string(),
      ],
    },
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::cue(),
        name: "Cue · Manus".to_string(),
        short_name: "Cue".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://cue.im/login?from=desktop&type=signIn&desktopAgents=1&redirectUrl=https%3A%2F%2Fcue.im%2Flogin-success%3FdesktopAgents%3D1%26agentsScheme%3Dcuedev".to_string(),
        homepage_url: "https://cue.im/".to_string(),
        callback_origins: vec![
          "https://cue.im".to_string(),
          "https://www.cue.im".to_string(),
          "https://manus.im".to_string(),
          "https://www.manus.im".to_string(),
        ],
        verified_methods: vec![
          "email".to_string(),
          "google".to_string(),
          "apple".to_string(),
        ],
        is_custom: false,
      },
      allowed_hosts: vec![
        "cue.im".to_string(),
        "manus.im".to_string(),
        "api.manus.im".to_string(),
        "manuscdn.com".to_string(),
        "manus.space".to_string(),
        "appleid.apple.com".to_string(),
        "idmsa.apple.com".to_string(),
      ],
    },
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::twitter(),
        name: "X / Twitter".to_string(),
        short_name: "X".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://x.com/".to_string(),
        homepage_url: "https://x.com/".to_string(),
        callback_origins: vec![
          "https://x.com".to_string(),
          "https://twitter.com".to_string(),
        ],
        verified_methods: Vec::new(),
        is_custom: false,
      },
      allowed_hosts: vec![
        "x.com".to_string(),
        "twitter.com".to_string(),
        "twimg.com".to_string(),
        "t.co".to_string(),
      ],
    },
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::telegram(),
        name: "Telegram".to_string(),
        short_name: "Telegram".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://web.telegram.org/".to_string(),
        homepage_url: "https://web.telegram.org/".to_string(),
        callback_origins: vec!["https://web.telegram.org".to_string()],
        verified_methods: Vec::new(),
        is_custom: false,
      },
      allowed_hosts: vec![
        "web.telegram.org".to_string(),
        "telegram.org".to_string(),
        "t.me".to_string(),
        "telegram.me".to_string(),
        "telegram-cdn.org".to_string(),
      ],
    },
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::outlook(),
        name: "Microsoft Outlook".to_string(),
        short_name: "Outlook".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://outlook.live.com/mail/".to_string(),
        homepage_url: "https://outlook.live.com/mail/".to_string(),
        callback_origins: vec![
          "https://outlook.live.com".to_string(),
          "https://outlook.office.com".to_string(),
        ],
        verified_methods: Vec::new(),
        is_custom: false,
      },
      allowed_hosts: vec![
        "outlook.live.com".to_string(),
        "outlook.office.com".to_string(),
        "outlook.office365.com".to_string(),
        "outlook.com".to_string(),
        "live.com".to_string(),
        "office.com".to_string(),
        "office365.com".to_string(),
        "office.net".to_string(),
        "officeapps.live.com".to_string(),
        "microsoft.com".to_string(),
        "microsoftonline.com".to_string(),
        "microsoftonline-p.com".to_string(),
        "microsoftazuread-sso.com".to_string(),
        "msauth.net".to_string(),
        "msftauth.net".to_string(),
        "msauthimages.net".to_string(),
      ],
    },
    ProviderSpec {
      info: ProviderInfo {
        id: ProviderId::dot(),
        name: "ChatGPT · Dot".to_string(),
        short_name: "Dot".to_string(),
        enabled: true,
        status_text: "Enabled".to_string(),
        entry_url: "https://chatgpt.com/dots".to_string(),
        homepage_url: "https://chatgpt.com/dots".to_string(),
        callback_origins: vec![
          "https://chatgpt.com".to_string(),
          "https://chat.openai.com".to_string(),
        ],
        verified_methods: vec![
          "email".to_string(),
          "google".to_string(),
          "apple".to_string(),
          "cookie".to_string(),
        ],
        is_custom: false,
      },
      allowed_hosts: vec![
        "chatgpt.com".to_string(),
        "chat.openai.com".to_string(),
        "openai.com".to_string(),
        "auth.openai.com".to_string(),
        "auth0.openai.com".to_string(),
        "codex-cloud-backend.chatgpt.com".to_string(),
        "oaistatic.com".to_string(),
        "oaiusercontent.com".to_string(),
        "cdn.oaistatic.com".to_string(),
        "appleid.apple.com".to_string(),
        "idmsa.apple.com".to_string(),
      ],
    },
  ]
}

static CUSTOM_PROVIDERS_REGISTRY: OnceLock<RwLock<Vec<ProviderSpec>>> = OnceLock::new();

fn custom_registry() -> &'static RwLock<Vec<ProviderSpec>> {
  CUSTOM_PROVIDERS_REGISTRY.get_or_init(|| RwLock::new(Vec::new()))
}

pub fn sync_custom_providers(records: &[crate::storage::CustomProviderRecord]) {
  let specs = records
    .iter()
    .filter_map(|rec| {
      let id = ProviderId::parse(&rec.id).filter(|p| p.is_custom())?;
      let parsed = Url::parse(rec.entry_url.trim()).ok()?;
      if parsed.scheme() != "https" {
        return None;
      }
      let host = parsed.host_str()?.trim().to_ascii_lowercase();
      if host.is_empty() {
        return None;
      }
      let origin = parsed.origin().ascii_serialization();
      let mut allowed = vec![host];
      for extra in &rec.allowed_hosts {
        let clean = extra.trim().trim_start_matches('.').to_ascii_lowercase();
        if !clean.is_empty() && !allowed.contains(&clean) {
          allowed.push(clean);
        }
      }
      if !allowed.iter().any(|h| h == "*") {
        allowed.push("*".to_string());
      }
      let short_name = if rec.short_name.trim().is_empty() {
        rec.name.trim().to_string()
      } else {
        rec.short_name.trim().to_string()
      };
      Some(ProviderSpec {
        info: ProviderInfo {
          id,
          name: rec.name.trim().to_string(),
          short_name,
          enabled: true,
          status_text: "Custom site".to_string(),
          entry_url: parsed.to_string(),
          homepage_url: origin.clone(),
          callback_origins: vec![origin],
          verified_methods: vec!["email".to_string(), "cookie".to_string()],
          is_custom: true,
        },
        allowed_hosts: allowed,
      })
    })
    .collect::<Vec<_>>();
  if let Ok(mut guard) = custom_registry().write() {
    *guard = specs;
  }
}

pub fn resolve_provider(id: &ProviderId) -> Option<ProviderSpec> {
  if id.is_builtin() {
    return builtin_provider_specs()
      .into_iter()
      .find(|p| &p.info.id == id);
  }
  if id.is_custom() {
    if let Ok(guard) = custom_registry().read() {
      return guard.iter().find(|p| &p.info.id == id).cloned();
    }
  }
  None
}

pub fn all_provider_infos() -> Vec<ProviderInfo> {
  let mut list: Vec<ProviderInfo> = builtin_provider_specs()
    .into_iter()
    .map(|p| p.info)
    .collect();
  if let Ok(guard) = custom_registry().read() {
    list.extend(guard.iter().map(|p| p.info.clone()));
  }
  list
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NavigationDecision {
  AllowBlank,
  AllowHttps,
  ExternalGoogleOAuth,
  Deny,
}

pub fn host_matches(host: &str, domain: &str) -> bool {
  if host.eq_ignore_ascii_case(domain) {
    return true;
  }
  let suffix = format!(".{}", domain.to_ascii_lowercase());
  host.to_ascii_lowercase().ends_with(&suffix)
}

const EMBEDDED_WIDGET_HOSTS: &[&str] = &[
  "challenges.cloudflare.com",
  "turnstile.cloudflare.com",
  "hcaptcha.com",
  "recaptcha.net",
  "recaptcha.google.com",
  "gstatic.com",
  "fbsbx.com",
  "arkoselabs.com",
  "funcaptcha.com",
  "friendlycaptcha.com",
  "geetest.com",
  "captcha-delivery.com",
  "firebaseapp.com",
  "stripe.com",
  "stripecdn.com",
];

fn is_embedded_widget_url(url: &Url, host: &str) -> bool {
  if EMBEDDED_WIDGET_HOSTS
    .iter()
    .any(|allowed| host_matches(host, allowed))
  {
    return true;
  }
  (host.eq_ignore_ascii_case("www.google.com") || host.eq_ignore_ascii_case("google.com"))
    && url.path().starts_with("/recaptcha")
}

pub fn classify_top_level_url(
  spec: &ProviderSpec,
  url: &Url,
  allow_blank: bool,
) -> NavigationDecision {
  let raw = url.as_str();
  if raw == "about:srcdoc" || raw.starts_with("blob:https://") || raw.starts_with("blob:null/") {
    return NavigationDecision::AllowBlank;
  }
  if allow_blank && raw == "about:blank" {
    return NavigationDecision::AllowBlank;
  }
  if url.scheme() != "https" {
    return NavigationDecision::Deny;
  }
  let Some(host) = url.host_str() else {
    return NavigationDecision::Deny;
  };
  if host_matches(host, "accounts.google.com") {
    return NavigationDecision::ExternalGoogleOAuth;
  }
  if spec
    .allowed_hosts
    .iter()
    .any(|allowed| allowed == "*" || host_matches(host, allowed))
    || is_embedded_widget_url(url, host)
  {
    NavigationDecision::AllowHttps
  } else {
    NavigationDecision::Deny
  }
}

pub fn is_verified_callback_origin(spec: &ProviderSpec, url: &Url) -> bool {
  if url.scheme() != "https" {
    return false;
  }
  let origin = url.origin().ascii_serialization();
  spec
    .info
    .callback_origins
    .iter()
    .any(|allowed| allowed.eq_ignore_ascii_case(&origin))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn social_and_outlook_providers_are_builtin_isolated_web_providers() {
    for (id, entry, allowed_host) in [
      ("twitter", "https://x.com/", "api.x.com"),
      ("telegram", "https://web.telegram.org/", "web.telegram.org"),
      ("outlook", "https://outlook.live.com/mail/", "login.live.com"),
    ] {
      let provider_id = ProviderId::parse(id).expect("provider ID should parse");
      assert!(provider_id.is_builtin());
      let spec = resolve_provider(&provider_id).expect("provider should resolve");
      assert_eq!(spec.info.entry_url, entry);
      let allowed_url = Url::parse(&format!("https://{allowed_host}/")).unwrap();
      assert_eq!(
        classify_top_level_url(&spec, &allowed_url, false),
        NavigationDecision::AllowHttps
      );
      let blocked_url = Url::parse("https://example.com/").unwrap();
      assert_eq!(
        classify_top_level_url(&spec, &blocked_url, false),
        NavigationDecision::Deny
      );
    }
  }
}
