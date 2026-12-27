// The batch: books on their way from a library to a PDF. A few are fetched at a time (each library its own few), several are set
// at once, and every one is put away as soon as it is ready. All of it is written down as it goes: shut the page in the middle, and
// it goes on from there.
//
//   wait → fetch → ready → set → done          fail: with a reason, to be tried again
//
import { fetchRow, sourceOf } from '../js/catalogue.js';
import { sleep } from './clock.js';
import { lostFor } from './net.js';
import * as db from './store.js';
import { Setter } from './setter.js';
import { CAN_PICK, isThere, mayWrite, pathFor, pickFolder, readBack, write } from './save.js';

export const MOST = 1000; // books in a batch
// books fetched at once from each (a book of Standard Ebooks is a hundred files, one of Wikisource a page for every chapter)
const LANES = { gutenberg: 3, standard: 1, wikisource: 1, idealism: 1, perseus: 2, greeklibrary: 1, eulogikon: 2 };
const TRIES = 3;
const touch = matchMedia('(pointer: coarse)').matches;
const HANDS = Math.max(1, Math.min(touch ? 2 : 4, (navigator.hardwareConcurrency || 4) - 1, Math.floor((navigator.deviceMemory || 8) / 2)));

export const REASONS = { gone: 'Not to be had', net: 'No connection', busy: 'The library is busy', set: 'Cannot be read', folder: 'Folder cannot be written', full: 'No room left' };
const keyOf = (choice) => JSON.stringify(Object.entries(choice).sort());

export class Batch {
  /** tell(job or null): something about it (or about all of them) is different. */
  constructor(tell) {
    this.tell = tell;
    this.jobs = [];
    this.byId = new Map();
    this.choice = {};
    this.byAuthor = false;
    this.zipped = !CAN_PICK; // kept here until they are saved as a ZIP, or into the folder `dir` one by one
    this.dir = null;
    this.run = null; // while it works: { stop, fetching, ready, setting, net, type (books nobody answered for, and those no typeface came for, since the last that went well) }
    this.halt = null; // why it stopped by itself (a key of REASONS)
    this.setters = Array.from({ length: HANDS }, () => new Setter());
    window.addEventListener('online', () => this.halt === 'net' && this.start());
  }

  async load() {
    const [jobs, own] = await Promise.all([db.all('jobs'), db.get('own', 'batch')]);
    // (what was added while this was being read comes after it)
    const early = this.jobs;
    const kept = jobs.filter((j) => !this.byId.has(j.id)).sort((a, b) => a.n - b.n);
    for (const j of kept) {
      if (!/^(?:done|fail)$/.test(j.state)) j.state = 'wait';
      this.byId.set(j.id, j);
    }
    this.jobs = [...kept, ...early];
    let n = kept.length ? kept[kept.length - 1].n : 0;
    for (const j of early) (j.n = ++n), this.keep(j);
    if (own) ({ choice: this.choice = {}, byAuthor: this.byAuthor = false, zipped: this.zipped = !CAN_PICK, dir: this.dir = null } = own);
    this.tell(null);
  }
  keepOwn() {
    return db.put('own', { choice: this.choice, byAuthor: this.byAuthor, zipped: this.zipped, dir: this.dir }, 'batch').catch(() => {});
  }
  keep(job) {
    if (!this.byId.has(job.id)) return Promise.resolve();
    const { p, retry, stop, text, ...rest } = job;
    return db.put('jobs', rest, job.id).catch((e) => console.warn('batch', e));
  }

