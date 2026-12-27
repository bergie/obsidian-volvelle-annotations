/**
 * Reading-mode rendering (§11.7 in the Obsidian host): a MarkdownPostProcessor
 * helper that wraps resolved annotation spans in the rendered preview DOM.
 *
 * The editor decorations work on the Live Preview source; Reading view renders
 * through Obsidian's Markdown pipeline instead. This module walks the rendered
 * element's text nodes, normalizes the rendered text with the same §11.3
 * pipeline, locates each record's anchor, and wraps the matching DOM range.
 */

import { normalize, normalizeWithMap } from "../../../lib/normalize.js";
import { createByteMap } from "../../../lib/positions.js";
import { findInNormalized } from "../../../lib/resolve.js";

/**
 * Walk an element's text nodes and build the rendered plain text plus a
 * per-character index of the text node and offset each character came from.
 *
 * @param {HTMLElement} root
 * @returns {{ text: string, chars: Array<{ node: Text, offset: number }> }}
 */
export function buildRenderedIndex(root) {
	/** @type {string[]} */
	const textParts = [];
	/** @type {Array<{ node: Text, offset: number }>} */
	const chars = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	/** @type {Node | null} */
	let node = walker.nextNode();
	while (node) {
		const value = node.nodeValue ?? "";
		const textNode = /** @type {Text} */ (node);
		for (let i = 0; i < value.length; i++) {
			chars.push({ node: textNode, offset: i });
			textParts.push(value[i]);
		}
		node = walker.nextNode();
	}
	return { text: textParts.join(""), chars };
}

/**
 * Wrap the DOM characters of a char range in annotation span elements.
 * The range may cross text nodes; each text-node fragment gets its own
 * wrapper with the shared annotation classes.
 *
 * @param {Array<{ node: Text, offset: number }>} chars
 * @param {number} startChar - Inclusive char index into the rendered text.
 * @param {number} endChar - Exclusive char index.
 * @param {import('./decorations.js').AnnotationSpan} span
 */
function wrapCharRange(chars, startChar, endChar, span) {
	const classes = `volvelle-annotation ${span.agent ? "volvelle-agent" : "volvelle-human"}`;
	/** @type {Range | null} */
	let open = null;
	for (let i = startChar; i < endChar; i++) {
		const char = chars[i];
		if (!char) continue;
		const previous = chars[i - 1];
		const sameNode =
			previous &&
			previous.node === char.node &&
			previous.offset + 1 === char.offset;
		if (open && sameNode) {
			open.setEnd(char.node, char.offset + 1);
			continue;
		}
		if (open) {
			wrapRange(open, classes, span);
			open = null;
		}
		open = document.createRange();
		open.setStart(char.node, char.offset);
		open.setEnd(char.node, char.offset + 1);
	}
	if (open) wrapRange(open, classes, span);
}

/**
 * Surround a single-range selection with an annotation span element.
 *
 * @param {Range} range
 * @param {string} classes
 * @param {import('./decorations.js').AnnotationSpan} span
 */
function wrapRange(range, classes, span) {
	const el = document.createElement("span");
	el.className = classes;
	el.dataset.annotationId = span.id;
	try {
		range.surroundContents(el);
	} catch {
		// Range crosses element boundaries (for example a rendered link):
		// fall back to inserting the span at the range start. Rendering
		// stays intact; the pop-up opens from the inserted marker.
		range.insertNode(el);
	}
}

/**
 * Decorate one rendered preview element: resolve each annotation span
 * against the element's rendered text and wrap the matching DOM range.
 *
 * @param {HTMLElement} el
 * @param {import('./decorations.js').AnnotationSpan[]} spans
 * @param {(span: import('./decorations.js').AnnotationSpan, coords: { x: number, y: number }) => void} onOpen
 */
export function decoratePreviewElement(el, spans, onOpen) {
	if (spans.length === 0) return;
	if (el.closest(".volvelle-popup") || el.closest(".volvelle-composer-preview"))
		return;
	const { text: rendered, chars } = buildRenderedIndex(el);
	if (!rendered.trim()) return;

	const { text: normRendered, offsets } = normalizeWithMap(rendered);
	const byteMap = createByteMap(rendered);

	/** @type {Map<string, import('./decorations.js').AnnotationSpan>} */
	const byId = new Map();
	for (const span of spans) {
		if (!span.record.anchor || span.from < 0) continue;
		const match = findInNormalized(
			normRendered,
			normalize(span.record.anchor),
			span.record.prefix,
			span.record.suffix,
		);
		if (match === null) continue;
		const startChar = byteMap.byteToChar(offsets[match.start]);
		const endByte = offsets[match.end] ?? offsets[offsets.length - 1];
		const endChar = byteMap.byteToChar(endByte);
		if (endChar <= startChar) continue;
		wrapCharRange(chars, startChar, endChar, span);
		byId.set(span.id, span);
	}

	if (byId.size > 0) {
		el.addEventListener("click", (/** @type {MouseEvent} */ event) => {
			const target = /** @type {HTMLElement} */ (event.target);
			const marker = /** @type {HTMLElement} */ (
				target.closest(".volvelle-annotation")
			);
			if (!marker?.dataset.annotationId) return;
			const span = byId.get(marker.dataset.annotationId);
			if (!span) return;
			event.preventDefault();
			onOpen(span, { x: event.clientX, y: event.clientY });
		});
	}
}
