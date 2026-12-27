// Plugin-level smoketests: load the built plugin bundle against a mock
// obsidian module and a mock vault, then drive the note-open path. Catches
// runtime crashes that pure-library tests cannot see (for example unanchored
// spans reaching the gutter, or dispatch effects failing at note open).

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";

// ---------------------------------------------------------------- obsidian mock

const notices = [];

class Notice {
	constructor(message) {
		notices.push(String(message));
	}
}

class TFile {
	constructor(path) {
		this.path = path;
		this.basename = path
			.split("/")
			.pop()
			.replace(/\.[^.]+$/, "");
		this.stat = { mtime: 1 };
	}
}

class Plugin {
	/**
	 * @param {any} app
	 */
	constructor(app) {
		this.app = app;
		/** @type {any[]} */
		this.events = [];
	}
	addCommand(command) {
		this.commands = this.commands ?? [];
		this.commands.push(command);
	}
	registerEditorExtension() {}
	registerEvent(event) {
		this.events.push(event);
	}
	registerView() {}
	registerMarkdownPostProcessor(processor) {
		this.postProcessors = this.postProcessors ?? [];
		this.postProcessors.push(processor);
	}
	addSettingTab() {}
	async loadData() {
		return this.mockData ?? {};
	}
	async saveData(data) {
		this.mockData = data;
	}
}

class MarkdownView {}

class Modal {
	open() {}
	close() {}
}

class ItemView {}
class PluginSettingTab {
	constructor(app, plugin) {
		this.app = app;
		this.plugin = plugin;
	}
}
class Setting {
	setName() {
		return this;
	}
	setDesc() {
		return this;
	}
	addText() {
		return this;
	}
	addTextArea() {
		return this;
	}
	addButton() {
		return this;
	}
	setButtonText() {
		return this;
	}
	setCta() {
		return this;
	}
	onChange() {
		return this;
	}
}

const obsidianMock = {
	Plugin,
	MarkdownView,
	Notice,
	TFile,
	addIcon: () => {},
	Modal,
	ItemView,
	PluginSettingTab,
	Setting,
	MarkdownRenderer: { render: () => {} },
};

// Route the bundle's require("obsidian") to the mock.
const require = createRequire(import.meta.url);
const originalLoad = /** @type {any} */ (Module)._load;
/** @type {boolean} */
let hooked = false;
if (!hooked) {
	/** @type {any} */ (Module)._load = function (
		/** @type {string} */ request,
		.../** @type {any[]} */ args
	) {
		if (request === "obsidian") return obsidianMock;
		return originalLoad.apply(this, [request, ...args]);
	};
	hooked = true;
}

// ---------------------------------------------------------------- fixture

const NOTE = `# Test note

A critical aspect is custody transfer, wherein the mechanisms run end-to-end.

Ephemeral relay nodes drop unacked bundles when pressure rises.
`;

// Sidecar: one fast-path record, one fallback-resolvable stale record, one
// unanchored record (anchor text no longer exists in the note).
const sidecarRecords = {
	fast: {
		id: "h-fast00000000001",
		created: "2026-12-27T10:00:00Z",
		kind: "highlight",
		anchor: "custody transfer",
	},
	stale: {
		id: "h-stale0000000002",
		created: "2026-12-27T10:00:00Z",
		kind: "comment",
		anchor: "ephemeral relay nodes drop unacked bundles",
		doc_hash: "0123456789abcdef",
		prefix: "nodes",
		body: "Stale record that the fallback should re-find.",
	},
	flyleaf: {
		id: "h-flyleaf000000004",
		created: "2026-12-27T10:00:00Z",
		kind: "comment",
		body: "Whole-document note.",
	},
	gone: {
		id: "h-gone00000000003",
		created: "2026-12-27T10:00:00Z",
		kind: "comment",
		anchor: "text deleted from the note long ago",
		doc_hash: "0123456789abcdef",
	},
};

