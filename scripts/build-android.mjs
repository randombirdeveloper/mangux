import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const env = {
  ...(existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {}),
  ...process.env,
  EXPO_PUBLIC_APP_ENV: 'production',
  EXPO_PUBLIC_CATALOG_MODE: 'remote',
  EXPO_NO_TELEMETRY: '1',
  NODE_ENV: 'production',
};

for (const key of [
  'EXPO_PUBLIC_CATALOG_API_URL',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
]) {
  if (!env[key]?.trim()) {
    throw new Error(`Production Android build requires ${key}.`);
  }
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], projectRoot);
run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', [
  ':app:assembleRelease',
  '-Pmangux.splitApks=true',
  '--max-workers=2',
  '--console=plain',
], path.join(projectRoot, 'android'));

const { version } = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const outputDir = path.join(projectRoot, 'releases', `v${version}-optimized`);
mkdirSync(outputDir, { recursive: true });
const files = [
  ...['arm64-v8a', 'armeabi-v7a', 'x86_64'].map((abi) => ({
    source: `apk/release/app-${abi}-release.apk`,
    name: `mangux-v${version}-${abi}-release.apk`,
  })),
];
const artifacts = files.map(({ source, name }) => {
  const artifactPath = path.join(outputDir, name);
  copyFileSync(path.join(projectRoot, 'android/app/build/outputs', source), artifactPath);
  const contents = readFileSync(artifactPath);
  return { file: name, bytes: contents.length, sha256: createHash('sha256').update(contents).digest('hex') };
});
run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', [
  ':app:assembleRelease',
  ':app:bundleRelease',
  '-Pmangux.splitApks=false',
  '--max-workers=2',
  '--console=plain',
], path.join(projectRoot, 'android'));
const universalName = `mangux-v${version}-universal-release.apk`;
const universalPath = path.join(outputDir, universalName);
copyFileSync(path.join(projectRoot, 'android/app/build/outputs/apk/release/app-release.apk'), universalPath);
const universal = readFileSync(universalPath);
artifacts.push({ file: universalName, bytes: universal.length, sha256: createHash('sha256').update(universal).digest('hex') });
const bundleName = `mangux-v${version}-release.aab`;
const bundlePath = path.join(outputDir, bundleName);
copyFileSync(path.join(projectRoot, 'android/app/build/outputs/bundle/release/app-release.aab'), bundlePath);
const bundle = readFileSync(bundlePath);
artifacts.push({ file: bundleName, bytes: bundle.length, sha256: createHash('sha256').update(bundle).digest('hex') });
writeFileSync(path.join(outputDir, 'SHA256SUMS.txt'), artifacts.map((a) => `${a.sha256}  ${a.file}`).join('\n') + '\n');
writeFileSync(path.join(outputDir, 'manifest.json'), JSON.stringify({ version, artifacts }, null, 2) + '\n');
console.log(JSON.stringify({ outputDir, artifacts }, null, 2));
