use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

const REPOSITORY: &str = "HenriqueSales1/SeeLion";

pub fn releases_url() -> String {
    format!("https://github.com/{REPOSITORY}/releases/latest")
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResultKind {
    Current,
    Available(String),
    Unpublished,
    RepositoryUnavailable,
    Error,
}

pub fn fetch(current: &str) -> ResultKind {
    let script = r#"
        $ErrorActionPreference = 'Stop'
        $headers = @{ 'User-Agent' = 'SeeLion'; Accept = 'application/vnd.github+json' }
        $repo = $env:SEELION_RELEASE_API
        try {
            $release = Invoke-RestMethod -Uri "$repo/releases/latest" -TimeoutSec 10 -Headers $headers
            [Console]::WriteLine($release.tag_name)
            [Console]::WriteLine($release.name)
        } catch {
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) {
                try {
                    $null = Invoke-RestMethod -Uri $repo -TimeoutSec 5 -Headers $headers
                    exit 44
                } catch {
                    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) { exit 45 }
                }
            }
            exit 1
        }
    "#;
    let Ok(powershell) = crate::sysutil::system_path(r"WindowsPowerShell\v1.0\powershell.exe")
    else {
        return ResultKind::Error;
    };
    let Ok(output) = Command::new(powershell)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env(
            "SEELION_RELEASE_API",
            format!("https://api.github.com/repos/{REPOSITORY}"),
        )
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return ResultKind::Error;
    };
    result(
        output.status.code(),
        &String::from_utf8_lossy(&output.stdout),
        current,
    )
}

fn result(code: Option<i32>, response: &str, current: &str) -> ResultKind {
    match code {
        Some(0) => compare(response, current),
        Some(44) => ResultKind::Unpublished,
        Some(45) => ResultKind::RepositoryUnavailable,
        _ => ResultKind::Error,
    }
}

fn compare(release: &str, current: &str) -> ResultKind {
    match (release_version(release), version(current)) {
        (Some(latest), Some(current)) if latest > current => {
            let [major, minor, patch] = latest;
            ResultKind::Available(format!("v{major}.{minor}.{patch}"))
        }
        (Some(_), Some(_)) => ResultKind::Current,
        _ => ResultKind::Error,
    }
}

fn release_version(response: &str) -> Option<[u64; 3]> {
    let mut fields = response.lines().map(str::trim);
    version(fields.next()?).or_else(|| version(fields.next()?.strip_prefix("SeeLion ")?))
}

fn version(tag: &str) -> Option<[u64; 3]> {
    let mut parts = tag.trim_start_matches('v').split('.');
    let mut next = || {
        let part = parts.next()?;
        part.bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| part.parse().ok())
            .flatten()
    };
    let version = [next()?, next()?, next()?];
    parts.next().is_none().then_some(version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_release_against_installed_version() {
        assert_eq!(
            compare("v0.1.3\nSeeLion 0.1.3", "0.2.0"),
            ResultKind::Current
        );
        assert_eq!(
            compare("v0.2.1\nSeeLion", "0.2.0"),
            ResultKind::Available("v0.2.1".into())
        );
        assert_eq!(compare("invalid", "0.2.0"), ResultKind::Error);
    }

    #[test]
    fn only_offer_downloads_for_published_versions() {
        assert_eq!(result(Some(44), "", "0.2.0"), ResultKind::Unpublished);
        assert_eq!(
            result(Some(45), "", "0.2.0"),
            ResultKind::RepositoryUnavailable
        );
        assert_eq!(result(Some(1), "v1.0.0", "0.2.0"), ResultKind::Error);
        assert_eq!(
            result(Some(0), "v0.2.1", "0.2.0"),
            ResultKind::Available("v0.2.1".into())
        );
    }

    #[test]
    fn compares_numeric_release_tags() {
        assert!(version("v0.10.0").unwrap() > version("0.9.20").unwrap());
        assert_eq!(version("v0.1.0"), version("0.1.0"));
        assert_eq!(version("v0.1.0-beta"), None);
        assert_eq!(version("preview"), None);
        assert_eq!(
            release_version("seelion\r\nSeeLion 0.1.0\r\n"),
            Some([0, 1, 0])
        );
        assert_eq!(release_version("v0.2.0\nTítulo livre"), Some([0, 2, 0]));
        assert_eq!(release_version("seelion\nSeeLion preview"), None);
    }
}
