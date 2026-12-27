/**
 * CodeMirror 6 decoration layer (reader.md §11.7, proposal §3.2):
 * - solid underlines for human annotations
 * - dotted underlines + mono face for agent marginalia
 * - left gutter column with the §11.5 primary-kind glyph per annotated line
 * - right-side margin rail cards with the §11.5 taxonomy icons (wide views)
 * - §11.8 flyleaf frontispiece as a layout-affecting block decoration above
 *   the first line (provided from a state field: view-plugin decorations
 *   must not introduce block widgets)
 * Annotations arrive as char-indexed spans via a StateEffect; the plugin
 * (main.js) recomputes them from the recfile sidecars on document load and
 * vault changes, and remaps stale spans through document changes.
 */

import { RangeSet, StateEffect, StateField } from "@codemirror/state";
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

/**
 * §11.8 flyleaf frontispiece payload (computeFlyleaf in main.js).
 *
 * @typedef {Object} FlyleafData
 * @property {string} workUri
 * @property {AnnotationSpan[]} flyleafNotes - Document-level (unanchored) notes.
 * @property {Array<{sidecar: string, anchor: string, record: Record<string, string>}>} inbound
 * @property {Array<[string, number]>} sections - Section title and annotation count.
 */

export const setFlyleafEffect =
	/** @type {import('@codemirror/state').StateEffectType<FlyleafData | null>} */ (
		StateEffect.define()
	);

/**
 * §11.8 frontispiece decoration set. Lives in a state field (not the view
 * plugin) because only directly provided decoration sets may introduce
 * block widgets and affect vertical layout.
 */
export const frontispieceField =
	/** @type {import('@codemirror/state').StateField<import('@codemirror/view').DecorationSet>} */ (
		StateField.define({
			create: () => Decoration.none,
			/** @param {import('@codemirror/view').DecorationSet} value @param {import('@codemirror/state').Transaction} tr */
			update(value, tr) {
				for (const effect of tr.effects) {
					if (effect.is(setFlyleafEffect)) {
						if (!effect.value) return Decoration.none;
						return Decoration.set([
							Decoration.widget({
								widget: new FrontispieceWidget(effect.value),
								block: true,
								side: -1,
							}).range(0),
						]);
					}
				}
				return value;
			},
			provide: (/** @type {any} */ f) =>
				EditorView.decorations.compute([f], (/** @type {any} */ state) =>
					state.field(f),
				),
		})
	);

/**
 * §11.7 gutter glyph marker: the primary kind's glyph sprite for a line.
 */
class KindGlyphMarker extends GutterMarker {
	/** @param {string} kind */
	constructor(kind) {
		super();
		this.kind = kind;
	}
	/** @returns {HTMLElement} */
	toDOM() {
		const el = document.createElement("div");
		el.className = "volvelle-gutter-mark";
		el.innerHTML = gutterGlyphSvg(this.kind, 12);
		return el;
	}
	/** @param {KindGlyphMarker} other */
	eq(other) {
		return other.kind === this.kind;
	}
}

/**
 * Build the §11.7 gutter marker set: one glyph per annotated line, placed at
 * the line start, showing the earliest (primary) kind on that line. Unanchored
 * spans (from < 0) have no line and get no marker; the frontispiece lists them.
 *
 * @param {AnnotationSpan[]} spans
 * @param {import('@codemirror/state').Text} doc
 * @returns {import('@codemirror/state').RangeSet<KindGlyphMarker>}
 */
function gutterMarkersFor(spans, doc) {
	/** @type {Map<number, AnnotationSpan>} */
	const primaryPerLine = new Map();
	for (const span of spans) {
		if (span.from < 0) continue;
		const lineFrom = doc.lineAt(span.from).from;
		const current = primaryPerLine.get(lineFrom);
		if (!current || span.from < current.from) {
			primaryPerLine.set(lineFrom, span);
		}
	}
	if (primaryPerLine.size === 0) return RangeSet.empty;
	/** @type {import('@codemirror/state').Range<KindGlyphMarker>[]} */
	const markers = [];
	for (const [lineFrom, span] of primaryPerLine) {
		markers.push(new KindGlyphMarker(span.kind).range(lineFrom));
	}
	return RangeSet.of(markers, true);
}

export const gutterMarkersField =
	/** @type {import('@codemirror/state').StateField<import('@codemirror/state').RangeSet<KindGlyphMarker>>} */ (
		StateField.define({
			create: () => RangeSet.empty,
			/** @param {import('@codemirror/state').RangeSet<KindGlyphMarker>} value @param {import('@codemirror/state').Transaction} tr */
			update(value, tr) {
				const effect = tr.effects.find((e) => e.is(setAnnotationsEffect));
				if (effect) return gutterMarkersFor(effect.value, tr.state.doc);
				if (tr.docChanged) return value.map(tr.changes);
				return value;
			},
		})
	);

