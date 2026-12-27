# AGENTS.md — obsidian-volvelle

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).

## Project

- Volvelle annotations, highlights, and marginalia engine for Obsidian.
- Source of truth for the format: `~/projects/volvelle/docs/reader.md` §11 and `file_formats.md` §4.2 (Volvelle recfiles).
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step.
- Build/test/lint entry points are `make` targets (`make main.js`, `make check`, `make test`, `make lint`) — see `Makefile`.
