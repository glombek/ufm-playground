// Checks every example in the playground renders what Umbraco itself rendered for the same
// template and values (recorded from the UFM cheat sheet's sample Umbraco site), and that embed.js
// works when included from another origin.
//
//   npm run build && npm test
import { createServer } from 'node:http';
import { preview } from 'vite';
import { chromium } from 'playwright';

const EXPECTED = {
  Expression: ["A text block with the heading 'Contact us'"],
  'Label value component': ['Contact us / Contact us'],
  'Content picker': ['Call to Action: Contact us'],
  'Multi URL picker': ['Call to Action: Make an enquiry (https://example.com/contact)'],
  'Rich text': ['Text module: This is some text from a rich text editor.'],
  Truncate: ['Text module: This is some text from a rich text…'],
  'Word limit': ['Text module: This is some text'],
  'Yes/No': ['Text with image (Image right)', 'Text with image (Image left)'],
  Settings: ['Text with image (Image right)', 'Text with image (Image left)'],
  $index: ['1. Thing 1', '2. Thing 2', '3. Cat (in hat)'],
  Fallbacks: ['Contact us', 'Untitled heading', 'Untitled heading'],
  'Fallback to another field': ['A title', 'Some body text, beca…'],
  'Markdown and HTML': ["Quote: Joe, you're actually quite funny sometimes - Lotte Pitcher"],
  'Web components': ['Contact us New'],
  Arrays: ['Things: Thing 1 / Thing 2 / Cat (in hat) (3 tags)'],
  'Nested blocks': ['Tabs: Umbraco development / .NET development / Front-end builds'],
  'Colour picker': ['Colour: Raspberry (#e91e63)'],
  Localisation: ['Name: Contact us'],
  'Collection column': ['Page 1 ⭐ Featured', 'Page 2'],
  'Property description': ['Property Descriptions support UFM too, so you can use Markdown, links and localisation ("Name").'],
  'Gotcha: arrow function without brackets': ['Things:'],
  'Gotcha: filter arguments in expressions': [
    "Text module: This is some text from a rich text editor. It goes on a bit, so it's a good candidate for truncating.…",
  ],
};

const server = await preview({ preview: { port: 4174, strictPort: true } });
const base = 'http://localhost:4174/';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const errors = [];
let current = 'initial load';
page.on('pageerror', (e) => errors.push(`${current}: ${e.message}`));

const readPreview = () =>
  page.evaluate(() => {
    const deep = (n) => {
      if (n.nodeType === Node.TEXT_NODE) return n.textContent;
      if (n.nodeType !== 1 && n.nodeType !== 11) return '';
      if (n.tagName === 'STYLE') return '';
      if (n.tagName === 'SLOT') return [...n.assignedNodes()].map(deep).join('');
      return [...(n.shadowRoot ?? n).childNodes].map(deep).join('');
    };
    const text = (n) => deep(n).replace(/\s+/g, ' ').trim();
    const app = document.querySelector('ufm-playground-app').shadowRoot;
    // Block labels are rendered by the block list editor; collections and descriptions by <ufm-preview-core>
    const preview = app.querySelector('ufm-preview-core[mode="collection"], ufm-preview-core[mode="description"]')?.shadowRoot;
    const blocks = app.querySelector('ufm-block-list-editor')?.shadowRoot;
    const rows = preview
      ? [...preview.querySelectorAll('tbody tr:not(.empty), .property')]
      : [...(blocks?.querySelectorAll('.block > .header umb-ufm-render') ?? [])];
    const empty = app.querySelector('ufm-preview-core.empty-preview')?.shadowRoot?.querySelector('umb-ufm-render');
    return { rows: rows.map(text), empty: empty ? text(empty) : undefined, blankWarning: !!app.querySelector('.blank-warning') };
  });

