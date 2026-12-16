/**
 * `<ufm-embed-dialog>`: choose the options for embedding what's in the playground in another page
 * with `<ufm-preview>`, see how it'll look, and copy the code.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit';
import { track } from '../analytics.js';
import type { PlaygroundState } from '../state.js';
import { inVersionFolder, MAJOR } from '../versions.js';
import '../components/ufm-preview.js';

interface EmbedOptions {
  showTemplate: boolean;
  editable: boolean;
  playground: boolean;
  icon: string;
  script: boolean;
  unused: boolean;
  /** Keep to this Umbraco version, rather than following the latest. */
  fixedVersion: boolean;
}

const DEFAULT_ICON = 'icon-document';

// Written as entities so Markdown parsers that look inside HTML (as some blogs' do) leave them alone,
// including the ":" in "://", which some turn into links. Browsers read them as the characters.
const MARKDOWN_ENTITIES: Record<string, string> = {
  '*': '&#42;',
  _: '&#95;',
  '[': '&#91;',
  ']': '&#93;',
  '`': '&#96;',
  '~': '&#126;',
  '<': '&lt;',
  '>': '&gt;',
};
const markdownSafe = (s: string) => s.replace(/[*_[\]`~<>]/g, (c) => MARKDOWN_ENTITIES[c]).replace(/:\/\//g, '&#58;//');
const attributeValue = (s: string, quote: '"' | "'") =>
  markdownSafe(s.replace(/&/g, '&amp;').replace(quote === '"' ? /"/g : /'/g, quote === '"' ? '&quot;' : '&#39;'));

export class UfmEmbedDialogElement extends LitElement {
  static override properties = {
    state: { attribute: false },
    stateWithUnused: { attribute: false },
    _options: { state: true },
    _copied: { state: true },
  };

  /** What's in the playground, without values the template doesn't use. */
  state?: PlaygroundState;
  /** What's in the playground, with values the template doesn't use, if there are any. */
  stateWithUnused?: PlaygroundState;

  private _options: EmbedOptions = { showTemplate: true, editable: true, playground: true, icon: DEFAULT_ICON, script: true, unused: false, fixedVersion: inVersionFolder };
  private _copied = false;

  get #state() {
    return (this._options.unused && this.stateWithUnused) || this.state;
  }

  open() {
    this.shadowRoot?.querySelector('dialog')?.showModal();
    track('Embed dialog');
  }

  #close() {
    this.shadowRoot?.querySelector('dialog')?.close();
  }

  #set<K extends keyof EmbedOptions>(option: K, value: EmbedOptions[K]) {
    this._options = { ...this._options, [option]: value };
  }

  /** The kinds of value, if the template uses any properties. */
  get #kinds() {
    const kinds = this.#state?.kinds;
    return kinds && Object.keys(kinds).length ? kinds : undefined;
  }

  get #code() {
    if (!this.#state) return '';
    const { showTemplate, editable, playground, icon, script, fixedVersion } = this._options;
    const mode = this.#state.mode ?? 'block';
    const kinds = this.#kinds;
    const attributes = [
      fixedVersion ? `version="${MAJOR}"` : '',
      `template="${attributeValue(this.#state.template, '"')}"`,
      `values='${attributeValue(JSON.stringify(this.#state.values ?? {}), "'")}'`,
      // The kinds of value, so the embed gives the template values as the playground does
      kinds ? `kinds='${attributeValue(JSON.stringify(kinds), "'")}'` : '',
      mode === 'block' ? '' : `mode="${mode}"`,
      mode === 'block' && icon && icon !== DEFAULT_ICON ? `icon="${attributeValue(icon, '"')}"` : '',
      editable ? 'editable' : showTemplate ? 'show-template' : '',
      playground ? 'playground' : '',
    ].filter((a) => a);
    const element = `<ufm-preview ${attributes.join(' ')}></ufm-preview>`;
    return script ? `<script type="module" src="${location.origin}/embed.js"></script>\n\n${element}` : element;
  }

  async #copy() {
    await navigator.clipboard.writeText(this.#code);
    const { showTemplate, editable, playground, script, unused } = this._options;
    track('Copy embed code', { showTemplate: showTemplate || editable, editable, playground, script, unused: unused && !!this.stateWithUnused });
    this._copied = true;
    setTimeout(() => (this._copied = false), 2000);
  }

  override render() {
    const { showTemplate, editable, playground, icon, script, unused, fixedVersion } = this._options;
    const mode = this.state?.mode ?? 'block';
    return html`<dialog @click=${(e: Event) => e.target === e.currentTarget && this.#close()}>
      <uui-dialog-layout headline="Embed code">
        <p>Show what's in the playground on another page, like a blog post, with a live preview rendered by Umbraco's own UFM code.</p>

        <div class="options">
          <uui-toggle label="Show the template" .checked=${showTemplate || editable} ?disabled=${editable} @change=${(e: Event) => this.#set('showTemplate', (e.target as HTMLInputElement).checked)}></uui-toggle>
          <uui-toggle label="Let readers edit the template" .checked=${editable} @change=${(e: Event) => this.#set('editable', (e.target as HTMLInputElement).checked)}></uui-toggle>
          <uui-toggle label='Add an "Open in the UFM playground" link' .checked=${playground} @change=${(e: Event) => this.#set('playground', (e.target as HTMLInputElement).checked)}></uui-toggle>
          <uui-toggle
            label="Always use Umbraco ${MAJOR}, rather than the latest version"
            .checked=${fixedVersion}
            @change=${(e: Event) => this.#set('fixedVersion', (e.target as HTMLInputElement).checked)}></uui-toggle>
          <uui-toggle label="Include the script (once per page)" .checked=${script} @change=${(e: Event) => this.#set('script', (e.target as HTMLInputElement).checked)}></uui-toggle>
          ${this.stateWithUnused
            ? html`<uui-toggle
                label="Include properties the template doesn't use"
                .checked=${unused}
                @change=${(e: Event) => this.#set('unused', (e.target as HTMLInputElement).checked)}></uui-toggle>`
            : nothing}
          ${mode === 'block'
            ? html`<label class="icon">
                <span>Block icon</span>
                <uui-input label="Block icon" .value=${icon} placeholder=${DEFAULT_ICON} @input=${(e: Event) => this.#set('icon', (e.target as HTMLInputElement).value)}>
                  <umb-icon slot="prepend" name=${icon || DEFAULT_ICON}></umb-icon>
                </uui-input>
              </label>`
            : nothing}
        </div>

        <h3>Preview</h3>
        ${this.#state
          ? html`<ufm-preview-core
              .template=${this.#state.template}
              .values=${this.#state.values}
              .kinds=${this.#kinds}
              .mode=${mode}
              .icon=${icon || DEFAULT_ICON}
              .showTemplate=${showTemplate}
              .editable=${editable}
              .playground=${playground}></ufm-preview-core>`
          : nothing}

        <h3>Code</h3>
        <pre class="code"><code>${this.#code}</code></pre>

        <uui-button slot="actions" label="Close" @click=${this.#close}></uui-button>
        <uui-button slot="actions" look="primary" color="positive" label=${this._copied ? 'Copied!' : 'Copy code'} .state=${this._copied ? 'success' : undefined} @click=${this.#copy}></uui-button>
      </uui-dialog-layout>
    </dialog>`;
  }

  static override styles = css`
    dialog {
      width: min(760px, calc(100% - 32px));
      max-height: calc(100vh - 64px);
      padding: 0;
      border: none;
      border-radius: var(--uui-border-radius-3, 15px);
      box-shadow: var(--uui-shadow-depth-5);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
    }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.4);
    }
    uui-dialog-layout {
      display: block;
    }
    p {
      margin-top: 0;
    }
    .options {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
    }
    .icon {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    .icon uui-input {
      width: 240px;
    }
    .icon umb-icon {
      margin: 0 var(--uui-size-space-2) 0 var(--uui-size-space-3);
    }
    h3 {
      margin: var(--uui-size-space-5) 0 var(--uui-size-space-2);
      font-size: 1rem;
    }
    .code {
      margin: 0;
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface-alt);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 13px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 200px;
      overflow: auto;
    }
  `;
}

customElements.define('ufm-embed-dialog', UfmEmbedDialogElement);

declare global {
  interface HTMLElementTagNameMap {
    'ufm-embed-dialog': UfmEmbedDialogElement;
  }
}
