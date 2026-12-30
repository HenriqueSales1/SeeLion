use super::{Jobs, Package};
use serde::Serialize;
use std::{
    io::{self, Read},
    os::windows::io::AsRawHandle,
    process::{Child, ExitStatus},
    ptr::null_mut,
    thread,
    time::Duration,
};
use windows_sys::Win32::System::Pipes::PeekNamedPipe;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase", tag = "stage", content = "percent")]
pub(super) enum Stage {
    Queued,
    Running,
    Download(u8),
    Updating(u8),
    Installing,
    Permission,
    Verifying,
    Failed,
    Cancelled,
}

#[derive(Clone, Serialize)]
pub(super) struct Update {
    id: String,
    source: String,
    #[serde(flatten)]
    stage: Stage,
}
impl Update {
    pub(super) fn queued(p: &Package) -> Self {
        Self {
            id: p.id.clone(),
            source: p.source.clone(),
            stage: Stage::Queued,
        }
    }
}

impl Jobs {
    pub(super) fn stage(&self, index: usize, stage: Stage) {
        if let Some(update) = self.lock().updates.get_mut(index) {
            update.stage = stage;
        }
    }
}

fn size(number: &str, unit: &str) -> Option<f64> {
    let factor = match unit.to_ascii_lowercase().as_str() {
        "b" => 1.,
        "kb" | "kib" => 1024.,
        "mb" | "mib" => 1048576.,
        "gb" | "gib" => 1073741824.,
        _ => return None,
    };
    let value = number.replace(',', ".").parse::<f64>().ok()? * factor;
    (value.is_finite() && value >= 0.).then_some(value)
}

fn parse(line: &[u8]) -> Option<Stage> {
    let line = std::str::from_utf8(line).ok()?.trim();
    if line.is_empty() {
        return None;
    }
    if let Some((left, right)) = line.rsplit_once('/') {
        let mut lhs = left.split_whitespace().rev();
        let unit = lhs.next()?;
        let done = size(lhs.next()?, unit)?;
        let mut rhs = right.split_whitespace();
        let total = size(rhs.next()?, rhs.next()?)?;
        if total > 0. && done <= total {
            return Some(Stage::Download((done / total * 100.).floor() as u8));
        }
    }
    if let Some(prefix) = line.strip_suffix('%') {
        let token = prefix.split_whitespace().next_back()?;
        let percent = token.parse::<u8>().ok()?;
        if percent <= 100 && (prefix == token || prefix.contains('█') || prefix.contains('▒')) {
            return Some(Stage::Updating(percent));
        }
    }
    if line.starts_with("Starting package install")
        || line.starts_with("Iniciando a instalação")
        || line.starts_with("Iniciando instalação")
    {
        return Some(Stage::Installing);
    }
    None
}

#[derive(Default)]
struct Lines {
    current: Vec<u8>,
    escape: bool,
}
impl Lines {
    fn push(&mut self, bytes: &[u8]) -> Option<Stage> {
        let mut latest = None;
        for &b in bytes {
            match b {
                b'\n' | b'\r' => {
                    latest = parse(&self.current).or(latest);
                    self.current.clear();
                    self.escape = false;
                }
                27 => self.escape = true,
                _ if self.escape => self.escape = !b.is_ascii_alphabetic(),
                _ if self.current.len() < 4096 => self.current.push(b),
                _ => {}
            }
        }
        parse(&self.current).or(latest)
    }
}

pub(super) fn wait(mut child: Child, mut report: impl FnMut(Stage)) -> io::Result<ExitStatus> {
    let Some(mut pipe) = child.stdout.take() else {
        return child.wait();
    };
    let mut lines = Lines::default();
    let mut buffer = [0; 8192];
    loop {
        // Some installers inherit stdout. Finish with WinGet even if that pipe stays open.
        let mut available = 0;
        if unsafe {
            PeekNamedPipe(
                pipe.as_raw_handle(),
                null_mut(),
                0,
                null_mut(),
                &mut available,
                null_mut(),
            )
        } == 0
        {
            break;
        }
        if available > 0 {
            let limit = buffer.len().min(available as usize);
            let Ok(n) = pipe.read(&mut buffer[..limit]) else {
                break;
            };
            if n == 0 {
                break;
            }
            if let Some(stage) = lines.push(&buffer[..n]) {
                report(stage);
            }
        }
        if let Some(exit) = child.try_wait()? {
            return Ok(exit);
        }
        if available == 0 {
            thread::sleep(Duration::from_millis(100));
        }
    }
    drop(pipe);
    child.wait()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_winget_frames_without_assuming_install_percent() {
        let mut lines = Lines::default();
        assert_eq!(lines.push(b"\r  128 KB / 1 MB"), Some(Stage::Download(12)));
        let mut lines = Lines::default();
        assert_eq!(lines.push("  ███▒  1,5 MB ".as_bytes()), None);
        assert_eq!(lines.push(b"/ 3.00 MB\r"), Some(Stage::Download(50)));
        assert_eq!(parse(b"512 KB / 1 MB"), Some(Stage::Download(50)));
        assert_eq!(
            lines.push(b"\x1b[32m32%\x1b[0m\r"),
            Some(Stage::Updating(32))
        );
        assert_eq!(
            lines.push(b"Starting package install...\n"),
            Some(Stage::Installing)
        );
        for bad in [
            "101%",
            "1 MB / 0 MB",
            "100% secure",
            "foo 20%",
            "12 XB / 100 XB",
            "-2 MB / 1 MB",
            "",
        ] {
            assert_eq!(parse(bad.as_bytes()), None);
        }
    }
    #[test]
    fn reads_live_output_of_a_disposable_process() {
        use std::{
            os::windows::process::CommandExt,
            process::{Command, Stdio},
        };
        let child = Command::new(crate::sysutil::system_path("cmd.exe").unwrap())
            .args(["/D", "/C", "echo 1 MB / 4 MB"])
            .creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut last = None;
        assert!(wait(child, |stage| last = Some(stage)).unwrap().success());
        assert_eq!(last, Some(Stage::Download(25)));
    }

    #[test]
    fn status_isolated_by_package_even_with_same_id() {
        let jobs = Jobs::default();
        let a = Package {
            id: "same".into(),
            source: "winget".into(),
            ..Default::default()
        };
        let mut b = a.clone();
        b.source = "msstore".into();
        jobs.lock().updates = vec![Update::queued(&a), Update::queued(&b)];
        jobs.stage(1, Stage::Download(40));
        let snapshot = serde_json::to_value(&jobs.lock().updates).unwrap();
        assert_eq!(snapshot[0]["stage"], "queued");
        assert_eq!(snapshot[1]["source"], "msstore");
        assert_eq!(snapshot[1]["percent"], 40);
    }
}
