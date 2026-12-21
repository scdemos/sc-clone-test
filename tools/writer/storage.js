/**
 * Scoped browser storage. The WRITER API key and the voice guide path live in localStorage on
 * the panel's own origin (never in Experience Workspace config sheets); the history of applied
 * changes lives in sessionStorage only.
 */
const PREFIX = 'ew-writer:';
const HISTORY_KEY = `${PREFIX}history`;

export function memoryStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

export function panelStore(win = window) {
  try {
    const store = win.localStorage;
    store.getItem(PREFIX);
    return { store, persistent: true };
  } catch {
    return { store: memoryStore(), persistent: false };
  }
}

export function browserStorage(store) {
  const getSetting = (key, fallback = null) => {
    try {
      const raw = store.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  };

  const setSetting = (key, value) => {
    try {
      if (value === null || value === undefined || value === '') store.removeItem(PREFIX + key);
      else store.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore storage quota / private-browsing errors.
    }
  };

  const clearSettings = (keys = ['apiKey', 'voicePath']) => {
    keys.forEach((k) => setSetting(k, null));
  };

  return { getSetting, setSetting, clearSettings };
}

/** Session-only list of applied changes: kept in this tab, never sent anywhere. */
export function sessionHistory(win = window) {
  let store;
  try {
    store = win.sessionStorage;
    store.getItem(HISTORY_KEY);
  } catch {
    store = memoryStore();
  }
  return {
    load() {
      try {
        const list = JSON.parse(store.getItem(HISTORY_KEY));
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    },
    save(entries) {
      try {
        store.setItem(HISTORY_KEY, JSON.stringify(entries));
      } catch {
        // Storage blocked: the list still lives in memory for this session.
      }
    },
    clear() {
      try {
        store.removeItem(HISTORY_KEY);
      } catch {
        // nothing to clear
      }
    },
  };
}
