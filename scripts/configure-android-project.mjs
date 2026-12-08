import fs from 'node:fs/promises';
import path from 'node:path';

const projectRoot = process.env.TAURI_ANDROID_PROJECT_PATH
  ? path.resolve(process.env.TAURI_ANDROID_PROJECT_PATH)
  : path.resolve('apps/desktop/src-tauri/gen/android');
const gradleFile = path.join(projectRoot, 'app', 'build.gradle.kts');
const manifestFile = path.join(projectRoot, 'app', 'src', 'main', 'AndroidManifest.xml');

function replaceOrInsertTopLevelSdk(source, key, value, blockStart) {
  const expression = new RegExp(`(^\\s*${key}\\s*=\\s*)\\d+`, 'm');
  if (expression.test(source)) return source.replace(expression, `$1${value}`);
  const start = source.indexOf(blockStart);
  if (start < 0) throw new Error(`Could not find ${blockStart} in ${gradleFile}`);
  const open = source.indexOf('{', start);
  if (open < 0) throw new Error(`Malformed ${blockStart} in ${gradleFile}`);
  return `${source.slice(0, open + 1)}\n        ${key} = ${value}${source.slice(open + 1)}`;
}

let gradle = await fs.readFile(gradleFile, 'utf8');
const compileSdkBlock = /compileSdk\s*\{[\s\S]*?^\s*\}/m;
if (compileSdkBlock.test(gradle)) {
  gradle = gradle.replace(compileSdkBlock, 'compileSdk = 37');
} else {
  gradle = replaceOrInsertTopLevelSdk(gradle, 'compileSdk', 37, 'android');
}
gradle = replaceOrInsertTopLevelSdk(gradle, 'targetSdk', 37, 'defaultConfig');
gradle = replaceOrInsertTopLevelSdk(gradle, 'minSdk', 24, 'defaultConfig');

// Keep the app ID stable even if a future template changes its default.
const appId = 'com.forgeai.app';
const applicationId = /^\s*applicationId\s*=\s*"[^"]+"/m;
if (applicationId.test(gradle)) {
  gradle = gradle.replace(applicationId, `        applicationId = "${appId}"`);
} else {
  const defaultConfig = gradle.indexOf('defaultConfig');
  const open = gradle.indexOf('{', defaultConfig);
  if (defaultConfig < 0 || open < 0) throw new Error('Could not find defaultConfig block to set applicationId.');
  gradle = `${gradle.slice(0, open + 1)}\n        applicationId = "${appId}"${gradle.slice(open + 1)}`;
}

const signingEnabled = process.env.ANDROID_SIGNING_ENABLED === 'true';
if (signingEnabled) {
  const required = ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
  for (const key of required) if (!process.env[key]) throw new Error(`Missing signing environment variable: ${key}`);
  const propsFile = path.join(projectRoot, 'keystore.properties');
  const escape = (value) => String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:').replaceAll('=', '\\=');
  await fs.writeFile(propsFile, [
    `storeFile=${escape(process.env.ANDROID_KEYSTORE_PATH)}`,
    `storePassword=${escape(process.env.ANDROID_KEYSTORE_PASSWORD)}`,
    `keyAlias=${escape(process.env.ANDROID_KEY_ALIAS)}`,
    `keyPassword=${escape(process.env.ANDROID_KEY_PASSWORD)}`,
    '',
  ].join('\n'), { mode: 0o600 });

  if (!gradle.includes('create("forgeAiRelease")')) {
    gradle = gradle.replace(/^import .*$/m, (line) => line).replace(
      /^plugins\s*\{/m,
      'import java.io.FileInputStream\nimport java.util.Properties\n\nplugins {'
    );
    const androidOpen = gradle.indexOf('android {');
    if (androidOpen < 0) throw new Error('Could not find android block for release signing configuration.');
    const androidBrace = androidOpen + 'android {'.length;
    const signingBlock = `\n    signingConfigs {\n        create("forgeAiRelease") {\n            val propertiesFile = rootProject.file("keystore.properties")\n            val properties = Properties()\n            properties.load(FileInputStream(propertiesFile))\n            storeFile = file(properties["storeFile"] as String)\n            storePassword = properties["storePassword"] as String\n            keyAlias = properties["keyAlias"] as String\n            keyPassword = properties["keyPassword"] as String\n        }\n    }\n`;
    gradle = `${gradle.slice(0, androidBrace)}${signingBlock}${gradle.slice(androidBrace)}`;
  }
  const releaseBlock = /getByName\("release"\)\s*\{/m;
  if (releaseBlock.test(gradle)) {
    gradle = gradle.replace(releaseBlock, (match) => `${match}\n            signingConfig = signingConfigs.getByName("forgeAiRelease")`);
  } else {
    const buildTypes = gradle.indexOf('buildTypes {');
    if (buildTypes < 0) throw new Error('Could not find buildTypes block to attach release signing configuration.');
    const open = gradle.indexOf('{', buildTypes);
    gradle = `${gradle.slice(0, open + 1)}\n        getByName("release") { signingConfig = signingConfigs.getByName("forgeAiRelease") }${gradle.slice(open + 1)}`;
  }
}

await fs.writeFile(gradleFile, gradle);
let manifest = await fs.readFile(manifestFile, 'utf8');
if (!manifest.includes('android.permission.INTERNET')) {
  manifest = manifest.replace(/<manifest([^>]*)>/, '<manifest$1>\n    <uses-permission android:name="android.permission.INTERNET" />');
}
await fs.writeFile(manifestFile, manifest);

for (const [label, expected] of [
  ['applicationId', `applicationId = "${appId}"`],
  ['compileSdk', 'compileSdk = 37'],
  ['targetSdk', 'targetSdk = 37'],
  ['minSdk', 'minSdk = 24'],
]) {
  if (!gradle.includes(expected)) throw new Error(`Android project verification failed: ${label} was not configured.`);
}
if (!manifest.includes('android.permission.INTERNET')) throw new Error('Android INTERNET permission was not added.');
console.log(`Android project configured: ${appId}, minSdk 24, targetSdk 37, compileSdk 37, signing=${signingEnabled}`);
