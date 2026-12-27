"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// plugins/annotations/src/main.js
var main_exports = {};
__export(main_exports, {
  default: () => VolvelleAnnotations
});
module.exports = __toCommonJS(main_exports);
var import_obsidian4 = require("obsidian");

// lib/normalize.js
var CURLY_MAP = new Map(
  Object.entries({
    "‘": "'",
    "’": "'",
    "‚": "'",
    "‛": "'",
    "“": '"',
    "”": '"',
    "„": '"',
    "‟": '"',
    "–": "-",
    "—": "-",
    "−": "-"
  })
);
function normalizeWithMap(raw) {
  const kept = [];
  let bytePos = 0;
  let lineStart = true;
  let starOpen = false;
  let underOpen = false;
  for (let i = 0; i < raw.length; ) {
    const code = raw.codePointAt(i) ?? 0;
    const char = String.fromCodePoint(code);
    const charUnits = char.length;
    const charBytes = code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
    if (char === "\n") {
      kept.push(i);
      lineStart = true;
      starOpen = false;
      underOpen = false;
      bytePos += 1;
      i += 1;
      continue;
    }
    if (lineStart && char === "#") {
      let j = i;
      while (j < raw.length && raw[j] === "#") j += 1;
      while (j < raw.length && (raw[j] === " " || raw[j] === "	")) j += 1;
      bytePos += charBytes * (j - i);
      i = j;
      continue;
    }
    if (lineStart && char === ">") {
      let j = i + 1;
      while (j < raw.length && (raw[j] === " " || raw[j] === "	")) j += 1;
      bytePos += charBytes * (j - i);
      i = j;
      continue;
    }
    if (char === "[") {
      const close = raw.indexOf("]", i + 1);
      if (close !== -1 && raw[close + 1] === "(") {
        const paren = raw.indexOf(")", close + 2);
        if (paren !== -1) {
          for (let k = i + 1; k < close; k++) kept.push(k);
          bytePos += charBytes * (paren + 1 - i);
          i = paren + 1;
          lineStart = false;
          continue;
        }
      }
      kept.push(i);
      bytePos += charBytes;
      i += charUnits;
      lineStart = false;
      continue;
    }
    if (char === "`") {
      bytePos += charBytes;
      i += 1;
      continue;
    }
    if (char === "*") {
      starOpen = !starOpen;
      bytePos += 1;
      i += 1;
      continue;
    }
    if (char === "_") {
      underOpen = !underOpen;
      bytePos += 1;
      i += 1;
      continue;
    }
    kept.push(i);
    bytePos += charBytes;
    i += charUnits;
    lineStart = false;
  }
  let out = "";
  const offsets = [];
  let pendingWsStart = -1;
  for (const k of kept) {
    const ch = raw[k];
    const mapped = CURLY_MAP.get(ch) ?? ch;
    if (/\s/.test(ch)) {
      if (pendingWsStart === -1) pendingWsStart = k;
      continue;
    }
    if (pendingWsStart !== -1) {
      out += " ";
      offsets.push(rawByteOffset(raw, pendingWsStart));
      pendingWsStart = -1;
    }
    out += mapped;
    offsets.push(rawByteOffset(raw, k));
  }
  if (pendingWsStart !== -1) {
    out += " ";
    offsets.push(rawByteOffset(raw, pendingWsStart));
  }
  offsets.push(bytePos);
  const lead = out.startsWith(" ") ? 1 : 0;
  const trail = out.endsWith(" ") && out.length > lead ? 1 : 0;
  const text = out.slice(lead, out.length - trail);
  const finalOffsets = offsets.slice(lead, offsets.length - trail);
  finalOffsets.push(bytePos);
  return { text, offsets: finalOffsets };
}
function rawByteOffset(raw, index) {
  const prefix = raw.slice(0, index);
  for (let i = 0; i < prefix.length; i++) {
    if (prefix.charCodeAt(i) > 127) {
      return new TextEncoder().encode(prefix).length;
    }
  }
  return index;
}
function normalize(text) {
  return normalizeWithMap(text).text;
}
function bytesFromText(text) {
  return new TextEncoder().encode(text);
}

// lib/positions.js
function createByteMap(text) {
  const n = text.length;
  const prefix = new Uint32Array(n + 1);
  let b = 0;
  let i = 0;
  while (i < n) {
    const code = (
      /** @type {number} */
      text.codePointAt(i)
    );
    const units = code > 65535 ? 2 : 1;
    const bytes = code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
    prefix[i] = b;
    if (units === 2 && i + 1 <= n) prefix[i + 1] = b;
    b += bytes;
    i += units;
  }
  prefix[n] = b;
  return {
    byteLength: b,
    /**
     * @param {number} index - Code point index (JS string index).
     * @returns {number} UTF-8 byte offset.
     */
    charToByte(index) {
      const clamped = Math.max(0, Math.min(index, n));
      return prefix[clamped];
    },
    /**
     * @param {number} byteOffset - UTF-8 byte offset.
     * @returns {number} Code point index of the character containing the byte.
     */
    byteToChar(byteOffset) {
      if (byteOffset <= 0) return 0;
      if (byteOffset >= b) return n;
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = lo + hi + 1 >> 1;
        if (prefix[mid] <= byteOffset) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      return lo;
    }
  };
}

// lib/recfile.js
function parseRecfile(text) {
  const result = { descriptor: null, records: [] };
  let current = null;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trimEnd();
    if (line === "" || line === "\r") {
      current = null;
      continue;
    }
    if (line.startsWith("#")) continue;
    if (line.startsWith("%rec:")) {
      result.descriptor = line.slice("%rec:".length).trim();
      continue;
    }
    const sep = line.indexOf(":");
    if (sep === -1) continue;
    const key = line.slice(0, sep);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) continue;
    const value = line.slice(sep + 1).trimStart();
    if (current === null) {
      current = {};
      result.records.push(current);
    }
    current[key] = value;
  }
  return result;
}
function serializeRecfile(records, descriptor) {
  const blocks = [];
  if (descriptor) {
    blocks.push(`%rec: ${descriptor}`);
  }
  for (const record of records) {
    const lines = Object.entries(record).map(([k, v]) => `${k}: ${v}`);
    blocks.push(lines.join("\n"));
  }
  return `${blocks.join("\n\n")}
`;
}

