// Volvelle recfiles (file_formats.md §4.2): minimal GNU-recutils subset.
// - Single-line `Key: Value` fields, key regex [A-Za-z][A-Za-z0-9_-]*
// - Blank-line-separated records
// - `#` comment lines ignored
// - Optional leading `%rec: TypeName` descriptor record
// Continuations and wrapping are forbidden: every field fits one physical line.

/**
 * Parse recfile text into an array of records (plain key-value objects).
 * The optional `%rec:` descriptor is surfaced as `records.descriptor`.
 *
 * @param {string} text - Full recfile contents (LF line endings).
 * @returns {{ descriptor: string | null, records: Array<Record<string, string>> }}
 */
export function parseRecfile(text) {
	/** @type {{ descriptor: string | null, records: Array<Record<string, string>> }} */
	const result = { descriptor: null, records: [] };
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
			result.descriptor = line.slice("%rec:".length).trim();
			continue;
		}

		const sep = line.indexOf(":");
		if (sep === -1) continue; // malformed: skip stray line
		const key = line.slice(0, sep);
		if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) continue; // malformed: skip

		const value = line.slice(sep + 1).trimStart();
		if (current === null) {
			current = {};
			result.records.push(current);
		}
		current[key] = value;
	}
	return result;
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
