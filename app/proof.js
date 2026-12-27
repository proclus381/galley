// Proofs: the first pages of a book of the batch, as a style sets them. By a typesetter of its own, so that a running batch isn't kept.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import { Setter } from './setter.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const setter = new Setter();
let line = Promise.resolve();
const seen = new Map(); // what was drawn lately

/**
 * { pages: [canvas] (as they are read), shape, rtl, style }. text: async () => { name, blob }; many: pages; wide: CSS pixels of one;
 * wanted: () => is it still? (else null)
 */
export function proof({ id, text, choice, many, wide, wanted }) {
  const w = Math.round(wide * Math.min(3, window.devicePixelRatio || 1));
  const key = JSON.stringify([id, many, w, Object.entries(choice).sort()]);
  if (seen.has(key)) return Promise.resolve(seen.get(key));
  const act = async () => {
    if (!wanted()) return null;
    const { name, blob } = await text();
    if (!wanted()) return null;
    const made = await setter.set({ key: id, file: { name, bytes: await blob.arrayBuffer() }, choice, only: many });
    if (!wanted()) return null;
    const doc = await pdfjs.getDocument({ data: made.pdf, isEvalSupported: false }).promise;
    try {
      const pages = [];
      let shape = 0.65;
      for (let i = 1; i <= Math.min(many, doc.numPages); i++) {
        const page = await doc.getPage(i);
        const { width, height } = page.getViewport({ scale: 1 });
        shape = width / height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = Math.round(w / shape);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: page.getViewport({ scale: w / width }) }).promise;
        pages.push(canvas);
      }
      const got = { pages, shape: shape.toFixed(4), rtl: made.rtl, style: made.style };
      seen.set(key, got);
      if (seen.size > 80) seen.delete(seen.keys().next().value);
      return got;
    } finally {
      doc.destroy();
    }
  };
  const mine = line.then(act);
  line = mine.catch(() => {});
  return mine;
}
/** Nobody looks at proofs any more. */
export const done = () => (line = line.then(() => setter.quit()));
