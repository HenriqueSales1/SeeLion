use std::{
    cell::Cell,
    io::{Read, Write},
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    ptr::null_mut,
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::AppHandle;
use windows_sys::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{
        Input::KeyboardAndMouse::{
            keybd_event, GetAsyncKeyState, KEYEVENTF_KEYUP, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN,
            VK_SHIFT, VK_SPACE,
        },
        WindowsAndMessaging::{
            CallNextHookEx, GetMessageW, PeekMessageW, PostThreadMessageW, SetWindowsHookExW,
            UnhookWindowsHookEx, KBDLLHOOKSTRUCT, LLKHF_UP, MSG, PM_NOREMOVE, WH_KEYBOARD_LL,
            WM_APP, WM_QUIT,
        },
    },
};

const ERROR: &str = "Não foi possível substituir Win + Espaço. Escolha outro atalho.";
thread_local! {
    static CONSUMED: Cell<bool> = const { Cell::new(false) };
}

fn win_only() -> bool {
    let down = |key: u16| unsafe { GetAsyncKeyState(key.into()) < 0 };
    (down(VK_LWIN) || down(VK_RWIN)) && !down(VK_SHIFT) && !down(VK_CONTROL) && !down(VK_MENU)
}

unsafe extern "system" fn space(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == 0 {
        let event = &*(l as *const KBDLLHOOKSTRUCT);
        if event.vkCode == u32::from(VK_SPACE) {
            let release = event.flags & LLKHF_UP != 0;
            if CONSUMED.get() {
                if release {
                    CONSUMED.set(false);
                }
                return 1;
            }
            if !release && win_only() && PostThreadMessageW(GetCurrentThreadId(), WM_APP, 0, 0) != 0
            {
                CONSUMED.set(true);
                return 1;
            }
        }
    }
    CallNextHookEx(null_mut(), code, w, l)
}

pub fn worker() {
    let mut input = std::io::stdin();
    let mut output = std::io::stdout();
    let mut start = [0u8; 1];
    if input.read_exact(&mut start).is_err() || start != [1] {
        return;
    }
    unsafe {
        let mut msg = MSG::default();
        PeekMessageW(&mut msg, null_mut(), 0, 0, PM_NOREMOVE);
        let tid = GetCurrentThreadId();
        let handle =
            SetWindowsHookExW(WH_KEYBOARD_LL, Some(space), GetModuleHandleW(null_mut()), 0);
        if handle.is_null() {
            return;
        }
        thread::spawn(move || {
            let _ = input.read(&mut start);
            PostThreadMessageW(tid, WM_QUIT, 0, 0);
        });
        if output.write_all(b"R\n").is_ok() {
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                if msg.message == WM_APP {
                    // An unassigned key keeps the release of Win from opening Start.
                    keybd_event(0xe8, 0, 0, 0);
                    keybd_event(0xe8, 0, KEYEVENTF_KEYUP, 0);
                    if output.write_all(b"T\n").is_err() {
                        break;
                    }
                }
            }
        }
        UnhookWindowsHookEx(handle);
    }
}

pub(super) struct Override(Child);

impl Override {
    pub(super) fn start(app: AppHandle) -> Result<Self, &'static str> {
        let child = Command::new(std::env::current_exe().map_err(|_| ERROR)?)
            .arg("--win-space")
            .creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| ERROR)?;
        let mut guard = Self(child);
        let mut signal = guard.0.stdout.take().ok_or(ERROR)?;
        guard
            .0
            .stdin
            .as_mut()
            .ok_or(ERROR)?
            .write_all(&[1])
            .map_err(|_| ERROR)?;
        let (ready, started) = mpsc::sync_channel(1);
        thread::Builder::new()
            .name("Win+Space".into())
            .spawn(move || {
                let mut data = [0; 2];
                if signal.read_exact(&mut data).is_err()
                    || data != *b"R\n"
                    || ready.send(()).is_err()
                {
                    return;
                }
                while signal.read_exact(&mut data).is_ok() && data == *b"T\n" {
                    let target = app.clone();
                    let _ = app.run_on_main_thread(move || super::toggle(&target));
                }
            })
            .map_err(|_| ERROR)?;
        started
            .recv_timeout(Duration::from_secs(4))
            .map_err(|_| ERROR)?;
        Ok(guard)
    }
}

impl Drop for Override {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(1);
        while matches!(self.0.try_wait(), Ok(None)) {
            if Instant::now() >= deadline {
                let _ = self.0.kill();
                let _ = self.0.wait();
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
}
