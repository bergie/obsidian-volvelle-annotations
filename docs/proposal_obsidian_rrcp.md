# Proposed Work Document: Obsidian Reticulum RRCP Sync & Spooler Plugin

## 1. Objective
Implement a local transport and spooling gateway inside Obsidian. This gateway connects to Reticulum. It synchronizes notes and manages deferred web fetches using the RRCP protocol.

## 2. Key Responsibilities
* Establish a Reticulum network connection over WebSockets.
* Run the `@reticulum/rrcp` spool and folder sync engine inside the Obsidian runtime.
* Provide an injectable filesystem adapter that maps RRCP operations to the Obsidian vault.
* Intercept link clicks in Obsidian to look up cached copies or queue fetch requests.

## 3. Detailed Scope

### 3.1 Reticulum Connectivity
* Use the `@reticulum/core` package.
* Connect to a configured Reticulum WebSocket server.
* Register a leaf-node identity for the active Obsidian client.

### 3.2 Injectable Filesystem Adapter
* Implement the async `FS` interface of `@reticulum/rrcp` using the Obsidian `app.vault` API.
* Map filesystem tasks (`mkdir`, `readdir`, `readFile`, `writeFile`, `appendFile`, `stat`, `unlink`, `rename`) to Obsidian's abstract filesystem.
* Ensure all files and directories stay inside the designated working root of the vault.

### 3.3 Folder Synchronization
* Synchronize designated vault folders (e.g. `notes/` and `read-later/`) over Reticulum.
* Use the `file-sync` and `content-sync` profiles of RRCP.
* Reconcile local and remote changes. Resolve conflicts by preserving both versions with conflict names.

### 3.4 Deferred Fetch Pipeline
* Intercept external link click events (e.g., `https://`, `gemini://`, `bon://`).
* Check for local cached copies by reading `var/cache/url.tsv`.
* If a cached copy is missing, write a fetch job message to `spool/out/fetch/` using the `reader/fetch` schema.
* Display standard toast notifications (e.g., "Queued via spool").
* Process completed fetches. Write the retrieved Markdown documents to the `read-later/new/` directory.

---

## 4. Work Items

- [ ] **Phase 1: Setup and Basic Connectivity**
  - [ ] Create the Obsidian plugin scaffolding.
  - [ ] Integrate `@reticulum/core` using an esbuild build script.
  - [ ] Add a settings tab to configure the Reticulum WebSocket server URL and user identity.
  - [ ] Verify websocket connection status and display it in the Obsidian status bar.

- [ ] **Phase 2: Filesystem Adapter and Spooler**
  - [ ] Implement the custom `FS` interface wrapping `app.vault`.
  - [ ] Port and bundle `@reticulum/rrcp` into the plugin.
  - [ ] Initialize the local `spool/` directory structure within the Obsidian vault.
  - [ ] Implement the `rrcp` queue listener to process outbound fetch jobs.

- [ ] **Phase 3: Link Resolution and Interception**
  - [ ] Monitor click events on external links within Obsidian views.
  - [ ] Parse and canonicalize clicked URLs.
  - [ ] Perform binary search queries on `var/cache/url.tsv`.
  - [ ] Create and write `spool/out/fetch/<seq>.msg` files on cache misses.
  - [ ] Trigger non-intrusive notifications inside Obsidian when files finish downloading.

- [ ] **Phase 4: Folder Sync Integration**
  - [ ] Register folder shares for bidirectional sync using the `file-sync` profile.
  - [ ] Test sync operations between Obsidian and a remote boat/shore node over a Reticulum WebSocket bridge.
