import { siteKind } from '../frescopa-studio/source.js';

const DA_ADMIN = 'https://admin.da.live';
const HLX_ADMIN = 'https://admin.hlx.page';

export async function createWorkflowStorage({ org, repo, site }, { daFetch }) {
  const name = repo || site;
  const kind = await siteKind({ org, site: name, daFetch });
  const upgraded = kind === 'helix6';
  const base = upgraded ? `https://api.aem.live/${org}/sites/${name}` : DA_ADMIN;
  const source = (path) => (upgraded
    ? `${base}/source${path}` : `${base}/source/${org}/${name}${path}`);
  const request = async (url, options) => {
    const resp = await daFetch(url, options);
    if (resp.type === 'default') throw new Error(resp.statusText || 'No answer from the content API.');
    return resp;
  };
  const check = (resp, operation, path) => {
    if (!resp.ok) throw new Error(`Could not ${operation} ${path} (${resp.status})`);
  };

  return {
    async list(path) {
      const url = upgraded ? source(`${path}/`) : `${base}/list/${org}/${name}${path}`;
      const resp = await request(url, { cache: 'no-store' });
      if (resp.status === 404) return [];
      check(resp, 'list', path);
      return (await resp.json())
        .filter((item) => (upgraded ? item.name.endsWith('.json') : item.ext === 'json'))
        .map((item) => ({
          name: `${item.name.replace(/\.json$/, '')}.json`,
          lastModified: item.lastModified || item['last-modified'],
        }));
    },
    async read(path) {
      const resp = await request(source(path), { cache: 'no-store' });
      if (resp.status === 404) return null;
      check(resp, 'read', path);
      return resp.json();
    },
    async write(path, data) {
      const json = JSON.stringify(data);
      let options;
      if (upgraded) {
        options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json };
      } else {
        const body = new FormData();
        body.append('data', new Blob([json], { type: 'application/json' }));
        options = { method: 'POST', body };
      }
      const resp = await request(source(path), options);
      check(resp, 'save', path);
    },
    async remove(path) {
      const resp = await request(source(path), { method: 'DELETE' });
      if (resp.status !== 404) check(resp, 'delete', path);
    },
    async publish(env, path) {
      const clean = `/${(path || '').replace(/^\//, '')}`.replace(/\.html$/, '');
      let target = clean;
      // Structured content lives in the Helix 6 source as <path>.json and is previewed that way.
      // A folder listing tells the two apart without a failing request for normal pages.
      if (upgraded && !/\.json$/.test(clean)) {
        const cut = clean.lastIndexOf('/') + 1;
        const resp = await request(source(clean.slice(0, cut)), { cache: 'no-store' });
        if (resp.ok) {
          const names = (await resp.json()).map((item) => item.name);
          const file = clean.slice(cut);
          if (names.includes(`${file}.json`) && !names.includes(`${file}.html`)) target = `${clean}.json`;
        }
      }
      const url = upgraded
        ? `${base}/${env}${target}`
        : `${HLX_ADMIN}/${env}/${org}/${name}/main${clean}`;
      const resp = await request(url, { method: 'POST' });
      check(resp, env === 'live' ? 'publish' : 'preview', target);
    },
  };
}

// Best-effort identity of the signed-in user: token claims first, then the AEM profile API.
export async function getUser(token) {
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const id = claims.email || claims.preferred_username || claims.name;
    if (id) return id;
  } catch { /* not a JWT */ }
  try {
    const resp = await fetch(`${HLX_ADMIN}/profile`, { headers: { Authorization: `Bearer ${token}` } });
    if (resp.ok) {
      const { profile } = await resp.json();
      return profile?.email || profile?.name || '';
    }
  } catch { /* offline or blocked */ }
  return '';
}

// Notifications live in one folder per recipient: /.da/workflows/notifications/<email>/<id>.json
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const folder = (email) => `/.da/workflows/notifications/${slug(email)}`;

export function pageLink({ org, repo, site }, path) {
  return `https://da.live/canvas#/${org}/${repo || site}${(path || '').replace(/\.html$/, '')}`;
}

export async function sendNotification(storage, email, payload) {
  const id = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  await storage.write(`${folder(email)}/${id}.json`, { ...payload, id });
}

export async function listNotifications(storage, email) {
  if (!email) return [];
  const files = await storage.list(folder(email));
  const loaded = await Promise.all(files.map((f) => storage.read(`${folder(email)}/${f.name}`)));
  return loaded.filter(Boolean).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

export async function dismissNotification(storage, email, id) {
  await storage.remove(`${folder(email)}/${id}.json`);
}
