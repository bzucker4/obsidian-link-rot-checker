/** Finding the web links in one note's text. Pure functions with no Obsidian APIs. */

export interface FoundLink {
	/** The URL as written in the note. */
	url: string;
	/** Offset of the first character of the URL in the note text. */
	start: number;
	/** Offset just past the last character of the URL. */
	end: number;
	/** 1-based line number. */
	line: number;
}

// Code fence opener: matches "```js" and "  ~~~~", rejects "``x" and "text ```".
// https://regex101.com/?regex=%5E%5Cs*(%60%7B3%2C%7D%7C~%7B3%2C%7D)&testString=%60%60%60js
const FENCE = /^\s*(`{3,}|~{3,})/;
// Inline code on one line: matches "`https://a.com`", rejects a lone "`".
// https://regex101.com/?regex=%60%5B%5E%60%5Cn%5D*%60&testString=see%20%60https%3A%2F%2Fa.com%60%20here
const INLINE_CODE = /`[^`\n]*`/g;
// Obsidian comment, on one line or several: matches "%%https://hidden.com%%", rejects a lone "%%".
// https://regex101.com/?regex=%25%25%5B%5Cs%5CS%5D*%3F%25%25&testString=a%20%25%25https%3A%2F%2Fhidden.com%25%25%20b
const COMMENT = /%%[\s\S]*?%%/g;
// A web address up to the first space, quote, angle bracket, pipe, square or curly bracket:
// matches "https://a.com/x," and "https://b.org/y)" in "[t](https://b.org/y)", rejects "ftp://a.com" and "http:/a".
// https://regex101.com/?regex=https%3F%3A%5C%2F%5C%2F%5B%5E%5Cs%3C%3E%22'%60%7C%5C%5B%5C%5D%7B%7D%5D%2B&testString=see%20https%3A%2F%2Fa.com%2Fx%2C%20and%20%5Bt%5D(https%3A%2F%2Fb.org%2Fy)
const URL_PATTERN = /https?:\/\/[^\s<>"'`|[\]{}]+/g;
// Sentence punctuation and emphasis marks at the end of a URL: matches "." and "**" in "https://a.com**", rejects "/" and "x".
// https://regex101.com/?regex=%5B.%2C%3B%3A!%3F*_~'%22%5D%2B%24&testString=https%3A%2F%2Fa.com%2Fx).
const TRAILING_PUNCTUATION = /[.,;:!?*_~'"]+$/;
// Any character but a line break, for blanking out code while keeping line breaks: matches "a", rejects "\n".
// https://regex101.com/?regex=%5B%5E%5Cn%5D&testString=ab
const NOT_NEWLINE = /[^\n]/g;
// Separators in a list setting: matches "," and a line break, rejects ";" and " ".
// https://regex101.com/?regex=%5B%2C%5Cn%5D&testString=a.com%2C%20b.org
const LIST_SEPARATOR = /[,\n]/;

const blank = (text: string) => text.replace(NOT_NEWLINE, ' ');

/** Blank out fenced code blocks, keeping the text the same length so offsets still match. */
function blankFences(text: string): string {
	const lines = text.split('\n');
	const result = lines.reduce<{ out: string[]; fence: string | null }>(
		(state, line) => {
			const marker = FENCE.exec(line)?.[1] ?? null;
			if (state.fence === null) {
				return marker === null ? { out: [...state.out, line], fence: null } : { out: [...state.out, blank(line)], fence: marker };
			}
			const closes = marker !== null && marker[0] === state.fence[0] && marker.length >= state.fence.length;
			return { out: [...state.out, blank(line)], fence: closes ? null : state.fence };
		},
		{ out: [], fence: null },
	);
	return result.out.join('\n');
}

/** The note text with code blocks, inline code and comments blanked out, so links inside them are not found. */
export function maskIgnored(text: string): string {
	return blankFences(text).replace(COMMENT, blank).replace(INLINE_CODE, blank);
}

const count = (text: string, char: string) => text.split(char).length - 1;

/**
 * Drop characters that end a sentence rather than the URL: trailing punctuation, and a closing
 * bracket with no opening one in the URL, as in "(see https://a.com/x)". Keeps "https://en.wikipedia.org/wiki/Foo_(bar)".
 */
export function trimUrl(raw: string): string {
	const withoutPunctuation = raw.replace(TRAILING_PUNCTUATION, '');
	const unbalanced = withoutPunctuation.endsWith(')') && count(withoutPunctuation, ')') > count(withoutPunctuation, '(');
	const trimmed = unbalanced ? withoutPunctuation.slice(0, -1) : withoutPunctuation;
	return trimmed === raw ? raw : trimUrl(trimmed);
}

/** The smallest URL worth checking: "https://" and at least a host. */
const MIN_URL_LENGTH = 'https://a'.length;

/** Every web link in a note, in order. Links in code and comments are left out. Frontmatter values are included. */
export function extractLinks(text: string): FoundLink[] {
	const masked = maskIgnored(text);
	return Array.from(masked.matchAll(URL_PATTERN))
		.map((match) => ({ url: trimUrl(match[0]), start: match.index }))
		.filter(({ url }) => url.length >= MIN_URL_LENGTH)
		.map(({ url, start }) => ({ url, start, end: start + url.length, line: count(text.slice(0, start), '\n') + 1 }));
}

/**
 * Replace every link to `from` with `to`, at the same places extractLinks finds them, so a longer URL
 * that starts the same way is left alone and links in code stay as they are.
 */
export function replaceLink(text: string, from: string, to: string): { text: string; count: number } {
	const hits = extractLinks(text).filter((link) => link.url === from);
	const replaced = hits.reduceRight((current, link) => current.slice(0, link.start) + to + current.slice(link.end), text);
	return { text: replaced, count: hits.length };
}

/** The host of a URL, lowercase, or null when it can't be parsed. */
export function hostOf(url: string): string | null {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return null;
	}
}

/** Whether a URL's host is one of the domains, or a subdomain of one. */
export function isIgnoredHost(url: string, domains: readonly string[]): boolean {
	const host = hostOf(url);
	if (host === null) return false;
	return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** Split a comma- or line-separated setting into lowercase entries. */
export function splitList(value: string): string[] {
	return value
		.split(LIST_SEPARATOR)
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry !== '');
}
