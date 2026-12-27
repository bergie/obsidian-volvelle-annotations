/**
 * 64-bit FNV-1a hash (reader.md §11.3).
 * Offset basis 0xcbf29ce484222325, prime 0x100000001b3.
 * Input is treated as UTF-8 bytes; output is 16 lowercase hex characters.
 * Uses Math.imul-based 32-bit arithmetic pairs since Uxn-sized hosts have
 * no BigInt-free 64-bit multiply; here BigInt precision is fine for hosts.
 */

import { bytesFromText } from './normalize.js';

const MASK64 = (1n << 64n) - 1n;

/**
 * @param {Uint8Array} bytes
 * @returns {string} 16 lowercase hex characters
 */
export function fnv1a64Bytes(bytes) {
	let hash = 0xcbf29ce484222325n;
	for (const byte of bytes) {
		hash ^= BigInt(byte);
		hash = (hash * 0x100000001b3n) & MASK64;
	}
	return hash.toString(16).padStart(16, '0');
}

/**
 * Hash a text string (UTF-8 encoded) with FNV-1a 64.
 *
 * @param {string} text
 * @returns {string}
 */
export function fnv1a64(text) {
	return fnv1a64Bytes(bytesFromText(text));
}

/**
 * Annotation id (reader.md §11.3): `h-` + fnv1a64(work_uri + "\0" + normalize(anchor)).
 * For whole-document unanchored notes the `created:` timestamp substitutes for
 * the normalized anchor.
 *
 * @param {string} workUri
 * @param {string} anchorText - Normalized anchor text, or created timestamp for flyleaf notes.
 * @returns {string}
 */
export function annotationId(workUri, anchorText) {
	return 'h-' + fnv1a64(workUri + '\0' + anchorText);
}

/**
 * Agent marginalia id (reader.md §11.3): `m-<YYYYMMDD>-<seq>`.
 *
 * @param {Date} [now]
 * @param {number} [seq] Run-local sequence number.
 * @returns {string}
 */
export function agentId(now = new Date(), seq = 0) {
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, '0');
	const d = String(now.getDate()).padStart(2, '0');
	return `m-${y}${m}${d}-${seq}`;
}
