use serde::{Deserialize, Serialize};
use std::{
    fs,
    os::windows::process::CommandExt,
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use windows_sys::Win32::{
    System::Threading::CREATE_NO_WINDOW,
    UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow},
};

pub mod actions;
mod win_space;
pub use win_space::worker as win_space_worker;

const WIN_KEY: &str = "Super+Space";
const PREFIX: &str = "win-space\n";
const CONFLICT: &str = "Atalho em uso ou indisponível no Windows. Escolha outra combinação.";
const WIN_SPACE: &str =
    "Para usar Win + Espaço, marque a opção de substituir a troca de idioma e salve.";
static OPENING: AtomicBool = AtomicBool::new(false);
static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

#[derive(Default)]
pub struct Launcher {
    binding: Mutex<Registration>,
    icons: Mutex<crate::app_icons::Cache>,
    catalog: Mutex<Option<(Instant, Vec<Entry>)>>,
}

#[derive(Clone, Default, Serialize)]
pub struct Binding {
    key: String,
    active: bool,
    #[serde(rename = "replaceWindows")]
    replace_windows: bool,
    previous: String,
}

#[derive(Default)]
struct Registration {
    binding: Binding,
    hook: Option<win_space::Override>,
}

impl Registration {
    fn activate(&mut self, app: &AppHandle) -> Result<(), &'static str> {
        let b = &mut self.binding;
        if b.key.is_empty() {
            return Ok(());
        }
        if let Err(error) = register(app, &b.key) {
            if !b.replace_windows || b.key != WIN_KEY {
                return Err(error);
            }
            self.hook = Some(win_space::Override::start(app.clone())?);
        }
        b.active = true;
        Ok(())
    }

    fn release(&mut self, app: &AppHandle) -> Result<(), &'static str> {
        if self.binding.active && self.hook.take().is_none() {
            app.global_shortcut()
                .unregister(self.binding.key.as_str())
                .map_err(|_| "Não foi possível liberar o atalho anterior.")?;
        }
        self.binding.active = false;
        Ok(())
    }
}

impl Binding {
    fn decode(value: &str) -> Self {
        let previous = value.strip_prefix(PREFIX);
        let key = previous.unwrap_or(value);
        if !key.is_empty() && parse(key).is_err() {
            return Self::default();
        }
        if previous.is_some() {
            return Self {
                key: WIN_KEY.into(),
                replace_windows: true,
                previous: key.into(),
                ..Self::default()
            };
        }
        Self {
            key: key.into(),
            ..Self::default()
        }
    }

    fn encode(&self) -> String {
        if self.replace_windows {
            format!("{PREFIX}{}", self.previous)
        } else {
            self.key.clone()
        }
    }
}

fn parse(key: &str) -> Result<Shortcut, &'static str> {
    if key.trim() != key || key.len() > 64 || key.chars().any(char::is_control) {
        return Err("Combinação inválida.");
    }
    let mut parts = key.split('+');
    let button = parts.next_back().ok_or("Tecla ausente.")?;
    let mut mods = std::collections::HashSet::new();
    for item in parts {
        if !matches!(item, "Ctrl" | "Alt" | "Shift" | "Super") || !mods.insert(item) {
            return Err("Modificadores inválidos.");
        }
    }
    let function = button
        .strip_prefix('F')
        .and_then(|n| n.parse::<u8>().ok())
        .is_some_and(|n| (1..=24).contains(&n));
    if !function && !mods.iter().any(|m| matches!(*m, "Ctrl" | "Alt" | "Super")) {
        return Err("Inclua Ctrl, Alt ou Win na combinação.");
    }
    if button == "Escape"
        || button == "Tab"
        || (button == "Delete" && mods.contains("Ctrl") && mods.contains("Alt"))
        || (button == "F4" && mods.contains("Alt"))
    {
        return Err("Combinação reservada. Escolha outra.");
    }
    key.parse().map_err(|_| "Atalho inválido.")
}

fn register(app: &AppHandle, key: &str) -> Result<(), &'static str> {
    app.global_shortcut()
        .on_shortcut(parse(key)?, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                toggle(app);
            }
        })
        .map_err(|_| if key == WIN_KEY { WIN_SPACE } else { CONFLICT })
}

pub fn setup(app: &AppHandle) {
    let value = app
        .path()
        .app_config_dir()
        .ok()
        .and_then(|dir| fs::read_to_string(dir.join("shortcut.txt")).ok())
        .unwrap_or_default();
    let mut registration = app.state::<Launcher>().inner().binding.lock().unwrap();
    registration.binding = Binding::decode(&value);
    let _ = registration.activate(app);
}

