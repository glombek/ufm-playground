// Checks every example in the playground renders what Umbraco itself rendered for the same
// template and values (recorded from the UFM cheat sheet's sample Umbraco site), and that embed.js
// works when included from another origin.
//
//   npm run build && npm test
import { createServer } from 'node:http';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { encodeState } from '../src/state.ts';
import { ISSUES_URL, issueUrl, MAX_ISSUE_URL_LENGTH } from '../src/app/issue-link.ts';
import { EXAMPLES } from '../src/app/examples.ts';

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

const { version: umbracoVersion } = await (await fetch(`${base}umbraco-version.json`)).json();

const major = umbracoVersion.split('.')[0];

// The state encoding is unchanged (old share links still work), and copes with big states, which
// spreading every byte into one String.fromCharCode call (as it used to) can't
current = 'state encoding';
const oldEncode = (state) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(state)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sameEncoding = EXAMPLES.every((example) => encodeState(example) === oldEncode(example) && encodeState(example) === encode(example));
const bigState = { template: '{=heading}', values: { heading: 'é'.repeat(110000) } }; // 220k bytes of JSON
let oldThrows = false;
try {
  oldEncode(bigState);
} catch {
  oldThrows = true;
}
let bigEncoded;
try {
  bigEncoded = encodeState(bigState);
} catch (e) {
  bigEncoded = `threw ${e.message}`;
}
const encodingOk = sameEncoding && encodeState({ template: 'x' }) === 'eyJ0ZW1wbGF0ZSI6IngifQ' && bigEncoded === encode(bigState) && decode(bigEncoded).values.heading === bigState.values.heading;
console.log(`${encodingOk ? '✓' : '✗'} State encoding is unchanged, and works for a ${new TextEncoder().encode(JSON.stringify(bigState)).length}-byte state (the old encoding ${oldThrows ? 'threw' : "didn't throw"})${encodingOk ? '' : ` ${JSON.stringify({ sameEncoding, bigEncoded: bigEncoded.slice(0, 100) })}`}`);
if (!encodingOk) failures++;

// The issue URL includes the example up to GitHub's limit, and asks for it to be pasted beyond it, or
// when the example's from a real site
current = 'issue URL';
const bodyOf = (url) => new URL(url).searchParams.get('body') ?? '';
const exampleOf = (n) => `https://example.com/v${major}/#${'a'.repeat(n)}`;
const fill = MAX_ISSUE_URL_LENGTH - issueUrl('1.2.3', exampleOf(0)).length;
const [atLimit, overLimit, fromSite] = [issueUrl('1.2.3', exampleOf(fill)), issueUrl('1.2.3', exampleOf(fill + 1)), issueUrl('1.2.3', undefined)];
const unitOk =
  atLimit.length === MAX_ISSUE_URL_LENGTH &&
  bodyOf(atLimit).includes(`**Example:** ${exampleOf(fill)}\n`) &&
  overLimit.length < MAX_ISSUE_URL_LENGTH &&
  !bodyOf(overLimit).includes('example.com') &&
  bodyOf(overLimit).includes('too long') &&
  /<!--[^>]*Copy link[^>]*private information[^>]*-->/.test(bodyOf(overLimit)) &&
  bodyOf(fromSite).includes('came from your Umbraco site') &&
  /<!--[^>]*Copy link[^>]*private information[^>]*-->/.test(bodyOf(fromSite)) &&
  [atLimit, overLimit, fromSite].every((url) => url.startsWith(`${ISSUES_URL}?body=`) && bodyOf(url).includes('**Umbraco version:** 1.2.3\n'));
console.log(`${unitOk ? '✓' : '✗'} Issue URL at and over the ${MAX_ISSUE_URL_LENGTH}-character limit, and for an example from a site${unitOk ? '' : ` ${JSON.stringify({ atLimit: atLimit.length, overLimit: bodyOf(overLimit), fromSite: bodyOf(fromSite) })}`}`);
if (!unitOk) failures++;

