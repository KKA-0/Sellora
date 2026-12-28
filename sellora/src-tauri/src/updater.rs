use futures_util::StreamExt;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter, Manager};

const GITHUB_RELEASES_URL: &str =
    "https://api.github.com/repos/KKA-0/Sellora/releases?per_page=10";

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    draft: Option<bool>,
    prerelease: Option<bool>,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub update_available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub download_url: Option<String>,
    pub platform: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percentage: u8,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub launched: bool,
    pub file_path: String,
    pub action: String,
    pub message: String,
}

fn parse_version(raw: &str) -> Result<Version, String> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    Version::parse(trimmed).map_err(|e| format!("Invalid version '{raw}': {e}"))
}

fn select_platform_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;

    let matches_arch = |name_lower: &str| -> bool {
        match arch {
            "aarch64" => name_lower.contains("aarch64") || name_lower.contains("arm64"),
            "x86_64" => {
                name_lower.contains("x86_64")
                    || name_lower.contains("x64")
                    || name_lower.contains("amd64")
            }
            _ => true,
        }
    };

    match os {
        "macos" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_lowercase();
                n.ends_with(".dmg") && matches_arch(&n)
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_lowercase();
                    n.ends_with(".dmg")
                        && !n.contains("aarch64")
                        && !n.contains("arm64")
                        && !n.contains("x86_64")
                        && !n.contains("x64")
                })
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_lowercase();
                    n.ends_with(".app.tar.gz") && matches_arch(&n)
                })
            }),
        "windows" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_lowercase();
                n.ends_with("-setup.exe") && matches_arch(&n)
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_lowercase().ends_with(".exe"))
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_lowercase().ends_with(".msi"))
            }),
        "linux" => assets
            .iter()
            .find(|a| {
                let n = a.name.to_lowercase();
                n.ends_with(".appimage") && matches_arch(&n)
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_lowercase().ends_with(".appimage"))
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_lowercase().ends_with(".deb"))
            }),
        _ => None,
    }
}

fn unique_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Sellora-Update");
    let ext = path.extension().and_then(|e| e.to_str());

    for idx in 1..1000 {
        let numbered = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
            _ => format!("{stem} ({idx})"),
        };
        let next = dir.join(numbered);
        if !next.exists() {
            return next;
        }
    }

    candidate
}

fn is_trusted_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/KKA-0/Sellora/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

fn pick_best_release(releases: &[GitHubRelease]) -> Option<(&GitHubRelease, Version, &GitHubAsset)> {
    let mut best: Option<(&GitHubRelease, Version, &GitHubAsset)> = None;

    for release in releases {
        if release.draft.unwrap_or(false) || release.prerelease.unwrap_or(false) {
            continue;
        }
        let Ok(ver) = parse_version(&release.tag_name) else {
            continue;
        };
        let Some(asset) = select_platform_asset(&release.assets) else {
            continue;
        };

        let is_newer = match &best {
            Some((_, best_ver, _)) => ver > *best_ver,
            None => true,
        };
        if is_newer {
            best = Some((release, ver, asset));
        }
    }

    best
}