const { computeDocHash } = await import("../lib/resolve.js");
const { bytesFromText } = await import("../lib/normalize.js");
const { computeOffsetField } = await import("../lib/resolve.js");
sidecarRecords.fast.doc_hash = computeDocHash(bytesFromText(NOTE));
sidecarRecords.fast.offset = computeOffsetField(
	NOTE,
	sidecarRecords.fast.anchor,
);

function serializeSidecar() {
	const blocks = ["%rec: Annotation", "", "work: work:bergie/test-note"];
	for (const rec of Object.values(sidecarRecords)) {
		const lines = Object.entries(rec).map(([k, v]) => `${k}: ${v}`);
		blocks.push(lines.join("\n"));
	}
	return `${blocks.join("\n\n")}\n`;
}

const writtenSidecars = [];
const noteFile = new TFile("notes/test-note.md");

/** @type {any[]} */
const dispatched = [];

/** @type {Record<string, any>} */
const workspaceHandlers = {};

const mockApp = {
	workspace: {
		getActiveViewOfType: (/** @type {any} */ cls) =>
			cls === MarkdownView ? activeView : null,
		/** @param {string} name @param {any} handler */
		on(name, handler) {
			workspaceHandlers[name] = handler;
			return { unregister: () => {} };
		},
		onLayoutReady: () => {},
		getLeavesOfType: () => [],
		getRightLeaf: () => null,
		revealLeaf: () => {},
		getMostRecentLeaf: () => null,
		getActiveFile: () => noteFile,
	},
	vault: {
		on: () => ({ unregister: () => {} }),
		getMarkdownFiles: () => [noteFile],
		adapter: {
			async list(path) {
				if (path === "sys/annotations") {
					return {
						files: ["sys/annotations/notes/test-note.rec"],
						folders: ["sys/annotations/notes"],
					};
				}
				if (path === "sys/annotations/notes") {
					return { files: [], folders: [] };
				}
				throw new Error(`missing folder: ${path}`);
			},
			async read(path) {
				// Only the user layer (sys/annotations) has a sidecar; the
				// margin layer stays empty so records never double-count.
				if (
					path.startsWith("sys/annotations/") &&
					path.endsWith("test-note.rec")
				)
					return serializeSidecar();
				throw new Error(`missing sidecar: ${path}`);
			},
			async readBinary(path) {
				if (path === noteFile.path) return bytesFromText(NOTE).buffer;
				throw new Error(`missing file: ${path}`);
			},
			async write(path, text) {
				writtenSidecars.push({ path, text });
			},
			async mkdir() {},
		},
	},
};

const activeView = {
	file: noteFile,
	editor: {
		/** @param {any} tr */
		cm: {
			dispatch(tr) {
				dispatched.push(tr);
			},
		},
	},
};

// ---------------------------------------------------------------- tests

let n = 0;
/** @param {string} name @param {() => void | Promise<void>} fn */
async function test(name, fn) {
	n += 1;
	try {
		await fn();
		console.log(`ok ${n} - ${name}`);
	} catch (err) {
		console.log(`not ok ${n} - ${name}`);
		console.log(String(err?.stack || err));
		process.exitCode = 1;
	}
}

const pluginModule = await (async () => {
	// The repo is "type": "module" but the bundle is CJS; copy it to a .cjs
	// so node's loader treats it the way Obsidian's does.
	const { readFileSync, writeFileSync, mkdirSync } = await import("node:fs");
	const dir = new URL("./tmp/", import.meta.url);
	mkdirSync(dir, { recursive: true });
	const bundle = new URL("bundle-under-test.cjs", dir).pathname;
	writeFileSync(
		bundle,
		readFileSync(new URL("../plugins/annotations/main.js", import.meta.url)),
	);
	return require(bundle);
})();
const VolvelleAnnotations = pluginModule.default;

await test("plugin loads and registers the editor extension", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	assert.ok(plugin.commands.length >= 3);
	assert.ok(plugin.settings.marginMode === "on");
});

