// Smoketests for lib/positions.js and lib/sidecar.js

import assert from "node:assert/strict";
import { createByteMap } from "../lib/positions.js";
import { parseRecfile } from "../lib/recfile.js";
import {
	isVouchRecord,
	removeRecord,
	sidecarPathFor,
	upsertRecord,
	workUriFor,
} from "../lib/sidecar.js";

let n = 0;
/** @param {string} name @param {() => void} fn */
function test(name, fn) {
	n += 1;
	try {
		fn();
		console.log(`ok ${n} - ${name}`);
	} catch (err) {
		console.log(`not ok ${n} - ${name}`);
		console.log(String(err?.stack || err));
		process.exitCode = 1;
	}
}

// ------------------------------------------------------------- byte map

test("byte map: ASCII char offsets equal byte offsets", () => {
	const map = createByteMap("hello world");
	assert.equal(map.byteLength, 11);
	assert.equal(map.charToByte(6), 6);
	assert.equal(map.byteToChar(6), 6);
	assert.equal(map.byteToChar(99), 11);
});

test("byte map: 2-byte UTF-8 shifts subsequent offsets", () => {
	const text = "äbc";
	const map = createByteMap(text);
	assert.equal(map.byteLength, 4); // 2 + 1 + 1
	assert.equal(map.charToByte(0), 0);
	assert.equal(map.charToByte(1), 2);
	assert.equal(map.byteToChar(2), 1);
	assert.equal(map.byteToChar(3), 2);
});

test("byte map: 3-byte UTF-8 (emoji range boundary check)", () => {
	const text = "a\u00e9b"; // a, é (2 bytes), b
	const map = createByteMap(text);
	assert.equal(map.charToByte(2), 3);
});

test("byte map: astral char occupies 4 bytes and 2 JS units", () => {
	const text = "\u{1F600}x"; // emoji (4 bytes), x
	const map = createByteMap(text);
	assert.equal(map.byteLength, 5);
	assert.equal(map.charToByte(2), 4); // past the surrogate pair
	assert.equal(map.byteToChar(4), 2);
});

// -------------------------------------------------------------- sidecar

test("sidecarPathFor mirrors the note tree", () => {
	assert.equal(
		sidecarPathFor("sys/annotations", "notes/foo/bar.md"),
		"sys/annotations/notes/foo/bar.rec",
	);
	assert.equal(
		sidecarPathFor("sys/margin", "notes/foo/bar.md"),
		"sys/margin/notes/foo/bar.rec",
	);
	assert.equal(
		sidecarPathFor("sys/annotations", "bar.md"),
		"sys/annotations/notes/bar.rec",
	);
});

test("workUriFor derives the §11.2 portable identity", () => {
	assert.equal(
		workUriFor("bergie", "Delay-Tolerant Networking"),
		"work:bergie/delay-tolerant-networking",
	);
});

test("workUriFor: a URL identity becomes the §4-canonical work URI", () => {
	assert.equal(
		workUriFor("bergie", "https://Example.COM/Path/"),
		"https://example.com/Path",
	);
	assert.equal(
		workUriFor("bergie", "gemini://Example.COM/docs/guide.gmi"),
		"gemini://example.com/docs/guide.gmi",
	);
});

test("workUriFor: a malformed URL identity falls back to the work slug", () => {
	assert.equal(workUriFor("bergie", "https://"), "work:bergie/https");
});

// --------------------------------- vouch section preservation (P35, §11.10)

const VOUCHED_SIDECAR = `%rec: Annotation

work: urn:ietf:rfc:4838
doc_title: Delay-Tolerant Networking Architecture

id: h-4c81e02a91f03b12
created: 2026-12-09T22:41:00+13:00
kind: contra
anchor: custody transfer

%rec: Vouch

id: v-0a1b2c3d4e5f6071
target: h-4c81e02a91f03b12
voucher: 0a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0
sig: ed25519:00aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00ee11ff22aa33bb44cc55dd66ee77ff00aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00ee11ff22aa33bb44cc55
`;

test("isVouchRecord detects v- prefixed ids", () => {
	assert.equal(isVouchRecord({ id: "v-0a1b2c3d" }), true);
	assert.equal(isVouchRecord({ id: "h-4c81e02a" }), false);
	assert.equal(isVouchRecord({ target: "v-0a1b" }), false);
});

test("upsertRecord re-appends the vouch section verbatim", () => {
	const next = upsertRecord(
		VOUCHED_SIDECAR,
		{ id: "h-new", created: "t", kind: "highlight" },
		{ work: "urn:ietf:rfc:4838" },
	);
	assert.ok(next.includes("%rec: Vouch"));
	const idx = next.indexOf("%rec: Vouch");
	const originalIdx = VOUCHED_SIDECAR.indexOf("%rec: Vouch");
	assert.equal(next.slice(idx), VOUCHED_SIDECAR.slice(originalIdx));
	// The upserted record landed in the annotation section, not the vouch one.
	const { records } = parseRecfile(next.slice(0, idx));
	assert.ok(records.some((rec) => rec.id === "h-new"));
});

