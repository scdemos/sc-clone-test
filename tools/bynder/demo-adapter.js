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
  sample('park-and-play.jpg', {
    name: 'Park and Play',
    description: 'A family offer campaign image for a park-and-play resort package',
    tags: ['offer', 'family', 'outdoor'],
    width: 1600,
    height: 1066,
  }),
  sample('a-stay-beyond-the-expected.jpg', {
    name: 'A Stay Beyond the Expected',
    description: 'Story campaign image illustrating an elevated guest stay experience',
    tags: ['story', 'stay', 'experience'],
    width: 1600,
    height: 1065,
  }),
  sample('a-taste-of-minnesotas-diverse-dining-scene.jpg', {
    name: 'A Taste of Minnesota\u2019s Diverse Dining Scene',
    description: 'Story campaign image for a feature on the local dining scene',
    tags: ['story', 'dining'],
    width: 1600,
    height: 1066,
  }),
  sample('boston-getaway-third-night-free.jpg', {
    name: 'Boston Getaway \u2013 Third Night Free',
    description: 'Offer campaign image for a Boston getaway package',
    tags: ['offer', 'getaway', 'boston'],
    width: 1600,
    height: 1066,
  }),
  sample('capranea-pops-up-at-jackson-hole.jpg', {
    name: 'Capranea Pops Up at Jackson Hole',
    description: 'Story campaign image for a ski-brand pop-up feature at a mountain resort',
    tags: ['story', 'ski', 'jackson-hole'],
    width: 1600,
    height: 900,
  }),
  sample('celebrating-65-years-of-impeccable-service.jpg', {
    name: 'Celebrating 65 Years of Impeccable Service',
    description: 'Story campaign image marking an anniversary of service',
    tags: ['story', 'anniversary', 'service'],
    width: 1600,
    height: 1600,
  }),
  sample('colorado-residents-and-neighbours-rate.jpg', {
    name: 'Colorado Residents & Neighbours Rate',
    description: 'Offer campaign image for a local-residents rate promotion',
    tags: ['offer', 'local-rate', 'colorado'],
    width: 1600,
    height: 1068,
  }),
  sample('explore-four-seasons.jpg', {
    name: 'Explore Four Seasons',
    description: 'Discover-section campaign image for browsing destinations and experiences',
    tags: ['discover', 'destinations'],
    width: 2000,
    height: 1125,
  }),
  sample('family-getaway.jpg', {
    name: 'Family Getaway',
    description: 'Offer campaign image for a family getaway package',
    tags: ['offer', 'family', 'getaway'],
    width: 1280,
    height: 1600,
  }),
  sample('four-seasons-celebrates-65-years-of-service.jpg', {
    name: 'Four Seasons Celebrates 65 Years of Service',
    description: 'Story campaign image marking a 65-year service anniversary',
    tags: ['story', 'anniversary', 'service'],
    width: 1600,
    height: 1028,
  }),
  sample('meetings-and-events.jpg', {
    name: 'Meetings & Events',
    description: 'Meetings and events section campaign image for a conference space',
    tags: ['meetings', 'events'],
    width: 2000,
    height: 1125,
  }),
  sample('new-years-eve-package.jpg', {
    name: 'New Year\u2019s Eve Package',
    description: 'Offer campaign image for a New Year\u2019s Eve package',
    tags: ['offer', 'new-years-eve', 'celebration'],
    width: 1600,
    height: 1066,
  }),
  sample('seattle-getaway-15-percent-off.jpg', {
    name: 'Seattle Getaway \u2013 15% Off',
    description: 'Offer campaign image for a Seattle getaway discount package',
    tags: ['offer', 'getaway', 'seattle'],
    width: 1600,
    height: 1066,
  }),
  sample('specialty-suite-experience.jpg', {
    name: 'Specialty Suite Experience',
    description: 'Offer campaign image for a specialty suite package',
    tags: ['offer', 'suite', 'rooms'],
    width: 1600,
    height: 1066,
  }),
  sample('the-seasons-best-resortwear.jpg', {
    name: 'The Season\u2019s Best Resortwear',
    description: 'Story campaign image for a seasonal resortwear feature',
    tags: ['story', 'resortwear', 'fashion'],
    width: 1600,
    height: 1067,
  }),
  sample('windy-city-getaway.jpg', {
    name: 'Windy City Getaway',
    description: 'Offer campaign image for a Chicago getaway package',
    tags: ['offer', 'getaway', 'chicago'],
    width: 1600,
    height: 1066,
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
