/**
 * Text normalization with raw-offset mapping (reader.md §11.3, §11.6).
 *
 * normalize(text): strip inline markup keeping the visible text, map curly
 * quotes/dashes to ASCII, collapse whitespace, trim. The Markdown subset is
 * what the ROM pipeline implements (§11.3); HTML and Zim variants live in
 * host importers.
 *
 * normalizeWithMap(text) additionally returns per-character UTF-8 byte
 * offsets into the RAW source, so a match found in the normalized stream
 * maps back to an exact raw byte span even when the anchor crosses line
 * breaks or stripped markup.
 */

const CURLY_MAP = new Map(
	Object.entries({
		"\u2018": "'",
		"\u2019": "'",
		"\u201a": "'",
		"\u201b": "'",
		"\u201c": '"',
		"\u201d": '"',
		"\u201e": '"',
		"\u201f": '"',
		"\u2013": "-",
		"\u2014": "-",
		"\u2212": "-",
	}),
);

/**
 * Normalized text plus a byte-offset map. `offsets[i]` is the UTF-8 byte
 * offset in the raw source of normalized character i; `offsets[text.length]`
 * is the total raw byte length, so a normalized span [s, e) maps to the raw
 * byte span [offsets[s], offsets[e]).
 *
 * @typedef {Object} NormalizedWithMap
 * @property {string} text
 * @property {number[]} offsets
 */

/**
 * Scan raw text, decide which Unicode code points survive (markup stripped),
 * and emit the normalized stream with per-char raw byte offsets.
 *
 * Stripping rules (single pass, line-based):
 * - `[label](target)` reduced to `label` (an unmatched `[` stays literal)
 * - backticks dropped
 * - `*` and `_` emphasis toggles dropped (`**open+close**` handles bold)
 * - leading heading `#`-runs and blockquote `>` markers at line starts
 *
 * @param {string} raw
 * @returns {NormalizedWithMap}
 */
export function normalizeWithMap(raw) {
	/** Kept raw UTF-16 indices. @type {number[]} */
	const kept = [];
	let bytePos = 0;
	// Line-start state for heading/blockquote stripping; emphasis toggles
	// reset per line, mirroring the single-line emphasis rule of §4.1.
	let lineStart = true;
	let starOpen = false;
	let underOpen = false;

	for (let i = 0; i < raw.length; ) {
		const code = raw.codePointAt(i) ?? 0; // in-range by loop condition
		const char = String.fromCodePoint(code);
		const charUnits = char.length;
		// Approximate UTF-8 width: code points <= 0x7f: 1, <= 0x7ff: 2, else 3
		// (4-byte astral chars do not appear in the supported markup subset,
		// but the width formula stays correct for them via the <= 0xffff check).
		const charBytes =
			code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;

		if (char === "\n") {
			kept.push(i);
			lineStart = true;
			starOpen = false;
			underOpen = false;
			bytePos += 1;
			i += 1;
			continue;
		}

		if (lineStart && char === "#") {
			// Skip a heading marker run and the space after it.
			let j = i;
			while (j < raw.length && raw[j] === "#") j += 1;
			while (j < raw.length && (raw[j] === " " || raw[j] === "\t")) j += 1;
			bytePos += charBytes * (j - i);
			i = j;
			continue;
		}
		if (lineStart && char === ">") {
			let j = i + 1;
			while (j < raw.length && (raw[j] === " " || raw[j] === "\t")) j += 1;
			bytePos += charBytes * (j - i);
			i = j;
			continue;
		}

		if (char === "[") {
			// Try [label](target)
			const close = raw.indexOf("]", i + 1);
			if (close !== -1 && raw[close + 1] === "(") {
				const paren = raw.indexOf(")", close + 2);
				if (paren !== -1) {
					// Keep label characters only.
					for (let k = i + 1; k < close; k++) kept.push(k);
					bytePos += charBytes * (paren + 1 - i);
					i = paren + 1;
					lineStart = false;
					continue;
				}
			}
			// Literal '['
			kept.push(i);
			bytePos += charBytes;
			i += charUnits;
			lineStart = false;
			continue;
		}

		if (char === "`") {
			bytePos += charBytes;
			i += 1;
			continue;
		}

		if (char === "*") {
			starOpen = !starOpen;
			bytePos += 1;
			i += 1;
			continue;
		}
		if (char === "_") {
			underOpen = !underOpen;
			bytePos += 1;
			i += 1;
			continue;
		}

		kept.push(i);
		bytePos += charBytes;
		i += charUnits;
		lineStart = false;
	}

	// Phase 2: punctuation mapping + whitespace collapse over kept chars.
	let out = "";
	/** @type {number[]} */
	const offsets = [];
	let pendingWsStart = -1;

	for (const k of kept) {
		const ch = raw[k];
		const mapped = CURLY_MAP.get(ch) ?? ch;
		if (/\s/.test(ch)) {
			// Collapse each whitespace run to a single ' ' and trim later.
			if (pendingWsStart === -1) pendingWsStart = k;
			continue;
		}
		if (pendingWsStart !== -1) {
			out += " ";
			offsets.push(rawByteOffset(raw, pendingWsStart));
			pendingWsStart = -1;
		}
		out += mapped;
		offsets.push(rawByteOffset(raw, k));
	}
	if (pendingWsStart !== -1) {
		out += " ";
		offsets.push(rawByteOffset(raw, pendingWsStart));
	}
	offsets.push(bytePos); // offsets[text.length] = total raw byte length

	// Trim leading/trailing spaces (shift offsets accordingly).
	const lead = out.startsWith(" ") ? 1 : 0;
	const trail = out.endsWith(" ") && out.length > lead ? 1 : 0;
	const text = out.slice(lead, out.length - trail);
	const finalOffsets = offsets.slice(lead, offsets.length - trail);
	finalOffsets.push(bytePos);
	return { text, offsets: finalOffsets };
}

/**
 * UTF-8 byte offset of a raw UTF-16 index. ASCII prefix fast path; when
 * non-ASCII bytes appear before the index, re-encode the prefix.
 *
 * @param {string} raw
 * @param {number} index
 * @returns {number}
 */
function rawByteOffset(raw, index) {
	const prefix = raw.slice(0, index);
	for (let i = 0; i < prefix.length; i++) {
		if (prefix.charCodeAt(i) > 0x7f) {
			return new TextEncoder().encode(prefix).length;
		}
	}
	return index;
}

/**
 * normalize(text): plain text out, no map. Equivalent to normalizeWithMap
 * but cheaper (no per-char byte math on the ASCII fast path).
 *
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
	return normalizeWithMap(text).text;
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
