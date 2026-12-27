// A picture as the typesetter's PDF takes it: { w, h, comps, jpeg } or { w, h, grey | rgb }. Unpacked in a worker of its own; a drawing
// (SVG) can only be drawn by the page. (Folio's textbook.js does the same for one book; `decode()` is not used here, since in a hidden
// tab it may never answer.)
const LARGE = 1900; // px: as large as a picture on a page needs to be
const DRAWN = 1400;

/** From a canvas: drawings and signs stay sharp, photographs become a JPEG. */
async function read(c, x) {
  const { width: w, height: h } = c;
  const px = x.getImageData(0, 0, w, h).data;
  let grey = true;
  const seen = new Set();
  for (let i = 0; i < px.length; i += 4) {
    if (grey && Math.abs(px[i] - px[i + 1]) + Math.abs(px[i + 1] - px[i + 2]) > 12) grey = false;
    if (seen.size < 400 && i % 28 === 0) seen.add((px[i] >> 2) | ((px[i + 1] >> 2) << 6) | ((px[i + 2] >> 2) << 12));
  }
  if (seen.size >= 400 && !grey) {
    const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }) : await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    return { w, h, comps: 3, jpeg: new Uint8Array(await blob.arrayBuffer()) };
  }
  const n = grey ? 1 : 3;
  const out = new Uint8Array(w * h * n);
  for (let i = 0, o = 0; i < px.length; i += 4) for (let k = 0; k < n; k++) out[o++] = px[i + k];
  return grey ? { w, h, grey: out } : { w, h, rgb: out };
}

function draw(im, w0, h0, drawing, make) {
  const k = drawing ? DRAWN / Math.max(w0, h0) : Math.min(1, LARGE / Math.max(w0, h0)); // (a drawing has no size of its own)
  const c = make(Math.max(1, Math.round(w0 * k)), Math.max(1, Math.round(h0 * k)));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, 0, 0, c.width, c.height);
  return read(c, x);
}

const IN_WORKER = typeof document === 'undefined';
if (IN_WORKER)
  self.onmessage = async ({ data: { id, bytes, type } }) => {
    let got = null;
    try {
      const im = await createImageBitmap(new Blob([bytes], { type }));
      got = await draw(im, im.width, im.height, false, (w, h) => new OffscreenCanvas(w, h));
      im.close();
    } catch {}
    self.postMessage({ id, got }, got ? [(got.jpeg || got.grey || got.rgb).buffer] : []);
  };

let worker = null;
let count = 0;
const waiting = new Map();
export async function unpack(bytes, type) {
  if (!/svg/.test(type || '')) {
    if (!worker) {
      worker = new Worker(import.meta.url, { type: 'module' });
      worker.onmessage = ({ data }) => (waiting.get(data.id)(data.got), waiting.delete(data.id));
      worker.onerror = () => {
        for (const done of waiting.values()) done(null);
        waiting.clear();
        worker = null;
      };
    }
    const id = ++count;
    const got = await new Promise((done) => (waiting.set(id, done), worker.postMessage({ id, bytes, type: type || 'image/jpeg' })));
    if (got) return got;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: type || 'image/jpeg' }));
  try {
    const im = new Image();
    await new Promise((ok, no) => ((im.onload = ok), (im.onerror = no), (im.src = url)));
    const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    return await draw(im, im.naturalWidth || 800, im.naturalHeight || 600, /svg/.test(type), make);
  } finally {
    URL.revokeObjectURL(url);
  }
}
