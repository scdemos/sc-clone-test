/**
 * Demo mode (?demo=1): twelve sample assets shaped like Bynder's
 * /api/v4/media/ response, with sample photos served from ./demo/.
 * Same search() contract as api.js, so the panel runs unchanged with no
 * Bynder portal, no token and no Experience Workspace sign-in.
 */
import { parseTags, toAsset } from './model.js';

const asset = (name) => new URL(`./demo/${name}`, import.meta.url).href;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function sample(file, {
  name, description, tags, type = 'image', width = 6000, height = 4000, limited = false,
}) {
  const id = `demo-${file.replace(/\.jpg$/, '')}`;
  return {
    id,
    name,
    description,
    tags,
    type,
    width,
    height,
    extension: [type === 'video' ? 'mp4' : 'jpg'],
    thumbnails: { thul: asset(file), webimage: asset(file) },
    // Demo images stand in for Bynder's DAT endpoint, so the panel builds the same ?io= URLs.
    transformBaseUrl: type === 'image' ? asset(file) : undefined,
    property_limitedrights: limited ? ['Yes'] : [],
  };
}

export const DEMO_MEDIA = [
  sample('oceanfront-suite.jpg', {
    name: 'Oceanfront suite at golden hour',
    description: 'An oceanfront suite with an open balcony door, white linen bed and the sea at golden hour',
    tags: ['suite', 'ocean', 'rooms', 'sunset'],
  }),
  sample('sunrise-yoga.jpg', {
    name: 'Sunrise yoga on the beach',
    description: 'A guest holding a yoga pose on the sand as the sun rises over a calm sea',
    tags: ['wellness', 'beach', 'yoga', 'sunrise'],
    width: 5400,
    height: 3600,
  }),
  sample('spa-treatment-room.jpg', {
    name: 'Spa treatment room',
    description: 'A quiet spa treatment room with a massage table, folded towels and warm low lighting',
    tags: ['spa', 'wellness', 'interior'],
  }),
  sample('rooftop-restaurant.jpg', {
    name: 'Rooftop restaurant terrace',
    description: 'Candlelit tables on a rooftop restaurant terrace with string lights overhead',
    tags: ['dining', 'rooftop', 'evening'],
    limited: true,
  }),
  sample('city-skyline-dusk.jpg', {
    name: 'City skyline at dusk',
    description: 'A city skyline at dusk seen from a hotel balcony, with lit windows against a violet sky',
    tags: ['city', 'skyline', 'evening', 'views'],
    width: 7200,
    height: 4050,
    limited: true,
  }),
  sample('infinity-pool.jpg', {
    name: 'Infinity pool over the bay',
    description: 'An infinity pool edge that meets the bay, with sun loungers and palm shade',
    tags: ['pool', 'ocean', 'leisure'],
  }),
  sample('lobby-lounge.jpg', {
    name: 'Lobby lounge',
    description: 'A bright lobby lounge with low sofas, tall windows and potted palms',
    tags: ['lobby', 'interior', 'arrival'],
  }),
  sample('breakfast-terrace.jpg', {
    name: 'Breakfast on the terrace',
    description: 'Breakfast for two on a shaded terrace: coffee, fresh fruit and pastries overlooking the garden',
    tags: ['dining', 'breakfast', 'terrace'],
    width: 4000,
    height: 4000,
  }),
  sample('garden-villa.jpg', {
    name: 'Garden villa with private pool',
    description: 'A garden villa with a private plunge pool surrounded by tropical planting',
    tags: ['villa', 'pool', 'rooms', 'garden'],
  }),
  sample('poolside-cabanas.jpg', {
    name: 'Poolside cabanas',
    description: 'A row of white poolside cabanas with striped cushions in midday sun',
    tags: ['pool', 'leisure', 'cabana'],
  }),
  sample('coastline-flyover.jpg', {
    name: 'Coastline flyover (video)',
    description: 'Aerial view along the resort coastline with turquoise water and a curved white beach',
    tags: ['aerial', 'ocean', 'beach'],
    type: 'video',
    width: 3840,
    height: 2160,
  }),
  sample('sunset-cocktails.jpg', {
    name: 'Sunset cocktails at the beach bar (video)',
    description: 'Two cocktails on a beach bar counter with the sun setting over the water behind them',
    tags: ['bar', 'beach', 'sunset', 'evening'],
    type: 'video',
    width: 1920,
    height: 1080,
  }),
];

function matches(raw, { keyword, type, tags }) {
  if (type && type !== 'all' && raw.type !== type) return false;
  const wanted = parseTags(tags).map((t) => t.toLowerCase());
  if (wanted.length && !wanted.every((t) => raw.tags.includes(t))) return false;
  const needle = String(keyword ?? '').trim().toLowerCase();
  if (!needle) return true;
  return [raw.name, raw.description, ...raw.tags].some((s) => s.toLowerCase().includes(needle));
}

export function createDemoClient({ delay = 350 } = {}) {
  return {
    portal: 'demo',
    demo: true,
    async search({
      keyword = '', type = 'all', tags = '', page = 1, limit = 50,
    } = {}) {
      if (delay) await wait(delay);
      const found = DEMO_MEDIA.filter((raw) => matches(raw, { keyword, type, tags }));
      const start = (Math.max(1, page) - 1) * limit;
      const slice = found.slice(start, start + limit);
      return { assets: slice.map(toAsset), hasMore: start + limit < found.length };
    },
  };
}
