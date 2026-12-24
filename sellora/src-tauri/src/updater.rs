use futures_util::StreamExt;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};

const GITHUB_LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/KKA-0/Sellora/releases/latest";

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
            .or_else(|| assets.iter().find(|a| a.name.to_lowercase().ends_with(".dmg")))
            .or_else(|| {
                assets.iter().find(|a| {
                    let n = a.name.to_lowercase();
                    n.ends_with(".app.tar.gz") && matches_arch(&n)
                })
            })
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_lowercase().ends_with(".app.tar.gz"))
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
        .get(GITHUB_LATEST_RELEASE_URL)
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

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub release response: {e}"))?;

    if release.draft.unwrap_or(false) || release.prerelease.unwrap_or(false) {
        return Ok(UpdateCheckResult {
            update_available: false,
            current_version: current_ver_str.clone(),
            latest_version: current_ver_str,
            release_name: release.name.unwrap_or_default(),
            release_notes: release.body.unwrap_or_default(),
            release_url: release.html_url,
            published_at: release.published_at,
            asset_name: None,
            asset_size: None,
            download_url: None,
            platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
        });
    }

    let latest_ver = parse_version(&release.tag_name)?;
    let update_available = latest_ver > current_ver;
    let selected_asset = select_platform_asset(&release.assets);

    Ok(UpdateCheckResult {
        update_available,
        current_version: current_ver_str,
        latest_version: latest_ver.to_string(),
        release_name: release
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.unwrap_or_default(),
        release_url: release.html_url,
        published_at: release.published_at,
        asset_name: selected_asset.map(|a| a.name.clone()),
        asset_size: selected_asset.map(|a| a.size),
        download_url: selected_asset.map(|a| a.browser_download_url.clone()),
        platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
    })
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<InstallResult, String> {
    let allowed_prefix = download_url.starts_with("https://github.com/KKA-0/Sellora/")
        || download_url.starts_with("https://objects.githubusercontent.com/")
        || download_url.starts_with("https://release-assets.githubusercontent.com/");

    if !allowed_prefix {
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

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    app.exit(0);
}
