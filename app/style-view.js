// How the batch is set: a sheet with proofs of its own books, the styles beside them, and the few things there are to change.
import { CURIOS, lookFor, START, STEPS, STYLES, TYPES } from '../js/type/styles.js';
import { ICON } from '../js/icons.js';
import { $, choose, esc, fill, slider } from '../js/ui-common.js';

const NAMES = {
  '': 'Best for each',
  novel: 'Novel',
  essay: 'Essay',
  modern: 'Modern',
  classic: 'Classic',
  critical: 'Critical',
  antique: 'Antique',
  press: 'Fine press',
  roll: 'Papyrus roll',
  eadui: 'English scribe',
  gutenberg: 'Gutenberg',
  alcala: 'Alcalá',
  oxford: 'Oxford',
  fraktur: 'Fraktur',
  kurrent: 'Kurrent letter',
  neue: 'New Typography',
  typescript: 'Typescript',
  song: 'Song print',
  sutra: 'Gold on indigo',
  shanghai: 'Shanghai',
};
const FACES = ['garamond', 'source', 'basker', 'termes', 'modern', 'fell', 'noto', 'inter', 'jost', 'courier']; // (as in assets/ui/faces.webp)
const SWITCHES = [
  ['even', 'Even right edge'],
  ['spaced', 'Space between paragraphs'],
  ['endnotes', 'Notes at the end'],
  ['head', 'Title on every page'],
  ['hyphens', 'Divide words'],
];
const tidy = (c) => Object.fromEntries(Object.entries(c).filter(([k, v]) => v !== undefined && v !== '' && v !== START[k] && !(k === 'easy' && !v)));
export const nameOf = (choice) => NAMES[choice.style || ''] || NAMES[''];
/** What a style wants to know of a text, as far as the catalogue tells. */
const storyOf = ({ lang }) => ({ lang, greek: /^(?:grc|el)$/.test(lang) ? 1 : 0, han: /^zh/.test(lang) });