pub fn shutdown(app: &AppHandle) {
    let state = app.state::<Launcher>();
    let mut guard = state.binding.lock().unwrap();
    drop(guard.hook.take());
}

#[tauri::command]
pub fn search_binding(state: tauri::State<Launcher>) -> Binding {
    state.binding.lock().unwrap().binding.clone()
}

#[tauri::command]
pub fn bind_search(
    app: AppHandle,
    key: String,
    replace_windows: Option<bool>,
) -> Result<Binding, &'static str> {
    let replace_windows = replace_windows.unwrap_or(false);
    if replace_windows && key != WIN_KEY {
        return Err("A substituição só está disponível para Win + Espaço.");
    }
    let state = app.state::<Launcher>();
    let mut old = state.binding.lock().unwrap();
    let current = &old.binding;
    if current.active && current.key == key && current.replace_windows == replace_windows {
        return Ok(current.clone());
    }
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|_| "Pasta de configurações indisponível.")?;
    let file = dir.join("shortcut.txt");
    let temp = dir.join("shortcut.tmp");
    let previous = if replace_windows && current.key != WIN_KEY {
        current.key.clone()
    } else {
        String::new()
    };
    let mut next = Registration {
        binding: Binding {
            key,
            replace_windows,
            previous,
            active: false,
        },
        hook: None,
    };
    next.activate(&app)?;
    if fs::create_dir_all(&dir)
        .and_then(|_| fs::write(&temp, next.binding.encode()))
        .and_then(|_| fs::rename(&temp, &file))
        .is_err()
    {
        let _ = next.release(&app);
        let _ = fs::remove_file(temp);
        return Err("Não foi possível salvar o atalho.");
    }
    if let Err(reason) = old.release(&app) {
        let _ = next.release(&app);
        let _ = fs::write(file, old.binding.encode());
        return Err(reason);
    }
    *old = next;
    Ok(old.binding.clone())
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "PascalCase")]
pub struct Entry {
    name: String,
    #[serde(rename = "AppID")]
    id: String,
}

fn installed() -> Result<Vec<Entry>, &'static str> {
    let exe = crate::sysutil::system_path(r"WindowsPowerShell\v1.0\powershell.exe")
        .map_err(|_| "PowerShell indisponível.")?;
    let script = r#"$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)"#;
    let out = Command::new(exe)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|_| "Não foi possível consultar o menu Iniciar.")?;
    if !out.status.success() {
        return Err("O menu Iniciar não respondeu.");
    }
    let mut entries: Vec<Entry> =
        serde_json::from_slice(&out.stdout).map_err(|_| "Não foi possível ler os aplicativos.")?;
    entries.retain(|e| {
        !e.name.trim().is_empty() && !e.id.is_empty() && !e.id.contains(['\0', '\n', '\r'])
    });
    Ok(entries)
}

#[tauri::command]
pub async fn search_apps(app: AppHandle) -> Result<Vec<Entry>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Launcher>();
        let mut cache = state.catalog.lock().unwrap();
        if let Some((time, entries)) = cache.as_ref() {
            if time.elapsed() < Duration::from_secs(120) {
                return Ok(entries.clone());
            }
        }
        let entries = installed()?;
        *cache = Some((Instant::now(), entries.clone()));
        Ok(entries)
    })
    .await
    .map_err(|_| "Falha ao consultar os aplicativos.")?
}

#[tauri::command]
pub async fn search_icon(window: WebviewWindow, id: String) -> Option<String> {
    if window.label() != "search" {
        return None;
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Launcher>();
        let valid = state
            .catalog
            .lock()
            .ok()?
            .as_ref()?
            .1
            .iter()
            .any(|item| item.id == id);
        if !valid {
            return None;
        }
        let mut cache = state.icons.lock().ok()?;
        cache.get(&id, crate::app_icons::extract)
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub fn launch_app(window: WebviewWindow, id: String) -> Result<(), &'static str> {
    if window.label() != "search" {
        return Err("Abra a pesquisa do SeeLion.");
    }
    let state = window.state::<Launcher>();
    let valid = state
        .catalog
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|(_, entries)| entries.iter().any(|e| e.id == id));
    if !valid {
        return Err("Aplicativo indisponível. Reabra a pesquisa.");
    }
    if !crate::sysutil::open_url(&format!(r"shell:AppsFolder\{id}")) {
        return Err("O Windows não conseguiu abrir o aplicativo.");
    }
    let _ = window.destroy();
    Ok(())
}

