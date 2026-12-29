# Volvelle Annotations plugin for Obsidian

This document explains how the plugin stores annotations and how the code layers fit together. Read it with the [Volvelle annotations section](https://github.com/bergie/volvelle/blob/main/docs/reader.md) (`reader.md` §11) and the [recfile format](https://github.com/bergie/volvelle/blob/main/docs/file_formats.md) (§4.2).

## Data flow

1. The plugin reads the sidecar layers for the active note: `sys/annotations/...` (user) and `sys/margin/...` (agent marginalia).
2. The recfile parser (`lib/recfile.js`) splits the sidecar into records.
3. The resolver (`lib/resolve.js`) resolves each record against the raw document bytes:
   * Fast path: the record `doc_hash` matches the current file, and the `offset` byte range slices to the anchor. O(1).
   * Fallback: the plugin normalizes the document with `lib/normalize.js` and searches for the normalized anchor. Candidates score against the normalized prefix and suffix context.
4. Resolved spans map to CodeMirror character positions through the byte map (`lib/positions.js`).
5. The plugin dispatches the spans to the editor through a `StateEffect` (`plugins/annotations/src/decorations.js`). The decoration layer draws underlines and margin rail cards.
6. Reading mode renders through a MarkdownPostProcessor (`plugins/annotations/src/reading.js`): the post-processor locates each record's anchor in the rendered text of the block and wraps the DOM range. The annotate command maps a rendered-view selection back to source offsets the same way, so composing works in both modes.
6. A document edit remaps stale spans through the change set. The plugin recomputes from the sidecars at the next vault refresh.

## Module map

| Module | Responsibility |
| --- | --- |
| `plugins/annotations/src/main.js` | Plugin entry: settings, commands, sidecar reads, span dispatch |
| `plugins/annotations/src/decorations.js` | CodeMirror 6 decorations, margin rail, click events |
| `plugins/annotations/src/composer.js` | Annotation composer modal (§11.8) |
| `plugins/annotations/src/popup.js` | Floating pop-up cards (§11.7) |
| `plugins/annotations/src/index-view.js` | Annotations index sidebar (§11.8) |
| `plugins/annotations/src/reading.js` | Reading-mode post-processor: DOM span wrapping (§11.7) |
| `lib/recfile.js` | Volvelle recfile parser and serializer |
| `lib/hash.js` | FNV-1a 64-bit, annotation and agent ids |
| `lib/normalize.js` | Text normalization with byte-offset map |
| `lib/resolve.js` | Anchor resolution (§11.6) |
| `lib/annotations.js` | §11.4 record schema, validation, sidecar serialization |
| `lib/kinds.js` | §11.5 kind taxonomy and gutter glyph SVGs |
| `lib/positions.js` | UTF-8 byte to char position map |
| `lib/sidecar.js` | Sidecar paths, work URIs, record upsert |
| `lib/url.js` | Canonical URL normalization and url_hash (§4), gateway-compatible |

## Sidecar format

A sidecar starts with an optional `%rec: Annotation` descriptor, then one header record, then one record per annotation. Fields are single-line `Key: Value` pairs. Blank lines separate records. Example record:

```text
%rec: Annotation

work: urn:ietf:rfc:4838
doc_title: Delay-Tolerant Networking Architecture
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
scope: volvelle
body: Direct tension with ephemeral relays that cannot guarantee persistent storage.
```

Field meanings live in the [spec field table](https://github.com/bergie/volvelle/blob/main/docs/reader.md). Key rules:

* `offset` is `start,length` in UTF-8 bytes of the local source file.
* `anchor` is the exact quoted target text. An omitted anchor means a document-level flyleaf note.
* `id` is deterministic. The same passage yields the same id in every file edition, so imports are idempotent.
* Records with a `run_id:` field are agent marginalia. They render with a dotted underline.

## Known limitations

