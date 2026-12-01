import { expect, test } from 'bun:test'
import { App, Component } from 'obsidian'
import { createRecording, createRecordingEl } from '../../../../test/dom'
import { getCanvasEdgeGeometry, parseCanvasDocument, renderCanvasPreview } from './canvas-preview'

test('parses Canvas nodes and edges for a historical preview', () => {
    const document = parseCanvasDocument(
        JSON.stringify({
            nodes: [
                { id: 'text', type: 'text', x: -10, y: 20, width: 200, height: 100, text: '# Old' },
                {
                    id: 'link',
                    type: 'link',
                    x: 220,
                    y: 20,
                    width: 160,
                    height: 80,
                    url: 'https://example.test'
                }
            ],
            edges: [{ id: 'edge', fromNode: 'text', toNode: 'link', label: 'reference' }]
        })
    )

    expect(document.nodes).toHaveLength(2)
    expect(document.nodes[0]?.text).toBe('# Old')
    expect(document.nodes[1]?.url).toBe('https://example.test')
    expect(document.edges[0]?.fromNode).toBe('text')
    expect(document.edges[0]?.label).toBe('reference')
})

test('rejects invalid Canvas JSON and invalid node dimensions', () => {
    expect(() => parseCanvasDocument('{')).toThrow('not valid JSON')
    expect(() =>
        parseCanvasDocument(
            JSON.stringify({
                nodes: [{ id: 'bad', type: 'text', x: 0, y: 0, width: 0, height: 20, text: 'bad' }]
            })
        )
    ).toThrow('dimensions must be positive')
})

test('curves connectors outward from the specified sides and places labels on the curve', () => {
    const from = { id: 'a', type: 'text', x: 0, y: 0, width: 100, height: 100 }
    const to = { id: 'b', type: 'text', x: 300, y: 200, width: 100, height: 100 }
    const edge = { id: 'edge', fromNode: 'a', toNode: 'b', fromSide: 'bottom', toSide: 'top' }
    const bounds = { minX: 0, minY: 0, width: 496, height: 396 }
    const geometry = getCanvasEdgeGeometry(from, to, edge, bounds)

    expect(geometry.start).toEqual({ x: 98, y: 148 })
    expect(geometry.end).toEqual({ x: 398, y: 248 })
    expect(geometry.control1.x).toBe(geometry.start.x)
    expect(geometry.control1.y).toBeGreaterThan(geometry.start.y)
    expect(geometry.control2.x).toBe(geometry.end.x)
    expect(geometry.control2.y).toBeLessThan(geometry.end.y)
    expect(geometry.midpoint).toEqual({ x: 248, y: 198 })
})

test('infers facing node sides when sides are omitted', () => {
    const from = { id: 'a', type: 'text', x: -200, y: -50, width: 100, height: 100 }
    const to = { id: 'b', type: 'text', x: 100, y: 0, width: 100, height: 100 }
    const edge = { id: 'edge', fromNode: 'a', toNode: 'b' }
    const bounds = { minX: -200, minY: -50, width: 496, height: 246 }
    const geometry = getCanvasEdgeGeometry(from, to, edge, bounds)

    expect(geometry.fromSide).toBe('right')
    expect(geometry.toSide).toBe('left')
    expect(geometry.start).toEqual({ x: 148, y: 98 })
    expect(geometry.end).toEqual({ x: 348, y: 148 })
    expect(geometry.control1.x).toBeGreaterThan(geometry.start.x)
    expect(geometry.control2.x).toBeLessThan(geometry.end.x)
    expect(geometry.midpoint.y).toBe(123)
})

test('renders curved paths and honors arrow ends and edge colors', async () => {
    const rec = createRecording()
    const nodes = [
        { id: 'a', type: 'text', x: 0, y: 0, width: 100, height: 100, text: 'A' },
        { id: 'b', type: 'text', x: 0, y: 200, width: 100, height: 100, text: 'B' }
    ]
    await renderCanvasPreview(
        createRecordingEl(rec),
        JSON.stringify({
            nodes,
            edges: [
                { id: 'one', fromNode: 'a', toNode: 'b', color: '#123456', label: 'label' },
                { id: 'two', fromNode: 'a', toNode: 'b', fromEnd: 'arrow', toEnd: 'none' },
                { id: 'missing', fromNode: 'a', toNode: 'missing' }
            ]
        }),
        new App(),
        'example.canvas',
        new Component()
    )

    expect(rec.classes.filter((cls) => cls === 'tm-canvas-edge-path')).toHaveLength(2)
    expect(rec.classes.filter((cls) => cls === 'tm-canvas-edge-arrow')).toHaveLength(2)
    expect(rec.attrsByClass.get('tm-canvas-edge-path')?.['d']).toContain(' C ')
    expect(rec.stylesByClass.get('tm-canvas-edge')?.['--tm-canvas-color']).toBe('#123456')
    expect(rec.stylesByClass.get('tm-canvas-edge-label')?.['--tm-canvas-edge-label-y']).toBe(
        '198px'
    )
})
