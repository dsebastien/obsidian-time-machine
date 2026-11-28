import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { MarkdownRenderer, TFile, type Component, type WorkspaceLeaf } from 'obsidian'
import { createRecording, createRecordingEl } from '../../../test/dom'
import { SnapshotCache } from '../services/snapshot-cache'
import { SnapshotService } from '../services/snapshot.service'
import { DEFAULT_SETTINGS } from '../types/plugin-settings.intf'
import type { TimeMachinePlugin } from '../plugin'
import { PastView } from './past-view'

afterEach(() => {
    mock.restore()
})

test('shows the selected version without creating or changing a note', async () => {
    const rec = createRecording()
    const root = createRecordingEl(rec)
    const create = mock(async () => {})
    const modify = mock(async () => {})
    const file = Object.assign(new TFile(), { path: 'note.md', name: 'note.md' })
    const snapshots = [
        {
            id: 'fr-2',
            path: file.path,
            ts: 2,
            data: 'newer version',
            source: 'file-recovery' as const,
            metadata: { source: 'file-recovery' as const }
        },
        {
            id: 'fr-1',
            path: file.path,
            ts: 1,
            data: 'older version',
            source: 'file-recovery' as const,
            metadata: { source: 'file-recovery' as const }
        }
    ]
    spyOn(SnapshotService, 'getSnapshots').mockResolvedValue(snapshots)
    const render = spyOn(MarkdownRenderer, 'render').mockResolvedValue()
    const plugin = Object.assign({} as TimeMachinePlugin, {
        settings: { ...DEFAULT_SETTINGS },
        snapshotCache: new SnapshotCache()
    })
    const leaf = { getViewState: () => ({}) } as WorkspaceLeaf
    const view = new PastView(leaf, plugin)
    Object.assign(view, {
        leaf,
        containerEl: { children: [null, root] },
        app: {
            vault: { read: mock(() => Promise.resolve('current content')), create, modify },
            workspace: { requestSaveLayout: mock(() => {}) }
        },
        addChild: (child: Component) => child,
        removeChild: (child: Component) => child
    })

    await view.onOpen()
    await view.updateForFile(file)
    rec.clicksByClass.get('tm-past-diff-toggle')?.()
    rec.keysByClass.get('tm-rail')?.({ key: 'End', preventDefault: () => {} })
    rec.clicksByClass.get('tm-past-diff-toggle')?.()

    expect(view.getState()['snapshotId']).toBe('fr-1')
    expect(view.getState()['showDiff']).toBe(false)
    expect(render).toHaveBeenLastCalledWith(
        view.app,
        'older version',
        expect.anything(),
        file.path,
        expect.anything()
    )
    expect(create).not.toHaveBeenCalled()
    expect(modify).not.toHaveBeenCalled()
})

test('renders historical Canvas snapshots as a read-only diagram', async () => {
    const rec = createRecording()
    const root = createRecordingEl(rec)
    const canvasJson = JSON.stringify({
        nodes: [
            {
                id: 'text-node',
                type: 'text',
                x: -100,
                y: 30,
                width: 200,
                height: 100,
                text: 'Canvas heading'
            },
            {
                id: 'file-node',
                type: 'file',
                x: 200,
                y: 40,
                width: 150,
                height: 100,
                file: 'notes/reference.md',
                subpath: '#heading',
                color: '4'
            }
        ],
        edges: [{ id: 'edge', fromNode: 'text-node', toNode: 'file-node', toSide: 'left' }]
    })
    const file = Object.assign(new TFile(), {
        path: 'board.canvas',
        name: 'board.canvas',
        extension: 'canvas'
    })
    spyOn(SnapshotService, 'getSnapshots').mockResolvedValue([
        {
            id: 'fr-1',
            path: file.path,
            ts: 1,
            data: canvasJson,
            source: 'file-recovery',
            metadata: { source: 'file-recovery' }
        }
    ])
    const render = spyOn(MarkdownRenderer, 'render').mockResolvedValue()
    const plugin = Object.assign({} as TimeMachinePlugin, {
        settings: { ...DEFAULT_SETTINGS, pastViewDefaultShowDiff: true },
        snapshotCache: new SnapshotCache()
    })
    const leaf = { getViewState: () => ({}) } as WorkspaceLeaf
    const view = new PastView(leaf, plugin)
    Object.assign(view, {
        state: {
            filePath: null,
            boundToFile: false,
            snapshotId: null,
            snapshotTimestamp: null,
            showDiff: true
        },
        leaf,
        containerEl: { children: [null, root] },
        app: {
            vault: {
                read: mock(() => Promise.resolve('{"nodes":[{"id":"current"}],"edges":[]}')),
                create: mock(async () => {}),
                modify: mock(async () => {})
            },
            workspace: { requestSaveLayout: mock(() => {}) }
        },
        addChild: (child: Component) => child,
        removeChild: (child: Component) => child
    })

    await view.onOpen()
    await view.updateForFile(file)
    rec.clicksByClass.get('tm-past-diff-toggle')?.()

    expect(rec.classes).toContain('tm-canvas-preview')
    expect(rec.classes).toContain('tm-canvas-node tm-canvas-node-text')
    expect(rec.classes).toContain('tm-canvas-node tm-canvas-node-file')
    expect(rec.classes).toContain('tm-canvas-edge-arrow')
    expect(render).toHaveBeenCalledWith(
        view.app,
        'Canvas heading',
        expect.anything(),
        file.path,
        expect.anything()
    )
})

test.each(['', ' \n\t'])(
    'explains an empty Canvas snapshot without substituting the live file',
    async (data) => {
        const rec = createRecording()
        const root = createRecordingEl(rec)
        const file = Object.assign(new TFile(), {
            path: 'board.canvas',
            name: 'board.canvas',
            extension: 'canvas'
        })
        spyOn(SnapshotService, 'getSnapshots').mockResolvedValue([
            {
                id: 'fr-1',
                path: file.path,
                ts: 1,
                data,
                source: 'file-recovery',
                metadata: { source: 'file-recovery' }
            }
        ])
        const plugin = Object.assign({} as TimeMachinePlugin, {
            settings: { ...DEFAULT_SETTINGS },
            snapshotCache: new SnapshotCache()
        })
        const leaf = { getViewState: () => ({}) } as WorkspaceLeaf
        const view = new PastView(leaf, plugin)
        Object.assign(view, {
            leaf,
            containerEl: { children: [null, root] },
            app: {
                vault: { read: mock(() => Promise.resolve('{"nodes":[],"edges":[]}')) },
                workspace: { requestSaveLayout: mock(() => {}) }
            },
            addChild: (child: Component) => child,
            removeChild: (child: Component) => child
        })

        await view.onOpen()
        await view.updateForFile(file)

        expect(rec.texts).toContain(
            'This Canvas snapshot is empty. No diagram is available for this version.'
        )
        expect(rec.classes).not.toContain('tm-canvas-preview')
        expect(rec.classes).not.toContain('tm-past-canvas-source')
    }
)
