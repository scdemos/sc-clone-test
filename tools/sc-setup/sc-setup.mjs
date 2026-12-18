#!/usr/bin/env node
/*
 * Wires up a Structured Content site built from this base: the one after a CloneIt clone, or
 * this base itself after its content types change.
 *
 *   node tools/sc-setup/sc-setup.mjs --org scdemos --site my-demo [--steps schemas,config,publish,index,verify]
 *                                    [--tier preview|live|both] [--dry-run]
 *
 * Reads sc.setup.json (this repo) and the site profile document (`profile` in that file; its
 * `types` list the entry folders). Steps:
 *   schemas  copies models/*.json to /.da/forms/schemas/ in the site, where the Structured Content
 *            editor reads them (git is the source of truth; a changed model reaches authors here)
 *   config   JSON2HTML rules (one per type folder plus the singleton pages), the site's content
 *            overlay, editor.path rows that open the Structured Content editor, page index config
 *   publish  preview, then publish: entries (.json) first, then other data documents, then the
 *            pages JSON2HTML renders from them (a page renders from its entry, so order matters)
 *   index    rebuilds the SC query index, then reindexes every SC document by its .json path (a
 *            rebuild alone indexes the rendered pages), and starts a page index job
 *   verify   checks one page per type, the JSON behind it and the query index counts
 *
 * Auth: AEM_TOKEN, or the access_token in ~/.aem/da-token.json (da-auth helper). Writes only to
 * the given org/site. Safe to rerun: each step compares before writing.
 */
/* global process */
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const API = 'https://api.aem.live';
const ADMIN = 'https://admin.hlx.page';
const JSON2HTML = 'https://json2html.adobeaem.workers.dev';
const SC_API = 'https://sc-api.aem.services';
const UA = 'sc-setup/1 (+https://github.com/scdemos/demo-sc)';
const NAME = /^[a-z0-9][a-z0-9-]*$/;

function parseArgs(argv) {
  const args = {
    steps: 'schemas,config,publish,index,verify', tier: 'both', dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a.startsWith('--')) {
      args[a.slice(2).replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = argv[i + 1];
      i += 1;
    }
  }
  if (!NAME.test(args.org || '') || !NAME.test(args.site || '')) {
    throw new Error('Usage: sc-setup.mjs --org <org> --site <site> [--steps schemas,config,publish,index,verify] [--tier preview|live|both] [--dry-run]');
  }
  if (!['preview', 'live', 'both'].includes(args.tier)) throw new Error('--tier must be preview, live or both');
  args.steps = new Set(args.steps.split(','));
  const known = ['schemas', 'config', 'publish', 'index', 'verify'];
  if ([...args.steps].some((s) => !known.includes(s))) throw new Error(`--steps takes ${known.join(', ')}`);
  args.tiers = args.tier === 'both' ? ['preview', 'live'] : [args.tier];
  return args;
}

