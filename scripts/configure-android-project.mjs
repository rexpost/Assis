import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { javaPropertyValue } from './android-signing.mjs';

const projectRoot = process.env.TAURI_ANDROID_PROJECT_PATH
  ? path.resolve(process.env.TAURI_ANDROID_PROJECT_PATH)
  : path.resolve('apps/desktop/src-tauri/gen/android');
const gradleFile = path.join(projectRoot, 'app', 'build.gradle.kts');
const manifestFile = path.join(projectRoot, 'app', 'src', 'main', 'AndroidManifest.xml');

function findMatchingBrace(source, openIndex) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; index += 1; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`Unbalanced Gradle block in ${gradleFile}`);
}

function replaceSdkBlock(source, key, value) {
  const match = new RegExp(`\\b${key}\\s*\\{`).exec(source);
  if (!match) return null;
  const open = source.indexOf('{', match.index);
  const close = findMatchingBrace(source, open);
  return `${source.slice(0, match.index)}${key} = ${value}${source.slice(close + 1)}`;
}

function replaceOrInsertTopLevelSdk(source, key, value, blockStart) {
  const expression = new RegExp(`(^\\s*${key}\\s*=)\\s*.*$`, 'm');
  if (expression.test(source)) return source.replace(expression, `$1 ${value}`);
  const start = source.indexOf(`${blockStart} {`);
  if (start < 0) throw new Error(`Could not find ${blockStart} block in ${gradleFile}`);
  const open = source.indexOf('{', start);
  return `${source.slice(0, open + 1)}\n        ${key} = ${value}${source.slice(open + 1)}`;
}

let gradle = await fs.readFile(gradleFile, 'utf8');
const compileSdkReplacement = replaceSdkBlock(gradle, 'compileSdk', 36);
if (compileSdkReplacement !== null) {
  gradle = compileSdkReplacement;
} else {
  gradle = replaceOrInsertTopLevelSdk(gradle, 'compileSdk', 36, 'android');
}
gradle = replaceOrInsertTopLevelSdk(gradle, 'targetSdk', 36, 'defaultConfig');
gradle = replaceOrInsertTopLevelSdk(gradle, 'minSdk', 24, 'defaultConfig');
const ndkVersion = /^\s*ndkVersion\s*=.*$/m;
if (ndkVersion.test(gradle)) {
  gradle = gradle.replace(ndkVersion, '        ndkVersion = "30.0.16248370"');
} else {
  const androidBlock = gradle.indexOf('android {');
  const open = androidBlock < 0 ? -1 : gradle.indexOf('{', androidBlock);
  if (open < 0) throw new Error('Could not find android block to set NDK version.');
  gradle = `${gradle.slice(0, open + 1)}\n        ndkVersion = "30.0.16248370"${gradle.slice(open + 1)}`;
}

// Keep both the Gradle namespace and installed package ID stable.
const appId = 'com.forgeai.app';
const namespace = /^\s*namespace\s*=.*$/m;
if (namespace.test(gradle)) {
  gradle = gradle.replace(namespace, `    namespace = "${appId}"`);
} else {
  const androidBlock = gradle.indexOf('android {');
  const open = androidBlock < 0 ? -1 : gradle.indexOf('{', androidBlock);
  if (open < 0) throw new Error('Could not find android block to set namespace.');
  gradle = `${gradle.slice(0, open + 1)}\n    namespace = "${appId}"${gradle.slice(open + 1)}`;
}
const applicationId = /^\s*applicationId\s*=.*$/m;
if (applicationId.test(gradle)) {
  gradle = gradle.replace(applicationId, `        applicationId = "${appId}"`);
} else {
  const defaultConfig = gradle.indexOf('defaultConfig {');
  const open = defaultConfig < 0 ? -1 : gradle.indexOf('{', defaultConfig);
  if (open < 0) throw new Error('Could not find defaultConfig block to set applicationId.');
  gradle = `${gradle.slice(0, open + 1)}\n        applicationId = "${appId}"${gradle.slice(open + 1)}`;
}