// What the "Nothing filled in" block shows, for a few examples
const EXPECTED_EMPTY = {
  Expression: { text: "A text block with the heading ''", blankWarning: false },
  'Label value component': { text: '/', blankWarning: false },
  Fallbacks: { text: 'Untitled heading', blankWarning: false },
  'Nested blocks': { text: 'Tabs:', blankWarning: false },
  'Gotcha: arrow function without brackets': { text: 'Things:', blankWarning: false },
};

let failures = 0;
await page.goto(base);
await page.waitForTimeout(3000);
const examples = page.locator('ufm-playground-app uui-select').first().locator('select');
const names = (await examples.locator('option').allTextContents()).map((name) => name.trim());

for (const [name, expected] of Object.entries(EXPECTED)) {
  if (!names.includes(name)) {
    console.log(`✗ ${name}: example not found`);
    failures++;
    continue;
  }
  current = name;
  await examples.selectOption({ label: name });
  await page.waitForTimeout(1000);
  const { rows, empty, blankWarning } = await readPreview();
  const ok = JSON.stringify(rows) === JSON.stringify(expected);
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    expected ${JSON.stringify(expected)}\n    actual   ${JSON.stringify(rows)}`}`);
  if (!ok) failures++;

  if (EXPECTED_EMPTY[name]) {
    const actualEmpty = { text: empty, blankWarning };
    const emptyOk = JSON.stringify(actualEmpty) === JSON.stringify(EXPECTED_EMPTY[name]);
    console.log(`${emptyOk ? '✓' : '✗'} ${name} (nothing filled in)${emptyOk ? '' : `\n    expected ${JSON.stringify(EXPECTED_EMPTY[name])}\n    actual   ${JSON.stringify(actualEmpty)}`}`);
    if (!emptyOk) failures++;
  }
}