#[tauri::command]
pub fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_ver_str = app.package_info().version.to_string();
    let current_ver = parse_version(&current_ver_str)?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let response = client
        .get(GITHUB_RELEASES_URL)
        .header("User-Agent", format!("Sellora-Updater/{current_ver_str}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;

    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err("No published releases found on GitHub yet.".to_string());
    }

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("GitHub API error ({status}): {text}"));
    }

    let releases: Vec<GitHubRelease> = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub releases response: {e}"))?;

    let Some((release, latest_ver, selected_asset)) = pick_best_release(&releases) else {
        return Ok(UpdateCheckResult {
            update_available: false,
            current_version: current_ver_str.clone(),
            latest_version: current_ver_str,
            release_name: String::new(),
            release_notes: String::new(),
            release_url: "https://github.com/KKA-0/Sellora/releases".to_string(),
            published_at: None,
            asset_name: None,
            asset_size: None,
            download_url: None,
            platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
        });
    };

    let update_available = latest_ver > current_ver;

    Ok(UpdateCheckResult {
        update_available,
        current_version: current_ver_str,
        latest_version: latest_ver.to_string(),
        release_name: release
            .name
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.clone().unwrap_or_default(),
        release_url: release.html_url.clone(),
        published_at: release.published_at.clone(),
        asset_name: Some(selected_asset.name.clone()),
        asset_size: Some(selected_asset.size),
        download_url: Some(selected_asset.browser_download_url.clone()),
        platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
    })
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<InstallResult, String> {
    if !is_trusted_download_url(&download_url) {
        return Err("Blocked untrusted download URL.".to_string());
    }

    let safe_name = Path::new(&asset_name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| "Invalid update filename.".to_string())?;

    let downloads_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().temp_dir())
        .map_err(|e| format!("Could not resolve Downloads folder: {e}"))?;

    std::fs::create_dir_all(&downloads_dir)
        .map_err(|e| format!("Failed to prepare Downloads folder: {e}"))?;

    let target_path = unique_path(&downloads_dir, safe_name);
    let part_path = downloads_dir.join(format!("{safe_name}.part"));

    let current_ver = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))?;

    let response = client
        .get(&download_url)
        .header("User-Agent", format!("Sellora-Updater/{current_ver}"))
        .send()
        .await
        .map_err(|e| format!("Failed to start download: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Download failed with HTTP {}", response.status()));
    }

    let total = response.content_length();
    let mut file =
        File::create(&part_path).map_err(|e| format!("Failed to create update file: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 0;
    let mut stream = response.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| {
            let _ = std::fs::remove_file(&part_path);
            format!("Download interrupted: {e}")
        })?;

        file.write_all(&chunk).map_err(|e| {
            let _ = std::fs::remove_file(&part_path);
            format!("Failed to write update file: {e}")
        })?;

        downloaded += chunk.len() as u64;
        let pct = match total {
            Some(t) if t > 0 => ((downloaded.saturating_mul(100)) / t).min(100) as u8,
            _ => 0,
        };

        if pct != last_pct || total.is_none() {
            last_pct = pct;
            let _ = app.emit(
                "update-download-progress",
                UpdateDownloadProgress {
                    downloaded,
                    total,
                    percentage: pct,
                },
            );
        }
    }

    file.flush()
        .map_err(|e| format!("Failed to flush update file: {e}"))?;
    drop(file);

    std::fs::rename(&part_path, &target_path)
        .map_err(|e| format!("Failed to finalize downloaded installer: {e}"))?;

    let _ = app.emit(
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded,
            total: Some(downloaded),
            percentage: 100,
        },
    );

    let target_str = target_path.to_string_lossy().to_string();
    let lower_name = safe_name.to_lowercase();

    #[cfg(target_os = "windows")]
    {
        if lower_name.ends_with(".msi") {
            Command::new("msiexec")
                .args(["/i", &target_str])
                .spawn()
                .map_err(|e| format!("Downloaded to {target_str}, but failed to launch MSI installer: {e}"))?;
        } else {
            Command::new(&target_path)
                .spawn()
                .map_err(|e| format!("Downloaded to {target_str}, but failed to launch installer: {e}"))?;
        }

        return Ok(InstallResult {
            launched: true,
            file_path: target_str,
            action: "installer_launched".to_string(),
            message: "Installer launched. Close Sellora to complete the update.".to_string(),
        });
    }

    #[cfg(target_os = "macos")]
    {
        if lower_name.ends_with(".dmg") {
            match install_macos_dmg_in_place(&target_path) {
                Ok(result) => return Ok(result),
                Err(err) => {
                    eprintln!("In-place macOS update fallback to Finder open: {err}");
                }
            }
        }

        let _ = Command::new("xattr").args(["-cr", &target_str]).output();
        Command::new("open")
            .arg(&target_path)
            .spawn()
            .map_err(|e| format!("Downloaded to {target_str}, but failed to open installer: {e}"))?;

        let action = if lower_name.ends_with(".dmg") {
            "dmg_opened"
        } else {
            "file_opened"
        };

        return Ok(InstallResult {
            launched: true,
            file_path: target_str,
            action: action.to_string(),
            message: "Installer disk image opened. Drag Sellora to Applications to complete the update.".to_string(),
        });
    }

    #[cfg(target_os = "linux")]
    {
        let _ = Command::new("xdg-open").arg(&target_path).spawn();
        return Ok(InstallResult {
            launched: true,
            file_path: target_str,
            action: "file_opened".to_string(),
            message: "Update downloaded to your Downloads folder.".to_string(),
        });
    }
}