async function token() {
  if (process.env.AEM_TOKEN) return process.env.AEM_TOKEN;
  const file = JSON.parse(await readFile(join(homedir(), '.aem', 'da-token.json'), 'utf8'));
  return file.access_token;
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** fetch with auth, a user agent and retries on 429/5xx. Returns the Response. */
async function call(ctx, method, url, body, type) {
  const headers = { Authorization: `Bearer ${ctx.token}`, 'User-Agent': UA };
  if (type) headers['Content-Type'] = type;
  for (let attempt = 0; ; attempt += 1) {
    const resp = await fetch(url, { method, headers, body });
    if (![429, 502, 503, 504].includes(resp.status) || attempt >= 4) return resp;
    const wait = Number(resp.headers.get('retry-after')) * 1000 || 1500 * 2 ** attempt;
    await sleep(wait);
  }
}

async function getJson(ctx, url) {
  const resp = await call(ctx, 'GET', url);
  return resp.ok ? resp.json() : null;
}

/** Runs fn over items, a few at a time, and returns the results in order. */
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

const log = (...a) => console.log(...a);

/* ---------- inputs ---------- */

async function loadInputs(ctx) {
  const setup = JSON.parse(await readFile(join(ROOT, 'sc.setup.json'), 'utf8'));
  const profile = await getJson(ctx, `${ctx.source}${setup.profile}.json`);
  if (!profile?.data?.types?.length) throw new Error(`No content types in ${setup.profile}.json on ${ctx.org}/${ctx.site}`);
  const types = profile.data.types.filter((t) => NAME.test(t.id || '') && NAME.test(t.folder || ''));
  const features = profile.data.features || {};
  const wanted = setup.pages.filter((p) => !p.feature || features[p.feature] !== false);
  // a rebranded site drops a singleton page by deleting its document
  // only a 404 means deleted: any other failure stops, so a flaky read can't drop a route
  const present = await pool(wanted, 4, async (p) => {
    const resp = await call(ctx, 'GET', `${ctx.source}${p.document}.json`);
    if (resp.status === 404) return false;
    if (!resp.ok) throw new Error(`Reading ${p.document}.json failed: ${resp.status}`);
    return true;
  });
  const pages = wanted.filter((p, i) => present[i]);
  wanted.filter((p, i) => !present[i]).forEach((p) => log(`pages   ${p.path}: skipped, no ${p.document} document`));
  return {
    setup, profile, types, pages,
  };
}

/** Lists the .json files in a source folder, recursively. */
async function listJson(ctx, folder) {
  const resp = await call(ctx, 'GET', `${ctx.source}${folder}/`);
  if (resp.status === 404) return [];
  const items = resp.ok ? await resp.json().catch(() => null) : null;
  if (!Array.isArray(items)) {
    ctx.failures.push(`list ${folder} ${resp.status}`);
    return [];
  }
  const isDir = (i) => i['content-type'] === 'application/folder' || i.name.endsWith('/');
  const files = items.filter((i) => !isDir(i) && i.name.endsWith('.json')).map((i) => `${folder}/${i.name}`);
  const dirs = items.filter(isDir).map((i) => `${folder}/${i.name.replace(/\/$/, '')}`);
  const nested = await Promise.all(dirs.map((d) => listJson(ctx, d)));
  return [...files, ...nested.flat()];
}

/* ---------- config ---------- */

function json2htmlRules(ctx, { setup, types, pages }) {
  const host = `https://main--${ctx.site}--${ctx.org}.aem.page`;
  const base = `/${setup.locale}`;
  return [
    ...pages.map((p) => ({
      path: p.path, exactMatch: true, endpoint: `${host}${p.document}.json`, template: p.template,
    })),
    ...types.map((t) => ({
      path: `${base}/${t.folder}/`,
      endpoint: `${host}${base}/${t.folder}/{{id}}.json`,
      regex: '/[^/]+$/',
      template: setup.templates.replace('{id}', t.id),
      // entries keep images next to them (./media_…); this turns those into URLs on this site
      relativeURLPrefix: `${host}${base}/${t.folder}`,
    })),
  ];
}

/** Copies every model in models/ to the editor's schema folder, when it differs. */
async function stepSchemas(ctx) {
  const files = (await readdir(join(ROOT, 'models'))).filter((f) => f.endsWith('.json'));
  let written = 0;
  await pool(files, 4, async (f) => {
    const local = JSON.parse(await readFile(join(ROOT, 'models', f), 'utf8'));
    const url = `${ctx.source}/.da/forms/schemas/${f}`;
    const remote = await getJson(ctx, url);
    if (JSON.stringify(remote) === JSON.stringify(local)) return;
    if (ctx.dryRun) { log(`schemas ${f}: would write`); return; }
    const resp = await call(ctx, 'PUT', url, JSON.stringify(local, null, 2), 'application/json');
    if (!resp.ok) ctx.failures.push(`schema ${f} ${resp.status}`);
    else written += 1;
  });
  log(`schemas ${files.length} models, ${written} written`);
}

async function stepConfig(ctx, inputs) {
  const { setup, types } = inputs;
  const rules = json2htmlRules(ctx, inputs);
  const j2hUrl = `${JSON2HTML}/config/${ctx.org}/${ctx.site}/main`;
  const current = await getJson(ctx, j2hUrl);
  if (JSON.stringify(current) === JSON.stringify(rules)) log('config  json2html: up to date');
  else if (ctx.dryRun) log('config  json2html: would write', rules.length, 'rules');
  else {
    const resp = await call(ctx, 'POST', j2hUrl, JSON.stringify(rules), 'application/json');
    log('config  json2html:', resp.status, rules.length, 'rules');
    if (!resp.ok) ctx.failures.push('json2html config');
  }

  const overlayUrl = `${JSON2HTML}/${ctx.org}/${ctx.site}/main`;
  const contentUrl = `${API}/${ctx.org}/sites/${ctx.site}/config/content.json`;
  const content = await getJson(ctx, contentUrl);
  if (!content) ctx.failures.push('read content config');
  else if (content.overlay?.url === overlayUrl) log('config  overlay: up to date');
  else if (ctx.dryRun) log('config  overlay: would set', overlayUrl);
  else {
    const next = { ...content, overlay: { url: overlayUrl, type: 'markup' } };
    const resp = await call(ctx, 'POST', contentUrl, JSON.stringify(next), 'application/json');
    log('config  overlay:', resp.status);
    if (!resp.ok) ctx.failures.push('overlay');
  }

  const editorUrl = `${API}/${ctx.org}/sites/${ctx.site}/config/editor.json`;
  const editor = await getJson(ctx, editorUrl);
  const rows = editor?.da?.data;
  if (!Array.isArray(rows)) ctx.failures.push('read editor config');
  else {
    const folders = [setup.dataFolder, ...types.map((t) => t.folder)];
    const wanted = folders.map((f) => ({ key: 'editor.path', value: `/${ctx.org}/${ctx.site}/${setup.locale}/${f}=https://da.live/form#` }));
    const missing = wanted.filter((w) => !rows.some((r) => r.key === w.key && r.value === w.value));
    if (!missing.length) log('config  editor.path: up to date');
    else if (ctx.dryRun) log('config  editor.path: would add', missing.map((m) => m.value).join(', '));
    else {
      const next = { ...editor, da: { ...editor.da, data: [...rows, ...missing] } };
      const resp = await call(ctx, 'POST', editorUrl, JSON.stringify(next), 'application/json');
      log('config  editor.path:', resp.status, 'added', missing.length);
      if (!resp.ok) ctx.failures.push('editor.path');
    }
  }

  const yaml = (await readFile(join(ROOT, setup.queryIndex), 'utf8'));
  const yamlUrl = `${ADMIN}/config/${ctx.org}/sites/${ctx.site}/content/query.yaml`;
  const currentYaml = await call(ctx, 'GET', yamlUrl).then((r) => (r.ok ? r.text() : ''));
  if (currentYaml.trim() === yaml.trim()) log('config  query.yaml: up to date');
  else if (ctx.dryRun) log('config  query.yaml: would write');
  else {
    // PUT creates the config, POST updates an existing one
    const resp = await call(ctx, currentYaml ? 'POST' : 'PUT', yamlUrl, yaml, 'text/yaml');
    log('config  query.yaml:', resp.status);
    if (!resp.ok) ctx.failures.push('query.yaml');
  }
}

/* ---------- publish ---------- */

async function plan(ctx, { setup, types, pages }) {
  const base = `/${setup.locale}`;
  const entries = (await Promise.all(types.map((t) => listJson(ctx, `${base}/${t.folder}`)))).flat();
  const data = await listJson(ctx, `${base}/${setup.dataFolder}`);
  // /data also holds sheets (forms, labels): only Structured Content documents go to the SC index
  const isSc = await pool(data, 6, async (d) => !!(await getJson(ctx, `${ctx.source}${d}`))?.metadata?.schemaName);
  const scData = data.filter((d, i) => isSc[i]);
  const pagePaths = [
    ...entries.map((p) => p.replace(/\.json$/, '')),
    ...pages.map((p) => p.path),
  ];
  return {
    entries, data, scData, pages: pagePaths,
  };
}

async function act(ctx, tier, paths, label) {
  if (!paths.length) return;
  if (ctx.dryRun) {
    log(`publish ${tier} ${label}: would ${tier} ${paths.length}`);
    return;
  }
  let done = 0;
  await pool(paths, 4, async (p) => {
    const resp = await call(ctx, 'POST', `${API}/${ctx.org}/sites/${ctx.site}/${tier}${p}`);
    done += 1;
    if (!resp.ok) {
      ctx.failures.push(`${tier} ${p} ${resp.status}`);
      log(`publish ${tier} ${label} ${done}/${paths.length} FAILED ${resp.status} ${p}`);
    } else if (done % 10 === 0 || done === paths.length) {
      log(`publish ${tier} ${label} ${done}/${paths.length}`);
    }
  });
}

async function stepPublish(ctx, inputs) {
  const p = await plan(ctx, inputs);
  log(`publish plan: ${p.entries.length} entries, ${p.data.length} data documents (${p.scData.length} SC), ${p.pages.length} pages`);
  for (const tier of ctx.tiers) {
    await act(ctx, tier, p.entries, 'entries');
    await act(ctx, tier, p.data, 'data');
    await act(ctx, tier, p.pages, 'pages');
  }
  return p;
}

/* ---------- index ---------- */

/** Starts the page index job and waits for it to stop (a few minutes at most). */
async function pageIndex(ctx) {
  const job = await call(ctx, 'POST', `${ADMIN}/index/${ctx.org}/${ctx.site}/main/*`, JSON.stringify({ paths: ['/*'] }), 'application/json');
  log(`index   page index job: ${job.status}`);
  if (!job.ok) {
    ctx.failures.push(`page index job ${job.status} ${job.headers.get('x-error') || ''}`.trim());
    return;
  }
  const self = (await job.json().catch(() => ({})))?.links?.self;
  if (!self) return;
  for (let i = 0; i < 60; i += 1) {
    await sleep(5000);
    const state = (await getJson(ctx, self))?.state;
    if (state === 'stopped') {
      log('index   page index job: done');
      return;
    }
  }
  log('index   page index job: still running, continuing');
}

async function stepIndex(ctx, inputs) {
  const p = ctx.plan || await plan(ctx, inputs);
  const docs = [...p.entries, ...p.scData].map((x) => x.replace(/^\//, ''));
  if (ctx.dryRun) {
    log(`index   would run the page index job, then rebuild and reindex ${docs.length} documents per tier`);
    return;
  }
  // The page index job also refreshes the SC index for every page it sees, and an entry's page
  // shares the entry's path, so it would replace the entry's data with the page. Run it first,
  // then index the SC documents by their .json paths.
  await pageIndex(ctx);
  for (const tier of ctx.tiers) {
    const url = `${SC_API}/${tier}/${ctx.org}/${ctx.site}/query.json`;
    const rebuilt = await call(ctx, 'POST', url);
    log(`index   ${tier} rebuild: ${rebuilt.status}`);
    if (!rebuilt.ok) ctx.failures.push(`sc index rebuild ${tier}`);
    for (let i = 0; i < docs.length; i += 50) {
      const batch = docs.slice(i, i + 50);
      const resp = await call(ctx, 'POST', url, JSON.stringify({ paths: batch }), 'application/json');
      const body = resp.ok ? await resp.json() : {};
      log(`index   ${tier} reindex ${Math.min(i + 50, docs.length)}/${docs.length}: ${resp.status} total=${body.total ?? '?'}`);
      if (!resp.ok) ctx.failures.push(`sc reindex ${tier}`);
    }
  }
}

/* ---------- verify ---------- */

async function stepVerify(ctx, inputs) {
  const p = ctx.plan || await plan(ctx, inputs);
  const { locale } = inputs.setup;
  // every folder here opens in the Structured Content editor, so a sheet in it can't be
  // edited: sheets (forms, option lists) belong in /<locale>/forms/ or another folder
  const dataDocs = await listJson(ctx, `/${locale}/${inputs.setup.dataFolder}`);
  await pool(dataDocs, 4, async (d) => {
    const resp = await call(ctx, 'GET', `${ctx.source}${d}`);
    if (!resp.ok) { ctx.failures.push(`read ${d} ${resp.status}`); return; }
    const json = await resp.json().catch(() => null);
    if (!json?.metadata?.schemaName) ctx.failures.push(`${d} is not Structured Content: move it out of /${locale}/${inputs.setup.dataFolder}/ (sheets go in /${locale}/forms/)`);
  });
  for (const tier of ctx.tiers) {
    const host = `https://main--${ctx.site}--${ctx.org}.aem.${tier === 'live' ? 'live' : 'page'}`;
    for (const t of inputs.types) {
      const inType = p.entries.filter((e) => e.startsWith(`/${locale}/${t.folder}/`));
      if (!inType.length) {
        log(`verify  ${tier} ${t.id}: no entries`);
        continue;
      }
      const page = inType[0].replace(/\.json$/, '');
      const [html, json] = await Promise.all([
        fetch(`${host}${page}`, { headers: { 'User-Agent': UA } }).then(async (r) => ({ status: r.status, text: await r.text() })),
        fetch(`${host}${inType[0]}`, { headers: { 'User-Agent': UA } }).then((r) => r.status),
      ]);
      const h1 = /<h1[^>]*>/.test(html.text);
      const foreign = html.text.includes('--demo-sc--scdemos') && ctx.site !== 'demo-sc';
      const ok = html.status === 200 && h1 && json === 200 && !foreign;
      log(`verify  ${tier} ${t.id}: page ${html.status}${h1 ? ' h1' : ' NO-H1'} json ${json}${foreign ? ' BASE-HOST-LEAK' : ''} ${page}`);
      if (!ok) ctx.failures.push(`verify ${tier} ${t.id}`);
      const q = await fetch(`${SC_API}/${tier}/${ctx.org}/${ctx.site}/query.json?q=schemaName:${t.id}&limit=1`, { headers: { 'User-Agent': UA } })
        .then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
      log(`verify  ${tier} ${t.id}: query index ${q.total ?? 0}/${inType.length}`);
      if ((q.total ?? 0) < inType.length) ctx.failures.push(`index ${tier} ${t.id}`);
    }
  }
}

/* ---------- main ---------- */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ctx = {
    ...args,
    token: await token(),
    source: `${API}/${args.org}/sites/${args.site}/source`,
    failures: [],
  };
  const inputs = await loadInputs(ctx);
  log(`sc-setup ${ctx.org}/${ctx.site}: types ${inputs.types.map((t) => `${t.id}→/${t.folder}`).join(', ')}${ctx.dryRun ? ' (dry run)' : ''}`);
  if (ctx.steps.has('schemas')) await stepSchemas(ctx);
  if (ctx.steps.has('config')) await stepConfig(ctx, inputs);
  if (ctx.steps.has('publish')) ctx.plan = await stepPublish(ctx, inputs);
  if (ctx.steps.has('index')) await stepIndex(ctx, inputs);
  if (ctx.steps.has('verify')) await stepVerify(ctx, inputs);
  if (ctx.failures.length) {
    log(`\n${ctx.failures.length} problem(s):\n- ${ctx.failures.join('\n- ')}`);
    process.exitCode = 1;
  } else log('\ndone, no problems');
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
