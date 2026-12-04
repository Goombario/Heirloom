//! The desktop app's Google Drive sign-in, kept between launches (#412).
//!
//! The refresh token never reaches the page: this module trades the sign-in
//! code for tokens, keeps the refresh token in memory and in the system's
//! password store (Windows Credential Manager; on Linux the Secret portal from
//! the Flatpak, or the Secret Service outside it), and hands the page only
//! short-lived access tokens. Disconnect deletes the stored token and revokes
//! it with Google. Without a password store the token lives in memory only, as
//! before, and the next launch signs in again.
//!
//! The page still runs the browser half (`browser_sign_in.rs`) and holds the
//! PKCE verifier, since it builds the sign-in address.

use std::sync::OnceLock;
use std::time::Duration;
use tauri::async_runtime::Mutex;

const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const HTTP_TIMEOUT: Duration = Duration::from_secs(30);

/// The refresh token held for this run, and whether it is in the password store.
#[derive(Clone)]
struct Held {
    token: String,
    remembered: bool,
}

/// The refresh token held for this run, and the HTTP client that uses it.
#[derive(Default)]
pub struct DriveTokenState {
    /// Locked for a whole exchange, refresh or forget, so they never interleave.
    refresh: Mutex<Option<Held>>,
    http: OnceLock<reqwest::Client>,
}

impl DriveTokenState {
    fn http(&self) -> Result<&reqwest::Client, String> {
        if let Some(client) = self.http.get() {
            return Ok(client);
        }
        // reqwest is built without a default TLS provider (as the updater
        // plugin uses it): install the one already in the build.
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let client = reqwest::Client::builder()
            .timeout(HTTP_TIMEOUT)
            .build()
            .map_err(|e| format!("failed:{e}"))?;
        Ok(self.http.get_or_init(|| client))
    }
}

/// The desktop OAuth client. Google treats its secret as public: it ships in
/// every copy of the app (see `lib/data/drive/config.ts`).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthClient {
    client_id: String,
    client_secret: String,
}

/// What the page receives: an access token, never the refresh token.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Granted {
    access_token: String,
    expires_in: u64,
    /// The refresh token is in the password store, so the next launch needs
    /// no sign-in.
    remembered: bool,
}

#[derive(serde::Deserialize, Default)]
struct TokenResponse {
    access_token: Option<String>,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
    error: Option<String>,
}

/// How a token request ended.
#[derive(Debug, PartialEq)]
enum TokenResult {
    Ok {
        access_token: String,
        expires_in: u64,
        refresh_token: Option<String>,
    },
    /// Google won't accept the grant any more (revoked, expired, password
    /// changed): the stored token is useless and is deleted.
    Refused,
    /// Anything else, such as being offline: the stored token is kept.
    Failed(String),
}

fn read_token_response(status: u16, body: &str) -> TokenResult {
    let data: TokenResponse = serde_json::from_str(body).unwrap_or_default();
    match data {
        TokenResponse {
            access_token: Some(access_token),
            expires_in,
            refresh_token,
            ..
        } if (200..300).contains(&status) && !access_token.is_empty() => TokenResult::Ok {
            access_token,
            expires_in: expires_in.unwrap_or(3600),
            refresh_token: refresh_token.filter(|t| !t.is_empty()),
        },
        TokenResponse { error: Some(e), .. } if e == "invalid_grant" => TokenResult::Refused,
        TokenResponse { error: Some(e), .. } => TokenResult::Failed(e),
        _ => TokenResult::Failed(format!("token endpoint {status}")),
    }
}

async fn post_token(http: &reqwest::Client, form: &[(&str, &str)]) -> TokenResult {
    let res = match http.post(TOKEN_URL).form(form).send().await {
        Ok(res) => res,
        Err(e) => return TokenResult::Failed(e.without_url().to_string()),
    };
    let status = res.status().as_u16();
    let body = res.text().await.unwrap_or_default();
    read_token_response(status, &body)
}

/// The redirect the page built: `http://127.0.0.1:<port>` and nothing more.
fn is_loopback_redirect(uri: &str) -> bool {
    uri.strip_prefix("http://127.0.0.1:")
        .is_some_and(|port| !port.is_empty() && port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit()))
}

