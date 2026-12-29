// Smoketests for lib/url.js (§4 canonical URL normalization + url_hash)
//
// Vectors are ported verbatim from volvelle-gateway spec/NormalizeUrl.rec so
// the plugin canonicalizes bit-identically with the gateway's NormalizeUrl
// component. The .rec error cases run through the component's validation
// gate; at the lib layer they surface as TypeError from the URL parser.

import assert from "node:assert/strict";
import { canonicalizeUrl, isUrlIdentity, urlHash } from "../lib/url.js";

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

test("lowercases scheme and host and strips the trailing slash", () => {
	assert.equal(
		canonicalizeUrl("HTTPS://Example.COM/Path/"),
		"https://example.com/Path",
	);
	assert.equal(urlHash("HTTPS://Example.COM/Path/"), "950238c768c0d043");
});

test("strips the fragment", () => {
	assert.equal(
		canonicalizeUrl("https://example.com/wiki/A#cite_note-1"),
		"https://example.com/wiki/A",
	);
	assert.equal(
		urlHash("https://example.com/wiki/A#cite_note-1"),
		"50ac440d5cf9e5dc",
	);
});

test("strips tracking parameters and keeps the rest in order", () => {
	assert.equal(
		canonicalizeUrl("https://example.com/post?utm_source=hn&id=42&fbclid=abc"),
		"https://example.com/post?id=42",
	);
	assert.equal(
		urlHash("https://example.com/post?utm_source=hn&id=42&fbclid=abc"),
		"38b08a0ee591775f",
	);
});

test("keeps the root path slash", () => {
	assert.equal(canonicalizeUrl("https://example.com/"), "https://example.com/");
	assert.equal(urlHash("https://example.com/"), "0c8b41cfdcb3c914");
});

test("lowercases gemini hosts and converges spellings on one hash", () => {
	assert.equal(
		canonicalizeUrl("gemini://Example.COM/docs/guide.gmi"),
		"gemini://example.com/docs/guide.gmi",
	);
	assert.equal(
		urlHash("gemini://Example.COM/docs/guide.gmi"),
		"1728e5aeddeab4ed",
	);
	assert.equal(
		urlHash("gemini://Example.COM/docs/guide.gmi"),
		urlHash("gemini://example.com/docs/guide.gmi"),
	);
});

test("records a parse failure for a non-string URL", () => {
	assert.throws(() => canonicalizeUrl(/** @type {any} */ (42)), TypeError);
});

test("records a parse failure for an invalid URL", () => {
	assert.throws(
		() => canonicalizeUrl("not a url"),
		/** @param {unknown} err */ (err) =>
			err instanceof TypeError && String(err.message).includes("Invalid URL"),
	);
});

test("isUrlIdentity accepts scheme:// forms only", () => {
	assert.equal(isUrlIdentity("https://example.com/x"), true);
	assert.equal(isUrlIdentity("gemini://example.com/x"), true);
	assert.equal(isUrlIdentity("HTTPS://Example.COM/"), true);
	assert.equal(isUrlIdentity("urn:ietf:rfc:4838"), false);
	assert.equal(isUrlIdentity("doi:10.1000/xyz"), false);
	assert.equal(isUrlIdentity("work:bergie/rrcp-spool"), false);
	assert.equal(isUrlIdentity("RRCP Spool Notes"), false);
});
