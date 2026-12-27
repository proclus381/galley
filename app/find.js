// Galley's search in the libraries' lists. All of it happens on the device (find-worker.js); nothing here knows about a page, so it
// can be measured by itself (test/search.mjs).
//
// A word is looked for as a whole word, in the title, the author and the translator; in the ways its name is spelt (names.js); as the
// beginning of a word if there is no such word; and, if all that finds nothing, as the word it was probably meant to be. A work that
// two libraries number alike (Perseus and The Greek Library do) is found by all the titles it has in either.
import { formsOf, people, person, sound } from './names.js';
import { apart, differ, fold, inOrder, letters, slips, volumeOf } from './words.js';

export const LISTS = ['standard', 'gutenberg', 'idealism', 'perseus', 'greeklibrary', 'eulogikon'];
const CLASSIC = new Set(['perseus', 'greeklibrary', 'eulogikon']);
// (of two that fit equally well: the one set with more care, or proofread)
const FIRST = { standard: 3, gutenberg: 2, idealism: 2, perseus: 1.5, eulogikon: 1, greeklibrary: 0.5 };
// words that say little: asked for only if there is nothing else, or in a phrase
const SMALL = new Set('a an the of by and in on to from for with s l d o y e i el la le les los las il lo gli der die das des dem den und von zu et du de un une ein eine en van het vol volume'.split(' '));
const LANGUAGES = { english: 'en', french: 'fr', german: 'de', italian: 'it', spanish: 'es', latin: 'la', greek: 'grc', dutch: 'nl', portuguese: 'pt', finnish: 'fi', swedish: 'sv', danish: 'da', polish: 'pl', russian: 'ru', chinese: 'zh', japanese: 'ja', hungarian: 'hu', hebrew: 'he', deutsch: 'de', francais: 'fr', italiano: 'it', espanol: 'es', englisch: 'en', griechisch: 'grc', lateinisch: 'la', franzosisch: 'fr' };
const LATIN = /^[^\u0370-\u03ff\u0400-\u04ff\u0590-\u06ff\u1f00-\u1fff\u3000-\u9fff]*$/;
const HAN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const natural = new Intl.Collator('en', { numeric: true });

// ------------------------------------------------------------------ what is asked for
/** `"exact words" -without author:name title:word tr:name` and plain words. */
export function read(q) {
  const out = { words: '', phrases: [], not: [], author: '', title: '', tr: '' };
  const KEYS = { author: 'author', by: 'author', title: 'title', translator: 'tr', tr: 'tr' };
  out.words = q
    .replace(/(^|\s)(-?)(?:(author|by|title|translator|tr):\s*)?(?:["“”„«»]([^"“”„«»]+)["“”„«»]|(\S+))/giu, (all, gap, minus, key, phrase, word) => {
      const said = phrase ?? word;
      if (minus && /[\p{L}\p{N}]/u.test(said[0])) return out.not.push(fold(said)), ' ';
      if (key) return (out[KEYS[key.toLowerCase()]] += ` ${said}`), ' ';
      if (phrase) return out.phrases.push(fold(phrase)), ' ';
      return all;
    })
    .trim();
  return out;
}

