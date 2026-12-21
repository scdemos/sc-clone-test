/**
 * Pure helpers for the WRITER panel (Node-testable, no DOM globals): prompt builders,
 * response validation, summaries and history notes. HTML reading lives in html.js and
 * the word diff in diff.js; both are re-exported here.
 */
import { htmlToText } from './html.js';

export {
  applyTextChanges, blockHtml, extractBlocks, htmlToText, replaceSegmentHtml,
} from './html.js';
export { wordDiff } from './diff.js';

export const VOICE_CHAR_LIMIT = 4000;
export const SCOPE_CHAR_LIMIT = 12000;
export const DEFAULT_VOICE_PATH = '/brand/voice-guide';
export const GENERIC_VOICE = 'Clear, warm, concise. Use plain words and short sentences. Speak to the reader as "you". Avoid hype, jargon and exclamation marks.';
export const SEVERITIES = ['high', 'medium', 'low'];
export const KIND_LABELS = {
  heading: 'Heading', paragraph: 'Paragraph', 'list item': 'List item', button: 'Button label', text: 'Text',
};

export const PRESETS = [
  { value: 'voice', label: 'In our voice', task: 'Rewrite each block in the brand voice. Keep the meaning and every fact.' },
  { value: 'shorter', label: 'Shorter', task: 'Make each block noticeably shorter, in the brand voice. Keep the key facts.' },
  { value: 'descriptive', label: 'More descriptive', task: 'Make each block more descriptive with specific, concrete detail, in the brand voice. Do not invent facts.' },
  { value: 'mobile', label: 'For a mobile screen (60 words max)', task: 'Rewrite for a mobile screen: all blocks together must be 60 words or fewer. Keep headings and button labels short.', maxWords: 60 },
  { value: 'meta', label: 'Meta description (155 characters max)', task: 'Write one meta description for this content, 155 characters or fewer, in the brand voice.', maxChars: 155, single: true },
];

export const presetById = (id) => PRESETS.find((p) => p.value === id) ?? PRESETS[0];

/** Validates an http(s) URL; returns empty string for javascript:, data:, or invalid URLs. */
export function safeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const parsed = new URL(value.trim());
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

/** Escapes HTML special characters for safe HTML fragment assembly. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const countWords = (text) => (String(text ?? '').match(/\S+/g) ?? []).length;

/** Cuts text at a word to at most `limit` characters, ending with an ellipsis when cut. */
export function truncate(text, limit) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit - 1);
  const atWord = cut.replace(/\s+\S*$/, '');
  return `${(atWord.length > limit / 2 ? atWord : cut).trimEnd()}\u2026`;
}

/** The voice guide page as plain text, capped at 4,000 characters. */
export function voiceGuideText(html) {
  const text = htmlToText(html);
  if (text.length <= VOICE_CHAR_LIMIT) return text;
  return truncate(text, VOICE_CHAR_LIMIT);
}

/** A clean site path for the voice guide ('/brand/voice-guide'), or '' when it isn't one. */
export function normalizeVoicePath(value) {
  const path = `/${String(value ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/\.html$/i, '')}`;
  if (path === '/' || /\.\.|\/\/|[^a-z0-9/_-]/i.test(path)) return '';
  return path;
}

export function voiceGuideUrl({ org, site }, path) {
  return `https://admin.da.live/source/${org}/${site}${path}.html`;
}

/** Keeps text blocks until the character budget is spent, so a long page stays one sensible request. */
export function limitBlocks(blocks, max = SCOPE_CHAR_LIMIT) {
  let used = 0;
  const kept = [];
  for (const block of blocks) {
    if (used + block.text.length > max && kept.length) break;
    kept.push(block);
    used += block.text.length;
  }
  return { blocks: kept, truncated: kept.length < blocks.length };
}

function voiceSection(voice) {
  const text = voice?.text?.trim();
  if (!text || voice.generic) return `No brand voice guide is available. Use this generic voice: ${GENERIC_VOICE}`;
  return `Brand voice guide:\n"""\n${text}\n"""`;
}

