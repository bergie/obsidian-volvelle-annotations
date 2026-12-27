/**
 * UTF-8 byte <-> Unicode code point index mapping over a raw text string.
 * The sidecar `offset:` fields are UTF-8 byte ranges (§11.4) while CodeMirror
 * works in JS character positions; this module bridges the two.
 */

/**
 * @typedef {Object} ByteMap
 * @property {number} byteLength - Total UTF-8 byte length of the text.
 * @property {(i: number) => number} charToByte
 * @property {(byteOffset: number) => number} byteToChar
 */

/**
 * Build a byte map for the given text. O(n) time, O(n) memory; cache one
 * per document load (see VolvelleAnnotations#computeSpans).
 *
 * @param {string} text
 * @returns {ByteMap}
 */
export function createByteMap(text) {
	const n = text.length;
	const prefix = new Uint32Array(n + 1);
	let b = 0;
	let i = 0;
	while (i < n) {
		const code = /** @type {number} */ (text.codePointAt(i));
		const units = code > 0xffff ? 2 : 1;
		const bytes = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
		prefix[i] = b;
		if (units === 2 && i + 1 <= n) prefix[i + 1] = b; // low surrogate shares the byte start
		b += bytes;
		i += units;
	}
	prefix[n] = b;

	return {
		byteLength: b,
		/**
		 * @param {number} index - Code point index (JS string index).
		 * @returns {number} UTF-8 byte offset.
		 */
		charToByte(index) {
			const clamped = Math.max(0, Math.min(index, n));
			return prefix[clamped];
		},
		/**
		 * @param {number} byteOffset - UTF-8 byte offset.
		 * @returns {number} Code point index of the character containing the byte.
		 */
		byteToChar(byteOffset) {
			if (byteOffset <= 0) return 0;
			if (byteOffset >= b) return n;
			// Binary search: last index whose byte start is <= byteOffset.
			let lo = 0;
			let hi = n;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				if (prefix[mid] <= byteOffset) {
					lo = mid;
				} else {
					hi = mid - 1;
				}
			}
			return lo;
		},
	};
}
