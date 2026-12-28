// ids.mjs: stable note ids. An id comes from the title once, is unique per install, is never reused
// (archived ids count as taken), and survives a rename. Node 20+, standard library only.
import { hidePrivate, parseNote, setField } from './notes.mjs';
import { ID_RX } from './schema.mjs';

export const ID_MAX = 60;
export const isValidId = (id) => typeof id === 'string' && id.length <= ID_MAX && ID_RX.test(id);

// ASCII, lowercase, hyphens, at most `max` characters (the desktop plugin's slug).
export function slug(s, max = ID_MAX) {
  const out = String(s || '').normalize('NFKD').replace(/[\u0300-\u036F]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
  return out || 'note';
}

// `taken` = every id the install has ever used, archived ones included. A clash gets -2, -3, ...
// (the base is shortened so the result stays within ID_MAX).
export function uniqueId(base, taken = new Set()) {
  if (!isValidId(base)) throw new Error(`not a valid id: '${base}'`);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const sfx = `-${n}`;
    const id = `${base.slice(0, ID_MAX - sfx.length).replace(/-+$/, '')}${sfx}`;
    if (!taken.has(id)) return id;
  }
}

// A title's <private> words stay out of the id: it is the file name, and shown everywhere.
export const idFromTitle = (title, taken = new Set()) => uniqueId(slug(hidePrivate(title, ' ')), taken);

const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String);

// Renames a note: the id stays, the new title is set, and the old title joins aliases (once).
export function renameNote(text, newTitle) {
  const { fm } = parseNote(text);
  if (!isValidId(String(fm.id ?? ''))) throw new Error('rename needs a note with a valid id (the id never changes)');
  const title = String(newTitle ?? '').trim();
  if (!title) throw new Error('the new title is empty');
  const old = String(fm.title ?? '').trim();
  if (old === title) return text;
  let out = setField(text, 'title', title);
  const aliases = asList(fm.aliases);
  if (old && !aliases.some((a) => a.toLowerCase() === old.toLowerCase())) out = setField(out, 'aliases', [...aliases, old]);
  return out;
}