export class StyleView {
  constructor(batch) {
    this.batch = batch;
    this.at = null; // the book the proofs are of
    this.turn = 0;
    const box = (this.box = $('style'));
    box.addEventListener('close', () => {
      this.turn++;
      this.proof?.done();
    });
    box.addEventListener('click', (e) => {
      if (e.target === box) return box.close();
      const b = e.target.closest('button');
      if (!b) return;
      const { style, face, k, go } = b.dataset;
      const { choice } = batch;
      if (go === 'close') box.close();
      else if (go) this.step(go === 'next' ? 1 : -1);
      // (another style comes with its own face and manners; how large you like it, stays)
      else if (style !== undefined) this.change({ style, type: undefined, easy: undefined, even: undefined, spaced: undefined, endnotes: undefined, head: undefined, hyphens: undefined });
      else if (face) this.change({ type: choice.type === face ? undefined : face });
      else if (k) this.change({ [k]: b.getAttribute('aria-checked') !== 'true' });
      else if (b.id === 'own') this.change({ size: undefined, lead: undefined, wide: undefined, type: undefined, easy: undefined, even: undefined, spaced: undefined, endnotes: undefined, head: undefined, hyphens: undefined });
    });
    box.addEventListener('keydown', (e) => {
      if (e.target.closest('input')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') this.step(e.key === 'ArrowRight' ? 1 : -1);
    });
    $('how').addEventListener('click', () => this.open());
  }

  async open() {
    const { jobs } = this.batch;
    if (!jobs.length) return;
    this.proof ??= await import('./proof.js');
    if (!jobs.some((j) => j.id === this.at)) this.at = jobs[0].id;
    const stories = [...new Set(jobs.map((j) => j.row.lang))].map((lang) => storyOf({ lang }));
    const some = (all) => Object.keys(all).filter((k) => !all[k].hidden && (!all[k].suits || stories.some((s) => all[k].suits(s))));
    const pic = (id) => `<button type="button" role="radio" data-style="${id}" aria-checked="false"><span class="pg"></span><small>${esc(NAMES[id])}</small></button>`;
    const curios = some(CURIOS);
    const steps = [
      ['size', 'Size', 'small', 'large'],
      ['lead', 'Space between lines', 'tight', 'airy'],
      ['wide', 'Margins', 'narrow', 'broad'],
    ];
    const { choice } = this.batch;
    $('controls').innerHTML = `
      <div class="styles" role="radiogroup" aria-label="Style">${['', ...some(STYLES)].map(pic).join('')}</div>
      <section id="steps">${steps.map(([k, name, from, to]) => slider({ k, min: 0, max: STEPS[k] - 1, step: 1, value: choice[k] ?? START[k], name, from, to })).join('')}</section>
      <details id="faces"><summary>${ICON.right}<span>Typeface</span></summary><div class="faces" role="radiogroup" aria-label="Typeface">${FACES.map((k, i) => `<button type="button" role="radio" data-face="${k}" aria-checked="false"><i style="--at:${((i / (FACES.length - 1)) * 100).toFixed(2)}%"></i><small>${esc(TYPES[k].name)}</small></button>`).join('')}</div></details>
      <details id="switches"><summary>${ICON.right}<span>Details</span></summary>${SWITCHES.map(([k, name]) => `<div class="line"><span>${name}</span><button type="button" class="switch" role="switch" data-k="${k}" aria-label="${name}"></button></div>`).join('')}</details>
      ${curios.length ? `<details id="curios"${CURIOS[choice.style] ? ' open' : ''}><summary>${ICON.right}<span>Curiosities</span></summary><div class="styles" role="radiogroup" aria-label="Curiosities">${curios.map(pic).join('')}</div><div class="line" id="easy"><span>Easier to read</span><button type="button" class="switch" role="switch" data-k="easy" aria-label="Easier to read"></button></div></details>` : ''}`;
    for (const f of $('steps').querySelectorAll('input')) {
      f.addEventListener('input', () => fill(f));
      f.addEventListener('change', () => this.change({ [f.dataset.k]: +f.value }));
    }
    for (const d of $('controls').querySelectorAll('details')) d.addEventListener('toggle', () => d.open && d.id === 'curios' && this.draw());
    this.sync();
    this.box.showModal();
    this.draw();
  }

  change(patch) {
    this.batch.setChoice(tidy({ ...this.batch.choice, ...patch }));
    this.sync();
    this.draw();
  }
  step(by) {
    const { jobs } = this.batch;
    if (jobs.length < 2) return;
    const i = jobs.findIndex((j) => j.id === this.at);
    this.at = jobs[(i + by + jobs.length) % jobs.length].id;
    this.sync();
    this.draw();
  }
  job() {
    return this.batch.byId.get(this.at) || this.batch.jobs[0];
  }

  sync() {
    const { choice, jobs } = this.batch;
    const job = this.job();
    const box = $('controls');
    choose(box, 'style', choice.style || '');
    choose(box, 'face', choice.type || '');
    const look = lookFor(choice, storyOf(job.row));
    const old = !!CURIOS[choice.style];
    $('faces').hidden = $('switches').hidden = old;
    for (const f of $('steps').querySelectorAll('input')) (f.value = choice[f.dataset.k] ?? START[f.dataset.k]), fill(f);
    const now = { even: look.justify, spaced: !!look.apart, endnotes: look.notes === 'end', head: look.head !== 'folio' && look.head !== 'none', hyphens: look.hyphens };
    for (const [k] of SWITCHES) box.querySelector(`[data-k="${k}"]`).setAttribute('aria-checked', String(!!now[k]));
    if ($('easy')) {
      $('easy').hidden = !old || !CURIOS[choice.style].easy;
      $('easy').lastElementChild.setAttribute('aria-checked', String(!!choice.easy));
    }
    $('own').hidden = !Object.keys(choice).some((k) => k !== 'style');
    $('which').querySelector('b').textContent = job.row.title;
    $('which').querySelector('small').textContent = '';
    for (const b of $('which').querySelectorAll('button')) b.hidden = jobs.length < 2;
  }

  /** The proofs, large, then the small ones of the styles. */
  async draw() {
    const turn = ++this.turn;
    const wanted = () => this.turn === turn && this.box.open;
    const job = this.job();
    const { choice } = this.batch;
    const stop = new AbortController();
    const text = () => (this.texts?.id === job.id ? this.texts.got : (this.texts = { id: job.id, got: this.batch.textOf(job, { signal: stop.signal }) }).got);
    const pages = $('pages');
    pages.setAttribute('aria-busy', 'true');
    // (none of the last book's)
    if (pages.dataset.of !== job.id) pages.replaceChildren(...[0, 1, 2].map(() => Object.assign(document.createElement('div'), { className: 'pg' })));
    pages.dataset.of = job.id;
    try {
      const got = await this.proof.proof({ id: job.id, text, choice, many: 3, wide: 340, wanted });
      if (!got || !wanted()) return;
      pages.dataset.rtl = !!got.rtl;
      pages.style.setProperty('--shape', got.shape);
      pages.replaceChildren(...got.pages.map((c) => {
        const el = document.createElement('div');
        el.className = 'pg';
        el.append(c);
        return el;
      }));
      $('which').querySelector('small').textContent = NAMES[got.style];
    } catch (e) {
      this.texts = null;
      if (!wanted()) return;
      console.warn('proof', job.id, e);
      pages.innerHTML = `<p class="none">${e.status === 404 ? 'Not to be had' : e.status === 'set' ? 'Cannot be read' : 'No connection'}</p>`;
      return;
    } finally {
      if (this.turn === turn) pages.removeAttribute('aria-busy');
    }
    const { size, lead, wide } = choice;
    for (const b of $('controls').querySelectorAll('details[open] [data-style], .styles:first-child [data-style]')) {
      const { style } = b.dataset;
      const its = style === (choice.style || '') ? choice : tidy({ style, size, lead, wide });
      const got = await this.proof.proof({ id: job.id, text, choice: its, many: 1, wide: 96, wanted }).catch(() => null);
      if (!wanted()) return;
      if (!got) continue;
      const pg = b.querySelector('.pg');
      pg.style.setProperty('--shape', got.shape);
      const c = got.pages[0];
      // (one canvas can only be in one place)
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      copy.getContext('2d').drawImage(c, 0, 0);
      pg.replaceChildren(copy);
    }
  }
}
