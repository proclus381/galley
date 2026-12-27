// The search (find.js), out of the way of the page.   in: { id, ask: 'find' | 'list', q, lines }   out: { id, ...result | lost }
import { Finder, LISTS } from './find.js';

let ready = null;
function open() {
  return (ready ??= Promise.allSettled(LISTS.map(async (n) => {
    const r = await fetch(new URL(`../assets/catalogue/${n}.txt`, import.meta.url));
    if (!r.ok) throw new Error(`${n}: ${r.status}`);
    return [n, await r.text()];
  })).then((got) => {
    const all = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
    // (one that is missing is asked for again the next time)
    if (all.length < LISTS.length) ready = null;
    if (!all.length) throw new Error('lists');
    return new Finder().load(Object.fromEntries(all));
  }));
}

self.onmessage = async ({ data: { id, ask, q, lines } }) => {
  try {
    const f = await open();
    self.postMessage({ id, ...(ask === 'list' ? { lines: f.list(lines, q) } : f.find(q)) });
  } catch (e) {
    ready = null;
    console.error('search', e);
    self.postMessage({ id, lost: true, total: 0, rows: [], groups: [], langs: [], who: [], letters: [], lines: [] });
  }
};
