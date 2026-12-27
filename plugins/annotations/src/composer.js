/**
 * Annotation composer modal (reader.md §11.8, proposal §3.3): shows the
 * captured anchor snippet with prefix/suffix/offset/doc_hash/id pre-computed,
 * a single-click glyph selector across the §11.5 kinds, an inline body field,
 * and an optional target2 cross-reference field (§11.4).
 * Confirming with an empty body saves a pure highlight record.
 * A reply (replyTo set) locks the kind to reply.
 * A flyleaf request (anchorRaw empty) saves a document-level note; its id
 * derives from the created timestamp per §11.3.
 */

import { Modal, Notice, Setting } from "obsidian";
import { annotationId } from "../../../lib/hash.js";
import { gutterGlyphElement, KIND_DEFS } from "../../../lib/kinds.js";
import { normalize } from "../../../lib/normalize.js";

/**
 * @typedef {Object} ComposerRequest
 * @property {string} [anchorRaw] - Selected text as captured. Empty means a document-level flyleaf note.
 * @property {string} workUri
 * @property {string} docTitle
 * @property {string} [docHash]
 * @property {string} [offset] - `start,length` UTF-8 byte range.
 * @property {string} [prefix]
 * @property {string} [suffix]
 * @property {string} [section]
 * @property {string} [defaultScope]
 * @property {string} [author]
 * @property {string} [replyTo] - Parent annotation id; locks kind to reply.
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
		/** @type {string} */
		this.linkTarget = "";
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		const anchor = normalize(this.request.anchorRaw ?? "");
		const id = annotationId(
			this.request.workUri,
			anchor || isoLocal(new Date()),
		);
		contentEl.createEl("h3", {
			text: this.request.replyTo ? "Reply to annotation" : "Annotate",
		});

		if (this.request.replyTo) {
			contentEl.createDiv({
				cls: "volvelle-composer-meta",
				text: `In reply to ${this.request.replyTo}`,
			});
		}

		// Anchor preview with computed context (hidden for flyleaf notes).
		if (anchor) {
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
		} else {
			contentEl.createDiv({
				cls: "volvelle-composer-meta",
				text: "Document-level note (no anchor)",
			});
		}
		contentEl.createDiv({
			cls: "volvelle-composer-meta",
			text: `id ${id} · hash ${this.request.docHash ?? "-"} · offset ${this.request.offset ?? "-"}`,
		});

		// Kind selector: one-click glyph buttons (§11.5). Replies lock the kind.
		if (!this.request.replyTo) {
			const kindsEl = contentEl.createDiv({ cls: "volvelle-kind-picker" });
			for (const def of KIND_DEFS) {
				const btn = kindsEl.createEl("button", {
					cls:
						`volvelle-kind-btn volvelle-kind-${def.kind}` +
						(def.kind === this.selectedKind ? " is-selected" : ""),
					attr: { "aria-label": def.label, title: def.label },
				});
				btn.appendChild(gutterGlyphElement(def.kind, 16));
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
		}

		// Body field: full width, label above (a Setting row squeezes the control)
		let body = "";
		const bodyWrap = contentEl.createDiv({ cls: "volvelle-field" });
		bodyWrap.createEl("label", { cls: "volvelle-field-label", text: "Body" });
		bodyWrap.createDiv({
			cls: "volvelle-field-hint",
			text: "Inline Markdown. Empty body saves a pure highlight.",
		});
		const bodyEl = bodyWrap.createEl("textarea", {
			cls: "volvelle-field-input",
		});
		bodyEl.rows = 5;
		bodyEl.addEventListener("input", () => {
			body = bodyEl.value;
		});

		// Secondary cross-reference (§11.4 target2)
		if (!this.request.replyTo) {
			const linkWrap = contentEl.createDiv({ cls: "volvelle-field" });
			linkWrap.createEl("label", {
				cls: "volvelle-field-label",
				text: "Link target",
			});
			linkWrap.createDiv({
				cls: "volvelle-field-hint",
				text: "Optional. `work:` URI, vault path, or work URI. Sets kind link when filled.",
			});
			const linkEl = linkWrap.createEl("input", {
				cls: "volvelle-field-input",
				type: "text",
			});
			linkEl.addEventListener("input", () => {
				this.linkTarget = linkEl.value.trim();
			});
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
						const record = { id, created: isoLocal(new Date()) };
						if (this.request.author) record.author = this.request.author;
						if (this.request.replyTo) record.reply_to = this.request.replyTo;
						if (this.request.section) record.section = this.request.section;
						if (this.request.docHash) record.doc_hash = this.request.docHash;
						if (this.request.offset) record.offset = this.request.offset;
						if (this.request.prefix) record.prefix = this.request.prefix;
						if (anchor) record.anchor = anchor;
						if (this.request.suffix) record.suffix = this.request.suffix;
						const kind = this.request.replyTo
							? "reply"
							: this.linkTarget
								? "link"
								: this.selectedKind;
						record.kind = kind;
						// Bare work URI or path, or with an inline #"anchor" part (§11.4).
						if (this.linkTarget) record.target2 = this.linkTarget;
						if (this.request.defaultScope)
							record.scope = this.request.defaultScope;
						const trimmed = body.trim().replace(/\s+/g, " ");
						if (trimmed) record.body = trimmed;
						if (kind === "link" && !record.target2) {
							new Notice("Volvelle: kind link needs a link target.");
							return;
						}
						this.onSave({ record, kind });
						this.close();
					}),
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
