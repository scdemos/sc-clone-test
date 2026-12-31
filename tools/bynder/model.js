/**
 * Pure helpers (Node-testable, no DOM): portal validation, Bynder search and
 * Dynamic Asset Transformation (DAT) URLs, asset mapping, rights checks and
 * the escaped <img> HTML that goes onto the page.
 */

export const RIGHTS_WARNING = 'Limited rights: check usage before publishing';

/** Domains the shipped CSP allows. A custom portal domain must be added to bynder.html first. */
export const CSP_DOMAINS = ['bynder.com', 'getbynder.com'];

export const TYPE_OPTIONS = [
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Videos' },
  { value: 'all', label: 'All' },
];

export const CROP_PRESETS = [
  { value: 'original', label: 'Original' },
  { value: 'hero', label: '16:9 hero (1920 × 1080)', width: 1920, height: 1080 },
  { value: 'card', label: '4:3 card (1200 × 900)', width: 1200, height: 900 },
  { value: 'square', label: '1:1 (1080 × 1080)', width: 1080, height: 1080 },
];

export const MAX_LIMIT = 1000;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const FORMATS = ['jpg', 'png'];

/** Validates an http(s) URL; returns '' for javascript:, data: or invalid URLs. */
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

/**
 * The portal as a bare host ("brand.bynder.com"), or '' when it isn't one.
 * Accepts a pasted "https://brand.bynder.com/" but rejects http, ports, paths and credentials.
 */
export function normalizePortal(value) {
  if (typeof value !== 'string') return '';
  const host = value.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  return HOST.test(host) ? host : '';
}

/** True when the shipped CSP already allows this portal host. */
export function isCspAllowedPortal(host) {
  const clean = normalizePortal(host);
  return Boolean(clean) && CSP_DOMAINS.some((d) => clean.endsWith(`.${d}`));
}

/**
 * Trial portals known not to issue permanent tokens, so no token value can ever connect them.
 * Entering one here switches the panel to local sample assets instead of calling the API.
 */
export const SANDBOX_PORTALS = ['wave-trial.getbynder.com'];

/** True when this portal can't authenticate, so the panel should fall back to sample assets. */
export function isSandboxPortal(host) {
  return SANDBOX_PORTALS.includes(normalizePortal(host));
}

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** "beach, Spa ,, pool" -> ['beach', 'Spa', 'pool'] */
export function parseTags(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return list.map((t) => String(t).trim()).filter(Boolean);
}

/** GET https://{portal}/api/v4/media/ with keyword, type, tags, limit, page and orderBy. */
export function searchUrl(portal, {
  keyword = '', type = 'all', tags = '', limit = 50, page = 1, orderBy = '',
} = {}) {
  const host = normalizePortal(portal);
  if (!host) throw new TypeError('invalid-portal');
  const params = new URLSearchParams();
  const kw = String(keyword ?? '').trim();
  if (kw) params.set('keyword', kw);
  if (type && type !== 'all') params.set('type', type);
  const tagList = parseTags(tags);
  if (tagList.length) params.set('tags', tagList.join(','));
  params.set('limit', String(clampInt(limit, 1, MAX_LIMIT, 50)));
  params.set('page', String(clampInt(page, 1, Number.MAX_SAFE_INTEGER, 1)));
  if (orderBy) params.set('orderBy', String(orderBy));
  return `https://${host}/api/v4/media/?${params}`;
}

function truthyFlag(value) {
  if (Array.isArray(value)) return value.some(truthyFlag);
  if (typeof value === 'string') return !['', '0', 'false', 'no', 'none'].includes(value.trim().toLowerCase());
  return Boolean(value);
}

/** Bynder's property_limitedrights may be a boolean, a number, a string or a list of option values. */
export function hasLimitedRights(raw) {
  return truthyFlag(raw?.property_limitedrights);
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** Maps a Bynder media item into the shape the panel uses. */
export function toAsset(raw = {}) {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? '').trim() || 'Untitled asset',
    description: String(raw.description ?? '').trim(),
    tags: parseTags(raw.tags),
    type: String(raw.type ?? 'image'),
    width: toNumber(raw.width),
    height: toNumber(raw.height),
    extension: parseTags(raw.extension)[0] ?? '',
    thumb: safeUrl(raw.thumbnails?.thul),
    preview: safeUrl(raw.thumbnails?.webimage) || safeUrl(raw.thumbnails?.thul),
    transformBaseUrl: safeUrl(raw.transformBaseUrl),
    limitedRights: hasLimitedRights(raw),
  };
}

