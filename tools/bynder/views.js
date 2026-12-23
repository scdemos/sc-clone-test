/**
 * Browse, asset details and settings views. Views only read ctx.state and
 * call the flows on ctx; panel.js owns state and talks to the SDK.
 * All text goes through el() as text nodes; image URLs through safeUrl().
 */
import {
  CROP_PRESETS, RIGHTS_WARNING, TYPE_OPTIONS, formatDimensions, isCspAllowedPortal, normalizePortal, safeUrl,
} from './model.js';
import {
  el, icon, iconButton, picker, searchField, statusLight, toggle,
} from './ui.js';

const CONNECTION = {
  none: ['neutral', 'Not connected'],
  checking: ['busy', 'Checking…'],
  connected: ['ok', 'Connected'],
  'invalid-token': ['error', 'Invalid token'],
  unreachable: ['error', 'Portal unreachable'],
  demo: ['warn', 'Demo: sample assets'],
  sandbox: ['warn', 'Sample data'],
};

function note(level, text, extra = {}) {
  return el('p', { className: `ext-note is-${level}`, role: level === 'error' ? 'alert' : undefined, ...extra },
    level === 'error' || level === 'warn' ? icon('alertdiamond') : null, el('span', {}, text));
}

// ---------- browse ----------

export function browseToolbar(ctx) {
  const { state } = ctx;
  const tags = el('input', {
    key: 'tags',
    type: 'text',
    className: 'nx-input',
    placeholder: 'Tags, comma-separated',
    'aria-label': 'Filter by tags, comma-separated',
    value: state.tags,
    autocomplete: 'off',
    onInput: (e) => ctx.setFilter({ tags: e.target.value }, true),
  });
  return el('div', { className: 'ext-toolbar' },
    searchField({
      key: 'search',
      value: state.query,
      label: 'Search Bynder',
      placeholder: 'Search assets',
      onInput: (query) => ctx.setFilter({ query: query ?? '' }, true),
    }),
    el('div', { className: 'ext-filter-row' },
      picker({
        key: 'type',
        label: 'Asset type',
        items: TYPE_OPTIONS,
        value: state.type,
        onChange: (type) => ctx.setFilter({ type }, false),
      }),
      el('div', { className: 'ext-tags-wrap' }, tags)));
}

function assetCard(ctx, asset) {
  const thumb = safeUrl(asset.thumb);
  const media = thumb
    ? el('img', {
      src: thumb, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false',
    })
    : el('span', { className: 'ext-thumb-empty' }, icon('image'));
  const button = el('button', {
    type: 'button',
    className: 'ext-asset',
    key: `asset-${asset.id}`,
    title: asset.name,
    onClick: () => ctx.openAsset(asset),
  },
  el('span', { className: 'ext-thumb' }, media,
    asset.type !== 'image' ? el('span', { className: 'ext-badge' }, asset.type === 'video' ? 'Video' : asset.type) : null),
  el('span', { className: 'ext-asset-name' }, asset.name),
  asset.limitedRights ? statusLight('warn', 'Limited rights') : null);
  ctx.draggable(button, () => ctx.placementFor(asset, { preset: 'original', alt: asset.description, decorative: false }), 'grid');
  return el('li', {}, button);
}

export function results(ctx) {
  const { state } = ctx;
  if (!ctx.hasClient()) {
    return el('div', { className: 'ext-empty' },
      el('p', {}, 'Connect your Bynder portal to search approved assets.'),
      el('button', {
        type: 'button', className: 'nx-btn-accent nx-btn-sm', key: 'go-settings', onClick: () => ctx.setTab('settings'),
      }, 'Open settings'));
  }
  if (state.loading) {
    return el('div', { className: 'ext-empty', role: 'status' },
      el('span', { className: 'nx-loading-spinner', 'aria-hidden': 'true' }), ' Searching Bynder…');
  }
  if (state.error) {
    return el('div', { className: 'ext-stack' },
      note('error', state.error),
      el('button', {
        type: 'button', className: 'nx-action-btn nx-btn-sm', key: 'retry', onClick: () => ctx.search(),
      }, icon('refresh'), 'Try again'));
  }
  if (!state.assets.length) {
    return el('p', { className: 'ext-empty' }, 'No assets match. Try another keyword, type or tag.');
  }
  return el('div', { className: 'ext-stack' },
    el('p', { className: 'ext-section-title' },
      `${state.assets.length}${state.hasMore ? '+' : ''} assets`),
    el('ul', { className: 'ext-grid' }, state.assets.map((a) => assetCard(ctx, a))),
    ctx.caps.drag || ctx.standalone
      ? el('p', { className: 'ext-help' }, 'Select an asset for details, or drag it onto the page.')
      : null,
    state.hasMore && el('button', {
      type: 'button',
      className: 'nx-action-btn nx-btn-sm ext-more',
      key: 'load-more',
      disabled: state.loadingMore,
      onClick: () => ctx.loadMore(),
    }, state.loadingMore ? 'Loading…' : 'Load more'));
}

