/**
 * ?demo=1: a sample resort page, voice guide and canned WRITER answers, so the panel can be
 * reviewed with no Experience Workspace sign-in and no WRITER key. Nothing leaves the browser.
 * The sample brand is fictional on purpose.
 */
import { MODEL } from './api.js';
import {
  DEFAULT_VOICE_PATH, parseCheckResult, parseRewriteResult, presetById, replaceSegmentHtml, truncate, voiceGuideUrl,
} from './model.js';

const PAGE = { org: 'demo', site: 'sample-resort', path: '/stays/beach-retreat' };

const YOGA_BLOCK = 1;
const YOGA = {
  heading: 'Sunrise yoga on the beach',
  intro: 'Join our world-class instructors for an unforgettable session as the sun comes up!',
  details: 'Mats, towels and fresh coconut water are all included. Book now before spots run out.',
};

const button = (href, label) => `<p><strong><a href="${href}">${label}</a></strong></p>`;
const block = (name, index, ...rows) => `<div class="${name}" data-block-index="${index}"><div><div>${rows.join('')}</div></div></div>`;

const PAGE_HTML = [
  '<main><div>',
  block('hero', 0,
    '<h1>Where the tide sets the pace</h1>',
    '<p>Slow mornings, warm sand and a room that opens straight onto the sea.</p>',
    button('/stays', 'Plan your stay')),
  '</div><div>',
  block('cards', YOGA_BLOCK,
    `<h3>${YOGA.heading}</h3>`,
    `<p>${YOGA.intro}</p>`,
    '<p>Mats, towels and fresh <a href="/dining/drinks">coconut water</a> are all included. Book now before spots run out.</p>',
    button('/experiences/sunrise-yoga', 'Reserve a mat')),
  block('promo', 2,
    '<h2>Spa offer: 20% off weekday treatments</h2>',
    '<p>Our therapists use warm stones and oils pressed from island botanicals. Enjoy 20% off any 90-minute treatment, Monday to Thursday.</p>',
    button('/spa', 'See treatments')),
  block('teaser', 3,
    '<h2>Dinner by the water</h2>',
    '<p>Grilled catch of the day with lime and sea salt, served at tables set in the sand.</p>',
    button('/dining', 'View the menu')),
  '</div></main>',
].join('');

export const DEMO_BLOCKS = [
  { value: '0', label: 'Hero' },
  { value: '1', label: 'Experience card: Sunrise yoga' },
  { value: '2', label: 'Spa offer' },
  { value: '3', label: 'Dining teaser' },
];

const VOICE_HTML = [
  '<body><header></header><main><div>',
  '<h1>Voice guide</h1>',
  '<p>Warm, understated, never salesy.</p>',
  '<p>Speak to the guest as "you".</p>',
  '<p>No exclamation marks.</p>',
  '<p>Prefer specific sensory detail over superlatives.</p>',
  '</div></main><footer></footer></body>',
].join('');

const ISSUES = [
  {
    quote: 'as the sun comes up!',
    issue: 'Uses an exclamation mark. The voice guide says no exclamation marks.',
    severity: 'high',
    suggestion: 'as the sun comes up.',
  },
  {
    quote: 'world-class instructors',
    issue: '"World-class" is a superlative. The guide prefers specific sensory detail.',
    severity: 'medium',
    suggestion: 'instructors who know this beach well',
  },
  {
    quote: 'Book now before spots run out.',
    issue: 'Creates urgency, which reads as salesy rather than warm and understated.',
    severity: 'medium',
    suggestion: 'Spaces are limited, so you may want to reserve a mat.',
  },
];

const REWRITES = {
  voice: {
    intro: 'Start the day with an instructor who knows this beach well, as first light reaches the water.',
    details: 'Mats, towels and fresh coconut water are waiting for you. Spaces are limited, so you may want to reserve a mat early.',
  },
  shorter: {
    heading: 'Sunrise yoga',
    intro: 'Morning yoga on the sand with our resident instructor.',
    details: 'Mats, towels and coconut water included. Spaces are limited.',
  },
  descriptive: {
    intro: 'Unroll your mat on cool, damp sand as the sky turns from grey to gold, while an instructor guides slow breathing to the sound of the waves.',
    details: 'Mats, towels and fresh coconut water are laid out before you arrive. Spaces are limited, so you may want to reserve a mat the evening before.',
  },
  mobile: {
    intro: 'Yoga on the sand at first light, led by our resident instructor.',
    details: 'Mats, towels and coconut water included.',
  },
};

