// Smoketests for lib/recfile.js — run with plain `node test/test-recfile.mjs`.
// Stamp-based TAP-ish output: prints `ok N` / `not ok N` and exits non-zero on failure.

import assert from "node:assert/strict";
import {
	parseRecfile,
	parseRecfileSets,
	serializeRecfile,
} from "../lib/recfile.js";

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

const SAMPLE = `%rec: Annotation

work: urn:ietf:rfc:4838
doc_title: Delay-Tolerant Networking Architecture
doc_author: V. Cerf et al.
author: bergie

id: h-4c81e02a91f03b12
author: bergie
created: 2026-12-09T22:41:00+13:00
section: 3.2 Custody Transfer
doc_hash: a4f1c9082b77e104
offset: 14820,16
prefix: models such as
anchor: custody transfer
suffix: in delay-tolerant networks
kind: contra
target2: work:bergie/rrcp-spec#"ephemeral relay nodes drop unacked bundles"
scope: volvelle
body: Direct tension with ephemeral relays in [RRCP Spool Design](notes/rrcp-spool.md) that cannot guarantee persistent storage across hops.
`;

test("parses descriptor", () => {
	const { descriptor } = parseRecfile(SAMPLE);
	assert.equal(descriptor, "Annotation");
});

test("parses header + annotation records", () => {
	const { records } = parseRecfile(SAMPLE);
	assert.equal(records.length, 2);
	assert.equal(records[0].work, "urn:ietf:rfc:4838");
	assert.equal(records[0].doc_title, "Delay-Tolerant Networking Architecture");
	assert.equal(records[1].id, "h-4c81e02a91f03b12");
	assert.equal(records[1].kind, "contra");
	assert.equal(records[1].offset, "14820,16");
});

test("values keep inline markdown and quotes", () => {
	const { records } = parseRecfile(SAMPLE);
	assert.equal(
		records[1].target2,
		'work:bergie/rrcp-spec#"ephemeral relay nodes drop unacked bundles"',
	);
	assert.equal(
		records[1].body,
		"Direct tension with ephemeral relays in [RRCP Spool Design](notes/rrcp-spool.md) that cannot guarantee persistent storage across hops.",
	);
});

test("comments and malformed lines are skipped", () => {
	const text =
		"# leading comment\n\nKeyA: one\n: broken line\n123bad: nope\n\nKeyB: two\n";
	const { records } = parseRecfile(text);
	assert.deepEqual(records, [{ KeyA: "one" }, { KeyB: "two" }]);
});

test("roundtrip preserves records", () => {
	const { descriptor, records } = parseRecfile(SAMPLE);
	const out = serializeRecfile(records, descriptor);
	const back = parseRecfile(out);
	assert.deepEqual(back, { descriptor, records });
});

test("serialized output ends with trailing LF and no CR", () => {
	const out = serializeRecfile([{ A: "b" }], "X");
	assert.ok(out.endsWith("\n"));
	assert.ok(!out.includes("\r"));
});

test("blank lines inside values are forbidden (single-line fields)", () => {
	const text = "A: one\n\nA: two\n";
	const { records } = parseRecfile(text);
	assert.equal(records.length, 2);
});

// ------------------------------------------- two-descriptor sidecar (P35)

const VOUCHED = `${SAMPLE}
%rec: Vouch

id: v-0a1b2c3d4e5f6071
target: h-4c81e02a91f03b12
target_hash: 1220a4f1c9082b77e104a4f1c9082b77e104a4f1c9082b77e104a4f1c9082b77e104
voucher: 0a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0
vouched_at: 2026-12-31T10:00:00+13:00
sig: ed25519:00aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00ee11ff22aa33bb44cc55dd66ee77ff00aa11bb22cc33dd44ee55ff66aa77bb88cc99dd00ee11ff22aa33bb44cc55
`;

test("parseRecfileSets returns every record set", () => {
	const sets = parseRecfileSets(VOUCHED);
	assert.equal(sets.length, 2);
	assert.equal(sets[0].descriptor, "Annotation");
	assert.equal(sets[0].records.length, 2);
	assert.equal(sets[1].descriptor, "Vouch");
	assert.equal(sets[1].records.length, 1);
	assert.equal(sets[1].records[0].id, "v-0a1b2c3d4e5f6071");
	assert.equal(sets[1].records[0].sig.split(":")[0], "ed25519");
});

test("parseRecfile skips trailing foreign record sets", () => {
	const { descriptor, records } = parseRecfile(VOUCHED);
	assert.equal(descriptor, "Annotation");
	assert.equal(records.length, 2);
	assert.ok(records.every((rec) => !rec.id?.startsWith("v-")));
});

test("records before the first descriptor form a null-descriptor set", () => {
	const sets = parseRecfileSets("A: one\n\nB: two\n");
	assert.equal(sets.length, 1);
	assert.equal(sets[0].descriptor, null);
	assert.deepEqual(sets[0].records, [{ A: "one" }, { B: "two" }]);
});

test("a comment never starts a record set", () => {
	const sets = parseRecfileSets("# %rec: NotASet\n\nA: one\n");
	assert.equal(sets.length, 1);
	assert.equal(sets[0].descriptor, null);
});
