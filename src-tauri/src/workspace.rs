//! Workspace filesystem commands.
//!
//! The webview never gets general filesystem access. Every command:
//!   * accepts only workspace roots the student approved (picked in a native
//!     dialog, created by the app, or confirmed in a native prompt) — approvals
//!     are persisted in the app data folder;
//!   * re-validates every relative path (no absolute paths, no `..`, no
//!     reserved or control characters) and checks the resolved path stays
//!     inside the root, also after resolving symlinks;
//!   * writes atomically (temp file in the same folder → size check → rename)
//!     and refuses to overwrite unless explicitly asked.
//! Mirrors devbridge/nodeFs.ts, which the tests exercise.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const APPROVALS_FILE: &str = "approved_roots.json";

#[derive(Default)]
pub struct Approvals {
    roots: Mutex<Option<BTreeSet<PathBuf>>>,
    files: Mutex<BTreeSet<PathBuf>>,
}

pub type Res<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------------------------------------------------------------- validation

fn is_reserved(seg: &str) -> bool {
    let base = seg.split('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(base.as_str(), "con" | "prn" | "aux" | "nul")
        || ((base.starts_with("com") || base.starts_with("lpt")) && base.len() == 4 && base.as_bytes()[3].is_ascii_digit() && base.as_bytes()[3] != b'0')
}

/// Validates a workspace-relative path and returns its segments.
pub fn validate_rel(rel: &str) -> Res<Vec<String>> {
    if rel.contains('\0') {
        return Err("Path contains a null byte.".into());
    }
    let norm = rel.replace('\\', "/");
    let b = norm.as_bytes();
    if norm.starts_with('/') || (b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':') {
        return Err("Absolute paths are not allowed.".into());
    }
    let mut out = Vec::new();
    for seg in norm.split('/').filter(|s| !s.is_empty()) {
        if seg == ".." || seg == "." {
            return Err("Path traversal is not allowed.".into());
        }
        if seg.chars().any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || (c as u32) < 0x20) || is_reserved(seg) {
            return Err(format!("Invalid path segment \"{seg}\"."));
        }
        out.push(seg.to_string());
    }
    Ok(out)
}

/// Joins `rel` under `root`, refusing anything that would escape the root
/// (including through symlinks of existing ancestors).
pub fn safe_join(root: &Path, rel: &str) -> Res<PathBuf> {
    if !root.is_absolute() {
        return Err("Workspace root must be an absolute path.".into());
    }
    let mut full = root.to_path_buf();
    for s in validate_rel(rel)? {
        full.push(s);
    }
    let canon_root = fs::canonicalize(root).map_err(|_| "Workspace folder is not reachable.".to_string())?;
    // canonicalize the deepest existing ancestor to catch symlink escapes
    let mut probe = full.clone();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !probe.exists() {
        match (probe.file_name().map(|s| s.to_os_string()), probe.parent().map(Path::to_path_buf)) {
            (Some(name), Some(parent)) => {
                tail.push(name);
                probe = parent;
            }
            _ => break,
        }
    }
    let mut resolved = fs::canonicalize(&probe).map_err(err)?;
    for t in tail.into_iter().rev() {
        resolved.push(t);
    }
    if resolved != canon_root && !resolved.starts_with(&canon_root) {
        return Err("Path escapes the workspace.".into());
    }
    Ok(full)
}

fn normalize_abs(p: &str) -> Res<PathBuf> {
    let pb = PathBuf::from(p);
    if !pb.is_absolute() {
        return Err("An absolute folder path is required.".into());
    }
    if pb.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("Path traversal is not allowed.".into());
    }
    Ok(fs::canonicalize(&pb).unwrap_or(pb))
}

// ---------------------------------------------------------------- approvals

fn approvals_path<R: Runtime>(app: &AppHandle<R>) -> Res<PathBuf> {
    Ok(app.path().app_data_dir().map_err(err)?.join(APPROVALS_FILE))
}

fn load_roots<R: Runtime>(app: &AppHandle<R>, st: &Approvals) -> Res<BTreeSet<PathBuf>> {
    let mut g = st.roots.lock().map_err(err)?;
    if g.is_none() {
        let set: BTreeSet<PathBuf> = fs::read(approvals_path(app)?)
            .ok()
            .and_then(|b| serde_json::from_slice::<Vec<PathBuf>>(&b).ok())
            .unwrap_or_default()
            .into_iter()
            .collect();
        *g = Some(set);
    }
    Ok(g.clone().unwrap_or_default())
}

