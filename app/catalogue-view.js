// The catalogue's side of the page: the libraries, what they have, and what of it goes into the batch.
import { sourceOf } from '../js/catalogue.js';
import { ICON } from '../js/icons.js';
import { $, choose, clearing, esc } from '../js/ui-common.js';
import { MOST } from './batch.js';
import counts from './counts.js';
import { lines as linesOf, pointed } from '../js/find/texts.js';
import { LIBS, libName, ONE_BY_ONE, pageOf, tongue } from './libraries.js';
import { find, findAll, warm, whenTold } from '../js/find/ask.js';
import { ERAS, SUBJECTS } from '../js/find/subjects.js';
import { searchTexts } from './wiki.js';

const PAGE = 60;
const SOME = 6;
const KINDS = { lib: 'Library', lang: 'Language', who: 'Author', sub: 'Subject', era: 'Period', letter: 'A–Z' };
const CHIPS = { lib: 9, lang: 14, who: 10, sub: 27, era: 9, letter: 27 }; // so many of a kind, until all are asked for
const FIELDS = ['title', 'author', 'tr', 'exact', 'not'];
// what a search is: all of it stands in the address, so it can be kept, sent and gone back to
const NONE = { langs: [], who: [], subs: [], eras: [], letters: [], total: 0 };
const START = { words: '', lib: '', lang: '', who: '', sub: '', era: '', letter: '', title: '', author: '', tr: '', exact: '', not: '', sort: '', one: '' };
const OUT = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M13.6 5h5.4v5.4M18.6 5.4 11 13M10 6H6.4A1.4 1.4 0 0 0 5 7.4v10.2A1.4 1.4 0 0 0 6.4 19h10.2a1.4 1.4 0 0 0 1.4-1.4V14"/></svg>';
const num = (n) => n.toLocaleString('en');
const DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>';
const PAUSE = 450; // ms: Wikisource isn't asked for every letter

