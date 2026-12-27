/**
 * Floating annotation pop-up cards (reader.md §11.7, proposal §3.4).
 * Rendered into the active document body, anchored near the clicked span;
 * closed by Escape or a click outside.
 */

import { MarkdownRenderer } from "obsidian";
import { gutterGlyphElement, kindDef } from "../../../lib/kinds.js";

export class AnnotationPopup {
	constructor() {
		/** @type {HTMLElement | null} */
		this.el = null;
		this.boundClose = (/** @type {Event} */ ev) => {
			if (this.el && ev.target instanceof Node && !this.el.contains(ev.target))
				this.hide();
		};
	}

	/**
	 * @param {import('./decorations.js').AnnotationSpan} span
	 * @param {{ x: number, y: number }} coords
	 * @param {import('obsidian').App} app
	 * @param {{ onDelete?: (id: string) => void, onEdit?: (id: string) => void, onReply?: (id: string) => void }} [actions]
	 */
	show(span, coords, app, actions = {}) {
		this.hide();
		const doc = activeDocument;
		const el = doc.createElement("div");
		el.className = `volvelle-popup${span.agent ? " volvelle-agent" : ""}`;
		const def = kindDef(span.record.kind ?? "comment");

		const header = el.createDiv({ cls: "volvelle-popup-header" });
		header.appendChild(gutterGlyphElement(span.record.kind ?? "comment", 14));
		header.createSpan({ cls: "volvelle-popup-kind", text: def.label });
		const author = span.record.author ?? "unknown";
		const when = span.record.created ? span.record.created.slice(0, 10) : "";
		header.createSpan({
			cls: "volvelle-popup-meta",
			text: `${author} ${when}`.trim(),
		});

		if (span.record.anchor) {
			el.createDiv({
				cls: "volvelle-popup-anchor",
				text: `“${span.record.anchor}”`,
			});
		}

		const bodyEl = el.createDiv({ cls: "volvelle-popup-body" });
		if (span.record.body) {
			MarkdownRenderer.render(
				app,
				span.record.body,
				bodyEl,
				"",
				/** @type {any} */ (null),
			);
		}

		if (actions.onEdit || actions.onDelete || actions.onReply) {
			const actionsEl = el.createDiv({ cls: "volvelle-popup-actions" });
			if (actions.onReply) {
				actionsEl
					.createEl("button", { text: "Reply" })
					.addEventListener("click", () => {
						this.hide();
						actions.onReply?.(span.id);
					});
			}
			if (actions.onEdit) {
				actionsEl
					.createEl("button", { text: "Edit" })
					.addEventListener("click", () => {
						this.hide();
						actions.onEdit?.(span.id);
					});
			}
			if (actions.onDelete) {
				actionsEl
					.createEl("button", { text: "Delete" })
					.addEventListener("click", () => {
						this.hide();
						actions.onDelete?.(span.id);
					});
			}
		}

		doc.body.appendChild(el);
		// Clamp within the viewport
		const rect = el.getBoundingClientRect();
		const x = Math.min(
			Math.max(8, coords.x),
			doc.body.clientWidth - rect.width - 8,
		);
		const y = coords.y + 20;
		el.style.left = `${x}px`;
		el.style.top = `${Math.min(y, doc.body.clientHeight - rect.height - 8)}px`;
		this.el = el;

		doc.addEventListener("mousedown", this.boundClose, true);
		doc.addEventListener("keydown", (ev) => {
			if (ev.key === "Escape") this.hide();
		});
	}

	hide() {
		if (this.el) {
			this.el.remove();
			this.el = null;
			activeDocument.removeEventListener("mousedown", this.boundClose, true);
		}
	}
}
