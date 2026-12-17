// Pas de console en release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod commands;
mod error;
mod gametune;
mod hardware;
mod library_log;
mod modpack;
mod monitor;
mod net;
mod scanner;
mod settings;
mod sys;
mod tweaks;
mod updates;

use commands::{ai as c_ai, library, optimizer, system, updates as c_updates};
use tauri::{
    AppHandle, Manager, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(monitor::SharedMonitor::default())
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "Ouvrir Horizon X", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("Horizon X")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Lancé avec Windows : démarre caché dans la zone de notification.
            if std::env::args().any(|a| a == "--minimized") {
                if let Some(w) = app.get_webview_window("main") {
                    w.hide()?;
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if settings::load().minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            library::scan_games,
            library::launch_game,
            library::open_game_folder,
            library::add_custom_game,
            library::remove_custom_game,
            library::game_size,
            library::open_url,
            optimizer::list_tweaks,
            optimizer::set_tweak,
            optimizer::list_actions,
            optimizer::run_action,
            optimizer::dns_providers,
            optimizer::dns_status,
            optimizer::dns_set,
            optimizer::dns_latencies,
            optimizer::net_adapter,
            optimizer::net_ping,
            optimizer::net_diagnose,
            optimizer::net_bufferbloat,
            optimizer::wifi_boost,
            optimizer::browser_list,
            optimizer::browser_set_policy,
            optimizer::browser_optimize_safe,
            optimizer::browser_trim_ram,
            optimizer::browser_clean_cache,
            optimizer::run_boost,
            system::system_specs,
            system::monitor_live,
            system::kill_process,
            system::is_elevated,
            system::relaunch_as_admin,
            system::get_settings,
            system::save_settings,
            system::secret_status,
            system::set_secret,
            c_ai::ai_providers,
            c_ai::ai_models,
            c_ai::ai_skills,
            c_ai::ai_ask,
            c_ai::ai_write_file,
            c_ai::ai_install_plan,
            c_ai::ai_install,
            c_ai::ai_cli_status,
            c_ai::ai_login,
            c_ai::ai_open_key_page,
            c_ai::ai_test,
            c_ai::ai_recommended_models,
            c_ai::ai_pull_suggestion,
            c_ai::ai_pull,
            c_ai::tune_parse,
            c_ai::tune_apply,
            c_ai::tune_can_undo,
            c_ai::tune_undo,
            c_ai::modpack_parse,
            c_ai::modpack_resolve,
            c_ai::modpack_check,
            c_ai::modpack_install,
            c_updates::updates_list,
            c_updates::updates_upgrade,
            c_updates::updates_open_store,
            c_updates::saves_scan,
            c_updates::saves_export,
            c_updates::saves_pick_folder,
            c_updates::saves_open_folder,
        ])
        .run(tauri::generate_context!())
        .expect("échec du démarrage de Horizon X");
}
