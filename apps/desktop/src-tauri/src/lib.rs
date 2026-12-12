#[cfg(not(target_os = "android"))]
use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, env, fs};

#[cfg(not(target_os = "android"))]
const SERVICE_NAME: &str = "org.forgeai.desktop";

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigFile {
    provider: Option<String>,
    base_url: Option<String>,
    model: Option<String>,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
    timeout_ms: Option<u64>,
    custom_headers: Option<HashMap<String, String>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeConfig {
    provider: Option<String>,
    base_url: Option<String>,
    model: Option<String>,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
    timeout_ms: Option<u64>,
    custom_headers: HashMap<String, String>,
    api_key_available: bool,
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn set_secret(key: String, value: String) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|error| error.to_string())?;
    entry.set_password(&value).map_err(|error| error.to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn get_secret(key: String) -> Result<Option<String>, String> {
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|error| error.to_string())?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn delete_secret(key: String) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|error| error.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "android")]
mod android_secure {
    use serde::Deserialize;
    use tauri::{Manager, Runtime, plugin::{Builder, PluginHandle, TauriPlugin}};
    pub struct SecureStore<R: Runtime>(pub PluginHandle<R>);
    #[derive(Deserialize)]
    pub struct Value<T> { pub value: T }
    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("secure-store").setup(|app, api| {
            let handle = api.register_android_plugin("com.forgeai.app", "SecureStorePlugin")?;
            app.manage(SecureStore(handle));
            Ok(())
        }).build()
    }
}
#[cfg(target_os = "android")]
use android_secure::{SecureStore, Value};
#[cfg(target_os = "android")]
#[tauri::command]
async fn set_secret(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>, key: String, value: String) -> Result<(), String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<serde_json::Value>("set", serde_json::json!({"key": key, "value": value})).map(|_| ()).map_err(|e| e.to_string())
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn get_secret(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>, key: String) -> Result<Option<String>, String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<Value<Option<String>>>("get", serde_json::json!({"key": key})).map(|r| r.value).map_err(|e| e.to_string())
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn delete_secret(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>, key: String) -> Result<(), String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<serde_json::Value>("delete", serde_json::json!({"key": key})).map(|_| ()).map_err(|e| e.to_string())
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn has_secret(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>, key: String) -> Result<bool, String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<Value<bool>>("has", serde_json::json!({"key": key})).map(|r| r.value).map_err(|e| e.to_string())
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn secret_auth_status(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>) -> Result<bool, String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<Value<bool>>("authStatus", ()).map(|r| r.value).map_err(|e| e.to_string())
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn set_secret_auth(window: tauri::WebviewWindow, state: tauri::State<'_, SecureStore<tauri::Wry>>, enabled: bool) -> Result<(), String> {
    if window.label() != "main" { return Err("secretStorageUnavailable".into()); }
    state.0.run_mobile_plugin::<serde_json::Value>("setAuth", serde_json::json!({"enabled": enabled})).map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
mod android_workspace {
    use tauri::{Manager, Runtime, plugin::{Builder, PluginHandle, TauriPlugin}};
    pub struct SafWorkspace<R: Runtime>(pub PluginHandle<R>);
    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("saf-workspace").setup(|app, api| {
            let handle = api.register_android_plugin("com.forgeai.app", "SafWorkspacePlugin")?;
            app.manage(SafWorkspace(handle));
            Ok(())
        }).build()
    }
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn workspace_read_only(window: tauri::WebviewWindow, state: tauri::State<'_, android_workspace::SafWorkspace<tauri::Wry>>, action: String, payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let max_payload = if action == "chooseCopyDestination" { 262144 } else { 4096 };
    if window.label() != "main" || !payload.is_object() || payload.to_string().len() > max_payload {
        return Err("safUnavailable".into());
    }
    match action.as_str() {
        "choose" | "status" | "clear" | "list" | "read" | "search" | "agentAudit" | "clearCache" | "editSnapshot" | "chooseCopyDestination" | "commitCopy" | "cancelCopy" | "recoverySnapshot" | "discardRecovery" => state.0.run_mobile_plugin::<serde_json::Value>(&action, payload).map_err(|e| e.to_string()),
        _ => Err("safUnavailable".into()),
    }
}

#[cfg(target_os = "android")]
mod android_device {
    use tauri::{Manager, Runtime, plugin::{Builder, PluginHandle, TauriPlugin}};
    pub struct DeviceTools<R: Runtime>(pub PluginHandle<R>);
    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("device-tools").setup(|app, api| {
            let handle = api.register_android_plugin("com.forgeai.app", "DeviceToolsPlugin")?;
            app.manage(DeviceTools(handle));
            Ok(())
        }).build()
    }
}
#[cfg(target_os = "android")]
#[tauri::command]
async fn device_tool(window: tauri::WebviewWindow, state: tauri::State<'_, android_device::DeviceTools<tauri::Wry>>, action: String, payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let max_payload = match action.as_str() { "voiceSpeak" | "assistantSpeak" | "assistantSms" | "overlayReply" => 16384, "organizerPrepare" => 8192, "fileCreate" => 16384, "fileWrite" => 262144, "organizerList" | "fileRead" | "fileInfo" | "fileMkdir" | "fileDelete" => 4096, "fileCopy" => 8192, _ => 2048 };
    if window.label() != "main" || !payload.is_object() || payload.to_string().len() > max_payload {
        return Err("deviceUnavailable".into());
    }
    match action.as_str() {
        "status" | "setEnabled" | "denied" | "searchContacts" | "dial" | "setDirectEnabled" | "prepareDirectCall" | "confirmDirectCall" | "cancelDirectCall" | "voiceListen" | "voiceSpeak" | "voiceEndPush" | "voiceCancel" | "fileCreate" | "fileDelete" | "fileRead" | "fileInfo" | "fileMkdir" | "fileCopy" | "fileSearch" | "requestContactsWritePermission" | "updateContact" | "deleteContact" | "appLookup" | "openApp" | "addContact" | "requestEndCallPermission" | "endCall" | "fileWrite" | "permissionsStatus" | "permissionsRequest" | "allFilesRequest" | "organizerChoose" | "organizerStatus" | "organizerList" | "organizerPrepare" | "organizerApply" | "organizerAcknowledge" | "organizerCancel" | "organizerClear" | "termuxStatus" | "termuxRequestPermission" | "termuxRun" | "assistantStart" | "assistantNext" | "assistantSpeak" | "assistantStop" | "overlayNext" | "overlayReply" | "overlayAddTile" | "contactsFind" | "assistantCall" | "assistantSms" | "assistantEndCall" => state.0.run_mobile_plugin::<serde_json::Value>(&action, payload).map_err(|e| e.to_string()),
        _ => Err("deviceUnavailable".into()),
    }
}

