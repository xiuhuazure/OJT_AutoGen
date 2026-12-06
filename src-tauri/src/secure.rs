//! OS credential store (macOS Keychain, Windows Credential Manager, Secret
//! Service on Linux) and plain-text SMTP reminder email. Secret values never
//! leave Rust except when the webview explicitly reads the AI key for a
//! request; they are never logged or written to disk by the app.

use lettre::message::{header::ContentType, Mailbox};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde::Deserialize;

const SERVICE: &str = "ojt-autogen";

fn allowed_key(key: &str) -> Result<(), String> {
    // only the app's own namespaced entries
    if !key.starts_with("ojt-autogen/") || key.len() > 120 || !key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.')) {
        return Err("Invalid credential key.".into());
    }
    Ok(())
}

fn entry(key: &str) -> Result<keyring::Entry, String> {
    allowed_key(key)?;
    keyring::Entry::new(SERVICE, key).map_err(|e| format!("Credential store unavailable: {e}"))
}

#[tauri::command]
pub fn secret_available() -> bool {
    match keyring::Entry::new(SERVICE, "ojt-autogen/probe") {
        Ok(e) => !matches!(e.get_password(), Err(keyring::Error::PlatformFailure(_)) | Err(keyring::Error::NoStorageAccess(_))),
        Err(_) => false,
    }
}

#[tauri::command]
pub fn secret_set(key: String, value: String) -> Result<(), String> {
    if value.is_empty() || value.len() > 4096 {
        return Err("Invalid secret value.".into());
    }
    entry(&key)?.set_password(&value).map_err(|e| format!("Could not save to the credential store: {e}"))
}

fn read_secret(key: &str) -> Result<Option<String>, String> {
    match entry(key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the credential store: {e}")),
    }
}

/// The SMTP password never crosses the IPC boundary: the webview only learns
/// whether one is saved. Other keys (the AI API key) are returned because the
/// provider request is made from the webview.
#[tauri::command]
pub fn secret_get(key: String) -> Result<Option<String>, String> {
    let v = read_secret(&key)?;
    if key.contains("smtp") {
        return Ok(v.map(|_| "(saved)".to_string()));
    }
    Ok(v)
}

#[tauri::command]
pub fn secret_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove the credential: {e}")),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpConfig {
    host: String,
    port: u16,
    security: String,
    username: String,
    from_address: String,
}

/// Sends one short plain-text reminder (no attachments). The password is
/// read from the credential store here; it never crosses the IPC boundary.
#[tauri::command]
pub async fn email_send(config: SmtpConfig, secret_key: String, to: String, subject: String, body: String) -> Result<(), String> {
    if subject.len() > 200 || body.len() > 4000 {
        return Err("Reminder email is too long.".into());
    }
    let password = read_secret(&secret_key)?.ok_or("No SMTP password saved in the credential store.")?;
    let from: Mailbox = (if config.from_address.is_empty() { &config.username } else { &config.from_address })
        .parse()
        .map_err(|_| "Invalid sender address.".to_string())?;
    let to: Mailbox = to.parse().map_err(|_| "Invalid recipient address.".to_string())?;
    let msg = Message::builder()
        .from(from)
        .to(to)
        .subject(subject)
        .header(ContentType::TEXT_PLAIN)
        .body(body)
        .map_err(|e| e.to_string())?;
    let builder = match config.security.as_str() {
        "tls" => AsyncSmtpTransport::<Tokio1Executor>::relay(&config.host),
        "starttls" => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&config.host),
        _ => return Err("Unencrypted SMTP is not supported.".into()),
    }
    .map_err(|e| format!("SMTP_CONFIG: {e}"))?;
    let mailer = builder
        .port(config.port)
        .credentials(Credentials::new(config.username, password))
        .timeout(Some(std::time::Duration::from_secs(30)))
        .build();
    mailer.send(msg).await.map_err(|e| {
        if e.is_permanent() {
            format!("SMTP_REJECTED: {e}")
        } else {
            format!("SMTP_TEMPORARY: {e}")
        }
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_namespaced_keys() {
        assert!(super::allowed_key("ojt-autogen/ai-api-key").is_ok());
        assert!(super::allowed_key("other-app/token").is_err());
        assert!(super::allowed_key("ojt-autogen/../x y").is_err());
    }
}
