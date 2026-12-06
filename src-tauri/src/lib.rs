//! OJT AutoGen desktop shell (Tauri 2).
//!
//! The React UI owns the business logic; this layer provides narrowly scoped,
//! validated OS access: workspace files, app data, native dialogs, the OS
//! credential store, SMTP, notifications, autostart, and a tray icon so
//! reminders keep firing while the window is closed (close-to-tray).

mod secure;
mod workspace;

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};

static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::SeqCst);
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .manage(workspace::Approvals::default())
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open OJT AutoGen", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit (reminders stop)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("OJT AutoGen — reminders active")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            if std::env::args().any(|a| a == "--minimized") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if CLOSE_TO_TRAY.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            workspace::app_data_dir,
            workspace::app_data_read,
            workspace::app_data_write,
            workspace::ws_check,
            workspace::ws_create_root,
            workspace::ws_ensure_dir,
            workspace::ws_write,
            workspace::ws_read,
            workspace::ws_stat,
            workspace::ws_list,
            workspace::ws_rename,
            workspace::ws_sha256,
            workspace::ws_cleanup_temp,
            workspace::pick_folder,
            workspace::pick_file,
            workspace::read_external_file,
            workspace::open_path,
            workspace::reveal_path,
            secure::secret_available,
            secure::secret_set,
            secure::secret_get,
            secure::secret_delete,
            secure::email_send,
        ])
        .run(tauri::generate_context!())
        .expect("error while running OJT AutoGen");
}