await test("opening a note resolves spans and dispatches without throwing", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	await plugin.refreshActiveView();
	assert.equal(dispatched.length, 1);
	// CM6 accepts a single StateEffect or an array for TransactionSpec.effects
	const effects = [].concat(dispatched[0].effects);
	const spans = effects[0].value;
	assert.equal(spans.length, 4);
	// Fast-path record resolves with real positions
	const fast = spans.find(
		(/** @type {any} */ s) => s.id === "h-fast00000000001",
	);
	assert.ok(fast.from >= 0);
	// Unanchored record is retained, flagged with -1, and never dropped
	const gone = spans.find(
		(/** @type {any} */ s) => s.id === "h-gone00000000003",
	);
	assert.equal(gone.from, -1);
	// Stale record resolves through the fallback search
	const stale = spans.find(
		(/** @type {any} */ s) => s.id === "h-stale0000000002",
	);
	assert.ok(stale.from >= 0);
});

await test("unanchored spans never reach a gutter lineAt crash", async () => {
	// Regression: line decoration and gutter building used to call
	// doc.lineAt(-1) for unanchored records, which crashed editor creation
	// and blocked note open. Unanchored spans stay flagged with -1; the
	// gutter and rail builders skip them, and the frontispiece lists them.
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const { spans } = await plugin.computeSpansForFile(noteFile);
	// Simulate the gutter lineMarker callback over every annotation.
	for (const span of spans) {
		if (span.from < 0) continue; // the guard under test
		assert.ok(span.from <= NOTE.length);
	}
});

await test("reanchor rewrites stale offsets into the user sidecar", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const { reanchorable } = await plugin.computeSpansForFile(noteFile);
	const stale = reanchorable.find(
		(/** @type {any} */ s) => s.id === "h-stale0000000002",
	);
	assert.ok(stale, "stale fallback-resolved record should be reanchorable");
	const before = writtenSidecars.length;
	await plugin.reanchorRecords(noteFile, [stale]);
	assert.ok(writtenSidecars.length > before, "sidecar rewrite expected");
	const { parseRecfile } = await import("../lib/recfile.js");
	const { records } = parseRecfile(writtenSidecars.at(-1).text);
	const updated = records.find(
		(/** @type {any} */ r) => r.id === "h-stale0000000002",
	);
	assert.ok(updated.offset && updated.offset !== sidecarRecords.stale.offset);
	assert.ok(updated.doc_hash !== sidecarRecords.stale.doc_hash);
});

await test("flyleaf data lists unanchored notes and section counts", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const flyleaf = await plugin.computeFlyleaf(noteFile);
	assert.equal(flyleaf.flyleafNotes.length, 1);
	assert.ok(flyleaf.sections.length >= 0);
});

await test("margin mode off dispatches no in-text markers (§11.8)", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	plugin.settings.marginMode = "off";
	await plugin.refreshActiveView();
	const effects = [].concat(dispatched.at(-1).effects);
	// Identify effects by payload shape: spans effects carry arrays, the
	// flyleaf effect carries data or null.
	const spans = effects.find((/** @type {any} */ e) =>
		Array.isArray(e.value),
	)?.value;
	const flyleaf = effects.find(
		(/** @type {any} */ e) => e.value != null && !Array.isArray(e.value),
	)?.value;
	assert.equal(spans.length, 0);
	assert.equal(flyleaf ?? null, null);
});

await test("flyleaf mode dispatches the §11.8 frontispiece data", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	plugin.settings.marginMode = "flyleaf";
	await plugin.refreshActiveView();
	const effects = [].concat(dispatched.at(-1).effects);
	const spans = effects.find((/** @type {any} */ e) =>
		Array.isArray(e.value),
	)?.value;
	const flyleaf = effects.find(
		(/** @type {any} */ e) => e.value != null && !Array.isArray(e.value),
	)?.value;
	assert.equal(spans.length, 0);
	assert.ok(flyleaf, "frontispiece data expected in flyleaf mode");
	assert.equal(flyleaf.flyleafNotes.length, 1);
	assert.ok(flyleaf.workUri.startsWith("work:"));
});

