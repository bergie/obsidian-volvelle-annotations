/**
 * Annotations index sidebar (reader.md §11.8, proposal §3.4): a document-order
 * list of all merged records for the active note; clicking a row jumps to the
 * passage. Unanchored records group last, flagged `[unanchored]`.
 */

import { ItemView, MarkdownView } from "obsidian";
import { gutterGlyphElement, kindDef } from "../../../lib/kinds.js";

export const VIEW_TYPE_ANNOTATIONS = "volvelle-annotations-index";

export class AnnotationsIndexView extends ItemView {
	/**
	 * @param {import('obsidian').WorkspaceLeaf} leaf
	 * @param {import('./main.js').default} plugin
	 */
	constructor(leaf, plugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType() {
		return VIEW_TYPE_ANNOTATIONS;
	}
	getDisplayText() {
		return "Volvelle annotations";
	}
	getIcon() {
		return "pen-tool";
	}

	async onOpen() {
		await this.render();
		this.ctx = this.app.workspace.on("active-leaf-change", () => {
			this.render();
		});
		this.registerEvent(this.ctx);
	}

	async render() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h4", { text: "Annotations" });

		const file = this.app.workspace.getActiveFile();
		if (!file) {
			contentEl.createDiv({ text: "No active note." });
			return;
		}

		const { spans } = await this.plugin.computeSpansForFile(file);
		const anchored = spans.filter(
			(/** @type {import('./decorations.js').AnnotationSpan} */ s) =>
				s.from >= 0,
		);
		const unanchored = spans.filter(
			(/** @type {import('./decorations.js').AnnotationSpan} */ s) =>
				s.from < 0,
		);
		const ordered = anchored
			.sort(
				(
					/** @type {import('./decorations.js').AnnotationSpan} */ a,
					/** @type {import('./decorations.js').AnnotationSpan} */ b,
				) => a.from - b.from,
			)
			.concat(unanchored);

		if (ordered.length === 0) {
			contentEl.createDiv({
				cls: "volvelle-index-empty",
				text: 'No annotations for this note yet. Select text and run "Annotate selection".',
			});
			return;
		}

		for (const span of ordered) {
			const row = contentEl.createDiv({
				cls: `volvelle-index-row volvelle-kind-${span.record.kind ?? "comment"}`,
			});
			row.appendChild(gutterGlyphElement(span.record.kind ?? "comment", 12));
			const label = kindDef(span.record.kind ?? "comment").label;
			row.createSpan({ cls: "volvelle-index-kind", text: label });
			const snippet =
				span.record.anchor || span.record.body || "(flyleaf note)";
			row.createSpan({
				cls: "volvelle-index-snippet",
				text: snippet.slice(0, 64),
			});
			if (span.from < 0)
				row.createSpan({ cls: "volvelle-index-flag", text: "[unanchored]" });
			row.addEventListener("click", () => this.jumpTo(span));
		}
	}

	/**
	 * @param {import('./decorations.js').AnnotationSpan} span
	 */
	jumpTo(span) {
		const file = this.app.workspace.getActiveFile();
		if (!file || span.from < 0) return;
		const leaf = this.app.workspace.getMostRecentLeaf();
		const view = leaf?.view;
		if (!(view instanceof MarkdownView)) return;
		const editor = view.editor;
		editor.setSelection(
			editor.offsetToPos(span.from),
			editor.offsetToPos(span.to),
		);
		editor.scrollIntoView(
			{ from: editor.offsetToPos(span.from), to: editor.offsetToPos(span.to) },
			true,
		);
		this.plugin.openPopupForSpan(span);
	}

	async onClose() {
		this.contentEl.empty();
	}
}
