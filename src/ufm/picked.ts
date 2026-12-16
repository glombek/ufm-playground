/**
 * Picked items (content, media, member and element pickers), as the playground gives them to UFM.
 *
 * In Umbraco, a picker's value holds the picked items' keys, and `umbContentName` and friends look
 * their names up with the Management API. There's no server here, so the playground's placeholder
 * names are swapped for made-up keys, shaped like the real picker's value, and the names are kept
 * here, out of the values templates see, for the stand-in components to look up. That way
 * `${ page[0] }` renders what it would in Umbraco (not a name), and `{umbContentName: page}` still
 * renders the names.
 */

/** The components which show picked items' names. */
export type PickerComponent = 'umbContentName' | 'umbMemberName' | 'umbElementName';
export const PICKER_COMPONENTS: ReadonlyArray<string> = ['umbContentName', 'umbMemberName', 'umbElementName'];

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UDI = /^umb:\/\/[\w-]+\/([0-9a-f]{32}|[0-9a-f-]{36})$/i;

/** Names by made-up key. A name always gets the same key, so this only ever holds one entry per name. */
const names = new Map<string, string>();

/** A key or UDI, i.e. something Umbraco would look a name up for. */
export function isKey(value: string) {
  return KEY.test(value) || UDI.test(value);
}

/** A made-up key for a placeholder name, shaped like a real one. The same name always gets the same key. */
export function keyForName(name: string) {
  const hex = [hash(name, 1), hash(name, 2), hash(name, 3), hash(name, 4)].map((h) => h.toString(16).padStart(8, '0')).join('');
  // A version 4 GUID, so Umbraco's own key validation accepts it
  const key = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  names.set(key, name);
  return key;
}

/** The placeholder name a made-up key (or UDI) stands for, if it's one of ours. */
export function nameForKey(key: string) {
  const udi = UDI.exec(key);
  const guid = udi ? udi[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : key;
  return names.get(guid.toLowerCase());
}

/**
 * Turns placeholder names (a name, or an array of them) into the value the picker for `component`
 * would hold, with made-up keys. Anything else (e.g. real keys, or objects) is left as it is.
 *
 * - `umbMemberName`: a member picker, which holds a comma-separated string of keys.
 * - `umbElementName`: an element picker, which holds an array of keys.
 * - Otherwise: a multinode treepicker, which holds an array of `{ type, unique }`.
 */
export function toPickedValue(value: unknown, component?: PickerComponent): unknown {
  const items = Array.isArray(value) ? value : typeof value === 'string' && value !== '' ? [value] : undefined;
  if (!items || !items.every((x) => typeof x === 'string') || items.some(isKey)) return value;
  const keys = (items as Array<string>).filter((x) => x !== '').map(keyForName);
  switch (component) {
    case 'umbMemberName':
      return keys.join(',');
    case 'umbElementName':
      return keys;
    default:
      return keys.map((unique) => ({ type: 'document', unique }));
  }
}

/**
 * Gives picked properties' values (keyed by alias, or `$settings.alias` for settings) the shape the
 * picker would hold, with made-up keys in place of names.
 */
export function withPickedKeys<T extends Record<string, unknown>>(values: T, pickers: Map<string, PickerComponent | undefined>): T {
  if (!pickers.size) return values;
  const result: Record<string, unknown> = { ...values };
  let settings = result.$settings as Record<string, unknown> | undefined;
  for (const [key, component] of pickers) {
    if (key.startsWith('$settings.')) {
      const alias = key.slice('$settings.'.length);
      if (settings && typeof settings === 'object' && alias in settings) {
        if (settings === values.$settings) settings = result.$settings = { ...settings };
        settings[alias] = toPickedValue(settings[alias], component);
      }
    } else if (key in result) result[key] = toPickedValue(result[key], component);
  }
  return result as T;
}

/** The names a picker's value stands for: placeholder names for made-up keys, otherwise as given. */
export function pickedNames(value: unknown): Array<string> {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items.flatMap(namesOf).filter((x) => x);
}

function namesOf(item: unknown): Array<string> {
  if (typeof item === 'string') {
    // e.g. a member picker's comma-separated keys
    const tokens = item.split(',').map((x) => x.trim());
    // Plain names (as in older links and embeds) are shown as they are
    if (!tokens.every(isKey)) return [item];
    return tokens.map((key) => nameForKey(key) ?? key);
  }
  if (item && typeof item === 'object') {
    const { name, url, unique, mediaKey } = item as { name?: unknown; url?: unknown; unique?: unknown; mediaKey?: unknown };
    if (typeof name === 'string' && name) return [name];
    const key = unique ?? mediaKey;
    if (typeof key === 'string' && key) return namesOf(key);
    return typeof url === 'string' && url ? [url] : [];
  }
  return [];
}

/** A 32-bit hash of a string (cyrb53's mixing, with a seed). */
function hash(text: string, seed: number) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  return h1 >>> 0;
}

/** The component a property's names are shown with, which decides the shape of its value. */
export function pickerOf(usage: { pickers: Set<string> } | undefined) {
  return usage ? ([...usage.pickers][0] as PickerComponent | undefined) : undefined;
}
