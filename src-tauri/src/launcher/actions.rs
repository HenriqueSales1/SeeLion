use crate::sysutil;
use std::{os::windows::process::CommandExt, path::Path, process::Command};
use tauri::WebviewWindow;
use windows_sys::Win32::{
    System::Threading::{CREATE_NEW_CONSOLE, CREATE_NO_WINDOW},
    UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_YESNO},
};

const INDEX: &str = r#"
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$db=New-Object -ComObject ADODB.Connection
$db.ConnectionTimeout=3
$db.CommandTimeout=5
$db.Open('Provider=Search.CollatorDSO;Extended Properties="Application=Windows";')
try {
  $term=$env:SEELION_FILENAME.Replace("'","''")
  $sql="SELECT TOP 30 System.ItemPathDisplay FROM SystemIndex WHERE scope='file:' AND System.ItemType <> 'Directory' AND System.FileName LIKE '%$term%' ORDER BY System.DateModified DESC"
  $rs=$db.Execute($sql)
  $files=@(while (!$rs.EOF) { $rs.Fields.Item(0).Value; $rs.MoveNext() })
  ConvertTo-Json -Compress -InputObject $files
} finally { $db.Close() }
"#;

fn validate(value: &str) -> Result<(), &'static str> {
    if value.trim().is_empty()
        || value.chars().count() > 512
        || value.chars().any(|c| {
            c.is_control() || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return Err("Digite uma linha de até 512 caracteres.");
    }
    Ok(())
}

fn powershell() -> Result<Command, &'static str> {
    let path = sysutil::system_path(r"WindowsPowerShell\v1.0\powershell.exe")
        .map_err(|_| "PowerShell indisponível.")?;
    let mut cmd = Command::new(path);
    cmd.arg("-NoProfile");
    Ok(cmd)
}

fn local_file(path: &str) -> bool {
    path.as_bytes().get(1..3) == Some(b":\\")
        && path.as_bytes()[0].is_ascii_alphabetic()
        && !path[3..].contains([':', '"', '\0'])
}

fn indexed_files(term: &str) -> Result<Vec<String>, &'static str> {
    let error = "Índice do Windows indisponível.";
    let out = powershell()?
        .args(["-NonInteractive", "-Command", INDEX])
        .env("SEELION_FILENAME", term)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|_| error)?;
    if !out.status.success() {
        return Err(error);
    }
    let mut paths: Vec<String> = serde_json::from_slice(&out.stdout).map_err(|_| error)?;
    paths.retain(|path| local_file(path));
    Ok(paths)
}

#[tauri::command]
pub async fn search_files(
    window: WebviewWindow,
    term: String,
) -> Result<Vec<String>, &'static str> {
    if window.label() != "search" {
        return Err("Janela inválida.");
    }
    validate(&term)?;
    tauri::async_runtime::spawn_blocking(move || indexed_files(&term))
        .await
        .map_err(|_| "Busca interrompida.")?
}

fn google(term: &str) -> String {
    let mut url = tauri::Url::parse("https://www.google.com/search").unwrap();
    url.query_pairs_mut().append_pair("q", term);
    url.into()
}

fn require_standard_user(elevation: Option<bool>) -> Result<(), &'static str> {
    match elevation {
        Some(false) => Ok(()),
        Some(true) => Err("Abra o SeeLion sem privilégios de administrador."),
        None => Err("Não foi possível verificar as permissões. Comando bloqueado."),
    }
}

fn confirm(window: &WebviewWindow, command: &str) -> Result<bool, &'static str> {
    let owner = window.hwnd().map_err(|_| "Pesquisa indisponível.")?;
    let text: Vec<u16> = format!("Executar no Windows PowerShell?\n\n{command}\n\nExecute apenas comandos que você conhece.\0").encode_utf16().collect();
    let result = unsafe {
        MessageBoxW(
            owner.0 as _,
            text.as_ptr(),
            windows_sys::w!("SeeLion — Confirmar comando"),
            MB_ICONWARNING | MB_YESNO | MB_DEFBUTTON2,
        )
    };
    Ok(result == IDYES)
}

#[tauri::command]
pub async fn search_action(
    window: WebviewWindow,
    mode: String,
    value: String,
) -> Result<(), &'static str> {
    if window.label() != "search" {
        return Err("Janela inválida.");
    }
    validate(&value)?;
    let opened = match mode.as_str() {
        "google" => sysutil::open_url(&google(&value)),
        "explorer" => {
            let encoded: String = tauri::Url::parse("https://localhost/")
                .unwrap()
                .query_pairs_mut()
                .append_pair("query", &value)
                .finish()
                .query()
                .unwrap()
                .replace('+', "%20");
            sysutil::open_url(&format!("search-ms:{encoded}"))
        }
        "file" if local_file(&value) && Path::new(&value).is_file() => {
            let explorer =
                sysutil::system_path(r"..\explorer.exe").map_err(|_| "Explorador indisponível.")?;
            Command::new(explorer)
                .arg("/select,")
                .arg(&value)
                .spawn()
                .is_ok()
        }
        "file" => return Err("Arquivo indisponível. Pesquise novamente."),
        "powershell" => {
            require_standard_user(sysutil::elevation_status())?;
            if !confirm(&window, &value)? {
                return Ok(());
            }
            powershell()?
                .args(["-NoExit", "-Command", &value])
                .creation_flags(CREATE_NEW_CONSOLE)
                .spawn()
                .is_ok()
        }
        _ => return Err("Ação inválida."),
    };
    if !opened {
        return Err("O Windows não conseguiu abrir o resultado.");
    }
    let _ = window.destroy();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn query_is_data() {
        let term = "café & chá #1 + 2?";
        let url = tauri::Url::parse(&google(term)).unwrap();
        assert_eq!(url.query_pairs().count(), 1);
        assert_eq!(url.query_pairs().next().unwrap().1, term);
    }
    #[test]
    fn shell_requires_confirmed_standard_user() {
        assert!(require_standard_user(Some(false)).is_ok());
        assert!(require_standard_user(Some(true)).is_err());
        assert!(require_standard_user(None).is_err());
    }

    #[test]
    fn guards() {
        assert!(validate("Get-Date").is_ok());
        assert!(validate("a\nb").is_err());
        assert!(validate("a\u{202e}b").is_err());
        assert!(local_file(r"C:\Pasta de teste\ação.pdf"));
        assert!(!local_file(r"\\server\file"));
        assert!(!local_file("shell:AppsFolder"));
    }
}
