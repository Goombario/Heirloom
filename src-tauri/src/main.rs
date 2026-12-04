// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;

mod browser_sign_in;
mod drive_token;

/// A backup file name the app made with `prefix` (`heirloom-backup-…hlbak` or
/// `before-update-…hlbak`), nothing that could reach outside its folder.
fn safe_backup_name(name: &str, prefix: &str) -> bool {
    name.starts_with(prefix)
        && name.ends_with(".hlbak")
        && name.len() <= 80
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        && !name.contains("..")
}

/// The backup's bytes (the raw request body) and its checked file name (the
/// `x-name` header).
fn backup_request<'a>(request: &'a Request<'_>, prefix: &str) -> Result<(&'a [u8], &'a str), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("the backup must be sent as bytes".into());
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .filter(|n| safe_backup_name(n, prefix))
        .ok_or("a backup file name is required")?;
    Ok((bytes, name))
}

/// Writes `bytes` to a new file in `dir`. An existing file is never
/// overwritten: a number is added instead. Returns the path written.
fn write_new_backup(dir: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let stem = name.trim_end_matches(".hlbak");
    for n in 0..100 {
        let file = if n == 0 { name.to_string() } else { format!("{stem} ({n}).hlbak") };
        let path = dir.join(&file);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                let written = f.write_all(bytes).and_then(|_| f.sync_all());
                if let Err(e) = written {
                    // A half-written backup is worse than none: take it away.
                    let _ = std::fs::remove_file(&path);
                    return Err(e.to_string());
                }
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("too many backups with this name".into())
}

/// Saves a backup's bytes to the Downloads folder before an update (#24), so
/// the app knows the file is there before it installs anything. Returns the
/// file name.
#[tauri::command]
fn save_backup_to_downloads(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
    let (bytes, name) = backup_request(&request, "heirloom-backup-")?;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let path = write_new_backup(&dir, name, bytes)?;
    Ok(path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default())
}

/// Saves the backup taken just before a schema upgrade (#355) to `backups/` in
/// the app's own data folder: out of Downloads, and out of the way of a
/// clean-up. Nothing in the app deletes or restores these; the docs say how to
/// go back. Returns the full path.
#[tauri::command]
fn save_pre_upgrade_backup(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
    let (bytes, name) = backup_request(&request, "before-update-")?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = write_new_backup(&dir, name, bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

fn main() {
    // WebKitGTK's compositing mode flashes an overlay dark, clear, then dark
    // again the first time each kind of dialog or the lightbox opens (#1260).
    // Without it, scrolling measured the same 60 fps and CPU, and WebGL (the
    // Places map) still works; the DMABuf-renderer switch also stops the flash
    // but cut scrolling to ~25 fps. Set before GTK starts, and only when unset,
    // so WEBKIT_DISABLE_COMPOSITING_MODE=0 turns compositing back on.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
        std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
    }

    let context = tauri::generate_context!();
    // The in-app updater (#24) runs on Windows, and only in a build whose
    // configuration carries the updater's public key (the release workflow adds
    // it once the signing secrets exist). Without it the app still finds new
    // releases and sends people to the release page, as the Flatpak does.
    let updater = cfg!(target_os = "windows")
        && context
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|u| u.get("pubkey"))
            .and_then(|k| k.as_str())
            .is_some_and(|k| !k.trim().is_empty());

    let mut builder = tauri::Builder::default()
        // Opens external links in the system browser (#1020).
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        // Google Drive sign-in in the system browser (#6).
        .manage(browser_sign_in::SignInState::default())
        // Its tokens, with the refresh token kept in the password store (#412).
        .manage(drive_token::DriveTokenState::default())
        .invoke_handler(tauri::generate_handler![
            save_backup_to_downloads,
            save_pre_upgrade_backup,
            browser_sign_in::browser_sign_in_listen,
            browser_sign_in::browser_sign_in_wait,
            browser_sign_in::browser_sign_in_cancel,
            drive_token::drive_token_exchange,
            drive_token::drive_token_refresh,
            drive_token::drive_token_forget
        ]);
    if updater {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder.run(context).expect("error while running Heirloom");
}

#[cfg(test)]
mod tests {
    use super::{safe_backup_name, write_new_backup};

    #[test]
    fn only_app_backup_names_are_saved() {
        assert!(safe_backup_name("heirloom-backup-2026-11-25.hlbak", "heirloom-backup-"));
        assert!(!safe_backup_name("../heirloom-backup-x.hlbak", "heirloom-backup-"));
        assert!(!safe_backup_name("heirloom-backup-x/../../a.hlbak", "heirloom-backup-"));
        assert!(!safe_backup_name("heirloom-backup-x.exe", "heirloom-backup-"));
        assert!(!safe_backup_name("other.hlbak", "heirloom-backup-"));
    }

    #[test]
    fn pre_upgrade_backups_have_their_own_names() {
        assert!(safe_backup_name("before-update-v78-to-v79-2026-12-03.hlbak", "before-update-"));
        assert!(!safe_backup_name("heirloom-backup-2026-11-25.hlbak", "before-update-"));
        assert!(!safe_backup_name("before-update-v78/../../x.hlbak", "before-update-"));
    }

    #[test]
    fn never_overwrites_an_earlier_backup() {
        let dir = std::env::temp_dir().join(format!("heirloom-backup-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = "before-update-v78-to-v79-2026-12-03.hlbak";
        let first = write_new_backup(&dir, name, b"first").unwrap();
        let second = write_new_backup(&dir, name, b"second").unwrap();
        assert_eq!(first.file_name().unwrap(), name);
        assert_eq!(second.file_name().unwrap(), "before-update-v78-to-v79-2026-12-03 (1).hlbak");
        assert_eq!(std::fs::read(&first).unwrap(), b"first");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
