#!/usr/bin/env node
/**
 * Installs the Optel panels (Page Insights, Improve Impact) on this site in
 * Experience Workspace, with the demo traffic sheet they read.
 *
 *   node tools/optel-setup/install.mjs            show what would change
 *   node tools/optel-setup/install.mjs --apply    make the changes
 *   node tools/optel-setup/install.mjs --apply --force   also replace an existing sheet
 *
 * Changes (nothing else in the site configuration is touched):
 *   1. /optel/fake-data (DA source only; not previewed or published) from fake-data.json
 *   2. library rows "Optel Page Insights" and "Optel Improve Impact" in the site config
 *
 * Sign-in: DA_TOKEN, or da-auth-helper (a browser window may open). The token is
 * never printed or stored by this script.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ORG = 'scdemos';
const SITE = 'sc-clone-test';
const DOMAIN = `main--${SITE}--${ORG}.aem.page`;
const PANELS = 'https://keepthebyte.github.io/aem-optel-clients/extensions/experience-workspace';
const ROWS = [
  { title: 'Optel Page Insights', path: `${PANELS}/page-insights/index.html?domain=${DOMAIN}` },
  { title: 'Optel Improve Impact', path: `${PANELS}/improve-impact/index.html?domain=${DOMAIN}&insights-panel=optel-page-insights` },
];
const SHEET_PATH = '/optel/fake-data.json';
const DA = 'https://admin.da.live';

const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply');
const FORCE = argv.includes('--force');
const log = (s = '') => process.stdout.write(`${s}\n`);
const fail = (s) => { process.stderr.write(`${s}\n`); process.exit(1); };

function signIn() {
  if (process.env.DA_TOKEN) return process.env.DA_TOKEN.trim();
  log('Signing in to Experience Workspace (a browser window may open)…');
  const out = execFileSync('npx', ['-y', 'github:adobe-rnd/da-auth-helper', 'token'], {
    encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], shell: process.platform === 'win32',
  });
  const token = out.trim().split(/\s+/).pop();
  if (!/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) fail('Sign-in failed: no token from da-auth-helper.');
  return token;
}

/** The site config with the panel rows added; null when both are already there. */
export function withPanelRows(raw) {
  const rows = raw?.library?.data || [];
  const titles = new Set(rows.map((r) => String(r.title || '').trim()));
  const missing = ROWS.filter((r) => !titles.has(r.title));
  if (!missing.length) return null;
  const columns = Object.keys(rows[0] || { title: '', path: '', experience: '' });
  const blank = Object.fromEntries(columns.map((c) => [c, '']));
  const out = structuredClone(raw && raw[':names'] ? raw : { ':names': [], ':version': 3, ':type': 'multi-sheet' });
  const data = [...rows, ...missing.map((r) => ({ ...blank, ...r }))];
  out.library = {
    ...out.library, total: data.length, limit: data.length, offset: 0, data,
  };
  if (!out[':names'].includes('library')) out[':names'] = [...out[':names'], 'library'];
  return out;
}

async function installSheet(headers) {
  const url = `${DA}/source/${ORG}/${SITE}${SHEET_PATH}`;
  const head = await fetch(url, { headers });
  if (head.ok && !FORCE) { log(`Sheet: ${SHEET_PATH} already exists, kept (use --force to replace it).`); return; }
  if (!head.ok && head.status !== 404) fail(`Sheet: reading ${SHEET_PATH} failed (HTTP ${head.status}). Check you can edit ${ORG}/${SITE}.`);
  const file = fileURLToPath(new URL('./fake-data.json', import.meta.url));
  const json = fs.readFileSync(file, 'utf8');
  JSON.parse(json); // fail before writing anything broken
  if (!APPLY) { log(`Sheet: would ${head.ok ? 'replace' : 'create'} ${SHEET_PATH} from ${path.basename(file)}.`); return; }
  const body = new FormData();
  body.append('data', new Blob([json], { type: 'application/json' }));
  const put = await fetch(url, { method: 'POST', headers, body });
  if (!put.ok) fail(`Sheet: saving ${SHEET_PATH} failed (HTTP ${put.status}).`);
  log(`Sheet: ${SHEET_PATH} ${head.ok ? 'replaced' : 'created'}.`);
}

async function installRows(headers) {
  const url = `${DA}/config/${ORG}/${SITE}`;
  const res = await fetch(url, { headers });
  if (!res.ok && res.status !== 404) fail(`Library: reading the site config failed (HTTP ${res.status}). Only people who can edit https://da.live/config#/${ORG}/${SITE} can add panels.`);
  const next = withPanelRows(res.ok ? await res.json() : null);
  if (!next) { log('Library: both Optel panels already there.'); return; }
  const added = next.library.data.slice(-ROWS.length).filter((r) => ROWS.some((x) => x.title === r.title)).map((r) => r.title);
  if (!APPLY) { log(`Library: would add ${added.join(' and ')}.`); return; }
  const body = new FormData();
  body.append('config', JSON.stringify(next));
  const put = await fetch(url, { method: 'POST', headers, body });
  if (!put.ok) fail(`Library: saving the site config failed (HTTP ${put.status}). Nothing in the config was changed.`);
  log(`Library: added ${added.join(' and ')} (the rest of the config is kept).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const headers = { Authorization: `Bearer ${signIn()}` };
  await installSheet(headers);
  await installRows(headers);
  if (!APPLY) log('\nDry run: nothing was changed. Run again with --apply.');
  else log(`\nDone. Reload Experience Workspace on ${ORG}/${SITE} and open "Optel Page Insights" on any page.`);
}
