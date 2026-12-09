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

#[cfg(target_os = "android")]
#[tauri::command]
fn set_secret(_key: String, _value: String) -> Result<(), String> {
    Err("Secure Android Keystore integration is not configured; secrets are memory-only on Android.".into())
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

#[cfg(target_os = "android")]
#[tauri::command]
fn get_secret(_key: String) -> Result<Option<String>, String> {
    Err("Secure Android Keystore integration is not configured; secrets are memory-only on Android.".into())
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
#[tauri::command]
fn delete_secret(_key: String) -> Result<(), String> {
    Err("Secure Android Keystore integration is not configured; secrets are memory-only on Android.".into())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![set_secret, get_secret, delete_secret, load_env_config])
        .run(tauri::generate_context!())
        .expect("error while running ForgeAI");
}
