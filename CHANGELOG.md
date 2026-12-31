# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.3] - 2027-01-01

### Added

- P35 parser compatibility: `lib/recfile.js` parses the two-descriptor sidecar grammar (`parseRecfileSets`), `parseRecfile` skips trailing foreign record sets, and sidecar rewrites re-append a trailing `%rec: Vouch` section verbatim so signed vouch records keep verifying. Annotation loading applies the §11.10 `v-` skip rule.

## [0.4.2] - 2026-12-30

### Added

- `lib/url.js`: canonical URL normalization and `url_hash` per reader.md §4 (lowercase scheme and host, fragment and tracking-parameter stripping, trailing-slash removal), bit-compatible with the volvelle-gateway `NormalizeUrl` component. The test vectors come from the gateway's `spec/NormalizeUrl.rec` datasheet.

### Changed

- `workUriFor` turns a `scheme://` URL document identity into the §4-canonical URL work URI instead of a derived `work:` slug, so clipped articles produce the same ids and bind the same sidecars across devices.

## [0.4.1] - 2026-12-29

### Added

- Mobile (Android): Add flyleaf note is now a command, so document-level notes are reachable on mobile where the OS owns the selection context menu. The README documents the mobile toolbar flow for one-tap annotating.

### Changed

- All plugin commands declare Lucide icons, so the mobile toolbar buttons and command palette entries no longer show the fallback question-mark glyph.
- Declarative settings: the plugin settings tab implements `getSettingDefinitions()`, so the settings appear in Obsidian's settings search on 1.13 or later. The imperative rendering stays for older versions.

## [0.4.0] - 2026-12-27

### Fixed

- Community directory review: glyph SVGs are built with DOMParser and `document.importNode` instead of `innerHTML` assignments, the CodeMirror view is narrowed through a typed helper instead of `any` casts, timers use `window.setTimeout`/`window.clearTimeout` and the reading-view selection uses `activeDocument` for popout compatibility, and the declared `minAppVersion` is now 1.7.2 to match the `revealLeaf` API the plugin uses.

### Changed

- CSS: `text-decoration` longhands replaced with the shorthand and the `:has` positioning selector replaced with a plain editor-line rule, per the directory linter's compatibility warnings.
- The flyleaf inbound scan enumerates only the annotations sidecar tree through the adapter instead of `vault.getMarkdownFiles()`.
- Release workflow: build provenance attestations are attached to the release assets.

## [0.3.0] - 2026-12-27

### Changed

- Release tagging: the release workflow publishes the community-directory release under the bare version (`0.3.0`) from the v-prefixed tag (`v0.3.0`) that `release-npm` creates; the directory matches release tags without the `v` prefix.

## [0.2.0] - 2026-12-27

### Changed

- Community directory readiness: `manifest.json` moved to the repository root (the directory reads it from HEAD of the default branch), and the plugin id changed to `volvelle-annotations` (ids cannot contain `obsidian`).
- Repository cleanup for the rename to `obsidian-volvelle-annotations`: removed the RRCP plugin placeholder (now its own repository, `obsidian-rrcp`), the stale root `styles.css` duplicate, and the RRCP proposal document, and updated the README for the single-plugin repository.
- Community plugin store preparation: moved `versions.json` to the repository root, added the EUPL-1.2 `LICENSE` file, and recorded the author URL in the plugin manifest.

### Added

- §11.7 glyph markers: the primary kind glyph renders at the end of each annotated line through the margin rail cards. No reserved editor gutter column: any column, left or right, indents the note text.
- Editor context menu: right-click offers Annotate selection when text is selected, and Add flyleaf note when it is not. This also makes document-level flyleaf composition reachable from the UI for the first time.
- §11.8 flyleaf frontispiece: flyleaf margin mode now renders a block widget above the note (editor) and above the first rendered section (reading mode), listing whole-document unanchored notes, section-by-section annotation counts, and inbound `target2` cross-references (previously flyleaf mode rendered nothing anywhere).
- Reading mode support: a MarkdownPostProcessor wraps resolved annotation spans in the rendered preview DOM (solid/dotted per authorship), pop-ups open from clicks, and the annotate command composes from a rendered-view selection by mapping it back to source offsets through the normalized-stream search. Composing works in both Live Preview and Reading mode.
- Annotation composer: threaded replies via `reply_to` (popup Reply action), optional `target2` cross-reference field, and document-level flyleaf notes with created-timestamp ids.
- §11.6 reanchor maintenance: fallback-resolved stale user records get `offset`/`doc_hash` recomputed and rewritten into the sidecar, debounced 10 s and coalesced per file.
- §11.7 margin rail: compact annotation cards rendered at line ends on wide viewports; margin mode is now the §11.8 On/Off/Flyleaf cycle.
- Release tooling: `npm version` now syncs the plugin manifest version and stages it, so the release tag, `package.json`, and `plugins/annotations/manifest.json` agree.
- Plugin-level smoketest harness (`test/test-plugin.mjs`): loads the built bundle against a mock `obsidian` module and drives the note-open path, including unanchored-record handling.
- Fixed: unanchored annotation spans reached the gutter `lineMarker` and called `doc.lineAt(-1)`, which crashed editor creation and blocked note open (reported as Failed to open).
- Volvelle recfile parser/serializer (`lib/recfile.js`), FNV-1a 64-bit hashing with §11.3 annotation ids (`lib/hash.js`), text normalization with raw byte-offset mapping (`lib/normalize.js`), and §11.6 anchor resolution: O(1) fast path via `doc_hash`+`offset`, fallback normalized-stream search with prefix/suffix context scoring, `[unanchored]` retention.
- §11.4 annotation record schema validation and sidecar serialization (`lib/annotations.js`), §11.5 kind taxonomy with inline SVG gutter glyphs (`lib/kinds.js`), byte/char position mapping (`lib/positions.js`), mirrored sidecar path mapping and idempotent record upsert (`lib/sidecar.js`).
- Obsidian plugin: CodeMirror 6 decoration layer (solid underline human, dotted underline + mono face agent marginalia, gutter glyph column), annotation composer modal with one-click kind selector, floating pop-up cards, annotations index sidebar, settings tab (`plugins/annotations/`: `src/main.js`, `src/decorations.js`, `src/composer.js`, `src/popup.js`, `src/index-view.js`).
- Smoketests for all pure library modules (`test/`), `make check` JSDoc type-checking, `make lint`, esbuild bundling through `make main.js`.

### Fixed

- Margin mode Off kept human underlines; per §11.8 it now hides all in-text markers, in the editor and in reading mode.
- The esbuild bundle inlined `@codemirror/state` and `@codemirror/view`. Obsidian already runs its own CodeMirror instance, so the plugin's `StateField`/`StateEffect` objects failed the editor's `instanceof` checks and every note failed to open (Unrecognized extension value in extension set). All `@codemirror/*` and `@lezer/*` packages are now external, per the Obsidian sample plugin build.
