//! Windows single-file agent boundary. No model-controlled paths, shell or filesystem plugin.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    ffi::{c_void, OsString},
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    os::windows::{ffi::OsStringExt, fs::{MetadataExt, OpenOptionsExt}, io::AsRawHandle},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

const LIMIT: usize = 32768;
const NO_REPARSE: u32 = 0x00200000;
const REPARSE: u32 = 0x400;
const DIRECTORY: u32 = 0x10;
const UNAVAILABLE: &str = "safUnavailable";
const CHANGED: &str = "safCopyChanged";
const CANCELLED: &str = "safCancelled";
type Result<T> = std::result::Result<T, String>;

// OPENFILENAMEW / BY_HANDLE_FILE_INFORMATION: Windows SDK, commdlg.h / fileapi.h.
#[repr(C)]
struct OpenFileName {
    size: u32,
    owner: *mut c_void,
    instance: *mut c_void,
    filter: *const u16,
    custom_filter: *mut u16,
    max_custom_filter: u32,
    filter_index: u32,
    file: *mut u16,
    max_file: u32,
    file_title: *mut u16,
    max_file_title: u32,
    initial_dir: *const u16,
    title: *const u16,
    flags: u32,
    file_offset: u16,
    file_extension: u16,
    default_ext: *const u16,
    custom_data: isize,
    hook: usize,
    template_name: *const u16,
    reserved: *mut c_void,
    reserved_value: u32,
    flags_ex: u32,
}
#[repr(C)]
struct FileTime { low: u32, high: u32 }
#[repr(C)]
struct FileInformation {
    attributes: u32,
    creation: FileTime,
    access: FileTime,
    modified: FileTime,
    volume: u32,
    size_high: u32,
    size_low: u32,
    links: u32,
    index_high: u32,
    index_low: u32,
}
#[link(name = "comdlg32")]
extern "system" {
    fn GetOpenFileNameW(info: *mut OpenFileName) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn GetFileType(handle: *mut c_void) -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
    fn GetFileInformationByHandle(handle: *mut c_void, info: *mut FileInformation) -> i32;
    fn GetFinalPathNameByHandleW(handle: *mut c_void, path: *mut u16, len: u32, flags: u32) -> u32;
}
fn io_error(_: std::io::Error) -> String { UNAVAILABLE.into() }
fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join("")
}
fn exact_text(bytes: Vec<u8>) -> Result<String> {
    if bytes.len() > LIMIT { return Err("safFileLimit".into()); }
    if bytes.contains(&0) { return Err(UNAVAILABLE.into()); }
    String::from_utf8(bytes).map_err(|_| UNAVAILABLE.into())
}
fn text_valid(text: &str) -> Result<()> {
    if text.len() > LIMIT { return Err("safFileLimit".into()); }
    if text.contains('\0') { return Err(UNAVAILABLE.into()); }
    Ok(())
}
fn pick(owner: *mut c_void) -> Result<PathBuf> {
    let mut buffer = vec![0u16; 32768];
    let filter: Vec<u16> = "All files\0*.*\0\0".encode_utf16().collect();
    // Every zero-initialized field is a Win32 pointer, integer or nullable callback.
    let mut info: OpenFileName = unsafe { std::mem::zeroed() };
    info.size = std::mem::size_of::<OpenFileName>() as u32;
    info.owner = owner;
    info.filter = filter.as_ptr();
    info.file = buffer.as_mut_ptr();
    info.max_file = buffer.len() as u32;
    info.flags = 0x80000 | 0x1000 | 0x800 | 0x8 | 0x100000 | 0x2000000;
    if unsafe { GetOpenFileNameW(&mut info) } == 0 { return Err(CANCELLED.into()); }
    let end = buffer.iter().position(|v| *v == 0).ok_or(UNAVAILABLE)?;
    if end == 0 { return Err(CANCELLED.into()); }
    Ok(PathBuf::from(OsString::from_wide(&buffer[..end])))
}
fn local_path(path: &str) -> bool {
    let bytes = path.as_bytes();
    if bytes.len() < 4 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' ||
        bytes[3..].contains(&b':') || path.contains('/') ||
        path.chars().any(|c| c.is_control() || matches!(c, '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) { return false; }
    path[3..].split('\\').all(|part| {
        if part.is_empty() || part == "." || part == ".." || part.ends_with('.') || part.ends_with(' ') { return false; }
        let base = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        !matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") &&
            !((base.starts_with("COM") || base.starts_with("LPT")) && (base.len() == 4 && base.as_bytes()[3].is_ascii_digit() || matches!(base.chars().nth(3), Some('¹' | '²' | '³')) && base.chars().count() == 4)) &&
            !part.chars().any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    })
}
fn fixed_drive(path: &str) -> bool {
    if !local_path(path) { return false; }
    let root: Vec<u16> = path[..3].encode_utf16().chain(std::iter::once(0)).collect();
    unsafe { GetDriveTypeW(root.as_ptr()) == 3 }
}
fn file_identity(file: &File, expected: &str) -> Result<String> {
    let handle = file.as_raw_handle();
    let mut info: FileInformation = unsafe { std::mem::zeroed() };
    if unsafe { GetFileType(handle) } != 1 || unsafe { GetFileInformationByHandle(handle, &mut info) } == 0 ||
        info.links != 1 || info.attributes & (DIRECTORY | REPARSE) != 0 { return Err(UNAVAILABLE.into()); }
    let mut final_name = vec![0u16; 32768];
    let size = unsafe { GetFinalPathNameByHandleW(handle, final_name.as_mut_ptr(), final_name.len() as u32, 0) } as usize;
    if size == 0 || size >= final_name.len() { return Err(UNAVAILABLE.into()); }
    let actual = String::from_utf16(&final_name[..size]).map_err(|_| UNAVAILABLE)?;
    let actual = actual.strip_prefix(r"\\?\").ok_or(UNAVAILABLE)?;
    if !fixed_drive(actual) || !actual.eq_ignore_ascii_case(expected) { return Err(CHANGED.into()); }
    Ok(format!("{:08x}{:08x}{:08x}{:08x}{:08x}", info.volume, info.index_high, info.index_low, info.creation.high, info.creation.low))
}
fn read_text(file: &mut File) -> Result<String> {
    file.seek(SeekFrom::Start(0)).map_err(io_error)?;
    let mut bytes = Vec::new();
    file.take((LIMIT + 1) as u64).read_to_end(&mut bytes).map_err(io_error)?;
    exact_text(bytes)
}
fn write_text(file: &mut File, text: &str) -> Result<()> {
    text_valid(text)?;
    file.seek(SeekFrom::Start(0)).map_err(io_error)?;
    file.write_all(text.as_bytes()).map_err(io_error)?;
    file.set_len(text.len() as u64).map_err(io_error)?;
    file.sync_all().map_err(io_error)?;
    if read_text(file)? != text { return Err("safRecoveryFailed".into()); }
    Ok(())
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Checkpoint { identity: String, path_hash: String, text: String, hash: String }
struct Selection {
    token: String,
    path: String,
    name: String,
    identity: String,
    file: File,
}
struct Plan {
    ticket: String, token: String, before: String, after: String, text: String, expires: Instant,
}
#[derive(Default)]
struct WorkspaceState { selected: Option<Selection>, plan: Option<Plan>, counter: u64 }
#[derive(Default)]
pub struct DesktopWorkspace(Mutex<WorkspaceState>);
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Args {
    root_token: String, path: String, before_hash: String, after_hash: String, text: String,
    overwrite_original: bool, ticket: String, tool: String, status: String, action_hash: Option<String>,
}
fn next_id(state: &mut WorkspaceState) -> Result<String> {
    state.counter = state.counter.checked_add(1).ok_or(UNAVAILABLE)?;
    Ok(format!("desktop-{}", state.counter))
}
fn selected<'a>(state: &'a mut WorkspaceState, args: &Args) -> Result<&'a mut Selection> {
    let selection = state.selected.as_mut().ok_or("safPermissionLost")?;
    if selection.token != args.root_token || selection.name != args.path ||
        file_identity(&selection.file, &selection.path)? != selection.identity { return Err("safPermissionLost".into()); }
    Ok(selection)
}
fn data_directory(window: &tauri::WebviewWindow) -> Result<PathBuf> {
    let dir = window.app_handle().path().app_local_data_dir().map_err(|_| UNAVAILABLE)?.join("workspace-recovery-v1");
    fs::create_dir_all(&dir).map_err(io_error)?;
    let meta = fs::symlink_metadata(&dir).map_err(io_error)?;
    if !meta.is_dir() || meta.file_attributes() & REPARSE != 0 { return Err(UNAVAILABLE.into()); }
    Ok(dir)
}
fn checkpoint_path(dir: &Path, selection: &Selection) -> PathBuf {
    dir.join(format!("{}.json", selection.identity))
}
fn load_checkpoint(dir: &Path, selection: &Selection) -> Result<Option<Checkpoint>> {
    let path = checkpoint_path(dir, selection);
    let file = match OpenOptions::new().read(true).share_mode(0).custom_flags(NO_REPARSE).open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(UNAVAILABLE.into()),
    };
    let meta = file.metadata().map_err(io_error)?;
    if !meta.is_file() || meta.file_attributes() & REPARSE != 0 { return Err(UNAVAILABLE.into()); }
    let mut bytes = Vec::new();
    file.take(262145).read_to_end(&mut bytes).map_err(io_error)?;
    if bytes.len() > 262144 { return Err(UNAVAILABLE.into()); }
    let record: Checkpoint = serde_json::from_slice(&bytes).map_err(|_| UNAVAILABLE)?;
    text_valid(&record.text)?;
    if record.identity != selection.identity || record.path_hash != digest(selection.path.as_bytes()) ||
        record.hash != digest(record.text.as_bytes()) { return Err(CHANGED.into()); }
    Ok(Some(record))
}
fn keep_checkpoint(dir: &Path, selection: &Selection, text: &str) -> Result<()> {
    let mut count = 0;
    for entry in fs::read_dir(dir).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        if entry.path().extension().and_then(|v| v.to_str()) == Some("json") { count += 1; }
        if count >= 32 { return Err("safRecoveryPending".into()); }
    }
    let record = Checkpoint { identity: selection.identity.clone(), path_hash: digest(selection.path.as_bytes()), text: text.into(), hash: digest(text.as_bytes()) };
    let bytes = serde_json::to_vec(&record).map_err(|_| UNAVAILABLE)?;
    if bytes.len() > 262144 { return Err(UNAVAILABLE.into()); }
    let mut backup = OpenOptions::new().write(true).create_new(true).share_mode(0).open(checkpoint_path(dir, selection)).map_err(io_error)?;
    backup.write_all(&bytes).map_err(io_error)?;
    backup.sync_all().map_err(io_error)?;
    drop(backup);
    if load_checkpoint(dir, selection)?.map(|r| r.hash) != Some(record.hash) { return Err(UNAVAILABLE.into()); }
    Ok(())
}
fn audit(dir: &Path, tool: &str, status: &str, hash: Option<&str>) -> Result<()> {
    let path = dir.join("audit.jsonl");
    let mut file = OpenOptions::new().append(true).create(true).share_mode(0).custom_flags(NO_REPARSE).open(path).map_err(io_error)?;
    let meta = file.metadata().map_err(io_error)?;
    if !meta.is_file() || meta.file_attributes() & REPARSE != 0 { return Err(UNAVAILABLE.into()); }
    let time = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| UNAVAILABLE)?.as_millis() as u64;
    let line = serde_json::to_vec(&json!({"time":time,"tool":tool,"status":status,"actionHash":hash})).map_err(|_| UNAVAILABLE)?;
    if meta.len() + line.len() as u64 + 1 > 512 * 1024 { return Err(UNAVAILABLE.into()); }
    file.write_all(&line).map_err(io_error)?;
    file.write_all(b"\n").map_err(io_error)?;
    file.sync_all().map_err(io_error)
}
fn valid_hash(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn focused(window: &tauri::WebviewWindow) -> Result<()> {
    if !window.is_focused().unwrap_or(false) { return Err(CANCELLED.into()); }
    Ok(())
}
#[tauri::command]
pub fn desktop_workspace(window: tauri::WebviewWindow, state: tauri::State<'_, DesktopWorkspace>, action: String, payload: Value) -> Result<Value> {
    if window.label() != "main" || !payload.is_object() || payload.to_string().len() > 262144 { return Err(UNAVAILABLE.into()); }
    let args: Args = serde_json::from_value(payload).map_err(|_| UNAVAILABLE)?;
    let mut state = state.inner().0.try_lock().map_err(|_| UNAVAILABLE)?;
    // Revocation never depends on focus, audit or a working filesystem.
    if action == "clear" { state.plan = None; state.selected = None; return Ok(json!({})); }
    if action == "cancelCopy" { state.plan = None; return Ok(json!({})); }
    focused(&window)?;
    let dir = data_directory(&window)?;
    match action.as_str() {
        "choose" => {
            state.plan = None;
            state.selected = None;
            let owner = window.hwnd().map_err(|_| UNAVAILABLE)?.0 as *mut c_void;
            let path = pick(owner)?;
            let path_str = path.to_str().ok_or(UNAVAILABLE)?.to_owned();
            if !fixed_drive(&path_str) { return Err(UNAVAILABLE.into()); }
            let name = path.file_name().and_then(|v| v.to_str()).ok_or(UNAVAILABLE)?.to_owned();
            // The handle prevents other normal opens/writes/renames until revoked.
            let mut file = OpenOptions::new().read(true).write(true).share_mode(0).custom_flags(NO_REPARSE).open(&path).map_err(io_error)?;
            let identity = file_identity(&file, &path_str)?;
            let readable = read_text(&mut file).is_ok();
            let token = next_id(&mut state)?;
            let selection = Selection { name, token, path: path_str, identity, file };
            if !readable && load_checkpoint(&dir, &selection)?.is_none() { return Err("safFileLimit".into()); }
            audit(&dir, "workspace", "opened", Some(&digest(selection.path.as_bytes())))?;
            let result = json!({"name":selection.name,"token":selection.token,"location":selection.path});
            state.selected = Some(selection);
            Ok(result)
        }
        "editSnapshot" => {
            let item = selected(&mut state, &args)?;
            audit(&dir, "edit_snapshot", "approved", None)?;
            let text = read_text(&mut item.file)?;
            Ok(json!({"hash":digest(text.as_bytes()),"text":text}))
        }
        "chooseCopyDestination" => {
            state.plan = None;
            if !args.overwrite_original || !valid_hash(&args.before_hash) || !valid_hash(&args.after_hash) || args.before_hash == args.after_hash { return Err(CHANGED.into()); }
            text_valid(&args.text)?;
            let item = selected(&mut state, &args)?;
            if digest(read_text(&mut item.file)?.as_bytes()) != args.before_hash || digest(args.text.as_bytes()) != args.after_hash { return Err(CHANGED.into()); }
            let location = item.path.clone();
            let name = item.name.clone();
            let token = item.token.clone();
            let ticket = next_id(&mut state)?;
            let result = json!({"ticket":ticket,"location":location,"name":name,"hash":args.after_hash,"original":true});
            state.plan = Some(Plan { ticket, token, before: args.before_hash, after: args.after_hash, text: args.text, expires: Instant::now()+Duration::from_secs(120) });
            Ok(result)
        }
        "commitCopy" => {
            let plan = state.plan.take().ok_or(CANCELLED)?;
            let item = state.selected.as_mut().ok_or(CANCELLED)?;
            if plan.ticket != args.ticket || plan.token != item.token || Instant::now() >= plan.expires ||
                file_identity(&item.file, &item.path)? != item.identity { return Err(CHANGED.into()); }
            let current = read_text(&mut item.file)?;
            if digest(current.as_bytes()) != plan.before || digest(plan.text.as_bytes()) != plan.after { return Err(CHANGED.into()); }
            let restoring = match load_checkpoint(&dir, item)? {
                Some(record) if record.hash == plan.after && record.text == plan.text => true,
                Some(_) => return Err("safRecoveryPending".into()),
                None => { keep_checkpoint(&dir, item, &current)?; false }
            };
            audit(&dir, "overwrite_original", "approved", Some(&plan.after))?;
            focused(&window)?;
            if read_text(&mut item.file)? != current || file_identity(&item.file, &item.path)? != item.identity { return Err(CHANGED.into()); }
            write_text(&mut item.file, &plan.text).map_err(|_| "safRecoveryFailed")?;
            if restoring { fs::remove_file(checkpoint_path(&dir, item)).map_err(|_| "safRecoveryFailed")?; }
            audit(&dir, "overwrite_original", "completed", Some(&plan.after)).map_err(|_| "safRecoveryFailed")?;
            Ok(json!({"name":item.name,"hash":plan.after,"original":true}))
        }
        "recoverySnapshot" => {
            let item = selected(&mut state, &args)?;
            let record = load_checkpoint(&dir, item)?;
            audit(&dir, "recovery_snapshot", "approved", None)?;
            match record {
                Some(record) => {
                    let current = read_text(&mut item.file).ok().map(|text| digest(text.as_bytes()));
                    Ok(json!({"available":true,"text":record.text,"hash":record.hash,"currentHash":current}))
                }
                None => Ok(json!({"available":false})),
            }
        }
        "discardRecovery" => {
            let item = selected(&mut state, &args)?;
            let record = load_checkpoint(&dir, item)?.ok_or(CHANGED)?;
            if record.hash != args.before_hash { return Err(CHANGED.into()); }
            audit(&dir, "recovery_discard", "approved", Some(&record.hash))?;
            focused(&window)?;
            fs::remove_file(checkpoint_path(&dir, item)).map_err(io_error)?;
            Ok(json!({}))
        }
        "agentAudit" => {
            if !matches!(args.tool.as_str(), "agent" | "read_file" | "list_directory" | "search_file" | "stage_edit" | "undo") ||
                !matches!(args.status.as_str(), "invalid_or_failed_response" | "step_limit" | "repeated" | "requested" | "approval_cancelled" | "denied" | "approved" | "failed" | "completed" | "hunk_approved" | "hunk_denied") ||
                args.action_hash.as_ref().is_some_and(|s| !valid_hash(s)) { return Err(UNAVAILABLE.into()); }
            audit(&dir, &args.tool, &args.status, args.action_hash.as_deref())?;
            Ok(json!({}))
        }
        _ => Err(UNAVAILABLE.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_bytes_and_limits() {
        assert_eq!(digest(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        let text = "\u{feff}متن\r\n";
        assert_eq!(exact_text(text.as_bytes().to_vec()).unwrap(), text);
        assert!(exact_text(vec![0]).is_err());
        assert!(exact_text(vec![0xff]).is_err());
        assert!(exact_text(vec![b'a'; LIMIT+1]).is_err());
    }
    #[test]
    fn local_paths_only() {
        assert!(local_path(r"C:\work\code.ts"));
        assert!(local_path(r"C:\work\COMPUTER.ts"));
        for path in [r"\\server\share\x", r"\\?\C:\x", r"C:\work\..\x", r"C:\x:stream", r"C:\NUL.txt", r"C:\x.", r"C:\COM1.txt"] {
            assert!(!local_path(path), "{path}");
        }
    }
}