// lib/hash.js
var MASK64 = (1n << 64n) - 1n;
function fnv1a64Bytes(bytes) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = hash * 0x100000001b3n & MASK64;
  }
  return hash.toString(16).padStart(16, "0");
}
function fnv1a64(text) {
  return fnv1a64Bytes(bytesFromText(text));
}
function annotationId(workUri, anchorText) {
  return `h-${fnv1a64(`${workUri}\0${anchorText}`)}`;
}

// lib/resolve.js
function computeDocHash(fileBytes) {
  return fnv1a64Bytes(fileBytes);
}
function resolveAnnotation(rec, docBytes, currentDocHash) {
  const unanchored = {
    id: rec.id,
    start: -1,
    length: 0,
    via: "unanchored",
    record: rec
  };
  if (!rec.anchor) return unanchored;
  const docText = new TextDecoder().decode(docBytes);
  const normAnchor = normalize(rec.anchor);
  if (!normAnchor) return unanchored;
  if (rec.doc_hash && rec.offset && rec.doc_hash === currentDocHash) {
    const [startStr, lengthStr] = rec.offset.split(",");
    const start2 = Number.parseInt(startStr, 10);
    const length = Number.parseInt(lengthStr, 10);
    if (Number.isFinite(start2) && Number.isFinite(length) && start2 >= 0 && start2 + length <= docBytes.length) {
      const slice = new TextDecoder().decode(
        docBytes.subarray(start2, start2 + length)
      );
      if (normalize(slice) === normAnchor) {
        return { id: rec.id, start: start2, length, via: "fast", record: rec };
      }
    }
  }
  const { text: normDoc, offsets } = normalizeWithMap(docText);
  const match = findInNormalized(normDoc, normAnchor, rec.prefix, rec.suffix);
  if (match === null) return unanchored;
  const start = offsets[match.start];
  const end = offsets[match.end];
  return {
    id: rec.id,
    start,
    length: end - start,
    via: "fallback",
    record: rec
  };
}
function findInNormalized(normDoc, normAnchor, prefix, suffix) {
  if (!normAnchor) return null;
  const doc = normDoc.toLowerCase();
  const needle = normAnchor.toLowerCase();
  const normPrefix = prefix ? normalize(prefix).toLowerCase() : null;
  const normSuffix = suffix ? normalize(suffix).toLowerCase() : null;
  let best = null;
  let from = 0;
  for (; ; ) {
    const idx = doc.indexOf(needle, from);
    if (idx === -1) break;
    const end = idx + needle.length;
    let score = 0;
    if (normPrefix) {
      const ctxBefore = doc.slice(Math.max(0, idx - normPrefix.length), idx).trim();
      if (ctxBefore === normPrefix) score += 1;
    }
    if (normSuffix) {
      const ctxAfter = doc.slice(end, end + normSuffix.length).trim();
      if (ctxAfter === normSuffix) score += 1;
    }
    if (!best || score > best.score) {
      best = { start: idx, end, score };
    }
    from = end;
  }
  return best ? { start: best.start, end: best.end } : null;
}

// lib/sidecar.js
function sidecarPathFor(baseDir, notePath) {
  const parts = notePath.split("/");
  const base = parts.pop() ?? notePath;
  const stem = base.replace(/\.[^.]+$/, "");
  if (parts.length === 0) parts.push("notes");
  return `${baseDir}/${parts.join("/")}/${stem}.rec`;
}
function workUriFor(authorSlug, title) {
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `work:${slug(authorSlug) || "local"}/${slug(title) || "untitled"}`;
}
function upsertRecord(existingText, record, headerDefaults) {
  const parsed = existingText ? parseRecfile(existingText) : { descriptor: null, records: [] };
  const records = parsed.records.slice();
  const isHeader = (rec) => typeof rec.work === "string";
  if (records.length === 0 || !isHeader(records[0])) {
    const header = { work: headerDefaults.work };
    if (headerDefaults.doc_title) header.doc_title = headerDefaults.doc_title;
    if (headerDefaults.doc_author)
      header.doc_author = headerDefaults.doc_author;
    if (headerDefaults.author) header.author = headerDefaults.author;
    records.unshift(header);
  }
  const idx = records.findIndex(
    (rec, i) => i > 0 && rec.id === record.id
  );
  if (idx === -1) {
    records.push(record);
  } else {
    records[idx] = record;
  }
  return serializeRecfile(records, "Annotation");
}
function removeRecord(existingText, id) {
  const parsed = parseRecfile(existingText);
  const before = parsed.records.length;
  const records = parsed.records.filter((rec, i) => i === 0 || rec.id !== id);
  if (records.length === before) return null;
  return serializeRecfile(records, "Annotation");
}
function parseTarget2(target2) {
  const text = target2.trim();
  const match = /^(.+)#"([^"]*)"$/.exec(text);
  if (match === null) {
    return { work: text, anchor: "" };
  }
  return { work: match[1], anchor: match[2] };
}

// plugins/annotations/src/composer.js
var import_obsidian = require("obsidian");

