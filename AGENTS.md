# AGENTS.md — obsidian-volvelle-annotations

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).

## Project

- This repository holds the **Volvelle Annotations** Obsidian plugin. The former RRCP plugin placeholder has moved to its own repository (`obsidian-rrcp`); this repo is now a single-plugin repository prepared for community-store submission.
- Volvelle annotations, highlights, and marginalia engine for Obsidian.
- Source of truth for the annotation format: `~/projects/volvelle/docs/reader.md` §11 and `file_formats.md` §4.2 (Volvelle recfiles).
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step. The esbuild bundle MUST mark `obsidian`, `@codemirror/*`, and `@lezer/*` external: Obsidian provides its own CM6 instance and a second copy breaks the editor's `instanceof` checks.
- Layout: `manifest.json` sits at the repository root (the community directory reads it from HEAD of the default branch). `plugins/annotations/` holds the plugin source (`styles.css`, `src/`, built `main.js`). `lib/` at the repo root holds the pure modules the plugin uses.
- Build/test/lint entry points are `make` targets (`make plugins/annotations/main.js`, `make check`, `make test`, `make lint`) — see `Makefile`.
