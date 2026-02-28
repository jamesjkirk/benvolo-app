/**
 * htmlUtils.ts
 *
 * Strips HTML tags and decodes common HTML entities from strings.
 * Used to clean description fields from federal grant APIs (NIH, NSF, etc.)
 * that embed raw HTML markup, ensuring clean plain text is stored in the DB
 * and passed to the Gemini embedding model.
 */

// Common HTML entities found in federal grant descriptions
const ENTITY_MAP: Record<string, string> = {
  '&amp;':    '&',
  '&lt;':     '<',
  '&gt;':     '>',
  '&quot;':   '"',
  '&#39;':    "'",
  '&apos;':   "'",
  '&nbsp;':   ' ',
  '&rsquo;':  '\u2019',
  '&lsquo;':  '\u2018',
  '&rdquo;':  '\u201d',
  '&ldquo;':  '\u201c',
  '&mdash;':  '\u2014',
  '&ndash;':  '\u2013',
  '&hellip;': '\u2026',
  '&bull;':   '\u2022',
  '&middot;': '\u00b7',
};

/**
 * Strip HTML tags and decode entities from a string.
 * Returns the input unchanged if it contains no HTML.
 */
export function stripHtml(html: string): string {
  if (!html || !html.includes('<')) return html;

  return html
    // Remove HTML tags (including multi-line tags)
    .replace(/<[^>]+>/g, ' ')
    // Decode named entities from our map
    .replace(/&[a-z]+;/gi, match => ENTITY_MAP[match] ?? ' ')
    // Decode numeric entities (e.g. &#160; or &#x00A0;)
    .replace(/&#x?[0-9a-f]+;/gi, ' ')
    // Normalize whitespace (collapse multiple spaces, tabs, newlines)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