// "Report an issue" opens a new GitHub issue (in a new tab) with the Umbraco version and a link to
// the example, fixed on this major (/vNN/) so it opens the same version. GitHub's stubbed out.
await page.context().route('https://github.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'GitHub' }));
const reportIssue = async (trigger = (button) => button.click()) => {
  const button = page.locator('ufm-playground-app #report-issue');
  const [popup] = await Promise.all([page.context().waitForEvent('page'), trigger(button)]);
  await popup.waitForURL('https://github.com/**');
  const href = popup.url();
  await popup.close();
  const url = new URL(href);
  const body = url.searchParams.get('body') ?? '';
  const example = body.match(/\*\*Example:\*\* (http\S+)/)?.[1];
  return { href, page: `${url.origin}${url.pathname}`, body, example, exampleUrl: example && new URL(example) };
};
const issueState = { template: 'Issue: {=heading}', mode: 'block', values: { heading: 'Reported heading' }, kinds: { heading: 'text' } };
current = 'report an issue';
await page.goto(`${base}#${encode(issueState)}`);
await page.reload();
await page.waitForTimeout(3000);
// Copy link writes to the clipboard, so check the issue has the same state as it (only for this check)
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
await page.locator('ufm-playground-app uui-button[label="Copy link"]').click();
const copied = await page.evaluate(() => navigator.clipboard.readText());
await page.context().clearPermissions();
const issue = await reportIssue();
const issueOk =
  issue.page === ISSUES_URL &&
  issue.body.includes(`**Umbraco version:** ${umbracoVersion}\n`) &&
  issue.exampleUrl?.origin === new URL(base).origin &&
  issue.exampleUrl.pathname === `/v${major}/` &&
  JSON.stringify(decode(issue.exampleUrl.hash)) === JSON.stringify(decode(new URL(copied).hash)) &&
  decode(issue.exampleUrl.hash).template === issueState.template &&
  /<!--[^>]*public once you submit[^>]*delete the link[^>]*private information[^>]*-->/.test(issue.body);
console.log(`${issueOk ? '✓' : '✗'} Report an issue${issueOk ? '' : ` ${JSON.stringify({ copied, issue })}`}`);
if (!issueOk) failures++;

const label = await page.locator('ufm-playground-app #report-issue').getAttribute('label');
const labelOk = label === 'Report an issue (opens in a new tab)';
console.log(`${labelOk ? '✓' : '✗'} Report an issue says it opens in a new tab${labelOk ? '' : ` ${label}`}`);
if (!labelOk) failures++;

// Changing the template changes the example, and the keyboard and middle-click work too
await page.locator('ufm-playground-app uui-select').first().locator('select').selectOption({ label: 'Truncate' });
await page.waitForTimeout(1000);
const currentTemplate = decode(await page.evaluate(() => location.hash)).template;
const byKeyboard = await reportIssue((button) => button.locator('button').press('Enter'));
const byMiddleClick = await reportIssue((button) => button.click({ button: 'middle' }));
const updatedOk = [byKeyboard, byMiddleClick].every((issue) => issue.exampleUrl && decode(issue.exampleUrl.hash).template === currentTemplate);
console.log(`${updatedOk ? '✓' : '✗'} Report an issue follows the template, from the keyboard and middle-click${updatedOk ? '' : ` ${JSON.stringify({ byKeyboard, byMiddleClick })}`}`);
if (!updatedOk) failures++;

current = 'report an issue (long example)';
await page.goto(`${base}#${encode({ template: `Long: ${'{=heading} '.repeat(1000)}` })}`);
await page.reload();
await page.waitForTimeout(3000);
const long = await reportIssue();
const longOk =
  long.href.length <= MAX_ISSUE_URL_LENGTH &&
  long.body.includes(`**Umbraco version:** ${umbracoVersion}\n`) &&
  !long.example &&
  /<!--[^>]*too long[^>]*Copy link[^>]*private information[^>]*-->/.test(long.body);
console.log(`${longOk ? '✓' : '✗'} Report an issue for a long example${longOk ? '' : ` ${JSON.stringify(long)}`}`);
if (!longOk) failures++;

// A state too big for the old encoding still renders, and can be reported
current = 'report an issue (huge example)';
await page.goto(`${base}#${encode(bigState)}`);
await page.reload();
await page.waitForTimeout(3000);
const huge = await reportIssue();
const hugeOk = !huge.example && huge.body.includes('too long');
console.log(`${hugeOk ? '✓' : '✗'} Report an issue for a ${bigEncoded.length}-character state${hugeOk ? '' : ` ${JSON.stringify(huge)}`}`);
if (!hugeOk) failures++;

// Values from a real site (via the bookmarklet) aren't included: the reporter can paste them if they want
current = 'report an issue (from a site)';
await page.goto(`${base}#${encode({ ...issueState, exact: true })}`);
await page.reload();
await page.waitForTimeout(3000);
const fromSiteIssue = await reportIssue();
const fromSiteOk =
  !fromSiteIssue.example &&
  !fromSiteIssue.body.includes('Reported heading') &&
  fromSiteIssue.body.includes(`**Umbraco version:** ${umbracoVersion}\n`) &&
  /<!--[^>]*came from your Umbraco site[^>]*Copy link[^>]*private information[^>]*-->/.test(fromSiteIssue.body);
console.log(`${fromSiteOk ? '✓' : '✗'} Report an issue for an example from a site${fromSiteOk ? '' : ` ${JSON.stringify(fromSiteIssue)}`}`);
if (!fromSiteOk) failures++;
await page.context().unroute('https://github.com/**');

// embed.js from another origin. <ufm-preview> loads the version's renderer, <ufm-preview-core>.
const blogPages = {
  '/': `<ufm-preview template='{=heading} <uui-tag color="positive">New</uui-tag>' values='{"heading":"Embedded"}' playground></ufm-preview>`,
  // A version that isn't deployed doesn't stop the page using one that is
  '/versions': `<ufm-preview version="9" template="Nine"></ufm-preview><ufm-preview version="v${major}" template="{=heading}" values='{"heading":"Versioned"}'></ufm-preview>`,
};
const blog = createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html>${blogPages[req.url] ?? ''}<script type="module" src="${base}embed.js"></script>`);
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
