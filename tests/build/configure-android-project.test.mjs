import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(repoRoot, 'scripts/configure-android-project.mjs');

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forgeai-android-gradle-'));
  const app = path.join(root, 'app');
  await fs.mkdir(path.join(app, 'src', 'main'), { recursive: true });
  await fs.writeFile(path.join(app, 'build.gradle.kts'), `plugins {\n    id("com.android.application")\n}\n\nandroid {\n    namespace = "org.example.old"\n    compileSdk = 35\n    ndkVersion = libs.versions.androidNdk.get()\n    defaultConfig {\n        applicationId = libs.versions.applicationId.get()\n        minSdk = libs.versions.minSdk.get()\n        targetSdk = libs.versions.targetSdk.get()\n    }\n    buildTypes {\n        getByName("release") { }\n    }\n}\n`);
  await fs.writeFile(path.join(app, 'src', 'main', 'AndroidManifest.xml'), '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application /></manifest>');
  return root;
}

test('Android CI preparation sets stable app id, SDK levels and INTERNET permission', async (t) => {
  const root = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [script], {
    cwd: repoRoot,
    env: { ...process.env, TAURI_ANDROID_PROJECT_PATH: root, ANDROID_SIGNING_ENABLED: 'false' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const gradle = await fs.readFile(path.join(root, 'app', 'build.gradle.kts'), 'utf8');
  const manifest = await fs.readFile(path.join(root, 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.match(gradle, /namespace = "com\.forgeai\.app"/);
  assert.match(gradle, /applicationId = "com\.forgeai\.app"/);
  assert.match(gradle, /compileSdk = 36/);
  assert.match(gradle, /targetSdk = 36/);
  assert.match(gradle, /minSdk = 24/);
  assert.match(gradle, /ndkVersion = "30\.0\.16248370"/);
  assert.match(gradle, /signingConfig = signingConfigs\.getByName\("debug"\)/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android\.permission\.USE_BIOMETRIC/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/forge_data_extraction"/);
  assert.match(gradle, /androidx\.biometric:biometric:1\.1\.0/);
  const kotlin = await fs.readFile(path.join(root, 'app/src/main/java/com/forgeai/app/SecureStorePlugin.kt'), 'utf8');
  assert.match(kotlin, /class SecureStorePlugin/);
  assert.match(kotlin, /noBackupFilesDir/);
  assert.match(kotlin, /AES\/GCM\/NoPadding/);
  const persian = await fs.readFile(path.join(root, 'app/src/main/res/values-fa/forge_secure_strings.xml'), 'utf8');
  for (const name of ['app_name', 'main_activity_title', 'forge_secure_prompt']) {
    assert.equal((persian.match(new RegExp('<string name="' + name + '">[^<]+</string>', 'g')) ?? []).length, 1, 'Missing or duplicate Persian resource: ' + name);
  }
  const rules = await fs.readFile(path.join(root, 'app/src/main/res/xml/forge_data_extraction.xml'), 'utf8');
  assert.match(rules, /<cloud-backup>.*<exclude/);
  assert.match(rules, /<device-transfer>.*<exclude/);
  const rust = await fs.readFile(path.join(repoRoot, 'apps/desktop/src-tauri/src/lib.rs'), 'utf8');
  assert.match(rust, /register_android_plugin\("com\.forgeai\.app", "SecureStorePlugin"\)/);
  assert.match(rust, /builder\.plugin\(android_secure::init\(\)\)/);
  for (const name of ['SafWorkspacePlugin.kt', 'SafPolicy.kt', 'SafVersionCache.kt', 'SafEditPolicy.kt']) {
    assert.equal(await fs.readFile(path.join(root, 'app/src/main/java/com/forgeai/app', name), 'utf8'), await fs.readFile(path.join(repoRoot, 'apps/desktop/src-tauri/android-workspace', name), 'utf8'));
  }
  assert.match(rust, /register_android_plugin\("com\.forgeai\.app", "SafWorkspacePlugin"\)/);
  assert.match(rust, /"editSnapshot" \| "chooseCopyDestination" \| "commitCopy" \| "cancelCopy" \| "recoverySnapshot" \| "discardRecovery"/);
  const workspace = await fs.readFile(path.join(root, 'app/src/main/java/com/forgeai/app/SafWorkspacePlugin.kt'), 'utf8');
  assert.match(workspace, /if \(plan.original\) Intent.ACTION_OPEN_DOCUMENT else Intent.ACTION_CREATE_DOCUMENT/);
  assert.match(workspace, /DocumentsContract.getDocumentId\(uri\) != plan.sourceId/);
  assert.match(workspace, /keepRecovery\(plan.sourceAuthority, plan.sourceId, before, plan.beforeHash\)/);
  assert.match(workspace, /stream.channel.tryLock\(\)/);
  assert.match(workspace, /Os.fsync\(fd\)/);
  assert.equal((manifest.match(/android\.permission\.READ_CONTACTS/g) ?? []).length, 1);
  for (const name of ['DevicePolicy.kt', 'DeviceToolsPlugin.kt', 'VoicePolicy.kt', 'ForegroundVoice.kt', 'AssistantService.kt', 'AssistantTile.kt', 'OverlayActivity.kt', 'AssistantTools.kt', 'TermuxPolicy.kt', 'OrganizerPolicy.kt', 'SafOrganizer.kt', 'AllFiles.kt']) {
    assert.equal(await fs.readFile(path.join(root, 'app/src/main/java/com/forgeai/app', name), 'utf8'), await fs.readFile(path.join(repoRoot, 'apps/desktop/src-tauri/android-device', name), 'utf8'));
  }
  assert.match(rust, /register_android_plugin\("com\.forgeai\.app", "DeviceToolsPlugin"\)/);
  assert.equal((manifest.match(/android\.permission\.RECORD_AUDIO/g) ?? []).length, 1);
  assert.match(manifest, /android\.speech\.RecognitionService/);
  assert.match(manifest, /android\.intent\.action\.TTS_SERVICE/);
  assert.equal((manifest.match(/android\.permission\.CALL_PHONE/g) ?? []).length, 1);
  assert.equal((manifest.match(/android\.permission\.WRITE_CONTACTS/g) ?? []).length, 1);
  assert.equal((manifest.match(/<queries>[\s\S]*?<intent><action android:name="android\.intent\.action\.MAIN" \/><category android:name="android\.intent\.category\.LAUNCHER" \/><\/intent>/g) ?? []).length, 1);
  assert.doesNotMatch(manifest, /QUERY_ALL_PACKAGES/);
  assert.match(manifest, /android:name="android\.hardware\.telephony" android:required="false"/);
  assert.equal((manifest.match(/com\.termux\.permission\.RUN_COMMAND/g) ?? []).length, 1);
  assert.match(manifest, /<package android:name="com\.termux"/);
  assert.match(manifest, /MANAGE_EXTERNAL_STORAGE/); // Owner decision: one-time all-files access.
  assert.doesNotMatch(manifest, /READ_CALL_LOG|WRITE_CALL_LOG/);
});


test('Android CI preparation replaces nested compileSdk release DSL safely', async (t) => {
  const root = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gradlePath = path.join(root, 'app', 'build.gradle.kts');
  let gradle = await fs.readFile(gradlePath, 'utf8');
  gradle = gradle.replace('compileSdk = 35', `compileSdk {
        version = release(36) {
            minorApiLevel = 1
        }
    }`);
  await fs.writeFile(gradlePath, gradle);
  const result = spawnSync(process.execPath, [script], {
    cwd: repoRoot,
    env: { ...process.env, TAURI_ANDROID_PROJECT_PATH: root, ANDROID_SIGNING_ENABLED: 'false' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const updated = await fs.readFile(gradlePath, 'utf8');
  assert.match(updated, /compileSdk = 36/);
  assert.equal((updated.match(/compileSdk/g) ?? []).length, 1);
  assert.equal((updated.match(/{/g) ?? []).length, (updated.match(/}/g) ?? []).length, 'Gradle braces remain balanced');
});

test('Android CI preparation adds separate release signing properties when configured', async (t) => {
  const root = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gradlePath = path.join(root, 'app', 'build.gradle.kts');
  await fs.writeFile(gradlePath, 'import java.util.Properties\n\n' + await fs.readFile(gradlePath, 'utf8'));
  const keystore = path.join(root, 'upload-key.jks');
  await fs.writeFile(keystore, 'fixture-only-not-a-real-keystore');
  const result = spawnSync(process.execPath, [script], {
    cwd: repoRoot,
    env: {
      ...process.env,
      TAURI_ANDROID_PROJECT_PATH: root,
      ANDROID_SIGNING_ENABLED: 'true',
      ANDROID_KEYSTORE_PATH: keystore,
      ANDROID_KEYSTORE_PASSWORD: 'store-pass',
      ANDROID_KEY_ALIAS: 'upload',
      ANDROID_KEY_PASSWORD: 'key-pass',
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const properties = await fs.readFile(path.join(root, 'keystore.properties'), 'utf8');
  const gradle = await fs.readFile(path.join(root, 'app', 'build.gradle.kts'), 'utf8');
  assert.match(properties, /storePassword=store-pass/);
  assert.match(properties, /keyPassword=key-pass/);
  assert.match(gradle, /create\("forgeAiRelease"\)/);
  assert.equal((gradle.match(/^import java\.util\.Properties$/gm) ?? []).length, 1);
  assert.match(gradle, /FileInputStream\(propertiesFile\)\.use \{ properties\.load\(it\) \}/);
  assert.match(gradle, /signingConfig = signingConfigs\.getByName\("forgeAiRelease"\)/);
});


test('phone and tablet manifest removes TV launcher without dropping mobile launcher or deep links', async (t) => {
  const root = await fixture();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const target = path.join(root, 'app/src/main/AndroidManifest.xml');
  await fs.writeFile(target, '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-feature android:name="android.software.leanback" android:required="false"/><application><activity android:name=".MainActivity"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/><category android:name="android.intent.category.LEANBACK_LAUNCHER"/></intent-filter><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LEANBACK_LAUNCHER"/></intent-filter><intent-filter><action android:name="android.intent.action.VIEW"/><category android:name="android.intent.category.DEFAULT"/><data android:scheme="forgeai"/></intent-filter></activity></application></manifest>');
  const run = () => spawnSync(process.execPath, [script], { cwd: repoRoot, env: { ...process.env, TAURI_ANDROID_PROJECT_PATH: root, ANDROID_SIGNING_ENABLED: 'false' }, encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const manifest = await fs.readFile(target, 'utf8');
  assert.doesNotMatch(manifest, /LEANBACK_LAUNCHER|android\.software\.leanback/);
  assert.equal((manifest.match(/<intent-filter>/g) ?? []).length, 3); // launcher, deep link and the quick-settings tile
  assert.match(manifest, /android\.service\.quicksettings\.action\.QS_TILE/);
  assert.match(manifest, /android:name="\.OverlayActivity"/);
  assert.match(manifest, /android\.intent\.category\.LAUNCHER/);
  assert.match(manifest, /android:scheme="forgeai"/);
  assert.match(manifest, /android:name="android\.hardware\.microphone" android:required="false"/);
  const again = run();
  assert.equal(again.status, 0, again.stderr || again.stdout);
  assert.equal(await fs.readFile(target, 'utf8'), manifest);
});
