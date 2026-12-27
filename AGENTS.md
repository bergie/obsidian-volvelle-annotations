# AGENTS.md — obsidian-volvelle

Guidelines for coding agents working in this repository.

## Git

- Commits are allowed in this repo. Keep them **atomic**: one logical change per commit.
- Use **clear one-liner messages** (imperative mood, no body required).

## Project

- This repository contains two Obsidian plugins: **Volvelle Annotations** (implemented, see `README.md`) and the **Reticulum RRCP sync and spooler plugin** (planned, see `docs/proposal_obsidian_rrcp.md`).
- Volvelle annotations, highlights, and marginalia engine for Obsidian.
- Source of truth for the annotation format: `~/projects/volvelle/docs/reader.md` §11 and `file_formats.md` §4.2 (Volvelle recfiles).
- Source is vanilla ES2022 JavaScript with inline JSDoc type annotations; type-checked with `tsc --checkJs`, bundled with esbuild. No TypeScript transpile step.
- Build/test/lint entry points are `make` targets (`make main.js`, `make check`, `make test`, `make lint`) — see `Makefile`.
- Each plugin lives in its own source tree when the RRCP plugin lands (`src/` is the annotations plugin today). Keep plugin bundles independent: one `manifest.json` per plugin.
