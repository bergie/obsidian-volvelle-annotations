// Volvelle recfiles (file_formats.md §4.2): minimal GNU-recutils subset.
// - Single-line `Key: Value` fields, key regex [A-Za-z][A-Za-z0-9_-]*
// - Blank-line-separated records
// - `#` comment lines ignored
// - Optional leading `%rec: TypeName` descriptor record
// - A `%rec:` line starts a new record set, so a sidecar can carry a second
//   `%rec: Vouch` section after its annotation records (reader.md §11.10)
// Continuations and wrapping are forbidden: every field fits one physical line.

/**
 * One parsed record set: a `%rec:` section with its records. Records before
 * the first `%rec:` line form a set with a null descriptor.
 *
 * @typedef {Object} RecfileSet
 * @property {string | null} descriptor
 * @property {Array<Record<string, string>>} records
 */

/**
 * Parse recfile text into record sets, one per `%rec:` section. This is the
 * structural parser: every set is returned, including trailing foreign
 * sections such as `%rec: Vouch` (P35 two-descriptor sidecar grammar).
 *
 * @param {string} text - Full recfile contents (LF line endings).
 * @returns {Array<RecfileSet>}
 */
export function parseRecfileSets(text) {
	/** @type {Array<RecfileSet>} */
	const sets = [];
	/** @type {RecfileSet | null} */
	let set = null;
	/** @type {Record<string, string> | null} */
	let current = null;

	for (const rawLine of text.split("\n")) {
		const line = rawLine.trimEnd();
		if (line === "" || line === "\r") {
			current = null; // record separator
			continue;
		}
		if (line.startsWith("#")) continue; // comment
		if (line.startsWith("%rec:")) {
			set = { descriptor: line.slice("%rec:".length).trim(), records: [] };
			sets.push(set);
			current = null;
			continue;
		}

		const sep = line.indexOf(":");
		if (sep === -1) continue; // malformed: skip stray line
		const key = line.slice(0, sep);
		if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) continue; // malformed: skip

		const value = line.slice(sep + 1).trimStart();
		if (current === null) {
			current = {};
			if (!set) {
				set = { descriptor: null, records: [] };
				sets.push(set);
			}
			set.records.push(current);
		}
		current[key] = value;
	}
	return sets;
}

/**
 * Parse recfile text into the first record set. Later `%rec:` sections are
 * skipped, so annotation consumers never see vouch records that trail the
 * annotation set (reader.md §11.10: the two-descriptor sidecar). The optional
 * `%rec:` descriptor of that first set is surfaced as `descriptor`.
 *
 * @param {string} text - Full recfile contents (LF line endings).
 * @returns {{ descriptor: string | null, records: Array<Record<string, string>> }}
 */
export function parseRecfile(text) {
	const [first] = parseRecfileSets(text);
	return {
		descriptor: first?.descriptor ?? null,
		records: first?.records ?? [],
	};
}

/**
 * Serialize records back to recfile text. `descriptor`, when given, emits a
 * leading `%rec: <descriptor>` line. Always ends with a trailing LF.
 *
 * @param {Array<Record<string, string>>} records
 * @param {string} [descriptor]
 * @returns {string}
 */
export function serializeRecfile(records, descriptor) {
	const blocks = [];
	if (descriptor) {
		blocks.push(`%rec: ${descriptor}`);
	}
	for (const record of records) {
		const lines = Object.entries(record).map(([k, v]) => `${k}: ${v}`);
		blocks.push(lines.join("\n"));
	}
	return `${blocks.join("\n\n")}\n`;
}