  // ------------------------------------------------------------------ what is in it
  has(row) {
    return this.byId.has(sourceOf(row));
  }
  /** → how many of them are new to it. */
  add(rows) {
    const fresh = [];
    let n = this.jobs.length ? this.jobs[this.jobs.length - 1].n : 0;
    for (const row of rows) {
      const id = sourceOf(row);
      if (this.byId.has(id) || this.jobs.length >= MOST) continue;
      const job = { id, n: ++n, row, state: 'wait', tries: 0 };
      this.jobs.push(job);
      this.byId.set(id, job);
      fresh.push(job);
    }
    if (fresh.length) {
      db.putAll('jobs', fresh.map((j) => [j.id, { ...j }])).catch((e) => console.warn('batch', e));
      this.tell(null);
      this.pump();
    }
    return fresh.length;
  }
  /** Out of the batch (a file in your folder stays). */
  remove(ids) {
    const out = new Set([].concat(ids));
    for (const id of out) {
      const job = this.byId.get(id);
      this.byId.delete(id);
      if (job && job.stop) job.stop.abort();
    }
    this.jobs = this.jobs.filter((j) => !out.has(j.id));
    if (this.run) this.run.ready = this.run.ready.filter((j) => !out.has(j.id));
    for (const s of ['jobs', 'texts', 'books']) db.drop(s, [...out]).catch(() => {});
    this.tell(null);
    this.pump();
  }
  clear() {
    this.stop();
    for (const j of this.jobs) if (j.stop) j.stop.abort();
    this.jobs = [];
    this.byId.clear();
    this.halt = this.waits = null;
    for (const s of ['jobs', 'texts', 'books']) db.empty(s).catch(() => {});
    this.tell(null);
  }

  count() {
    const c = { all: this.jobs.length, wait: 0, busy: 0, done: 0, fail: 0, stale: 0, pages: 0, kept: 0, size: 0 };
    const key = keyOf(this.choice);
    for (const j of this.jobs) {
      if (j.state === 'done') {
        c.done++;
        c.pages += j.pages;
        if (j.key !== key) c.stale++;
        if (j.place === 'kept') c.kept++, (c.size += j.size);
      } else if (j.state === 'fail') c.fail++;
      else if (j.state === 'wait') c.wait++;
      else c.busy++;
    }
    return c;
  }

  // ------------------------------------------------------------------ how, and where to
  setChoice(choice) {
    this.choice = choice;
    this.keepOwn();
    this.tell(null);
  }
  async chooseFolder() {
    this.dir = await pickFolder();
    this.zipped = false;
    await this.keepOwn();
    this.tell(null);
  }
  setZipped(on) {
    this.zipped = on || !CAN_PICK;
    this.keepOwn();
    this.tell(null);
  }
  /** Books still kept here are named anew; what lies in a folder stays as it is. */
  async setByAuthor(on) {
    this.byAuthor = on;
    this.keepOwn();
    this.tell(null);
    const kept = this.jobs.filter((j) => j.place === 'kept' && j.path);
    const names = new Set(this.jobs.filter((j) => j.path && j.place !== 'kept').map((j) => j.path.toLowerCase()));
    for (const j of kept) {
      const path = await pathFor(this.saidOf(j), on, async (p) => names.has(p.toLowerCase()));
      if (this.byAuthor !== on) return;
      names.add(path.toLowerCase());
      Object.assign(j, { path, author: on });
      this.keep(j);
    }
  }
  /** What a book's file is named after: a library's list knows the author best; Wikisource's has none, the text does. */
  saidOf = (job) => ({ title: job.called || job.row.title, author: job.row.author || job.by || '', more: job.row.more, lib: job.row.lib });
  /** The finished PDF of a job. */
  async bookOf(job) {
    if (job.place === 'kept') return db.get('books', job.id);
    if (!job.dir || !(await mayWrite(job.dir, true))) return null;
    return readBack(job.dir, job.path).catch(() => null);
  }

  // ------------------------------------------------------------------ to work
  /** Again: those that failed, or those that are set in another way than asked for now. */
  again(which) {
    const key = keyOf(this.choice);
    for (const j of this.jobs)
      if (which === 'fail' ? j.state === 'fail' : j.state === 'done' && j.key !== key) {
        Object.assign(j, { state: 'wait', tries: 0, why: null });
        this.keep(j);
      }
    return this.start();
  }
  retry(job) {
    Object.assign(job, { state: 'wait', tries: 0, why: null });
    this.keep(job);
    this.tell(job);
    return this.start();
  }

