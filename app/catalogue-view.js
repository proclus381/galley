// The catalogue's side of the page: the libraries, what they have, and what of it goes into the batch.
import { LIBRARIES, search, sourceOf } from '../js/catalogue.js';
import { ICON } from '../js/icons.js';
import { $, clearing, esc, typing } from '../js/ui-common.js';
import { MOST } from './batch.js';
import counts from './counts.js';
import { searchTexts } from './wiki.js';

// (the Internet Archive's scans are pictures of pages: there is nothing in them to set)
export const LIBS = LIBRARIES.filter((l) => l.key !== 'archive');
export const libName = (key) => LIBS.find((l) => l.key === key)?.name || key;
// one person pays for it: books one by one, not all of it at a tap
const ONE_BY_ONE = new Set(['idealism']);
const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });
export const tongue = (l) => (l === 'grc' ? 'Ancient Greek' : l === 'el' ? 'Greek' : l ? names.of(l) : '');
const PAGE = 60;
const SOME = 6;
const num = (n) => n.toLocaleString('en');

export class CatalogueView {
  constructor(batch) {
    this.batch = batch;
    this.words = '';
    this.lib = this.lang = null;
    this.rows = [];
    this.box = $('found');
    this.turn = 0;
    const input = $('words');
    clearing(input);
    let wait = 0;
    input.addEventListener('input', () => {
      clearTimeout(wait);
      this.words = input.value;
      wait = setTimeout(() => this.look(), 240);
    });
    typing(input, () => {
      input.blur();
      clearTimeout(wait);
      this.look();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
    $('strips').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const k = b.parentElement.dataset.k;
      this[k] = this[k] === b.dataset.v ? null : b.dataset.v;
      if (k === 'lib') this.lang = null;
      this.look();
    });
    this.box.addEventListener('click', (e) => this.tap(e));
    $('cat').addEventListener('scroll', () => this.more && $('cat').scrollTop + $('cat').clientHeight > $('cat').scrollHeight - 700 && this.more(), { passive: true });
    this.look();
  }

