/**
 * Volvelle Annotations for Obsidian (proposal: docs/proposal_obsidian_annotations.md).
 * Displays and creates decoupled annotations in Volvelle recfile sidecars
 * under `sys/annotations/` without ever editing the underlying note.
 */

import { addIcon, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { normalizeWithMap } from "../../../lib/normalize.js";
import { createByteMap } from "../../../lib/positions.js";
import { parseRecfile } from "../../../lib/recfile.js";
import {
	computeDocHash,
	findInNormalized,
	resolveAnnotation,
} from "../../../lib/resolve.js";
import {
	isVouchRecord,
	parseTarget2,
	removeRecord,
	sidecarPathFor,
	upsertRecord,
	workUriFor,
} from "../../../lib/sidecar.js";
import { AnnotationComposer } from "./composer.js";
import {
	buildAnnotationExtension,
	frontispieceElement,
	setAnnotationsEffect,
	setFlyleafEffect,
} from "./decorations.js";
import { AnnotationsIndexView, VIEW_TYPE_ANNOTATIONS } from "./index-view.js";
import { AnnotationPopup } from "./popup.js";
import { decoratePreviewElement } from "./reading.js";

const GUTTER_ICON_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="2" width="4" height="12"/></svg>';

/**
 * Obsidian's typings do not expose the CodeMirror view on Editor; every
 * dispatch site narrows through this shape instead of `any`.
 *
 * @param {import('obsidian').Editor} editor
 * @returns {import('@codemirror/view').EditorView | undefined}
 */
function cmView(editor) {
	const holder = /** @type {{ cm?: import('@codemirror/view').EditorView }} */ (
		/** @type {unknown} */ (editor)
	);
	return holder.cm;
}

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
	/** @type {number | undefined} */
	reanchorTimer;
	/** @type {WeakMap<HTMLElement, { file: TFile, spans: import('./decorations.js').AnnotationSpan[] }>}> */
	previewRegistry = new WeakMap();
	/** @type {Map<string, { spans: import('./decorations.js').AnnotationSpan[], reanchorable: import('./decorations.js').AnnotationSpan[], docHash: string, docText: string, mtime: number }>} */
	spanCache = new Map();

	async onload() {
		const saved = /** @type {Partial<VolvelleSettings>} */ (
			/** @type {unknown} */ (await this.loadData())
		);
		this.settings = Object.assign(this.settings, saved);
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
			icon: "pen-tool",
			/** @param {boolean} checking */
			checkCallback: (checking) => {
				const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!mdView?.file) return false;
				const inEditor = mdView.getMode() === "source";
				const hasSelection = inEditor
					? !!mdView.editor.getSelection()
					: !!window.getSelection()?.toString().trim();
				if (!hasSelection) return false;
				if (!checking) {
					if (inEditor) {
						this.openComposer(mdView.file);
					} else {
						this.openComposerFromReadingView();
					}
				}
				return true;
			},
		});

		// Editor context menu (right-click, and the selection menus where the
		// platform shows them): annotate the selection, or add a document-level
		// flyleaf note when nothing is selected (§11.8).
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor, view) => {
				// Capture the file before the item closures: type narrowing does
				// not reach into callbacks.
				const file = view?.file;
				if (!file) return;
				const selection = editor.getSelection() ?? "";
				if (selection.trim()) {
					menu.addItem((item) =>
						item
							.setTitle("Annotate selection")
							.setIcon("pen-tool")
							.onClick(() => this.openComposer(file)),
					);
				} else {
					menu.addItem((item) =>
						item
							.setTitle("Add flyleaf note")
							.setIcon("pen-tool")
							.onClick(() => this.openFlyleafComposer(file)),
					);
				}
			}),
		);

		this.addCommand({
			id: "add-flyleaf-note",
			name: "Add flyleaf note",
			icon: "file-plus-2",
			/** @param {boolean} checking */
			checkCallback: (checking) => {
				const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!mdView?.file) return false;
				if (!checking) this.openFlyleafComposer(mdView.file);
				return true;
			},
		});

		this.addCommand({
			id: "toggle-margin-mode",
			name: "Cycle margin mode",
			icon: "panel-right",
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
				// Reading view renders through the post-processor at render
				// time, so a mode change needs an explicit rerender to apply.
				const active = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (active && active.getMode() === "preview") {
					active.previewMode.rerender(true);
				}
			},
		});

		this.addCommand({
			id: "show-annotations-index",
			name: "Show annotations index",
			icon: "list",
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

		this.registerMarkdownPostProcessor((el, ctx) => {
			this.decorateReadingView(el, ctx);
		});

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
		// Per-file cache keyed by mtime: the MarkdownPostProcessor runs per
		// rendered block and re-reads would dominate otherwise.
		const cached = this.spanCache.get(file.path);
		if (cached && cached.mtime === file.stat.mtime) return cached;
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
				if (!rec.id || isVouchRecord(rec)) continue; // §11.10 skip rule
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
		const result = {
			spans,
			reanchorable,
			docHash,
			docText,
			mtime: file.stat.mtime,
		};
		this.spanCache.set(file.path, result);
		return result;
	}

	/**
	 * Dispatch resolved spans to the active CodeMirror editor.
	 */
	async refreshActiveView() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file) return;
		try {
			const { spans, reanchorable } = await this.computeSpansForFile(view.file);
			// §11.8 margin mode cycle: On renders in-text markers; Off hides all
			// annotation markers for distraction-free reading; Flyleaf also has
			// no in-text markers and instead renders the frontispiece block.
			const mode = this.settings.marginMode || "on";
			const visible = mode === "on" ? spans : [];
			// The flyleaf payload computes separately: a failure there must
			// still dispatch, or the previous flyleaf state would stick.
			/** @type {import('./decorations.js').FlyleafData | null} */
			let flyleaf = null;
			if (mode === "flyleaf") {
				try {
					flyleaf = await this.computeFlyleaf(view.file);
				} catch (err) {
					console.error("volvelle: flyleaf compute failed", err);
				}
			}
			const cm = cmView(view.editor);
			if (cm) {
				cm.dispatch({
					effects: [
						setAnnotationsEffect.of(visible),
						setFlyleafEffect.of(flyleaf),
					],
				});
			}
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
		window.clearTimeout(this.reanchorTimer);
		this.reanchorTimer = window.setTimeout(() => {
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
	 * Reading mode (MarkdownPostProcessor): register spans on each rendered
	 * block and keep a registry so selections in rendered view can compose.
	 *
	 * @param {HTMLElement} el
	 * @param {import('obsidian').MarkdownPostProcessorContext} ctx
	 */
	decorateReadingView(el, ctx) {
		if (!(el instanceof HTMLElement)) return;
		if (
			el.closest(".volvelle-popup") ||
			el.closest(".volvelle-composer-preview")
		)
			return;
		const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
		if (!(file instanceof TFile)) return;
		this.decorateReadingElement(el, ctx, file).catch((err) =>
			console.error("volvelle: reading decorate failed", err),
		);
	}

	/**
	 * @param {HTMLElement} el
	 * @param {import('obsidian').MarkdownPostProcessorContext} ctx
	 * @param {TFile} file
	 */
	async decorateReadingElement(el, ctx, file) {
		const mode = this.settings.marginMode || "on";
		if (mode === "off") return; // Off hides all annotation markers
		const section = ctx.getSectionInfo(el);
		if (mode === "flyleaf") {
			// §11.8: no in-text markers; render the frontispiece above the
			// first rendered section.
			if (section?.lineStart === 0) {
				const data = await this.computeFlyleaf(file);
				el.prepend(frontispieceElement(data));
			}
			return;
		}
		const { spans } = await this.computeSpansForFile(file);
		// No section filter: the anchor search below is self-contained per
		// rendered element (it wraps only matches found in that element's
		// text). The old lineStart/lineEnd filter compared char offsets
		// against line numbers and dropped every span.
		this.previewRegistry.set(el, { file, spans });
		decoratePreviewElement(el, spans, (span, coords) =>
			this.openPopupForSpan(span, coords),
		);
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
	 * Open the composer for a document-level flyleaf note (§11.8): no
	 * anchor, the id derives from the created timestamp.
	 *
	 * @param {TFile} file
	 */
	async openFlyleafComposer(file) {
		if (!file) return;
		new AnnotationComposer(
			this.app,
			{
				anchorRaw: "",
				workUri: workUriFor(this.settings.author, file.basename),
				docTitle: file.basename,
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
	 * Compose from a text selection in Reading mode: map the rendered DOM
	 * selection back to source offsets through the normalized-stream search
	 * (§11.6 fallback), then open the composer.
	 */
	openComposerFromReadingView() {
		const selection = activeDocument.getSelection() ?? null;
		if (!selection || selection.isCollapsed) {
			new Notice("Select text to annotate first.");
			return;
		}
		// Walk up from the selection to the nearest registered preview block.
		const anchorEl =
			selection.anchorNode instanceof HTMLElement
				? selection.anchorNode
				: selection.anchorNode?.parentElement;
		/** @type {HTMLElement | null} */
		let blockEl = anchorEl ?? null;
		while (blockEl && !this.previewRegistry.has(blockEl)) {
			blockEl = blockEl.parentElement;
		}
		const registered = blockEl ? this.previewRegistry.get(blockEl) : null;
		if (!registered || !blockEl) {
			new Notice("Select text inside the rendered note.");
			return;
		}

		const { file } = registered;
		this.decorateSelectionRange(blockEl, selection, file).catch((err) =>
			console.error("volvelle: compose from reading failed", err),
		);
	}

	/**
	 * @param {HTMLElement} blockEl
	 * @param {Selection} selection
	 * @param {TFile} file
	 */
	async decorateSelectionRange(blockEl, selection, file) {
		const { buildRenderedIndex } = await import("./reading.js");
		const { text: rendered, chars } = buildRenderedIndex(blockEl);
		// Locate the selection range in the rendered char index.
		let startChar = -1;
		let endChar = -1;
		for (let i = 0; i < chars.length; i++) {
			if (
				chars[i].node === selection.anchorNode &&
				chars[i].offset === selection.anchorOffset
			)
				startChar = i;
			if (
				chars[i].node === selection.focusNode &&
				chars[i].offset === selection.focusOffset
			)
				endChar = i + 1;
		}
		if (startChar === -1 || endChar === -1 || endChar <= startChar) {
			new Notice("Volvelle: selection could not be mapped to the note text.");
			return;
		}
		const { docHash, docText } = await this.computeSpansForFile(file);
		const needle = rendered.slice(startChar, endChar);
		const before = rendered.slice(Math.max(0, startChar - 24), startChar);
		const after = rendered.slice(endChar, endChar + 24);
		const { normalizeWithMap, normalize } = await import(
			"../../../lib/normalize.js"
		);
		const { text: normDoc, offsets } = normalizeWithMap(docText);
		const match = findInNormalized(
			normDoc,
			normalize(needle),
			normalize(before),
			normalize(after),
		);
		if (match === null) {
			new Notice("Volvelle: selection not found in the note source.");
			return;
		}
		// Normalized-stream span -> raw source bytes -> anchor text.
		const startByte = offsets[match.start];
		const endByte = offsets[match.end] ?? offsets[offsets.length - 1];
		const byteMap = createByteMap(docText);
		const fromChar = byteMap.byteToChar(startByte);
		const anchorRaw = docText.slice(
			byteMap.charToByte(byteMap.byteToChar(startByte)),
			byteMap.charToByte(byteMap.byteToChar(endByte)),
		);
		const section = deriveSection(docText, fromChar);
		const prefix = normDoc.slice(Math.max(0, match.start - 24), match.start);
		const suffix = normDoc.slice(match.end, match.end + 24);

		new AnnotationComposer(
			this.app,
			{
				anchorRaw,
				workUri: workUriFor(this.settings.author, file.basename),
				docTitle: file.basename,
				docHash,
				offset: `${startByte},${endByte - startByte}`,
				prefix,
				suffix,
				section,
				defaultScope: this.settings.scope,
				author: this.settings.author,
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
	 * Open the popup card for a span near its editor or click coordinates.
	 *
	 * @param {import('./decorations.js').AnnotationSpan} span
	 * @param {{ x: number, y: number }} [coords] - Click coordinates; CM coords when absent.
	 */
	openPopupForSpan(span, coords) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = view ? cmView(view.editor) : null;
		let resolved = coords ?? { x: 40, y: 120 };
		if (cm && span.from >= 0 && !coords) {
			const cmCoords =
				/** @type {{ left: number, bottom: number } | undefined} */ (
					cm.coordsAtPos(span.from)
				);
			if (cmCoords) resolved = { x: cmCoords.left, y: cmCoords.bottom };
		}
		this.popup.show(span, resolved, this.app, {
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
		// Scoped walk of the annotations tree only (adapter.list), so the
		// plugin never enumerates the whole vault.
		const sidecarPaths = await this.listSidecarPaths(
			this.settings.annotationsDir,
		);
		for (const sidecarPath of sidecarPaths) {
			if (
				sidecarPath === sidecarPathFor(this.settings.annotationsDir, file.path)
			) {
				continue;
			}
			let text = "";
			try {
				text = await this.app.vault.adapter.read(sidecarPath);
			} catch {
				continue;
			}
			const { records } = parseRecfile(text);
			for (const rec of records.slice(1)) {
				if (isVouchRecord(rec)) continue; // §11.10 skip rule
				if (!rec.target2) continue;
				const target = parseTarget2(rec.target2);
				if (target.work === workUri) {
					inbound.push({
						sidecar: sidecarPath,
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

	/**
	 * List `.rec` sidecar paths under one directory tree through the
	 * adapter, without enumerating the whole vault.
	 *
	 * @param {string} dir
	 * @returns {Promise<string[]>}
	 */
	async listSidecarPaths(dir) {
		/** @type {string[]} */
		const out = [];
		/** @type {string[]} */
		const stack = [dir];
		while (stack.length > 0) {
			const current = stack.pop();
			if (!current) continue;
			/** @type {{ files: string[], folders: string[] }} */
			let listing;
			try {
				listing = await this.app.vault.adapter.list(current);
			} catch {
				continue;
			}
			for (const path of listing.files) {
				if (path.endsWith(".rec")) out.push(path);
			}
			stack.push(...listing.folders);
		}
		return out;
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
	/** @type {number | undefined} */
	let timer;
	return () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(fn, ms);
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

	/**
	 * Declarative settings (Obsidian 1.13+): makes the settings appear in
	 * Obsidian's settings search. The imperative display() above still
	 * renders the tab on older Obsidian versions.
	 *
	 * @returns {import('obsidian').SettingDefinitionItem[]}
	 */
	getSettingDefinitions() {
		/** @type {import('obsidian').SettingDefinitionItem[]} */
		return [
			{
				name: "Author handle",
				desc: "Stored on new annotations; drives the work URI.",
				control: { type: "text", key: "author", defaultValue: "bergie" },
			},
			{
				name: "Annotations directory",
				desc: "User layer sidecars (§11.1).",
				control: {
					type: "text",
					key: "annotationsDir",
					defaultValue: "sys/annotations",
				},
			},
			{
				name: "Margin directory",
				desc: "Agent marginalia layer (§11.1).",
				control: { type: "text", key: "marginDir", defaultValue: "sys/margin" },
			},
			{
				name: "Default scope tag",
				desc: "Written as `scope:` on new records.",
				control: { type: "text", key: "scope", defaultValue: "" },
			},
		];
	}

	/**
	 * @param {string} key
	 * @returns {unknown}
	 */
	getControlValue(key) {
		const settings = /** @type {Record<string, unknown>} */ (
			this.plugin.settings
		);
		return settings[key];
	}

	/**
	 * @param {string} key
	 * @param {unknown} value
	 */
	setControlValue(key, value) {
		const settings = /** @type {Record<string, unknown>} */ (
			this.plugin.settings
		);
		settings[key] = value;
		this.plugin.saveData(this.plugin.settings);
	}
}
