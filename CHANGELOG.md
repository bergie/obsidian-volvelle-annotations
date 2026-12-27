# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Release segments use Kelvin versioning: versions count down toward `0K`.

## [Unreleased]

### Added

- Volvelle recfile parser/serializer (`src/lib/recfile.js`), FNV-1a 64-bit hashing with §11.3 annotation ids (`src/lib/hash.js`), text normalization with raw byte-offset mapping (`src/lib/normalize.js`), and §11.6 anchor resolution: O(1) fast path via `doc_hash`+`offset`, fallback normalized-stream search with prefix/suffix context scoring, `[unanchored]` retention.
- §11.4 annotation record schema validation and sidecar serialization (`src/lib/annotations.js`), §11.5 kind taxonomy with inline SVG gutter glyphs (`src/lib/kinds.js`), byte/char position mapping (`src/lib/positions.js`), mirrored sidecar path mapping and idempotent record upsert (`src/lib/sidecar.js`).
- Obsidian plugin: CodeMirror 6 decoration layer (solid underline human, dotted underline + mono face agent marginalia, gutter glyph column), annotation composer modal with one-click kind selector, floating pop-up cards, annotations index sidebar, settings tab (`src/main.js`, `src/decorations.js`, `src/composer.js`, `src/popup.js`, `src/index-view.js`).
- Smoketests for all pure library modules (`test/`), `make check` JSDoc type-checking, `make lint`, esbuild bundling through `make main.js`.
