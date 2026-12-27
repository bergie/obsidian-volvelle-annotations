/**
 * Volvelle Annotations for Obsidian (proposal: docs/proposal_obsidian_annotations.md).
 * Displays and creates decoupled annotations in Volvelle recfile sidecars
 * under `sys/annotations/` without ever editing the underlying note.
 */

import { addIcon, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { normalizeWithMap } from "../../../lib/normalize.js";
import { createByteMap } from "../../../lib/positions.js";
import { parseRecfile } from "../../../lib/recfile.js";
import { computeDocHash, resolveAnnotation } from "../../../lib/resolve.js";
import {
	parseTarget2,
	removeRecord,
	sidecarPathFor,
	upsertRecord,
	workUriFor,
} from "../../../lib/sidecar.js";
import { AnnotationComposer } from "./composer.js";
import {
	buildAnnotationExtension,
	setAnnotationsEffect,
} from "./decorations.js";
import { AnnotationsIndexView, VIEW_TYPE_ANNOTATIONS } from "./index-view.js";
import { AnnotationPopup } from "./popup.js";

const GUTTER_ICON_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="2" width="4" height="12"/></svg>';

/**
 * @typedef {Object} VolvelleSettings
 * @property {string} annotationsDir
 * @property {string} marginDir
 * @property {string} author
 * @property {string} scope
 * @property {boolean} showMargin - Kept for settings compatibility; see marginMode.
 * @property {string} marginMode - Margin mode cycle: on, off, flyleaf (§11.8 `m` cycle).
 */

export default class VolvelleAnnotations extends Plugin {
	/** @type {VolvelleSettings} */
	settings = {
		annotationsDir: "sys/annotations",
		marginDir: "sys/margin",
		author: "bergie",
		scope: "",
		showMargin: true,
		marginMode: "on",
	};
	/** @type {AnnotationPopup} */
	popup = new AnnotationPopup();
	/** @type {() => void} */
	refresh = () => {};
	/** @type {Map<string, import('./decorations.js').AnnotationSpan[]>} */
	reanchorQueue = new Map();
	/** @type {any} */
	reanchorTimer;

	async onload() {
		this.settings = Object.assign(this.settings, await this.loadData());
		this.refresh = debounceRef(() => this.refreshActiveView(), 300);

		addIcon("volvelle-glyph", GUTTER_ICON_SVG);

		this.registerEditorExtension(
			buildAnnotationExtension({
				onOpen: (span) => this.openPopupForSpan(span),
			}),
		);

		this.registerView(
			VIEW_TYPE_ANNOTATIONS,
			(leaf) => new AnnotationsIndexView(leaf, this),
		);

		this.addSettingTab(new VolvelleSettingTab(this.app, this));

		this.addCommand({
			id: "annotate-selection",
			name: "Annotate selection",
			/** @param {boolean} checking @param {import('obsidian').Editor} editor @param {import('obsidian').MarkdownView | import('obsidian').MarkdownFileInfo} ctx */
			editorCheckCallback: (checking, editor, ctx) => {
				if (checking) return !!editor.getSelection();
				this.openComposer(ctx.file ?? null);
			},
		});

		this.addCommand({
			id: "toggle-margin-mode",
			name: "Cycle margin mode",
			callback: async () => {
				// §11.8 `m` cycle: On, then Off, then Flyleaf.
				const modes = ["on", "off", "flyleaf"];
				const current = this.settings.marginMode || "on";
				this.settings.marginMode =
					modes[(modes.indexOf(current) + 1) % modes.length];
				this.settings.showMargin = this.settings.marginMode !== "off";
				await this.saveData(this.settings);
				new Notice(`Volvelle margin mode ${this.settings.marginMode}`);
				await this.refreshActiveView();
			},
		});

		this.addCommand({
			id: "show-annotations-index",
			name: "Show annotations index",
			callback: () => this.openIndex(),
		});

		// Recompute when the active editor changes or files change on disk.
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => this.refresh()),
		);
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file instanceof TFile) this.refresh();
			}),
		);
		this.registerEvent(this.app.vault.on("delete", () => this.refresh()));
		this.registerEvent(this.app.vault.on("rename", () => this.refresh()));

		this.app.workspace.onLayoutReady(() => this.refreshActiveView());
	}

	onunload() {
		this.popup.hide();
	}

	/**
	 * Read both annotation layers for a note (user + agent marginalia) and
	 * resolve them against the raw document bytes (§11.6 load-time).
	 *
	 * @param {TFile} file
	 * @returns {Promise<{ spans: import('./decorations.js').AnnotationSpan[], reanchorable: import('./decorations.js').AnnotationSpan[], docHash: string, docText: string }>}
	 */
	async computeSpansForFile(file) {
		/** @type {import('./decorations.js').AnnotationSpan[]} */
		const spans = [];
		/** @type {import('./decorations.js').AnnotationSpan[]} */
		const reanchorable = [];
		const bytes = await this.app.vault.adapter.readBinary(file.path);
		const docHash = computeDocHash(new Uint8Array(bytes));
		const docText = new TextDecoder().decode(new Uint8Array(bytes));
		const byteMap = createByteMap(docText);

		const layers = [
			{
				path: sidecarPathFor(this.settings.annotationsDir, file.path),
				agent: false,
			},
			{ path: sidecarPathFor(this.settings.marginDir, file.path), agent: true },
		];
		for (const layer of layers) {
			let text = "";
			try {
				text = await this.app.vault.adapter.read(layer.path);
			} catch {
				continue; // missing sidecar: fine
			}
			const { records } = parseRecfile(text);
			for (const rec of records.slice(1)) {
				if (!rec.id) continue;
				const resolved = resolveAnnotation(
					/** @type {import('../../../lib/resolve.js').AnnotationRecord} */ (
						rec
					),
					new Uint8Array(bytes),
					docHash,
				);
				if (resolved.via === "unanchored") {
					spans.push({
						id: rec.id,
						from: -1,
						to: -1,
						kind: rec.kind ?? "comment",
						agent: layer.agent,
						record: rec,
					});
					continue;
				}
				const from = byteMap.byteToChar(resolved.start);
				const to = byteMap.byteToChar(resolved.start + resolved.length);
				const span = {
					id: rec.id,
					from,
					to,
					kind: rec.kind ?? "comment",
					agent: layer.agent || rec.author === "agent" || "run_id" in rec,
					record: rec,
				};
				spans.push(span);
				// Fallback-resolved records with a stale doc_hash are reanchor
				// candidates (§11.6): user layer only, agent layers stay read-only.
				if (
					!layer.agent &&
					resolved.via === "fallback" &&
					rec.doc_hash &&
					rec.doc_hash !== docHash &&
					resolved.start >= 0
				) {
					reanchorable.push(span);
				}
			}
		}
		return { spans, reanchorable, docHash, docText };
	}

	/**
	 * Dispatch resolved spans to the active CodeMirror editor.
	 */
	async refreshActiveView() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file) return;
		try {
			const { spans, reanchorable } = await this.computeSpansForFile(view.file);
			// §11.8 margin mode cycle: On renders everything, Off hides all
			// annotation markers, Flyleaf renders no in-text markers either.
			const mode = this.settings.marginMode || "on";
			const visible =
				mode === "on"
					? spans
					: mode === "off"
						? spans.filter((span) => span.agent === false)
						: [];
			const cm = /** @type {any} */ (view.editor).cm;
			if (cm) cm.dispatch({ effects: setAnnotationsEffect.of(visible) });
			// §11.6 reanchor maintenance: stale offsets the fallback resolved
			// get rewritten into the user sidecar, debounced and coalesced.
			if (reanchorable.length > 0)
				this.enqueueReanchor(view.file, reanchorable);
		} catch (err) {
			console.error("volvelle: refresh failed", err);
		}
	}

	/**
	 * §11.6 reanchor maintenance: recompute `offset`/`doc_hash` for stale user
	 * records and rewrite the sidecar. Debounced 10 s, coalesced per file. The
	 * anchor is never dropped: records whose anchor matches nothing stay put.
	 *
	 * @param {TFile} file
	 * @param {import('./decorations.js').AnnotationSpan[]} spans
	 */
	enqueueReanchor(file, spans) {
		const key = file.path;
		const pending = this.reanchorQueue.get(key) ?? [];
		for (const span of spans) {
			if (!pending.some((s) => s.id === span.id)) pending.push(span);
		}
		this.reanchorQueue.set(key, pending);
		clearTimeout(this.reanchorTimer);
		this.reanchorTimer = setTimeout(() => {
			const queue = this.reanchorQueue.get(key);
			this.reanchorQueue.delete(key);
			if (queue) this.reanchorRecords(file, queue);
		}, 10000);
	}

	/**
	 * @param {TFile} file
	 * @param {import('./decorations.js').AnnotationSpan[]} spans
	 */
	async reanchorRecords(file, spans) {
		const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
		let existing;
		try {
			existing = await this.app.vault.adapter.read(sidecarPath);
		} catch {
			return; // sidecar gone: nothing to reanchor
		}
		const { docHash } = await this.computeSpansForFile(file);
		let changed = false;
		let next = existing;
		for (const span of spans) {
			if (span.from < 0 || span.to < span.from) continue;
			const bytes = new Uint8Array(
				await this.app.vault.adapter.readBinary(file.path),
			);
			const byteMap = createByteMap(new TextDecoder().decode(bytes));
			const start = byteMap.charToByte(span.from);
			const end = byteMap.charToByte(span.to);
			const updated = {
				...span.record,
				doc_hash: docHash,
				offset: `${start},${end - start}`,
			};
			const after = upsertRecord(next, updated, {
				work: workUriFor(this.settings.author, file.basename),
			});
			if (after !== next) {
				next = after;
				changed = true;
			}
		}
		if (changed) {
			// The Obsidian DataAdapter has no rename. The write is not atomic;
			// the temp+rename atomicity of §11.6 stays a host concern when a
			// rename-capable adapter is available.
			await this.app.vault.adapter.write(sidecarPath, next);
			new Notice("Volvelle: reanchored stale annotations");
		}
	}

	/**
	 * Compose a new annotation from the current editor selection (§11.8).
	 *
	 * @param {TFile | null} file
	 */
	async openComposer(file) {
		if (!file) return;
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return;
		const editor = view.editor;
		const selection = editor.getSelection();
		if (!selection.trim()) {
			new Notice("Select text to annotate first.");
			return;
		}
		const bytes = new Uint8Array(
			await this.app.vault.adapter.readBinary(file.path),
		);
		const docText = new TextDecoder().decode(bytes);
		const docHash = computeDocHash(bytes);
		const byteMap = createByteMap(docText);

		const fromChar = editor.posToOffset(editor.getCursor("from"));
		const toChar = editor.posToOffset(editor.getCursor("to"));
		const startByte = byteMap.charToByte(fromChar);
		const endByte = byteMap.charToByte(toChar);

		const { text: normDoc, offsets } = normalizeWithMap(docText);
		const anchorNorm = normalizeWithMap(selection).text;
		// Context from the normalized stream around the selection.
		const normStart = offsets.findIndex((bytePos) => bytePos >= startByte);
		const normEnd =
			offsets.length > 1 ? findLastIndexBefore(offsets, endByte) : -1;
		const prefix =
			normStart > 0
				? normDoc.slice(Math.max(0, normStart - 24), normStart)
				: "";
		const suffix =
			normEnd >= 0 && normEnd < normDoc.length
				? normDoc.slice(
						normEnd + anchorNorm.length,
						normEnd + anchorNorm.length + 24,
					)
				: "";
		const section = deriveSection(docText, fromChar);

		new AnnotationComposer(
			this.app,
			{
				anchorRaw: selection,
				workUri: workUriFor(this.settings.author, file.basename),
				docTitle: file.basename,
				docHash,
				offset: `${startByte},${endByte - startByte}`,
				prefix,
				suffix,
				section,
				defaultScope: this.settings.scope,
				author: this.settings.author,
				replyTo: "",
			},
			async ({ record }) => {
				await this.writeAnnotation(file, record);
			},
		).open();
	}

	/**
	 * Upsert the annotation record into the mirrored sidecar (§11.1: one
	 * writer per file; user layer only) and refresh.
	 *
	 * @param {TFile} file
	 * @param {Record<string, string>} record
	 */
	async writeAnnotation(file, record) {
		const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
		await this.ensureDir(sidecarPath);
		let existing = null;
		try {
			existing = await this.app.vault.adapter.read(sidecarPath);
		} catch {
			existing = null;
		}
		const next = upsertRecord(existing, record, {
			work: workUriFor(this.settings.author, file.basename),
			doc_title: file.basename,
			author: this.settings.author,
		});
		await this.app.vault.adapter.write(sidecarPath, next);
		new Notice("Volvelle: annotation saved");
		await this.refreshActiveView();
	}

	/**
	 * @param {string} id
	 * @param {TFile} file
	 */
	async deleteAnnotation(id, file) {
		const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
		try {
			const existing = await this.app.vault.adapter.read(sidecarPath);
			const next = removeRecord(existing, id);
			if (next) {
				await this.app.vault.adapter.write(sidecarPath, next);
				new Notice("Volvelle: annotation deleted");
				await this.refreshActiveView();
			}
		} catch {
			// missing sidecar: nothing to delete
		}
	}

	/**
	 * @param {string} sidecarPath
	 */
	async ensureDir(sidecarPath) {
		const parts = sidecarPath.split("/");
		parts.pop();
		let dir = "";
		for (const part of parts) {
			dir = dir ? `${dir}/${part}` : part;
			try {
				await this.app.vault.adapter.mkdir(dir);
			} catch {
				// already exists
			}
		}
	}

	/**
	 * Open the popup card for a span near its editor coordinates.
	 *
	 * @param {import('./decorations.js').AnnotationSpan} span
	 */
	openPopupForSpan(span) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = view ? /** @type {any} */ (view.editor).cm : null;
		let coords = { x: 40, y: 120 };
		if (cm && span.from >= 0) {
			const cmCoords =
				/** @type {{ left: number, bottom: number } | undefined} */ (
					cm.coordsAtPos(span.from)
				);
			if (cmCoords) coords = { x: cmCoords.left, y: cmCoords.bottom };
		}
		this.popup.show(span, coords, this.app, {
			onDelete: (id) => {
				const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (mdView?.file) this.deleteAnnotation(id, mdView.file);
			},
			onReply: (_id) => {
				const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (mdView?.file) this.openReply(mdView.file, span);
			},
		});
	}

	/**
	 * Compose a threaded reply to an existing annotation (§11.4 `reply_to`).
	 * The reply inherits the parent's anchor so it renders in context.
	 *
	 * @param {TFile} file
	 * @param {import('./decorations.js').AnnotationSpan} parent
	 */
	openReply(file, parent) {
		new AnnotationComposer(
			this.app,
			{
				anchorRaw: parent.record.anchor ?? "",
				workUri: workUriFor(this.settings.author, file.basename),
				docTitle: file.basename,
				docHash: parent.record.doc_hash,
				offset: parent.record.offset,
				prefix: parent.record.prefix,
				suffix: parent.record.suffix,
				section: parent.record.section,
				defaultScope: this.settings.scope,
				author: this.settings.author,
				replyTo: parent.id,
			},
			async ({ record }) => {
				await this.writeAnnotation(file, record);
			},
		).open();
	}

	/**
	 * Flyleaf data (§11.8): whole-document unanchored notes, section
	 * annotation counts, and inbound `target2` markers from other works'
	 * sidecars (bounded scan of the sidecar trees).
	 *
	 * @param {TFile} file
	 */
	async computeFlyleaf(file) {
		const { spans } = await this.computeSpansForFile(file);
		const workUri = workUriFor(this.settings.author, file.basename);
		/** @type {import('./decorations.js').AnnotationSpan[]} */
		const flyleafNotes = spans.filter((span) => !span.record.anchor);
		/** @type {Map<string, number>} */
		const sectionCounts = new Map();
		for (const span of spans) {
			if (!span.record.section) continue;
			sectionCounts.set(
				span.record.section,
				(sectionCounts.get(span.record.section) ?? 0) + 1,
			);
		}
		/** @type {Array<{ sidecar: string, anchor: string, record: Record<string, string> }>} */
		const inbound = [];
		const sidecars = this.app.vault
			.getMarkdownFiles()
			.filter((candidate) =>
				candidate.path.startsWith(`${this.settings.annotationsDir}/`),
			);
		for (const sidecar of sidecars) {
			if (
				sidecar.path === sidecarPathFor(this.settings.annotationsDir, file.path)
			) {
				continue;
			}
			let text = "";
			try {
				text = await this.app.vault.adapter.read(sidecar.path);
			} catch {
				continue;
			}
			const { records } = parseRecfile(text);
			for (const rec of records.slice(1)) {
				if (!rec.target2) continue;
				const target = parseTarget2(rec.target2);
				if (target.work === workUri) {
					inbound.push({
						sidecar: sidecar.path,
						anchor: target.anchor,
						record: rec,
					});
				}
			}
		}
		return {
			workUri,
			flyleafNotes,
			inbound,
			sections: Array.from(sectionCounts),
		};
	}

	openIndex() {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_ANNOTATIONS);
		const leaf = existing[0] ?? this.app.workspace.getRightLeaf(false);
		if (leaf) {
			leaf.setViewState({ type: VIEW_TYPE_ANNOTATIONS, active: true });
			this.app.workspace.revealLeaf(leaf);
		}
	}
}