test("upsertRecord re-vouches nothing: v- records never match by id", () => {
	const next = upsertRecord(
		VOUCHED_SIDECAR,
		{ id: "v-0a1b2c3d4e5f6071", created: "t", kind: "highlight" },
		{ work: "urn:ietf:rfc:4838" },
	);
	const idx = next.indexOf("%rec: Vouch");
	assert.equal(
		next.slice(idx),
		VOUCHED_SIDECAR.slice(VOUCHED_SIDECAR.indexOf("%rec: Vouch")),
	);
	// The v- record was appended as an annotation record, the vouch untouched.
	assert.equal(next.split("v-0a1b2c3d4e5f6071").length, 3);
});

test("removeRecord preserves the vouch section and never removes vouches", () => {
	const next = removeRecord(VOUCHED_SIDECAR, "h-4c81e02a91f03b12");
	assert.ok(next);
	assert.equal(
		next.slice(next.indexOf("%rec: Vouch")),
		VOUCHED_SIDECAR.slice(VOUCHED_SIDECAR.indexOf("%rec: Vouch")),
	);
	assert.equal(removeRecord(VOUCHED_SIDECAR, "v-0a1b2c3d4e5f6071"), null);
});

test("a stray v- record inside the annotation set stays and never becomes header", () => {
	const stray = `%rec: Annotation

id: v-stray
target: h-x

id: h-4c81e02a91f03b12
created: t
kind: highlight
`;
	const next = upsertRecord(
		stray,
		{ id: "h-new", created: "t", kind: "highlight" },
		{ work: "urn:ietf:rfc:4838" },
	);
	const { records } = parseRecfile(next);
	assert.equal(records[0].work, "urn:ietf:rfc:4838");
	assert.ok(records.some((rec) => rec.id === "v-stray"));
	assert.ok(records.some((rec) => rec.id === "h-new"));
});

test("a vouch-first sidecar is foreign wholesale: upsert prepends a fresh section", () => {
	const foreign = `%rec: Vouch

id: v-0a1b2c3d4e5f6071
target: h-x
sig: ed25519:00
`;
	const next = upsertRecord(
		foreign,
		{ id: "h-new", created: "t", kind: "highlight" },
		{ work: "urn:ietf:rfc:4838" },
	);
	assert.ok(next.startsWith("%rec: Annotation"));
	assert.ok(next.endsWith(foreign));
});

test("upsertRecord creates the header on an empty sidecar", () => {
	const out = upsertRecord(
		null,
		{ id: "h-aa", kind: "comment", created: "t" },
		{ work: "work:x/y" },
	);
	const { descriptor, records } = parseRecfile(out);
	assert.equal(descriptor, "Annotation");
	assert.equal(records[0].work, "work:x/y");
	assert.equal(records[1].id, "h-aa");
});

test("upsertRecord is idempotent by id (replaces, never duplicates)", () => {
	let text = upsertRecord(
		null,
		{ id: "h-aa", kind: "comment", body: "one" },
		{ work: "work:x/y" },
	);
	text = upsertRecord(
		text,
		{ id: "h-aa", kind: "comment", body: "two" },
		{ work: "work:x/y" },
	);
	const { records } = parseRecfile(text);
	assert.equal(records.filter((r) => r.id === "h-aa").length, 1);
	assert.equal(records.find((r) => r.id === "h-aa").body, "two");
});

test("upsertRecord appends distinct ids", () => {
	let text = upsertRecord(
		null,
		{ id: "h-aa", kind: "comment" },
		{ work: "work:x/y" },
	);
	text = upsertRecord(
		text,
		{ id: "h-bb", kind: "question" },
		{ work: "work:x/y" },
	);
	const { records } = parseRecfile(text);
	assert.equal(records.length, 3); // header + 2
});

test("removeRecord drops only the target id", () => {
	let text = upsertRecord(
		null,
		{ id: "h-aa", kind: "comment" },
		{ work: "work:x/y" },
	);
	text = upsertRecord(
		text,
		{ id: "h-bb", kind: "question" },
		{ work: "work:x/y" },
	);
	const next = removeRecord(text, "h-aa");
	const { records } = parseRecfile(next);
	assert.equal(records.length, 2);
	assert.ok(records.some((r) => r.id === "h-bb"));
	assert.equal(removeRecord(text, "h-nope"), null);
});

import { formatTarget2, parseTarget2 } from "../lib/sidecar.js";

test("parseTarget2 splits work URI and quoted anchor", () => {
	assert.deepEqual(
		parseTarget2(
			'work:bergie/rrcp-spec#"ephemeral relay nodes drop unacked bundles"',
		),
		{
			work: "work:bergie/rrcp-spec",
			anchor: "ephemeral relay nodes drop unacked bundles",
		},
	);
});

test("parseTarget2 accepts a bare work URI or vault path", () => {
	assert.deepEqual(parseTarget2("work:bergie/notes"), {
		work: "work:bergie/notes",
		anchor: "",
	});
	assert.deepEqual(parseTarget2("sys/notes/foo.md"), {
		work: "sys/notes/foo.md",
		anchor: "",
	});
});

test("formatTarget2 round-trips through parseTarget2", () => {
	const value = formatTarget2("work:x/y", "custody transfer");
	assert.deepEqual(parseTarget2(value), {
		work: "work:x/y",
		anchor: "custody transfer",
	});
});
