/**
 * Anchor resolution (reader.md §11.6).
 *
 * Fast path: a record whose `doc_hash` matches the current document hash and
 * carries `offset` is verified by slicing the byte range and comparing
 * normalize(slice) to normalize(anchor) — O(1).
 * Fallback: search the normalized document stream for normalize(anchor),
 * scoring candidates against normalize(prefix)/normalize(suffix).
 * Records whose anchor matches nothing resolve flagged `[unanchored]`,
 * retained and never dropped.
 */

import { fnv1a64Bytes, fnv1a64 } from './hash.js';
import { normalize, bytesFromText } from './normalize.js';

/**
 * Compute the doc_hash of a raw source byte stream (§11.3).
 *
 * @param {Uint8Array} fileBytes
 * @returns {string} 16 lowercase hex characters
 */
export function computeDocHash(fileBytes) {
	return fnv1a64Bytes(fileBytes);
}

/**
 * Build the §11.4 `offset:` field value from a plain-text index.
 * `offset` is the `start,length` UTF-8 byte range of `anchor` within `plain`.
 *
 * @param {string} plain - The raw source text.
 * @param {string} anchor - The anchor text to locate in plain text.
 * @returns {string | null} e.g. `14820,16`, or null when not found.
 */
export function computeOffsetField(plain, anchor) {
	const idx = plain.indexOf(anchor);
	if (idx === -1) return null;
	const start = bytesFromText(plain.slice(0, idx)).length;
	const length = bytesFromText(anchor).length;
	return `${start},${length}`;
}

/**
 * @typedef {Object} AnnotationRecord
 * @property {string} id
 * @property {string} [author]
 * @property {string} [created]
 * @property {string} [offset]
 * @property {string} [doc_hash]
 * @property {string} [prefix]
 * @property {string} [anchor]
 * @property {string} [suffix]
 * @property {string} [kind]
 * @property {string} [body]
 * @property {string} [section]
 */

/**
 * @typedef {Object} ResolvedSpan
 * @property {string} id
 * @property {number} start - Byte offset in the source.
 * @property {number} length - Byte length of the anchor.
 * @property {'fast' | 'fallback' | 'unanchored'} via - Resolution path taken.
 * @property {AnnotationRecord} record
 */

/**
 * Resolve one annotation record against a document byte stream (§11.6
 * load-time resolution). Never mutates the record; never drops it.
 *
 * @param {AnnotationRecord} rec
 * @param {Uint8Array} docBytes - Raw source file bytes.
 * @param {string} currentDocHash - fnv1a64 of `docBytes`.
 * @returns {ResolvedSpan}
 */
export function resolveAnnotation(rec, docBytes, currentDocHash) {
	/** @type {ResolvedSpan} */
	const unanchored = { id: rec.id, start: -1, length: 0, via: 'unanchored', record: rec };
	if (!rec.anchor) return unanchored;

	const docText = new TextDecoder().decode(docBytes);
	const normAnchor = normalize(rec.anchor);

	if (rec.doc_hash && rec.offset && rec.doc_hash === currentDocHash) {
		// Fast path: O(1) slice verification
		const [startStr, lengthStr] = rec.offset.split(',');
		const start = Number.parseInt(startStr, 10);
		const length = Number.parseInt(lengthStr, 10);
		if (Number.isFinite(start) && Number.isFinite(length) && start + length <= docBytes.length) {
			const slice = new TextDecoder().decode(docBytes.subarray(start, start + length));
			if (normalize(slice) === normAnchor) {
				return { id: rec.id, start, length, via: 'fast', record: rec };
			}
		}
	}

	// Fallback: search the normalized document stream, scoring candidates
	// against prefix/suffix context (§11.6).
	const normDoc = normalize(docText);
	const match = findInNormalized(normDoc, normAnchor, rec.prefix, rec.suffix);
	if (match === null) return unanchored;

	// The fallback returns an index into the *normalized* stream. Map it back
	// to a byte offset in the raw stream using the raw anchor search from the
	// matched normalized location. Straightforward approach: search the raw
	// text for rec.anchor near the normalized match's proportional location.
	const proportion = normDoc.length > 0 ? match.start / normDoc.length : 0;
	const rawAnchorIdx = docText.indexOf(rec.anchor, Math.floor(proportion * docText.length));
	if (rawAnchorIdx === -1) {
		const rawAnchorIdx2 = docText.indexOf(rec.anchor);
		if (rawAnchorIdx2 === -1) return unanchored;
		const start2 = bytesFromText(docText.slice(0, rawAnchorIdx2)).length;
		return {
			id: rec.id,
			start: start2,
			length: bytesFromText(rec.anchor).length,
			via: 'fallback',
			record: rec,
		};
	}
	const start = bytesFromText(docText.slice(0, rawAnchorIdx)).length;
	return {
		id: rec.id,
		start,
		length: bytesFromText(rec.anchor).length,
		via: 'fallback',
		record: rec,
	};
}

