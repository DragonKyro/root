import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.PROJECT_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL = join(root, 'database.rules.json');
const OUT = join(root, '.firebase', 'database.rules.deploy.json');

function fail(message) {
  console.error(`merge-db-rules: ${message}`);
  process.exit(1);
}

function parseRules(text, what) {
  let json = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      json += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      json += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else {
      json += c;
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    fail(`${what} isn't valid JSON (${e.message}).`);
  }
  if (!parsed || typeof parsed.rules !== 'object' || parsed.rules === null) fail(`${what} has no "rules" object.`);
  return parsed.rules;
}

function projectId() {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  try {
    const id = JSON.parse(readFileSync(join(root, '.firebaserc'), 'utf8')).projects?.default;
    if (id) return id;
  } catch {
    // fall through
  }
  fail('no Firebase project (set GCLOUD_PROJECT or a default in .firebaserc).');
}

function liveRules(project) {
  const dir = mkdtempSync(join(tmpdir(), 'db-rules-'));
  const file = join(dir, 'live.json');
  try {
    execSync(`npx -y firebase-tools@latest database:get /.settings/rules --project ${project} --output "${file}"`, {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    });
    return parseRules(readFileSync(file, 'utf8'), `The live rules of ${project}`);
  } catch (e) {
    const stderr = e.stderr ? String(e.stderr).trim().split('\n').slice(-5).join('\n') : e.message;
    fail(`couldn't read the live rules of ${project}, so nothing was deployed.\n${stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const local = parseRules(readFileSync(LOCAL, 'utf8'), 'database.rules.json');
const owned = Object.keys(local).filter((k) => !k.startsWith('.'));
if (owned.length === 0) fail('database.rules.json defines no top-level key of its own.');
for (const k of Object.keys(local).filter((k) => k.startsWith('.'))) {
  if (local[k] !== false) fail(`database.rules.json sets "${k}" at the database root; root rules are shared by every app, keep them false.`);
}

const project = projectId();
const live = liveRules(project);
for (const k of ['.read', '.write']) {
  if (live[k] !== undefined && live[k] !== false) {
    fail(`the live rules of ${project} grant "${k}" at the database root (${JSON.stringify(live[k])}), which opens every app's data. Set it to false in the Firebase console first.`);
  }
}

const merged = { ...live, '.read': false, '.write': false };
for (const k of owned) merged[k] = local[k];

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify({ rules: merged }, null, 2)}\n`);

const others = Object.keys(live).filter((k) => !k.startsWith('.') && !owned.includes(k));
console.log(
  `merge-db-rules: ${project}: ${owned.join(', ')} from database.rules.json; ` +
    (others.length ? `kept as live: ${others.join(', ')}.` : 'no other app has rules yet.'),
);
