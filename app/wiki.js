// Wikisource's search. A wiki answers with whatever mentions the words; kept is what bears them in its title or its author's name, and
// is a text: no list of editions, no single chapter, no encyclopaedia because one of its articles fits.
import { formsOf, sound } from '../js/find/names.js';
import { fold } from '../js/find/words.js';

const LIST = /disambigua|homonymie|begriffsklärung|desambigua|неоднозначност|פירושונים|توضيح|^[^:]+:(?:versions? pages|translations? pages|thema|liste?n?|traductions multiples|éditions multiples)$/i;
const AUTHOR = /\|\s*(?:override[_-]author|author|autor|auteur|autore|auctor|nome e cognome dell['’]autore|verfasser)\s*=\s*([^|\n}]+)/i;
const SMALL = /^(?:a|an|the|of|by|and|in|de|la|le|der|die|das|und|von|et|du|des|l|d|s)$/;
const SCRIPTS = [[/[\u0590-\u05ff]/, ['he']], [/[\u0600-\u06ff]/, ['ar', 'fa']], [/[\u0370-\u03ff\u1f00-\u1fff]/, ['el']], [/[\u0400-\u04ff]/, ['ru', 'uk']], [/[\u3040-\u30ff]/, ['ja']], [/[\u4e00-\u9fff]/, ['zh', 'ja']], [/[\u0900-\u097f]/, ['sa', 'hi']]];

/** In which of them to look: the one asked for, by the letters, or in yours and the largest. */
function wikis(words, lang) {
  if (lang) return [lang === 'grc' ? 'el' : lang];
  const by = SCRIPTS.find(([re]) => re.test(words));
  if (by) return by[1];
  const own = (navigator.languages || [navigator.language || 'en']).map((l) => l.slice(0, 2));
  return [...new Set([...own.slice(0, 3), 'en', 'de', 'fr', 'la', 'it', 'es'])];
}

/** { rows, total, lost (some of them didn't answer) } */
export async function searchTexts({ words, lang, many = 40, signal }) {
  const want = fold(words).split(' ').filter((w) => w && !SMALL.test(w));
  if (!want.length) return { total: 0, rows: [], lost: 0 };
  const has = (text) => {
    const all = fold(text).split(' ');
    return want.every((w) => all.some((x) => x === w || (formsOf(w) || []).includes(x) || (w.length > 4 && sound(x) === sound(w)) || (/[^\u0000-\u024f]/.test(w) && x.includes(w))));
  };
  const all = await Promise.allSettled(wikis(words, lang).map(async (l) => {
    const u = new URL(`https://${l}.wikisource.org/w/api.php`);
    u.search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: words, gsrnamespace: '0', gsrlimit: '40', prop: 'pageprops|categories|revisions', ppprop: 'disambiguation', cllimit: 'max', rvprop: 'content', rvslots: 'main', rvsection: '0', format: 'json', formatversion: '2', origin: '*' });
    const r = await fetch(u, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw Object.assign(new Error(`${r.status}`), { status: r.status });
    const found = new Map(); // the work (without its chapters) → a row
    for (const p of ((await r.json()).query?.pages || []).sort((a, b) => a.index - b.index)) {
      const title = p.title.split('/')[0];
      const whole = title === p.title;
      if (whole && ((p.pageprops && 'disambiguation' in p.pageprops) || (p.categories || []).some((c) => LIST.test(c.title)))) {
        found.set(title, null);
        continue;
      }
      const author = ((p.revisions?.[0]?.slots?.main?.content || '').match(AUTHOR) || ['', ''])[1].replace(/\[\[(?:[^\]|]*[:/])?/g, '').replace(/[[\]{}'<].*$/, '').trim();
      if (found.has(title)) {
        if (whole && found.get(title) && author) found.get(title).author = author;
        continue;
      }
      // (some name the author only in their categories: “Œuvres de Charles Baudelaire”)
      const about = whole ? (p.categories || []).map((c) => c.title.replace(/^[^:]+:/, '')).join(' ') : '';
      if (whole ? has(`${title} ${author} ${about}`) : has(title)) found.set(title, { lib: 'wikisource', title, author, lang: l, key: `${l}:${title}`, more: '', at: p.index });
    }
    return [...found.values()].filter(Boolean);
  }));
  if (signal && signal.aborted) throw new DOMException('stopped', 'AbortError');
  const lost = all.filter((x) => x.status === 'rejected').length;
  if (lost === all.length) throw all[0].reason;
  const said = fold(words);
  const rows = all.flatMap((x, i) => (x.status === 'fulfilled' ? x.value.map((r) => [r, r.at + 3 * i - (fold(r.title.replace(/\s*\([^)]*\)$/, '')) === said ? 40 : 0) - (has(r.author) ? 6 : 0)]) : [])).sort((a, b) => a[1] - b[1]).map(([{ at, ...r }]) => r);
  return { total: rows.length, rows: rows.slice(0, many), lost };
}