#[cfg(target_os = "macos")]
fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

#[cfg(target_os = "macos")]
fn resolve_macos_target_app() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(contents_dir) = exe.parent().and_then(|p| p.parent()) {
            if let Some(app_bundle) = contents_dir.parent() {
                let is_app = app_bundle
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("app"))
                    .unwrap_or(false);
                let in_volumes = app_bundle.to_string_lossy().starts_with("/Volumes/");
                if is_app && !in_volumes {
                    return app_bundle.to_path_buf();
                }
            }
        }
    }
    PathBuf::from("/Applications/Sellora.app")
}

#[cfg(target_os = "macos")]
fn is_dir_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".sellora_write_probe_{}", std::process::id()));
    if File::create(&probe).is_ok() {
        let _ = std::fs::remove_file(&probe);
        true
    } else {
        false
    }
}

#[cfg(target_os = "macos")]
fn install_macos_dmg_in_place(dmg_path: &Path) -> Result<InstallResult, String> {
    let target_app = resolve_macos_target_app();
    let target_parent = target_app
        .parent()
        .ok_or_else(|| "Could not determine Applications directory".to_string())?;

    if !is_dir_writable(target_parent) {
        return Err(format!(
            "No write permission to {}",
            target_parent.display()
        ));
    }

    let pid = std::process::id();
    let mount_dir = std::env::temp_dir().join(format!("sellora_update_mount_{pid}"));
    if mount_dir.exists() {
        let _ = std::fs::remove_dir_all(&mount_dir);
    }
    std::fs::create_dir_all(&mount_dir)
        .map_err(|e| format!("Failed to create mount point: {e}"))?;

    let _ = Command::new("xattr")
        .args(["-cr", &dmg_path.to_string_lossy()])
        .output();

    let attach_out = Command::new("hdiutil")
        .args([
            "attach",
            "-nobrowse",
            "-readonly",
            "-mountpoint",
            &mount_dir.to_string_lossy(),
            &dmg_path.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed to run hdiutil: {e}"))?;

    if !attach_out.status.success() {
        let _ = std::fs::remove_dir_all(&mount_dir);
        let stderr = String::from_utf8_lossy(&attach_out.stderr);
        return Err(format!("Failed to mount DMG: {stderr}"));
    }

    let preferred_app = mount_dir.join("Sellora.app");
    let source_app = if preferred_app.is_dir() {
        preferred_app
    } else {
        std::fs::read_dir(&mount_dir)
            .ok()
            .and_then(|entries| {
                entries.flatten().map(|e| e.path()).find(|p| {
                    p.is_dir()
                        && p.extension()
                            .and_then(|ext| ext.to_str())
                            .map(|ext| ext.eq_ignore_ascii_case("app"))
                            .unwrap_or(false)
                })
            })
            .ok_or_else(|| {
                let _ = Command::new("hdiutil")
                    .args(["detach", &mount_dir.to_string_lossy(), "-force"])
                    .output();
                let _ = std::fs::remove_dir_all(&mount_dir);
                "No .app bundle found inside DMG".to_string()
            })?
    };

    let backup_app = target_parent.join(format!(".Sellora.app.backup.{pid}"));
    let script_path = std::env::temp_dir().join(format!("sellora_apply_update_{pid}.sh"));

    let script = format!(
        r#"#!/bin/sh
PID={pid}
SOURCE_APP={source_app}
TARGET_APP={target_app}
BACKUP_APP={backup_app}
MOUNT_DIR={mount_dir}
DMG_PATH={dmg_path}

while kill -0 "$PID" 2>/dev/null; do
  sleep 0.2
done

rm -rf "$BACKUP_APP"
if [ -d "$TARGET_APP" ]; then
  mv "$TARGET_APP" "$BACKUP_APP" || true
fi

if ditto "$SOURCE_APP" "$TARGET_APP"; then
  rm -rf "$BACKUP_APP"
  xattr -cr "$TARGET_APP" 2>/dev/null || true
else
  rm -rf "$TARGET_APP"
  if [ -d "$BACKUP_APP" ]; then
    mv "$BACKUP_APP" "$TARGET_APP" || true
  fi
fi

hdiutil detach "$MOUNT_DIR" -force >/dev/null 2>&1 || true
rmdir "$MOUNT_DIR" >/dev/null 2>&1 || true
rm -f "$DMG_PATH" >/dev/null 2>&1 || true
open "$TARGET_APP" >/dev/null 2>&1 || true
rm -f "$0"
"#,
        pid = pid,
        source_app = shell_quote(&source_app.to_string_lossy()),
        target_app = shell_quote(&target_app.to_string_lossy()),
        backup_app = shell_quote(&backup_app.to_string_lossy()),
        mount_dir = shell_quote(&mount_dir.to_string_lossy()),
        dmg_path = shell_quote(&dmg_path.to_string_lossy()),
    );

    std::fs::write(&script_path, script)
        .map_err(|e| format!("Failed to write update helper script: {e}"))?;

    Command::new("/bin/sh")
        .arg(&script_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to launch update helper: {e}"))?;

    Ok(InstallResult {
        launched: true,
        file_path: target_app.to_string_lossy().to_string(),
        action: "macos_auto_installing".to_string(),
        message: "Installing update and relaunching Sellora...".to_string(),
    })
}

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_asset(name: &str) -> GitHubAsset {
        GitHubAsset {
            name: name.to_string(),
            browser_download_url: format!(
                "https://github.com/KKA-0/Sellora/releases/download/v0.2.0/{name}"
            ),
            size: 1024,
        }
    }

    fn make_release(
        tag: &str,
        draft: bool,
        prerelease: bool,
        asset_names: &[&str],
    ) -> GitHubRelease {
        GitHubRelease {
            tag_name: tag.to_string(),
            name: Some(format!("Sellora {tag}")),
            body: Some("Release notes".to_string()),
            html_url: format!("https://github.com/KKA-0/Sellora/releases/tag/{tag}"),
            published_at: None,
            draft: Some(draft),
            prerelease: Some(prerelease),
            assets: asset_names.iter().map(|n| make_asset(n)).collect(),
        }
    }

    #[test]
    fn parses_versions_with_and_without_v_prefix() {
        assert_eq!(parse_version("v0.2.0").unwrap(), Version::new(0, 2, 0));
        assert_eq!(parse_version("V1.2.3").unwrap(), Version::new(1, 2, 3));
        assert_eq!(parse_version("0.1.0").unwrap(), Version::new(0, 1, 0));
        assert!(parse_version("not-a-version").is_err());
    }

    #[test]
    fn validates_trusted_download_urls() {
        assert!(is_trusted_download_url(
            "https://github.com/KKA-0/Sellora/releases/download/v0.2.0/Sellora.dmg"
        ));
        assert!(is_trusted_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/123"
        ));
        assert!(!is_trusted_download_url("https://evil.example.com/Sellora.dmg"));
        assert!(!is_trusted_download_url("http://github.com/KKA-0/Sellora/file.dmg"));
    }

    #[test]
    fn skips_draft_prerelease_and_assetless_releases() {
        let releases = vec![
            make_release("v0.3.0", true, false, &["Sellora_0.3.0_aarch64.dmg", "Sellora_0.3.0_x64-setup.exe"]),
            make_release("v0.2.5", false, true, &["Sellora_0.2.5_aarch64.dmg", "Sellora_0.2.5_x64-setup.exe"]),
            make_release("v0.2.1", false, false, &[]),
            make_release("v0.2.0", false, false, &["Sellora_0.2.0_aarch64.dmg", "Sellora_0.2.0_x64-setup.exe"]),
        ];

        let picked = pick_best_release(&releases);
        if cfg!(any(target_os = "macos", target_os = "windows")) {
            let (rel, ver, _) = picked.expect("should pick v0.2.0 with matching asset");
            assert_eq!(rel.tag_name, "v0.2.0");
            assert_eq!(ver, Version::new(0, 2, 0));
        }
    }
}
