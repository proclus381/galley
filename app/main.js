// Galley: texts from free libraries, set as books, as many as you like at a time.
import './net.js'; // (first: everything below asks through it)
import { ICON } from '../js/icons.js';
import { $ } from '../js/ui-common.js';
import { Batch } from './batch.js';
import { BatchView } from './batch-view.js';
import { CatalogueView } from './catalogue-view.js';
import { nameOf, StyleView } from './style-view.js';

for (const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin', ICON[el.dataset.icon]);

let hush = 0;
function say(text) {
  const t = $('toast');
  t.textContent = text;
  t.dataset.on = '';
  clearTimeout(hush);
  hush = setTimeout(() => delete t.dataset.on, 4200);
}

let view = null;
let cat = null;
const batch = new Batch((job) => {
  view?.show(job);
  if (job) return;
  cat?.marks();
  $('how').querySelector('span').textContent = nameOf(batch.choice);
});
view = new BatchView(batch, say);
cat = new CatalogueView(batch);
cat.say = say;
new StyleView(batch);
view.show(null);
batch.load().catch((e) => {
  // (a private window without storage: it works, only nothing is remembered)
  console.warn('storage', e);
});

if ('serviceWorker' in navigator && !/[?&]dev\b/.test(location.search)) navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('sw', e));
window.galley = { batch, view, cat }; // (for the tests)
