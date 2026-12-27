// The libraries, as they are called, and where a book of theirs can be looked at.
import { LIBRARIES } from '../js/catalogue.js';

// (the Internet Archive's scans are pictures of pages: there is nothing in them to set)
export const LIBS = LIBRARIES.filter((l) => l.key !== 'archive');
export const libName = (key) => LIBS.find((l) => l.key === key)?.name || key;
// one person pays for it: books one by one, not all of it at a tap
export const ONE_BY_ONE = new Set(['idealism']);

const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
const OWN = { grc: 'Ancient Greek', el: 'Greek', mul: 'Several languages', enm: 'Middle English', ang: 'Old English', cop: 'Coptic', gla: 'Gaelic', oji: 'Ojibwe', rmq: 'Caló', myn: 'Mayan', nah: 'Nahuatl', iu: 'Inuktitut', nap: 'Neapolitan', arp: 'Arapaho', fur: 'Friulian' };
export const tongue = (l) => OWN[l] || (l && names.of(l)) || l || '';

const enc = encodeURIComponent;
export function pageOf({ lib, key, lang }) {
  switch (lib) {
    case 'gutenberg':
      return `https://www.gutenberg.org/ebooks/${key.split(' ', 1)[0]}`;
    case 'standard':
      return `https://standardebooks.org/ebooks/${key.split('@')[0].split('_').map(enc).join('/')}`;
    case 'wikisource':
      return `https://${lang}.wikisource.org/wiki/${enc(key.slice(key.indexOf(':') + 1).replace(/ /g, '_'))}`;
    case 'perseus':
      return `https://scaife.perseus.org/library/urn:cts:${key[0] === 'l' ? 'latinLit' : 'greekLit'}:${key.split('/').pop()}/`;
    case 'eulogikon':
      return `https://github.com/eulogikon/ancient-greek-texts/blob/main/grc/${enc(key)}.grc.txt`;
    case 'idealism':
      return `https://${key.split(' ', 1)[0]}.idealismedition.com/`;
    default:
      return '';
  }
}