  tap(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.lib) {
      this.lib = b.dataset.lib;
      $('cat').scrollTop = 0;
      return this.look();
    }
    if (b.dataset.all) return this.addAll(b.dataset.all, b);
    if (!b.dataset.row) return;
    const i = +b.dataset.row;
    const row = this.rows[i];
    // (with Shift: all from the last one to this)
    if (e.shiftKey && this.last != null && this.last < this.rows.length) {
      const [from, to] = [Math.min(i, this.last), Math.max(i, this.last)];
      this.batch.add(this.rows.slice(from, to + 1));
    } else if (this.batch.has(row)) this.batch.remove(sourceOf(row));
    else if (!this.batch.add([row])) return this.full();
    this.last = i;
  }
  full() {
    this.say(`${num(MOST)} books is the most a batch can have`);
  }

  /** All that was found in one library. */
  async addAll(lib, b) {
    const { words, lang } = this;
    b.disabled = true;
    const room = MOST - this.batch.jobs.length;
    const rows = lib === 'wikisource' ? this.rows.filter((r) => r.lib === lib) : (await search({ words: words.trim(), lib, lang, from: 0, many: MOST * 4 })).rows;
    const n = this.batch.add(rows);
    b.disabled = false;
    if (n >= room || !room) this.full();
    this.marks();
  }

  async look() {
    const turn = ++this.turn;
    if (this.stop) this.stop.abort();
    const { signal } = (this.stop = new AbortController());
    const now = () => this.turn === turn;
    const words = this.words.trim();
    const { lib, lang, box } = this;
    this.more = null;
    this.last = null;
    this.strips([]);
    if (!words && !lib) {
      this.rows = [];
      box.innerHTML = `<ul class="libs">${LIBS.map((l) => `<li><button type="button" data-lib="${l.key}"><b>${esc(l.name)}</b>${counts[l.key] ? `<span class="n">${num(counts[l.key])}</span>` : ''}</button></li>`).join('')}</ul>`;
      return;
    }
    if (!words && lib === 'wikisource') {
      this.rows = [];
      box.innerHTML = '';
      return $('words').focus();
    }
    box.setAttribute('aria-busy', 'true');
    const done = () => now() && box.removeAttribute('aria-busy');
    if (lib) {
      let from = 0;
      let total = 1;
      let busy = false;
      const next = async () => {
        if (busy || from >= total) return;
        busy = true;
        try {
          const live = lib === 'wikisource';
          const r = live ? await searchTexts({ words, lang, many: 40, signal }) : await search({ words, lib, lang, from, many: PAGE });
          if (!now()) return;
          if (r.lost) throw new Error('lost');
          if (!from) {
            this.rows = [];
            box.innerHTML = r.total ? `<section>${this.head(lib, r.total, false)}<ul class="rows"></ul></section>` : this.none();
          }
          total = r.total;
          from += live ? total : PAGE;
          this.strips(r.langs || [...new Set(r.rows.map((x) => x.lang))].map((l) => [l, 0]));
          box.querySelector('.rows')?.insertAdjacentHTML('beforeend', r.rows.map((x) => this.row(x)).join(''));
        } catch (e) {
          total = 0;
          if (now() && e.name !== 'AbortError') box.innerHTML = this.none(true);
        }
        busy = false;
        done();
      };
      this.more = next;
      $('cat').scrollTop = 0;
      return next();
    }
    // every library: the best of each
    const own = await search({ words, lib: null, lang, many: SOME });
    if (!now()) return;
    this.rows = [];
    box.innerHTML = '';
    const show = (key, total, rows) => rows.length && box.insertAdjacentHTML('beforeend', `<section>${this.head(key, total, total > rows.length)}<ul class="rows">${rows.map((x) => this.row(x)).join('')}</ul></section>`);
    for (const g of own.groups || []) show(g.lib, g.total, g.rows);
    this.strips(own.langs || []);
    let lost = !!own.lost;
    await searchTexts({ words, lang, many: 12, signal }).then((r) => now() && show('wikisource', r.total, r.rows.slice(0, SOME)), (e) => (lost ||= e.name !== 'AbortError'));
    if (!now()) return;
    if (!this.rows.length) box.innerHTML = this.none(lost);
    done();
  }

  head(lib, total, more) {
    const all = ONE_BY_ONE.has(lib) || total < 2 || (lib === 'wikisource' && more) ? '' : `<button type="button" class="all" data-all="${lib}">Add ${total > MOST ? `the first ${num(MOST)}` : `all ${num(total)}`}</button>`;
    return `<h2>${more ? `<button type="button" data-lib="${lib}">${esc(libName(lib))}${ICON.right}</button>` : `<span>${esc(libName(lib))}</span>`}${all || `<span class="n">${num(total)}</span>`}</h2>`;
  }
  none(lost = false) {
    return `<p class="none">${lost ? 'No connection' : 'Nothing found'}</p>`;
  }
  row(row) {
    const i = this.rows.push(row) - 1;
    const about = [row.author, tongue(row.lang), row.more && !/^(?:eulogikon|greeklibrary|idealism)$/.test(row.lib) ? `tr. ${row.more}` : row.more].filter(Boolean).join(' · ');
    return `<li><button type="button" role="checkbox" aria-checked="${this.batch.has(row)}" data-row="${i}"><span class="w"><b>${esc(row.title)}</b><small>${esc(about)}</small></span><i>${ICON.plus}${ICON.check}</i></button></li>`;
  }
  /** What is in the batch is ticked. */
  marks() {
    for (const b of this.box.querySelectorAll('[data-row]')) b.setAttribute('aria-checked', String(this.batch.has(this.rows[+b.dataset.row])));
  }

  strips(langs) {
    const [a, b] = $('strips').children;
    const chip = (v, on, text) => `<button type="button" data-v="${esc(v)}" aria-pressed="${on}">${esc(text)}</button>`;
    a.hidden = !this.words.trim() && !this.lib;
    if (a.dataset.now !== `${this.lib}`) {
      a.innerHTML = LIBS.map((l) => chip(l.key, l.key === this.lib, l.name)).join('');
      a.dataset.now = `${this.lib}`;
    }
    const some = langs.filter(([l]) => l).slice(0, 14);
    if (this.lang && !some.some(([l]) => l === this.lang)) some.unshift([this.lang, 0]);
    b.hidden = some.length < 2 && !this.lang;
    b.innerHTML = some.map(([l]) => chip(l, l === this.lang, tongue(l))).join('');
  }
}
