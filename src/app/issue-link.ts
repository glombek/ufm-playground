/** Where issues with the playground are reported. */
export const ISSUES_URL = 'https://github.com/glombek/ufm-playground/issues/new';

/** GitHub turns away (or truncates) much longer URLs, so longer examples are left for the reporter to paste. */
export const MAX_ISSUE_URL_LENGTH = 8000;

/** The body of a new issue, with the Umbraco version and a link to the example (if there's one). */
export function issueBody(version: string, example?: string) {
  return [
    '<!-- Describe the problem here: what you expected to see, and what you saw instead. -->',
    '',
    '',
    `**Umbraco version:** ${version}`,
    example
      ? `**Example:** ${example}\n<!-- The example link above contains your template and values. You can remove it if you'd rather not share it, but please make sure it doesn't contain any private information. -->`
      : `**Example:** <!-- Your example is too long to include automatically. Use "Copy link" in the playground and paste it here, if you're happy to share it. Please make sure it doesn't contain any private information. -->`,
    '',
  ].join('\n');
}

/**
 * A link to report an issue, with the body filled in: the Umbraco version and the link to the
 * example, or (if that would make the URL too long) a note asking for the link to be pasted.
 */
export function issueUrl(version: string, example: string) {
  const url = (body: string) => `${ISSUES_URL}?body=${encodeURIComponent(body)}`;
  const withExample = url(issueBody(version, example));
  return withExample.length <= MAX_ISSUE_URL_LENGTH ? withExample : url(issueBody(version));
}
