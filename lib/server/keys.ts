// Calls an API with the first key that works. A busy, broken or slow key hands over to the next.

type Opts = {
  /** if every key is busy, wait once for the shortest limit, when it is at most this many ms */
  waitUpTo?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};
const busyUntil = new Map<string, number>();

export async function withKeys(keys: (string | undefined)[], send: (key: string) => Promise<Response>, opts: Opts = {}): Promise<Response> {
  const { waitUpTo = 0, now = Date.now, sleep = (ms) => new Promise<void>((ok) => setTimeout(ok, ms)) } = opts;
  const all = [...new Set(keys.filter((k): k is string => !!k))];
  if (!all.length) throw new Error("No API key is set");
  let last = "every key is busy";
  const round = async () => {
    for (const key of all) {
      if ((busyUntil.get(key) ?? 0) > now()) continue;
      try {
        const r = await send(key);
        if (r.ok) return r;
        last = `status ${r.status}`; // never the key or the reply body
        if (r.status === 429) busyUntil.set(key, now() + (Number(r.headers.get("retry-after")) || 5) * 1000);
      } catch (e) {
        last = e instanceof Error ? e.name : "network error";
      }
    }
    return null;
  };
  const first = await round();
  if (first) return first;
  const wait = Math.min(...all.map((k) => busyUntil.get(k) ?? 0)) - now();
  if (wait > 0 && wait <= waitUpTo) {
    await sleep(wait + 100);
    const second = await round();
    if (second) return second;
  }
  throw new Error(`Language model unavailable (${last})`);
}
