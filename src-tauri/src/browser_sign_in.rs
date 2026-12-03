//! Browser sign-in for the desktop app (#6): the loopback half of an OAuth
//! authorisation-code flow for a native app (RFC 8252).
//!
//! Google refuses to sign in inside an embedded webview, and it rejects the
//! webview's own origin, so the app opens the sign-in page in the system
//! browser and listens on `http://127.0.0.1:<port>` for the redirect. This
//! module only owns that listener: it knows nothing about Google. The web side
//! builds the sign-in address (with PKCE and a `state` value), opens it, then
//! trades the code this returns for tokens. A later server sign-in (#251) can
//! use the same three commands.
//!
//! One sign-in runs at a time. `listen` binds a port, `wait` serves the one
//! redirect that carries the expected `state`, and `cancel` stops a wait.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::Manager;

/// The longest a wait may run, whatever the caller asks for.
const MAX_WAIT: Duration = Duration::from_secs(15 * 60);
/// How long one browser connection may take to send its request.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
/// A redirect's request line and headers fit well inside this.
const MAX_REQUEST: usize = 16 * 1024;

struct Pending {
    listener: Option<TcpListener>,
    cancel: Arc<AtomicBool>,
}

/// The sign-in in progress, if any.
#[derive(Default)]
pub struct SignInState(Mutex<Option<Pending>>);

/// What the redirect said.
#[derive(Debug, PartialEq)]
enum Redirect {
    /// Not the sign-in redirect (a favicon request, a stale tab, a wrong
    /// `state`): answer it and keep waiting.
    Ignore,
    Code(String),
    /// The provider said no, such as the person choosing Cancel.
    Refused(String),
}

/// Decodes `%XX` escapes and `+` in one query-string component.
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = |b: u8| (b as char).to_digit(16);
                match (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                    (Some(hi), Some(lo)) => {
                        out.push((hi * 16 + lo) as u8);
                        i += 2;
                    }
                    _ => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads the redirect from a request line such as
/// `GET /?state=abc&code=xyz HTTP/1.1`.
fn parse_redirect(request_line: &str, expected_state: &str) -> Redirect {
    let mut parts = request_line.split_whitespace();
    if parts.next() != Some("GET") {
        return Redirect::Ignore;
    }
    let Some(target) = parts.next() else {
        return Redirect::Ignore;
    };
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/" {
        return Redirect::Ignore;
    }
    let (mut state, mut code, mut error) = (None, None, None);
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        match key {
            "state" => state = Some(percent_decode(value)),
            "code" => code = Some(percent_decode(value)),
            "error" => error = Some(percent_decode(value)),
            _ => {}
        }
    }
    if expected_state.is_empty() || state.as_deref() != Some(expected_state) {
        return Redirect::Ignore;
    }
    match (code, error) {
        (_, Some(e)) => Redirect::Refused(e),
        (Some(c), None) if !c.is_empty() => Redirect::Code(c),
        _ => Redirect::Refused("no_code".into()),
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// The page the browser shows once the redirect arrives: plain HTML, no
/// scripts, no outside requests.
fn result_page(lang: &str, title: &str, body: &str, ok: bool) -> String {
    let (mark, colour) = if ok {
        ("&#10003;", "#065F46")
    } else {
        ("!", "#9A3412")
    };
    let lang: String = lang
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(16)
        .collect();
    format!(
        "<!doctype html><html lang=\"{lang}\"><head><meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{title}</title>\
<style>body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;\
background:#F6F4EE;color:#1C1917;font:16px system-ui,-apple-system,'Segoe UI',sans-serif}}\
main{{background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:28px 32px;max-width:420px;margin:16px}}\
.m{{width:28px;height:28px;border-radius:50%;border:2px solid {colour};color:{colour};display:flex;\
align-items:center;justify-content:center;font-weight:700}}h1{{font:600 22px Georgia,serif;margin:12px 0 8px}}\
p{{margin:0;color:#44403C}}</style></head><body><main><div class=\"m\" aria-hidden=\"true\">{mark}</div>\
<h1>{title}</h1><p>{body}</p></main></body></html>",
        lang = lang,
        title = escape_html(title),
        body = escape_html(body),
        mark = mark,
        colour = colour,
    )
}

fn respond(stream: &mut TcpStream, status: &str, html: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
Cache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
Referrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{html}",
        html.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

/// Reads one request's first line. `None` when the browser sends nothing
/// usable within `REQUEST_TIMEOUT` in all, so a stalled or trickling
/// connection can't hold up the redirect, a cancel or the deadline for long.
fn read_request_line(stream: &mut TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    let deadline = Instant::now() + REQUEST_TIMEOUT;
    let mut buf = Vec::new();
    let mut chunk = [0u8; 2048];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") && buf.len() < MAX_REQUEST {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        stream.set_read_timeout(Some(left)).ok()?;
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&buf);
    text.lines().next().map(str::to_owned)
}

/// The texts of the page shown in the browser, in the app's language.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pages {
    lang: String,
    ok_title: String,
    ok_body: String,
    fail_title: String,
    fail_body: String,
}

