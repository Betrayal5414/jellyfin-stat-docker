/** Remplaçant de `fetch` pour les tests unitaires : enregistre les appels et renvoie des réponses prévues. */

export interface FetchCall {
  url: URL;
  headers: Record<string, string>;
}

export type FakeReply = Response | Error | (() => Response | Error);

export function fakeFetch(replies: FakeReply[] | ((url: URL) => Response)) {
  const calls: FetchCall[] = [];
  let index = 0;
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    if (typeof replies === 'function') return replies(url);
    const reply = replies[Math.min(index, replies.length - 1)];
    index += 1;
    const value = typeof reply === 'function' ? reply() : reply;
    if (value instanceof Error) throw value;
    if (!value) throw new Error('Aucune réponse prévue');
    return value.clone();
  }) as typeof fetch;
  return { impl, calls };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