#[tauri::command]
pub fn search_tab(window: WebviewWindow, tab: String) -> Result<(), &'static str> {
    if window.label() != "search" {
        return Err("Janela inválida.");
    }
    let target = match tab.as_str() {
        "performance" => "performance",
        "processes" => "processes",
        "packages" => "packages",
        "cleanup" => "cleanup",
        "settings" => "settings",
        _ => return Err("Aba inválida."),
    };
    let _ = window.destroy();
    crate::open_tab(window.app_handle(), Some(target));
    Ok(())
}

fn dismiss(window: &WebviewWindow) {
    let previous = PREVIOUS.swap(0, Ordering::Relaxed);
    if previous != 0 {
        unsafe {
            SetForegroundWindow(previous as _);
        }
    }
    let _ = window.destroy();
}

#[tauri::command]
pub fn close_search(window: WebviewWindow, restore: Option<bool>) {
    if window.label() == "search" {
        if restore == Some(false) {
            let _ = window.destroy();
        } else {
            dismiss(&window);
        }
    }
}

#[tauri::command]
pub fn toggle_search(app: AppHandle) {
    toggle(&app);
}

pub fn toggle(app: &AppHandle) {
    if OPENING.swap(true, Ordering::AcqRel) {
        return;
    }
    if let Some(window) = app.get_webview_window("search") {
        dismiss(&window);
        OPENING.store(false, Ordering::Release);
        return;
    }
    PREVIOUS.store(unsafe { GetForegroundWindow() } as isize, Ordering::Relaxed);
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(err) = create(&app) {
            eprintln!("Falha ao abrir pesquisa: {err}");
            if let Some(tray) = app.tray_by_id("lab") {
                let _ = tray.set_tooltip(Some("Falha ao abrir a pesquisa."));
            }
        }
        OPENING.store(false, Ordering::Release);
    });
}

fn create(app: &AppHandle) -> tauri::Result<()> {
    let mut builder =
        WebviewWindowBuilder::new(app, "search", WebviewUrl::App("search.html".into()))
            .title("Pesquisa do SeeLion")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .inner_size(650., 452.)
            .center();
    if let Some(script) = crate::preferences::initialization(false) {
        builder = builder.initialization_script(script);
    }
    let window = builder.build()?;
    if let Ok(Some(monitor)) = app
        .cursor_position()
        .and_then(|p| app.monitor_from_point(p.x, p.y))
    {
        let area = monitor.work_area();
        let size = window.outer_size()?;
        let x = area.position.x + area.size.width.saturating_sub(size.width) as i32 / 2;
        let y = area.position.y + area.size.height.saturating_sub(size.height) as i32 / 3;
        window.set_position(tauri::PhysicalPosition::new(x, y))?;
    }
    window.show()?;
    window.set_focus()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn override_requires_explicit_marker_and_keeps_previous_binding() {
        for key in ["", "Ctrl+Alt+Space", "Super+Space"] {
            let b = Binding::decode(key);
            assert!(!b.replace_windows);
            assert_eq!(b.encode(), key);
        }
        let value = "win-space\nCtrl+Alt+Space";
        let b = Binding::decode(value);
        assert!(b.replace_windows);
        assert_eq!(b.key, WIN_KEY);
        assert_eq!(b.previous, "Ctrl+Alt+Space");
        assert_eq!(b.encode(), value);
        assert!(!Binding::decode("win-space\nbad").replace_windows);
    }

    #[test]
    fn accepts_supported_shortcuts_only() {
        for key in [
            "Ctrl+Alt+Space",
            "F8",
            "Super+Space",
            "Super+Shift+P",
            "Shift+Super+Y",
            "Ctrl+Super+Y",
            "Ctrl+ArrowDown",
            "Alt+Space",
            "Ctrl+Shift+F",
            "Ctrl+Alt+Shift+9",
        ] {
            assert!(parse(key).is_ok());
        }
        for key in [
            "",
            "K",
            "Space",
            "Ctrl+",
            "Ctrl+Alt+Delete",
            "Alt+F4",
            "Shift+A",
            "Ctrl+Ctrl+M",
            "Ctrl+X\n",
        ] {
            assert!(parse(key).is_err());
        }
    }
}
