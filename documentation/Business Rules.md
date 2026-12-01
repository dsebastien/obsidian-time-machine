# Business Rules

This document defines the core business rules. These rules MUST be respected in all implementations unless explicitly approved otherwise.

---

## Documentation Guidelines

When a new business rule is mentioned:

1. Add it to this document immediately
2. Use a concise format (single line or brief paragraph)
3. Maintain precision - do not lose important details for brevity
4. Include rationale where it adds clarity

---

## File Recovery Dependency

The plugin requires the File Recovery core plugin to be enabled. If not available, a Notice is shown and the view displays an appropriate empty state. However, if git integration is available, the view proceeds with git-only snapshots instead of blocking.

## Restore Safety

Full version restore requires user confirmation via a modal dialog. Hunk restores apply immediately without confirmation. **Hunk restore is unavailable in `next` comparison mode**: the displayed hunks relate two historical versions, so their line numbers and content are not addressed against the current file. The button is hidden in that mode and `handleRestoreHunk` refuses to run as a second guard. Full version restore stays available in both modes (it writes the selected snapshot wholesale).

## View Behavior

The Time Machine view opens in the right sidebar. It auto-updates when switching files via the `file-open` event, and also follows the text cursor: a debounced `selectionchange`/`active-leaf-change` handler resolves the focused editor's file and switches the view to the note the cursor is in. **Cursor-following resolves ONLY `workspace.activeEditor.file` — never `getActiveFile()`**: notes rendered in a continuous-scroll pane are never "opened" in a leaf, so `getActiveFile()` reports the most recently opened file, which in a split is the other pane's note; falling back to it made interacting with the Time Machine pane switch the view to the wrong note (issue #7). The `getActiveFile()` fallback is allowed only for the initial file when the view first opens. This supports continuous-scroll plugins (e.g. Daily Notes Editor) that render multiple notes in one leaf where `file-open` does not fire. Cursor-following never clears the view when no file resolves (focus moved to the sidebar/the view itself), and is suppressed entirely while focus is inside the Time Machine view (e.g. dragging its slider) so interacting with the pane never switches the displayed file. It refreshes when the current file is modified (debounced at 1 second). Snapshots are periodically re-fetched from IndexedDB at the file-recovery `intervalMinutes` rate (only when views are open). Users open it manually via the "Open view" command.

## Snapshot Ordering

Snapshots are always sorted descending by timestamp (newest first), regardless of source.

## Compare Mode

Users select snapshots via a timeline slider. Two comparison modes decide which newer version the selected snapshot is diffed against, toggled in the diff toolbar and persisted to settings (`diffComparisonMode`):

- **`current` (default)**: selected snapshot → live file content. Shows the cumulative drift from that point to now.
- **`next`**: selected snapshot → the chronologically next (newer) snapshot, per the _filtered_ `snapshots` array so indices stay aligned with the slider. The newest snapshot's "next" is the current file content, so both modes agree at the newest position and there is no missing-"next" edge case.

## Diff Rendering

Diffs are line-based (unified hunks, 3 lines of context) so per-hunk restore stays line-addressable, but each modified line additionally shows **word-level** inline highlighting (via `diffWordsWithSpace`): only the changed words are tinted, not the whole line. Line endings are normalized (CRLF→LF) before diffing so a line-ending mismatch between a snapshot and the current file does not report every line as changed. The diff library's `\ No newline at end of file` marker is stripped from rendered output.

## Version Rail

The rail maps left=newest, right=oldest, and is hidden when only one version exists (the version details and diff still show).

**Every version gets its own segment — none are merged.** An earlier design positioned segments proportionally to their timestamp and merged ones that fell within a few pixels of each other. Real history is exponentially distributed, so that collapsed a burst of recent saves into a single unclickable tick while leaving most of the track empty. Segments are therefore equal, fixed-width marks; temporal context comes from grouping them under time buckets instead of from position.

All segments on a rail share **one width**, computed per render from the available space and clamped between 14px and 40px. Each bucket is its own flex context, so letting segments flex made a bucket holding one version draw a fatter mark than a bucket holding twenty, and a two-version history drew two enormous slabs.

The rail **scrolls** when segments no longer fit, and reveals the selected version when it falls outside the visible range. Sizing and revealing are measured synchronously and retried on a timer — never `requestAnimationFrame`, which does not run while the window is not painting, so a view rendered in a background tab would never be sized at all.

The track has a **fixed height**. Segments grow on hover and when selected; a track sized to its content would resize its group and shift the bucket label above it on every hover.

Buckets are rolling windows named honestly — Today, Yesterday, Last 7 days, Last 30 days — then one group per calendar year. "This week" was false for a version six days old in the previous calendar week, and a single "Older" bucket swallowed everything from one month to ten years.

Position is counted **from the left**, matching the rail: the newest version is "1 of 10". The `role="slider"` value follows the same visual order, so ArrowRight increases it and Home/End map to the newest and oldest.

Source is encoded by colour **and** shape: git segments carry a cap along their top edge. Colour alone fails in greyscale, for colour-blind users, and in forced-colours modes. Opacity is never used as an encoding.

## Snapshot Filtering

Snapshots identical to the current file content are filtered out at render time. If all snapshots are filtered out, the "no snapshots" empty state is shown. Filtering is re-evaluated each time the view updates for a file, including on file modification.

## Snapshot Deduplication

When multiple snapshots (across any source) have identical content, only the most recent one is kept. Deduplication runs after merging and sorting, so the newest snapshot per unique content always wins.

## Git Integration

Git integration is desktop-only; it degrades gracefully on mobile with zero overhead. The plugin never creates commits or modifies the git repository (read-only). Restore from a git snapshot uses `vault.modify()`, identical to file-recovery restore. Git and file-recovery snapshots are merged chronologically on the same timeline. `gitMaxCommits` limits commits fetched per file (default 50). Files not tracked by git produce no git snapshots (no error). The view is not blocked when file-recovery is disabled if git snapshots are available. The settings tab shows a live git availability status (mobile / git not detected / repository detected) so users can tell why no git snapshots appear even when the toggle is on.

## Past View

The past view (`time-machine-past-view`) shows a Markdown note or Canvas file as it was at a chosen version, read-only. Markdown files open via `createLeafBySplit(editorLeaf, 'vertical', true)`, which inserts the past view **before** the leaf showing the file — visually left in standard LTR layouts. Canvas history opens in a separate tab and renders the selected snapshot as a read-only diagram, including node layout, text, file/link references, groups and connectors. `createLeafBySplit` documents neither geometry nor sizing, so this is observed behaviour, not contract: RTL and stacked-tab layouts may place it differently, and a restored layout keeps its saved pane sizes rather than 50/50. On mobile, or when the workspace is narrower than 700px, Markdown history opens as a tab instead — the full-width past view.

**The live file is never written to for display purposes.** Swapping the real editor's content to show an old version would dirty the file, fire `modify`, and pollute file-recovery with versions the user never typed.

A past view **follows the active note by default**, like the sidebar panel; a header toggle binds it to one note instead. Binding by default left the pane showing a stale note the moment the user moved on, and required noticing a small toggle to fix.

The leaf is **not pinned**. `PastView.navigation = false` already stops Obsidian recycling the leaf to open a file, which is the only thing pinning was buying; the pin marker on the tab merely invited the user to remove that protection. A pin left over in a saved workspace is cleared when the view opens. "Bound" is deliberately not called "pinned" for the same reason — `ViewState.pinned` means something else.

Only one past view per file: `openPastView` reveals an existing one instead of opening a second. Existing views are detected via `leaf.getViewState()`, not `leaf.view`, because a deferred leaf exposes a `DeferredView` placeholder until activated.

With no snapshots, the timeline, diff toggle, comparison control and actions do not render at all — only the empty state. A restored view whose file was deleted or renamed shows an empty state rather than crashing.

## Rendering Historical Versions

`MarkdownRenderer.render` runs every registered markdown post-processor, so rendering a historical version would execute any `dataviewjs` (arbitrary JavaScript) and Dataview queries in it — against the vault as it is today, including blocks the user has since deleted from the note. There is no safe mode on the API, and sanitising the rendered DOM afterwards is useless because execution has already happened.

Executable fenced blocks are therefore **neutralised before rendering**: `neutraliseExecutableBlocks` relabels them to `text` so they display as source, and raw `<script>` tags are escaped. The view shows how many blocks it defused rather than doing it silently. `pastViewExecuteBlocks` (default `false`) opts back into full execution.

The rendered output is historical _source_ rendered against the _current_ vault: embeds, links, Dataview results and metadata all resolve to the vault as it is now, not as it was.

## Selection Identity

Snapshot selection is tracked by snapshot **id**, never by index — indices shift as snapshots arrive, are deduplicated, or are filtered against the current content. The snapshot's timestamp is persisted alongside the id so that when the selected snapshot disappears (dedup, filtering, or a restart), the selection falls back to the nearest surviving snapshot in time. On a tie the newer snapshot wins.

## Async Result Ordering

Every asynchronous operation in `SnapshotSession` captures a monotonic generation on entry and discards its results if a newer operation started meanwhile. Snapshot fetching shells out to git once per commit and can take seconds, so without this a slow fetch for one file could land after — and overwrite — a newer fetch for another.

## Snapshot Fetch Coalescing

Concurrent snapshot fetches for the same (path, git settings) share one request via `SnapshotCache`. Each fetch runs one `git show` per commit up to `gitMaxCommits`, so a sidebar view plus a past view on the same note would otherwise double it. Nothing is cached across ticks: snapshots change underneath the plugin, and stale history is worse than a slow fetch.

## Comparison Mode Propagation

`diffComparisonMode` is a single shared setting. All changes go through `plugin.setComparisonMode`, which persists it and notifies every open history view. A view must never write the setting directly, or two open views end up disagreeing about the mode they are both supposedly reading.

## Note Creation

"Open this version as a new note" writes `<basename> (yyyy-MM-dd HH-mm).md` beside a Markdown source; for a Canvas source, it is labeled "Open this version as a new canvas" and writes the snapshot JSON as `<basename> (yyyy-MM-dd HH-mm).canvas`. Both open the created file, and neither prompts. History export creates `<basename> (history).md` after the user chooses export options. `vault.create` rejects when the path exists, so collisions are handled by catching and retrying with a numeric suffix rather than checking existence first — a pre-check races against anything else writing to the vault.

## Durable History

Approved for #10 and #12: two commands operate on the current Markdown note using one deterministic renderer. Export creates a separate note without modifying the source. Freeze inserts or replaces a marked `## Version history` section in the source only after explicit confirmation. Git remains read-only; history viewing never writes notes.

Both commands offer diffs (default) or full versions and an adjustable version limit. Export defaults to all available snapshots within existing Git settings; freeze defaults to the latest 20. Source metadata remains explicit, including the absence of author information in File Recovery snapshots. Snapshots remain newest-first and content-deduplicated. Previously generated sections are excluded before rendering and deduplication, so history cannot recursively embed itself. Malformed or ambiguous markers must fail without writing; changes to the source while preparing/confirming a freeze must not be overwritten.
