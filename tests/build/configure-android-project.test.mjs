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
  assert.match(manifest, /android\.permission\.INTERNET/);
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
  assert.match(gradle, /signingConfig = signingConfigs\.getByName\("forgeAiRelease"\)/);
});
