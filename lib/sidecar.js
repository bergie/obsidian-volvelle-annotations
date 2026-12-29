/**
 * Sidecar path mapping and record upsert (reader.md §11.1, §11.2).
 * Mirrored layout: `sys/annotations/<tree>/<relative-path>.rec` for a note at
 * `<tree>/<relative-path>.md`. Notes at the vault root map under `notes/`.
 */

import { parseRecfile, serializeRecfile } from "./recfile.js";
import { canonicalizeUrl, isUrlIdentity } from "./url.js";

/**
 * Mirror a vault note path to its sidecar path under `baseDir`.
 * `notes/foo/bar.md` + `sys/annotations` -> `sys/annotations/notes/foo/bar.rec`
 * `bar.md` + `sys/annotations` -> `sys/annotations/notes/bar.rec`
 *
 * @param {string} baseDir
 * @param {string} notePath
 * @returns {string}
 */
export function sidecarPathFor(baseDir, notePath) {
	const parts = notePath.split("/");
	const base = parts.pop() ?? notePath;
	const stem = base.replace(/\.[^.]+$/, "");
	if (parts.length === 0) parts.push("notes"); // root-level notes use the notes tree
	return `${baseDir}/${parts.join("/")}/${stem}.rec`;
}

/**
 * Derive the portable work URI of a note (§11.2): `work:<author-slug>/<title-slug>`
 * when the document carries no canonical identity (ISBN/DOI/URL). A `scheme://`
 * URL identity becomes the §4-canonical URL instead, so ids match the
 * gateway's url_hash keys and sidecars bind across devices.
 *
 * @param {string} authorSlug
 * @param {string} title
 * @returns {string}
 */
export function workUriFor(authorSlug, title) {
	if (isUrlIdentity(title)) {
		try {
			return canonicalizeUrl(title);
		} catch {
			// Malformed URL identity falls back to the derived work URI.
		}
	}
	const slug = (/** @type {string} */ s) =>
		s
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "");
	return `work:${slug(authorSlug) || "local"}/${slug(title) || "untitled"}`;
}

/**
 * Upsert one annotation record into sidecar text (idempotent by `id:`, §11.1).
 * When the sidecar is empty, a header record is created first. The header is
 * always the first record (the one carrying `work:`).
 *
 * @param {string | null} existingText - Current sidecar contents or null.
 * @param {Record<string, string>} record - The annotation record to upsert.
 * @param {{ work: string, doc_title?: string, doc_author?: string, author?: string }} headerDefaults
 * @returns {string} New sidecar contents (recfile text with descriptor).
 */
export function upsertRecord(existingText, record, headerDefaults) {
	const parsed = existingText
		? parseRecfile(existingText)
		: { descriptor: null, records: [] };
	const records = parsed.records.slice();

	/** @param {Record<string, string>} rec */
	const isHeader = (rec) => typeof rec.work === "string";
	if (records.length === 0 || !isHeader(records[0])) {
		/** @type {Record<string, string>} */
		const header = { work: headerDefaults.work };
		if (headerDefaults.doc_title) header.doc_title = headerDefaults.doc_title;
		if (headerDefaults.doc_author)
			header.doc_author = headerDefaults.doc_author;
		if (headerDefaults.author) header.author = headerDefaults.author;
		records.unshift(header);
	}

	const idx = records.findIndex(
		(/** @type {Record<string, string>} */ rec, /** @type {number} */ i) =>
			i > 0 && rec.id === record.id,
	);
	if (idx === -1) {
		records.push(record);
	} else {
		records[idx] = record;
	}
	return serializeRecfile(records, "Annotation");
}

/**
 * Remove a record by id from sidecar text. Returns null when nothing changed.
 *
 * @param {string} existingText
 * @param {string} id
 * @returns {string | null}
 */
export function removeRecord(existingText, id) {
	const parsed = parseRecfile(existingText);
	const before = parsed.records.length;
	const records = parsed.records.filter((rec, i) => i === 0 || rec.id !== id);
	if (records.length === before) return null;
	return serializeRecfile(records, "Annotation");
}

/**
 * Parse a §11.4 `target2:` value: `<work-uri-or-vfs-path>#"<anchor>"`.
 * A bare work URI or path (no anchor part) is valid and yields an empty anchor.
 *
 * @param {string} target2
 * @returns {{ work: string, anchor: string }}
 */
export function parseTarget2(target2) {
	const text = target2.trim();
	const match = /^(.+)#"([^"]*)"$/.exec(text);
	if (match === null) {
		return { work: text, anchor: "" };
	}
	return { work: match[1], anchor: match[2] };
}

/**
 * Format a `target2:` value from a work URI and an anchor text.
 *
 * @param {string} work
 * @param {string} anchor
 * @returns {string}
 */
export function formatTarget2(work, anchor) {
	return `${work}#"${anchor}"`;
}
