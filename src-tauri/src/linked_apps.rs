use crate::{
    inventory::Package,
    tasks::{self, Task},
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY},
    RegKey,
};

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    pub id: String,
    pub name: String,
    pub task: Task,
}

#[derive(Debug, PartialEq, Eq)]
struct Entry {
    name: String,
    version: String,
    root: Option<PathBuf>,
    icon: Option<PathBuf>,
}

fn normalized(s: &str) -> Option<PathBuf> {
    let path = PathBuf::from(s.trim().trim_matches('"').to_lowercase());
    (path.is_absolute() && !s.contains("..") && !s.starts_with(r"\\")).then_some(path)
}

fn entries() -> Vec<Entry> {
    let mut found = Vec::new();
    for (hive, view) in [
        (HKEY_CURRENT_USER, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
    ] {
        let Ok(list) = RegKey::predef(hive).open_subkey_with_flags(
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ | view,
        ) else {
            continue;
        };
        for key in list.enum_keys().flatten() {
            let Ok(item) = list.open_subkey_with_flags(key, KEY_READ | view) else {
                continue;
            };
            let value = |key: &str| {
                item.get_value::<String, _>(key)
                    .unwrap_or_default()
                    .trim()
                    .to_lowercase()
            };
            let name = value("DisplayName");
            if name.is_empty() {
                continue;
            }
            let icon = value("DisplayIcon");
            let icon = icon
                .rsplit_once(',')
                .filter(|(_, n)| n.trim().parse::<i32>().is_ok())
                .map_or(icon.as_str(), |(path, _)| path);
            let entry = Entry {
                name,
                version: value("DisplayVersion"),
                root: normalized(&value("InstallLocation")),
                icon: normalized(icon).filter(|p| p.extension().is_some_and(|e| e == "exe")),
            };
            if !found.contains(&entry) {
                found.push(entry);
            }
        }
    }
    found
}

impl Entry {
    fn owns(&self, path: &Path) -> bool {
        self.icon.as_deref() == Some(path)
            || self.root.as_ref().is_some_and(|root| {
                root.components().count() >= 4
                    && path.starts_with(root)
                    && root.file_name().is_some_and(|part| {
                        let leaf = part.to_string_lossy();
                        leaf.len() >= 3
                            && self.name.contains(leaf.as_ref())
                            && !matches!(
                                leaf.as_ref(),
                                "common files"
                                    | "programs"
                                    | "windowsapps"
                                    | "local"
                                    | "roaming"
                                    | "appdata"
                            )
                    })
            })
    }
}

pub fn linked(targets: &[Package]) -> Result<Vec<Link>, String> {
    let entries = entries();
    let system = tasks::Snapshot::read()?;
    let mut links = Vec::new();
    for p in targets {
        let name = p.name.trim().to_lowercase();
        let mut candidates = entries.iter().filter(|e| {
            e.name == name && (e.version.is_empty() || e.version == p.version.to_lowercase())
        });
        let Some(entry) = candidates.next() else {
            continue;
        };
        if candidates.next().is_some() {
            continue;
        }
        let items = system.matching(|proc| {
            let Some(path) = proc.exe().and_then(Path::to_str).and_then(normalized) else {
                return false;
            };
            entry.owns(&path) && entries.iter().filter(|e| e.owns(&path)).count() == 1
        });
        links.extend(items.into_iter().map(|task| Link {
            id: p.id.clone(),
            name: p.name.clone(),
            task,
        }));
    }
    Ok(links)
}

pub fn stop_reviewed(targets: &[Package], reviewed: Vec<Link>) -> Result<(), String> {
    if reviewed.is_empty() {
        return Ok(());
    }
    if linked(targets)? != reviewed {
        return Err("Os processos associados mudaram. Revise a desinstalação novamente.".into());
    }
    tasks::end(
        &reviewed
            .into_iter()
            .map(|link| link.task)
            .collect::<Vec<_>>(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_paths_only_not_name_prefixes() {
        let mut entry = Entry {
            name: "editor".into(),
            version: "1".into(),
            root: normalized(r"C:\Program Files\Vendor\Editor"),
            icon: normalized(r#""C:\Apps\editor.exe""#),
        };
        let owns = |e: &Entry, s: &str| e.owns(&normalized(s).unwrap());
        assert!(owns(&entry, r"C:\Apps\Editor.exe"));
        assert!(owns(
            &entry,
            r"C:\Program Files\Vendor\Editor\sub\helper.exe"
        ));
        assert!(!owns(&entry, r"C:\Other\editor.exe"));
        assert!(!owns(
            &entry,
            r"C:\Program Files\Vendor\Editor Plus\helper.exe"
        ));
        entry.root = normalized(r"C:\Program Files");
        assert!(!owns(&entry, r"C:\Program Files\any.exe"));
    }
}
