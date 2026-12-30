#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app_icons;
mod cleanup;
#[allow(dead_code)]
mod collector;
#[allow(dead_code)]
mod disk;
mod elevation;
#[allow(dead_code)]
mod gpu;
#[cfg(feature = "distribution")]
mod install_profile;
mod inventory;
mod launcher;
mod linked_apps;
mod packages;
mod pdh;
mod performance;
mod preferences;
mod release_status;
mod releases;
mod shared;
#[allow(dead_code)]
mod sysutil;
mod tasks;

use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

#[derive(serde::Serialize)]
struct ProcessGroup {
    name: String,
    cpu: f32,
    memory: f64,
    count: usize,
}

#[tauri::command]
fn process_snapshot(
    active: bool,
    state: tauri::State<'_, shared::SharedState>,
) -> Vec<ProcessGroup> {
    let mut data = state.lock().unwrap_or_else(|e| e.into_inner());
    let collecting = shared::WANT_PROCESSES.swap(active, Ordering::Relaxed);
    if !active || !collecting {
        data.processes.clear();
        return Vec::new();
    }
    data.processes
        .iter()
        .map(|p| ProcessGroup {
            name: p.name.clone(),
            cpu: p.cpu,
            memory: p.mem_mb,
            count: p.count,
        })
        .collect()
}

#[cfg(feature = "distribution")]
const TITLE: &str = "SeeLion";
#[cfg(not(feature = "distribution"))]
const TITLE: &str = "SeeLion · Laboratório Tauri";
static OPENED: AtomicBool = AtomicBool::new(false);
static OPENING: AtomicBool = AtomicBool::new(false);

fn open_panel(handle: &AppHandle) {
    open_tab(handle, None);
}

fn open_tab(handle: &AppHandle, tab: Option<&'static str>) {
    if OPENING.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = handle.clone();
    std::thread::spawn(move || {
        let result = if let Some(panel) = app.get_webview_window("main") {
            if let Some(tab) = tab {
                let _ = panel.eval(format!("window.openSeeLionTab?.('{tab}')"));
            } else if !panel.is_visible().unwrap_or(true) {
                let _ = panel.eval("window.resetPanel?.()");
            }
            panel
                .unminimize()
                .and_then(|_| panel.show())
                .and_then(|_| panel.set_focus())
        } else {
            let measurement = std::env::var("SYSMON_LAB_WEBVIEW").unwrap_or_default();
            let page = if measurement == "vazio" {
                "vazio.html"
            } else {
                "index.html"
            };
            let mut builder = WebviewWindowBuilder::new(&app, "main", WebviewUrl::App(page.into()));
            if measurement == "estatico" {
                builder = builder.initialization_script("window.__SYSMON_AMOSTRA_UNICA__ = true;");
            } else if measurement == "sem-svg" {
                builder = builder.initialization_script("window.__SYSMON_SEM_SVG__ = true;");
            }
            if let Some(script) = preferences::initialization(!OPENED.load(Ordering::Acquire)) {
                builder = builder.initialization_script(script);
            }
            if let Some(tab) = tab {
                builder = builder.initialization_script(format!("window.__INITIAL_TAB__='{tab}';"));
            }
            let (mut width, mut height) = preferences::window_size();
            if let Ok(Some(monitor)) = app.primary_monitor() {
                let size = monitor
                    .work_area()
                    .size
                    .to_logical::<f64>(monitor.scale_factor());
                width = width.min(size.width.max(900.0));
                height = height.min(size.height.max(620.0));
            }
            builder
                .title(TITLE)
                .inner_size(width, height)
                .min_inner_size(900.0, 620.0)
                .zoom_hotkeys_enabled(true)
                .center()
                .build()
                .map(|_| ())
        };
        if result.is_ok() {
            OPENED.store(true, Ordering::Release);
        }
        if let Err(error) = result {
            if let Some(tray) = app.tray_by_id("lab") {
                let _ = tray.set_tooltip(Some(format!("Falha ao abrir o painel: {error}")));
            }
            eprintln!("Falha ao abrir o painel: {error}");
        }
        OPENING.store(false, Ordering::Release);
    });
}

