/**
 * Canonical URL normalization (reader.md §4).
 *
 * Bit-compatible with the volvelle-gateway NormalizeUrl component: lowercase
 * scheme and host, strip the fragment, strip tracking query parameters, and
 * remove the trailing slash unless the path is the root. Remaining query
 * parameters keep their original order. The resulting url_hash (64-bit
 * FNV-1a, 16 lowercase hex characters, §11.3 hash family) is the single
 * canonical identity of a document everywhere it is stored, so a work URI
 * derived here matches the gateway's content-pool keys and sidecars bind
 * across devices.
 */

import { fnv1a64 } from "./hash.js";

/**
 * Query parameter prefixes treated as tracking parameters.
 *
 * @type {string[]}
 */
const TRACKING_PREFIXES = ["utm_"];

/**
 * Query parameters stripped during canonicalization.
 *
 * @type {string[]}
 */
const TRACKING_PARAMS = ["fbclid", "gclid", "mc_cid", "mc_eid"];

/**
 * Scheme separator of an absolute URL identity. URNs and DOIs carry no
 * authority, so only `scheme://` identities run through URL canonicalization.
 *
 * @type {RegExp}
 */
const URL_IDENTITY_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * @param {string} text
 * @returns {boolean}
 */
export function isUrlIdentity(text) {
	return URL_IDENTITY_RE.test(text);
}

/**
 * Canonicalize a URL per reader.md §4. Throws a TypeError with message
 * `Invalid URL` when the input does not parse as an absolute URL.
 *
 * @param {string} url
 * @returns {string}
 */
export function canonicalizeUrl(url) {
	const parsed = new URL(url);
	parsed.hash = "";
	const keep = [...parsed.searchParams].filter(
		([name]) =>
			!TRACKING_PARAMS.includes(name) &&
			!TRACKING_PREFIXES.some((prefix) => name.startsWith(prefix)),
	);
	parsed.search = "";
	for (const [name, value] of keep) {
		parsed.searchParams.append(name, value);
	}
	let pathname = parsed.pathname;
	if (pathname.length > 1 && pathname.endsWith("/")) {
		pathname = pathname.slice(0, -1);
	}
	const search = parsed.search;
	// Non-special schemes (gemini://) have a null Web origin, so rebuild
	// from protocol and host instead of URL.origin. WHATWG also keeps the
	// opaque host of non-special schemes case-preserved, so lowercase the
	// host here (§4: lowercase scheme and host)
	if (!parsed.host) {
		return `${parsed.protocol}${pathname}${search}`;
	}
	return `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${search}`;
}

/**
 * §4 url_hash: 64-bit FNV-1a of the canonical URL, 16 lowercase hex
 * characters. The same hash family as the `url.tsv` keys and `doc_hash`.
 *
 * @param {string} url
 * @returns {string}
 */
export function urlHash(url) {
	return fnv1a64(canonicalizeUrl(url));
}