fn wait_blocking(
    listener: TcpListener,
    cancel: Arc<AtomicBool>,
    state: String,
    pages: Pages,
    timeout: Duration,
) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + timeout;
    let fail = result_page(&pages.lang, &pages.fail_title, &pages.fail_body, false);
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        if Instant::now() >= deadline {
            return Err("timed_out".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let line = read_request_line(&mut stream).unwrap_or_default();
                match parse_redirect(&line, &state) {
                    Redirect::Ignore => respond(&mut stream, "404 Not Found", &fail),
                    Redirect::Refused(e) => {
                        respond(&mut stream, "200 OK", &fail);
                        return Err(format!("refused:{e}"));
                    }
                    Redirect::Code(code) => {
                        let ok = result_page(&pages.lang, &pages.ok_title, &pages.ok_body, true);
                        respond(&mut stream, "200 OK", &ok);
                        return Ok(code);
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Binds a fresh port on 127.0.0.1 for the redirect and returns it. Any
/// sign-in still waiting is cancelled.
#[tauri::command]
pub fn browser_sign_in_listen(state: tauri::State<'_, SignInState>) -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let mut pending = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(old) = pending.take() {
        old.cancel.store(true, Ordering::SeqCst);
    }
    *pending = Some(Pending {
        listener: Some(listener),
        cancel: Arc::new(AtomicBool::new(false)),
    });
    Ok(port)
}

/// Waits for the browser to come back with the code for `expected_state`, shows
/// it the matching page, brings the app to the front and returns the code.
/// Errors are `cancelled`, `timed_out`, `refused:<reason>` or an I/O message.
#[tauri::command]
pub async fn browser_sign_in_wait(
    app: tauri::AppHandle,
    state: tauri::State<'_, SignInState>,
    expected_state: String,
    pages: Pages,
    timeout_secs: u64,
) -> Result<String, String> {
    let (listener, cancel) = {
        let mut pending = state.0.lock().map_err(|e| e.to_string())?;
        // Cancelled before the wait began (the person pressed Cancel early).
        let p = pending.as_mut().ok_or("cancelled")?;
        (
            p.listener.take().ok_or("this sign-in is already waiting")?,
            p.cancel.clone(),
        )
    };
    let ours = cancel.clone();
    let timeout = Duration::from_secs(timeout_secs).min(MAX_WAIT);
    let result = tauri::async_runtime::spawn_blocking(move || {
        wait_blocking(listener, cancel, expected_state, pages, timeout)
    })
    .await
    .map_err(|e| e.to_string())?;
    // Clear this sign-in, never one a later `listen` started.
    if let Ok(mut pending) = state.0.lock() {
        if pending
            .as_ref()
            .is_some_and(|p| Arc::ptr_eq(&p.cancel, &ours))
        {
            pending.take();
        }
    }
    if result.is_ok() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
    result
}

/// Stops the sign-in that is waiting, if any. The port closes with it.
#[tauri::command]
pub fn browser_sign_in_cancel(state: tauri::State<'_, SignInState>) {
    if let Ok(mut pending) = state.0.lock() {
        if let Some(p) = pending.take() {
            p.cancel.store(true, Ordering::SeqCst);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_code_only_with_the_right_state() {
        assert_eq!(
            parse_redirect("GET /?state=s1&code=4%2F0Ab-x&scope=a HTTP/1.1", "s1"),
            Redirect::Code("4/0Ab-x".into())
        );
        assert_eq!(
            parse_redirect("GET /?state=other&code=x HTTP/1.1", "s1"),
            Redirect::Ignore
        );
        assert_eq!(
            parse_redirect("GET /?code=x HTTP/1.1", "s1"),
            Redirect::Ignore
        );
        assert_eq!(
            parse_redirect("GET /?state=&code=x HTTP/1.1", ""),
            Redirect::Ignore
        );
    }

    #[test]
    fn ignores_other_requests() {
        assert_eq!(
            parse_redirect("GET /favicon.ico HTTP/1.1", "s1"),
            Redirect::Ignore
        );
        assert_eq!(
            parse_redirect("POST /?state=s1&code=x HTTP/1.1", "s1"),
            Redirect::Ignore
        );
        assert_eq!(parse_redirect("", "s1"), Redirect::Ignore);
    }

    #[test]
    fn reports_a_refusal() {
        assert_eq!(
            parse_redirect("GET /?error=access_denied&state=s1 HTTP/1.1", "s1"),
            Redirect::Refused("access_denied".into())
        );
        assert_eq!(
            parse_redirect("GET /?state=s1 HTTP/1.1", "s1"),
            Redirect::Refused("no_code".into())
        );
    }

    #[test]
    fn decodes_query_values() {
        assert_eq!(percent_decode("a%20b+c%2F"), "a b c/");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }

    #[test]
    fn page_text_is_escaped() {
        let page = result_page("en\"><script>", "<b>Hi</b>", "a & b", true);
        assert!(page.contains("&lt;b&gt;Hi&lt;/b&gt;"));
        assert!(page.contains("a &amp; b"));
        assert!(!page.contains("<script>"));
        assert!(page.contains("lang=\"enscript\""));
    }

    #[test]
    fn serves_the_redirect_and_returns_the_code() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            // A stray request first, then the real redirect.
            for target in ["/favicon.ico", "/?state=s1&code=abc"] {
                let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
                write!(s, "GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
                let mut body = String::new();
                s.read_to_string(&mut body).unwrap();
                assert!(body.starts_with("HTTP/1.1"));
            }
        });
        let pages = Pages {
            lang: "en".into(),
            ok_title: "Connected".into(),
            ok_body: "Close this tab".into(),
            fail_title: "Not connected".into(),
            fail_body: "Try again".into(),
        };
        let code = wait_blocking(
            listener,
            Arc::new(AtomicBool::new(false)),
            "s1".into(),
            pages,
            Duration::from_secs(10),
        );
        browser.join().unwrap();
        assert_eq!(code, Ok("abc".into()));
    }

    #[test]
    fn a_cancelled_wait_ends() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let cancel = Arc::new(AtomicBool::new(true));
        let pages = Pages {
            lang: "en".into(),
            ok_title: String::new(),
            ok_body: String::new(),
            fail_title: String::new(),
            fail_body: String::new(),
        };
        assert_eq!(
            wait_blocking(
                listener,
                cancel,
                "s1".into(),
                pages,
                Duration::from_secs(10)
            ),
            Err("cancelled".into())
        );
    }
}
