// Wikisource's search, without the pages that are only lists: which works bear a name, which editions or translations there are of
// one. Set as a book they would be a page of links, and in a batch nobody would notice.
import { searchWiki } from '../js/catalogue.js';

const LIST = /disambigua|homonymie|begriffsklärung|desambigua|неоднозначност|פירושונים|توضيح|^[^:]+:(?:versions? pages|translations? pages|thema|liste?n?|traductions multiples|éditions multiples)$/i;

export async function searchTexts(q) {
  const r = await searchWiki(q);
  const by = new Map();
  for (const row of r.rows) {
    const [lang, ...title] = row.key.split(':');
    by.set(lang, [...(by.get(lang) || []), [title.join(':'), row]]);
  }
  const lists = new Set();
  await Promise.all([...by].map(async ([lang, its]) => {
    const u = new URL(`https://${lang}.wikisource.org/w/api.php`);
    u.search = new URLSearchParams({ action: 'query', titles: its.slice(0, 50).map(([t]) => t).join('|'), prop: 'pageprops|categories', ppprop: 'disambiguation', cllimit: 'max', format: 'json', formatversion: '2', origin: '*' });
    const d = await fetch(u, { signal: q.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).then((x) => (x.ok ? x.json() : null), (e) => (e.name === 'AbortError' ? Promise.reject(e) : null));
    for (const p of d?.query?.pages || []) if ((p.pageprops && 'disambiguation' in p.pageprops) || (p.categories || []).some((c) => LIST.test(c.title))) for (const [t, row] of its) if (t === p.title) lists.add(row);
  }));
  const rows = r.rows.filter((x) => !lists.has(x));
  return { ...r, rows, total: rows.length };
}