/// Trades the code from the browser for tokens, keeps the refresh token here
/// and in the password store, and returns the access token. Errors are
/// `failed:<reason>`.
#[tauri::command]
pub async fn drive_token_exchange(
    state: tauri::State<'_, DriveTokenState>,
    client: OAuthClient,
    code: String,
    code_verifier: String,
    redirect_uri: String,
) -> Result<Granted, String> {
    if !is_loopback_redirect(&redirect_uri) {
        return Err("failed:redirect_uri".into());
    }
    let http = state.http()?;
    let mut held = state.refresh.lock().await;
    let result = post_token(
        http,
        &[
            ("code", &code),
            ("client_id", &client.client_id),
            ("client_secret", &client.client_secret),
            ("code_verifier", &code_verifier),
            ("redirect_uri", &redirect_uri),
            ("grant_type", "authorization_code"),
        ],
    )
    .await;
    match result {
        TokenResult::Ok {
            access_token,
            expires_in,
            refresh_token,
        } => {
            let remembered = match refresh_token {
                Some(token) => {
                    let saved = store::save(&token).await;
                    if !saved {
                        // Never leave an older sign-in behind for the next launch.
                        let _ = store::delete().await;
                    }
                    *held = Some(Held { token, remembered: saved });
                    saved
                }
                // Google sent no new refresh token: keep the one already held.
                None => held.as_ref().is_some_and(|h| h.remembered),
            };
            Ok(Granted {
                access_token,
                expires_in,
                remembered,
            })
        }
        TokenResult::Refused => Err("failed:invalid_grant".into()),
        TokenResult::Failed(e) => Err(format!("failed:{e}")),
    }
}

/// A fresh access token from the refresh token held in memory, else from the
/// password store. Errors: `none` (nothing stored), `no_store` (nothing held
/// and no password store here), `refused` (Google ended the grant; the stored
/// token is deleted) or `failed:<reason>` (kept, to try again later).
#[tauri::command]
pub async fn drive_token_refresh(
    state: tauri::State<'_, DriveTokenState>,
    client: OAuthClient,
) -> Result<Granted, String> {
    let http = state.http()?;
    let mut held = state.refresh.lock().await;
    // The store is read only when nothing is held: a locked keyring would
    // otherwise ask again at every hourly renewal.
    let Held { token, remembered } = match held.clone() {
        Some(h) => h,
        None => match store::load().await {
            Ok(Some(token)) => Held { token, remembered: true },
            Ok(None) => return Err("none".into()),
            Err(()) => return Err("no_store".into()),
        },
    };
    let result = post_token(
        http,
        &[
            ("refresh_token", &token),
            ("client_id", &client.client_id),
            ("client_secret", &client.client_secret),
            ("grant_type", "refresh_token"),
        ],
    )
    .await;
    match result {
        TokenResult::Ok {
            access_token,
            expires_in,
            refresh_token,
        } => {
            // Google may rotate the refresh token; keep whichever is current.
            let rotated = refresh_token.filter(|t| *t != token);
            let (current, remembered) = match rotated {
                Some(new) if remembered => {
                    let saved = store::save(&new).await;
                    if !saved {
                        // The old token is now stale: don't resume from it.
                        let _ = store::delete().await;
                    }
                    (new, saved)
                }
                Some(new) => (new, false),
                None => (token, remembered),
            };
            *held = Some(Held { token: current, remembered });
            Ok(Granted {
                access_token,
                expires_in,
                remembered,
            })
        }
        TokenResult::Refused => {
            *held = None;
            let _ = store::delete().await;
            Err("refused".into())
        }
        TokenResult::Failed(e) => {
            // Offline or Google unavailable: the sign-in still stands.
            *held = Some(Held { token, remembered });
            Err(format!("failed:{e}"))
        }
    }
}

/// Forgets the sign-in: deletes the stored token and revokes it with Google.
/// Returns whether there was a refresh token to revoke. Fails with
/// `failed:keychain` only when the stored token could be neither deleted nor
/// revoked, so it would still sign in at the next launch: the sign-in is then
/// kept, and the page stays connected.
#[tauri::command]
pub async fn drive_token_forget(state: tauri::State<'_, DriveTokenState>) -> Result<bool, String> {
    let mut held = state.refresh.lock().await;
    let stored = store::load().await.ok().flatten();
    let deleted = store::delete().await;
    let Some(token) = held.as_ref().map(|h| h.token.clone()).or(stored) else {
        *held = None;
        return Ok(false);
    };
    let revoked = match state.http() {
        Ok(http) => http
            .post(REVOKE_URL)
            .form(&[("token", token.as_str())])
            .send()
            .await
            .is_ok_and(|res| res.status().is_success()),
        Err(_) => false,
    };
    if !deleted && !revoked {
        return Err("failed:keychain".into());
    }
    *held = None;
    Ok(true)
}

/// The system password store. `load` is `Err(())` when there is none.
#[cfg(target_os = "linux")]
mod store {
    const ATTRIBUTES: [(&str, &str); 2] = [("application", "com.heirloom.desktop"), ("account", "google-drive")];
    const LABEL: &str = "Heirloom: Google Drive backup sign-in";

