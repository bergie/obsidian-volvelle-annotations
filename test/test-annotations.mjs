// Smoketests for src/lib/annotations.js (§11.4 schema, §11.5 kinds)

import assert from "node:assert/strict";
import {
	KINDS,
	SCHEMA_FIELDS,
	serializeAnnotationSidecar,
	validateAnnotation,
} from "../src/lib/annotations.js";
import { parseRecfile } from "../src/lib/recfile.js";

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

test("spec kinds taxonomy is exactly the §11.5 set", () => {
	assert.deepEqual(KINDS, [
		"highlight",
		"comment",
		"gloss",
		"claim",
		"contra",
		"question",
		"link",
		"reply",
	]);
});

test("valid annotation passes", () => {
	assert.deepEqual(
		validateAnnotation({
			id: "h-4c81e02a91f03b12",
			created: "2026-12-09T22:41:00+13:00",
			kind: "contra",
		}),
		[],
	);
});

test("missing required fields are reported", () => {
	assert.deepEqual(validateAnnotation({}), [
		"missing required field: id",
		"missing required field: created",
		"missing required field: kind",
	]);
});

test("unknown kind is reported", () => {
	const problems = validateAnnotation({
		id: "h-aa",
		created: "t",
		kind: "todo",
	});
	assert.equal(problems.filter((p) => p.includes("todo")).length, 1);
});

test("kind link requires target2", () => {
	assert.ok(
		validateAnnotation({ id: "h-aa", created: "t", kind: "link" }).length > 0,
	);
	assert.deepEqual(
		validateAnnotation({
			id: "h-aa",
			created: "t",
			kind: "link",
			target2: 'work:x/y#"a"',
		}),
		[],
	);
});

test("agent m- ids are valid, garbage ids are not", () => {
	assert.deepEqual(
		validateAnnotation({ id: "m-20261209-1", created: "t", kind: "comment" }),
		[],
	);
	assert.ok(
		validateAnnotation({ id: "zzz", created: "t", kind: "comment" }).length > 0,
	);
});

test("SCHEMA_FIELDS matches §11.4 field table", () => {
	for (const req of ["id", "created", "kind"]) {
		assert.equal(SCHEMA_FIELDS[req], "required");
	}
	for (const opt of [
		"author",
		"run_id",
		"section",
		"doc_hash",
		"offset",
		"prefix",
		"anchor",
		"suffix",
		"reply_to",
		"target2",
		"scope",
		"body",
	]) {
		assert.equal(SCHEMA_FIELDS[opt], "optional");
	}
});

test("serializeAnnotationSidecar round-trips through the recfile parser", () => {
	const out = serializeAnnotationSidecar(
		{
			work: "urn:ietf:rfc:4838",
			doc_title: "DTN Architecture",
			author: "bergie",
		},
		[
			{
				id: "h-4c81e02a91f03b12",
				created: "2026-12-09T22:41:00+13:00",
				kind: "highlight",
				anchor: "custody transfer",
				offset: "14820,16",
				doc_hash: "a4f1c9082b77e104",
			},
		],
	);
	const { descriptor, records } = parseRecfile(out);
	assert.equal(descriptor, "Annotation");
	assert.equal(records.length, 2);
	assert.equal(records[0].work, "urn:ietf:rfc:4838");
	assert.equal(records[1].id, "h-4c81e02a91f03b12");
	assert.equal(records[1].kind, "highlight");
});
