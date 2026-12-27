# AGENTS.md — obsidian-volvelle

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).

## Project

- This repository contains two Obsidian plugins: **Volvelle Annotations** (implemented, see `README.md`) and the **Reticulum RRCP sync and spooler plugin** (planned, see `docs/proposal_obsidian_rrcp.md`).
- Volvelle annotations, highlights, and marginalia engine for Obsidian.
- Source of truth for the annotation format: `~/projects/volvelle/docs/reader.md` §11 and `file_formats.md` §4.2 (Volvelle recfiles).
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step. The esbuild bundle MUST mark `obsidian`, `@codemirror/*`, and `@lezer/*` external: Obsidian provides its own CM6 instance and a second copy breaks the editor's `instanceof` checks.
- Layout: `plugins/<name>/` holds one Obsidian plugin each (`manifest.json`, `styles.css`, `src/`, built `main.js`). `lib/` at the repo root holds the shared pure modules that both plugins use. `plugins/rrcp/` is the placeholder for the RRCP plugin.
- Build/test/lint entry points are `make` targets (`make plugins/annotations/main.js`, `make check`, `make test`, `make lint`) — see `Makefile`.
