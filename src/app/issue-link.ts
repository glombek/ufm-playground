/** Where issues with the playground are reported. */
export const ISSUES_URL = 'https://github.com/glombek/ufm-playground/issues/new';

/** GitHub turns away (or truncates) much longer URLs, so longer examples are left for the reporter to paste. */
export const MAX_ISSUE_URL_LENGTH = 8000;

/** Why an example isn't in an issue: it would make the URL too long, or it's from a real site (via the bookmarklet). */
export type NoExampleReason = 'too-long' | 'from-site';

const PRIVATE = "Please make sure it doesn't contain any private information.";

const NO_EXAMPLE: Record<NoExampleReason, string> = {
  'too-long': `Your example is too long to include automatically. If you're happy to share it, use "Copy link" in the playground and paste the link here. ${PRIVATE}`,
  'from-site': `Your example came from your Umbraco site, so it isn't included automatically. If you're happy to share it, use "Copy link" in the playground and paste the link here. ${PRIVATE}`,
};

/**
 * The body of a new issue, with the Umbraco version and a link to the example, or (if there's no
 * example link) a note saying why and asking for it to be pasted.
 */
export function issueBody(version: string, example: string | undefined, reason: NoExampleReason = 'too-long') {
  return [
    '<!-- Describe the problem here: what you expected to see, and what you saw instead. -->',
    '',
    '',
    `**Umbraco version:** ${version}`,
    example
      ? `**Example:** ${example}\n<!-- The example link above contains your template and values, and will be public once you submit this issue. To keep it out of the issue, delete the link before submitting. ${PRIVATE} -->`
      : `**Example:** <!-- ${NO_EXAMPLE[reason]} -->`,
    '',
  ].join('\n');
}

/**
 * A link to report an issue, with the body filled in: the Umbraco version and the link to the
 * example, or a note asking for the link to be pasted if there's no example link (`example` is
 * undefined, as it's from a real site) or it would make the URL too long.
 */
export function issueUrl(version: string, example: string | undefined) {
  const url = (body: string) => `${ISSUES_URL}?body=${encodeURIComponent(body)}`;
  if (example === undefined) return url(issueBody(version, undefined, 'from-site'));
  const withExample = url(issueBody(version, example));
  return withExample.length <= MAX_ISSUE_URL_LENGTH ? withExample : url(issueBody(version, undefined, 'too-long'));
}
