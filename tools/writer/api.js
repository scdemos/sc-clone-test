/**
 * WRITER REST client: POST https://api.writer.com/v1/chat with the author's own API key.
 *
 * This is the only file that talks to WRITER. It uses plain fetch, never Workspace's daFetch
 * (which adds the author's Adobe sign-in), so the key only ever goes to api.writer.com.
 * No streaming, no Applications API, no legacy enterprise endpoints.
 */
import {
  buildCheckRequest, buildRewriteRequest, parseCheckResult, parseRewriteResult,
} from './model.js';

export const ENDPOINT = 'https://api.writer.com/v1/chat';
export const MODEL = 'palmyra-x6';
const TIMEOUT_MS = 60000;

export class WriterError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'WriterError';
    this.code = code; // unauthorized | rate | network | failed | empty
    this.status = status;
  }
}

function errorText(body) {
  const first = Array.isArray(body?.errors) ? body.errors[0] : null;
  const text = first?.description ?? first?.message ?? body?.error?.message ?? body?.detail ?? body?.message;
  return typeof text === 'string' ? text.slice(0, 300) : '';
}

export function createWriterClient({ key, fetch = (...a) => window.fetch(...a), timeout = TIMEOUT_MS }) {
  const apiKey = String(key ?? '').trim();

  /** One chat completion. Returns { content, usage } from choices[0].message.content. */
  async function chat({ messages, temperature, max_tokens: maxTokens, response_format: format }) {
    if (!apiKey) throw new WriterError('unauthorized', 'Add your WRITER API key in Settings.');
    const body = { model: MODEL, messages, temperature, max_tokens: maxTokens };
    if (format) body.response_format = format;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let resp;
    try {
      resp = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      throw new WriterError('network', e?.name === 'AbortError'
        ? 'WRITER took too long to answer. Try again.'
        : 'Couldn\'t reach WRITER. Check your connection.');
    } finally {
      clearTimeout(timer);
    }
    const json = await resp.json().catch(() => null);
    if (resp.status === 401 || resp.status === 403) {
      throw new WriterError('unauthorized', 'WRITER didn\'t accept the API key. Check it, or create a new one.', resp.status);
    }
    if (resp.status === 429) {
      throw new WriterError('rate', 'WRITER is rate limiting this key. Wait a minute and try again.', 429);
    }
    if (!resp.ok) {
      throw new WriterError('failed', errorText(json) || `WRITER returned an error (${resp.status}).`, resp.status);
    }
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new WriterError('empty', 'WRITER returned an empty answer. Try again.', resp.status);
    }
    return { content, usage: json.usage ?? null };
  }

  return {
    model: MODEL,
    chat,

    /** The smallest possible call, to prove the key works. */
    async ping() {
      await chat({ messages: [{ role: 'user', content: 'Reply with OK.' }], temperature: 0, max_tokens: 2 });
      return true;
    },

    /** Checks text blocks against the voice: { ok, issues, dropped }. */
    async check({ voice, blocks }) {
      const { content } = await chat(buildCheckRequest({ voice, blocks }));
      return parseCheckResult(content, blocks);
    },

    /** Rewrites text blocks with a preset: { ok, changes, text?, warning }. */
    async rewrite({ voice, blocks, preset, instruction }) {
      const { content } = await chat(buildRewriteRequest({ voice, blocks, preset, instruction }));
      return parseRewriteResult(content, blocks, preset);
    },
  };
}
