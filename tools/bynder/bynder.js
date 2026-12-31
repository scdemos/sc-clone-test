/**
 * Entry point: sets codeBase before loading the shared nx2 Spectrum 2
 * components, waits briefly for the Experience Workspace SDK, and mounts the
 * panel. ?demo=1 swaps Bynder for sample assets; insert and drag still post
 * to the host when there is one.
 */
import DA_SDK from 'https://da.live/nx/utils/sdk.js';
import { setConfig } from 'https://da.live/nx2/scripts/nx.js';
import { mountPanel } from './panel.js';
import { browserStorage, panelStore } from './storage.js';
import { CODE_BASE } from './ui.js';
import { formActions } from './form.js';

const SDK_TIMEOUT_MS = 2500;
const SHARED_COMPONENTS = [
  'search/search',
  'picker/picker',
  'switch/switch',
  'toast/toast',
].map((name) => `https://da.live/nx2/blocks/shared/${name}.js`);

function framed() {
  try {
    return window.self !== window.top;
  } catch {
    return true; // a cross-origin parent: we are framed
  }
}

async function connectSdk() {
  // Opened directly in a tab there is no host to answer, so don't wait for one.
  if (!framed()) return null;
  const timeout = new Promise((resolve) => { setTimeout(() => resolve(null), SDK_TIMEOUT_MS); });
  const sdk = await Promise.race([DA_SDK, timeout]);
  return sdk ? { ...sdk, actions: formActions(sdk) } : null;
}

async function init() {
  const root = document.getElementById('app');
  await setConfig({ codeBase: CODE_BASE });
  await Promise.all(SHARED_COMPONENTS.map((url) => import(url)));

  const params = new URLSearchParams(window.location.search);
  const sdk = await connectSdk();
  let demoClient = null;
  if (params.get('demo') === '1') {
    const { createDemoClient } = await import('./demo-adapter.js');
    demoClient = createDemoClient();
  }
  const { store, persistent } = panelStore();

  mountPanel(root, {
    actions: sdk?.actions ?? {},
    capabilities: sdk?.capabilities ?? {},
    storage: browserStorage(store),
    persistent,
    demoClient,
    embedded: Boolean(sdk),
    editor: sdk?.editor,
  });
}

init().catch((err) => {
  const root = document.getElementById('app');
  if (root) root.textContent = `Bynder assets could not start: ${err.message}`;
});