/** A link to a text, or Project Gutenberg's number of it: { lib, n | key }. */
export function pointed(q) {
  const s = q.trim();
  let m = s.match(/^(?:pg|#|no\.?|№)?\s*(\d{1,5})$/i) || s.match(/gutenberg\.(?:org|net)\/(?:ebooks|etext|files|cache\/epub)\/(\d+)/i);
  if (m) return { lib: 'gutenberg', n: m[1], sure: !/^\d+$/.test(s) };
  m = s.match(/standardebooks\.org\/ebooks\/([\w/-]+)/i);
  if (m) return { lib: 'standard', key: m[1].replace(/\/+$/, '').replace(/\/(?:text|downloads).*$/, '').replace(/\//g, '_'), sure: true };
  m = s.match(/\/\/([a-z-]{2,12})\.(?:m\.)?wikisource\.org\/wiki\/([^?#\s]+)/i);
  if (m) {
    const title = decodeURIComponent(m[2]).replace(/_/g, ' ').split('/')[0];
    return { lib: 'wikisource', sure: true, row: { lib: 'wikisource', title, author: '', lang: m[1], key: `${m[1]}:${title}`, more: '' } };
  }
  return null;
}

/** A pasted list: its lines, without bullets and numbers. */
export const lines = (text) => [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·–—▪◦]+|\(?\d{1,3}[.):]|\[[ x]?\])\s+/i, '').trim()).filter((l) => /[\p{L}\p{N}]/u.test(l)))];

// ------------------------------------------------------------------ the lists
export class Finder {
  constructor() {
    this.rows = [];
    this.libs = new Map(); // name → [from, to)
    this.numbers = new Map(); // Project Gutenberg's number → row
    this.names = new Map(); // how it sounds → the words of authors' names that do
    this.known = new Set(); // the words of authors' names
  }

  /** lists: { name: its text } */
  load(lists) {
    const works = new Map(); // a work's number → { titles, by, name }
    for (const lib of LISTS) {
      if (lists[lib] === undefined) continue;
      const from = this.rows.length;
      for (const line of lists[lib].replace(/\r/g, '').split('\n')) {
        if (!line) continue;
        const [title, by, lang, key, more = ''] = line.split('\t');
        const author = by.replace(/\s*\($/, '');
        const r = { lib, title, author, lang, key, more, t: fold(title), a: fold(author), m: fold(more) };
        if (lib === 'perseus' || lib === 'greeklibrary') {
          const w = /((?:tlg|phi|stoa)\w+)\/((?:tlg|phi|stoa|abo)\w+)/.exec(key);
          if (w) {
            r.work = `${w[1]}/${w[2]}`;
            const x = works.get(r.work) || works.set(r.work, { titles: new Set(), by: new Set(), name: '' }).get(r.work);
            x.titles.add(r.t);
            x.by.add(r.a);
            if (lib === 'greeklibrary' && more) x.titles.add(r.m);
            if (LATIN.test(title) && (!x.name || (lang === 'en' && !x.english) || (lang === 'en' && title.length < x.name.length))) (x.name = title), (x.english = lang === 'en');
          }
        }
        if (/['’]/.test(by)) r.a += ` ${fold(by.replace(/(?<=\bo)['’](?=\p{L})/giu, ''))}`; // (O'Connor, oconnor)
        if (lib === 'gutenberg') this.numbers.set(key.split(' ', 1)[0], r);
        this.rows.push(r);
      }
      this.libs.set(lib, [from, this.rows.length]);
    }
    const many = new Map(); // a work, in whatever language and library → { how often it is there, its lowest number, is it at Standard Ebooks }
    for (const r of this.rows) {
      const x = r.work && works.get(r.work);
      if (x) {
        const also = [...x.titles, ...x.by].filter((s) => s && s !== r.t && s !== r.a && s !== r.m);
        if (also.length) r.also = also.join(' | ');
        if (x.name && !LATIN.test(r.title)) r.aka = x.name;
      }
      for (const w of r.a.split(' ')) if (!SMALL.has(w)) this.known.add(w);
      const main = (r.aka ? fold(r.aka) : fold(r.title.split(/[:;(/]|,? or,|, or /i, 1)[0]) || r.t).trim();
      r.main = inOrder(main).replace(/(?:^|\s)(?:vol(?:ume)?|tome|tomo|band|part|teil|theil|osa|parte|partie|deel|books?|buch|livre|libro) \d+.*$/, '').trim() || main;
      r.vol = volumeOf(r.t);
      const who = this.whoOf(r)[0] || '';
      r.id = `${who}|${r.main}`;
      const x2 = many.get(r.id) || many.set(r.id, { n: 0, no: 1e6, cared: false }).get(r.id);
      x2.n++;
      if (r.lib === 'gutenberg') x2.no = Math.min(x2.no, parseInt(r.key, 10));
      if (r.lib === 'standard') x2.cared = true;
      // (the names they are called by: Goethe, Plato of Athens)
      r.last = ` ${people(r.author).map((n) => fold(n.replace(/\s+(?:of|the)\s.*$/i, '')).split(' ').pop()).join(' ')} `;
      // (as one string, its fields apart: a word is looked for with the spaces around it)
      r.s = ` ${r.t} | ${r.a} | ${r.m} | ${r.also || ''} `;
      r.i1 = r.t.length + 3;
      r.i2 = r.i1 + r.a.length + 3;
      r.i3 = r.i2 + r.m.length + 3;
    }
    // (a work many have, that was among the first to be typed, or that somebody took more care with, is a work many want)
    for (const r of this.rows) {
      const { n, no, cared } = many.get(r.id);
      r.fame = 8 * Math.log2(1 + Math.min(n, 8)) + 12 * Math.max(0, 1 - no / 6000) + (cared ? 9 : 0);
    }
    for (const w of this.known) {
      const k = sound(w);
      if (k.length > 3) this.names.get(k)?.push(w) || this.names.set(k, [w]);
    }
    return this;
  }
  whoOf(r) {
    return (r.who ??= people(r.author).map((n) => person(n, CLASSIC.has(r.lib))).filter(Boolean));
  }

  // ---------------------------------------------------------------- words
  /** A word, and what else it is written like. */
  ways(w) {
    const all = [w];
    for (const f of formsOf(w) || []) all.push(f);
    if (w.length > 4) for (const f of all.slice()) for (const x of this.names.get(sound(f)) || []) if (x[0] === f[0] || sound(x[0] + 'aaa')[0] === sound(f[0] + 'aaa')[0]) all.push(x);
    // (Hebrew and Arabic write “and”, “the”, “in” together with the word)
    if (/^[\u05d0-\u05ea]{2,}$/.test(w)) for (const p of 'הובלמשכ') all.push(p + w);
    if (/^[\u0621-\u064a]{2,}$/.test(w)) all.push(`ال${w}`, `و${w}`);
    return [...new Set(all)];
  }
  /** Where in a row a word is: 0 nowhere, else how good that is; `at` says in which field (t a m x). */
  static in(r, ways, han) {
    let best = 0;
    for (let k = 0; k < ways.length; k++) {
      const i = han ? r.s.indexOf(ways[k]) : r.s.indexOf(` ${ways[k]} `);
      if (i < 0) continue;
      const v = (i < r.i1 - 1 ? 1000 : i < r.i2 - 1 ? 2000 : i < r.i3 - 1 ? 3000 : 4000) + (k ? 8 : 10);
      if (!best || v % 1000 > best % 1000) best = v;
      if (!k) break;
    }
    return best;
  }

  /**
   * q: { text (as typed), title, author, tr, exact, not (the fields), lib, lang, who (person()), letter, sort, one, loose, from, many }
   * → { total, rows, groups, langs, who, more (with words that only begin like it), instead (what was looked for instead), lang }
   */
  find(q) {
    const p = pointed(q.text || '');
    const direct = p && (p.row || (p.n ? this.numbers.get(p.n) : this.row(p.lib, p.key)));
    if (p && p.sure) return this.give(direct ? [[1, direct]] : [], q);
    const ask = read(q.text || '');
    const want = { words: fold(ask.words), phrases: [...ask.phrases, ...[fold(q.exact || '')].filter(Boolean)], not: [...ask.not, ...(q.not ? read(q.not.replace(/(^|\s)-/g, ' ')).words.split(/[,\s]+/).map(fold) : [])].filter(Boolean), title: fold(`${ask.title} ${q.title || ''}`), author: fold(`${ask.author} ${q.author || ''}`), tr: fold(`${ask.tr} ${q.tr || ''}`) };
    let got = this.match(want, q);
    let instead = null;
    let lang = null;
    if (!got.whole.length && !got.loose.length && !direct) {
      const words = want.words.split(' ').filter(Boolean);
      // (“les miserables french”)
      const l = words.findIndex((w) => LANGUAGES[w]);
      if (l >= 0 && words.length > 1 && !q.lang) {
        const g = this.match({ ...want, words: words.filter((_, i) => i !== l && !(i === l - 1 && words[i] === 'in')).join(' ') }, { ...q, lang: LANGUAGES[words[l]] });
        if (g.whole.length || g.loose.length) (got = g), (lang = LANGUAGES[words[l]]);
      }
      if (!lang) {
        for (const k of ['words', 'title', 'author', 'tr']) {
          const w = want[k] && this.meant(want, k, q);
          if (!w) continue;
          const g = this.match({ ...want, [k]: w }, q);
          if (!g.whole.length && !g.loose.length) continue; // (that isn't there either)
          got = g;
          instead = w;
          break;
        }
      }
    }
    // whole words are what was asked for; what only begins like it is a tap away, unless it is most of it (somebody is still typing)
    const { whole, loose } = got;
    const all = q.loose || !whole.length || (!got.name && whole.length < 0.2 * (whole.length + loose.length));
    const hits = all ? whole.concat(loose) : whole;
    if (direct && !hits.some(([, r]) => r === direct)) hits.push([1e6, direct]);
    else if (direct) hits.find(([, r]) => r === direct)[0] = 1e6;
    return { ...this.give(hits, q, lang), more: all ? 0 : this.kept(loose, q).length, instead, lang };
  }
  row(lib, key) {
    const [a, b] = this.libs.get(lib) || [0, 0];
    for (let i = a; i < b; i++) if (this.rows[i].key.split('@')[0] === key) return this.rows[i];
    return null;
  }

  /** Rows with all that is wanted: { whole, loose: [[score, row]], name (a word of it is somebody's name) } */
  match(want, q) {
    const split = (s) => {
      const all = s.split(' ').filter(Boolean);
      const big = all.filter((w) => !SMALL.has(w));
      return big.length ? big : all;
    };
    const terms = [];
    for (const [k, field] of [['words', 0], ['title', 1], ['author', 2], ['tr', 3]]) for (const w of split(want[k])) terms.push({ w, field, ways: this.ways(w), han: HAN.test(w) });
    const whole = [];
    const loose = [];
    const name = terms.some((t) => t.ways.some((w) => this.known.has(w)));
    const plain = split(want.words);
    const titled = [...plain, ...split(want.title)];
    const said = inOrder(want.title || want.words);
    const nothing = !terms.length && !want.phrases.length;
    if (nothing && !q.lib && !q.lang && !q.who) return { whole, loose, name };
    const [from, to] = q.lib ? this.libs.get(q.lib) || [0, 0] : [0, this.rows.length];
    for (let i = from; i < to; i++) {
      const r = this.rows[i];
      let sum = 0;
      let part = false;
      let by = 0; // … words that are in the author's name
      let ok = true;
      for (const { w, field, ways, han } of terms) {
        let v = Finder.in(r, ways, han);
        if (field && v) {
          // (asked for in one field: there, not elsewhere)
          const f = field === 1 ? ` ${r.t} | ${r.also || ''} ` : field === 2 ? ` ${r.a} | ${r.work ? r.also || '' : ''} ` : ` ${CLASSIC.has(r.lib) && r.lib !== 'perseus' ? '' : r.m} `;
          v = ways.some((x) => (han ? f.includes(x) : f.includes(` ${x} `))) ? field * 1000 + 10 : 0;
        }
        if (!v) {
          const f = field === 1 ? ` ${r.t} | ${r.also || ''} ` : field === 2 ? ` ${r.a} ` : field === 3 ? ` ${r.m} ` : r.s;
          if (w.length > 1 && f.includes(` ${w}`)) (v = 4), (part = true);
          else {
            ok = false;
            break;
          }
        }
        if (v >= 2000 && v < 3000) by++;
        sum += v % 1000;
      }
      if (!ok) continue;
      if (want.phrases.some((x) => !r.s.includes(HAN.test(x) ? x : ` ${x} `))) continue;
      if (want.not.some((x) => r.s.includes(HAN.test(x) ? x : ` ${x} `))) continue;
      let s = terms.length ? (4 * sum) / terms.length : 0; // (spelt as it was typed: a little better, no more)
      const n = plain.length;
      const theirs = n > 0 && by >= n;
      // (theirs, before what is about them; but Emma is Jane Austen's, not Emma Goldman's)
      if (theirs) s += terms.some((t) => t.ways.some((w) => r.last.includes(` ${w} `))) ? 110 : 30;
      if (titled.length && !(theirs && !want.title)) {
        // how much of the title was said
        const w = r.main.split(' ');
        const hit = w.filter((x) => titled.includes(x) || terms.some((t) => t.ways.includes(x))).length;
        s += (45 * hit) / w.length + (by ? 25 : 0);
        if (r.main === said || inOrder(r.t) === said || (r.also && r.also.split(' | ').some((x) => inOrder(x) === said))) s += 45;
        else if (r.main.startsWith(`${said} `)) s += 12;
      }
      s += r.fame;
      if (/^index of the project gutenberg/.test(r.t)) s -= 90;
      (part ? loose : whole).push([s - (part ? 60 : 0), r]);
    }
    return { whole, loose, name };
  }

  // ---------------------------------------------------------------- slips of the pen
  /** What the words of one field were probably meant to be, or null. */
  meant(want, field, q) {
    const words = want[field].split(' ').filter(Boolean);
    const anywhere = { ...q, lang: null, lib: null, who: null, letter: null, loose: true };
    const count = (ws) => {
      const g = this.match({ ...want, [field]: ws.join(' ') }, anywhere);
      return g.whole.length + g.loose.length;
    };
    let best = null;
    // one word against the rest of them: only the words that stand beside the others come into question
    for (let i = 0; i < words.length; i++) {
      if (SMALL.has(words[i])) continue;
      const rest = words.filter((_, k) => k !== i);
      const beside = rest.some((w) => !SMALL.has(w)) || field !== 'words' ? this.match({ ...want, [field]: rest.join(' ') }, anywhere).whole.map((x) => x[1]) : this.rows;
      const near = this.near(words[i], beside);
      if (near && (!best || near.d < best.d || (near.d === best.d && near.n > best.n))) best = { ...near, ws: words.map((w, k) => (k === i ? near.w : w)) };
    }
    if (best) return best.ws.join(' ');
    // several of them: each by itself, if nobody writes it so
    const all = this.all();
    const ws = words.map((w) => (SMALL.has(w) || all.has(w) || w.length < 4 ? w : this.near(w, this.rows)?.w || w));
    return ws.join(' ') !== words.join(' ') && count(ws) ? ws.join(' ') : null;
  }
  /** The word nearest to one, among those of these rows: { w, d, n }. */
  near(w, rows) {
    const most = slips(w);
    if (!most) return null;
    let words = null;
    if (rows === this.rows) words = this.all();
    else {
      words = new Map();
      for (const r of rows) for (const x of r.s.split(' ')) if (x.length > 1) (words.get(x) || words.set(x, { n: 0, m: letters(x) }).get(x)).n++;
    }
    let best = null;
    const own = sound(w);
    const mask = letters(w);
    for (const [x, { n, m }] of words) {
      if (x === w || Math.abs(x.length - w.length) > most || differ(m, mask) > 2 * most) continue;
      let d = apart(w, x, most);
      if (d > most) continue;
      if (sound(x) === own) d -= 0.5;
      if (x[0] !== w[0]) d += 0.6; // (the first letter is seldom the wrong one)
      if (!best || d < best.d || (d === best.d && n > best.n)) best = { w: x, d, n };
    }
    return best && best.d <= most ? best : null;
  }
  /** Every word there is, and how often. */
  all() {
    if (!this.words) {
      this.words = new Map();
      for (const r of this.rows) for (const x of r.s.split(' ')) if (x.length > 2) (this.words.get(x) || this.words.set(x, { n: 0, m: letters(x) }).get(x)).n++;
    }
    return this.words;
  }

  // ---------------------------------------------------------------- giving it out
  letterOf(r) {
    const who = people(r.author)[0] || '';
    const w = fold(who.replace(/\s+(?:of|the)\s.*$/i, '')).split(' ').filter(Boolean);
    const c = (w[/\s(?:of|the)\s/i.test(who) ? 0 : w.length - 1] || '')[0] || '';
    return /[a-z]/.test(c) ? c : '';
  }
  kept(hits, q, but = '') {
    return hits.filter(([, r]) => (but === 'lang' || !q.lang || r.lang === q.lang) && (but === 'who' || !q.who || this.whoOf(r).includes(q.who)) && (but === 'letter' || !q.letter || this.letterOf(r) === q.letter));
  }
  /** Each work once for a language and volume: the first of them. */
  static once(hits) {
    const seen = new Set();
    return hits.filter(([, r]) => {
      const k = `${r.id}|${r.vol}|${r.lang}`;
      return !seen.has(k) && seen.add(k);
    });
  }

  give(hits, { lib = null, lang = null, who = null, letter = null, sort = '', one = false, from = 0, many = 60, mine = [], ...rest }, read = null) {
    const q = { lang: lang || read, who, letter };
    const count = (list, of) => {
      const m = new Map();
      for (const [, r] of list) for (const x of of(r)) m.set(x, (m.get(x) || 0) + 1);
      return m;
    };
    const langs = [...count(this.kept(hits, q, 'lang'), (r) => [r.lang])].sort((a, b) => b[1] - a[1]);
    // people: by the name most of the lists give them; those who were asked for by name before others
    const names = new Map();
    const by = this.kept(hits, q, 'who');
    const asked = fold(`${rest.text || ''} ${rest.author || ''}`).split(' ').flatMap((w) => (w.length > 2 ? this.ways(w) : []));
    for (const [, r] of by) {
      const ids = this.whoOf(r);
      if (ids.length) people(r.author).forEach((n, i) => ids[i] && ((names.get(ids[i]) || names.set(ids[i], new Map()).get(ids[i])).set(n, (names.get(ids[i]).get(n) || 0) + 1)));
    }
    const persons = [...count(by, (r) => new Set(this.whoOf(r)))]
      .map(([id, n]) => {
        const all = [...(names.get(id) || [[id, 1]])].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
        return [id, n, all[0][0], all.some(([x]) => fold(x).split(' ').some((w) => asked.includes(w)))];
      })
      .sort((a, b) => b[3] - a[3] || b[1] - a[1])
      .slice(0, 40)
      .map((x) => x.slice(0, 3));
    let list = this.kept(hits, q);
    const extra = (r) => FIRST[r.lib] + (mine.includes(r.lang) ? 5 : 0);
    const title = (r) => (r.sortTitle ??= inOrder(r.aka ? fold(r.aka) : r.t));
    const last = (r) => (r.sortName ??= ((w) => (w ? `${this.letterOf(r) || '~'}${/\s(?:of|the)\s/i.test(people(r.author)[0] || '') ? w : w.split(' ').reverse().join(' ')}` : '~~'))(fold(people(r.author)[0] || '')));
    const said = !!(rest.text || rest.title || rest.author || rest.tr || rest.exact);
    if (sort === 'title') list.sort((a, b) => natural.compare(title(a[1]), title(b[1])) || natural.compare(last(a[1]), last(b[1])));
    else if (!said) list = list.slice(); // (the lists stand in the order of their authors)
    else if (sort === 'author') list.sort((a, b) => natural.compare(last(a[1]), last(b[1])) || natural.compare(title(a[1]), title(b[1])));
    else list.sort((a, b) => Math.round(b[0] + extra(b[1])) - Math.round(a[0] + extra(a[1])) || natural.compare(title(a[1]), title(b[1])));
    if (one) list = Finder.once(list);
    // two that look the same in the list are told apart by their numbers
    const looks = (r) => `${r.lib}|${r.t}|${r.a}|${r.lang}|${r.m}`;
    const out = (some) => {
      const alike = new Map();
      for (const [, r] of list) alike.set(looks(r), (alike.get(looks(r)) || 0) + 1);
      return some.map(([, r]) => ({ lib: r.lib, title: r.title, author: r.author, lang: r.lang, key: r.key, more: r.more, ...(r.aka && fold(r.aka) !== r.m && { aka: r.aka }), ...(r.lib === 'gutenberg' && alike.get(looks(r)) > 1 && { no: r.key.split(' ', 1)[0] }) }));
    };
    const result = { total: list.length, langs, who: persons, letters: !said && lib ? [...count(this.kept(hits, q, 'letter'), (r) => [this.letterOf(r)]).keys()].filter(Boolean).sort() : [] };
    if (lib || rest.flat) return { ...result, rows: out(list.slice(from, from + many)) };
    const groups = new Map();
    for (const x of list) (groups.get(x[1].lib) || groups.set(x[1].lib, []).get(x[1].lib)).push(x);
    return { ...result, groups: [...groups].map(([name, l]) => ({ lib: name, total: l.length, rows: out(l.slice(0, many)) })) };
  }

  /** A pasted list: the best for each line. */
  list(all, q) {
    return all.map((line) => {
      // (“Plato, Republic (Jowett, 1888)”: the words count, not the year)
      const text = pointed(line)?.sure ? line : line.replace(/\(\s*(?:c(?:a|irca)?\.?\s*)?\d{3,4}(?:\s*[-–]\s*\d{2,4})?\s*\)|,?\s+\b1[5-9]\d\d\b\.?$/g, ' ').replace(/["“”„«»]|(?:^|\s)-(?=\S)/g, ' ');
      const r = this.find({ ...q, text, from: 0, many: 4, flat: true });
      return { line, rows: r.rows, total: r.total, instead: r.instead };
    });
  }
}