    /// The Secret portal's file keyring inside the Flatpak, else the Secret
    /// Service. `None` on a desktop with neither.
    async fn keyring() -> Option<oo7::Keyring> {
        let keyring = oo7::Keyring::new().await.ok()?;
        // A Secret Service collection can be locked; unlocking may ask once.
        keyring.unlock().await.ok()?;
        Some(keyring)
    }

    pub async fn load() -> Result<Option<String>, ()> {
        let keyring = keyring().await.ok_or(())?;
        let items = keyring.search_items(&ATTRIBUTES).await.map_err(|_| ())?;
        let Some(item) = items.first() else {
            return Ok(None);
        };
        let _ = item.unlock().await;
        let secret = item.secret().await.map_err(|_| ())?;
        Ok(std::str::from_utf8(&secret).ok().map(str::to_owned).filter(|s| !s.is_empty()))
    }

    pub async fn save(token: &str) -> bool {
        let Some(keyring) = keyring().await else {
            return false;
        };
        keyring.create_item(LABEL, &ATTRIBUTES, token, true).await.is_ok()
    }

    /// True once nothing is stored (also when there is no store at all).
    pub async fn delete() -> bool {
        match oo7::Keyring::new().await {
            Ok(_) => match keyring().await {
                Some(keyring) => keyring.delete(&ATTRIBUTES).await.is_ok(),
                None => false,
            },
            Err(_) => true,
        }
    }
}

#[cfg(windows)]
mod store {
    use keyring_core::{CredentialStore, Entry, Error};
    use std::sync::Arc;

    fn entry() -> Option<Entry> {
        let store: Arc<CredentialStore> = windows_native_keyring_store::Store::new().ok()?;
        Entry::new_in_store(&store, "com.heirloom.desktop", "google-drive").ok()
    }

    pub async fn load() -> Result<Option<String>, ()> {
        match entry().ok_or(())?.get_password() {
            Ok(token) => Ok(Some(token).filter(|t| !t.is_empty())),
            Err(Error::NoEntry) => Ok(None),
            Err(_) => Err(()),
        }
    }

    pub async fn save(token: &str) -> bool {
        entry().is_some_and(|e| e.set_password(token).is_ok())
    }

    /// True once nothing is stored.
    pub async fn delete() -> bool {
        entry().is_some_and(|e| matches!(e.delete_credential(), Ok(()) | Err(Error::NoEntry)))
    }
}

/// No password store on other systems: the sign-in lasts until the app closes.
#[cfg(not(any(target_os = "linux", windows)))]
mod store {
    pub async fn load() -> Result<Option<String>, ()> {
        Err(())
    }
    pub async fn save(_token: &str) -> bool {
        false
    }
    pub async fn delete() -> bool {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_a_bare_loopback_redirect() {
        assert!(is_loopback_redirect("http://127.0.0.1:53127"));
        assert!(!is_loopback_redirect("http://127.0.0.1:"));
        assert!(!is_loopback_redirect("http://127.0.0.1:1@example.com/"));
        assert!(!is_loopback_redirect("http://127.0.0.1:80/path"));
        assert!(!is_loopback_redirect("https://127.0.0.1:80"));
        assert!(!is_loopback_redirect("http://localhost:80"));
    }

    #[test]
    fn reads_a_granted_token() {
        assert_eq!(
            read_token_response(200, r#"{"access_token":"at","expires_in":3599,"refresh_token":"rt"}"#),
            TokenResult::Ok {
                access_token: "at".into(),
                expires_in: 3599,
                refresh_token: Some("rt".into()),
            }
        );
        assert_eq!(
            read_token_response(200, r#"{"access_token":"at"}"#),
            TokenResult::Ok {
                access_token: "at".into(),
                expires_in: 3600,
                refresh_token: None,
            }
        );
    }

    #[test]
    fn only_invalid_grant_ends_the_sign_in() {
        assert_eq!(
            read_token_response(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#),
            TokenResult::Refused
        );
        assert_eq!(
            read_token_response(401, r#"{"error":"invalid_client"}"#),
            TokenResult::Failed("invalid_client".into())
        );
        assert_eq!(
            read_token_response(503, "<html>unavailable</html>"),
            TokenResult::Failed("token endpoint 503".into())
        );
        // An access token in an error response is not a grant.
        assert_eq!(
            read_token_response(500, r#"{"access_token":"at"}"#),
            TokenResult::Failed("token endpoint 500".into())
        );
    }
}