/**
 * §11.7: the gutter column shows the primary kind's glyph sprite.
 */
const kindGutter = gutter({
	class: "volvelle-gutter",
	// Design decision: the gutter goes on the right when displayed. A left
	// column squeezes the note text away from the margin.
	side: "after",
	markers: (/** @type {EditorView} */ view) =>
		view.state.field(gutterMarkersField),
	initialSpacer: () => new KindGlyphMarker("comment"),
});

/**
 * Build the §11.8 frontispiece DOM: whole-document unanchored notes,
 * section-by-section annotation counts, and inbound `target2`
 * cross-references from other works' sidecars. Shared by the editor block
 * widget and the reading-mode host.
 *
 * @param {FlyleafData} data
 * @returns {HTMLElement}
 */
export function frontispieceElement(data) {
	const el = document.createElement("div");
	el.className = "volvelle-frontispiece";
	const title = document.createElement("h6");
	title.textContent = `Flyleaf · ${data.workUri}`;
	el.appendChild(title);
	for (const note of data.flyleafNotes) {
		const row = document.createElement("div");
		row.className = "volvelle-frontispiece-note";
		row.innerHTML = gutterGlyphSvg(note.record.kind ?? "comment", 12);
		const body = document.createElement("span");
		body.textContent = note.record.body || "(flyleaf note)";
		row.appendChild(body);
		row.addEventListener("mousedown", (/** @type {MouseEvent} */ event) => {
			event.preventDefault();
			onOpen(note);
		});
		el.appendChild(row);
	}
	if (data.sections.length > 0) {
		const heading = document.createElement("div");
		heading.className = "volvelle-frontispiece-heading";
		heading.textContent = "Sections";
		el.appendChild(heading);
		for (const [section, count] of data.sections) {
			const row = document.createElement("div");
			row.className = "volvelle-frontispiece-count";
			row.textContent = `${count} × ${section}`;
			el.appendChild(row);
		}
	}
	if (data.inbound.length > 0) {
		const heading = document.createElement("div");
		heading.className = "volvelle-frontispiece-heading";
		heading.textContent = "Inbound cross-references";
		el.appendChild(heading);
		for (const marker of data.inbound) {
			const row = document.createElement("div");
			row.className = "volvelle-frontispiece-inbound";
			row.textContent = marker.record.author
				? `${marker.record.author}: ${marker.anchor}`
				: marker.anchor;
			el.appendChild(row);
		}
	}
	return el;
}

/**
 * §11.8 flyleaf frontispiece block widget (editor, Live Preview).
 */
class FrontispieceWidget extends WidgetType {
	/** @param {FlyleafData} data */
	constructor(data) {
		super();
		this.data = data;
	}
	/** @returns {HTMLElement} */
	toDOM() {
		return frontispieceElement(this.data);
	}
	/** @param {FrontispieceWidget} other */
	eq(other) {
		return other.data === this.data;
	}
	/** @param {Event} event */
	ignoreEvent(event) {
		return event.type !== "mousedown";
	}
}

/**
 * Margin rail card widget (§11.7): a compact card rendered at the end of
 * the line that carries the annotation. Clicking it opens the pop-up card.
 * On viewports under 600 px it renders as a glyph-only chip so it does not
 * crowd the text.
 */
class RailCardWidget extends WidgetType {
	/**
	 * @param {AnnotationSpan} span
	 * @param {(span: AnnotationSpan) => void} onOpen
	 */
	constructor(span, onOpen, wide = false) {
		super();
		this.span = span;
		this.onOpen = onOpen;
		this.wide = wide;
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
		// Narrow viewport: glyph-only chip, no snippet text.
		if (this.wide) el.createSpan({ text: snippet.slice(0, 48) });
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
	// Margin rail (§11.7): cards aligned to their anchor's line. The margin
	// mode cycle (On/Off/Flyleaf) filters the spans upstream.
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
			const lineTo = view.state.doc.lineAt(span.from).to;
			if (!railPerLine.has(lineTo)) railPerLine.set(lineTo, span);
		}
		for (const [lineTo, span] of railPerLine) {
			if (lineTo < view.state.doc.length) {
				widgets.push(
					Decoration.widget({
						widget: new RailCardWidget(
							span,
							onOpen,
							view.dom.clientWidth >= 600,
						),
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
	return [
		annotationsField,
		gutterMarkersField,
		frontispieceField,
		kindGutter,
		decorationsPlugin,
		spanEvents,
	];
}
