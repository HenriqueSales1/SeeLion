use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::PathBuf,
};
use sysinfo::{Pid, Process, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use windows_sys::Win32::{
    Foundation::{FILETIME, WAIT_OBJECT_0},
    System::Threading::{
        GetProcessTimes, IsProcessCritical, OpenProcess, TerminateProcess, WaitForSingleObject,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    },
};

const CHANGED: &str = "Os processos mudaram. Confira a lista novamente.";
const PROTECTED: &str = "Processo protegido, de outra conta ou sem permissão para encerrar.";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    pub pid: u32,
    pub name: String,
    pub path: PathBuf,
    created: String,
}

pub struct Snapshot {
    system: System,
    blocked: HashSet<Pid>,
    windows: PathBuf,
}

fn handle(pid: u32, end: bool) -> Result<(OwnedHandle, String), String> {
    let rights = PROCESS_QUERY_LIMITED_INFORMATION
        | PROCESS_SYNCHRONIZE
        | if end { PROCESS_TERMINATE } else { 0 };
    unsafe {
        let raw = OpenProcess(rights, 0, pid);
        if raw.is_null() {
            return Err(PROTECTED.into());
        }
        let h = OwnedHandle::from_raw_handle(raw);
        let mut critical = 0;
        if IsProcessCritical(raw, &mut critical) == 0 || critical != 0 {
            return Err(PROTECTED.into());
        }
        let mut start = FILETIME::default();
        let mut exit = FILETIME::default();
        let mut user = FILETIME::default();
        let mut kernel = FILETIME::default();
        if GetProcessTimes(raw, &mut start, &mut exit, &mut kernel, &mut user) == 0 {
            return Err(CHANGED.into());
        }
        let ticks = (u64::from(start.dwHighDateTime) << 32) | u64::from(start.dwLowDateTime);
        Ok((h, ticks.to_string()))
    }
}

impl Snapshot {
    pub fn read() -> Result<Self, String> {
        let mut system = System::new();
        let refresh = ProcessRefreshKind::nothing()
            .with_user(UpdateKind::Always)
            .with_exe(UpdateKind::Always);
        system.refresh_processes_specifics(ProcessesToUpdate::All, true, refresh);
        let me = Pid::from_u32(std::process::id());
        let user = system
            .process(me)
            .and_then(Process::user_id)
            .ok_or(PROTECTED)?;
        let mut blocked: HashSet<_> = system
            .processes()
            .values()
            .filter(|p| p.user_id() != Some(user))
            .map(Process::pid)
            .collect();
        blocked.extend(descendants(&system, me));
        let windows = crate::sysutil::system_path("")
            .map_err(|_| PROTECTED)?
            .parent()
            .ok_or(PROTECTED)?
            .to_owned();
        Ok(Self {
            system,
            blocked,
            windows,
        })
    }

    fn task(&self, pid: Pid) -> Result<Task, String> {
        let p = self.system.process(pid).ok_or(CHANGED)?;
        let path = p.exe().ok_or(PROTECTED)?;
        if self.blocked.contains(&pid)
            || !path.is_absolute()
            || path
                .ancestors()
                .any(|a| a.as_os_str().eq_ignore_ascii_case(self.windows.as_os_str()))
        {
            return Err(PROTECTED.into());
        }
        let (_, created) = handle(pid.as_u32(), false)?;
        Ok(Task {
            pid: pid.as_u32(),
            name: p.name().to_string_lossy().into_owned(),
            path: path.to_owned(),
            created,
        })
    }

    pub fn matching(&self, matches: impl Fn(&Process) -> bool) -> Vec<Task> {
        let mut items: Vec<_> = self
            .system
            .processes()
            .values()
            .filter(|p| matches(p))
            .filter_map(|p| self.task(p.pid()).ok())
            .collect();
        items.sort_by_key(|p| p.pid);
        items
    }

    fn plan(&self, root: &Task, tree: bool) -> Result<Vec<Task>, String> {
        let pid = Pid::from_u32(root.pid);
        if self.task(pid)? != *root {
            return Err(CHANGED.into());
        }
        if !tree {
            return Ok(vec![root.clone()]);
        }
        descendants(&self.system, pid)
            .into_iter()
            .map(|id| self.task(id))
            .collect()
    }
}

fn descendants(system: &System, root: Pid) -> Vec<Pid> {
    let mut ids = vec![root];
    let mut seen = HashSet::from([root]);
    let mut index = 0;
    while index < ids.len() {
        let parent = ids[index];
        index += 1;
        let Some(p) = system.process(parent) else {
            continue;
        };
        let mut children: Vec<_> = system
            .processes()
            .values()
            .filter(|c| {
                c.parent() == Some(parent)
                    && c.start_time() >= p.start_time()
                    && seen.insert(c.pid())
            })
            .map(Process::pid)
            .collect();
        children.sort();
        ids.extend(children);
    }
    ids
}

pub fn end(reviewed: &[Task], tree: bool) -> Result<(), String> {
    let handles = reviewed
        .iter()
        .map(|t| {
            let (h, stamp) = handle(t.pid, true)?;
            if stamp != t.created {
                return Err(CHANGED.to_owned());
            }
            Ok(h)
        })
        .collect::<Result<Vec<_>, String>>()?;
    let current = Snapshot::read()?;
    if tree {
        if current.plan(reviewed.first().ok_or(CHANGED)?, true)? != reviewed {
            return Err(CHANGED.into());
        }
    } else {
        for task in reviewed {
            if current.task(Pid::from_u32(task.pid))? != *task {
                return Err(CHANGED.into());
            }
        }
    }
    for (task, h) in reviewed.iter().zip(&handles).rev() {
        let raw = h.as_raw_handle();
        unsafe {
            if WaitForSingleObject(raw, 0) == WAIT_OBJECT_0 {
                continue;
            }
            if TerminateProcess(raw, 1) == 0 || WaitForSingleObject(raw, 2500) != WAIT_OBJECT_0 {
                return Err(format!("Não foi possível confirmar o encerramento de {} (PID {}). Confira os demais processos.",task.name,task.pid));
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn process_instances(name: String) -> Result<Vec<Task>, String> {
    let items = Snapshot::read()?.matching(|p| p.name().to_string_lossy() == name);
    if items.is_empty() {
        return Err("Nenhuma instância disponível. O processo saiu ou está protegido.".into());
    }
    Ok(items)
}

#[tauri::command]
pub async fn process_plan(root: Task, tree: bool) -> Result<Vec<Task>, String> {
    Snapshot::read()?.plan(&root, tree)
}

#[tauri::command]
pub async fn process_end(
    window: tauri::WebviewWindow,
    reviewed: Vec<Task>,
    tree: bool,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err(PROTECTED.into());
    }
    let root = reviewed.first().ok_or(CHANGED)?;
    if Snapshot::read()?.plan(root, tree)? != reviewed {
        return Err(CHANGED.into());
    }
    tauri::async_runtime::spawn_blocking(move || end(&reviewed, tree))
        .await
        .map_err(|_| "Não foi possível concluir a operação.".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_process_and_its_helpers_cannot_be_targeted() {
        let snapshot = Snapshot::read().unwrap();
        let me = Pid::from_u32(std::process::id());
        assert!(snapshot.blocked.contains(&me));
        assert!(snapshot.task(me).is_err());
    }
}
