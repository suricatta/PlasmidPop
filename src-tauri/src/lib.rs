use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

#[derive(Default)]
struct DesktopState {
    workspace_root: Mutex<Option<PathBuf>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub ext: String,
    pub children: Vec<WorkspaceNode>,
}

const SUPPORTED_EXTS: &[&str] = &[
    "gb", "gbk", "genbank", "gbff", "gp", "gpff", "ape", "fa", "fasta", "fna", "faa", "seq", "dna",
    "prot", "rna", "ab1", "abi", "fastq", "fq", "zip",
];

fn is_supported_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| SUPPORTED_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn should_skip_dir(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "target"
}

fn workspace_root(state: &State<'_, DesktopState>) -> Result<PathBuf, String> {
    state
        .workspace_root
        .lock()
        .map_err(|_| "Workspace state is unavailable".to_string())?
        .clone()
        .ok_or_else(|| "Select a workspace folder first".to_string())
}

fn is_launch_file(path: &Path) -> bool {
    let requested = match path.canonicalize() {
        Ok(path) => path,
        Err(_) => return false,
    };
    std::env::args().skip(1).any(|arg| {
        let candidate = PathBuf::from(arg);
        candidate
            .canonicalize()
            .map(|canonical| canonical == requested)
            .unwrap_or(false)
    })
}

fn ensure_allowed_path(state: &State<'_, DesktopState>, path: &Path) -> Result<PathBuf, String> {
    let root = workspace_root(state)?
        .canonicalize()
        .map_err(|e| format!("Workspace is unavailable: {}", e))?;
    let candidate = if path.exists() {
        path.canonicalize()
            .map_err(|e| format!("Invalid path {}: {}", path.display(), e))?
    } else {
        let parent = path
            .parent()
            .ok_or_else(|| "Invalid path".to_string())?
            .canonicalize()
            .map_err(|e| format!("Invalid parent directory: {}", e))?;
        let file_name = path
            .file_name()
            .ok_or_else(|| "Invalid file name".to_string())?;
        parent.join(file_name)
    };
    if !candidate.starts_with(&root) {
        return Err("Path is outside the selected workspace".into());
    }
    Ok(candidate)
}

#[tauri::command]
fn set_workspace_root(root: String, state: State<'_, DesktopState>) -> Result<(), String> {
    let path = PathBuf::from(root)
        .canonicalize()
        .map_err(|e| format!("Invalid workspace folder: {}", e))?;
    if !path.is_dir() {
        return Err("Workspace path is not a directory".into());
    }
    *state
        .workspace_root
        .lock()
        .map_err(|_| "Workspace state is unavailable".to_string())? = Some(path);
    Ok(())
}

#[tauri::command]
fn clear_workspace_root(state: State<'_, DesktopState>) -> Result<(), String> {
    *state
        .workspace_root
        .lock()
        .map_err(|_| "Workspace state is unavailable".to_string())? = None;
    Ok(())
}

fn scan_dir(dir: &Path, depth: usize) -> Result<Vec<WorkspaceNode>, String> {
    if depth > 12 {
        return Ok(Vec::new());
    }
    let entries =
        fs::read_dir(dir).map_err(|e| format!("Failed to read {}: {}", dir.display(), e))?;
    let mut folders = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if let Ok(meta) = fs::symlink_metadata(&path) {
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if should_skip_dir(&name) {
                    continue;
                }
                let children = scan_dir(&path, depth + 1).unwrap_or_default();
                folders.push(WorkspaceNode {
                    name,
                    path: path.to_string_lossy().to_string(),
                    is_dir: true,
                    ext: String::new(),
                    children,
                });
            } else if meta.is_file() && is_supported_file(&path) {
                let ext = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                files.push(WorkspaceNode {
                    name,
                    path: path.to_string_lossy().to_string(),
                    is_dir: false,
                    ext,
                    children: Vec::new(),
                });
            }
        }
    }

    folders.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });
    files.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });
    folders.extend(files);
    Ok(folders)
}

#[tauri::command]
fn list_workspace_tree(
    root: String,
    state: State<'_, DesktopState>,
) -> Result<Vec<WorkspaceNode>, String> {
    let root_path = ensure_allowed_path(&state, Path::new(&root))?;
    if !root_path.is_dir() {
        return Err(format!("Not a directory: {}", root));
    }
    scan_dir(&root_path, 0)
}