/**
 * Minimal inline debounce to avoid depending on Obsidian's typing of debounce.
 *
 * @param {() => void} fn
 * @param {number} ms
 */
function debounceRef(fn, ms) {
	/** @type {any} */
	let timer;
	return () => {
		clearTimeout(timer);
		timer = setTimeout(fn, ms);
	};
}

/**
 * Index of the last offset map entry strictly before `byteEnd`.
 *
 * @param {number[]} offsets
 * @param {number} byteEnd
 */
function findLastIndexBefore(offsets, byteEnd) {
	for (let i = offsets.length - 2; i >= 0; i--) {
		if (offsets[i] < byteEnd) return i;
	}
	return -1;
}

/**
 * Last heading line before a char index, as `section:` capture (§11.4).
 *
 * @param {string} docText
 * @param {number} charIndex
 */
function deriveSection(docText, charIndex) {
	const before = docText.slice(0, charIndex).split("\n");
	for (let i = before.length - 1; i >= 0; i--) {
		const match = before[i].match(/^#{1,6} (.+)$/);
		if (match) return match[1].trim();
	}
	return "";
}

import { PluginSettingTab, Setting } from "obsidian";

class VolvelleSettingTab extends PluginSettingTab {
	/**
	 * @param {import('obsidian').App} app
	 * @param {VolvelleAnnotations} plugin
	 */
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		new Setting(containerEl)
			.setName("Author handle")
			.setDesc("Stored on new annotations; drives the work URI.")
			.addText((/** @type {import('obsidian').TextComponent} */ t) =>
				t
					.setValue(this.plugin.settings.author)
					.onChange(async (/** @type {string} */ v) => {
						this.plugin.settings.author = v;
						await this.plugin.saveData(this.plugin.settings);
					}),
			);
		new Setting(containerEl)
			.setName("Annotations directory")
			.setDesc("User layer sidecars (§11.1).")
			.addText((/** @type {import('obsidian').TextComponent} */ t) =>
				t
					.setValue(this.plugin.settings.annotationsDir)
					.onChange(async (/** @type {string} */ v) => {
						this.plugin.settings.annotationsDir = v;
						await this.plugin.saveData(this.plugin.settings);
					}),
			);
		new Setting(containerEl)
			.setName("Margin directory")
			.setDesc("Agent marginalia layer (§11.1).")
			.addText((/** @type {import('obsidian').TextComponent} */ t) =>
				t
					.setValue(this.plugin.settings.marginDir)
					.onChange(async (/** @type {string} */ v) => {
						this.plugin.settings.marginDir = v;
						await this.plugin.saveData(this.plugin.settings);
					}),
			);
		new Setting(containerEl)
			.setName("Default scope tag")
			.addText((/** @type {import('obsidian').TextComponent} */ t) =>
				t
					.setValue(this.plugin.settings.scope)
					.onChange(async (/** @type {string} */ v) => {
						this.plugin.settings.scope = v;
						await this.plugin.saveData(this.plugin.settings);
					}),
			);
	}
}
