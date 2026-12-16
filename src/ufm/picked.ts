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

/**
 * A GUID, as the backoffice's `UmbId.validate` (uuid's `validate`) accepts: versions 1 to 8, plus
 * the nil and max GUIDs.
 */
const GUID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
const UDI = /^umb:\/\/[\w-]+\/([0-9a-f]{32})$/i;

/** Names by made-up key. A name always gets the same key, so this only ever holds one entry per name. */
const names = new Map<string, string>();

/** A key or UDI, i.e. something Umbraco would look a name up for (or not a placeholder name, anyway). */
export function isKey(value: string) {
  return GUID.test(value) || UDI.test(value);
}

/** A made-up key for a placeholder name, shaped like a real one. The same name always gets the same key. */
export function keyForName(name: string) {
  const hex = [hash(name, 1), hash(name, 2), hash(name, 3), hash(name, 4)].map((h) => h.toString(16).padStart(8, '0')).join('');
  // A version 4 GUID, so Umbraco's own key validation accepts it
  const key = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  names.set(key, name);
  return key;
}

/** The placeholder name a made-up key stands for, or the key itself if it isn't one of ours. */
function nameForKey(key: string) {
  return names.get(key.toLowerCase()) ?? key;
}

/** A key as given, or a made-up one for a placeholder name. */
const toKey = (item: string) => (isKey(item) ? item : keyForName(item));

/**
 * Turns placeholder names (a name, or an array of them) into the value the picker for `component`
 * would hold, with made-up keys. Each item is converted on its own: keys (and UDIs) stay as they
 * are, names get made-up keys. Anything else (e.g. objects) is left as it is.
 *
 * - `umbMemberName`: a member picker, which holds a comma-separated string of keys. Names given as
 *   a comma-separated string (e.g. `"Joe, Lotte"`) are one member each, as the real component splits them.
 * - `umbElementName`: an element picker, which holds an array of keys.
 * - Otherwise: a multinode treepicker, which holds an array of `{ type, unique }`.
 */
export function toPickedValue(value: unknown, component?: PickerComponent): unknown {
  const items = Array.isArray(value) ? value : typeof value === 'string' && value !== '' ? [value] : undefined;
  if (!items || !items.every((x) => typeof x === 'string')) return value;
  const strings = (items as Array<string>).filter((x) => x !== '');
  switch (component) {
    case 'umbMemberName':
      return strings
        .flatMap((x) => x.split(','))
        .map((x) => x.trim())
        .filter((x) => x)
        .map(toKey)
        .join(',');
    case 'umbElementName':
      return strings.map(toKey);
    default:
      return strings.map((x) => (isKey(x) ? x : { type: 'document', unique: keyForName(x) }));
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

/**
 * The names `component` (e.g. `umbContentName`) would show for a picker's value, getting the keys
 * out of it as the real component does (Umbraco 18.3.3), and looking up the placeholder names the
 * playground made them up for:
 *
 * - `umbContentName`: an array of keys or `{ unique }`/`{ mediaKey }`, or a single key string.
 * - `umbElementName`: an array of keys or `{ unique }`, or a single key string.
 * - `umbMemberName`: as well as those, comma-separated keys and UDIs.
 *
 * Plain names (as embeds without `kinds`, and older links, give) aren't keys at all, so they're
 * shown as they are, as they always have been, as are `{ name, url }` links (`umbLink`).
 */
export function pickedNames(value: unknown, component?: string): Array<string> {
  if (!value) return [];
  const items = Array.isArray(value) ? value : [value];
  if (component === 'umbMemberName') return items.flatMap(memberNames);
  if (component === 'umbContentName' || component === 'umbElementName') {
    // A single string is read as one key: not a UDI, or a comma-separated list
    if (!Array.isArray(value)) return typeof value === 'string' ? stringName(value, false) : objectName(value, component);
    return items.flatMap((item) => (typeof item === 'string' ? stringName(item, false) : objectName(item, component)));
  }
  return items.map(plainName).filter((x) => x);
}

/** The GUID in a key, or (when `udis`) a UDI, as the real components read them. */
function guidOf(token: string, udis: boolean): string | undefined {
  if (GUID.test(token)) return token;
  const udi = udis ? UDI.exec(token) : null;
  const guid = udi?.[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return guid && GUID.test(guid) ? guid : undefined;
}

/** A key's name; nothing for keys the component can't read; a plain name as it is. */
function stringName(item: string, udis: boolean): Array<string> {
  const guid = guidOf(item, udis);
  if (guid) return [nameForKey(guid)];
  // Keys the component can't read (a UDI, or comma-separated keys) show nothing, as in Umbraco
  return !item || item.split(',').some((token) => isKey(token.trim())) ? [] : [item];
}

function objectName(item: unknown, component: string): Array<string> {
  if (!item || typeof item !== 'object') return [];
  const { unique, mediaKey } = item as { unique?: unknown; mediaKey?: unknown };
  const key = unique ?? (component === 'umbContentName' ? mediaKey : undefined);
  return keyedObjectName(item, typeof key === 'string' ? guidOf(key, false) : undefined);
}

/** One of our keys' placeholder name, otherwise the object's own name, as before (or the key itself). */
function keyedObjectName(item: object, key: string | undefined): Array<string> {
  const name = (key && names.get(key.toLowerCase())) || plainName(item) || key;
  return name ? [name] : [];
}

function memberNames(item: unknown): Array<string> {
  if (item && typeof item === 'object') {
    const { unique } = item as { unique?: unknown };
    if (typeof unique === 'string' && unique.includes(',')) return memberNames(unique);
    return keyedObjectName(item, typeof unique === 'string' ? guidOf(unique.trim(), true) : undefined);
  }
  if (typeof item !== 'string') return [];
  const tokens = item.split(',').map((x) => x.trim()).filter((x) => x);
  // Plain names (e.g. "Joe, Lotte" from an older embed) are shown as they are
  if (!tokens.some(isKey)) return item ? [item] : [];
  // Otherwise, as the real component: only the keys and UDIs
  return tokens.flatMap((token) => (isKey(token) ? stringName(token, true) : []));
}

/** How names were always shown: a string as it is, an object by its `name` or `url`. */
function plainName(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const { name, url } = item as { name?: string; url?: string };
    return name || url || '';
  }
  return '';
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

/** Most widely readable first: see `pickerOf`. */
const PICKER_PREFERENCE: Array<PickerComponent> = ['umbContentName', 'umbElementName', 'umbMemberName'];

/**
 * The component a property's names are shown with, which decides the shape of its value. When an
 * alias is used with more than one, it's the first of `umbContentName`, `umbElementName` and
 * `umbMemberName`, whatever order the template uses them in: a multinode treepicker's
 * `[{ type, unique }]` can be read by all three components, and an element picker's `[key]` by all
 * three too, but a member picker's comma-separated string only by `umbMemberName`.
 */
export function pickerOf(usage: { pickers: Set<string> } | undefined): PickerComponent | undefined {
  return usage ? PICKER_PREFERENCE.find((c) => usage.pickers.has(c)) : undefined;
}