fn approve<R: Runtime>(app: &AppHandle<R>, st: &Approvals, p: &Path) -> Res<()> {
    let mut set = load_roots(app, st)?;
    set.insert(p.to_path_buf());
    let file = approvals_path(app)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    let list: Vec<&PathBuf> = set.iter().collect();
    write_atomic_abs(&file, &serde_json::to_vec_pretty(&list).map_err(err)?, true)?;
    *st.roots.lock().map_err(err)? = Some(set);
    Ok(())
}

fn is_approved<R: Runtime>(app: &AppHandle<R>, st: &Approvals, p: &Path) -> Res<bool> {
    let canon = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    Ok(load_roots(app, st)?.iter().any(|r| canon == *r || canon.starts_with(r)))
}

/// Ensures the student approved `p` (or a parent of it). Paths typed by hand
/// are confirmed through a native prompt the webview cannot answer itself.
fn require_approved<R: Runtime>(app: &AppHandle<R>, st: &Approvals, p: &Path, purpose: &str) -> Res<()> {
    if is_approved(app, st, p)? {
        return Ok(());
    }
    let ok = app
        .dialog()
        .message(format!("Allow OJT AutoGen to {purpose}?\n\n{}", p.display()))
        .title("OJT AutoGen — folder access")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Allow".into(), "Cancel".into()))
        .blocking_show();
    if !ok {
        return Err("Folder access was not allowed.".into());
    }
    let canon = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    approve(app, st, &canon)
}

fn root_of<R: Runtime>(app: &AppHandle<R>, st: &Approvals, root: &str) -> Res<PathBuf> {
    let r = normalize_abs(root)?;
    require_approved(app, st, &r, "use this folder as your OJT workspace")?;
    Ok(r)
}

// ---------------------------------------------------------------- helpers

fn sha256_hex(b: &[u8]) -> String {
    hex::encode(Sha256::digest(b))
}

fn write_atomic_abs(full: &Path, bytes: &[u8], overwrite: bool) -> Res<()> {
    let dir = full.parent().ok_or("Invalid target path.")?;
    fs::create_dir_all(dir).map_err(err)?;
    if !overwrite && full.exists() {
        return Err(format!("File already exists: {}", full.file_name().unwrap_or_default().to_string_lossy()));
    }
    let tmp = dir.join(format!(".{}.{}.tmp", full.file_name().unwrap_or_default().to_string_lossy(), uuid::Uuid::new_v4()));
    let res = (|| -> Res<()> {
        let mut f = fs::File::create(&tmp).map_err(err)?;
        f.write_all(bytes).map_err(err)?;
        f.sync_all().map_err(err)?;
        drop(f);
        if fs::metadata(&tmp).map_err(err)?.len() != bytes.len() as u64 {
            return Err("Temporary file size mismatch.".into());
        }
        if !overwrite && full.exists() {
            return Err("File already exists.".into());
        }
        fs::rename(&tmp, full).map_err(err)
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

fn header(req: &Request, name: &str) -> Res<String> {
    let v = req.headers().get(format!("x-{name}")).ok_or(format!("Missing argument {name}."))?;
    let s = v.to_str().map_err(err)?;
    Ok(percent_encoding::percent_decode_str(s).decode_utf8().map_err(err)?.into_owned())
}

fn body<'a>(req: &'a Request<'a>) -> Res<&'a [u8]> {
    match req.body() {
        InvokeBody::Raw(b) => Ok(b.as_slice()),
        _ => Err("Expected binary content.".into()),
    }
}

fn modified(m: &fs::Metadata) -> String {
    m.modified().ok().map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339()).unwrap_or_default()
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
pub struct RootCheck {
    exists: bool,
    writable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize)]
pub struct WriteResult {
    size: u64,
    sha256: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
    size: u64,
    modified: String,
    is_dir: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    path: String,
    is_dir: bool,
    size: u64,
    modified: String,
}

#[tauri::command]
pub fn ws_check(root: String) -> RootCheck {
    let p = PathBuf::from(&root);
    match fs::metadata(&p) {
        Ok(m) if m.is_dir() => {}
        Ok(_) => return RootCheck { exists: false, writable: false, error: Some("Path is not a folder.".into()) },
        Err(_) => return RootCheck { exists: false, writable: false, error: Some("Folder does not exist or is not reachable.".into()) },
    }
    let probe = p.join(format!(".ojt_write_probe_{}", uuid::Uuid::new_v4()));
    match fs::write(&probe, b"ok").and_then(|_| fs::remove_file(&probe)) {
        Ok(_) => RootCheck { exists: true, writable: true, error: None },
        Err(e) => RootCheck { exists: true, writable: false, error: Some(format!("Folder is read-only or locked: {e}")) },
    }
}

#[tauri::command]
pub fn ws_create_root<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, parent: String, name: String) -> Res<String> {
    let parent = normalize_abs(&parent)?;
    if name.is_empty() || name.contains(['/', '\\']) || name == ".." || name == "." || validate_rel(&name).is_err() {
        return Err("Invalid folder name.".into());
    }
    require_approved(&app, &st, &parent, "create your OJT workspace inside this folder")?;
    let full = parent.join(&name);
    fs::create_dir_all(&full).map_err(err)?;
    let canon = fs::canonicalize(&full).map_err(err)?;
    approve(&app, &st, &canon)?;
    Ok(canon.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn ws_ensure_dir<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, rel: String) -> Res<()> {
    let r = root_of(&app, &st, &root)?;
    fs::create_dir_all(safe_join(&r, &rel)?).map_err(err)
}

#[tauri::command]
pub fn ws_write<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, request: Request<'_>) -> Res<WriteResult> {
    let r = root_of(&app, &st, &header(&request, "root")?)?;
    let rel = header(&request, "rel")?;
    let overwrite = header(&request, "overwrite").map(|v| v == "true").unwrap_or(false);
    let bytes = body(&request)?;
    let full = safe_join(&r, &rel)?;
    write_atomic_abs(&full, bytes, overwrite)?;
    Ok(WriteResult { size: bytes.len() as u64, sha256: sha256_hex(bytes) })
}

#[tauri::command]
pub fn ws_read<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, rel: String) -> Res<Response> {
    let r = root_of(&app, &st, &root)?;
    Ok(Response::new(fs::read(safe_join(&r, &rel)?).map_err(err)?))
}

