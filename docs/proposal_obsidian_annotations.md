# Proposed Work Document: Obsidian Volvelle Annotations & Marginalia Plugin

## 1. Objective
Implement the Volvelle annotations, highlights, and marginalia engine inside Obsidian. This engine displays and creates decoupled annotations without editing the underlying Markdown document.

## 2. Key Responsibilities
* Parse and write Volvelle annotation recfiles (`.rec`) under the `sys/annotations/` directory.
* Run anchor-resolution and text-normalization algorithms to locate target text in active notes.
* Add highlights, underlines, and gutter glyphs to the Obsidian editor dynamically.
* Provide an annotation composer to capture comments, definitions, claims, or cross-references.

## 3. Detailed Scope

### 3.1 Anchor Resolution and Text Normalization
* Standardize selected text. Strip inline formatting (such as emphasis, links, or code markers) to get clean plain text.
* Resolve positions using `doc_hash`, `offset`, and text context (`prefix`, `anchor`, `suffix`).
* Run the fallback search algorithm if offsets are missing or invalid.
* Trigger offset-refresh maintenance jobs when document structures change.

### 3.2 Editor Rendering
* Use CodeMirror 6 View Plugins and State Fields.
* Add visual decorations to the active editor viewport:
  - Solid underlines for human annotations.
  - Dotted underlines for agent marginalia.
  - Mono typeface styling for agent text.
* Add a gutter column to the left of the editor. Draw gutter glyphs using custom SVG icons for each annotation type.

### 3.3 Interactive Layers
* Display floating pop-up cards containing annotation details when clicking or hovering over highlighted text.
* Implement a sidebar rail to align annotation cards with their target lines on wide screens.
* Provide an interactive Annotation Index to list, filter, and jump to document annotations.

### 3.4 Annotation Composer
* Trigger the composer from a selection context menu or a key binding.
* Pre-calculate the text context, offsets, and deterministic hashes.
* Present a taxonomy selector (highlight, comment, gloss, claim, contra, question, link, reply).
* Write the new annotation record to `sys/annotations/<tree>/<relative-path>.rec` in the Volvelle recfile format.

---

## 4. Work Items

- [ ] **Phase 1: Recfile Parsing and Anchor Resolution**
  - [ ] Write a parser for the Volvelle recfile format.
  - [ ] Implement the text-normalization pipeline.
  - [ ] Implement the FNV-1a hashing function.
  - [ ] Implement the anchor-resolution algorithm with context matching (`prefix` and `suffix`).

- [ ] **Phase 2: CodeMirror 6 Decorations**
  - [ ] Create a CodeMirror 6 View Plugin to draw underlines on active text.
  - [ ] Implement solid vs. dotted underline styling based on annotation authorship.
  - [ ] Create a custom gutter extension to display the gutter glyph SVG icons.

- [ ] **Phase 3: Annotation Composer UI**
  - [ ] Implement a modal dialog for composing annotations.
  - [ ] Add the taxonomy selection icons (gutter glyphs).
  - [ ] Automatically calculate and append `offset`, `prefix`, and `suffix` context fields when saving.
  - [ ] Write new records to the local `.rec` file inside `sys/annotations/`.

- [ ] **Phase 4: Popups and Margins**
  - [ ] Show hovering pop-up cards on desktop and mobile viewports when clicking highlighted text.
  - [ ] Build a toggleable sidebar view to display a list of all annotations in the active note (Annotations Index).
