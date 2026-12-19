import assert from 'node:assert/strict';
import { dataPath, fetchJson } from './source';
import { SourceError } from '@/utils/errors';

// --- dataPath: site routes become SvelteKit's __data.json endpoint ---

assert.equal(dataPath('/catalogo?page=2'), '/catalogo/__data.json?page=2');
assert.equal(dataPath('/catalogo'), '/catalogo/__data.json');
assert.equal(dataPath('/media/slug/1/'), '/media/slug/1/__data.json');

// --- fetchJson: retries, refusals and aborts ---

const realFetch = globalThis.fetch;
const calls: string[] = [];

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push(String(input));
    return handler(String(input), init);
  }) as typeof fetch;
}

async function run() {
  try {
    // A 429 is retried and the retry's answer wins
    calls.length = 0;
    stubFetch((_url, init) => {
      if (calls.length === 1) return new Response('busy', { status: 429 });
      assert.ok(init?.signal instanceof AbortSignal, 'request carries an abort signal');
      return new Response('{}', { status: 200 });
    });
    const retried = await fetchJson('/catalogo');
    assert.equal(retried.status, 200);
    assert.equal(retried.body, '{}');
    assert.equal(calls.length, 2, '429 retried once');
    assert.equal(calls[0], 'https://animeav1.com/catalogo/__data.json');

    // A 404 is final on the first attempt and handed back to the caller
    calls.length = 0;
    stubFetch(() => new Response('missing', { status: 404 }));
    const missing = await fetchJson('/media/nope/1');
    assert.equal(missing.status, 404);
    assert.equal(missing.body, 'missing');
    assert.equal(calls.length, 1);

    // A refusal becomes AUTH_ERROR right away
    calls.length = 0;
    stubFetch(() => new Response('blocked', { status: 403 }));
    await assert.rejects(
      fetchJson('/catalogo'),
      (error: unknown) => error instanceof SourceError && error.type === 'AUTH_ERROR',
    );
    assert.equal(calls.length, 1);

    // Absolute URLs skip the data-path rewrite
    calls.length = 0;
    stubFetch(() => new Response('ok', { status: 404 }));
    await fetchJson('https://other.example.net/x');
    assert.equal(calls[0], 'https://other.example.net/x');

    // An already aborted caller never reaches the network
    calls.length = 0;
    stubFetch(() => new Response('{}', { status: 200 }));
    const already = new AbortController();
    already.abort();
    await assert.rejects(
      fetchJson('/catalogo', { signal: already.signal }),
      (error: unknown) => (error as { name?: string }).name === 'AbortError',
    );
    assert.equal(calls.length, 0);

    // Abandoning mid-flight cancels the request and skips the retry ladder
    calls.length = 0;
    stubFetch((_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const cancelled = new Error('aborted');
          cancelled.name = 'AbortError';
          reject(cancelled);
        });
      }),
    );
    const midFlight = new AbortController();
    setTimeout(() => midFlight.abort(), 10);
    await assert.rejects(
      fetchJson('/catalogo', { signal: midFlight.signal }),
      (error: unknown) => (error as { name?: string }).name === 'AbortError',
    );
    assert.equal(calls.length, 1, 'external abort is not a failure to retry');

    console.log('source ladder ok');
  } finally {
    globalThis.fetch = realFetch;
  }
}

await run();
