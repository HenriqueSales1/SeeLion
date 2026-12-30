use std::fs;
use std::path::PathBuf;

fn path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("SeeLion").join("settings.ini"))
}

pub fn load(key: &str) -> Option<String> {
    let text = fs::read_to_string(path()?).ok()?;
    text.lines()
        .filter_map(|l| l.split_once('='))
        .find(|(k, _)| k.trim() == key)
        .map(|(_, v)| v.trim().to_string())
}

pub fn load_theme() -> Option<String> {
    load("theme")
}

fn update_ini(existing: &str, key: &str, value: &str) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut replaced = false;
    for line in existing.lines() {
        if let Some((k, _)) = line.split_once('=') {
            if k.trim() == key {
                lines.push(format!("{key}={value}"));
                replaced = true;
                continue;
            }
        }
        lines.push(line.to_string());
    }
    if !replaced {
        lines.push(format!("{key}={value}"));
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

fn write_setting(path: &std::path::Path, key: &str, value: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let existing = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(err) => return Err(err),
    };
    let tmp = path.with_extension("ini.tmp");
    fs::write(&tmp, update_ini(&existing, key, value))?;
    fs::rename(tmp, path)
}

pub fn save(key: &str, value: &str) -> std::io::Result<()> {
    let path =
        path().ok_or_else(|| std::io::Error::other("Pasta de preferências indisponível."))?;
    write_setting(&path, key, value)
}

fn parse_size(v: &str) -> Option<(f32, f32)> {
    let (w, h) = v.split_once(',')?;
    let (w, h): (f32, f32) = (w.trim().parse().ok()?, h.trim().parse().ok()?);
    ((200.0..=10_000.0).contains(&w) && (200.0..=10_000.0).contains(&h)).then_some((w, h))
}

pub fn load_window_size() -> Option<(f32, f32)> {
    parse_size(&load("window")?)
}

pub fn save_window_size(w: f32, h: f32) {
    let _ = save("window", &format!("{w:.0},{h:.0}"));
}

#[cfg(test)]
mod tests {
    use super::{parse_size, update_ini};

    #[test]
    fn failed_save_preserves_unreadable_preferences() {
        let dir = std::env::temp_dir().join(format!("seelion-ini-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.ini");
        super::write_setting(&path, "theme", "claro").unwrap();
        super::write_setting(&path, "theme", "escuro").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "theme=escuro\n");
        std::fs::write(&path, [0xff]).unwrap();
        assert!(super::write_setting(&path, "theme", "claro").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), [0xff]);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn preserves_other_keys_when_saving() {
        let updated = update_ini("foo=bar\ntheme=escuro\n", "theme", "claro");
        assert_eq!(updated, "foo=bar\ntheme=claro\n");
        let appended = update_ini("foo=bar\n", "theme", "sistema");
        assert_eq!(appended, "foo=bar\ntheme=sistema\n");
    }

    #[test]
    fn parses_window_size() {
        assert_eq!(parse_size("1120,760"), Some((1120.0, 760.0)));
        assert_eq!(parse_size(" 900 , 640 "), Some((900.0, 640.0)));
        assert_eq!(parse_size("0,0"), None);
        assert_eq!(parse_size("abc"), None);
        assert_eq!(parse_size("99999,700"), None);
    }
}