#[tauri::command]
pub fn ws_stat<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, rel: String) -> Res<Option<Stat>> {
    let r = root_of(&app, &st, &root)?;
    Ok(fs::metadata(safe_join(&r, &rel)?).ok().map(|m| Stat { size: m.len(), modified: modified(&m), is_dir: m.is_dir() }))
}

fn walk(root: &Path, dir: &Path, recursive: bool, out: &mut Vec<Entry>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') && name.ends_with(".tmp") {
            continue;
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue; // never follow links out of the workspace
        }
        let Ok(m) = e.metadata() else { continue };
        let full = e.path();
        let rel = full.strip_prefix(root).unwrap_or(&full).components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
        out.push(Entry { path: rel, is_dir: m.is_dir(), size: m.len(), modified: modified(&m) });
        if recursive && m.is_dir() {
            walk(root, &full, true, out);
        }
    }
}

#[tauri::command]
pub fn ws_list<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, rel: Option<String>, recursive: Option<bool>) -> Res<Vec<Entry>> {
    let r = root_of(&app, &st, &root)?;
    let rel = rel.unwrap_or_default();
    let base = if rel.is_empty() { r.clone() } else { safe_join(&r, &rel)? };
    let mut out = Vec::new();
    walk(&r, &base, recursive.unwrap_or(false), &mut out);
    Ok(out)
}

#[tauri::command]
pub fn ws_rename<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, from: String, to: String) -> Res<()> {
    let r = root_of(&app, &st, &root)?;
    let a = safe_join(&r, &from)?;
    let b = safe_join(&r, &to)?;
    if b.exists() {
        return Err(format!("Target already exists: {to}"));
    }
    if let Some(p) = b.parent() {
        fs::create_dir_all(p).map_err(err)?;
    }
    fs::rename(a, b).map_err(err)
}

#[tauri::command]
pub fn ws_sha256<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String, rel: String) -> Res<String> {
    let r = root_of(&app, &st, &root)?;
    Ok(sha256_hex(&fs::read(safe_join(&r, &rel)?).map_err(err)?))
}

#[tauri::command]
pub fn ws_cleanup_temp<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, root: String) -> Res<u32> {
    let r = root_of(&app, &st, &root)?;
    let mut n = 0;
    fn sweep(dir: &Path, n: &mut u32) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            let name = e.file_name().to_string_lossy().into_owned();
            if ft.is_dir() {
                sweep(&e.path(), n);
            } else if ft.is_file() && name.starts_with('.') && name.ends_with(".tmp") && fs::remove_file(e.path()).is_ok() {
                *n += 1;
            }
        }
    }
    sweep(&r, &mut n);
    Ok(n)
}

