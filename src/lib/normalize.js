/**
 * Text normalization (reader.md §11.3). Strips inline markup, maps
 * typographic punctuation to ASCII, collapses whitespace. Runs over plain
 * strings so the same normalized stream comes out of every file edition.
 */

const CURLY_MAP = typeof Map === 'undefined' ? null : new Map(Object.entries({
	'\u2018': "'",
	'\u2019': "'",
	'\u201a': "'",
	'\u201b': "'",
	'\u201c': '"',
	'\u201d': '"',
	'\u201e': '"',
	'\u201f': '"',
	'\u2013': '-',
	'\u2014': '-',
	'\u2212': '-',
}));

/**
 * Map curly single/double quotes to ASCII and en/em dashes to '-'. Pure
 * character-class pass, no regex allocation on the hot path.
 *
 * @param {string} text
 * @returns {string}
 */
function mapPunctuation(text) {
	let out = '';
	for (const ch of text) {
		const mapped = CURLY_MAP && CURLY_MAP.get(ch);
		out += mapped === undefined ? ch : mapped;
	}
	return out;
}

/**
 * normalize(text): strip markup, keep the visible text.
 *
 * Markdown subset per §11.3 (`*`/`_` emphasis, backticks, heading markers,
 * blockquote markers, `[label](target)` -> label). URLs are not stripped.
 * Then punctuation mapping + whitespace collapse + trim.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
	let s = text;
	// Reduce [label](target) to label, including title-variant syntax.
	s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
	// Markdown inline code: backticks
	s = s.replace(/`+/g, '');
	// Emphasis markers, non-greedy across a single line
	s = s.replace(/(^|\W)[*_]([^*_\n]+?)[*_](?=\W|$)/g, '$1$2');
	// Heading markers at line starts (# through ######)
	s = s.replace(/^\s*#{1,6}\s+/gm, '');
	// Blockquote markers
	s = s.replace(/^[ \t]*>[ ]?/gm, '');
	// Punctuation normalization
	s = mapPunctuation(s);
	// Whitespace collapse, trim
	s = s.replace(/\s+/g, ' ').trim();
	return s;
}

/**
 * Encode a text string into UTF-8 bytes.
 *
 * @param {string} text
 * @returns {Uint8Array}
 */
export function bytesFromText(text) {
	return new TextEncoder().encode(text);
}

/**
 * Decode UTF-8 bytes into a text string.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function textFromBytes(bytes) {
	return new TextDecoder().decode(bytes);
}