#[tauri::command]
fn load_env_config() -> Result<Option<NativeConfig>, String> {
    let mut file_config = ConfigFile::default();
    if let Ok(path) = env::var("APP_CONFIG_FILE") {
        let content = fs::read_to_string(path).map_err(|error| error.to_string())?;
        file_config = serde_json::from_str(&content).map_err(|error| error.to_string())?;
    }

    let provider = env::var("APP_PROVIDER").ok().or(file_config.provider);
    let base_url = env::var("APP_BASE_URL").ok().or(file_config.base_url);
    let model = env::var("APP_MODEL").ok().or(file_config.model);
    let temperature = env::var("APP_TEMPERATURE").ok()
        .and_then(|value| value.parse::<f64>().ok()).or(file_config.temperature);
    let max_tokens = env::var("APP_MAX_TOKENS").ok()
        .and_then(|value| value.parse::<u32>().ok()).or(file_config.max_tokens);
    let timeout_ms = env::var("APP_TIMEOUT_MS").ok()
        .and_then(|value| value.parse::<u64>().ok()).or(file_config.timeout_ms);
    let custom_headers = file_config.custom_headers.unwrap_or_default();

    #[cfg(not(target_os = "android"))]
    let api_key_available = if let Ok(api_key) = env::var("APP_API_KEY") {
        if !api_key.is_empty() {
            let entry = Entry::new(SERVICE_NAME, "env:default").map_err(|error| error.to_string())?;
            entry.set_password(&api_key).map_err(|error| error.to_string())?;
            true
        } else { false }
    } else { false };
    #[cfg(not(target_os = "android"))]
    if !api_key_available {
        if let Ok(entry) = Entry::new(SERVICE_NAME, "env:default") {
            match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => (),
                Err(error) => return Err(error.to_string()),
            }
        }
    }
    #[cfg(target_os = "android")]
    let api_key_available = false;

    if provider.is_none() && base_url.is_none() && model.is_none() && !api_key_available
        && temperature.is_none() && max_tokens.is_none() && timeout_ms.is_none() && custom_headers.is_empty() {
        return Ok(None);
    }

    Ok(Some(NativeConfig {
        provider, base_url, model, temperature, max_tokens, timeout_ms, custom_headers, api_key_available,
    }))
}

#[cfg(target_os = "windows")]
mod desktop_workspace;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_http::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android_secure::init()).plugin(android_workspace::init()).plugin(android_device::init()).invoke_handler(tauri::generate_handler![set_secret, get_secret, delete_secret, has_secret, secret_auth_status, set_secret_auth, load_env_config, workspace_read_only, device_tool]);
    #[cfg(target_os = "windows")]
    let builder = builder.manage(desktop_workspace::DesktopWorkspace::default())
        .invoke_handler(tauri::generate_handler![set_secret, get_secret, delete_secret, load_env_config, desktop_workspace::desktop_workspace]);
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    let builder = builder.invoke_handler(tauri::generate_handler![set_secret, get_secret, delete_secret, load_env_config]);
    builder
        .run(tauri::generate_context!())
        .expect("error while running Assis");
}