/**
 * Find normalized anchor inside a normalized document. When the anchor is
 * ambiguous (appears multiple times), score candidates by comparing
 * normalized prefix/suffix context around each occurrence.
 *
 * @param {string} normDoc - Whole document, normalized.
 * @param {string} normAnchor - Anchor, normalized.
 * @param {string} [prefix] - Normalized context before.
 * @param {string} [suffix] - Normalized context after.
 * @returns {{ start: number, end: number } | null} Indices into `normDoc`.
 */
export function findInNormalized(normDoc, normAnchor, prefix, suffix) {
	if (!normAnchor) return null;
	/** @type {{ start: number, end: number, score: number } | null} */
	let best = null;
	let from = 0;
	for (;;) {
		const idx = normDoc.indexOf(normAnchor, from);
		if (idx === -1) break;
		const end = idx + normAnchor.length;
		let score = 0;
		if (prefix) {
			const normPrefix = normalize(prefix);
			const ctxBefore = normDoc.slice(Math.max(0, idx - normPrefix.length), idx).trim();
			if (ctxBefore === normPrefix) score += 1;
		}
		if (suffix) {
			const normSuffix = normalize(suffix);
			const ctxAfter = normDoc.slice(end, end + normSuffix.length).trim();
			if (ctxAfter === normSuffix) score += 1;
		}
		if (!best || score > best.score) {
			best = { start: idx, end, score };
		}
		from = end;
		if (prefix === undefined && suffix === undefined) {
			// No context to disambiguate - first occurrence wins.
			break;
		}
	}
	return best ? { start: best.start, end: best.end } : null;
}

/**
 * Resolve a whole set of annotation records. Convenience over
 * resolveAnnotation, computing the doc hash once.
 *
 * @param {AnnotationRecord[]} records
 * @param {Uint8Array} docBytes
 * @returns {{ docHash: string, spans: ResolvedSpan[] }}
 */
export function resolveAnnotations(records, docBytes) {
	const docHash = computeDocHash(docBytes);
	const spans = records.map((rec) => resolveAnnotation(rec, docBytes, docHash));
	return { docHash, spans };
}

/**
 * Compute an annotation id for anchor + work (§11.3).
 *
 * @param {string} workUri
 * @param {string} anchorPlain - Already-normalized anchor text or created timestamp.
 * @returns {string}
 */
export { annotationId as deriveId } from './hash.js';

/**
 * Compute the `doc_hash` and `offset` fields for a given anchor on a given
 * plain text source. Used by the composer when writing new records (§11.8).
 *
 * @param {string} workUri
 * @param {string} rawSourceText
 * @param {string} anchorRaw - The raw anchor text as captured by the user.
 * @returns {{ doc_hash: string, offset: string, anchor: string, normalized: string }}
 */
export function computeAnchorFields(workUri, rawSourceText, anchorRaw) {
	const idx = rawSourceText.indexOf(anchorRaw);
	const before = idx === -1 ? '' : rawSourceText.slice(0, idx);
	const after = idx === -1 ? '' : rawSourceText.slice(idx + anchorRaw.length);
	const prefix = normalize(before).slice(-24);
	const suffix = normalize(after).slice(0, 24);
	const offset = computeOffsetField(rawSourceText, anchorRaw);
	return {
		doc_hash: fnv1a64(bytesFromText(rawSourceText)),
		offset: offset ?? '',
		anchor: anchorRaw,
		normalized: normalize(anchorRaw),
		prefix,
		suffix,
		id: '',
		work: workUri,
	};
}