// ---------------------------------------------------------------- app data

fn valid_app_name(name: &str) -> Res<()> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')) || name.starts_with('.') {
        return Err("Invalid app data name.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn app_data_dir<R: Runtime>(app: AppHandle<R>) -> Res<String> {
    Ok(app.path().app_data_dir().map_err(err)?.to_string_lossy().into_owned())
}

/// Returns the file bytes, or an empty response when the file does not exist.
#[tauri::command]
pub fn app_data_read<R: Runtime>(app: AppHandle<R>, name: String) -> Res<Response> {
    valid_app_name(&name)?;
    let p = app.path().app_data_dir().map_err(err)?.join(name);
    Ok(Response::new(fs::read(p).unwrap_or_default()))
}

#[tauri::command]
pub fn app_data_write<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Res<()> {
    let name = header(&request, "name")?;
    valid_app_name(&name)?;
    if name == APPROVALS_FILE {
        return Err("Reserved file name.".into());
    }
    let p = app.path().app_data_dir().map_err(err)?.join(name);
    write_atomic_abs(&p, body(&request)?, true)
}

// ---------------------------------------------------------------- dialogs & opener

#[tauri::command]
pub async fn pick_folder<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, title: String) -> Res<Option<String>> {
    let picked = app.dialog().file().set_title(title).blocking_pick_folder();
    let Some(fp) = picked else { return Ok(None) };
    let p = fp.into_path().map_err(err)?;
    let canon = fs::canonicalize(&p).unwrap_or(p);
    approve(&app, &st, &canon)?;
    Ok(Some(canon.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn pick_file<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, title: String, extensions: Vec<String>) -> Res<Option<String>> {
    let exts: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let picked = app.dialog().file().set_title(title).add_filter("Backup", &exts).blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let p = fp.into_path().map_err(err)?;
    st.files.lock().map_err(err)?.insert(p.clone());
    Ok(Some(p.to_string_lossy().into_owned()))
}

/// Reads a file outside the workspace — only one the student picked in the native dialog.
#[tauri::command]
pub fn read_external_file(st: State<'_, Approvals>, path: String) -> Res<Response> {
    let p = PathBuf::from(&path);
    if !st.files.lock().map_err(err)?.contains(&p) {
        return Err("Only files chosen in the file dialog can be read.".into());
    }
    Ok(Response::new(fs::read(p).map_err(err)?))
}

fn approved_target<R: Runtime>(app: &AppHandle<R>, st: &Approvals, path: &str) -> Res<PathBuf> {
    let p = normalize_abs(path)?;
    if !is_approved(app, st, &p)? {
        return Err("Only files inside your workspace can be opened.".into());
    }
    Ok(p)
}

#[tauri::command]
pub fn open_path<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, path: String) -> Res<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = approved_target(&app, &st, &path)?;
    app.opener().open_path(p.to_string_lossy(), None::<&str>).map_err(err)
}

#[tauri::command]
pub fn reveal_path<R: Runtime>(app: AppHandle<R>, st: State<'_, Approvals>, path: String) -> Res<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = approved_target(&app, &st, &path)?;
    app.opener().reveal_item_in_dir(p).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_and_absolute_paths() {
        assert!(validate_rel("../x").is_err());
        assert!(validate_rel("a/../../x").is_err());
        assert!(validate_rel("/etc/passwd").is_err());
        assert!(validate_rel("C:/Windows").is_err());
        assert!(validate_rel("a\\..\\b").is_err());
        assert!(validate_rel("CON.txt").is_err());
        assert!(validate_rel("a/b?.txt").is_err());
        assert!(validate_rel("a\0b").is_err());
        assert_eq!(validate_rel("04_Weekly/Week_01/x_v001.pdf").unwrap().len(), 3);
    }

    #[test]
    fn safe_join_stays_inside_root() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        assert!(safe_join(root, "02_Daily_Records/2026/a.json").unwrap().starts_with(root));
        assert!(safe_join(root, "../outside").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn safe_join_blocks_symlink_escape() {
        let d = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), d.path().join("link")).unwrap();
        assert!(safe_join(d.path(), "link/secret.txt").is_err());
    }

    #[test]
    fn atomic_write_never_overwrites_by_default() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a_v001.txt");
        write_atomic_abs(&f, b"one", false).unwrap();
        assert!(write_atomic_abs(&f, b"two", false).is_err());
        assert_eq!(fs::read(&f).unwrap(), b"one");
        write_atomic_abs(&f, b"two", true).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"two");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1, "no temp files left behind");
    }
}
