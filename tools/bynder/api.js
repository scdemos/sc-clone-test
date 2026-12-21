/**
 * Bynder REST client (fetch only, no SDK). Read-only: searches the portal's
 * media with the author's permanent token. The token is only ever sent to
 * the portal host the author entered.
 */
import { normalizePortal, searchUrl, toAsset } from './model.js';

export const DEFAULT_TIMEOUT = 20000;

export class BynderError extends Error {
  constructor(message, { status = 0, code = 'failed' } = {}) {
    super(message);
    this.name = 'BynderError';
    this.status = status;
    this.code = code; // invalid-portal | unauthorized | notfound | rate | network | timeout | failed
  }
}

function errorFor(status) {
  if (status === 401 || status === 403) {
    return new BynderError('Bynder rejected the token. Check it in Settings, or create a new one.', { status, code: 'unauthorized' });
  }
  if (status === 404) {
    return new BynderError('No Bynder API at this portal address. Check the portal host in Settings.', { status, code: 'notfound' });
  }
  if (status === 429) {
    return new BynderError('Bynder is rate limiting requests. Try again in a minute.', { status, code: 'rate' });
  }
  return new BynderError(`Bynder answered with an error (${status}).`, { status, code: 'failed' });
}

/** Settings status light for a connection test: connected | invalid-token | unreachable. */
export function connectionStatus(error) {
  if (!error) return 'connected';
  return error.code === 'unauthorized' ? 'invalid-token' : 'unreachable';
}

export function createBynderClient({
  portal, token, fetch = (...a) => window.fetch(...a), timeout = DEFAULT_TIMEOUT,
}) {
  const host = normalizePortal(portal);

  async function get(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let resp;
    try {
      resp = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: controller.signal,
        credentials: 'omit',
      });
    } catch (e) {
      if (e?.name === 'AbortError') throw new BynderError('Bynder did not answer in time.', { code: 'timeout' });
      // A CORS block or an address the CSP doesn't allow looks the same to the page as being offline.
      throw new BynderError('Could not reach the Bynder portal.', { code: 'network' });
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) throw errorFor(resp.status);
    return resp.json().catch(() => {
      throw new BynderError('Bynder sent a response the panel could not read.', { status: resp.status });
    });
  }

  return {
    portal: host,

    /** One page of results: { assets, hasMore }. Bynder answers with a plain array. */
    async search({
      keyword = '', type = 'all', tags = '', page = 1, limit = 50, orderBy = '',
    } = {}) {
      if (!host) throw new BynderError('Enter the portal as a host name, for example brand.bynder.com.', { code: 'invalid-portal' });
      if (!token) throw new BynderError('Add a Bynder token in Settings.', { code: 'unauthorized' });
      const url = searchUrl(host, {
        keyword, type, tags, page, limit, orderBy,
      });
      const body = await get(url);
      if (!Array.isArray(body)) throw new BynderError('Bynder sent a response the panel could not read.');
      return { assets: body.map(toAsset), hasMore: body.length >= limit };
    },
  };
}