  /** In answer to a tap: the folder may have to be asked for. */
  async start() {
    if (this.run) return this.pump();
    this.halt = this.waits = null;
    if (!this.zipped && !this.dir) await this.chooseFolder();
    if (!this.zipped && !(await mayWrite(this.dir, true).catch(() => false))) return this.stopFor('folder');
    if (this.run) return;
    // (the browser is asked not to clear it away when it needs room)
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    this.run = { stop: new AbortController(), fetching: new Set(), ready: [], setting: new Set(), net: new Set(), type: new Set(), from: Date.now(), made: 0 };
    this.stayAwake();
    this.tell(null);
    this.pump();
  }
  stop() {
    const { run } = this;
    if (!run) return;
    this.run = null;
    for (const j of [...run.fetching, ...run.ready, ...run.setting]) {
      if (j.state !== 'done') j.state = 'wait';
      if (j.stop) j.stop.abort();
      j.text = null;
    }
    if (this.awake) this.awake.release().catch(() => {}), (this.awake = null);
    this.tell(null);
  }
  stopFor(why) {
    this.stop();
    this.halt = why;
    this.tell(null);
    // (nobody may be there to tap “Go on”: a batch can take a night)
    if (why === 'net') this.later();
  }
  async later() {
    const me = (this.waits = {});
    this.pause = Math.min(10 * 60e3, (this.pause || 15e3) * 2);
    await sleep(this.pause);
    if (this.waits === me && this.halt === 'net' && !this.run) this.start();
  }
  /** A tablet that falls asleep stops working. */
  async stayAwake() {
    if (!navigator.wakeLock) return;
    const hold = async () => {
      if (!this.run || document.hidden) return;
      const { run } = this;
      this.awake = await navigator.wakeLock.request('screen').catch(() => null);
      if (this.run !== run && this.awake) this.awake.release().catch(() => {}), (this.awake = null);
    };
    if (!this.wakes) document.addEventListener('visibilitychange', hold), (this.wakes = true);
    hold();
  }

  /** Whoever has nothing to do gets something. */
  pump() {
    const { run } = this;
    if (!run) return;
    for (const s of this.setters) if (!s.job && !s.held && run.ready.length) this.setOne(run, s, run.ready.shift());
    const now = Date.now();
    const at = {};
    for (const j of run.fetching) at[j.row.lib] = (at[j.row.lib] || 0) + 1;
    let later = Infinity;
    for (const j of this.jobs) {
      if (run.fetching.size + run.ready.length >= HANDS + 3) break;
      if (j.state !== 'wait') continue;
      if (j.retry > now) {
        later = Math.min(later, j.retry);
        continue;
      }
      if ((at[j.row.lib] || 0) >= (LANES[j.row.lib] || 1)) continue;
      at[j.row.lib] = (at[j.row.lib] || 0) + 1;
      this.fetchOne(run, j);
    }
    if (run.fetching.size || run.ready.length || run.setting.size) return;
    if (later < Infinity) {
      if (!run.waits) run.waits = sleep(later - now + 20, run.stop.signal).then(() => ((run.waits = null), this.run === run && this.pump()), () => {});
      return;
    }
    if (!this.jobs.some((j) => j.state === 'wait')) this.stop();
  }

  /** What a book is made from: kept from the last time, or from its library. */
  async textOf(job, { signal, step = () => {} } = {}) {
    const kept = await db.get('texts', job.id).catch(() => null);
    if (kept) return { ...kept, kept: true };
    const file = await fetchRow(job.row, { signal, step });
    if (lostFor(signal)) throw Object.assign(new Error('some of it never came'), { status: 503 });
    const text = { name: file.name, blob: file };
    // (no room for it: then it is fetched again when it is needed again)
    if (this.byId.has(job.id)) await db.put('texts', text, job.id).catch(() => {});
    return text;
  }

  async fetchOne(run, job) {
    run.fetching.add(job);
    Object.assign(job, { state: 'fetch', p: 0, retry: 0, stop: new AbortController() });
    this.tell(job);
    const { signal } = job.stop;
    try {
      const text = await this.textOf(job, { signal, step: (p) => ((job.p = p), this.tell(job)) });
      if (this.run !== run || !this.byId.has(job.id)) return;
      if (!text.kept) run.net.clear();
      job.text = text;
      job.state = 'ready';
      run.ready.push(job);
    } catch (e) {
      if (this.run === run) this.trouble(run, job, e, true);
    } finally {
      run.fetching.delete(job);
      if (this.run === run) this.tell(job), this.pump();
    }
  }