const signingEnabled = process.env.ANDROID_SIGNING_ENABLED === 'true';
if (signingEnabled) {
  const required = ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
  for (const key of required) if (!process.env[key]) throw new Error(`Missing signing environment variable: ${key}`);
  const propsFile = path.join(projectRoot, 'keystore.properties');
  await fs.writeFile(propsFile, [
    `storeFile=${javaPropertyValue(process.env.ANDROID_KEYSTORE_PATH)}`,
    `storePassword=${javaPropertyValue(process.env.ANDROID_KEYSTORE_PASSWORD)}`,
    `keyAlias=${javaPropertyValue(process.env.ANDROID_KEY_ALIAS)}`,
    `keyPassword=${javaPropertyValue(process.env.ANDROID_KEY_PASSWORD)}`,
    '',
  ].join('\n'), { mode: 0o600 });

  if (!gradle.includes('create("forgeAiRelease")')) {
    const imports = ['java.io.FileInputStream', 'java.util.Properties'].filter(name =>
      !gradle.split(/\r?\n/).some(line => line.trim() === `import ${name}`));
    if (imports.length) gradle = `${imports.map(name => `import ${name}`).join('\n')}\n${gradle}`;
    const androidOpen = gradle.indexOf('android {');
    if (androidOpen < 0) throw new Error('Could not find android block for release signing configuration.');
    const androidBrace = androidOpen + 'android {'.length;
    const signingBlock = `\n    signingConfigs {\n        create("forgeAiRelease") {\n            val propertiesFile = rootProject.file("keystore.properties")\n            val properties = Properties()\n            FileInputStream(propertiesFile).use { properties.load(it) }\n            storeFile = file(properties["storeFile"] as String)\n            storePassword = properties["storePassword"] as String\n            keyAlias = properties["keyAlias"] as String\n            keyPassword = properties["keyPassword"] as String\n        }\n    }\n`;
    gradle = `${gradle.slice(0, androidBrace)}${signingBlock}${gradle.slice(androidBrace)}`;
  }
  const releaseBlock = /getByName\("release"\)\s*\{/m;
  if (!gradle.includes('signingConfig = signingConfigs.getByName("forgeAiRelease")') && releaseBlock.test(gradle)) {
    gradle = gradle.replace(releaseBlock, (match) => `${match}\n            signingConfig = signingConfigs.getByName("forgeAiRelease")`);
  } else if (!gradle.includes('signingConfig = signingConfigs.getByName("forgeAiRelease")')) {
    const buildTypes = gradle.indexOf('buildTypes {');
    if (buildTypes < 0) throw new Error('Could not find buildTypes block to attach release signing configuration.');
    const open = gradle.indexOf('{', buildTypes);
    gradle = `${gradle.slice(0, open + 1)}\n        getByName("release") { signingConfig = signingConfigs.getByName("forgeAiRelease") }${gradle.slice(open + 1)}`;
  }
} else {
  // Use an optimized release build signed by the local testing key.
  const releaseBlock = /getByName\("release"\)\s*\{/m;
  const signing = 'signingConfig = signingConfigs.getByName("debug")';
  if (!releaseBlock.test(gradle)) throw new Error('Could not locate Android release build type.');
  const match = releaseBlock.exec(gradle);
  const open = match.index + match[0].length - 1;
  const close = findMatchingBrace(gradle, open);
  const body = gradle.slice(open + 1, close);
  if (!body.includes(signing)) {
    if (/\bsigningConfig\s*=/.test(body)) throw new Error('Unexpected release signing configuration.');
    gradle = `${gradle.slice(0, open + 1)}\n            ${signing}\n${gradle.slice(open + 1)}`;
  }
}

// Source is checked in outside gen/android so Tauri init cannot erase it.
const biometric = 'implementation("androidx.biometric:biometric:1.1.0")';
if (!gradle.includes(biometric)) {
  if (/\bdependencies\s*\{/.test(gradle)) gradle = gradle.replace(/\bdependencies\s*\{/, match => `${match}\n    ${biometric}`);
  else gradle += `\n dependencies { ${biometric} }\n`;
}
const main = path.join(projectRoot, 'app', 'src', 'main');
const kotlin = path.join(main, 'java', 'com', 'forgeai', 'app');
await fs.mkdir(kotlin, { recursive: true });
await fs.copyFile(fileURLToPath(new URL('../apps/desktop/src-tauri/android-secure-store/SecureStorePlugin.kt', import.meta.url)), path.join(kotlin, 'SecureStorePlugin.kt'));
for (const name of ['SafPolicy.kt', 'SafVersionCache.kt', 'SafEditPolicy.kt', 'SafWorkspacePlugin.kt']) {
  await fs.copyFile(fileURLToPath(new URL(`../apps/desktop/src-tauri/android-workspace/${name}`, import.meta.url)), path.join(kotlin, name));
}
for (const name of ['DevicePolicy.kt', 'DeviceToolsPlugin.kt', 'VoicePolicy.kt', 'ForegroundVoice.kt', 'AssistantService.kt', 'AssistantTile.kt', 'OverlayActivity.kt', 'AssistantTools.kt', 'BilingualMatch.kt', 'TermuxPolicy.kt', 'OrganizerPolicy.kt', 'SafOrganizer.kt', 'AllFiles.kt']) {
  await fs.copyFile(fileURLToPath(new URL(`../apps/desktop/src-tauri/android-device/${name}`, import.meta.url)), path.join(kotlin, name));
}
for (const [folder, filename, content] of [
  ['values', 'forge_secure_strings.xml', '<resources><string name="forge_secure_prompt">Unlock Assis saved credentials</string></resources>'],
  ['values-fa', 'forge_secure_strings.xml', '<resources><string name="app_name">Assis</string><string name="main_activity_title">Assis</string><string name="forge_secure_prompt">باز کردن قفل اطلاعات ورود ذخیره‌شده Assis</string></resources>'],
  ['xml', 'forge_data_extraction.xml', '<data-extraction-rules><cloud-backup><exclude domain="root" path="no_backup/secure-store-v1"/><exclude domain="root" path="app_webview"/></cloud-backup><device-transfer><exclude domain="root" path="no_backup/secure-store-v1"/><exclude domain="root" path="app_webview"/></device-transfer></data-extraction-rules>'],
  ['xml', 'forge_backup.xml', '<full-backup-content><exclude domain="root" path="no_backup/secure-store-v1"/><exclude domain="root" path="app_webview"/></full-backup-content>'],
]) {
  const destination = path.join(main, 'res', folder);
  await fs.mkdir(destination, { recursive: true });
  await fs.writeFile(path.join(destination, filename), content);
}
await fs.writeFile(gradleFile, gradle);
let manifest = await fs.readFile(manifestFile, 'utf8');
// Assis targets phones and tablets, not Android TV. Tauri's generated
// launcher template may advertise Leanback. Preserve normal launcher and
// deep-link filters; remove only TV launcher declarations.
manifest = manifest.replace(/<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>/g, filter => {
  if (!/<category\b[^>]*android:name\s*=\s*["']android\.intent\.category\.LEANBACK_LAUNCHER["'][^>]*\/>/.test(filter)) return filter;
  const cleaned = filter.replace(/<category\b[^>]*android:name\s*=\s*["']android\.intent\.category\.LEANBACK_LAUNCHER["'][^>]*\/>\s*/g, '');
  return /<category\b/.test(cleaned) ? cleaned : '';
});
manifest = manifest.replace(/<uses-feature\b[^>]*android:name\s*=\s*["']android\.software\.leanback["'][^>]*\/>\s*/g, '');
if (!manifest.includes('android.permission.INTERNET')) {
  manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.INTERNET" />');
}
if (!manifest.includes('android.permission.USE_BIOMETRIC')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.USE_BIOMETRIC" />');
if (!manifest.includes('android.permission.READ_CONTACTS')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.READ_CONTACTS" />');
if (!manifest.includes('android.permission.WRITE_CONTACTS')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.WRITE_CONTACTS" />');
if (!manifest.includes('android.permission.RECORD_AUDIO')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />');
if (!manifest.includes('android.permission.CALL_PHONE')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.CALL_PHONE" />');
if (!manifest.includes('android.permission.ANSWER_PHONE_CALLS')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.ANSWER_PHONE_CALLS" />');
for (const permission of ['android.permission.MANAGE_EXTERNAL_STORAGE', 'android.permission.SEND_SMS', 'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MICROPHONE', 'android.permission.POST_NOTIFICATIONS', 'android.permission.WAKE_LOCK']) {
  if (!manifest.includes(permission)) manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    <uses-permission android:name="${permission}" />`);
}
if (!manifest.includes('.AssistantTile')) manifest = manifest.replace('</application>', '    <service android:name=".AssistantTile" android:exported="true" android:label="Assis" android:icon="@mipmap/ic_launcher" android:permission="android.permission.BIND_QUICK_SETTINGS_TILE">\n        <intent-filter><action android:name="android.service.quicksettings.action.QS_TILE" /></intent-filter>\n    </service>\n    <activity android:name=".OverlayActivity" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:excludeFromRecents="true" android:taskAffinity="" android:launchMode="singleTask" android:windowSoftInputMode="adjustResize" />\n    </application>');
if (!manifest.includes('.AssistantService')) manifest = manifest.replace('</application>', '    <service android:name=".AssistantService" android:exported="false" android:foregroundServiceType="microphone" />\n    </application>');
for (const legacy of ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) {
  if (!manifest.includes(`android.permission.${legacy}`)) manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    <uses-permission android:name="android.permission.${legacy}" android:maxSdkVersion="29" />`);
}
if (!manifest.includes('com.termux.permission.RUN_COMMAND')) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="com.termux.permission.RUN_COMMAND" />');
if (!manifest.includes('android:name="com.termux"')) {
  const query = '<package android:name="com.termux" />';
  if (/<queries\b[^>]*\/>/.test(manifest)) manifest = manifest.replace(/<queries\b[^>]*\/>/, `<queries>${query}</queries>`);
  else if (/<\/queries>/.test(manifest)) manifest = manifest.replace('</queries>', `${query}</queries>`);
  else manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    <queries>${query}</queries>`);
}
if (!/<queries\b[\s\S]*?<intent>[\s\S]*?android\.intent\.category\.LAUNCHER[\s\S]*?<\/queries>/.test(manifest)) {
  const query = '<intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent>';
  if (/<queries\b[^>]*\/>/.test(manifest)) manifest = manifest.replace(/<queries\b[^>]*\/>/, `<queries>${query}</queries>`);
  else if (/<\/queries>/.test(manifest)) manifest = manifest.replace('</queries>', `${query}</queries>`);
  else manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    <queries>${query}</queries>`);
}
for (const feature of ['android.hardware.telephony', 'android.hardware.microphone']) {
  if (!manifest.includes(feature)) manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-feature android:name="' + feature + '" android:required="false" />');
}
for (const action of ['android.speech.RecognitionService', 'android.intent.action.TTS_SERVICE']) {
  if (manifest.includes(action)) continue;
  const query = `<intent><action android:name="${action}" /></intent>`;
  if (/<queries\b[^>]*\/>/.test(manifest)) manifest = manifest.replace(/<queries\b[^>]*\/>/, `<queries>${query}</queries>`);
  else if (/<\/queries>/.test(manifest)) manifest = manifest.replace('</queries>', `${query}</queries>`);
  else manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    <queries>${query}</queries>`);
}
manifest = manifest.replace(/<application\b([^>]*?)(\/?)>/, (_, attrs, close) => {
  const cleaned = attrs.replace(/\s+android:(?:dataExtractionRules|fullBackupContent)="[^"]*"/g, '');
  return `<application${cleaned} android:dataExtractionRules="@xml/forge_data_extraction" android:fullBackupContent="@xml/forge_backup"${close}>`;
});
await fs.writeFile(manifestFile, manifest);

for (const [label, expected] of [
  ['namespace', `namespace = "${appId}"`],
  ['applicationId', `applicationId = "${appId}"`],
  ['compileSdk', 'compileSdk = 36'],
  ['targetSdk', 'targetSdk = 36'],
  ['minSdk', 'minSdk = 24'],
  ['ndkVersion', 'ndkVersion = "30.0.16248370"'],
]) {
  if (!gradle.includes(expected)) throw new Error(`Android project verification failed: ${label} was not configured.`);
}
if (!manifest.includes('android.permission.INTERNET')) throw new Error('Android INTERNET permission was not added.');
console.log(`Android project configured: ${appId}, minSdk 24, targetSdk 36, compileSdk 36, signing=${signingEnabled}`);