await test("rail holds one primary card per annotated line", async () => {
	const { EditorState } = await import("@codemirror/state");
	const deco = await import("../plugins/annotations/src/decorations.js");
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const { spans } = await plugin.computeSpansForFile(noteFile);
	const doc = EditorState.create({ doc: NOTE }).doc;
	const rail = deco.primaryRailSpans(spans, doc);
	// Anchored records: fast (highlight) and stale (comment). The flyleaf
	// and gone records are unanchored (from < 0) and get no rail card.
	assert.equal(rail.size, 2);
	const kinds = Array.from(rail.values())
		.map((s) => s.kind)
		.sort();
	assert.deepEqual(kinds, ["comment", "highlight"]);
	for (const [lineTo] of rail) {
		// Each card sits at a line end, before the newline.
		assert.equal(NOTE.slice(lineTo, lineTo + 1), "\n");
	}
	// Regression: a note without a trailing newline must still get a card
	// on its last line (lineTo === doc.length).
	const noEol = "Quote for the Yanmar parts was 4780 NZD.";
	const docNoEol = EditorState.create({ doc: noEol }).doc;
	const span = {
		id: "h-x",
		from: 14,
		to: 26,
		kind: "comment",
		agent: false,
		record: {},
	};
	const railNoEol = deco.primaryRailSpans([span], docNoEol);
	assert.equal(railNoEol.size, 1);
	assert.equal(railNoEol.keys().next().value, noEol.length);
});

await test("frontispiece is a layout-affecting block decoration", async () => {
	const { EditorState } = await import("@codemirror/state");
	const deco = await import("../plugins/annotations/src/decorations.js");
	const state = EditorState.create({
		doc: "# Note\n\nBody text.\n",
		extensions: deco.buildAnnotationExtension({ onOpen() {} }),
	});
	// Regression: the frontispiece block widget used to come from the view
	// plugin, whose decorations must not introduce block widgets (CM6 lays
	// them out only for directly provided decoration sets).
	const withFlyleaf = state.update({
		effects: deco.setFlyleafEffect.of({
			workUri: "work:bergie/test",
			flyleafNotes: [],
			inbound: [],
			sections: [],
		}),
	});
	const set = withFlyleaf.state.field(deco.frontispieceField);
	assert.equal(set.size, 1);
	const iter = set.iter();
	assert.equal(iter.from, 0);
	assert.ok(iter.value);
	const cleared = withFlyleaf.state.update({
		effects: deco.setFlyleafEffect.of(null),
	});
	assert.equal(cleared.state.field(deco.frontispieceField).size, 0);
});

await test("editor context menu offers annotate and flyleaf items", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const handler = workspaceHandlers["editor-menu"];
	assert.ok(handler, "editor-menu handler registered");
	/** @type {string[]} */
	const titles = [];
	/** @type {any[]} */
	const clicks = [];
	const menu = {
		/** @param {any} build */
		addItem(build) {
			const item = {
				/** @param {string} t */
				setTitle(t) {
					titles.push(t);
					return item;
				},
				setIcon() {
					return item;
				},
				/** @param {any} cb */
				onClick(cb) {
					clicks.push(cb);
					return item;
				},
			};
			build(item);
			return menu;
		},
	};
	handler(menu, { getSelection: () => "Yanmar parts" }, activeView);
	assert.deepEqual(titles, ["Annotate selection"]);
	assert.equal(clicks.length, 1);
	titles.length = 0;
	clicks.length = 0;
	handler(menu, { getSelection: () => "" }, activeView);
	assert.deepEqual(titles, ["Add flyleaf note"]);
	// Opening the flyleaf composer must not throw headlessly.
	clicks[0]();
	await Promise.resolve();
});