// lib/kinds.js
var KIND_DEFS = [
  {
    kind: "highlight",
    motivation: "highlighting",
    label: "Highlight",
    svg: '<rect x="3" y="2" width="4" height="12" fill="currentColor"/>'
  },
  {
    kind: "comment",
    motivation: "commenting",
    label: "Comment",
    svg: '<path d="M2 3h12v8H8l-4 3v-3H2z" fill="none" stroke="currentColor" stroke-width="1.5"/>'
  },
  {
    kind: "gloss",
    motivation: "describing",
    label: "Gloss",
    svg: '<path d="M2 5h12M2 11h12" stroke="currentColor" stroke-width="1.5"/><path d="M6 5v6M10 5v6" stroke="currentColor" stroke-width="1" opacity="0.6"/>'
  },
  {
    kind: "claim",
    motivation: "identifying",
    label: "Claim",
    svg: '<path d="M3 4h7v3H7l3 5H6L3 7z" fill="currentColor"/><circle cx="12.5" cy="4.5" r="2" fill="currentColor"/>'
  },
  {
    kind: "contra",
    motivation: "assessing",
    label: "Contra",
    svg: '<path d="M3 4h10M3 8h10M3 12h10" stroke="none"/><path d="M3 5h10M3 11h10" stroke="currentColor" stroke-width="1.5"/><path d="M12 3 4 13" stroke="currentColor" stroke-width="1.5"/>'
  },
  {
    kind: "question",
    motivation: "questioning",
    label: "Question",
    svg: '<path d="M5 5c0-2 6-2 6 0 0 1.5-2.5 1.5-2.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8.5" cy="12" r="1.2" fill="currentColor"/>'
  },
  {
    kind: "link",
    motivation: "linking",
    label: "Link",
    svg: '<path d="M4 5h8M4 5l2-2M4 5l2 2M12 11H4M12 11l-2-2M12 11l-2 2" fill="none" stroke="currentColor" stroke-width="1.5"/>'
  },
  {
    kind: "reply",
    motivation: "replying",
    label: "Reply",
    svg: '<path d="M6 4v4c0 3 2 4 6 4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 4 3 7M6 4l3 3" fill="none" stroke="currentColor" stroke-width="1.5"/>'
  }
];
var KIND_MAP = new Map(KIND_DEFS.map((k) => [k.kind, k]));
function kindDef(kind) {
  return (
    /** @type {KindDef} */
    KIND_MAP.get(kind) ?? KIND_MAP.get("comment")
  );
}
function gutterGlyphSvg(kind, size = 16) {
  const def = kindDef(kind);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${size}" height="${size}" class="volvelle-gutter-glyph" aria-label="${def.label}">${def.svg}</svg>`;
}

