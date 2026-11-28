import { MarkdownRenderer, type App, type Component } from 'obsidian'
import { neutraliseExecutableBlocks } from '../../domain/markdown-safety'

interface CanvasNode {
    id: string
    type: string
    x: number
    y: number
    width: number
    height: number
    color?: string
    text?: string
    file?: string
    subpath?: string
    url?: string
    label?: string
}

interface CanvasEdge {
    id: string
    fromNode: string
    toNode: string
    fromSide?: string
    toSide?: string
    fromEnd?: string
    toEnd?: string
    color?: string
    label?: string
}

interface CanvasDocument {
    nodes: CanvasNode[]
    edges: CanvasEdge[]
}

interface CanvasBounds {
    minX: number
    minY: number
    width: number
    height: number
}

interface Point {
    x: number
    y: number
}

const BOARD_PADDING = 48
const DEFAULT_BOARD_WIDTH = 800
const DEFAULT_BOARD_HEIGHT = 500
const SAFE_HEX_COLOR = /^#[\da-f]{6}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(record: Record<string, unknown>, key: string): string {
    const value = record[key]
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`Canvas ${key} must be a non-empty string.`)
    }
    return value
}

function requiredNumber(record: Record<string, unknown>, key: string): number {
    const value = record[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Canvas ${key} must be a finite number.`)
    }
    return value
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
    const value = record[key]
    if (value === undefined) return undefined
    if (typeof value !== 'string') throw new Error(`Canvas ${key} must be text.`)
    return value
}

function parseNode(value: unknown): CanvasNode {
    if (!isRecord(value)) throw new Error('Canvas nodes must be objects.')
    const type = requiredString(value, 'type')
    const width = requiredNumber(value, 'width')
    const height = requiredNumber(value, 'height')
    if (width <= 0 || height <= 0) throw new Error('Canvas node dimensions must be positive.')
    const text = optionalString(value, 'text')
    const file = optionalString(value, 'file')
    const url = optionalString(value, 'url')
    if (type === 'text' && text === undefined)
        throw new Error('Canvas text nodes must include text.')
    if (type === 'file' && file === undefined)
        throw new Error('Canvas file nodes must include a file path.')
    if (type === 'link' && url === undefined)
        throw new Error('Canvas link nodes must include a URL.')

    return {
        id: requiredString(value, 'id'),
        type,
        x: requiredNumber(value, 'x'),
        y: requiredNumber(value, 'y'),
        width,
        height,
        color: optionalString(value, 'color'),
        text,
        file,
        subpath: optionalString(value, 'subpath'),
        url,
        label: optionalString(value, 'label')
    }
}

function parseEdge(value: unknown): CanvasEdge {
    if (!isRecord(value)) throw new Error('Canvas edges must be objects.')
    return {
        id: requiredString(value, 'id'),
        fromNode: requiredString(value, 'fromNode'),
        toNode: requiredString(value, 'toNode'),
        fromSide: optionalString(value, 'fromSide'),
        toSide: optionalString(value, 'toSide'),
        fromEnd: optionalString(value, 'fromEnd'),
        toEnd: optionalString(value, 'toEnd'),
        color: optionalString(value, 'color'),
        label: optionalString(value, 'label')
    }
}

export function parseCanvasDocument(content: string): CanvasDocument {
    let parsed: unknown
    try {
        parsed = JSON.parse(content)
    } catch (error) {
        throw new Error('Canvas snapshot is not valid JSON.', { cause: error })
    }
    if (!isRecord(parsed)) throw new Error('Canvas snapshot must be a JSON object.')

    const rawNodes = parsed['nodes'] === undefined ? [] : parsed['nodes']
    const rawEdges = parsed['edges'] === undefined ? [] : parsed['edges']
    if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) {
        throw new Error('Canvas nodes and edges must be arrays.')
    }

    return {
        nodes: rawNodes.map(parseNode),
        edges: rawEdges.map(parseEdge)
    }
}

function getBounds(nodes: CanvasNode[]): CanvasBounds {
    if (nodes.length === 0) {
        return {
            minX: 0,
            minY: 0,
            width: DEFAULT_BOARD_WIDTH,
            height: DEFAULT_BOARD_HEIGHT
        }
    }

    const first = nodes[0]
    if (!first)
        return { minX: 0, minY: 0, width: DEFAULT_BOARD_WIDTH, height: DEFAULT_BOARD_HEIGHT }

    let minX = first.x
    let minY = first.y
    let maxX = first.x + first.width
    let maxY = first.y + first.height
    for (const node of nodes.slice(1)) {
        minX = Math.min(minX, node.x)
        minY = Math.min(minY, node.y)
        maxX = Math.max(maxX, node.x + node.width)
        maxY = Math.max(maxY, node.y + node.height)
    }

    return {
        minX,
        minY,
        width: maxX - minX + BOARD_PADDING * 2,
        height: maxY - minY + BOARD_PADDING * 2
    }
}

function getAnchor(node: CanvasNode, side: string | undefined, bounds: CanvasBounds): Point {
    const left = node.x - bounds.minX + BOARD_PADDING
    const top = node.y - bounds.minY + BOARD_PADDING
    switch (side) {
        case 'top':
            return { x: left + node.width / 2, y: top }
        case 'right':
            return { x: left + node.width, y: top + node.height / 2 }
        case 'bottom':
            return { x: left + node.width / 2, y: top + node.height }
        case 'left':
            return { x: left, y: top + node.height / 2 }
        default:
            return { x: left + node.width / 2, y: top + node.height / 2 }
    }
}

function setHexColor(element: HTMLElement, color: string | undefined): void {
    if (color && SAFE_HEX_COLOR.test(color)) {
        element.style.setProperty('--tm-canvas-color', color)
    } else if (color) {
        element.setAttribute('data-canvas-color', color)
    }
}

function renderEdges(board: HTMLElement, document: CanvasDocument, bounds: CanvasBounds): void {
    const nodesById = new Map(document.nodes.map((node) => [node.id, node]))
    for (const edge of document.edges) {
        const from = nodesById.get(edge.fromNode)
        const to = nodesById.get(edge.toNode)
        if (!from || !to) continue

        const start = getAnchor(from, edge.fromSide, bounds)
        const end = getAnchor(to, edge.toSide, bounds)
        const dx = end.x - start.x
        const dy = end.y - start.y
        const line = board.createDiv({
            cls: 'tm-canvas-edge' + (edge.toEnd === 'none' ? '' : ' has-arrow')
        })
        line.style.setProperty('--tm-canvas-edge-x', `${String(start.x)}px`)
        line.style.setProperty('--tm-canvas-edge-y', `${String(start.y)}px`)
        line.style.setProperty('--tm-canvas-edge-length', `${String(Math.hypot(dx, dy))}px`)
        line.style.setProperty('--tm-canvas-edge-angle', `${String(Math.atan2(dy, dx))}rad`)
        setHexColor(line, edge.color)

        if (edge.label) {
            const label = board.createDiv({ cls: 'tm-canvas-edge-label', text: edge.label })
            label.style.setProperty(
                '--tm-canvas-edge-label-x',
                `${String((start.x + end.x) / 2)}px`
            )
            label.style.setProperty(
                '--tm-canvas-edge-label-y',
                `${String((start.y + end.y) / 2)}px`
            )
        }
    }
}

async function renderNodeContent(
    element: HTMLElement,
    node: CanvasNode,
    app: App,
    sourcePath: string,
    component: Component
): Promise<void> {
    switch (node.type) {
        case 'text': {
            const content = element.createDiv({ cls: 'tm-canvas-node-markdown' })
            await MarkdownRenderer.render(
                app,
                neutraliseExecutableBlocks(node.text ?? '').markdown,
                content,
                sourcePath,
                component
            )
            break
        }
        case 'file':
            element.createDiv({
                cls: 'tm-canvas-node-reference',
                text: `${node.file ?? ''}${node.subpath ?? ''}`
            })
            break
        case 'link':
            element.createDiv({ cls: 'tm-canvas-node-reference', text: node.url ?? '' })
            break
        case 'group':
            if (node.label) element.createDiv({ cls: 'tm-canvas-node-label', text: node.label })
            break
        default:
            element.createDiv({ cls: 'tm-canvas-node-reference', text: node.type })
    }
}

export async function renderCanvasPreview(
    parent: HTMLElement,
    content: string,
    app: App,
    sourcePath: string,
    component: Component
): Promise<void> {
    const document = parseCanvasDocument(content)
    const bounds = getBounds(document.nodes)
    const viewport = parent.createDiv({ cls: 'tm-canvas-preview' })
    const board = viewport.createDiv({ cls: 'tm-canvas-board' })
    board.style.setProperty('--tm-canvas-board-width', `${String(bounds.width)}px`)
    board.style.setProperty('--tm-canvas-board-height', `${String(bounds.height)}px`)

    renderEdges(board, document, bounds)

    const renderTasks: Promise<void>[] = []
    for (const [index, node] of document.nodes.entries()) {
        const element = board.createDiv({
            cls: `tm-canvas-node tm-canvas-node-${node.type === 'text' || node.type === 'file' || node.type === 'link' || node.type === 'group' ? node.type : 'other'}`
        })
        element.setAttribute(
            'aria-label',
            node.label ?? node.text ?? node.file ?? node.url ?? node.type
        )
        element.style.setProperty(
            '--tm-canvas-node-left',
            `${String(node.x - bounds.minX + BOARD_PADDING)}px`
        )
        element.style.setProperty(
            '--tm-canvas-node-top',
            `${String(node.y - bounds.minY + BOARD_PADDING)}px`
        )
        element.style.setProperty('--tm-canvas-node-width', `${String(node.width)}px`)
        element.style.setProperty('--tm-canvas-node-height', `${String(node.height)}px`)
        element.style.setProperty('--tm-canvas-node-z', String(index + 1))
        setHexColor(element, node.color)
        renderTasks.push(renderNodeContent(element, node, app, sourcePath, component))
    }
    await Promise.all(renderTasks)
}
