/**
 * Structured Content (SC) data layer.
 *
 * Every SC document is served as JSON at `<path>.json` with the envelope
 * `{ metadata: { schemaName, title }, data: { ... } }`. Collections are SC documents
 * (schema `collection`) that hold an ordered list of entry paths. This module is the
 * one place in the site that knows those shapes; the mobile app reads the same JSON.
 *
 * An entry lives at its page path: `/en/offers/member-week.json` is the data and
 * `/en/offers/member-week` is the page JSON2HTML renders from it. Data that is not a
 * page (collections, app screens) lives under `/en/data/`.
 */

const cache = new Map();

/** Strip the extension and query so an author can link `/en/offers/x` or `/en/offers/x.json`. */
export function toEntryPath(href) {
  const { pathname } = new URL(href, window.location.href);
  return pathname.replace(/\.(json|html|plain\.html)$/, '');
}

/** Fetch one SC document. Returns `{ path, schema, title, data }`, or null. */
export function getEntry(href) {
  const path = toEntryPath(href);
  // same-origin only: build the final URL against this site and check it before fetching
  const url = new URL(`${path}.json`, window.location.origin);
  if (path.startsWith('//') || url.origin !== window.location.origin) return Promise.resolve(null);
  if (!cache.has(path)) {
    cache.set(path, fetch(url)
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((json) => {
        if (!json?.data) return null;
        return {
          path,
          schema: json.metadata?.schemaName || '',
          title: json.metadata?.title || '',
          data: json.data,
        };
      })
      .catch(() => null));
  }
  return cache.get(path);
}

/** Resolve all entries of a collection, in authored order, skipping missing ones. */
export async function getCollection(href) {
  const collection = await getEntry(href);
  if (!collection || collection.schema !== 'collection') return [];
  const items = (collection.data.items || []).map((p) => getEntry(p));
  return (await Promise.all(items)).filter(Boolean);
}

/** Image values are stored relative to the entry: `./media_x.jpg#width=..&height=..`. */
export function mediaUrl(entryPath, src) {
  if (!src) return '';
  const base = new URL(entryPath, window.location.origin);
  const url = new URL(src, base);
  url.hash = '';
  return url.origin === window.location.origin ? url.pathname : url.href;
}

export const slug = (path) => path.split('/').pop();
const join = (list) => (Array.isArray(list) ? list.join(', ') : list || '');

/** `14:30` → `2:30 PM` (or `14:30` in German), in the page language. */
export function formatTime(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  if (!m) return time || '';
  const d = new Date(2000, 0, 1, +m[1], +m[2]);
  return d.toLocaleTimeString(document.documentElement.lang || 'en', { hour: 'numeric', minute: '2-digit' });
}

/* Row mappers: SC entry → the flat row shape the listing blocks already understand. */

function locationRow({ path, data }) {
  return {
    id: slug(path),
    path: path,
    // card fields, so a catalog block can list locations like any other type
    url: path,
    title: data.name,
    summary: data.summary || '',
    image: mediaUrl(path, data.image?.src),
    imageAlt: data.image?.alt || '',
    name: data.name,
    neighbourhood: data.neighbourhood,
    city: data.city,
    state: data.state,
    region: data.region,
    street: data.street,
    postcode: data.postcode,
    hours: data.hours,
    services: join(data.services),
    keywords: join(data.keywords),
    directions: data.directions || '',
    x: String(data.map?.x ?? ''),
    y: String(data.map?.y ?? ''),
    art: data.map?.art || '',
  };
}

async function eventRow({ path, data }) {
  const ref = data.location || data.house;
  const place = ref ? await getEntry(ref) : null;
  const h = place?.data || {};
  return {
    path,
    title: data.title,
    type: data.type,
    date: data.date,
    time: formatTime(data.time),
    price: data.price,
    summary: data.summary,
    online: data.online ? 'true' : '',
    placePath: place ? place.path : '',
    // the events block reads "Online" in the place slot as a virtual event
    place: data.online ? 'Online' : h.name || '',
    city: h.city || '',
    street: h.street || '',
    cityLine: [h.city, [h.state, h.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    cta: data.cta?.label || '',
    ctaUrl: data.cta?.url || '',
    image: mediaUrl(path, data.image?.src),
    imageAlt: data.image?.alt || '',
  };
}

function offerRow({ path, data }) {
  const price = data.price || {};
  return {
    id: slug(path),
    path: path,
    url: data.destination || path,
    title: data.title,
    summary: data.summary,
    audience: join(data.audience),
    start: data.start,
    end: data.end,
    badge: data.badge?.label || '',
    badgeStyle: data.badge?.style || '',
    priceLabel: price.label || '',
    price: price.amount ?? '',
    period: price.period === 'one-time' ? '' : price.period || '',
    currency: price.currency || '',
    image: mediaUrl(path, data.image?.src),
    imageAlt: data.image?.alt || '',
    featured: data.featured ? 'true' : '',
    markets: join(data.markets),
    terms: data.terms || '',
  };
}

function storyRow({ path, data }) {
  return {
    id: slug(path),
    path: path,
    url: path,
    title: data.title,
    summary: data.teaser,
    category: data.category,
    date: data.date,
    readingTime: data.readingTime,
    author: data.author?.name || '',
    image: mediaUrl(path, data.image?.src),
    imageAlt: data.image?.alt || '',
    keywords: join(data.tags),
  };
}

const MAPPERS = {
  location: locationRow, event: eventRow, offer: offerRow, story: storyRow,
};

/** Map any SC entry to a flat row (unknown schemas pass their data through). */
export async function toRow(entry) {
  const map = MAPPERS[entry.schema];
  return map ? map(entry) : { path: entry.path, ...entry.data };
}

/**
 * Load listing rows from a block `source`: an SC collection (preferred) or a
 * legacy sheet JSON with a `data` array. Same-origin only.
 * @param {string} source
 * @returns {Promise<object[]>}
 */
export async function loadRows(source) {
  try {
    const url = new URL(source, window.location.href);
    if (url.origin !== window.location.origin) return [];
    const entry = await getEntry(url.href);
    if (entry?.schema === 'collection') {
      return Promise.all((await getCollection(url.href)).map(toRow));
    }
    // a single entry works as a source too, e.g. to feature one offer
    if (entry?.schema && MAPPERS[entry.schema]) return [await toRow(entry)];
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const json = await resp.json();
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}