export class CatalogueView {
  constructor(batch) {
    this.batch = batch;
    this.s = { ...START };
    this.rows = [];
    this.names = new Map(); // who → what they are called
    this.wide = {}; // kinds of chips that are all shown
    this.box = $('found');
    this.turn = 0;
    const input = $('words');
    clearing(input);
    let wait = 0;
    const typed = (e) => {
      clearTimeout(wait);
      const f = e.target;
      const k = f.id === 'words' ? 'words' : f.dataset.f;
      this.s[k] = f.value;
      // (another question: not the person or the letter picked for the last one)
      if (/^(?:words|author)$/.test(k)) (this.s.who = this.s.letter = ''), (this.open = undefined);
      // (the first letter after something was chosen: one can go back to before it)
      const how = this.chose ? 'step' : 'type';
      this.chose = false;
      wait = setTimeout(() => this.look(how), 200);
    };
    for (const f of [input, ...$('fields').querySelectorAll('input')]) {
      f.addEventListener('input', typed);
      f.addEventListener('focus', warm, { once: true });
      f.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') f.blur();
        if (e.key !== 'Enter') return;
        e.preventDefault();
        f.blur();
        clearTimeout(wait);
        this.look();
      });
    }
    // a list of titles, pasted: each of them is looked for
    input.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') || '';
      if (linesOf(text).length < 2) return;
      e.preventDefault();
      this.list(text);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.target.closest('input, textarea, dialog[open]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
    $('home').addEventListener('click', () => ((this.open = undefined), this.go({ ...START })));
    $('more').addEventListener('click', () => this.fields($('fields').hidden));
    $('sort').addEventListener('click', (e) => {
      const b = e.target.closest('[data-sort]');
      if (b) this.go({ sort: b.dataset.sort });
    });
    $('one').addEventListener('click', () => this.go({ one: this.s.one ? '' : '1' }));
    $('strips').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const { open, off, wide, v } = b.dataset;
      if (open) {
        // (which kind is open is the reader's to say from now on)
        this.open = this.shown === open ? '' : open;
        this.strips(this.last);
        return $('kinds').querySelector(`[data-open="${open}"]`)?.focus({ preventScroll: true });
      }
      if (off) return this.go({ [off]: '' });
      const k = this.shown;
      if (wide) {
        this.wide[k] = !this.wide[k];
        return this.strips(this.last);
      }
      // (what else was chosen stays: German books of Goethe's, then those at Project Gutenberg)
      this.open = k;
      this.go({ [k]: this.s[k] === v ? '' : v });
    });
    whenTold(() => this.refresh());
    this.box.addEventListener('click', (e) => this.tap(e));
    $('cat').addEventListener('scroll', () => this.next && $('cat').scrollTop + $('cat').clientHeight > $('cat').scrollHeight - 700 && this.next(), { passive: true });
    window.addEventListener('popstate', () => this.fromAddress());
    this.fromAddress();
  }

  // ------------------------------------------------------------------ where we are
  fromAddress() {
    const a = new URLSearchParams(location.hash.slice(1));
    for (const k of Object.keys(START)) this.s[k] = a.get(k === 'words' ? 'q' : k) || '';
    this.wide = {};
    this.open = undefined;
    this.look(false);
  }
  /** Something was chosen: a step one can go back from. */
  go(patch) {
    Object.assign(this.s, patch);
    this.chose = true;
    $('cat').scrollTop = 0;
    this.look('step');
  }
  keepAddress(how) {
    const a = new URLSearchParams();
    for (const [k, v] of Object.entries(this.s)) if (v) a.set(k === 'words' ? 'q' : k, v);
    const url = a.size ? `#${a}` : location.pathname + location.search;
    if (`#${a}` === location.hash || (!a.size && !location.hash)) return;
    history[how === 'step' ? 'pushState' : 'replaceState'](null, '', url);
  }
  /** Everything that is asked for, as it stands in the fields. */
  show() {
    const { s } = this;
    if ($('words').value !== s.words && document.activeElement !== $('words')) ($('words').value = s.words), ($('words').parentElement.querySelector('.x').hidden = !s.words);
    for (const f of $('fields').querySelectorAll('input')) if (f !== document.activeElement) f.value = s[f.dataset.f];
    choose($('sort'), 'sort', s.sort);
    $('one').setAttribute('aria-checked', String(!!s.one));
    const n = FIELDS.filter((k) => s[k].trim()).length + !!s.sort + !!s.one;
    $('more').dataset.n = n || '';
    if (n && $('fields').hidden && this.first !== false) this.fields(true);
    this.first = false;
  }
  fields(on) {
    $('fields').hidden = !on;
    $('more').setAttribute('aria-expanded', String(on));
    if (on && this.first === false && matchMedia('(pointer: fine)').matches) $('fields').querySelector('input').focus();
  }
  query() {
    const { words, one, ...q } = this.s;
    return { ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, FIELDS.includes(k) ? v.trim() : v])), text: words.trim(), one: !!one };
  }
  filters() {
    const { s } = this;
    return [s.sub && `under ${SUBJECTS[s.sub]}`, s.lang && `in ${tongue(s.lang)}`, s.who && `by ${this.names.get(s.who) || 'this author'}`, s.era && `from ${s.era === 'anc' ? '' : 'the '}${ERAS[s.era]}`, s.lib && `at ${libName(s.lib)}`].filter(Boolean);
  }

  // ------------------------------------------------------------------ taps
  tap(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.lib) return this.go({ lib: d.lib });
    if (d.act === 'loose' || d.act === 'about') return this.look(false, { loose: this.also.loose || d.act === 'loose', about: this.also.about || d.act === 'about' });
    if (d.act === 'free') return this.go({ lang: '', who: '', sub: '', era: '', lib: '', letter: '' });
    if (d.act === 'again') return this.look(false);
    if (d.act === 'list') return this.askList();
    if (d.act === 'find-list') return this.list(this.box.querySelector('textarea').value);
    if (d.others) return this.others(b);
    if (d.all) return this.addAll(d.all, b);
    if (!d.row) return;
    const i = +d.row;
    const row = this.rows[i];
    // (with Shift: all from the last one to this)
    if (e.shiftKey && this.latest != null && this.latest < this.rows.length) {
      const [from, to] = [Math.min(i, this.latest), Math.max(i, this.latest)];
      this.batch.add(this.rows.slice(from, to + 1));
    } else if (this.batch.has(row)) this.batch.remove(sourceOf(row));
    else if (!this.batch.add([row])) return this.full();
    this.latest = i;
  }
  full() {
    this.say(`${num(MOST)} books is the most a batch can have`);
  }

  /** All that was found in one library; a second tap takes them out again. */
  async addAll(lib, b) {
    if (b.dataset.out) {
      this.batch.remove(this.added.get(lib));
      delete b.dataset.out;
      b.textContent = b.dataset.say;
      return;
    }
    b.disabled = true;
    const room = MOST - this.batch.jobs.length;
    const rows = lib === 'list' || lib === 'wikisource' ? (this.whole.get(lib) || []) : (await find({ ...this.query(), ...this.also, lib, from: 0, many: MOST * 4 })).rows;
    const fresh = rows.filter((r) => !this.batch.has(r)).map(sourceOf);
    this.batch.add(rows);
    b.disabled = false;
    const mine = fresh.filter((id) => this.batch.byId.has(id));
    if (mine.length) {
      this.added.set(lib, mine);
      b.dataset.say = b.textContent;
      b.dataset.out = '1';
      b.textContent = `Take ${mine.length === 1 ? 'it' : num(mine.length)} out again`;
    }
    if (fresh.length > room) this.full();
  }

  // ------------------------------------------------------------------ looking
  /** how: 'step' (one can go back to where one was), false (the address stands already). */
  async look(how = 'type', also = {}) {
    const turn = ++this.turn;
    if (this.stop) this.stop.abort();
    const { signal } = (this.stop = new AbortController());
    const now = () => this.turn === turn;
    const { box, s } = this;
    this.also = also; // what beside the words themselves is wanted, too: { loose, about }
    this.next = null;
    this.latest = null;
    this.whole = new Map();
    this.added = new Map();
    if (how) this.keepAddress(how);
    this.show();
    const q = { ...this.query(), ...also };
    const said = !!(q.text || FIELDS.some((k) => q[k]));
    const chosen = !!(s.lib || s.lang || s.who || s.sub || s.era);
    box.removeAttribute('aria-busy');
    if (!said && !chosen) {
      this.strips(NONE);
      this.rows = [];
      // (what there is to choose from, as soon as the lists are there)
      setTimeout(() => now() && this.refresh(), 300);
      box.innerHTML = `<p class="is">Free texts, typeset as PDFs</p><ul class="libs">${LIBS.map((l) => `<li><button type="button" data-lib="${l.key}"><b>${esc(l.name)}</b>${counts[l.key] ? `<span class="n">${num(counts[l.key])}</span>` : ''}</button></li>`).join('')}<li><button type="button" data-act="list"><b>A list of titles</b><span class="n">paste it</span></button></li></ul>`;
      return;
    }
    // a link into Wikisource is a book there
    const link = pointed(q.text);
    if (link && link.row) {
      this.strips(NONE);
      this.rows = [];
      box.innerHTML = this.section('wikisource', 1, [link.row], false);
      return;
    }
    if (s.lib === 'wikisource') return this.wiki(q, said, signal, now);
    box.setAttribute('aria-busy', 'true');
    const r = await find({ ...q, from: 0, many: s.lib ? PAGE : SOME });
    if (!now()) return;
    box.removeAttribute('aria-busy');
    this.strips(r);
    this.rows = [];
    const notes = this.notes(r, q);
    if (r.lost) return (box.innerHTML = this.none('No connection', 'again', 'Try again'));
    if (s.lib) {
      box.innerHTML = notes + (r.total ? this.section(s.lib, r.total, r.rows, false) : this.nothing());
      let from = PAGE;
      let busy = false;
      this.next = async () => {
        if (busy || from >= r.total) return;
        busy = true;
        const more = await find({ ...q, from, many: PAGE });
        if (!now()) return;
        from += PAGE;
        box.querySelector('.rows').insertAdjacentHTML('beforeend', more.rows.map((x) => this.row(x)).join(''));
        busy = false;
      };
      return;
    }
    box.innerHTML = notes + r.groups.map((g) => this.section(g.lib, g.total, g.rows, g.total > g.rows.length)).join('') + (link ? '' : '<section id="wiki"></section>');
    if (link) return;
    // (somebody chosen from the lists, or a translator: Wikisource doesn't know them by that)
    const el = $('wiki');
    if (s.who || s.sub || s.era || s.tr.trim() || !this.wikiWords(q)) {
      el.remove();
      if (!r.total) box.innerHTML = notes + this.nothing();
      return;
    }
    el.innerHTML = `<h2><span>Wikisource</span><span class="n">…</span></h2>`;
    try {
      await new Promise((ok) => setTimeout(ok, PAUSE));
      if (!now()) return;
      const w = await searchTexts({ words: this.wikiWords(q), lang: s.lang, signal });
      if (!now()) return;
      this.whole.set('wikisource', w.rows);
      if (w.total) el.outerHTML = this.section('wikisource', w.total, w.rows.slice(0, SOME), w.total > SOME);
      else el.remove();
      if (!r.total && !w.total) box.innerHTML = notes + this.nothing();
    } catch (e) {
      if (now() && e.name !== 'AbortError') el.innerHTML = `<h2><span>Wikisource</span><span class="n">doesn’t answer</span><button type="button" class="all" data-act="again">Try again</button></h2>`;
    }
  }
  wikiWords(q) {
    return [q.text.replace(/(^|\s)-(?:["“][^"”]*["”]|\S+)/g, ' ').replace(/\b(?:author|by|title|tr|translator):/gi, ' '), q.title, q.author, q.exact].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  async wiki(q, said, signal, now) {
    const { box, s } = this;
    this.strips({ ...NONE, langs: s.lang ? [[s.lang, 0]] : [] });
    this.rows = [];
    if (!said) {
      box.innerHTML = this.none('A title or an author, in any language');
      return $('words').focus();
    }
    box.innerHTML = `<section><h2><span>Wikisource</span><span class="n">…</span></h2></section>`;
    try {
      await new Promise((ok) => setTimeout(ok, PAUSE));
      if (!now()) return;
      const w = await searchTexts({ words: this.wikiWords(q), lang: s.lang, signal });
      if (!now()) return;
      this.whole.set('wikisource', w.rows);
      this.strips({ ...NONE, langs: [...new Set(w.rows.map((x) => x.lang))].map((l) => [l, 0]) });
      box.innerHTML = w.total ? this.section('wikisource', w.total, w.rows, false) : this.nothing();
    } catch (e) {
      if (now() && e.name !== 'AbortError') box.innerHTML = this.none('Wikisource doesn’t answer', 'again', 'Try again');
    }
  }

  // ------------------------------------------------------------------ a list of titles
  askList() {
    this.turn++;
    this.next = null;
    $('strips').hidden = true;
    this.box.innerHTML = `<div class="paste"><textarea aria-label="A list of titles" placeholder="One title to a line, with or without its author" rows="9" spellcheck="false"></textarea><button type="button" class="all" data-act="find-list">Find them</button></div>`;
    const t = this.box.querySelector('textarea');
    t.focus();
    t.addEventListener('keydown', (e) => e.stopPropagation());
  }
  async list(text) {
    const all = linesOf(text).slice(0, 300);
    if (!all.length) return;
    const turn = ++this.turn;
    if (this.stop) this.stop.abort();
    this.next = null;
    this.whole = new Map();
    this.added = new Map();
    const { box, s } = this;
    Object.assign(s, { ...START, lang: s.lang });
    this.show();
    $('words').blur();
    $('strips').hidden = true;
    box.setAttribute('aria-busy', 'true');
    const { lines } = await findAll(all, { lang: s.lang });
    if (this.turn !== turn) return;
    box.removeAttribute('aria-busy');
    this.rows = [];
    // (links into Wikisource are no lines of the lists)
    for (const l of lines) {
      const p = pointed(l.line);
      if (p && p.row) (l.rows = [p.row]), (l.total = 1);
    }
    this.found = lines;
    const best = lines.filter((l) => l.rows.length).map((l) => l.rows[0]);
    this.whole.set('list', best);
    box.innerHTML = `<section class="list"><h2><span>${best.length === all.length ? num(all.length) : `${num(best.length)} of ${num(all.length)}`} found</span>${best.length ? `<button type="button" class="all" data-all="list">Add ${best.length === 1 ? 'it' : `all ${num(best.length)}`}</button>` : ''}</h2>${lines.map((l, i) => `<div class="for"><p><span>${esc(l.line)}</span>${l.rows.length > 1 ? `<button type="button" data-others="${i + 1}">Others</button>` : ''}</p><ul class="rows">${l.rows.length ? this.row(l.rows[0]) : '<li class="none">Nothing found</li>'}</ul></div>`).join('')}</section>`;
  }
  others(b) {
    const l = this.found[+b.dataset.others - 1];
    b.closest('.for').querySelector('.rows').insertAdjacentHTML('beforeend', l.rows.slice(1).map((x) => this.row(x)).join(''));
    b.remove();
  }

  // ------------------------------------------------------------------ what it looks like
  notes(r, q) {
    const out = [];
    if (r.instead) out.push(`<p>Nothing for <q>${esc(q.text || q.title || q.author || q.tr)}</q>, but for <b>${esc(r.instead)}</b></p>`);
    if (r.lang) out.push(`<p>In <b>${esc(tongue(r.lang))}</b></p>`);
    if (r.about) out.push(`<p><button type="button" data-act="about">${num(r.about)} more on this subject</button></p>`);
    if (r.more) out.push(`<p><button type="button" data-act="loose">${num(r.more)} more with words that only begin like this</button></p>`);
    return out.length ? `<div class="notes">${out.join('')}</div>` : '';
  }
  nothing() {
    const f = this.filters();
    return f.length ? this.none(`Nothing found ${f.join(' ')}`, 'free', 'Look everywhere') : this.none('Nothing found');
  }
  none(text, act = '', label = '') {
    return `<div class="none"><p>${esc(text)}</p>${act ? `<button type="button" class="all" data-act="${act}">${label}</button>` : ''}</div>`;
  }
  section(lib, total, rows, more) {
    return `<section>${this.head(lib, total, more)}<ul class="rows">${rows.map((x) => this.row(x)).join('')}</ul></section>`;
  }
  head(lib, total, more) {
    const all = ONE_BY_ONE.has(lib) ? `<span class="n">${num(total)} · one by one</span>` : total < 2 ? `<span class="n">${num(total)}</span>` : `<button type="button" class="all" data-all="${lib}">Add ${total > MOST ? `the first ${num(MOST)} of ${num(total)}` : `all ${num(total)}`}</button>`;
    return `<h2>${more ? `<button type="button" data-lib="${lib}">${esc(libName(lib))}${ICON.right}</button>` : `<span>${esc(libName(lib))}</span>`}${all}</h2>`;
  }
  row(row) {
    const i = this.rows.push(row) - 1;
    const tr = row.more && !/^(?:eulogikon|greeklibrary|idealism)$/.test(row.lib) ? `tr. ${row.more}` : row.more;
    const about = [row.author, tr, row.aka, tongue(row.lang), row.no && `No. ${row.no}`].filter(Boolean).join(' · ');
    const page = pageOf(row);
    const at = `At ${libName(row.lib)}`;
    return `<li><button type="button" role="checkbox" aria-checked="${this.batch.has(row)}" data-row="${i}"><span class="w"><b>${esc(row.title)}</b><small>${esc(about)}</small></span><i>${ICON.plus}${ICON.check}</i></button>${page ? `<a class="at" href="${esc(page)}" target="_blank" rel="noopener noreferrer" title="${at}" aria-label="${esc(`${row.title}: ${at}`)}">${OUT}</a>` : ''}</li>`;
  }
  /** What is in the batch is ticked. */
  marks() {
    for (const b of this.box.querySelectorAll('[data-row]')) b.setAttribute('aria-checked', String(this.batch.has(this.rows[+b.dataset.row])));
  }

  /** The filters: a button for each kind, and the choices of the one that is open. */
  strips(r) {
    this.last = r;
    const { s } = this;
    $('strips').hidden = false;
    const said = s.words.trim() || FIELDS.some((k) => s[k].trim());
    for (const [id, , name] of r.who) this.names.set(id, name);
    const all = {
      lib: LIBS.map((l) => [l.key, 0]),
      lang: r.langs.filter(([l]) => l),
      // (somebody by whom there is only one book needs no filter, unless there are few)
      who: said ? r.who.filter(([, n], i) => i < 24 && (n > 1 || r.who.length < 9)) : [],
      sub: r.subs,
      era: r.eras,
      letter: r.letters.map((l) => [l, 0]),
    };
    const name = { lib: ([k]) => libName(k), lang: ([l]) => tongue(l), who: ([id, , n]) => n || this.names.get(id) || 'This author', sub: ([c]) => SUBJECTS[c], era: ([e]) => ERAS[e], letter: ([l]) => l.toUpperCase() };
    // (one alone says nothing if all that was found is of it; “Goethe 232” of 248 does)
    const any = (k) => all[k].length > 1 || (all[k].length === 1 && all[k][0][1] > 0 && all[k][0][1] < r.total);
    const kinds = Object.keys(KINDS).filter((k) => s[k] || (any(k) && (k !== 'lib' || said || s.lib || s.lang || s.sub || s.era)));
    $('kinds').hidden = !kinds.length;
    // what is open: what was opened last; else who wrote it, for a name; what it is about, for a library
    const first = said ? (any('who') ? 'who' : any('lang') ? 'lang' : '') : s.lib ? (any('sub') ? 'sub' : any('letter') ? 'letter' : '') : '';
    const k = (this.shown = kinds.includes(this.open) || this.open === '' ? this.open : kinds.includes(first) ? first : '');
    $('kinds').innerHTML = kinds.map((x) => {
      const label = s[x] ? name[x](all[x].find(([v]) => v === s[x]) || [s[x], 0]) : KINDS[x];
      return `<span class="kind"${s[x] ? ' data-set' : ''}><button type="button" data-open="${x}" aria-expanded="${x === k}" aria-controls="choices"${s[x] ? ` aria-label="${KINDS[x]}: ${esc(label)}"` : ''}>${esc(label)}${s[x] ? '' : DOWN}</button>${s[x] ? `<button type="button" class="off" data-off="${x}" aria-label="Any ${KINDS[x].toLowerCase()}" title="Any ${KINDS[x].toLowerCase()}">${ICON.close}</button>` : ''}</span>`;
    }).join('');
    const el = $('choices');
    el.hidden = !k;
    if (!k) return (el.innerHTML = '');
    el.setAttribute('aria-label', KINDS[k]);
    el.dataset.k = k;
    const most = CHIPS[k];
    let some = this.wide[k] ? all[k] : all[k].slice(0, most);
    const mine = s[k] && !some.some(([x]) => x === s[k]) && (all[k].find(([x]) => x === s[k]) || [s[k], 0]);
    if (mine) some = [mine, ...some];
    el.innerHTML = some.map((x) => `<button type="button" data-v="${esc(x[0])}" aria-pressed="${x[0] === s[k]}">${esc(name[k](x))}${x[1] ? `<small>${num(x[1])}</small>` : ''}</button>`).join('') + (all[k].length > most ? `<button type="button" class="wide" data-wide="1" aria-expanded="${!!this.wide[k]}">${this.wide[k] ? 'Fewer' : `${num(all[k].length - most)} more`}</button>` : '');
  }
  /** Subjects and periods have come: the filters get them, the list stays where it is. */
  async refresh() {
    const { turn, s } = this;
    if ($('strips').hidden || s.lib === 'wikisource') return;
    const r = await find({ ...this.query(), ...this.also, any: true, from: 0, many: 0 });
    if (this.turn !== turn || r.lost || $('strips').hidden) return;
    this.strips(r);
    if (r.about && !this.box.querySelector('.notes')) this.box.insertAdjacentHTML('afterbegin', this.notes(r, this.query()));
  }
}
