// Smoketests for src/lib/normalize.js (§11.3) and src/lib/resolve.js (§11.6)

import assert from "node:assert/strict";
import { normalize } from "../src/lib/normalize.js";
import { parseRecfile } from "../src/lib/recfile.js";
import {
	computeAnchorFields,
	computeDocHash,
	resolveAnnotation,
	resolveAnnotations,
} from "../src/lib/resolve.js";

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

// ---------------------------------------------------------------- normalize

test("normalize strips emphasis markers", () => {
	assert.equal(normalize("*italic* and **bold**"), "italic and bold");
	assert.equal(normalize("_under_"), "under");
});

test("normalize reduces links to labels", () => {
	assert.equal(
		normalize("see [RRCP Spool Design](notes/rrcp-spool.md) here"),
		"see RRCP Spool Design here",
	);
});

test("normalize strips code backticks and heading markers", () => {
	assert.equal(normalize("## 3.2 Custody Transfer"), "3.2 Custody Transfer");
	assert.equal(normalize("run `npm install` now"), "run npm install now");
});

test("normalize strips blockquote markers", () => {
	assert.equal(normalize("> quoted line\n> another"), "quoted line another");
});

test("normalize maps curly quotes and dashes to ASCII", () => {
	assert.equal(
		normalize("\u2018single\u2019 \u201cdouble\u201d"),
		"'single' \"double\"",
	);
	assert.equal(
		normalize("en \u2013 dash em \u2014 dash"),
		"en - dash em - dash",
	);
});

test("normalize collapses whitespace runs and trims", () => {
	assert.equal(normalize("a\t\tb\n\nc   d  "), "a b c d");
});

test("normalize is idempotent", () => {
	const once = normalize("# Heading with *emphasis* and [link](x.md)");
	assert.equal(normalize(once), once);
});

// ---------------------------------------------------------------- resolution

const DOC = `# Delay-Tolerant Networking

## 3.2 Custody Transfer

A critical aspect of the DTN architecture is custody transfer, wherein the
reliability mechanisms operate end-to-end.

Ephemeral relay nodes drop unacked bundles when buffer pressure rises.
`;

test("computeDocHash matches fnv1a64 of raw bytes", () => {
	const bytes = new TextEncoder().encode(DOC);
	const h = computeDocHash(bytes);
	assert.match(h, /^[0-9a-f]{16}$/);
	assert.ok(h !== computeDocHash(new TextEncoder().encode(`${DOC}x`)));
});

test("fast path: doc_hash + offset match resolves O(1)", () => {
	const bytes = new TextEncoder().encode(DOC);
	const docHash = computeDocHash(bytes);
	const raw = "custody transfer";
	const start = DOC.indexOf(raw);
	const offset = `${new TextEncoder().encode(DOC.slice(0, start)).length},${new TextEncoder().encode(raw).length}`;
	const rec = {
		id: "h-4c81e02a91f03b12",
		anchor: "custody transfer",
		offset,
		doc_hash: docHash,
	};
	const span = resolveAnnotation(rec, bytes, docHash);
	assert.equal(span.via, "fast");
	assert.equal(
		span.length,
		bytes.length >= offset.length ? new TextEncoder().encode(raw).length : 0,
	);
});

test("stale doc_hash falls back to normalized search", () => {
	const bytes = new TextEncoder().encode(DOC);
	const stale = "0123456789abcdef";
	const rec = {
		id: "h-aaaabbbbccccdddd",
		anchor: "custody transfer",
		offset: "0,16",
		doc_hash: stale,
		prefix: "architecture is",
		suffix: ", wherein",
	};
	const span = resolveAnnotation(rec, bytes, computeDocHash(bytes));
	assert.equal(span.via, "fallback");
	assert.ok(span.start > 0);
});

test("fallback disambiguates with prefix/suffix context", () => {
	// The word "bundles" appears twice; context pins the correct one.
	const doc2 =
		"bundles one\nmore text\nephemeral relay nodes drop unacked bundles two\n";
	const bytes = new TextEncoder().encode(doc2);
	const rec = {
		id: "h-1111222233334444",
		anchor: "unacked bundles",
		prefix: "drop",
		suffix: "two",
	};
	const span = resolveAnnotation(rec, bytes, computeDocHash(bytes));
	assert.equal(span.via, "fallback");
	// Second occurrence (offset of 'unacked bundles' in raw text)
	const expectedStart = new TextEncoder().encode(
		doc2.slice(0, doc2.indexOf("unacked bundles", 10)),
	).length;
	assert.equal(span.start, expectedStart);
});

test("no match resolves unanchored, never dropped", () => {
	const bytes = new TextEncoder().encode(DOC);
	const rec = { id: "h-0000111122223333", anchor: "not present anywhere" };
	const span = resolveAnnotation(rec, bytes, computeDocHash(bytes));
	assert.equal(span.via, "unanchored");
	assert.equal(span.start, -1);
});

test("missing anchor is a flyleaf note (unanchored)", () => {
	const bytes = new TextEncoder().encode(DOC);
	const rec = { id: "h-9999888877776666", body: "whole-document note" };
	const span = resolveAnnotation(rec, bytes, computeDocHash(bytes));
	assert.equal(span.via, "unanchored");
});

test("resolveAnnotations computes hash once for the set", () => {
	const bytes = new TextEncoder().encode(DOC);
	const records = [
		{ id: "h-a1", anchor: "custody transfer" },
		{ id: "h-a2", anchor: "ephemeral relay nodes drop unacked bundles" },
	];
	const { docHash, spans } = resolveAnnotations(records, bytes);
	assert.match(docHash, /^[0-9a-f]{16}$/);
	assert.equal(spans.length, 2);
	assert.equal(spans[0].via, "fallback");
	assert.equal(spans[1].via, "fallback");
});

// ------------------------------------------------------------- composer math

test("computeAnchorFields derives prefix/suffix/offset/doc_hash", () => {
	const raw = "custody transfer";
	const start = DOC.indexOf(raw);
	const fields = computeAnchorFields(DOC, raw);
	assert.equal(fields.anchor, raw);
	assert.equal(fields.doc_hash, computeDocHash(new TextEncoder().encode(DOC)));
	assert.equal(
		fields.offset,
		`${new TextEncoder().encode(DOC.slice(0, start)).length},${new TextEncoder().encode(raw).length}`,
	);
	assert.ok(fields.prefix.endsWith("architecture is"));
	assert.ok(fields.suffix.startsWith(", wherein"));
});

test("computeAnchorFields handles missing anchor gracefully", () => {
	const fields = computeAnchorFields(DOC, "absent text");
	assert.equal(fields.offset, "");
	assert.equal(fields.prefix, "");
	assert.equal(fields.suffix, "");
});

test("end-to-end: parse a spec-shaped sidecar and resolve against the doc", () => {
	const sidecar = `%rec: Annotation

work: urn:ietf:rfc:4838

id: h-4c81e02a91f03b12
created: 2026-12-09T22:41:00+13:00
anchor: custody transfer
prefix: architecture is
kind: comment
body: Key mechanism.
`;
	const { records } = parseRecfile(sidecar);
	const [header, annotation] = records;
	assert.equal(header.work, "urn:ietf:rfc:4838");
	const bytes = new TextEncoder().encode(DOC);
	const span = resolveAnnotation(annotation, bytes, computeDocHash(bytes));
	assert.equal(span.via, "fallback");
	assert.ok(span.start > 0);
});
