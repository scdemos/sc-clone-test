/**
 * Scoped browser storage for the Bynder portal host and permanent token.
 * Never store credentials in DA config sheets.
 */
const PREFIX = 'ew-bynder:';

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

  const clearSettings = (keys = ['portal', 'token']) => {
    keys.forEach((k) => setSetting(k, null));
  };

  return { getSetting, setSetting, clearSettings };
}
