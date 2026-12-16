/**
 * Stand-in for the `umbContentName`, `umbMemberName`, `umbElementName` and `umbLink` components. The
 * real ones look picked items up with the Management API; this looks the keys the playground made up
 * for its placeholder names up instead (see `picked.ts`), so `[{ "type": "document", "unique": "…" }]`
 * or `[{ "name": "Make an enquiry", "url": "/contact" }]` renders as the real thing would. Plain names
 * (`"Contact us"`, `["Contact us", "About us"]`) are shown as they are.
 */
import { UmbUfmComponentBase, UmbUfmElementBase, UMB_UFM_RENDER_CONTEXT } from '@umbraco-cms/backoffice/ufm';
import type { UfmToken } from '@umbraco-cms/backoffice/ufm';
import { pickedNames } from './picked.js';

export class UfmPlaceholderNameComponentApi extends UmbUfmComponentBase {
  render(token: UfmToken) {
    if (!token.text) return;
    // `super`, not `this`, as Marked rebinds `this` when calling render()
    const attributes = super.getAttributes(token.text);
    return `<ufm-placeholder-name ${attributes}></ufm-placeholder-name>`;
  }
}

export { UfmPlaceholderNameComponentApi as api };

export class UfmPlaceholderNameElement extends UmbUfmElementBase {
  static override properties = { alias: { type: String } };
  alias?: string;

  constructor() {
    super();
    this.consumeContext(UMB_UFM_RENDER_CONTEXT, (context) => {
      this.observe(
        context?.value,
        (value) => {
          const picked = this.alias && value && typeof value === 'object' ? (value as Record<string, unknown>)[this.alias] : value;
          this.value = pickedNames(picked).join(', ');
        },
        'observeValue',
      );
    });
  }
}

if (!customElements.get('ufm-placeholder-name')) customElements.define('ufm-placeholder-name', UfmPlaceholderNameElement);