#[tauri::command]
fn window_action(window: tauri::WebviewWindow, action: &str) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Janela inválida.".into());
    }
    match action {
        "xp" => window.set_decorations(false),
        "native" => window.set_decorations(true),
        "move" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => window.is_maximized().and_then(|maximized| {
            if maximized {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }),
        "close" => window.close(),
        "quit" => {
            packages::quit(window.app_handle());
            Ok(())
        }
        _ => return Err("Ação indisponível.".into()),
    }
    .map_err(|e| e.to_string())
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    if args.len() == 2 && args[1] == "--win-space" {
        launcher::win_space_worker();
        return;
    }
    #[cfg(feature = "distribution")]
    if args.len() == 2 && args[1] == "--reset-install-profile" {
        std::process::exit(i32::from(install_profile::reset().is_err()));
    }
    if args.get(1).is_some_and(|a| a == "--cleanup-system") {
        if let [_, _, pid] = args.as_slice() {
            if let Ok(parent) = pid.parse::<u32>() {
                let _ = cleanup::system_worker(parent);
            }
        }
        return;
    }
    #[cfg(feature = "distribution")]
    let _installer_lock =
        preferences::installer_mutex().expect("controle de instalação do SeeLion");
    let tray_only = args.iter().any(|a| a == "--tray");
    let keep = args.iter().any(|a| a == "--keep-panel");
    let quitting = args.iter().any(|a| a == "--quit");
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(launcher::Launcher::default())
        .manage(packages::Jobs::default())
        .manage(cleanup::Scan::default())
        .manage(release_status::Releases::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|a| a == "--quit") {
                packages::quit(app);
            } else if !args.iter().any(|a| a == "--tray") {
                open_panel(app);
            }
        }))
        .invoke_handler(tauri::generate_handler![
            window_action,
            preferences::save_preference,
            launcher::toggle_search,
            launcher::search_binding,
            launcher::bind_search,
            launcher::close_search,
            launcher::search_apps,
            launcher::actions::search_files,
            launcher::actions::search_action,
            launcher::search_icon,
            launcher::search_tab,
            launcher::launch_app,
            release_status::release_snapshot,
            release_status::release_check,
            release_status::release_open,
            release_status::profile_open,
            performance::performance_snapshot,
            process_snapshot,
            tasks::process_instances,
            tasks::process_plan,
            tasks::process_end,
            packages::packages_snapshot,
            packages::packages_refresh,
            packages::packages_apply,
            packages::packages_related,
            inventory::winget_version,
            cleanup::cleanup_snapshot,
            cleanup::cleanup_analyze,
            cleanup::cleanup_system,
            cleanup::cleanup_apply,
            cleanup::orphans::cleanup_orphan_snapshot,
            cleanup::orphans::cleanup_orphan_scan,
            cleanup::orphans::cleanup_orphan_move
        ])
        .setup(move |app| {
            if quitting {
                app.handle().exit(0);
                return Ok(());
            }
            app.state::<release_status::Releases>()
                .start(app.package_info().version.to_string());
            let open = MenuItem::with_id(
                app,
                "open",
                if cfg!(feature = "distribution") {
                    "Abrir SeeLion"
                } else {
                    "Abrir laboratório"
                },
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(
                app,
                "quit",
                if cfg!(feature = "distribution") {
                    "Sair do SeeLion"
                } else {
                    "Sair do laboratório"
                },
                true,
                None::<&str>,
            )?;
            launcher::setup(app.handle());
            let search = MenuItem::with_id(
                app,
                "search",
                "Pesquisar aplicativos e abas",
                true,
                None::<&str>,
            )?;
            let menu = Menu::with_items(app, &[&open, &search, &quit])?;
            let tray = TrayIconBuilder::with_id("lab")
                .icon(Image::from_bytes(include_bytes!(
                    "../../assets/icons/tray.png"
                ))?)
                .tooltip(TITLE)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => open_panel(app),
                    "search" => launcher::toggle(app),
                    "quit" => packages::quit(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if matches!(
                        e,
                        TrayIconEvent::DoubleClick {
                            button: MouseButton::Left,
                            ..
                        }
                    ) {
                        open_panel(tray.app_handle());
                    }
                })
                .build(app)?;
            let state = shared::SharedState::default();
            app.manage(state.clone());
            collector::spawn(state, Duration::from_secs(1), true, move |snap| {
                let _ = tray.set_tooltip(Some(format!(
                    "SeeLion · CPU {:.0}% · RAM {:.0}%",
                    snap.cpu, snap.ram_pct
                )));
            });
            if !tray_only {
                open_panel(app.handle());
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            if matches!(event, WindowEvent::CloseRequested { .. })
                && !window.is_maximized().unwrap_or(true)
                && !window.is_minimized().unwrap_or(true)
            {
                if let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) {
                    preferences::remember_size(size, scale);
                }
            }
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                shared::WANT_PROCESSES.store(false, Ordering::Relaxed);
            }
            if keep {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("inicialização do laboratório Tauri")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                launcher::shutdown(app);
            }
            if matches!(&event, tauri::RunEvent::ExitRequested { code: Some(_), .. }) {
                if let Some(window) = app.get_webview_window("main") {
                    if !window.is_maximized().unwrap_or(true)
                        && !window.is_minimized().unwrap_or(true)
                    {
                        if let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor())
                        {
                            preferences::remember_size(size, scale);
                        }
                    }
                }
            }
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
            }
        });
}