export function presetFor(value) {
  return CROP_PRESETS.find((p) => p.value === value) ?? CROP_PRESETS[0];
}

/** The size an image is placed at: the preset's, or the asset's own for Original. */
export function presetSize(asset, preset) {
  const p = presetFor(preset);
  if (p.width && p.height) return { width: p.width, height: p.height };
  return { width: asset?.width || 0, height: asset?.height || 0 };
}

function transformBase(asset, portal) {
  const base = asset?.transformBaseUrl ? safeUrl(asset.transformBaseUrl) : '';
  if (base) return base;
  const host = normalizePortal(portal);
  if (!host || !asset?.id) return '';
  return `https://${host}/transform/${encodeURIComponent(asset.id)}/${encodeURIComponent(asset.name || 'asset')}`;
}

/**
 * DAT URL: {base}?io=transform:fill,width:{w},height:{h}[&focuspoint=x,y][&format=jpg|png][&quality=1..100].
 * Starts from transformBaseUrl when Bynder sends one, else https://{portal}/transform/{id}/{name}.
 * Original without known dimensions returns the base URL (WebP by default).
 */
export function transformUrl(asset, {
  portal = '', preset = 'original', focus, format, quality,
} = {}) {
  const base = transformBase(asset, portal);
  if (!base) return '';
  const url = new URL(base);
  const { width, height } = presetSize(asset, preset);
  const parts = [];
  if (width && height) parts.push(`io=transform:fill,width:${width},height:${height}`);
  if (focus && Number.isFinite(Number(focus.x)) && Number.isFinite(Number(focus.y))) {
    const clamp = (v) => Math.min(1, Math.max(0, Number(v)));
    parts.push(`focuspoint=${clamp(focus.x)},${clamp(focus.y)}`);
  }
  if (FORMATS.includes(format)) parts.push(`format=${format}`);
  if (quality !== undefined && quality !== null && quality !== '') {
    parts.push(`quality=${clampInt(quality, 1, 100, 80)}`);
  }
  url.search = parts.join('&');
  return url.href;
}

/**
 * The HTML that goes onto the page: one <img> with the DAT URL, alt text, the preset's size
 * and the Bynder asset ID in title so the image can be traced back. Every value is escaped.
 */
export function imageHtml({
  src, alt = '', width = 0, height = 0, assetId = '',
}) {
  const attrs = [`src="${escapeHtml(src)}"`, `alt="${escapeHtml(alt)}"`];
  if (toNumber(width) && toNumber(height)) attrs.push(`width="${toNumber(width)}"`, `height="${toNumber(height)}"`);
  if (assetId) attrs.push(`title="${escapeHtml(`Bynder asset ${assetId}`)}"`);
  return `<img ${attrs.join(' ')}>`;
}

/**
 * Everything needed to place an asset: { src, alt, width, height, assetId, html, limitedRights }.
 * Videos are placed as their poster image at the asset's size; DAT presets apply to images only.
 */
export function placement(asset, {
  portal = '', preset = 'original', alt, decorative = false,
} = {}) {
  const isImage = asset?.type === 'image';
  const src = isImage ? transformUrl(asset, { portal, preset }) : (asset?.preview || asset?.thumb || '');
  const size = isImage ? presetSize(asset, preset) : { width: asset?.width || 0, height: asset?.height || 0 };
  const altText = decorative ? '' : String(alt ?? asset?.description ?? '').trim();
  const attrs = {
    src, alt: altText, width: size.width, height: size.height, assetId: asset?.id ?? '',
  };
  return { ...attrs, html: src ? imageHtml(attrs) : '', limitedRights: Boolean(asset?.limitedRights) };
}

/** Inserting at the cursor wraps the image in a paragraph, as ew-image-studio does for new content. */
export function insertHtml(html) {
  return html ? `<p>${html}</p>` : '';
}

export function formatDimensions(width, height) {
  return width && height ? `${width} × ${height}` : '';
}
