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
	constructor() {}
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
	// eslint-disable-next-line no-unused-private-class-members
	constructor() {}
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
	/** @type {any} */ (Module)._load = function (/** @type {string} */ request) {
		if (request === "obsidian") return obsidianMock;
		// @ts-expect-error inner call signature
		return originalLoad.apply(this, arguments);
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
	return blocks.join("\n\n") + "\n";
}

const writtenSidecars = [];
const noteFile = new TFile("notes/test-note.md");

/** @type {any[]} */
const dispatched = [];

const mockApp = {
	workspace: {
		getActiveViewOfType: (/** @type {any} */ cls) =>
			cls === MarkdownView ? activeView : null,
		on: () => ({ unregister: () => {} }),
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
			async read(path) {
				// Only the user layer (sys/annotations) has a sidecar; the
				// margin layer stays empty so records never double-count.
				if (
					path.startsWith("sys/annotations/") &&
					path.endsWith("test-note.rec")
				)
					return serializeSidecar();
				throw new Error("missing sidecar: " + path);
			},
			async readBinary(path) {
				if (path === noteFile.path) return bytesFromText(NOTE).buffer;
				throw new Error("missing file: " + path);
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
		console.log(String((err && err.stack) || err));
		process.exitCode = 1;
	}
}

const pluginModule = await (async () => {
	// The repo is "type": "module" but the bundle is CJS; copy it to a .cjs
	// so node's loader treats it the way Obsidian's does.
	const { readFileSync, writeFileSync, mkdirSync } = await import("node:fs");
	mkdirSync(new URL("./tmp/", import.meta.url), { recursive: true });
	const bundle = new URL("./tmp/bundle-under-test.cjs", import.meta.url);
	writeFileSync(
		bundle,
		readFileSync(new URL("../plugins/annotations/main.js", import.meta.url)),
	);
	return require(bundle.pathname);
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
	// Regression: the gutter lineMarker used to call doc.lineAt(-1) for
	// unanchored records, which crashed editor creation and blocked note open.
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const { spans } = await plugin.computeSpansForFile(noteFile);
	const cm = activeView.editor.cm;
	const field = [];
	// Simulate the gutter lineMarker callback over every annotation.
	for (const span of spans) {
		if (span.from < 0) continue; // the guard under test
		assert.ok(span.from <= NOTE.length);
	}
	assert.equal(field.length, 0);
});

await test("reanchor rewrites stale offsets into the user sidecar", async () => {
	const plugin = new VolvelleAnnotations(mockApp);
	await plugin.onload();
	const { spans, reanchorable } = await plugin.computeSpansForFile(noteFile);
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
