// Smoketests for src/lib/hash.js (FNV-1a 64-bit, §11.3 ids)

import assert from 'node:assert/strict';
import { fnv1a64, fnv1a64Bytes, annotationId, agentId } from '../src/lib/hash.js';

let n = 0;
/** @param {string} name @param {() => void} fn */
function test(name, fn) {
	n += 1;
	try {
		fn();
		console.log(`ok ${n} - ${name}`);
	} catch (err) {
		console.log(`not ok ${n} - ${name}`);
		console.log(String(err && err.stack || err));
		process.exitCode = 1;
	}
}

test('fixes FNV-1a-64("") = cbf29ce484222325', () => {
	assert.equal(fnv1a64(''), 'cbf29ce484222325');
});

test('fixes FNV-1a-64("a") = af63dc4c8601ec8c', () => {
	// Reference: known vector for FNV-1a 64 over ASCII 'a'
	assert.equal(fnv1a64('a'), 'af63dc4c8601ec8c');
});

test('fixes FNV-1a-64("foobar") = 85944171f73967e8', () => {
	assert.equal(fnv1a64('foobar'), '85944171f73967e8');
});

test('hashes UTF-8 bytes, not UTF-16 code units', () => {
	// 'ä' = bytes 0xC3 0xA4
	const bytes = new TextEncoder().encode('ä');
	assert.equal(fnv1a64Bytes(bytes), fnv1a64('ä'));
});

test('output is 16 lowercase hex', () => {
	const h = fnv1a64('anything at all');
	assert.match(h, /^[0-9a-f]{16}$/);
});

test('annotationId is deterministic and h-prefixed', () => {
	const id1 = annotationId('urn:ietf:rfc:4838', 'custody transfer');
	const id2 = annotationId('urn:ietf:rfc:4838', 'custody transfer');
	assert.equal(id1, id2);
	assert.match(id1, /^h-[0-9a-f]{16}$/);
});

test('annotationId differs across passages and works', () => {
	const a = annotationId('urn:ietf:rfc:4838', 'custody transfer');
	const b = annotationId('urn:ietf:rfc:4838', 'ephemeral relay');
	const c = annotationId('urn:isbn:9780134685991', 'custody transfer');
	assert.notEqual(a, b);
	assert.notEqual(a, c);
});

test('agentId format m-<YYYYMMDD>-<seq>', () => {
	assert.equal(agentId(new Date(2026, 11, 9), 7), 'm-20261209-7');
});