// ---------- asset details ----------

function metaRow(label, value) {
  if (!value) return [];
  return [el('dt', {}, label), el('dd', {}, value)];
}

function replaceChooser(ctx) {
  const { choose } = ctx.state;
  if (!choose) return null;
  return el('div', { className: 'ext-card', role: 'group', 'aria-label': 'Choose the image to replace' },
    el('p', { className: 'ext-help' }, 'This block has several images. Which one should be replaced?'),
    el('div', { className: 'ext-actions' }, choose.images.map((img, which) => el('button', {
      type: 'button',
      className: 'nx-action-btn nx-btn-sm',
      key: `choose-${which}`,
      onClick: () => ctx.replaceSelected({ which, snap: choose.snap }),
    }, img.label)),
    el('button', {
      type: 'button', className: 'nx-action-btn-quiet nx-btn-sm', key: 'choose-cancel', onClick: () => ctx.set({ choose: null }),
    }, 'Cancel')));
}

export function detailsView(ctx) {
  const { state, caps } = ctx;
  const asset = state.selected;
  const isImage = asset.type === 'image';
  const placed = ctx.placementFor(asset);
  const preview = safeUrl(asset.preview);
  const media = el('div', { className: 'ext-preview' },
    preview ? el('img', { src: preview, alt: '', draggable: 'false' }) : el('span', { className: 'ext-thumb-empty' }, icon('image')));
  ctx.draggable(media, () => ctx.placementFor(asset), 'details');

  const htmlCode = el('code', { id: 'ext-html-preview' }, placed.html);
  const altInput = el('textarea', {
    id: 'ext-alt',
    key: 'alt',
    className: 'ext-textarea',
    rows: '3',
    disabled: state.decorative,
    value: state.decorative ? '' : state.alt,
    onInput: (e) => {
      state.alt = e.target.value;
      htmlCode.textContent = ctx.placementFor(asset).html;
    },
  });

  return el('div', { className: 'ext-body ext-details', id: 'ext-details', role: 'tabpanel', 'aria-labelledby': 'tab-browse' },
    el('button', {
      type: 'button', className: 'nx-action-btn-quiet nx-btn-sm ext-back', key: 'back', onClick: () => ctx.closeAsset(),
    }, icon('chevronleft', 10), 'Back to results'),
    media,
    el('h3', { className: 'ext-asset-title' }, asset.name),
    asset.limitedRights ? statusLight('warn', RIGHTS_WARNING) : null,
    asset.description ? el('p', { className: 'ext-desc' }, asset.description) : null,
    el('dl', { className: 'ext-meta' },
      ...metaRow('Type', asset.type),
      ...metaRow('Dimensions', formatDimensions(asset.width, asset.height)),
      ...metaRow('Format', asset.extension.toUpperCase()),
      ...metaRow('Tags', asset.tags.join(', '))),
    el('section', { className: 'ext-card' },
      el('h3', {}, 'Place on the page'),
      isImage
        ? el('div', { className: 'ext-field' },
          el('span', { className: 'ext-label', id: 'ext-crop-label' }, 'Crop'),
          picker({
            key: 'preset', label: 'Crop preset', items: CROP_PRESETS, value: state.preset, onChange: (preset) => ctx.set({ preset }),
          }))
        : el('p', { className: 'ext-help' }, 'Videos are placed as their poster image.'),
      el('div', { className: 'ext-field' },
        el('label', { className: 'ext-label', for: 'ext-alt' }, 'Alt text'),
        altInput),
      toggle({
        key: 'decorative', label: 'Decorative image', checked: state.decorative, onChange: (decorative) => ctx.set({ decorative }),
      }),
      el('div', { className: 'ext-actions' },
        iconButton('add', 'Insert', {
          key: 'insert', className: 'nx-btn-accent nx-btn-sm', disabled: Boolean(state.busy), onClick: () => ctx.insert(),
        }),
        caps.replace && iconButton('replace', 'Replace selected image', {
          key: 'replace', className: 'nx-action-btn nx-btn-sm', disabled: Boolean(state.busy), onClick: () => ctx.replaceSelected(),
        })),
      replaceChooser(ctx),
      el('p', { className: 'ext-help' }, caps.drag || ctx.standalone
        ? 'Or drag the preview onto the page.'
        : 'Insert places the image at the cursor.'),
      el('details', { className: 'ext-html' },
        el('summary', {}, 'HTML to be placed'),
        htmlCode)));
}