// plugins/annotations/src/composer.js
function isoLocal(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const pad = (n) => String(Math.abs(n)).padStart(2, "0");
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hours}:${minutes}`;
}
var AnnotationComposer = class extends import_obsidian.Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {ComposerRequest} request
   * @param {(result: ComposerResult) => void} onSave
   */
  constructor(app, request, onSave) {
    super(app);
    this.request = request;
    this.onSave = onSave;
    this.selectedKind = request.replyTo ? "reply" : "comment";
    this.linkTarget = "";
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    const anchor = normalize(this.request.anchorRaw ?? "");
    const id = annotationId(
      this.request.workUri,
      anchor || isoLocal(/* @__PURE__ */ new Date())
    );
    contentEl.createEl("h3", {
      text: this.request.replyTo ? "Reply to annotation" : "Annotate"
    });
    if (this.request.replyTo) {
      contentEl.createDiv({
        cls: "volvelle-composer-meta",
        text: `In reply to ${this.request.replyTo}`
      });
    }
    if (anchor) {
      const preview = contentEl.createDiv({ cls: "volvelle-composer-preview" });
      if (this.request.prefix)
        preview.createSpan({
          cls: "volvelle-context",
          text: `…${this.request.prefix} `
        });
      preview.createSpan({ cls: "volvelle-anchor", text: anchor });
      if (this.request.suffix)
        preview.createSpan({
          cls: "volvelle-context",
          text: ` ${this.request.suffix}…`
        });
    } else {
      contentEl.createDiv({
        cls: "volvelle-composer-meta",
        text: "Document-level note (no anchor)"
      });
    }
    contentEl.createDiv({
      cls: "volvelle-composer-meta",
      text: `id ${id} · hash ${this.request.docHash ?? "-"} · offset ${this.request.offset ?? "-"}`
    });
    if (!this.request.replyTo) {
      const kindsEl = contentEl.createDiv({ cls: "volvelle-kind-picker" });
      for (const def of KIND_DEFS) {
        const btn = kindsEl.createEl("button", {
          cls: `volvelle-kind-btn volvelle-kind-${def.kind}` + (def.kind === this.selectedKind ? " is-selected" : ""),
          attr: { "aria-label": def.label, title: def.label }
        });
        btn.innerHTML = gutterGlyphSvg(def.kind, 16);
        btn.createSpan({ text: def.label });
        btn.addEventListener("click", () => {
          this.selectedKind = def.kind;
          for (const other of Array.from(
            kindsEl.querySelectorAll(".volvelle-kind-btn")
          )) {
            other.classList.toggle("is-selected", other === btn);
          }
        });
      }
    }
    let body = "";
    const bodyWrap = contentEl.createDiv({ cls: "volvelle-field" });
    bodyWrap.createEl("label", { cls: "volvelle-field-label", text: "Body" });
    bodyWrap.createDiv({
      cls: "volvelle-field-hint",
      text: "Inline Markdown. Empty body saves a pure highlight."
    });
    const bodyEl = bodyWrap.createEl("textarea", {
      cls: "volvelle-field-input"
    });
    bodyEl.rows = 5;
    bodyEl.addEventListener("input", () => {
      body = bodyEl.value;
    });
    if (!this.request.replyTo) {
      const linkWrap = contentEl.createDiv({ cls: "volvelle-field" });
      linkWrap.createEl("label", {
        cls: "volvelle-field-label",
        text: "Link target"
      });
      linkWrap.createDiv({
        cls: "volvelle-field-hint",
        text: "Optional. `work:` URI, vault path, or work URI. Sets kind link when filled."
      });
      const linkEl = linkWrap.createEl("input", {
        cls: "volvelle-field-input",
        type: "text"
      });
      linkEl.addEventListener("input", () => {
        this.linkTarget = linkEl.value.trim();
      });
    }
    new import_obsidian.Setting(contentEl).addButton(
      (btn) => btn.setButtonText("Cancel").onClick(() => this.close())
    ).addButton(
      (btn) => btn.setCta().setButtonText("Save").onClick(() => {
        const record = { id, created: isoLocal(/* @__PURE__ */ new Date()) };
        if (this.request.author) record.author = this.request.author;
        if (this.request.replyTo) record.reply_to = this.request.replyTo;
        if (this.request.section) record.section = this.request.section;
        if (this.request.docHash) record.doc_hash = this.request.docHash;
        if (this.request.offset) record.offset = this.request.offset;
        if (this.request.prefix) record.prefix = this.request.prefix;
        if (anchor) record.anchor = anchor;
        if (this.request.suffix) record.suffix = this.request.suffix;
        const kind = this.request.replyTo ? "reply" : this.linkTarget ? "link" : this.selectedKind;
        record.kind = kind;
        if (this.linkTarget) record.target2 = this.linkTarget;
        if (this.request.defaultScope)
          record.scope = this.request.defaultScope;
        const trimmed = body.trim().replace(/\s+/g, " ");
        if (trimmed) record.body = trimmed;
        if (kind === "link" && !record.target2) {
          new import_obsidian.Notice("Volvelle: kind link needs a link target.");
          return;
        }
        this.onSave({ record, kind });
        this.close();
      })
    );
  }
  onClose() {
    this.contentEl.empty();
  }
};

// plugins/annotations/src/decorations.js
var import_state = require("@codemirror/state");
var import_view = require("@codemirror/view");
var setAnnotationsEffect = (
  /** @type {import('@codemirror/state').StateEffectType<AnnotationSpan[]>} */
  import_state.StateEffect.define()
);
var annotationsField = (
  /** @type {import('@codemirror/state').StateField<AnnotationSpan[]>} */
  /** @type {any} */
  import_state.StateField.define({
    create: () => (
      /** @type {AnnotationSpan[]} */
      []
    ),
    /** @param {AnnotationSpan[]} value @param {import('@codemirror/state').Transaction} tr */
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setAnnotationsEffect)) return effect.value;
      }
      if (tr.docChanged) {
        return value.map((span) => ({
          ...span,
          from: tr.changes.mapPos(span.from, -1),
          to: tr.changes.mapPos(span.to, 1)
        })).filter((span) => span.to > span.from);
      }
      return value;
    }
  })
);
var HUMAN_MARK_CLASS = "volvelle-annotation volvelle-human";
var AGENT_MARK_CLASS = "volvelle-annotation volvelle-agent";
var markHuman = import_view.Decoration.mark({ class: HUMAN_MARK_CLASS });
var markAgent = import_view.Decoration.mark({ class: AGENT_MARK_CLASS });
var GlyphMarker = class _GlyphMarker extends import_view.GutterMarker {
  /**
   * @param {string} kind
   */
  constructor(kind) {
    super();
    this.kind = kind;
    this.element = document.createElement("span");
    this.element.innerHTML = gutterGlyphSvg(kind, 14);
    this.element.className = `volvelle-gutter-item volvelle-kind-${kind}`;
  }
  /** @returns {Node} */
  toDOM() {
    return this.element.cloneNode(true);
  }
  /**
   * @param {import('@codemirror/view').GutterMarker} other
   * @returns {boolean}
   */
  eq(other) {
    return other instanceof _GlyphMarker && other.kind === this.kind;
  }
};
var markerCache = /* @__PURE__ */ new Map();
function markerFor(kind) {
  let marker = markerCache.get(kind);
  if (!marker) {
    marker = new GlyphMarker(kind);
    markerCache.set(kind, marker);
  }
  return marker;
}
var RailCardWidget = class extends import_view.WidgetType {
  /**
   * @param {AnnotationSpan} span
   * @param {(span: AnnotationSpan) => void} onOpen
   */
  constructor(span, onOpen2) {
    super();
    this.span = span;
    this.onOpen = onOpen2;
  }
  /** @returns {HTMLElement} */
  toDOM() {
    const el = document.createElement("span");
    el.className = "volvelle-rail-card";
    el.innerHTML = gutterGlyphSvg(this.span.kind, 12);
    const snippet = this.span.record.anchor || this.span.record.body || this.span.record.kind || "";
    el.createSpan({ text: snippet.slice(0, 48) });
    el.addEventListener("mousedown", (event) => {
      event.preventDefault();
      this.onOpen(this.span);
    });
    return el;
  }
  /** @param {RailCardWidget} other */
  eq(other) {
    return other.span.id === this.span.id;
  }
  /** @param {Event} event */
  ignoreEvent(event) {
    return event.type !== "mousedown";
  }
};
function buildDecorations(view) {
  const spans = view.state.field(annotationsField);
  if (spans.length === 0) return import_view.Decoration.none;
  const widgets = [];
  const rail = view.dom.clientWidth >= 600;
  for (const { from, to } of view.visibleRanges) {
    const railPerLine = /* @__PURE__ */ new Map();
    for (const span of spans) {
      if (span.from < 0) continue;
      if (span.to <= from || span.from >= to) continue;
      const deco = span.agent ? markAgent : markHuman;
      widgets.push(
        deco.range(Math.max(span.from, from), Math.min(span.to, to))
      );
      if (rail) {
        const lineTo = view.state.doc.lineAt(span.from).to;
        if (!railPerLine.has(lineTo)) railPerLine.set(lineTo, span);
      }
    }
    for (const [lineTo, span] of railPerLine) {
      if (lineTo < view.state.doc.length) {
        widgets.push(
          import_view.Decoration.widget({
            widget: new RailCardWidget(span, onOpen),
            side: 1
          }).range(lineTo)
        );
      }
    }
  }
  return import_view.Decoration.set(widgets, true);
}
var decorationsPlugin = import_view.ViewPlugin.fromClass(
  class {
    /**
     * @param {EditorView} view
     */
    constructor(view) {
      this.decorations = buildDecorations(view);
    }
    /**
     * @param {import('@codemirror/view').ViewUpdate} update
     */
    update(update) {
      if (update.docChanged || update.viewportChanged || annotationsChanged(update)) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  {
    decorations: (
      /** @type {(v: any) => any} */
      ((v) => v.decorations)
    )
  }
);
function annotationsChanged(update) {
  return update.transactions.some(
    (tr) => tr.effects.some((e) => e.is(setAnnotationsEffect))
  );
}
var annotationsGutter = (0, import_view.gutter)({
  class: "volvelle-gutter",
  lineMarker: (view, line) => {
    const spans = view.state.field(annotationsField);
    for (const span of spans) {
      if (span.from < 0) continue;
      const spanLine = view.state.doc.lineAt(span.from);
      if (spanLine.from === line.from) return markerFor(span.kind);
    }
    return null;
  },
  initialSpacer: () => new GlyphMarker("highlight")
});
var onOpen = () => {
};
var spanEvents = import_view.EditorView.domEventHandlers({
  /**
   * @param {MouseEvent} event
   * @param {EditorView} view
   */
  mousedown(event, view) {
    const target = (
      /** @type {HTMLElement} */
      event.target
    );
    const el = target.closest(".volvelle-annotation");
    if (!el) return false;
    const spans = view.state.field(annotationsField);
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    let best = null;
    for (const span of spans) {
      if (pos >= span.from && pos <= span.to && (!best || span.from < best.from))
        best = span;
    }
    if (best) {
      event.preventDefault();
      onOpen(best);
      return true;
    }
    return false;
  }
});
function buildAnnotationExtension(handlers) {
  onOpen = handlers.onOpen;
  return [annotationsField, decorationsPlugin, annotationsGutter, spanEvents];
}

// plugins/annotations/src/index-view.js
var import_obsidian2 = require("obsidian");
var VIEW_TYPE_ANNOTATIONS = "volvelle-annotations-index";
var AnnotationsIndexView = class extends import_obsidian2.ItemView {
  /**
   * @param {WorkspaceLeaf} leaf
   * @param {import('./main.js').default} plugin
   */
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE_ANNOTATIONS;
  }
  getDisplayText() {
    return "Volvelle annotations";
  }
  getIcon() {
    return "pen-tool";
  }
  async onOpen() {
    await this.render();
    this.ctx = this.app.workspace.on("active-leaf-change", () => {
      this.render();
    });
    this.registerEvent(this.ctx);
  }
  async render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h4", { text: "Annotations" });
    const file = this.app.workspace.getActiveFile();
    if (!file) {
      contentEl.createDiv({ text: "No active note." });
      return;
    }
    const { spans } = await this.plugin.computeSpansForFile(file);
    const anchored = spans.filter(
      (s) => s.from >= 0
    );
    const unanchored = spans.filter(
      (s) => s.from < 0
    );
    const ordered = anchored.sort(
      (a, b) => a.from - b.from
    ).concat(unanchored);
    if (ordered.length === 0) {
      contentEl.createDiv({
        cls: "volvelle-index-empty",
        text: 'No annotations for this note yet. Select text and run "Annotate selection".'
      });
      return;
    }
    for (const span of ordered) {
      const row = contentEl.createDiv({
        cls: `volvelle-index-row volvelle-kind-${span.record.kind ?? "comment"}`
      });
      row.innerHTML = gutterGlyphSvg(span.record.kind ?? "comment", 12);
      const label = kindDef(span.record.kind ?? "comment").label;
      row.createSpan({ cls: "volvelle-index-kind", text: label });
      const snippet = span.record.anchor || span.record.body || "(flyleaf note)";
      row.createSpan({
        cls: "volvelle-index-snippet",
        text: snippet.slice(0, 64)
      });
      if (span.from < 0)
        row.createSpan({ cls: "volvelle-index-flag", text: "[unanchored]" });
      row.addEventListener("click", () => this.jumpTo(span));
    }
  }
  /**
   * @param {import('./decorations.js').AnnotationSpan} span
   */
  jumpTo(span) {
    const file = this.app.workspace.getActiveFile();
    if (!file || span.from < 0) return;
    const leaf = this.app.workspace.getMostRecentLeaf();
    const view = (
      /** @type {any} */
      leaf?.view
    );
    if (!view?.editor) return;
    const editor = view.editor;
    editor.setSelection(
      editor.offsetToPos(span.from),
      editor.offsetToPos(span.to)
    );
    editor.scrollIntoView(
      { from: editor.offsetToPos(span.from), to: editor.offsetToPos(span.to) },
      true
    );
    this.plugin.openPopupForSpan(span);
  }
  async onClose() {
    this.contentEl.empty();
  }
};

// plugins/annotations/src/popup.js
var import_obsidian3 = require("obsidian");
var AnnotationPopup = class {
  constructor() {
    this.el = null;
    this.boundClose = (ev) => {
      if (this.el && ev.target instanceof Node && !this.el.contains(ev.target))
        this.hide();
    };
  }
  /**
   * @param {import('./decorations.js').AnnotationSpan} span
   * @param {{ x: number, y: number }} coords
   * @param {import('obsidian').App} app
   * @param {{ onDelete?: (id: string) => void, onEdit?: (id: string) => void, onReply?: (id: string) => void }} [actions]
   */
  show(span, coords, app, actions = {}) {
    this.hide();
    const doc = activeDocument;
    const el = doc.createElement("div");
    el.className = `volvelle-popup${span.agent ? " volvelle-agent" : ""}`;
    const def = kindDef(span.record.kind ?? "comment");
    const header = el.createDiv({ cls: "volvelle-popup-header" });
    header.innerHTML = gutterGlyphSvg(span.record.kind ?? "comment", 14);
    header.createSpan({ cls: "volvelle-popup-kind", text: def.label });
    const author = span.record.author ?? "unknown";
    const when = span.record.created ? span.record.created.slice(0, 10) : "";
    header.createSpan({
      cls: "volvelle-popup-meta",
      text: `${author} ${when}`.trim()
    });
    if (span.record.anchor) {
      el.createDiv({
        cls: "volvelle-popup-anchor",
        text: `“${span.record.anchor}”`
      });
    }
    const bodyEl = el.createDiv({ cls: "volvelle-popup-body" });
    if (span.record.body) {
      import_obsidian3.MarkdownRenderer.render(
        app,
        span.record.body,
        bodyEl,
        "",
        /** @type {any} */
        null
      );
    }
    if (actions.onEdit || actions.onDelete || actions.onReply) {
      const actionsEl = el.createDiv({ cls: "volvelle-popup-actions" });
      if (actions.onReply) {
        actionsEl.createEl("button", { text: "Reply" }).addEventListener("click", () => {
          this.hide();
          actions.onReply?.(span.id);
        });
      }
      if (actions.onEdit) {
        actionsEl.createEl("button", { text: "Edit" }).addEventListener("click", () => {
          this.hide();
          actions.onEdit?.(span.id);
        });
      }
      if (actions.onDelete) {
        actionsEl.createEl("button", { text: "Delete" }).addEventListener("click", () => {
          this.hide();
          actions.onDelete?.(span.id);
        });
      }
    }
    doc.body.appendChild(el);
    const rect = el.getBoundingClientRect();
    const x = Math.min(
      Math.max(8, coords.x),
      doc.body.clientWidth - rect.width - 8
    );
    const y = coords.y + 20;
    el.style.left = `${x}px`;
    el.style.top = `${Math.min(y, doc.body.clientHeight - rect.height - 8)}px`;
    this.el = el;
    doc.addEventListener("mousedown", this.boundClose, true);
    doc.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") this.hide();
    });
  }
  hide() {
    if (this.el) {
      this.el.remove();
      this.el = null;
      activeDocument.removeEventListener("mousedown", this.boundClose, true);
    }
  }
};

// plugins/annotations/src/main.js
var import_obsidian5 = require("obsidian");
var GUTTER_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="2" width="4" height="12"/></svg>';
var VolvelleAnnotations = class extends import_obsidian4.Plugin {
  /** @type {VolvelleSettings} */
  settings = {
    annotationsDir: "sys/annotations",
    marginDir: "sys/margin",
    author: "bergie",
    scope: "",
    showMargin: true,
    marginMode: "on"
  };
  /** @type {AnnotationPopup} */
  popup = new AnnotationPopup();
  /** @type {() => void} */
  refresh = () => {
  };
  /** @type {Map<string, import('./decorations.js').AnnotationSpan[]>} */
  reanchorQueue = /* @__PURE__ */ new Map();
  /** @type {any} */
  reanchorTimer;
  async onload() {
    this.settings = Object.assign(this.settings, await this.loadData());
    this.refresh = debounceRef(() => this.refreshActiveView(), 300);
    (0, import_obsidian4.addIcon)("volvelle-glyph", GUTTER_ICON_SVG);
    this.registerEditorExtension(
      buildAnnotationExtension({
        onOpen: (span) => this.openPopupForSpan(span)
      })
    );
    this.registerView(
      VIEW_TYPE_ANNOTATIONS,
      (leaf) => new AnnotationsIndexView(leaf, this)
    );
    this.addSettingTab(new VolvelleSettingTab(this.app, this));
    this.addCommand({
      id: "annotate-selection",
      name: "Annotate selection",
      /** @param {boolean} checking @param {import('obsidian').Editor} editor @param {import('obsidian').MarkdownView | import('obsidian').MarkdownFileInfo} ctx */
      editorCheckCallback: (checking, editor, ctx) => {
        if (checking) return !!editor.getSelection();
        this.openComposer(ctx.file ?? null);
      }
    });
    this.addCommand({
      id: "toggle-margin-mode",
      name: "Cycle margin mode",
      callback: async () => {
        const modes = ["on", "off", "flyleaf"];
        const current = this.settings.marginMode || "on";
        this.settings.marginMode = modes[(modes.indexOf(current) + 1) % modes.length];
        this.settings.showMargin = this.settings.marginMode !== "off";
        await this.saveData(this.settings);
        new import_obsidian4.Notice(`Volvelle margin mode ${this.settings.marginMode}`);
        await this.refreshActiveView();
      }
    });
    this.addCommand({
      id: "show-annotations-index",
      name: "Show annotations index",
      callback: () => this.openIndex()
    });
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.refresh())
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file instanceof import_obsidian4.TFile) this.refresh();
      })
    );
    this.registerEvent(this.app.vault.on("delete", () => this.refresh()));
    this.registerEvent(this.app.vault.on("rename", () => this.refresh()));
    this.app.workspace.onLayoutReady(() => this.refreshActiveView());
  }
  onunload() {
    this.popup.hide();
  }
  /**
   * Read both annotation layers for a note (user + agent marginalia) and
   * resolve them against the raw document bytes (§11.6 load-time).
   *
   * @param {TFile} file
   * @returns {Promise<{ spans: import('./decorations.js').AnnotationSpan[], reanchorable: import('./decorations.js').AnnotationSpan[], docHash: string, docText: string }>}
   */
  async computeSpansForFile(file) {
    const spans = [];
    const reanchorable = [];
    const bytes = await this.app.vault.adapter.readBinary(file.path);
    const docHash = computeDocHash(new Uint8Array(bytes));
    const docText = new TextDecoder().decode(new Uint8Array(bytes));
    const byteMap = createByteMap(docText);
    const layers = [
      {
        path: sidecarPathFor(this.settings.annotationsDir, file.path),
        agent: false
      },
      { path: sidecarPathFor(this.settings.marginDir, file.path), agent: true }
    ];
    for (const layer of layers) {
      let text = "";
      try {
        text = await this.app.vault.adapter.read(layer.path);
      } catch {
        continue;
      }
      const { records } = parseRecfile(text);
      for (const rec of records.slice(1)) {
        if (!rec.id) continue;
        const resolved = resolveAnnotation(
          /** @type {import('../../../lib/resolve.js').AnnotationRecord} */
          rec,
          new Uint8Array(bytes),
          docHash
        );
        if (resolved.via === "unanchored") {
          spans.push({
            id: rec.id,
            from: -1,
            to: -1,
            kind: rec.kind ?? "comment",
            agent: layer.agent,
            record: rec
          });
          continue;
        }
        const from = byteMap.byteToChar(resolved.start);
        const to = byteMap.byteToChar(resolved.start + resolved.length);
        const span = {
          id: rec.id,
          from,
          to,
          kind: rec.kind ?? "comment",
          agent: layer.agent || rec.author === "agent" || "run_id" in rec,
          record: rec
        };
        spans.push(span);
        if (!layer.agent && resolved.via === "fallback" && rec.doc_hash && rec.doc_hash !== docHash && resolved.start >= 0) {
          reanchorable.push(span);
        }
      }
    }
    return { spans, reanchorable, docHash, docText };
  }
  /**
   * Dispatch resolved spans to the active CodeMirror editor.
   */
  async refreshActiveView() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
    if (!view?.file) return;
    try {
      const { spans, reanchorable } = await this.computeSpansForFile(view.file);
      const mode = this.settings.marginMode || "on";
      const visible = mode === "on" ? spans : mode === "off" ? spans.filter((span) => span.agent === false) : [];
      const cm = (
        /** @type {any} */
        view.editor.cm
      );
      if (cm) cm.dispatch({ effects: setAnnotationsEffect.of(visible) });
      if (reanchorable.length > 0)
        this.enqueueReanchor(view.file, reanchorable);
    } catch (err) {
      console.error("volvelle: refresh failed", err);
    }
  }
  /**
   * §11.6 reanchor maintenance: recompute `offset`/`doc_hash` for stale user
   * records and rewrite the sidecar. Debounced 10 s, coalesced per file. The
   * anchor is never dropped: records whose anchor matches nothing stay put.
   *
   * @param {TFile} file
   * @param {import('./decorations.js').AnnotationSpan[]} spans
   */
  enqueueReanchor(file, spans) {
    const key = file.path;
    const pending = this.reanchorQueue.get(key) ?? [];
    for (const span of spans) {
      if (!pending.some((s) => s.id === span.id)) pending.push(span);
    }
    this.reanchorQueue.set(key, pending);
    clearTimeout(this.reanchorTimer);
    this.reanchorTimer = setTimeout(() => {
      const queue = this.reanchorQueue.get(key);
      this.reanchorQueue.delete(key);
      if (queue) this.reanchorRecords(file, queue);
    }, 1e4);
  }
  /**
   * @param {TFile} file
   * @param {import('./decorations.js').AnnotationSpan[]} spans
   */
  async reanchorRecords(file, spans) {
    const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
    let existing;
    try {
      existing = await this.app.vault.adapter.read(sidecarPath);
    } catch {
      return;
    }
    const { docHash } = await this.computeSpansForFile(file);
    let changed = false;
    let next = existing;
    for (const span of spans) {
      if (span.from < 0 || span.to < span.from) continue;
      const bytes = new Uint8Array(
        await this.app.vault.adapter.readBinary(file.path)
      );
      const byteMap = createByteMap(new TextDecoder().decode(bytes));
      const start = byteMap.charToByte(span.from);
      const end = byteMap.charToByte(span.to);
      const updated = {
        ...span.record,
        doc_hash: docHash,
        offset: `${start},${end - start}`
      };
      const after = upsertRecord(next, updated, {
        work: workUriFor(this.settings.author, file.basename)
      });
      if (after !== next) {
        next = after;
        changed = true;
      }
    }
    if (changed) {
      await this.app.vault.adapter.write(sidecarPath, next);
      new import_obsidian4.Notice("Volvelle: reanchored stale annotations");
    }
  }
  /**
   * Compose a new annotation from the current editor selection (§11.8).
   *
   * @param {TFile | null} file
   */
  async openComposer(file) {
    if (!file) return;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
    if (!view) return;
    const editor = view.editor;
    const selection = editor.getSelection();
    if (!selection.trim()) {
      new import_obsidian4.Notice("Select text to annotate first.");
      return;
    }
    const bytes = new Uint8Array(
      await this.app.vault.adapter.readBinary(file.path)
    );
    const docText = new TextDecoder().decode(bytes);
    const docHash = computeDocHash(bytes);
    const byteMap = createByteMap(docText);
    const fromChar = editor.posToOffset(editor.getCursor("from"));
    const toChar = editor.posToOffset(editor.getCursor("to"));
    const startByte = byteMap.charToByte(fromChar);
    const endByte = byteMap.charToByte(toChar);
    const { text: normDoc, offsets } = normalizeWithMap(docText);
    const anchorNorm = normalizeWithMap(selection).text;
    const normStart = offsets.findIndex((bytePos) => bytePos >= startByte);
    const normEnd = offsets.length > 1 ? findLastIndexBefore(offsets, endByte) : -1;
    const prefix = normStart > 0 ? normDoc.slice(Math.max(0, normStart - 24), normStart) : "";
    const suffix = normEnd >= 0 && normEnd < normDoc.length ? normDoc.slice(
      normEnd + anchorNorm.length,
      normEnd + anchorNorm.length + 24
    ) : "";
    const section = deriveSection(docText, fromChar);
    new AnnotationComposer(
      this.app,
      {
        anchorRaw: selection,
        workUri: workUriFor(this.settings.author, file.basename),
        docTitle: file.basename,
        docHash,
        offset: `${startByte},${endByte - startByte}`,
        prefix,
        suffix,
        section,
        defaultScope: this.settings.scope,
        author: this.settings.author,
        replyTo: ""
      },
      async ({ record }) => {
        await this.writeAnnotation(file, record);
      }
    ).open();
  }
  /**
   * Upsert the annotation record into the mirrored sidecar (§11.1: one
   * writer per file; user layer only) and refresh.
   *
   * @param {TFile} file
   * @param {Record<string, string>} record
   */
  async writeAnnotation(file, record) {
    const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
    await this.ensureDir(sidecarPath);
    let existing = null;
    try {
      existing = await this.app.vault.adapter.read(sidecarPath);
    } catch {
      existing = null;
    }
    const next = upsertRecord(existing, record, {
      work: workUriFor(this.settings.author, file.basename),
      doc_title: file.basename,
      author: this.settings.author
    });
    await this.app.vault.adapter.write(sidecarPath, next);
    new import_obsidian4.Notice("Volvelle: annotation saved");
    await this.refreshActiveView();
  }
  /**
   * @param {string} id
   * @param {TFile} file
   */
  async deleteAnnotation(id, file) {
    const sidecarPath = sidecarPathFor(this.settings.annotationsDir, file.path);
    try {
      const existing = await this.app.vault.adapter.read(sidecarPath);
      const next = removeRecord(existing, id);
      if (next) {
        await this.app.vault.adapter.write(sidecarPath, next);
        new import_obsidian4.Notice("Volvelle: annotation deleted");
        await this.refreshActiveView();
      }
    } catch {
    }
  }
  /**
   * @param {string} sidecarPath
   */
  async ensureDir(sidecarPath) {
    const parts = sidecarPath.split("/");
    parts.pop();
    let dir = "";
    for (const part of parts) {
      dir = dir ? `${dir}/${part}` : part;
      try {
        await this.app.vault.adapter.mkdir(dir);
      } catch {
      }
    }
  }
  /**
   * Open the popup card for a span near its editor coordinates.
   *
   * @param {import('./decorations.js').AnnotationSpan} span
   */
  openPopupForSpan(span) {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
    const cm = view ? (
      /** @type {any} */
      view.editor.cm
    ) : null;
    let coords = { x: 40, y: 120 };
    if (cm && span.from >= 0) {
      const cmCoords = (
        /** @type {{ left: number, bottom: number } | undefined} */
        cm.coordsAtPos(span.from)
      );
      if (cmCoords) coords = { x: cmCoords.left, y: cmCoords.bottom };
    }
    this.popup.show(span, coords, this.app, {
      onDelete: (id) => {
        const mdView = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
        if (mdView?.file) this.deleteAnnotation(id, mdView.file);
      },
      onReply: (_id) => {
        const mdView = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
        if (mdView?.file) this.openReply(mdView.file, span);
      }
    });
  }
  /**
   * Compose a threaded reply to an existing annotation (§11.4 `reply_to`).
   * The reply inherits the parent's anchor so it renders in context.
   *
   * @param {TFile} file
   * @param {import('./decorations.js').AnnotationSpan} parent
   */
  openReply(file, parent) {
    new AnnotationComposer(
      this.app,
      {
        anchorRaw: parent.record.anchor ?? "",
        workUri: workUriFor(this.settings.author, file.basename),
        docTitle: file.basename,
        docHash: parent.record.doc_hash,
        offset: parent.record.offset,
        prefix: parent.record.prefix,
        suffix: parent.record.suffix,
        section: parent.record.section,
        defaultScope: this.settings.scope,
        author: this.settings.author,
        replyTo: parent.id
      },
      async ({ record }) => {
        await this.writeAnnotation(file, record);
      }
    ).open();
  }
  /**
   * Flyleaf data (§11.8): whole-document unanchored notes, section
   * annotation counts, and inbound `target2` markers from other works'
   * sidecars (bounded scan of the sidecar trees).
   *
   * @param {TFile} file
   */
  async computeFlyleaf(file) {
    const { spans } = await this.computeSpansForFile(file);
    const workUri = workUriFor(this.settings.author, file.basename);
    const flyleafNotes = spans.filter((span) => !span.record.anchor);
    const sectionCounts = /* @__PURE__ */ new Map();
    for (const span of spans) {
      if (!span.record.section) continue;
      sectionCounts.set(
        span.record.section,
        (sectionCounts.get(span.record.section) ?? 0) + 1
      );
    }
    const inbound = [];
    const sidecars = this.app.vault.getMarkdownFiles().filter(
      (candidate) => candidate.path.startsWith(`${this.settings.annotationsDir}/`)
    );
    for (const sidecar of sidecars) {
      if (sidecar.path === sidecarPathFor(this.settings.annotationsDir, file.path)) {
        continue;
      }
      let text = "";
      try {
        text = await this.app.vault.adapter.read(sidecar.path);
      } catch {
        continue;
      }
      const { records } = parseRecfile(text);
      for (const rec of records.slice(1)) {
        if (!rec.target2) continue;
        const target = parseTarget2(rec.target2);
        if (target.work === workUri) {
          inbound.push({
            sidecar: sidecar.path,
            anchor: target.anchor,
            record: rec
          });
        }
      }
    }
    return {
      workUri,
      flyleafNotes,
      inbound,
      sections: Array.from(sectionCounts)
    };
  }
  openIndex() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_ANNOTATIONS);
    const leaf = existing[0] ?? this.app.workspace.getRightLeaf(false);
    if (leaf) {
      leaf.setViewState({ type: VIEW_TYPE_ANNOTATIONS, active: true });
      this.app.workspace.revealLeaf(leaf);
    }
  }
};
function debounceRef(fn, ms) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}
function findLastIndexBefore(offsets, byteEnd) {
  for (let i = offsets.length - 2; i >= 0; i--) {
    if (offsets[i] < byteEnd) return i;
  }
  return -1;
}
function deriveSection(docText, charIndex) {
  const before = docText.slice(0, charIndex).split("\n");
  for (let i = before.length - 1; i >= 0; i--) {
    const match = before[i].match(/^#{1,6} (.+)$/);
    if (match) return match[1].trim();
  }
  return "";
}
var VolvelleSettingTab = class extends import_obsidian5.PluginSettingTab {
  /**
   * @param {import('obsidian').App} app
   * @param {VolvelleAnnotations} plugin
   */
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new import_obsidian5.Setting(containerEl).setName("Author handle").setDesc("Stored on new annotations; drives the work URI.").addText(
      (t) => t.setValue(this.plugin.settings.author).onChange(async (v) => {
        this.plugin.settings.author = v;
        await this.plugin.saveData(this.plugin.settings);
      })
    );
    new import_obsidian5.Setting(containerEl).setName("Annotations directory").setDesc("User layer sidecars (§11.1).").addText(
      (t) => t.setValue(this.plugin.settings.annotationsDir).onChange(async (v) => {
        this.plugin.settings.annotationsDir = v;
        await this.plugin.saveData(this.plugin.settings);
      })
    );
    new import_obsidian5.Setting(containerEl).setName("Margin directory").setDesc("Agent marginalia layer (§11.1).").addText(
      (t) => t.setValue(this.plugin.settings.marginDir).onChange(async (v) => {
        this.plugin.settings.marginDir = v;
        await this.plugin.saveData(this.plugin.settings);
      })
    );
    new import_obsidian5.Setting(containerEl).setName("Default scope tag").addText(
      (t) => t.setValue(this.plugin.settings.scope).onChange(async (v) => {
        this.plugin.settings.scope = v;
        await this.plugin.saveData(this.plugin.settings);
      })
    );
  }
};