const blocksJson = (blocks) => JSON.stringify(blocks.map((b) => ({ blockIndex: b.index, type: b.kind, text: b.text })));

const schema = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });

export const CHECK_FORMAT = {
  type: 'json_schema',
  json_schema: {
    schema: schema({
      issues: {
        type: 'array',
        items: schema({
          blockIndex: { type: 'integer' },
          quote: { type: 'string' },
          issue: { type: 'string' },
          severity: { type: 'string', enum: SEVERITIES },
          suggestion: { type: 'string' },
        }),
      },
    }),
  },
};

const REWRITE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    schema: schema({ blocks: { type: 'array', items: schema({ blockIndex: { type: 'integer' }, text: { type: 'string' } }) } }),
  },
};

const META_FORMAT = { type: 'json_schema', json_schema: { schema: schema({ text: { type: 'string' } }) } };

/** Chat request (without model) asking WRITER to check the blocks against the voice guide. */
export function buildCheckRequest({ voice, blocks }) {
  const system = [
    'You are a copy editor. Check web page copy against the brand voice below.',
    voiceSection(voice),
    'Rules:',
    '- Report only real problems against the voice: tone, word choice, punctuation, hype or unsupported claims.',
    '- "quote" must be copied exactly, character for character, from the text of the block it is in. Keep it short.',
    '- "suggestion" is replacement text for the quote only, in the brand voice, with no explanation.',
    '- "severity" is "high" when a rule of the voice is broken, "medium" when the copy works against the voice, "low" for polish.',
    '- If nothing needs fixing, return an empty list.',
    'Answer with JSON only: {"issues":[{"blockIndex":0,"quote":"","issue":"","severity":"medium","suggestion":""}]}',
  ].join('\n');
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `Text blocks to check (JSON):\n${blocksJson(blocks)}` },
    ],
    temperature: 0.2,
    max_tokens: 2000,
    response_format: CHECK_FORMAT,
  };
}

/** Chat request (without model) for a rewrite preset plus an optional instruction from the author. */
export function buildRewriteRequest({ voice, blocks, preset, instruction = '' }) {
  const p = presetById(preset);
  const extra = instruction.trim() ? `Also follow this instruction from the author: ${instruction.trim()}` : '';
  const answer = p.single
    ? 'Answer with JSON only: {"text":""}'
    : 'Answer with JSON only: {"blocks":[{"blockIndex":0,"text":""}]}, one entry per block, in the same order.';
  const system = [
    'You rewrite web page copy for a brand.',
    voiceSection(voice),
    `Task: ${p.task}`,
    extra,
    'Rules:',
    '- Keep facts, names, prices, dates and offers. Do not add claims.',
    '- Keep each block\'s role: headings stay headings, button labels stay a few words.',
    '- Plain text only: no markdown, HTML or quotation marks around the text.',
    answer,
  ].filter(Boolean).join('\n');
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `Text blocks (JSON):\n${blocksJson(blocks)}` },
    ],
    temperature: 0.7,
    max_tokens: p.single ? 300 : 2000,
    response_format: p.single ? META_FORMAT : REWRITE_FORMAT,
  };
}

