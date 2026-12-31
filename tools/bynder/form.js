/**
 * Structured-content actions for hosts whose SDK does not expose them yet.
 * Uses the same transferred port and request protocol as the Workspace SDK.
 */
let hostPort;
if (typeof window !== 'undefined') {
  const capturePort = (event) => {
    if (event.source !== window.parent || !event.data?.ready || !event.ports?.length) return;
    [hostPort] = event.ports;
    window.removeEventListener('message', capturePort, true);
  };
  window.addEventListener('message', capturePort, true);
}

export function formActions(sdk, port = hostPort) {
  if (sdk?.editor !== 'structured-content' || !port) return sdk?.actions ?? {};
  const actions = { ...sdk.actions };
  if (sdk.capabilities?.liveData === 1 && typeof actions.subscribeLiveData !== 'function') {
    actions.subscribeLiveData = (callback) => {
      const listener = ({ data }) => {
        if (data?.action === 'liveData') callback(data);
      };
      port.addEventListener('message', listener);
      port.start();
      port.postMessage({ action: 'subscribeLiveData' });
      return () => {
        port.removeEventListener('message', listener);
        port.postMessage({ action: 'unsubscribeLiveData' });
      };
    };
  }
  if (sdk.capabilities?.setValue === 1 && typeof actions.setValue !== 'function') {
    actions.setValue = (pointer, value, options = {}) => new Promise((resolve) => {
      const requestId = crypto.randomUUID();
      let timer;
      const finish = (result) => {
        clearTimeout(timer);
        port.removeEventListener('message', listener);
        resolve(result);
      };
      const listener = ({ data }) => {
        if (data?.action !== 'sdkResponse' || data.requestId !== requestId) return;
        finish(typeof data.result?.ok === 'boolean'
          ? data.result : { ok: false, error: 'invalid-response' });
      };
      timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), 15000);
      try {
        port.addEventListener('message', listener);
        port.start();
        port.postMessage({ action: 'setValue', requestId, details: { pointer, value, ...options } });
      } catch {
        finish({ ok: false, error: 'disconnected' });
      }
    });
  }
  return actions;
}

/** Resolves a selected JSON field, including escaped property names and array items. */
export function selectedField(snapshot) {
  const pointer = snapshot?.selection?.pointer;
  if (!snapshot?.json || typeof pointer !== 'string' || !pointer.startsWith('/data/')) return null;
  const parts = pointer.slice(1).split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  let value = snapshot.json;
  for (const part of parts) {
    if (value === null || typeof value !== 'object') return null;
    value = Object.hasOwn(value, part) ? value[part] : undefined;
  }
  return { pointer, path: snapshot.path, expected: value ?? null };
}