/** The sample card's heading, intro and details, wherever they are in the scope and whatever they say now. */
function cardParts(blocks) {
  const card = blocks.filter((b) => b.segment === YOGA_BLOCK);
  const paragraphs = card.filter((b) => b.kind === 'paragraph');
  return [['heading', card.find((b) => b.kind === 'heading')], ['intro', paragraphs[0]], ['details', paragraphs[1]]]
    .filter(([, b]) => b);
}

const META = 'Sunrise yoga on the beach: an unhurried session on cool sand at first light, with mats, towels and fresh coconut water included.';

export const DEMO_NOTE = 'Demo answers cover the "Sunrise yoga on the beach" card. Pick it as the block to see a rewrite.';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Canned WRITER answers, run through the same validation as real ones. */
export function createDemoWriter() {
  return {
    model: `${MODEL} (demo)`,
    async ping() {
      await wait(300);
      return true;
    },
    async check({ blocks }) {
      await wait(700);
      const issues = ISSUES.map((i) => ({ ...i, blockIndex: blocks.findIndex((b) => b.text.includes(i.quote)) }));
      return parseCheckResult(JSON.stringify({ issues }), blocks);
    },
    async rewrite({ blocks, preset }) {
      await wait(700);
      if (presetById(preset).single) return parseRewriteResult(JSON.stringify({ text: META }), blocks, preset);
      const canned = REWRITES[presetById(preset).value] ?? {};
      const out = cardParts(blocks).filter(([part]) => canned[part])
        .map(([part, b]) => ({ blockIndex: b.index, text: canned[part] }));
      return { ...parseRewriteResult(JSON.stringify({ blocks: out }), blocks, preset), note: out.length ? '' : DEMO_NOTE };
    },
  };
}

const response = (status, body) => ({
  ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body),
});

/** A stand-in for the Experience Workspace editor: live document, replace, assistant and comparison. */
export function createDemoWorkspace({ notify }) {
  let html = PAGE_HTML;
  let blockIndex = 1;
  const listeners = new Set();
  const snapshot = () => ({ html, selection: { blockIndex }, editable: true });
  const emit = () => listeners.forEach((cb) => cb(snapshot()));

  const actions = {
    subscribeLiveDocument(cb) {
      listeners.add(cb);
      setTimeout(() => cb(snapshot()));
      return () => listeners.delete(cb);
    },
    async sendHTML(sent, { replace = false, expected } = {}) {
      await wait(300);
      if (expected && (expected.html !== html || expected.blockIndex !== blockIndex)) return { ok: false, error: 'STALE_LIVE' };
      notify(`Demo: this HTML would go to the editor: ${truncate(sent, 600)}`);
      if (replace) {
        html = replaceSegmentHtml(html, blockIndex, sent);
        emit();
      }
      return { ok: true };
    },
    setPrompt(text) {
      notify(`Demo: the assistant would be prefilled with: ${truncate(text, 600)}`);
    },
    async saveDocument() {
      await wait(200);
      return { ok: true };
    },
    openComparison({ candidate, baseline }) {
      notify(`Demo: Workspace would compare the ${candidate} with the ${baseline} page.`);
    },
    setHash(hash) {
      notify(`Demo: Workspace would open ${hash} so you can create it.`);
    },
    async daFetch(url) {
      await wait(200);
      return url === voiceGuideUrl(PAGE, DEFAULT_VOICE_PATH) ? response(200, VOICE_HTML) : response(404, '');
    },
  };

  return {
    demo: true,
    embedded: false,
    page: { ...PAGE },
    capabilities: { liveDocument: 1, sendHTMLReplace: 1 },
    actions,
    /** Moves the demo cursor to another block, as clicking on the page would. */
    select(index) {
      blockIndex = index;
      emit();
    },
  };
}
