/**
 * Volvelle record schema (reader.md §11.4). Field names follow the sidecar
 * recfile schema exactly.
 */

/** @typedef {Record<string, string>} RecRecord */

/**
 * Required and optional fields per reader.md §11.4.
 * @type {Record<string, 'required' | 'optional'>}
 */
export const SCHEMA_FIELDS = {
	id: "required",
	author: "optional",
	run_id: "optional",
	created: "required",
	section: "optional",
	doc_hash: "optional",
	offset: "optional",
	prefix: "optional",
	anchor: "optional",
	suffix: "optional",
	kind: "required",
	reply_to: "optional",
	target2: "optional",
	scope: "optional",
	body: "optional",
};

/** Epistemic kind tokens (§11.5). @type {string[]} */
export const KINDS = [
	"highlight",
	"comment",
	"gloss",
	"claim",
	"contra",
	"question",
	"link",
	"reply",
];

/**
 * Validate an annotation record. Returns a list of human-readable problems;
 * an empty list means the record conforms to the §11.4 schema.
 *
 * @param {RecRecord} rec
 * @returns {string[]}
 */
export function validateAnnotation(rec) {
	/** @type {string[]} */
	const problems = [];
	if (!rec.id) problems.push("missing required field: id");
	if (rec.id && !/^(h-|m-)[0-9a-fA-F-]*$|^m-\d{8}-\d+$/.test(rec.id)) {
		problems.push(`malformed id: ${rec.id}`);
	}
	if (!rec.created) problems.push("missing required field: created");
	if (!rec.kind) {
		problems.push("missing required field: kind");
	} else if (!KINDS.includes(rec.kind)) {
		problems.push(`unknown kind: ${rec.kind}`);
	}
	if (rec.reply_to && !rec.target2 && rec.kind !== "reply") {
		problems.push("reply_to without kind: reply is ambiguous");
	}
	if (rec.kind === "link" && !rec.target2) {
		problems.push("kind: link requires target2");
	}
	return problems;
}

/**
 * Serialize an array of annotation records to a full §11.4 sidecar document,
 * including the `%rec: Annotation` descriptor and the work header record.
 *
 * @param {{ work: string, doc_title?: string, doc_author?: string, author?: string }} header
 * @param {RecRecord[]} annotations
 * @returns {string}
 */
export function serializeAnnotationSidecar(header, annotations) {
	/** @type {Array<RecRecord>} */
	const blocks = [];
	/** @type {RecRecord} */
	const headerRec = { work: header.work };
	if (header.doc_title) headerRec.doc_title = header.doc_title;
	if (header.doc_author) headerRec.doc_author = header.doc_author;
	if (header.author) headerRec.author = header.author;
	blocks.push(headerRec);
	for (const rec of annotations) {
		blocks.push(rec);
	}
	return (
		"%rec: Annotation\n\n" +
		blocks
			.map((block) =>
				Object.entries(block)
					.map(([k, v]) => `${k}: ${v}`)
					.join("\n"),
			)
			.join("\n\n") +
		"\n"
	);
}
