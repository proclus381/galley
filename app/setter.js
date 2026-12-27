// A typesetter (Folio's, js/type/worker.js) at work in the background: one book at a time. A batch has several of them.
import { gone, sleep } from './clock.js';
import { unpack } from './pictures.js';

const REST = 40; // books, after which a new one takes over (typefaces and texts pile up)
const SILENT = 5 * 60e3; // ms without a word: it is lost in a book

export class Setter {
  constructor() {
    this.worker = null;
    this.made = 0;
    this.job = null;
  }

  /** { file: { name, bytes (handed over) }, key, choice, only } → { pdf, pages, front, rtl, style, about } */
  set(msg, { signal = null, step = () => {} } = {}) {
    if (this.job) throw new Error('one book at a time');
    if (signal && signal.aborted) return Promise.reject(gone());
    if (!this.worker) this.start();
    return new Promise((ok, no) => {
      const stop = () => this.end(gone());
      const job = (this.job = { id: ++this.made, heard: Date.now(), step, done: (e, x) => (signal && signal.removeEventListener('abort', stop), e ? no(e) : ok(x)) });
      if (signal) signal.addEventListener('abort', stop, { once: true });
      this.worker.postMessage({ id: job.id, only: 0, plain: true, ...msg }, msg.file ? [msg.file.bytes] : []);
      this.watch(job);
    });
  }

  start() {
    const worker = (this.worker = new Worker(new URL('../js/type/worker.js', import.meta.url), { type: 'module' }));
    worker.onmessage = async ({ data }) => {
      if (this.worker !== worker) return;
      const { job } = this;
      if (job) job.heard = Date.now();
      if (data.picture) {
        const got = await unpack(data.bytes, data.type).catch(() => null);
        if (job) job.heard = Date.now();
        if (this.worker === worker) worker.postMessage({ pictured: data.picture, got });
        return;
      }
      if (!job || data.id !== job.id) return;
      if (data.step != null) return job.step(data.step);
      this.job = null;
      if (this.made >= REST) this.quit();
      // (a typeface that couldn't be fetched, as each browser puts it: not the book's fault)
      if (data.failed) job.done(Object.assign(new Error(data.failed), { status: /failed to fetch|networkerror|load failed|is missing$/i.test(data.failed) ? 'net' : 'set' }));
      else job.done(null, data.done);
    };
    worker.onerror = (e) => this.worker === worker && this.end(Object.assign(new Error(e.message || 'the typesetter stopped'), { status: 'crash' }));
  }

  async watch(job) {
    while (this.job === job) {
      await sleep(20e3);
      if (this.job === job && Date.now() - job.heard > SILENT) this.end(Object.assign(new Error('it took too long'), { status: 'set' }));
    }
  }

  /** What it is doing isn't wanted any more, or can't be done. */
  end(err) {
    const { job } = this;
    this.job = null;
    this.quit();
    if (job) job.done(err);
  }

  quit() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.made = 0;
  }
}
