// Where the books go: into a folder of yours (browsers that can write into one), or into a ZIP.
import { zip } from '../js/zip.js';

export const CAN_PICK = 'showDirectoryPicker' in window;
const PART = 1.5e9; // bytes: a larger ZIP comes in parts

const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;
const enc = new TextEncoder();
/** A name every system takes: no signs that mean something to one of them, not too long for any. */
export function clean(s, most = 150) {
  let t = String(s || '').normalize('NFC').replace(/\s*:\s+/g, ' – ').replace(/["“”„]/g, "'").replace(/[\\/:*?<>|\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim();
  while (enc.encode(t).length > most) t = t.includes(' ') ? t.slice(0, t.lastIndexOf(' ')) : [...t].slice(0, -4).join('');
  t = t.replace(/^[.\s]+|[.\s,;(–-]+$/g, '');
  return RESERVED.test(t) ? `${t}_` : t;
}

/**
 * The path of a book's file, as no other in the batch has it: "Plato – Republic.pdf" or "Plato/Republic.pdf". If two are alike,
 * the translator or the library tells them apart, then a number. taken(path) → is there one already?
 */
export async function pathFor({ title, author, more, lib }, byAuthor, taken) {
  const t = clean(title) || 'Untitled';
  const a = clean(author, 60);
  const path = (x) => (byAuthor ? `${a || 'Unknown author'}/${x}.pdf` : `${a ? `${a} – ` : ''}${x}.pdf`);
  const names = [t, ...(more ? [`${t} (${clean(more, 50)})`] : []), `${t} (${lib})`];
  for (const n of names) if (!(await taken(path(n)))) return path(n);
  for (let k = 2; ; k++) if (!(await taken(path(`${t} (${k})`)))) return path(`${t} (${k})`);
}

// ------------------------------------------------------------------ a folder
export const pickFolder = () => window.showDirectoryPicker({ id: 'galley', mode: 'readwrite', startIn: 'documents' });
/** May it be written in? ask: only in answer to a tap. */
export async function mayWrite(dir, ask = false) {
  const how = { mode: 'readwrite' };
  if (!dir.queryPermission || (await dir.queryPermission(how)) === 'granted') return true;
  return ask && (await dir.requestPermission(how)) === 'granted';
}
async function fileAt(dir, path, create) {
  const parts = path.split('/');
  const name = parts.pop();
  let d = dir;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d.getFileHandle(name, { create });
}
export const isThere = (dir, path) => fileAt(dir, path, false).then(() => true, (e) => e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError' ? Promise.reject(e) : e.name === 'TypeMismatchError');
export async function write(dir, path, blob) {
  const to = await (await fileAt(dir, path, true)).createWritable();
  try {
    await to.write(blob);
    await to.close();
  } catch (e) {
    await to.abort().catch(() => {});
    throw e;
  }
}
export const readBack = async (dir, path) => (await fileAt(dir, path, false)).getFile();

// ------------------------------------------------------------------ a ZIP
/** [{ name, size, blob: async () => Blob }] → hands them over, in as many ZIPs as it takes. */
export async function saveZip(files, step = () => {}) {
  const parts = [[]];
  let size = 0;
  for (const f of files) {
    if (size && size + f.size > PART) parts.push([]), (size = 0);
    parts[parts.length - 1].push(f);
    size += f.size;
  }
  const d = new Date();
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
  let k = 0;
  for (let i = 0; i < parts.length; i++) {
    const list = [];
    for (const f of parts[i]) list.push({ name: f.name, blob: await f.blob() });
    const out = await zip(list, () => step(k++ / files.length));
    handOver(out, `Galley ${day}${parts.length > 1 ? ` (${i + 1} of ${parts.length})` : ''}.zip`);
  }
}
export function handOver(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10 * 60e3);
}
