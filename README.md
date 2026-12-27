# Obsidian Volvelle

This repository contains two plugins for [Obsidian](https://obsidian.md):

* **Volvelle Annotations** (implemented): decoupled annotations, highlights, and marginalia in recfile sidecars. See [README.md](README.md).
* **Reticulum RRCP sync and spooler** (planned): note sync and deferred web fetches over [Reticulum](https://reticulum.network). See [docs/proposal_obsidian_rrcp.md](docs/proposal_obsidian_rrcp.md).

## Volvelle Annotations

Volvelle Annotations adds decoupled annotations, highlights, and marginalia to your vault. The plugin never edits the note text. All annotations live in separate recfile sidecars under `sys/annotations/`.

The annotation format follows the [Volvelle annotations specification](https://github.com/bergie/volvelle/blob/main/docs/reader.md). The data model comes from the [W3C Web Annotation vocabulary](https://www.w3.org/TR/annotation-model/). Sidecars use [Volvelle recfiles](https://github.com/bergie/volvelle/blob/main/docs/file_formats.md): one field per line and blank-line record separators. A text editor can read a sidecar, and `diff` can compare versions.

## Why sidecars

Your notes stay untouched. Annotations survive renames and format changes through portable work URIs. You can share, sync, and version annotations separately from the notes. You can read and repair sidecars in any text editor.

## Annotation layers

The plugin reads two sidecar layers for each note:

| Layer | Path | Editor | Display |
| --- | --- | --- | --- |
| User annotations | `sys/annotations/<tree>/<relative-path>.rec` | This plugin | Solid underline |
| Agent marginalia | `sys/margin/<tree>/<relative-path>.rec` | Host graphs and agents | Dotted underline, mono face |

A note at `notes/foo/bar.md` maps to the sidecar `sys/annotations/notes/foo/bar.rec`. One file has one writer. The plugin rewrites only user layer sidecars.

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

Each record stores the anchor text, a UTF-8 byte `offset`, a `doc_hash` of the source file, and normalized `prefix` and `suffix` context. The plugin resolves anchors at note load:

* Fast path: the `doc_hash` matches and the byte range slices to the anchor text. This check is O(1).
* Fallback: the plugin normalizes the document and searches for the anchor. Candidates score against the prefix and suffix context. The plugin ignores letter case and survives markup differences.
* Records with no match render flagged `[unanchored]` in the index. The plugin keeps them and never drops them.

Identifiers are deterministic: `id = "h-" + FNV-1a-64(work-uri + "\0" + normalize(anchor))`. Two clients that annotate the same passage derive the same id. Imports are idempotent, and replies thread cleanly.

## Usage

Select text in a note, then run one of these commands:

* **Annotate selection**: open the composer. Pick a kind and write a body. An empty body saves a pure highlight. Works in Live Preview and in Reading mode.
* **Toggle margin mode**: show or hide all annotations.
* **Show annotations index**: open the sidebar list for the active note. Click a row to jump to the passage.

Annotations render in Live Preview and in Reading mode. Click a highlighted span to open a pop-up card with the body, author, and date. Edit or delete the record from the card.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| Author handle | `bergie` | Stored on new records. Also drives the work URI. |
| Annotations directory | `sys/annotations` | Root directory of user sidecars. |
| Margin directory | `sys/margin` | Root directory of agent marginalia. |
| Default scope tag | empty | Written as `scope:` on new records. |

## Installation

Pick one of these routes:

1. **Manual install**: copy `plugins/annotations/manifest.json`, `plugins/annotations/main.js`, and `plugins/annotations/styles.css` into `.obsidian/plugins/obsidian-volvelle/` in your vault. Then enable the plugin in the community plugins settings.
2. **BRAT** (recommended while the plugin is in development): install [BRAT](https://github.com/TfTHacker/obsidian42-brat), then add this repository as a beta plugin with the command `BRAT: Add beta plugin`. BRAT tracks the GitHub releases of this repository.
3. **Community plugin store**: not submitted yet. The release workflow attaches `main.js`, `manifest.json`, and `styles.css` to GitHub releases, which is the store submission format.

## Development

The source is plain ES2022 JavaScript with inline JSDoc type annotations. There is no TypeScript transpile step. The plugin bundles with esbuild. The shared pure modules live in `lib/` at the repository root. Plugin code lives in `plugins/annotations/`.

* `make plugins/annotations/main.js`: build the plugin bundle
* `make test`: run the smoketests with `node`
* `make check`: run the JSDoc type checks with `tsc --checkJs`
* `make lint`: run [Biome](https://biomejs.dev) checks
* `make clean`: remove build output

## License

EUPL-1.2.
