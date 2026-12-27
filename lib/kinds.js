/**
 * Epistemic kind taxonomy and gutter glyphs (reader.md §11.5).
 * Glyphs are inline Tiny SVG (file_formats.md §4.6) so they render on any
 * theme and stay crisp in the 1-column gutter and the annotation index.
 */

/**
 * @typedef {Object} KindDef
 * @property {string} kind - Recfile token (`kind:` field).
 * @property {string} motivation - W3C Web Annotation `oa:Motivation`.
 * @property {string} label - Human-readable name.
 * @property {string} svg - Inline SVG body (viewBox 0 0 16 16).
 */

/** @type {KindDef[]} */
export const KIND_DEFS = [
	{
		kind: "highlight",
		motivation: "highlighting",
		label: "Highlight",
		svg: '<rect x="3" y="2" width="4" height="12" fill="currentColor"/>',
	},
	{
		kind: "comment",
		motivation: "commenting",
		label: "Comment",
		svg: '<path d="M2 3h12v8H8l-4 3v-3H2z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
	},
	{
		kind: "gloss",
		motivation: "describing",
		label: "Gloss",
		svg: '<path d="M2 5h12M2 11h12" stroke="currentColor" stroke-width="1.5"/><path d="M6 5v6M10 5v6" stroke="currentColor" stroke-width="1" opacity="0.6"/>',
	},
	{
		kind: "claim",
		motivation: "identifying",
		label: "Claim",
		svg: '<path d="M3 4h7v3H7l3 5H6L3 7z" fill="currentColor"/><circle cx="12.5" cy="4.5" r="2" fill="currentColor"/>',
	},
	{
		kind: "contra",
		motivation: "assessing",
		label: "Contra",
		svg: '<path d="M3 4h10M3 8h10M3 12h10" stroke="none"/><path d="M3 5h10M3 11h10" stroke="currentColor" stroke-width="1.5"/><path d="M12 3 4 13" stroke="currentColor" stroke-width="1.5"/>',
	},
	{
		kind: "question",
		motivation: "questioning",
		label: "Question",
		svg: '<path d="M5 5c0-2 6-2 6 0 0 1.5-2.5 1.5-2.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8.5" cy="12" r="1.2" fill="currentColor"/>',
	},
	{
		kind: "link",
		motivation: "linking",
		label: "Link",
		svg: '<path d="M4 5h8M4 5l2-2M4 5l2 2M12 11H4M12 11l-2-2M12 11l-2 2" fill="none" stroke="currentColor" stroke-width="1.5"/>',
	},
	{
		kind: "reply",
		motivation: "replying",
		label: "Reply",
		svg: '<path d="M6 4v4c0 3 2 4 6 4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 4 3 7M6 4l3 3" fill="none" stroke="currentColor" stroke-width="1.5"/>',
	},
];

const KIND_MAP = new Map(KIND_DEFS.map((k) => [k.kind, k]));

/**
 * @param {string} kind
 * @returns {KindDef} Fallback: comment.
 */
export function kindDef(kind) {
	return /** @type {KindDef} */ (KIND_MAP.get(kind) ?? KIND_MAP.get("comment"));
}

/**
 * Render a gutter glyph as an inline SVG element string.
 *
 * @param {string} kind
 * @param {number} [size] CSS pixel size, default 16.
 * @returns {string} HTML string.
 */
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Render a gutter glyph as a standalone SVG element. The tiny inline shape
 * body comes from this module's own static definitions and is parsed with
 * DOMParser, never assigned through innerHTML.
 *
 * @param {string} kind
 * @param {number} [size] CSS pixel size, default 16.
 * @returns {SVGSVGElement}
 */
export function gutterGlyphElement(kind, size = 16) {
	const def = kindDef(kind);
	const doc = new DOMParser().parseFromString(
		`<svg xmlns="${SVG_NS}" viewBox="0 0 16 16" width="${size}" height="${size}" class="volvelle-gutter-glyph" aria-label="${def.label}">${def.svg}</svg>`,
		"image/svg+xml",
	);
	return /** @type {SVGSVGElement} */ (
		/** @type {unknown} */ (document.importNode(doc.documentElement, true))
	);
}

/**
 * CSS class for a kind, e.g. for the annotations index rows.
 *
 * @param {string} kind
 * @returns {string}
 */
export function kindClass(kind) {
	return `volvelle-kind-${kindDef(kind).kind}`;
}