/** Parses model output as JSON, tolerating a ```json fence. Returns undefined when it isn't JSON. */
function readJson(content) {
  const text = String(content ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const cleanText = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/**
 * Validates a check answer against the blocks that were sent. Drops items with an unknown
 * blockIndex, a quote that isn't in that block, an unknown severity or no issue text.
 * Returns { ok, issues, dropped }; ok is false when the answer isn't the expected JSON.
 */
export function parseCheckResult(content, blocks) {
  const data = readJson(content);
  const list = Array.isArray(data) ? data : data?.issues;
  if (!Array.isArray(list)) return { ok: false, issues: [], dropped: 0 };
  const seen = new Set();
  const issues = [];
  list.forEach((item) => {
    const block = Number.isInteger(item?.blockIndex) ? blocks[item.blockIndex] : undefined;
    const quote = cleanText(item?.quote);
    const issue = cleanText(item?.issue);
    const severity = cleanText(item?.severity).toLowerCase();
    const key = `${item?.blockIndex}|${quote}`;
    if (!block || !quote || !issue || !SEVERITIES.includes(severity) || seen.has(key)) return;
    if (!block.text.includes(quote)) return;
    seen.add(key);
    issues.push({ blockIndex: item.blockIndex, quote, issue, severity, suggestion: cleanText(item?.suggestion) });
  });
  return { ok: true, issues, dropped: list.length - issues.length };
}

/**
 * Validates a rewrite answer: { ok, changes: [{ blockIndex, before, after }], text?, warning? }.
 * Unknown blocks, empty text and unchanged blocks are left out.
 */
export function parseRewriteResult(content, blocks, preset) {
  const p = presetById(preset);
  const data = readJson(content);
  if (p.single) {
    const raw = cleanText(typeof data === 'string' ? data : data?.text);
    if (!raw) return { ok: false, changes: [] };
    const text = truncate(raw, p.maxChars);
    return { ok: true, changes: [], text, warning: text !== raw ? `Shortened to ${p.maxChars} characters.` : '' };
  }
  const list = Array.isArray(data) ? data : data?.blocks;
  if (!Array.isArray(list)) return { ok: false, changes: [] };
  const changes = [];
  list.forEach((item) => {
    const block = Number.isInteger(item?.blockIndex) ? blocks[item.blockIndex] : undefined;
    const after = cleanText(item?.text);
    if (!block || !after || after === block.text || changes.some((c) => c.blockIndex === block.index)) return;
    changes.push({ blockIndex: block.index, before: block.text, after });
  });
  let warning = '';
  if (p.maxWords) {
    const unchanged = blocks.filter((b) => !changes.some((c) => c.blockIndex === b.index));
    const words = countWords([...changes.map((c) => c.after), ...unchanged.map((b) => b.text)].join(' '));
    if (words > p.maxWords) warning = `${words} words: over the ${p.maxWords}-word limit.`;
  }
  return { ok: true, changes, warning };
}

/** "3 issues: 1 high, 2 medium", or "No issues found". */
export function summarizeIssues(issues = []) {
  if (!issues.length) return 'No issues found';
  const counts = SEVERITIES
    .map((s) => [s, issues.filter((i) => i.severity === s).length])
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${s}`);
  return `${issues.length} issue${issues.length === 1 ? '' : 's'}: ${counts.join(', ')}`;
}

/** The block's text with the first occurrence of `quote` replaced, or null when the quote is gone. */
export function applyQuote(text, quote, suggestion) {
  const at = text.indexOf(quote);
  if (at === -1) return null;
  return `${text.slice(0, at)}${suggestion}${text.slice(at + quote.length)}`.replace(/\s+/g, ' ').trim();
}

/** The Experience Workspace assistant prompt for edits the panel can't make itself. */
export function replacePrompt(pairs) {
  return pairs.map(({ before, after }) => `Replace "${before}" with "${after}"`).join('\n');
}

export const metaPrompt = (text) => `Set this page's meta description to "${text}"`;

const clock = (at) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const METHODS = { replace: 'replaced in the editor', assistant: 'sent to the assistant' };

/** The session's applied changes as plain text for a review ticket. */
export function formatHistoryNote(entries) {
  if (!entries.length) return 'No changes applied with WRITER in this session.';
  const lines = [`Copy changes made with WRITER (${entries.length})`, ''];
  entries.forEach((e, i) => {
    lines.push(`${i + 1}. ${clock(e.at)} \u00b7 ${e.path} \u00b7 ${e.source} \u00b7 ${e.model} \u00b7 ${METHODS[e.method] ?? e.method}`);
    lines.push(`   Before: ${truncate(e.before, 200)}`);
    lines.push(`   After: ${truncate(e.after, 200)}`);
  });
  return lines.join('\n');
}
