import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const localesDir = path.join(rootDir, 'src', 'i18n', 'locales');
const requiredNamespaces = [
  'common',
  'navigation',
  'catalog',
  'search',
  'library',
  'auth',
  'profile',
  'stats',
  'settings',
  'errors',
  'credits',
  'legal',
  'tierLists',
];

function flatten(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flatten(v, next));
    } else {
      out[next] = String(v);
    }
  }
  return out;
}

function extractVars(text) {
  const vars = new Set();
  const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let m = re.exec(text);
  while (m !== null) {
    vars.add(m[1]);
    m = re.exec(text);
  }
  return [...vars].sort();
}

const errors = [];

for (const ns of requiredNamespaces) {
  const trPath = path.join(localesDir, 'tr', `${ns}.json`);
  const enPath = path.join(localesDir, 'en', `${ns}.json`);
  if (!fs.existsSync(trPath)) {
    errors.push(`Missing TR namespace file: ${trPath}`);
    continue;
  }
  if (!fs.existsSync(enPath)) {
    errors.push(`Missing EN namespace file: ${enPath}`);
    continue;
  }
  const trFlat = flatten(JSON.parse(fs.readFileSync(trPath, 'utf8')));
  const enFlat = flatten(JSON.parse(fs.readFileSync(enPath, 'utf8')));

  const trKeys = Object.keys(trFlat).sort();
  const enKeys = Object.keys(enFlat).sort();

  for (const k of trKeys) {
    if (!(k in enFlat)) {
      errors.push(`[${ns}] Key in TR missing in EN: ${k}`);
    } else {
      const trVars = extractVars(trFlat[k]);
      const enVars = extractVars(enFlat[k]);
      if (trVars.join(',') !== enVars.join(',')) {
        errors.push(`[${ns}] Interpolation mismatch for ${k}: TR=[${trVars.join(',')}] EN=[${enVars.join(',')}]`);
      }
    }
  }
  for (const k of enKeys) {
    if (!(k in trFlat)) {
      errors.push(`[${ns}] Key in EN missing in TR: ${k}`);
    }
  }
}

if (errors.length > 0) {
  for (const e of errors) {
    process.stderr.write(`${e}\n`);
  }
  process.stderr.write(`Found ${errors.length} i18n parity error(s).\n`);
  process.exit(1);
}

process.stdout.write(`i18n check passed across all ${requiredNamespaces.length} namespaces (TR & EN parity verified).\n`);
