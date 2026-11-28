import { expect, test } from 'bun:test'
import { parseCanvasDocument } from './canvas-preview'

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
