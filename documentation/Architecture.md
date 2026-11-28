# Architecture

## Plugin Structure

Time Machine is a sidebar ItemView plugin that reads snapshots from multiple sources (Obsidian's file-recovery IndexedDB and git commits) and presents them on a unified timeline with diff visualization and selective restore.

## Layers

### Plugin (`plugin.ts`)

- Lifecycle management (onload/onunload)
- Checks file-recovery availability
- Registers view, commands (open view, force snapshot), settings, file-open event

### Services

- **FileRecoveryService**: Reads from `app.internalPlugins.getEnabledPluginById('file-recovery').db` IndexedDB
- **GitService**: Desktop-only git operations via `child_process.execFile`. Checks availability, fetches commit history, retrieves file content at specific commits. All methods static, fail gracefully.
- Git context comes from `rev-parse`: `--show-prefix` addresses blobs for nested vaults;
  `log`/`ls-files` use vault-relative pathspecs from the vault cwd. A bare repo requires a
  valid vault-root `.git` entry and receives command-local `--work-tree`; tracking uses
  `HEAD` rather than an index that may not exist. No Git configuration is changed.
- **SnapshotService**: Orchestrator that fetches from both sources (file-recovery + git), converts to unified `Snapshot` type, and merges chronologically.
- **DiffService**: Wraps `diff` (jsdiff) `structuredPatch` for computing diffs
- **RestoreService**: Full version restore via `vault.modify()` + selective hunk restoration via line manipulation
- **SnapshotCache**: coalesces concurrent snapshot fetches per (path, git settings). Several open views on one note would otherwise each run one `git show` per commit.
- **NoteExportService / createSiblingFile**: writes a historical Markdown version as `.md` or Canvas snapshot as `.canvas` beside the original; history exports remain `.md`. Shared collision-safe creation retries only name collisions.
- **history-export.service.ts**: orchestrates durable export/freeze, capturing the source before fetching history. Freeze requires confirmation and an atomic `vault.process` content/path guard. Unchanged output is not written again.
- **past-view-launcher.ts**: `openPastView` — resolves the root leaf showing the file, splits before it, reuses an existing past view (detected via `leaf.getViewState()`, since deferred leaves expose a `DeferredView`).

### Domain

- **backup.ts**: Sorting, date formatting (date-fns), relative time
- **snapshot.ts**: Factory functions (`fileRecoveryToSnapshot`, `gitCommitToSnapshot`), merge/sort utilities, label formatting
- **snapshot-session.ts**: `SnapshotSession` — the state behind a history view (file, snapshots, selection, diff). Shared by both views. Selection is by snapshot **id**, not index. Every async operation is generation-guarded so a slow git fetch cannot overwrite fresher results.
- **timeline-layout.ts**: pure layout maths for the timeline (proportional positioning, clustering, tier selection, keyboard stepping). No DOM, so it is directly unit-testable.
- **markdown-safety.ts**: `neutraliseExecutableBlocks` — relabels executable fenced blocks to `text` before a historical version reaches `MarkdownRenderer`, so old `dataviewjs`/`dataview` blocks display as source instead of executing.
- **past-view-state.ts**: `PastViewState` and its normaliser for untrusted workspace-layout state.
- **history-export.ts**: deterministic, newest-first Markdown renderer shared by export and freeze; source metadata, bounded diffs/full source, safe variable-length fences, limits and post-stripping dedup.
- **frozen-history.ts**: reserved standalone comment markers, fence-aware scanning, strict ambiguity rejection, byte-preserving source extraction and in-place replacement.

### Types

- **snapshot.intf.ts**: Unified `Snapshot` type with `SnapshotSource` (`'file-recovery' | 'git'`), `FileRecoveryMetadata`, `GitMetadata`
- **backup.intf.ts**: `FileRecoveryBackup` (used internally by FileRecoveryService)
- **diff.intf.ts**: `DiffResult`, `DiffHunk`
- **plugin-settings.intf.ts**: `PluginSettings` with git integration settings

### UI

Two views, one shared core. Both implement `HistoryView` so the plugin routes to them by capability rather than by concrete class.

- **TimeMachineView**: ItemView in the right sidebar. Compact surface; always follows the active file.
- **PastView**: main-area ItemView showing a Markdown note or Canvas file as it was at a chosen version. **Visualize version** shows the selected version; **Show changes** switches to its diff without creating a note. Markdown opens in a native split _before_ the leaf holding the live editor (visually left in LTR); Canvas opens in a separate tab with a read-only diagram preview. Opens as a tab on mobile or in a narrow workspace.
- **Canvas preview**: theme-aware, scrollable board with positioned nodes and SVG Bézier connectors; arrowheads follow the stored ends and labels sit on the curve. Missing sides are inferred from node positions. Empty snapshots show an explicit message, never the current Canvas in place of historical data.
- **TimelineBarComponent**: the version rail. Equal, fixed-width segments — one per version, never merged — grouped under time buckets, with a single shared segment width computed per render so every bucket draws identically. Scrolls when segments no longer fit and keeps the selection in view. Keyboard: arrows step, PageUp/PageDown by ten, Home/End to the edges. Controlled — it renders the selection it is given and never auto-selects. Replaces the old `TimelineSliderComponent`.
- **DiffViewerComponent**: diff body and per-hunk restore only. The comparison control and full-restore button belong to the owning view's header.
- **renderComparisonModeControl / renderRestoreFullButton**: shared header controls.
- **EmptyState**: Contextual empty messages
- **ConfirmModal** (`components/confirm-modal.ts`): shared confirmation; settles exactly once, so an Escape dismissal resolves as cancel.
- **HistoryExportModal**: per-operation format/limit controls, progress/errors and explicit freeze confirmation. Commands capture the target note and close outstanding dialogs on unload. No new persisted settings.

## Data Flow

1. File-open event → plugin routes to every view whose `followsActiveFile()` is true → `updateForFile(file)`
2. `SnapshotSession` fetches via `SnapshotCache` (coalescing) → `SnapshotService.getSnapshots()` (file-recovery + git if enabled)
3. Filter out snapshots identical to current file content; reconcile the selection (same id, else nearest surviving timestamp, else newest)
4. User picks a version on the rail → session computes the diff for the selection under the active comparison mode
5. Sidebar renders the diff; the past view renders either the diff or the neutralised markdown of the old version
6. User clicks restore → RestoreService modifies the file via the vault API (same for both sources)

Comparison-mode changes go through `plugin.setComparisonMode`, which saves the setting and broadcasts to every open history view.

## CSS

All classes prefixed with `tm-`. Uses Tailwind v4 utilities (no preflight/reset) for layout + Obsidian CSS variables for theming. All plugin styles isolated in `@layer components`.
