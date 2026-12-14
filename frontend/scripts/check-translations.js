/**
 * Lists texts wrapped in t('…') that have no English version in locales/en.ts,
 * and English texts whose {placeholders} differ from the Polish ones.
 * Run: node scripts/check-translations.js  (exits with 1 when something is missing)
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dirs = ['app', 'components', 'contexts', 'utils'];
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  }
};
dirs.forEach((d) => walk(path.join(root, d)));

// t('text') or t("text"), with escaped quotes allowed inside
const pattern = /\bt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g;
const unescape = (s) => s.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');
const used = new Map();
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = pattern.exec(text))) {
    const key = unescape(m[1] !== undefined ? m[1] : m[2]);
    if (!used.has(key)) used.set(key, path.relative(root, file));
  }
}

// locales/en.ts is a plain object literal of 'polish': 'english' pairs
const enSource = fs.readFileSync(path.join(root, 'locales', 'en.ts'), 'utf8');
const body = enSource.slice(enSource.indexOf('{'), enSource.lastIndexOf('}') + 1);
const en = Function(`"use strict"; return (${body});`)();

const placeholders = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
const missing = [];
const wrong = [];
for (const [key, file] of used) {
  if (!(key in en)) missing.push(`${file}: ${key}`);
  else if (placeholders(key) !== placeholders(en[key])) wrong.push(`${file}: ${key}  ->  ${en[key]}`);
}
const unused = Object.keys(en).filter((k) => !used.has(k));

if (missing.length) console.log(`Missing English (${missing.length}):\n  ` + missing.join('\n  '));
if (wrong.length) console.log(`Placeholders differ (${wrong.length}):\n  ` + wrong.join('\n  '));
if (unused.length) console.log(`Not used anymore (${unused.length}):\n  ` + unused.join('\n  '));
console.log(`${used.size} texts, ${Object.keys(en).length} English entries.`);
process.exit(missing.length || wrong.length ? 1 : 0);
