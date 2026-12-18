import { getMetadata } from '../../scripts/aem.js';
import { createTag, formatDate } from '../../scripts/shared.js';
import { getEntry, formatTime } from '../../scripts/sc.js';

const FIELDS = [
  ['date', 'Date'],
  ['time', 'Time'],
  ['location', 'Where'],
  ['type', 'Type'],
];

/** Structured Content events reference their venue (a location entry) by path: resolve it to a link. */
async function resolveVenue() {
  const path = getMetadata('venue') || getMetadata('house');
  if (!path?.startsWith('/') || path.startsWith('//')) return null;
  const venue = await getEntry(path);
  if (!venue) return null;
  const { name, city } = venue.data;
  return createTag('a', { href: venue.path }, [name, city].filter(Boolean).join(', '));
}

export default async function init(root = document) {
  // the page loader passes <main>; keep supporting a document for callers that pass one
  const main = root.matches?.('main') ? root : root.querySelector('main');
  const hero = main?.querySelector('.hero');
  if (!hero || main.querySelector('.event-meta')) return;

  const venue = getMetadata('location') ? null : await resolveVenue();
  const items = FIELDS.map(([key, label]) => {
    const value = key === 'location' && venue ? venue : getMetadata(key);
    if (!value) return null;
    let content = key === 'time' ? formatTime(value) : value;
    if (key === 'date') {
      const parsed = new Date(value);
      content = createTag('time', Number.isNaN(parsed.getTime()) ? {} : { datetime: value }, formatDate(value));
    }
    return createTag('div', {}, [createTag('dt', {}, getMetadata(`${key}-label`) || label), createTag('dd', {}, content)]);
  }).filter(Boolean);
  if (!items.length) return;

  hero.after(createTag('dl', { class: 'event-meta' }, items));
}
