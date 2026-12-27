// The batch's side of the page. Every book has a small page beside it that fills with lines as it is set.
import { ICON } from '../js/icons.js';
import { $, esc } from '../js/ui-common.js';
import { REASONS } from './batch.js';
import { libName, tongue } from './libraries.js';
import { CAN_PICK, handOver, saveZip } from './save.js';

const num = (n) => n.toLocaleString('en');
const books = (n) => `${num(n)} ${n === 1 ? 'book' : 'books'}`;
const mb = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const FOLIO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.2v7M12 17.4v.1"/><circle cx="12" cy="12" r="8.6"/></svg>';

export class BatchView {
  constructor(batch, say) {
    this.batch = batch;
    this.say = say;
    this.list = $('jobs');
    this.els = new Map();
    this.dirty = new Set();
    this.same = new Map(); // how many of the batch have a title
    this.zipping = null;
    this.list.addEventListener('click', (e) => this.tap(e));
    $('go').addEventListener('click', () => this.go());
    $('clear').addEventListener('click', () => this.sure());
    $('bar').addEventListener('click', () => document.body.toggleAttribute('data-open'));
    $('note').addEventListener('click', (e) => {
      const { again, save } = e.target.closest('button')?.dataset || {};
      if (again) this.start(() => this.batch.again(again));
      if (save) this.save();
    });
    $('to').addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.id === 'by-author') return batch.setByAuthor(!batch.byAuthor);
      if (b.dataset.to === 'zip') return batch.setZipped(true);
      // (a second tap: another folder)
      if (batch.zipped && batch.dir) return batch.setZipped(false);
      await batch.chooseFolder().catch((err) => err.name !== 'AbortError' && say(REASONS.folder));
    });
  }

  /** job: only this one is different; null: all of them may be. */
  show(job) {
    if (job) this.dirty.add(job);
    else this.whole = true;
    // (a tab nobody looks at draws nothing: its title still says how far it is)
    if (!job || job.state === 'done' || job.state === 'fail') this.title();
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      if (this.whole) this.all();
      else for (const j of this.dirty) this.one(j);
      this.whole = false;
      this.dirty.clear();
      this.foot();
    });
  }
  title() {
    const c = this.batch.count();
    document.title = this.batch.run ? `${c.done + c.fail}/${c.all} · Galley` : 'Galley';
  }

  all() {
    const { jobs } = this.batch;
    const here = new Set(jobs.map((j) => j.id));
    for (const [id, el] of this.els) if (!here.has(id)) el.remove(), this.els.delete(id);
    const fresh = document.createDocumentFragment();
    this.same = new Map();
    for (const { row } of jobs) this.same.set(row.title, (this.same.get(row.title) || 0) + 1);
    for (const j of jobs) {
      if (!this.els.has(j.id)) {
        const el = document.createElement('li');
        el.dataset.id = j.id;
        el.innerHTML = `<button type="button" class="book"><i class="pg"></i><span class="w"><b>${esc(j.row.title)}</b><small></small></span></button><button type="button" class="ib act"></button>`;
        this.els.set(j.id, el);
        fresh.append(el);
      }
      this.one(j);
    }
    this.list.append(fresh);
  }

  one(job) {
    const el = this.els.get(job.id);
    if (!el || !this.batch.byId.has(job.id)) return;
    const [book, act] = el.children;
    const { row } = job;
    // (three times “Crito”: whose, in what language, and from where)
    const about = [row.author || job.by, tongue(row.lang), this.same.get(row.title) > 1 && libName(row.lib)].filter(Boolean).join(' · ');
    const said = {
      wait: job.retry > Date.now() ? 'Again in a moment' : about,
      fetch: 'Downloading',
      ready: 'Downloaded',
      set: 'Typesetting',
      done: `${num(job.pages || 0)} pages · ${about}`,
      fail: REASONS[job.why] || REASONS.set,
    }[job.state];
    if (el.dataset.state !== job.state) {
      el.dataset.state = job.state;
      const [icon, name] = job.state === 'fail' ? ['reset', 'Try again'] : ['close', 'Take it out'];
      act.innerHTML = ICON[icon];
      act.title = name;
      act.setAttribute('aria-label', `${name}: ${job.row.title}`);
      book.disabled = job.state !== 'done';
      book.setAttribute('aria-label', `${job.state === 'done' ? 'Open ' : ''}${job.row.title}`);
    }
    const small = book.querySelector('small');
    if (small.textContent !== (said || '')) small.textContent = said || '';
    book.title = `${row.title}\n${[row.author || job.by, row.more, tongue(row.lang), libName(row.lib)].filter(Boolean).join(' · ')}`;
    // (fetched: the sheet is there; set: it fills with lines)
    el.style.setProperty('--p', job.state === 'done' ? 1 : job.state === 'set' ? Math.max(0.04, job.p || 0).toFixed(2) : 0);
    el.style.setProperty('--f', job.state === 'fetch' ? (job.p || 0).toFixed(2) : job.state === 'wait' ? 0 : 1);
  }

  foot() {
    const { batch } = this;
    const c = batch.count();
    const { run, halt } = batch;
    document.body.toggleAttribute('data-some', !!c.all);
    document.body.toggleAttribute('data-running', !!run);
    $('n').textContent = c.all ? books(c.all) : 'No books yet';
    $('clear').hidden = !c.all;
    $('how').hidden = !c.all;
    // where to
    $('to').hidden = !c.all;
    const [zip, folder] = $('to').querySelectorAll('[data-to]');
    zip.parentElement.hidden = !CAN_PICK;
    zip.setAttribute('aria-checked', String(batch.zipped));
    folder.setAttribute('aria-checked', String(!batch.zipped));
    folder.querySelector('span').textContent = batch.dir ? batch.dir.name : batch.zipped ? 'Folder' : 'Choose a folder';
    $('by-author').setAttribute('aria-checked', String(batch.byAuthor));
    for (const b of $('to').querySelectorAll('button')) b.disabled = !!run;
    // what there is to say
    const say = [];
    // (one large book mustn't keep the others back)
    if (run && c.kept && c.kept < c.all && this.zipping == null) say.push(`<span>${num(c.kept)} ready</span><button type="button" data-save="1">Save as ZIP</button>`);
    if (halt) say.push(`<span class="bad">${FOLIO}${REASONS[halt]}</span>`);
    if (!run && c.fail) say.push(`<span>${num(c.fail)} didn’t work</span><button type="button" data-again="fail">Try again</button>`);
    if (!run && c.stale) say.push(`<span>${num(c.stale)} in another style</span><button type="button" data-again="stale">Set again</button>`);
    if (!say.length && c.done && !c.wait && !run) say.push(`<span>${num(c.pages)} pages${c.kept < c.done && batch.dir ? ` in ${esc(batch.dir.name)}` : ''}</span>`);
    const note = say.map((s) => `<p>${s}</p>`).join('');
    if (this.noted !== note) $('note').innerHTML = this.noted = note;
    // the one thing to do next
    const go = $('go');
    let text = '';
    let p = 0;
    if (this.zipping != null) (text = 'Packing'), (p = this.zipping);
    else if (run) {
      const left = c.all - c.done - c.fail;
      const each = run.made > 1 ? (Date.now() - run.from) / run.made : 0;
      const min = Math.ceil((left * each) / 60e3);
      text = `${num(c.done + c.fail)} of ${num(c.all)}${each ? ` · ${min < 60 ? `${min} min` : `${Math.round(min / 60)} h`}` : ''}`;
      p = (c.done + c.fail) / c.all;
    } else if (c.wait) text = halt ? 'Go on' : `Make ${num(c.wait)} ${c.wait === 1 ? 'PDF' : 'PDFs'}`;
    else if (c.kept) text = `Save ZIP · ${mb(c.size)}`;
    go.hidden = !text;
    go.disabled = this.zipping != null;
    go.style.setProperty('--p', p.toFixed(4));
    go.toggleAttribute('data-going', !!run || this.zipping != null);
    const inner = `<span>${text}</span>${run ? `<i>${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6.5h2.6v11H8zM13.4 6.5H16v11h-2.6z" fill="currentColor"/></svg>'}</i>` : ''}`;
    if (this.going !== inner) go.innerHTML = this.going = inner;
    go.setAttribute('aria-label', run ? `Stop (${text})` : text);
  }

  async start(act) {
    try {
      await act();
    } catch (e) {
      if (e.name !== 'AbortError') console.error(e), this.say(REASONS.folder);
    }
  }

  async go() {
    const { batch } = this;
    if (batch.run) return batch.stop();
    const c = batch.count();
    if (c.wait) return this.start(() => batch.start());
    if (c.kept) this.save();
  }

  async save() {
    const { batch } = this;
    if (this.zipping != null) return;
    this.zipping = 0;
    this.foot();
    try {
      const files = batch.jobs.filter((j) => j.state === 'done' && j.place === 'kept').map((j) => ({ name: j.path, size: j.size, blob: () => batch.bookOf(j) }));
      await saveZip(files, (p) => ((this.zipping = p), this.foot()));
    } catch (e) {
      console.error(e);
      this.say(REASONS.full);
    }
    this.zipping = null;
    this.foot();
  }

  async tap(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const job = this.batch.byId.get(b.parentElement.dataset.id);
    if (!job) return;
    if (b.classList.contains('act')) return job.state === 'fail' ? this.start(() => this.batch.retry(job)) : this.batch.remove(job.id);
    if (job.state !== 'done') return;
    // (the window has to be opened in answer to the tap, before there is anything to show in it)
    const win = window.open('', '_blank');
    const pdf = await this.batch.bookOf(job).catch(() => null);
    if (!pdf) {
      if (win) win.close();
      return this.say('The file isn’t there any more');
    }
    if (win) win.location = URL.createObjectURL(pdf);
    else handOver(pdf, job.path.split('/').pop());
  }

  /** Emptying it: asked once more, in the same place. */
  sure() {
    const b = $('clear');
    if (b.dataset.sure) {
      delete b.dataset.sure;
      this.batch.clear();
    } else {
      b.dataset.sure = '1';
      setTimeout(() => {
        delete b.dataset.sure;
        this.unsure();
      }, 3500);
    }
    this.unsure();
  }
  unsure() {
    const b = $('clear');
    b.innerHTML = b.dataset.sure ? '<span>Empty it?</span>' : ICON.trash;
  }
}
