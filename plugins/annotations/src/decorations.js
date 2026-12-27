/**
 * CodeMirror 6 decoration layer (reader.md §11.7, proposal §3.2):
 * - solid underlines for human annotations
 * - dotted underlines + mono face for agent marginalia
 * - gutter glyph column with the §11.5 taxonomy icons
 * Annotations arrive as char-indexed spans via a StateEffect; the plugin
 * (main.js) recomputes them from the recfile sidecars on document load and
 * vault changes, and remaps stale spans through document changes.
 */

import { StateEffect, StateField } from "@codemirror/state";
import {
	Decoration,
	EditorView,
	GutterMarker,
	gutter,
	ViewPlugin,
	WidgetType,
} from "@codemirror/view";
import { gutterGlyphSvg } from "../../../lib/kinds.js";

/**
 * A resolved annotation span, char-indexed for CodeMirror.
 *
 * @typedef {Object} AnnotationSpan
 * @property {string} id
 * @property {number} from - Char index of span start.
 * @property {number} to - Char index of span end (exclusive).
 * @property {string} kind
 * @property {boolean} agent - True for agent marginalia (dotted, mono).
 * @property {Record<string, string>} record - Raw §11.4 record fields.
 */

export const setAnnotationsEffect =
	/** @type {import('@codemirror/state').StateEffectType<AnnotationSpan[]>} */ (
		StateEffect.define()
	);

const annotationsField =
	/** @type {import('@codemirror/state').StateField<AnnotationSpan[]>} */ (
		/** @type {any} */ (StateField).define({
			create: () => /** @type {AnnotationSpan[]} */ ([]),
			/** @param {AnnotationSpan[]} value @param {import('@codemirror/state').Transaction} tr */
			update(value, tr) {
				for (const effect of tr.effects) {
					if (effect.is(setAnnotationsEffect)) return effect.value;
				}
				if (tr.docChanged) {
					// Keep spans roughly placed through edits; main.js re-resolves
					// from the sidecars on the next vault refresh.
					return value
						.map((span) => ({
							...span,
							from: tr.changes.mapPos(span.from, -1),
							to: tr.changes.mapPos(span.to, 1),
						}))
						.filter((span) => span.to > span.from);
				}
				return value;
			},
		})
	);

const HUMAN_MARK_CLASS = "volvelle-annotation volvelle-human";
const AGENT_MARK_CLASS = "volvelle-annotation volvelle-agent";

const markHuman = Decoration.mark({ class: HUMAN_MARK_CLASS });
const markAgent = Decoration.mark({ class: AGENT_MARK_CLASS });

class GlyphMarker extends GutterMarker {
	/**
	 * @param {string} kind
	 */
	constructor(kind) {
		super();
		/** @type {string} */
		this.kind = kind;
		/** @type {HTMLElement} */
		this.element = document.createElement("span");
		this.element.innerHTML = gutterGlyphSvg(kind, 14);
		this.element.className = `volvelle-gutter-item volvelle-kind-${kind}`;
	}
	/** @returns {Node} */
	toDOM() {
		return this.element.cloneNode(true);
	}
	/**
	 * @param {import('@codemirror/view').GutterMarker} other
	 * @returns {boolean}
	 */
	eq(other) {
		return other instanceof GlyphMarker && other.kind === this.kind;
	}
}

/** @type {Map<string, GlyphMarker>} */
const markerCache = new Map();
/** @param {string} kind */
function markerFor(kind) {
	let marker = markerCache.get(kind);
	if (!marker) {
		marker = new GlyphMarker(kind);
		markerCache.set(kind, marker);
	}
	return marker;
}

/**
 * Margin rail card widget (§11.7 wide viewport): a compact card rendered at
 * the end of the line that carries the annotation. Clicking it opens the
 * pop-up card. Only rendered when the viewport is wide enough.
 */
class RailCardWidget extends WidgetType {
	/**
	 * @param {AnnotationSpan} span
	 * @param {(span: AnnotationSpan) => void} onOpen
	 */
	constructor(span, onOpen) {
		super();
		this.span = span;
		this.onOpen = onOpen;
	}

	/** @returns {HTMLElement} */
	toDOM() {
		const el = document.createElement("span");
		el.className = "volvelle-rail-card";
		el.innerHTML = gutterGlyphSvg(this.span.kind, 12);
		const snippet =
			this.span.record.anchor ||
			this.span.record.body ||
			this.span.record.kind ||
			"";
		el.createSpan({ text: snippet.slice(0, 48) });
		el.addEventListener("mousedown", (/** @type {MouseEvent} */ event) => {
			event.preventDefault();
			this.onOpen(this.span);
		});
		return el;
	}