  async setOne(run, setter, job) {
    run.setting.add(job);
    setter.held = true;
    const { choice } = this;
    Object.assign(job, { state: 'set', p: 0, stop: new AbortController() });
    this.tell(job);
    const { signal } = job.stop;
    const there = () => this.run === run && this.byId.has(job.id);
    try {
      const { text } = job;
      job.text = null;
      const bytes = await text.blob.arrayBuffer();
      const made = await setter.set({ key: job.id, file: { name: text.name, bytes }, choice }, { signal, step: (p) => ((job.p = p), this.tell(job)) });
      if (!there()) return;
      const pdf = new Blob([made.pdf], { type: 'application/pdf' });
      await this.putAway(job, pdf, made);
      if (!this.byId.has(job.id)) return db.drop('books', job.id).catch(() => {});
      Object.assign(job, { state: 'done', pages: made.pages, size: pdf.size, style: made.style, lang: made.about.lang, key: keyOf(choice), why: null, p: 1 });
      run.made++;
      run.type.clear();
      this.pause = 0;
      this.keep(job);
    } catch (e) {
      if (there()) this.trouble(run, job, e, false);
    } finally {
      setter.held = false;
      run.setting.delete(job);
      if (this.run === run) this.pump();
      this.tell(job);
    }
  }

  /** Into the folder, or into the browser until there is a ZIP of them. Names are given one after another. */
  putAway(job, pdf, made) {
    const act = async () => {
      const dir = this.zipped ? null : this.dir;
      if (!job.row.author) job.by = made.about.author || '';
      // (its list has the names of pages: “Walden (1854) Thoreau”)
      if (job.row.lib === 'wikisource') job.called = made.about.title || '';
      const others = new Set(this.jobs.filter((j) => j !== job && j.path).map((j) => j.path.toLowerCase()));
      try {
        // (set again: in its own file's place)
        const mine = job.path && job.author === this.byAuthor && (dir ? job.place === 'folder' && (await job.dir?.isSameEntry(dir)) : true) && !others.has(job.path.toLowerCase());
        const path = mine ? job.path : await pathFor(this.saidOf(job), this.byAuthor, async (p) => others.has(p.toLowerCase()) || (dir ? isThere(dir, p) : false));
        if (dir) {
          await write(dir, path, pdf);
          if (job.place === 'kept') db.drop('books', job.id).catch(() => {});
        } else await db.put('books', pdf, job.id);
        Object.assign(job, { path, place: dir ? 'folder' : 'kept', dir, author: this.byAuthor });
      } catch (e) {
        throw Object.assign(new Error(e.message), { name: e.name, status: e.name === 'QuotaExceededError' ? 'full' : dir ? 'folder' : 'full' });
      }
    };
    return (this.line = (this.line || Promise.resolve()).then(act, act));
  }

  trouble(run, job, e, fetching) {
    job.state = 'wait';
    if (e.name === 'AbortError') return;
    console.warn('batch', job.id, e);
    const { status } = e;
    // (nothing wrong with the book)
    if (status === 'folder' || status === 'full') return this.stopFor(status);
    const net = status === 'net' || (fetching && !status);
    // (three books in a row that nobody answered for: it isn't the books)
    const same = fetching ? run.net : run.type;
    if (net) same.add(job.id);
    if (net && (navigator.onLine === false || same.size >= 3)) {
      for (const j of this.jobs) if (same.has(j.id)) Object.assign(j, { state: 'wait', why: null, tries: 0, retry: 0 }), this.keep(j);
      return this.stopFor('net');
    }
    job.tries = (job.tries || 0) + 1;
    const why = net ? 'net' : status === 404 || status === 403 || status === 410 ? 'gone' : status === 'set' || status === 'crash' || !fetching ? 'set' : 'busy';
    const hopeless = why === 'gone' || (why === 'set' && status !== 'crash');
    if (!hopeless && job.tries < TRIES) {
      job.retry = Date.now() + 4000 * 4 ** (job.tries - 1);
      return;
    }
    Object.assign(job, { state: 'fail', why });
    this.keep(job);
  }
}