// Values the template doesn't use (e.g. a real block's, from the bookmarklet) are kept, so they're
// there when the template uses them
current = 'unused values';
const encode = (state) => Buffer.from(JSON.stringify(state)).toString('base64url');
const decode = (hash) => JSON.parse(Buffer.from(hash.replace(/^#/, ''), 'base64url').toString());
await page.goto(`${base}#${encode({ template: 'No values here', values: [{ heading: 'Real heading' }, {}], exact: true })}`);
await page.reload();
await page.waitForTimeout(3000);
const saved = decode(await page.evaluate(() => location.hash));
await page.goto(`${base}#${encode({ ...saved, template: '${ heading || "(none)" }' })}`);
await page.reload();
await page.waitForTimeout(3000);
const kept = await readPreview();
const keptOk = saved.values?.[0]?.heading === 'Real heading' && JSON.stringify(kept.rows) === JSON.stringify(['Real heading', '(none)']);
console.log(`${keptOk ? '✓' : '✗'} Unused values are kept${keptOk ? '' : ` ${JSON.stringify({ saved, rows: kept.rows })}`}`);
if (!keptOk) failures++;

// A label that's blank when nothing's filled in gets a warning
current = 'blank label';
await page.goto(`${base}#${Buffer.from(JSON.stringify({ template: '{=heading}' })).toString('base64url')}`);
await page.reload();
await page.waitForTimeout(3000);
const blank = await readPreview();
const blankOk = blank.empty === '' && blank.blankWarning;
console.log(`${blankOk ? '✓' : '✗'} Blank label warning${blankOk ? '' : ` ${JSON.stringify(blank)}`}`);
if (!blankOk) failures++;

// Waits (up to `timeout` ms) for `read()` to give something `done` accepts, and returns the last thing it gave
async function waitUntil(read, done, timeout = 15000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    last = await read().catch(() => undefined);
    if (last !== undefined && done(last)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  return last;
}

// The first block label's value and the playground's info notes
const readLabel = () =>
  page.evaluate(() => {
    const app = document.querySelector('ufm-playground-app').shadowRoot;
    const label = app.querySelector('ufm-block-list-editor').shadowRoot.querySelector('.block > .header umb-ufm-render');
    return { value: label.value, info: [...app.querySelectorAll('ul.diagnostics li.info')].map((li) => li.textContent.trim()) };
  });

// Opens a state in the playground and waits for its labels to render `rows`
async function openState(state, rows) {
  await page.goto(`${base}#${encode(state)}`);
  await page.reload();
  return (await waitUntil(readPreview, (r) => JSON.stringify(r.rows) === JSON.stringify(rows)))?.rows;
}

// Picked items are given to templates as keys, as Umbraco does (an array of { type, unique } for a
// multinode treepicker, comma-separated keys for a member picker, an array of keys for an element
// picker), not as the placeholder names, which only the name components show. Links still store
// names, so old ones (like the issue's, #6) load as before. The info note only shows when the
// template prints the picked value (or an item of it) as text.
const PICKED = [
  {
    name: 'Picked items in an expression (old link)',
    state: { template: '${ page[0] }', mode: 'block', values: { heading: 'Contact us', page: ['Thing 1', 'Thing 2', 'Cat (in hat)'] }, kinds: { page: 'names' } },
    rows: ['[object Object]'],
    info: true,
  },
  {
    name: 'umbContentName still shows names',
    state: { template: '{umbContentName: page} / ${ page[0].type } / ${ page.length }', values: { page: ['Thing 1', 'Thing 2', 'Cat (in hat)'] }, kinds: { page: 'names' } },
    rows: ['Thing 1, Thing 2, Cat (in hat) / document / 3'],
    info: false,
  },
  {
    name: 'umbMemberName (comma-separated keys)',
    state: { template: '{umbMemberName: m} (${ m.split(",").length })', values: { m: ['Joe', 'Lotte'] }, kinds: { m: 'names' } },
    rows: ['Joe, Lotte (2)'],
    info: false,
  },
  {
    name: 'umbElementName (array of keys)',
    state: { template: '{umbElementName: e}', values: { e: ['Summer sale', 'Free delivery'] }, kinds: { e: 'names' } },
    rows: ['Summer sale, Free delivery'],
    info: false,
  },
  {
    name: 'No note for length, conditions or map',
    state: { template: "{umbContentName: page} ${ page.length } ${ page ? 'Yes' : 'No' } ${ page.map((p) => p.type).join('+') }", values: { page: ['A', 'B'] }, kinds: { page: 'names' } },
    rows: ['A, B 2 Yes document+document'],
    info: false,
  },
  {
    name: 'Note for join',
    state: { template: "${ page.join(' & ') }", values: { page: ['A'] }, kinds: { page: 'names' } },
    rows: ['[object Object]'],
    info: true,
  },
  {
    name: 'Note for concatenation',
    state: { template: "${ 'Page: ' + page }", values: { page: ['A'] }, kinds: { page: 'names' } },
    rows: ['Page: [object Object]'],
    info: true,
  },
  {
    name: 'Note for umbValue',
    state: { template: '{=page}', values: { page: ['A'] }, kinds: { page: 'names' } },
    rows: ['[object Object]'],
    info: true,
  },
];
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
for (const { name, state, rows: expectedRows, info } of PICKED) {
  current = name;
  const rows = await openState(state, expectedRows);
  const result = await readLabel();
  const savedState = decode(await page.evaluate(() => location.hash));
  const alias = Object.keys(state.kinds)[0];
  const given = result.value[alias];
  const keys = Array.isArray(given) ? given.map((x) => x?.unique ?? x) : String(given).split(',');
  const ok =
    JSON.stringify(rows) === JSON.stringify(expectedRows) &&
    keys.length === state.values[alias].length &&
    keys.every((k) => KEY.test(k)) &&
    !JSON.stringify(result.value).includes(state.values[alias][0]) &&
    result.info.some((m) => m.startsWith(`"${alias}" holds picked items`)) === info &&
    JSON.stringify(savedState.values[alias]) === JSON.stringify(state.values[alias]) &&
    savedState.kinds[alias] === 'names';
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` ${JSON.stringify({ rows, result, saved: savedState.values })}`}`);
  if (!ok) failures++;
}

// Picked items in settings get keys and the note too
current = 'picked settings';
{
  const rows = await openState({ template: '${ $settings.page[0].type }', values: { $settings: { page: ['A'] } }, kinds: { '$settings.page': 'names' } }, ['document']);
  const { value, info } = await readLabel();
  const ok = JSON.stringify(rows) === '["document"]' && KEY.test(value.$settings.page[0].unique) && !info.length;
  const printed = await openState({ template: '${ $settings.page }', values: { $settings: { page: ['A'] } }, kinds: { '$settings.page': 'names' } }, ['[object Object]']);
  const printedInfo = (await readLabel()).info;
  const allOk = ok && JSON.stringify(printed) === '["[object Object]"]' && printedInfo.some((m) => m.startsWith('"$settings.page" holds picked items'));
  console.log(`${allOk ? '✓' : '✗'} Picked items in settings${allOk ? '' : ` ${JSON.stringify({ rows, value, info, printed, printedInfo })}`}`);
  if (!allOk) failures++;
}

// The stand-ins read keys out of values as the real components do (18.3.3): umbContentName and
// umbElementName take an array, or a single key string, and only umbMemberName splits strings and
// reads UDIs. Keys are the ones made up for names elsewhere in the template ("Joe" and "Lotte").
current = 'stand-in key reading';
{
  const names = { template: '{umbElementName: p}', values: { p: ['Joe', 'Lotte'] }, kinds: { p: 'names' } };
  await openState(names, ['Joe, Lotte']);
  const [joe, lotte] = (await readLabel()).value.p;
  const udi = (key) => `umb://member/${key.replace(/-/g, '')}`;
  const template = '{umbElementName: p} | c={umbContentName: u} e={umbElementName: u} m={umbMemberName: u}';
  const cases = [
    { u: joe, expected: 'c=Joe e=Joe m=Joe' },
    { u: `${joe},${lotte}`, expected: 'c= e= m=Joe, Lotte' },
    { u: udi(joe), expected: 'c= e= m=Joe' },
    { u: [udi(joe)], expected: 'c= e= m=Joe' },
    { u: [{ unique: lotte }], expected: 'c=Lotte e=Lotte m=Lotte' },
    { u: [{ mediaKey: lotte }], expected: 'c=Lotte e= m=' },
    // Plain names (as older embeds and links give) are shown as they always were
    { u: 'Contact us, About us', expected: 'c=Contact us, About us e=Contact us, About us m=Contact us, About us' },
  ];
  const results = [];
  for (const { u, expected } of cases) {
    const rows = await openState({ template, values: { p: ['Joe', 'Lotte'], u }, kinds: { p: 'names', u: 'object' } }, [`Joe, Lotte | ${expected}`]);
    results.push({ u, expected, actual: rows?.[0], ok: JSON.stringify(rows) === JSON.stringify([`Joe, Lotte | ${expected}`]) });
  }
  const ok = results.every((r) => r.ok);
  console.log(`${ok ? '✓' : '✗'} Stand-ins read keys like the real components${ok ? '' : ` ${JSON.stringify(results.filter((r) => !r.ok))}`}`);
  if (!ok) failures++;
}

// An alias used with more than one name component gets the multinode treepicker's value, which
// all three can read, whatever order they're in. Mixed names and keys are converted item by item,
// and a member picker's comma-separated names are one member each.
current = 'picked shapes';
{
  const guid = '1d4d4f6a-0b2c-4e3f-9a8b-7c6d5e4f3a2b';
  const both = await openState({ template: '{umbMemberName: p} / {umbContentName: p}', values: { p: ['Joe', 'Lotte'] }, kinds: { p: 'names' } }, ['Joe, Lotte / Joe, Lotte']);
  const bothValue = (await readLabel()).value.p;
  const mixed = await openState({ template: '{umbContentName: p}', values: { p: ['Joe', guid] }, kinds: { p: 'names' } }, [`Joe, ${guid}`]);
  const mixedValue = (await readLabel()).value.p;
  const members = await openState({ template: '{umbMemberName: m} ${ m.split(",").length }', values: { m: 'Joe, Lotte' }, kinds: { m: 'names' } }, ['Joe, Lotte 2']);
  const membersValue = (await readLabel()).value.m;
  const ok =
    JSON.stringify(both) === '["Joe, Lotte / Joe, Lotte"]' &&
    bothValue.every((x) => x.type === 'document' && KEY.test(x.unique)) &&
    JSON.stringify(mixed) === JSON.stringify([`Joe, ${guid}`]) &&
    mixedValue[0].type === 'document' && KEY.test(mixedValue[0].unique) && mixedValue[1] === guid &&
    JSON.stringify(members) === '["Joe, Lotte 2"]' &&
    membersValue.split(',').every((k) => KEY.test(k));
  console.log(`${ok ? '✓' : '✗'} Picked value shapes${ok ? '' : ` ${JSON.stringify({ both, bothValue, mixed, mixedValue, members, membersValue })}`}`);
  if (!ok) failures++;
}

// The embed dialog's code includes the kinds (entity-escaped, like the rest), so the embed renders
// what the playground does. It's rendered from another origin below.
current = 'embed dialog';
const issueState = { template: '${ page[0] }', mode: 'block', values: { heading: 'Contact us', page: ['Thing 1', 'Thing 2', 'Cat (in hat)'] }, kinds: { page: 'names' } };
await openState(issueState, ['[object Object]']);
await page.evaluate(() => document.querySelector('ufm-playground-app').shadowRoot.querySelector('ufm-embed-dialog').open());
const dialog = await waitUntil(
  () =>
    page.evaluate(() => {
      const root = document.querySelector('ufm-playground-app').shadowRoot.querySelector('ufm-embed-dialog').shadowRoot;
      const rendered = root.querySelector('ufm-preview-core')?.shadowRoot?.querySelector('umb-ufm-render')?.shadowRoot;
      const deep = (n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : n.tagName === 'STYLE' ? '' : [...(n.shadowRoot ?? n).childNodes].map(deep).join(''));
      return { code: root.querySelector('pre.code').textContent, preview: rendered && deep(rendered).replace(/\s+/g, ' ').trim() };
    }),
  (d) => d.preview === '[object Object]',
);
await page.keyboard.press('Escape');
const dialogOk = dialog.preview === '[object Object]' && dialog.code.includes(`kinds='{"page":"names"}'`);
console.log(`${dialogOk ? '✓' : '✗'} Embed dialog includes kinds${dialogOk ? '' : ` ${JSON.stringify(dialog)}`}`);
if (!dialogOk) failures++;

// embed.js from another origin. <ufm-preview> loads the version's renderer, <ufm-preview-core>.
// Embeds without a kinds attribute, and what they rendered before picked items were given as keys
// (recorded from a build of main before then, which these must still match).
const LEGACY_EMBEDS = [
  [`<ufm-preview template="{umbContentName: page} – \${ page.name }"></ufm-preview>`, 'Name – Name'],
  [`<ufm-preview template="\${ page[0] }" values='{"page": ["Thing 1", "Thing 2"]}'></ufm-preview>`, 'Thing 1'],
  [`<ufm-preview template="\${ page[0] }"></ufm-preview>`, 'Thing 1'],
  [`<ufm-preview template="{umbContentName: page} / \${ page[0].type }" values='{"page": ["Contact us", "About us"]}'></ufm-preview>`, 'Contact us, About us /'],
  [`<ufm-preview template="Call to Action: {umbContentName: page}" values='{"page": "Contact us"}'></ufm-preview>`, 'Call to Action: Contact us'],
  [`<ufm-preview template="{umbContentName: page}"></ufm-preview>`, 'Contact us'],
  [`<ufm-preview template="{umbMemberName: m} / {umbElementName: e} / \${ m } / \${ e }" values='{"m": "Joe, Lotte", "e": ["Sale"]}'></ufm-preview>`, 'Joe, Lotte / Sale / Joe, Lotte / Sale'],
  [`<ufm-preview template="{umbContentName: page} / \${ page.name } / \${ page.url }" values='{"page": {"name": "Home", "url": "/"}}'></ufm-preview>`, 'Home / Home / /'],
  [`<ufm-preview template="{umbLink: link} \${ link[0].url }" values='{"link": [{"name": "Enquire", "url": "/contact"}]}'></ufm-preview>`, 'Enquire /contact'],
];
const { version: umbracoVersion } = await (await fetch(`${base}umbraco-version.json`)).json();
const major = umbracoVersion.split('.')[0];
const blogPages = {
  '/': `<ufm-preview template='{=heading} <uui-tag color="positive">New</uui-tag>' values='{"heading":"Embedded"}' playground></ufm-preview>`,
  // Embeds without kinds (as in the README and live posts, e.g. the UFM cheat sheet's) render as they did before kinds
  '/legacy': LEGACY_EMBEDS.map(([embed]) => embed).join(''),
  // With kinds (as the embed dialog now gives), templates get picked items as keys, as in the playground
  '/kinds': `<ufm-preview template="\${ page[0] }" values='{"page": ["Thing 1", "Thing 2"]}' kinds='{"page": "names"}' playground></ufm-preview><ufm-preview template="{umbContentName: page} / \${ page[0].type } / \${ page.name }" values='{"page": "Contact us"}' kinds='{"page": "names"}'></ufm-preview>`,
  // The embed dialog's code, as copied
  '/dialog': dialog.code,
  // A version that isn't deployed doesn't stop the page using one that is
  '/versions': `<ufm-preview version="9" template="Nine"></ufm-preview><ufm-preview version="v${major}" template="{=heading}" values='{"heading":"Versioned"}'></ufm-preview>`,
};
const blog = createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html><meta charset="utf-8">${blogPages[req.url] ?? ''}<script type="module" src="${base}embed.js"></script>`);
}).listen(4175);
current = 'embed';
const readEmbed = (index) =>
  page.evaluate((index) => {
    const deep = (n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : n.tagName === 'STYLE' ? '' : [...(n.shadowRoot ?? n).childNodes].map(deep).join(''));
    const outer = document.querySelectorAll('ufm-preview')[index].shadowRoot;
    const root = outer.querySelector('ufm-preview-core')?.shadowRoot;
    const rendered = root?.querySelector('umb-ufm-render')?.shadowRoot;
    const tag = rendered?.querySelector('uui-tag');
    return {
      text: rendered && deep(rendered).replace(/\s+/g, ' ').trim(),
      error: outer.querySelector('.error')?.textContent,
      tagColour: tag && getComputedStyle(tag).backgroundColor,
      link: root?.querySelector('a.playground')?.href,
    };
  }, index);
await page.goto('http://localhost:4175/');
await page.waitForTimeout(2000);
const embedded = await readEmbed(0);
// Attributes changed later are passed on to the renderer
await page.evaluate(() => document.querySelector('ufm-preview').setAttribute('values', '{"heading":"Changed"}'));
await page.waitForTimeout(500);
const changed = await readEmbed(0);
const embedOk = embedded.tagColour === 'rgb(11, 129, 82)' && embedded.link?.startsWith(base) && changed.text?.startsWith('Changed');
console.log(`${embedOk ? '✓' : '✗'} embed.js from another origin${embedOk ? '' : ` ${JSON.stringify({ embedded, changed })}`}`);
if (!embedOk) failures++;

current = 'embed versions';
await page.goto('http://localhost:4175/versions');
await page.waitForTimeout(2000);
const [missing, versioned] = [await readEmbed(0), await readEmbed(1)];
const versionsOk = missing.error === "There's no Umbraco 9 version of the UFM playground." && versioned.text === 'Versioned';
console.log(`${versionsOk ? '✓' : '✗'} embed.js version attribute${versionsOk ? '' : ` ${JSON.stringify({ missing, versioned })}`}`);
if (!versionsOk) failures++;

// Waits for every <ufm-preview> on the page to render text
const readEmbeds = async (count) =>
  waitUntil(
    async () => Promise.all([...Array(count)].map((_, i) => readEmbed(i))),
    (all) => all.every((e) => e.text),
  );

current = 'embed without kinds';
await page.goto('http://localhost:4175/legacy');
const legacy = (await readEmbeds(LEGACY_EMBEDS.length)).map((e) => e.text);
const legacyOk = JSON.stringify(legacy) === JSON.stringify(LEGACY_EMBEDS.map(([, text]) => text));
console.log(`${legacyOk ? '✓' : '✗'} embed.js without kinds renders as before${legacyOk ? '' : ` ${JSON.stringify(legacy)}`}`);
if (!legacyOk) failures++;

current = 'embed with kinds';
await page.goto('http://localhost:4175/kinds');
const withKinds = await readEmbeds(2);
const linkState = decode(new URL(withKinds[0].link).hash);
const kindsOk =
  JSON.stringify(withKinds.map((e) => e.text)) === JSON.stringify(['[object Object]', 'Contact us / document /']) &&
  linkState.kinds?.page === 'names' &&
  JSON.stringify(linkState.values) === JSON.stringify({ page: ['Thing 1', 'Thing 2'] });
console.log(`${kindsOk ? '✓' : '✗'} embed.js with kinds gives keys, and its playground link keeps them${kindsOk ? '' : ` ${JSON.stringify({ withKinds, linkState })}`}`);
if (!kindsOk) failures++;

// The embed dialog's code, on another site, renders what the playground does, and its playground link opens the same state
current = 'embed dialog code';
await page.goto('http://localhost:4175/dialog');
const [fromDialog] = await readEmbeds(1);
const dialogLink = fromDialog.link && decode(new URL(fromDialog.link).hash);
const roundTripOk =
  fromDialog.text === '[object Object]' &&
  dialogLink?.template === issueState.template &&
  JSON.stringify(dialogLink.values) === JSON.stringify({ page: issueState.values.page }) &&
  dialogLink.kinds?.page === 'names';
let reopened;
if (roundTripOk) {
  await page.goto(fromDialog.link);
  reopened = await waitUntil(readPreview, (r) => r.rows.length > 0);
}
const dialogRoundTripOk = roundTripOk && JSON.stringify(reopened?.rows) === '["[object Object]"]';
console.log(`${dialogRoundTripOk ? '✓' : '✗'} Embed dialog code round-trips${dialogRoundTripOk ? '' : ` ${JSON.stringify({ fromDialog, dialogLink, reopened })}`}`);
if (!dialogRoundTripOk) failures++;

// Umbraco's <umb-ufm-js-expression> re-evaluates as it's removed, after it's lost the UFM context
// (and so its filters), so an expression using a filter pipe throws "… is not a function" when a
// template is replaced. It's harmless (the element's on its way out), so only report it.
const isTeardownQuirk = (error) => / is not a function$/.test(error);
const quirks = errors.filter(isTeardownQuirk);
const realErrors = errors.filter((e) => !isTeardownQuirk(e));
if (quirks.length) console.log(`ℹ Ignored ${quirks.length} known teardown error(s) from Umbraco's expression element: ${quirks.join('; ')}`);
if (realErrors.length) {
  console.log(`✗ Page errors: ${realErrors.join('; ')}`);
  failures++;
}

await browser.close();
blog.close();
server.httpServer.close();
console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
