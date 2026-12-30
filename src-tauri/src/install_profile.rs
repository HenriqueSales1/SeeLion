use std::{fs, io, os::windows::fs::MetadataExt, path::Path};
use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
use windows_sys::Win32::UI::Shell::{FOLDERID_LocalAppData, FOLDERID_RoamingAppData};

const ID: &str = "com.henriquesales.seelion";

pub fn reset() -> io::Result<()> {
    clear(
        &crate::sysutil::known_folder(&FOLDERID_RoamingAppData)?,
        &crate::sysutil::known_folder(&FOLDERID_LocalAppData)?,
    )
}

fn clear(roaming: &Path, local: &Path) -> io::Result<()> {
    let folders = [roaming.join("SeeLion"), roaming.join(ID), local.join(ID)];
    for path in &folders {
        match fs::symlink_metadata(path) {
            Ok(m) if m.is_dir() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0 => (),
            Ok(_) => return Err(io::ErrorKind::InvalidInput.into()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => (),
            Err(err) => return Err(err),
        }
    }
    for path in folders {
        if let Err(err) = fs::remove_dir_all(path) {
            if err.kind() != io::ErrorKind::NotFound {
                return Err(err);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reset_only_distribution_profile_and_refuse_redirects() {
        let root = std::env::temp_dir().join(format!("SeeLionReset-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let roaming = root.join("roaming");
        let local = root.join("local");
        for file in [
            roaming.join("SeeLion/settings.ini"),
            roaming.join(ID).join("shortcut.txt"),
            local.join(ID).join("EBWebView/cache"),
            local.join(format!("{ID}.lab/keep")),
            roaming.join("Sysmon/settings.ini"),
        ] {
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, b"test").unwrap();
        }
        let redirect = local.join(ID);
        fs::rename(&redirect, local.join("backup")).unwrap();
        junction::create(roaming.join("Sysmon"), &redirect).unwrap();
        assert!(clear(&roaming, &local).is_err());
        assert!(roaming.join("SeeLion/settings.ini").exists());
        junction::delete(&redirect).unwrap();
        fs::rename(local.join("backup"), &redirect).unwrap();
        clear(&roaming, &local).unwrap();
        clear(&roaming, &local).unwrap();
        assert!(!roaming.join("SeeLion").exists());
        assert!(!roaming.join(ID).exists());
        assert!(!local.join(ID).exists());
        assert!(local.join(format!("{ID}.lab/keep")).exists());
        assert!(roaming.join("Sysmon/settings.ini").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