	/** @param {RailCardWidget} other */
	eq(other) {
		return other.span.id === this.span.id;
	}

	/** @param {Event} event */
	ignoreEvent(event) {
		return event.type !== "mousedown";
	}
}

/**
 * Build decorations for the visible viewport from the annotations field.
 *
 * @param {EditorView} view
 * @returns {import('@codemirror/view').DecorationSet}
 */
function buildDecorations(view) {
	const spans = view.state.field(annotationsField);
	if (spans.length === 0) return Decoration.none;
	/** @type {import('@codemirror/state').Range<import('@codemirror/view').Decoration>[]} */
	const widgets = [];
	// Wide viewport (≥ 600px): render a live margin rail with cards aligned
	// to their anchor's line (§11.7).
	const rail = view.dom.clientWidth >= 600;
	for (const { from, to } of view.visibleRanges) {
		/** @type {Map<number, AnnotationSpan>} */
		const railPerLine = new Map();
		for (const span of spans) {
			if (span.from < 0) continue; // unanchored: no line, no span
			if (span.to <= from || span.from >= to) continue;
			const deco = span.agent ? markAgent : markHuman;
			widgets.push(
				deco.range(Math.max(span.from, from), Math.min(span.to, to)),
			);
			if (rail) {
				const lineTo = view.state.doc.lineAt(span.from).to;
				if (!railPerLine.has(lineTo)) railPerLine.set(lineTo, span);
			}
		}
		for (const [lineTo, span] of railPerLine) {
			if (lineTo < view.state.doc.length) {
				widgets.push(
					Decoration.widget({
						widget: new RailCardWidget(span, onOpen),
						side: 1,
					}).range(lineTo),
				);
			}
		}
	}
	return Decoration.set(widgets, true);
}

const decorationsPlugin = ViewPlugin.fromClass(
	class {
		/**
		 * @param {EditorView} view
		 */
		constructor(view) {
			this.decorations = buildDecorations(view);
		}
		/**
		 * @param {import('@codemirror/view').ViewUpdate} update
		 */
		update(update) {
			if (
				update.docChanged ||
				update.viewportChanged ||
				annotationsChanged(update)
			) {
				this.decorations = buildDecorations(update.view);
			}
		}
	},
	{
		decorations: /** @type {(v: any) => any} */ ((v) => v.decorations),
	},
);

/**
 * @param {import('@codemirror/view').ViewUpdate} update
 */
function annotationsChanged(update) {
	return update.transactions.some((tr) =>
		tr.effects.some((e) => e.is(setAnnotationsEffect)),
	);
}

const annotationsGutter = gutter({
	class: "volvelle-gutter",
	lineMarker: (view, line) => {
		const spans = view.state.field(annotationsField);
		for (const span of spans) {
			// Unanchored records (from < 0) have no line to mark.
			if (span.from < 0) continue;
			const spanLine = view.state.doc.lineAt(span.from);
			if (spanLine.from === line.from) return markerFor(span.kind);
		}
		return null;
	},
	initialSpacer: () => new GlyphMarker("highlight"),
});

/**
 * @type {(span: AnnotationSpan) => void}
 */
let onOpen = () => {};

const spanEvents = EditorView.domEventHandlers({
	/**
	 * @param {MouseEvent} event
	 * @param {EditorView} view
	 */
	mousedown(event, view) {
		const target = /** @type {HTMLElement} */ (event.target);
		const el = target.closest(".volvelle-annotation");
		if (!el) return false;
		const spans = view.state.field(annotationsField);
		// Locate the span under the click position.
		const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
		let best = null;
		for (const span of spans) {
			if (
				pos >= span.from &&
				pos <= span.to &&
				(!best || span.from < best.from)
			)
				best = span;
		}
		if (best) {
			event.preventDefault();
			onOpen(best);
			return true;
		}
		return false;
	},
});

/**
 * Build the full annotation editor extension.
 *
 * @param {{ onOpen: (span: AnnotationSpan) => void }} handlers
 * @returns {import('@codemirror/state').Extension}
 */
export function buildAnnotationExtension(handlers) {
	onOpen = handlers.onOpen;
	return [annotationsField, decorationsPlugin, annotationsGutter, spanEvents];
}