// ---------- settings ----------

function connectForm(ctx) {
  const { state } = ctx;
  const { demo } = ctx;
  const portalInput = el('input', {
    id: 'ext-portal',
    key: 'portal',
    type: 'text',
    className: 'nx-input',
    placeholder: 'brand.bynder.com',
    autocomplete: 'off',
    spellcheck: 'false',
    value: state.portalDraft,
    disabled: demo,
    onInput: (e) => { state.portalDraft = e.target.value; },
  });
  const tokenInput = el('input', {
    id: 'ext-token',
    key: 'token',
    type: 'password',
    className: 'nx-input',
    placeholder: ctx.hasToken() ? 'Saved. Paste a new token to change it' : 'Paste your permanent token',
    autocomplete: 'off',
    disabled: demo,
  });
  const host = normalizePortal(state.portalDraft);
  return el('form', {
    className: 'ext-stack',
    onSubmit: (e) => { e.preventDefault(); ctx.saveSettings(portalInput.value, tokenInput.value); },
  },
  el('div', { className: 'ext-field' }, el('label', { className: 'ext-label', for: 'ext-portal' }, 'Portal host'), portalInput),
  el('div', { className: 'ext-field' }, el('label', { className: 'ext-label', for: 'ext-token' }, 'Permanent token'), tokenInput),
  host && !isCspAllowedPortal(host)
    ? note('warn', 'Custom portal domain: add it to connect-src and img-src in bynder.html first (see README).')
    : null,
  el('div', { className: 'ext-actions' },
    el('button', {
      type: 'submit', className: 'nx-btn-accent nx-btn-sm', key: 'save', disabled: demo || state.connection === 'checking',
    }, 'Save and test'),
    el('button', {
      type: 'button', className: 'nx-action-btn nx-btn-sm', key: 'disconnect', disabled: demo, onClick: () => ctx.disconnect(),
    }, 'Disconnect')));
}

export function settingsView(ctx) {
  const { state, caps } = ctx;
  const connectionKey = ctx.demo ? 'demo' : (state.sandbox ? 'sandbox' : state.connection);
  const [variant, label] = CONNECTION[connectionKey] ?? CONNECTION.none;
  const capsList = [
    ['Insert at cursor', caps.insert],
    ['Replace selected image', caps.replace],
    ['Drag onto the page', caps.drag],
    ['Live document', caps.live],
  ].map(([name, on]) => el('li', {}, statusLight(on ? 'ok' : 'neutral', `${name}: ${on ? 'on' : 'off'}`)));

  return el('div', { className: 'ext-body', role: 'tabpanel', 'aria-labelledby': 'tab-settings' },
    el('section', { className: 'ext-card' },
      el('div', { className: 'ext-card-head' }, el('h3', {}, 'Bynder portal'), statusLight(variant, label)),
      ctx.demo ? note('info', 'Demo mode uses sample assets and never contacts Bynder. Open the panel without ?demo=1 to connect a portal.') : null,
      !ctx.demo && state.sandbox
        ? note('info', `${state.portal} doesn't issue permanent tokens, so sample assets are shown instead. Enter a different portal to connect for real.`)
        : null,
      state.connectionError && !ctx.demo ? note('error', state.connectionError) : null,
      connectForm(ctx),
      el('p', { className: 'ext-help' }, ctx.persistent
        ? 'The portal and token are stored only in this browser (localStorage) and the token is only sent to your portal. Never put them in Experience Workspace config sheets.'
        : 'This browser blocks storage for the panel, so the portal and token are kept in memory until you close it.')),
    el('section', { className: 'ext-card' },
      el('h3', {}, 'Host capabilities'),
      el('ul', { className: 'ext-caps' }, capsList)),
    el('p', { className: 'ext-help' },
      'Bynder stays the system of record: this panel reads approved assets and never uploads or edits them.'));
}
