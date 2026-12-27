/**
 * Annotation composer modal (reader.md §11.8, proposal §3.3): shows the
 * captured anchor snippet with prefix/suffix/offset/doc_hash/id pre-computed,
 * a single-click glyph selector across the §11.5 kinds, and an inline body
 * field. Confirming with an empty body saves a pure highlight record.
 */

import { Modal, Notice, Setting } from "obsidian";
import { annotationId } from "../../../lib/hash.js";
import { gutterGlyphSvg, KIND_DEFS } from "../../../lib/kinds.js";
import { normalize } from "../../../lib/normalize.js";

/**
 * @typedef {Object} ComposerRequest
 * @property {string} anchorRaw - Selected text as captured.
 * @property {string} workUri
 * @property {string} docTitle
 * @property {string} docHash
 * @property {string} offset - `start,length` UTF-8 byte range.
 * @property {string} prefix
 * @property {string} suffix
 * @property {string} section
 * @property {string} defaultScope
 * @property {string} author
 * @property {string} replyTo - Optional parent annotation id (reply kind).
 */

/**
 * @typedef {Object} ComposerResult
 * @property {Record<string, string>} record - The §11.4 record to upsert.
 * @property {string} kind
 */

/**
 * @param {Date} date
 * @returns {string} ISO-8601 with local offset.
 */
function isoLocal(date) {
	const offset = -date.getTimezoneOffset();
	const sign = offset >= 0 ? "+" : "-";
	const pad = (/** @type {number} */ n) => String(Math.abs(n)).padStart(2, "0");
	const hours = pad(Math.floor(Math.abs(offset) / 60));
	const minutes = pad(Math.abs(offset) % 60);
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hours}:${minutes}`
	);
}

export class AnnotationComposer extends Modal {
	/**
	 * @param {import('obsidian').App} app
	 * @param {ComposerRequest} request
	 * @param {(result: ComposerResult) => void} onSave
	 */
	constructor(app, request, onSave) {
		super(app);
		this.request = request;
		this.onSave = onSave;
		/** @type {string} */
		this.selectedKind = request.replyTo ? "reply" : "comment";
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h3", { text: "Annotate" });

		// Anchor preview with computed context
		const anchor = normalize(this.request.anchorRaw);
		const preview = contentEl.createDiv({ cls: "volvelle-composer-preview" });
		if (this.request.prefix)
			preview.createSpan({
				cls: "volvelle-context",
				text: `…${this.request.prefix} `,
			});
		preview.createSpan({ cls: "volvelle-anchor", text: anchor });
		if (this.request.suffix)
			preview.createSpan({
				cls: "volvelle-context",
				text: ` ${this.request.suffix}…`,
			});

		const id = annotationId(this.request.workUri, anchor);
		contentEl.createDiv({
			cls: "volvelle-composer-meta",
			text: `id ${id} · offset ${this.request.offset} · hash ${this.request.docHash}`,
		});

		// Kind selector: one-click glyph buttons (§11.5)
		const kindsEl = contentEl.createDiv({ cls: "volvelle-kind-picker" });
		for (const def of KIND_DEFS) {
			const btn = kindsEl.createEl("button", {
				cls:
					`volvelle-kind-btn volvelle-kind-${def.kind}` +
					(def.kind === this.selectedKind ? " is-selected" : ""),
				attr: { "aria-label": def.label, title: def.label },
			});
			btn.innerHTML = gutterGlyphSvg(def.kind, 16);
			btn.createSpan({ text: def.label });
			btn.addEventListener("click", () => {
				this.selectedKind = def.kind;
				for (const other of Array.from(
					kindsEl.querySelectorAll(".volvelle-kind-btn"),
				)) {
					other.classList.toggle("is-selected", other === btn);
				}
			});
		}

		// Body field
		let body = "";
		new Setting(contentEl)
			.setName("Body")
			.setDesc("Inline Markdown. Empty body saves a pure highlight.")
			.addTextArea((text) =>
				text.onChange((value) => {
					body = value;
				}),
			);

		if (this.request.defaultScope) {
			new Setting(contentEl)
				.setName("Scope")
				.addText((text) => text.setValue(this.request.defaultScope));
		}

		new Setting(contentEl)
			.addButton((btn) =>
				btn.setButtonText("Cancel").onClick(() => this.close()),
			)
			.addButton((btn) =>
				btn
					.setCta()
					.setButtonText("Save")
					.onClick(() => {
						/** @type {Record<string, string>} */
						const record = {
							id,
							author: this.request.author,
							created: isoLocal(new Date()),
						};
						if (this.request.section) record.section = this.request.section;
						record.doc_hash = this.request.docHash;
						record.offset = this.request.offset;
						if (this.request.prefix) record.prefix = this.request.prefix;
						record.anchor = anchor;
						if (this.request.suffix) record.suffix = this.request.suffix;
						record.kind = this.selectedKind;
						if (this.request.replyTo) record.reply_to = this.request.replyTo;
						if (this.request.defaultScope)
							record.scope = this.request.defaultScope;
						const trimmed = body.trim().replace(/\s+/g, " ");
						if (trimmed) record.body = trimmed;
						if (!record.doc_hash || !record.offset) {
							new Notice(
								"Volvelle: anchor fields incomplete; saving without offset fast path",
							);
						}
						this.onSave({ record, kind: this.selectedKind });
						this.close();
					}),
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
