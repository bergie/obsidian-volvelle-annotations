# Obsidian Volvelle

Volvelle Annotations is an [Obsidian](https://obsidian.md) plugin. It adds decoupled annotations, highlights, and marginalia to your vault. The plugin never edits the note text. All annotations live in separate recfile sidecars under `sys/annotations/`.

The annotation format follows the [Volvelle annotations specification](https://github.com/bergie/volvelle/blob/main/docs/reader.md). The data model comes from the [W3C Web Annotation vocabulary](https://www.w3.org/TR/annotation-model/). Sidecars use [Volvelle recfiles](https://github.com/bergie/volvelle/blob/main/docs/file_formats.md): one field per line, blank-line record separators, readable and diffable with plain text tools.

## Why sidecars

Your notes stay untouched. Annotations survive renames and format changes through portable work URIs. You can share, sync, and version annotations independently from the notes. You can read and repair sidecars in any text editor.

## Annotation layers

The plugin reads two sidecar layers for each note:

| Layer | Path | Writers | Rendering |
| --- | --- | --- | --- |
| User annotations | `sys/annotations/<tree>/<relative-path>.rec` | This plugin | Solid underline |
| Agent marginalia | `sys/margin/<tree>/<relative-path>.rec` | Host graphs and agents | Dotted underline, mono face |

A note at `notes/foo/bar.md` maps to the sidecar `sys/annotations/notes/foo/bar.rec`. One file has one writer. The plugin rewrites only user-layer sidecars.

## Kind taxonomy

Each annotation carries an epistemic kind. The kind picks the gutter glyph:

| Kind | Role |
| --- | --- |
| `highlight` | Pure passage highlight, empty body |
| `comment` | Margin note or reflection |
| `gloss` | Inline definition or acronym expansion |
| `claim` | Core thesis or key assertion |
| `contra` | Counter-argument or caveat |
| `question` | Open question or verification prompt |
| `link` | Cross-reference through `target2` |
| `reply` | Threaded reply through `reply_to` |

## Anchor resolution

Each record stores the anchor text, a UTF-8 byte `offset`, a `doc_hash` of the source file, and normalized `prefix` and `suffix` context. The plugin resolves anchors on note load:

* Fast path: the `doc_hash` matches and the byte range slices to the anchor text. This check is O(1).
* Fallback: the plugin normalizes the document and searches for the anchor. Candidates score against the prefix and suffix context. Matching is case-insensitive and survives markup differences.
* Unmatched records render flagged `[unanchored]` in the index. The plugin keeps them and never drops them.

Identifiers are deterministic: `id = "h-" + FNV-1a-64(work-uri + "\0" + normalize(anchor))`. Two clients annotating the same passage derive the same id, so imports are idempotent and replies thread cleanly.

## Usage

Select text in a note, then run one of these commands:

* **Annotate selection**: open the composer. Pick a kind, write a body. An empty body saves a pure highlight.
* **Toggle margin mode**: show or hide all annotation rendering.
* **Show annotations index**: open the sidebar list for the active note. Click a row to jump to the passage.

Click a highlighted span to open a pop-up card with the body, author, and date. Edit or delete the record from the card.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| Author handle | `bergie` | Stored on new records. Also drives the work URI. |
| Annotations directory | `sys/annotations` | User layer sidecar root. |
| Margin directory | `sys/margin` | Agent marginalia layer root. |
| Default scope tag | empty | Written as `scope:` on new records. |

## Development

The source is plain ES2022 JavaScript with inline JSDoc type annotations. There is no TypeScript transpile step. The plugin bundles with esbuild.

* `make main.js`: build the plugin bundle to `main.js`
* `make test`: run the smoketests with `node`
* `make check`: run the JSDoc type checks with `tsc --checkJs`
* `make lint`: run [Biome](https://biomejs.dev) checks
* `make clean`: remove build output

To install the plugin in Obsidian, copy `manifest.json`, `main.js`, and `styles.css` into `.obsidian/plugins/obsidian-volvelle/` in your vault, then enable it in the community plugins settings.

## License

EUPL-1.2.