#[tauri::command]
fn read_local_file(path: String, state: State<'_, DesktopState>) -> Result<Vec<u8>, String> {
    let input = Path::new(&path);
    let safe_path = match ensure_allowed_path(&state, input) {
        Ok(safe) => safe,
        Err(_) if is_launch_file(input) => input
            .canonicalize()
            .map_err(|e| format!("Invalid launch file {}: {}", path, e))?,
        Err(e) => return Err(e),
    };
    fs::read(&safe_path).map_err(|e| format!("Failed to read {}: {}", path, e))
}

#[tauri::command]
fn write_local_file_atomic(
    path: String,
    bytes: Vec<u8>,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let input = Path::new(&path);
    let target = match ensure_allowed_path(&state, input) {
        Ok(safe) => safe,
        Err(_) if is_launch_file(input) => input
            .canonicalize()
            .map_err(|e| format!("Invalid launch file {}: {}", path, e))?,
        Err(e) => return Err(e),
    };
    let parent = target
        .parent()
        .ok_or_else(|| format!("Invalid target path: {}", path))?;
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {}", e))?;
    }
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("plasmid");
    let tmp_path = parent.join(format!(".{}.tmp.{}", file_name, std::process::id()));
    fs::write(&tmp_path, &bytes).map_err(|e| format!("Failed to write temp file: {}", e))?;

    // On Windows, fs::rename fails if target exists; remove or replace cleanly.
    if target.exists() {
        let backup_path = parent.join(format!(".{}.bak.{}", file_name, std::process::id()));
        let _ = fs::remove_file(&backup_path);
        fs::rename(&target, &backup_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to prepare overwrite for {}: {}", path, e)
        })?;
        match fs::rename(&tmp_path, &target) {
            Ok(()) => {
                let _ = fs::remove_file(&backup_path);
                Ok(())
            }
            Err(e) => {
                let _ = fs::rename(&backup_path, &target);
                let _ = fs::remove_file(&tmp_path);
                Err(format!("Failed to commit {}: {}", path, e))
            }
        }
    } else {
        fs::rename(&tmp_path, &target).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to save {}: {}", path, e)
        })
    }
}

#[tauri::command]
fn create_workspace_folder(
    parent: String,
    name: String,
    state: State<'_, DesktopState>,
) -> Result<String, String> {
    let clean = name.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean == "."
        || clean == ".."
    {
        return Err("Invalid folder name".into());
    }
    let safe_parent = ensure_allowed_path(&state, Path::new(&parent))?;
    let target = safe_parent.join(clean);
    fs::create_dir_all(&target).map_err(|e| format!("Failed to create folder: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn rename_workspace_entry(
    path: String,
    new_name: String,
    state: State<'_, DesktopState>,
) -> Result<String, String> {
    let clean = new_name.trim();
    if clean.is_empty()
        || clean.contains('/')
        || clean.contains('\\')
        || clean == "."
        || clean == ".."
    {
        return Err("Invalid name".into());
    }
    let src = ensure_allowed_path(&state, Path::new(&path))?;
    let parent = src
        .parent()
        .ok_or_else(|| "Cannot rename root path".to_string())?;
    let dst = parent.join(clean);
    let dst = ensure_allowed_path(&state, &dst)?;
    if dst.exists() {
        return Err(format!("Target already exists: {}", dst.display()));
    }
    fs::rename(&src, &dst).map_err(|e| format!("Failed to rename: {}", e))?;
    Ok(dst.to_string_lossy().to_string())
}

#[tauri::command]
fn delete_workspace_entry(path: String, state: State<'_, DesktopState>) -> Result<(), String> {
    let safe_path = ensure_allowed_path(&state, Path::new(&path))?;
    let root = workspace_root(&state)?
        .canonicalize()
        .map_err(|e| format!("Workspace is unavailable: {}", e))?;
    if safe_path == root {
        return Err("Cannot delete the workspace root".into());
    }
    trash::delete(&safe_path).map_err(|e| format!("Failed to move to Recycle Bin: {}", e))
}

#[tauri::command]
fn get_cli_open_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|arg| !arg.starts_with('-') && Path::new(arg).is_file())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DesktopState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            set_workspace_root,
            clear_workspace_root,
            list_workspace_tree,
            read_local_file,
            write_local_file_atomic,
            create_workspace_folder,
            rename_workspace_entry,
            delete_workspace_entry,
            get_cli_open_files,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PlasmidPop Desktop");
}
