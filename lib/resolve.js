/**
 * Anchor resolution (reader.md §11.6).
 *
 * Fast path: a record whose `doc_hash` matches the current document hash and
 * carries `offset` is verified by slicing the byte range and comparing
 * normalize(slice) to normalize(anchor) — O(1).
 * Fallback: search the normalized document stream for normalize(anchor),
 * scoring candidates against normalize(prefix)/normalize(suffix), then map
 * the matched normalized span back to raw byte offsets through the
 * normalization offset map (so anchors survive line breaks and markup).
 * Records whose anchor matches nothing resolve flagged `[unanchored]`,
 * retained and never dropped.
 */

import { fnv1a64, fnv1a64Bytes } from "./hash.js";
import { bytesFromText, normalize, normalizeWithMap } from "./normalize.js";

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
 * @property {number} length - Byte length of the anchor span.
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
	const unanchored = {
		id: rec.id,
		start: -1,
		length: 0,
		via: "unanchored",
		record: rec,
	};
	if (!rec.anchor) return unanchored;

	const docText = new TextDecoder().decode(docBytes);
	const normAnchor = normalize(rec.anchor);
	if (!normAnchor) return unanchored;

	if (rec.doc_hash && rec.offset && rec.doc_hash === currentDocHash) {
		// Fast path: O(1) slice verification
		const [startStr, lengthStr] = rec.offset.split(",");
		const start = Number.parseInt(startStr, 10);
		const length = Number.parseInt(lengthStr, 10);
		if (
			Number.isFinite(start) &&
			Number.isFinite(length) &&
			start >= 0 &&
			start + length <= docBytes.length
		) {
			const slice = new TextDecoder().decode(
				docBytes.subarray(start, start + length),
			);
			if (normalize(slice) === normAnchor) {
				return { id: rec.id, start, length, via: "fast", record: rec };
			}
		}
	}

	// Fallback: normalized-stream search + context scoring.
	const { text: normDoc, offsets } = normalizeWithMap(docText);
	const match = findInNormalized(normDoc, normAnchor, rec.prefix, rec.suffix);
	if (match === null) return unanchored;

	const start = offsets[match.start];
	const end = offsets[match.end]; // byte offset just past the matched span
	return {
		id: rec.id,
		start,
		length: end - start,
		via: "fallback",
		record: rec,
	};
}

/**
 * Find normalized anchor inside a normalized document. When the anchor is
 * ambiguous (appears multiple times), score candidates by comparing
 * normalized prefix/suffix context around each occurrence; the best score
 * wins, and without any context the first occurrence wins.
 *
 * @param {string} normDoc - Whole document, normalized.
 * @param {string} normAnchor - Anchor, normalized.
 * @param {string} [prefix] - Context before the anchor (raw text, normalized here).
 * @param {string} [suffix] - Context after the anchor (raw text, normalized here).
 * @returns {{ start: number, end: number } | null} Indices into `normDoc`;
 *   `end` is exclusive.
 */
export function findInNormalized(normDoc, normAnchor, prefix, suffix) {
	if (!normAnchor) return null;
	// Matching and context scoring are case-insensitive: normalized anchors
	// survive edition differences that change capitalization.
	const doc = normDoc.toLowerCase();
	const needle = normAnchor.toLowerCase();
	const normPrefix = prefix ? normalize(prefix).toLowerCase() : null;
	const normSuffix = suffix ? normalize(suffix).toLowerCase() : null;
	/** @type {{ start: number, end: number, score: number } | null} */
	let best = null;
	let from = 0;
	for (;;) {
		const idx = doc.indexOf(needle, from);
		if (idx === -1) break;
		const end = idx + needle.length;
		let score = 0;
		if (normPrefix) {
			const ctxBefore = doc
				.slice(Math.max(0, idx - normPrefix.length), idx)
				.trim();
			if (ctxBefore === normPrefix) score += 1;
		}
		if (normSuffix) {
			const ctxAfter = doc.slice(end, end + normSuffix.length).trim();
			if (ctxAfter === normSuffix) score += 1;
		}
		if (!best || score > best.score) {
			// Highest context score wins; indexOf finds earliest first.
			best = { start: idx, end, score };
		}
		from = end;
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
export { annotationId as deriveId } from "./hash.js";

/**
 * Compute the composer fields (§11.8) for a captured anchor: normalized
 * anchor, UTF-8 byte `offset`, `prefix`/`suffix` context (16-24 chars), and
 * `doc_hash` of the raw source.
 *
 * @param {string} rawSourceText
 * @param {string} anchorRaw - The raw anchor text as captured by the user.
 * @returns {{ doc_hash: string, offset: string, anchor: string, normalized: string, prefix: string, suffix: string }}
 */
export function computeAnchorFields(rawSourceText, anchorRaw) {
	const idx = rawSourceText.indexOf(anchorRaw);
	const before = idx === -1 ? "" : rawSourceText.slice(0, idx);
	const after = idx === -1 ? "" : rawSourceText.slice(idx + anchorRaw.length);
	const prefix = normalize(before).slice(-24);
	const suffix = normalize(after).slice(0, 24);
	const offset = computeOffsetField(rawSourceText, anchorRaw);
	return {
		doc_hash: fnv1a64(rawSourceText),
		offset: offset ?? "",
		anchor: anchorRaw,
		normalized: normalize(anchorRaw),
		prefix,
		suffix,
	};
}
