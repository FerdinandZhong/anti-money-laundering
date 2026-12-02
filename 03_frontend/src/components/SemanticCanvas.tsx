/* Semantic canvas: a React Flow port of the Helios / Semantic Hub canvas design used by
   unstructured-data-ai-ready-v2 (typed glyph cards, layered columns, dashed curated links,
   path highlight). No minimap: the stages are small enough for zoom controls and fit-to-view. Read-only: nodes cannot be dragged into a new meaning.
   The same file is used by the AML and Vehicle NPI frontends; keep it app-agnostic. */
import { memo, useMemo } from 'react'
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './SemanticCanvas.css'

export type CanvasKind = 'dataset' | 'metric' | 'concept' | 'value' | 'index' | 'evidence' | 'computed' | 'external'
export type LinkKind = 'join' | 'relation' | 'binding' | 'computes' | 'retrieval' | 'curated'

export interface CanvasNode {
  id: string
  kind: CanvasKind
  label: string
  sub?: string        // source table, datatype or other one-line context
  badge?: string      // short count such as "6 fields"
  lane?: number       // optional fixed column; otherwise layered from the links
  band?: number       // 0 = main band (default); 1 = secondary band drawn below, e.g. metrics
  anchor?: string     // band-1 node: sit in the same column as this node
}
export interface CanvasLink { id: string; source: string; target: string; kind: LinkKind; label?: string }

const KIND_STYLE: Record<CanvasKind, { glyph: string; color: string; name: string }> = {
  dataset: { glyph: 'T', color: '#0891b2', name: 'Dataset' },
  metric: { glyph: 'Σ', color: '#b45309', name: 'Metric' },
  concept: { glyph: 'C', color: '#6750e8', name: 'Concept' },
  value: { glyph: 'V', color: '#64748b', name: 'Value' },
  index: { glyph: 'L', color: '#0d9488', name: 'Index' },
  evidence: { glyph: 'E', color: '#16a34a', name: 'Evidence' },
  computed: { glyph: 'f', color: '#db2777', name: 'Computed' },
  external: { glyph: 'X', color: '#ea580c', name: 'External' },
}
const LINK_STYLE: Record<LinkKind, { name: string; dash?: string }> = {
  join: { name: 'Declared join' },
  relation: { name: 'Ontology relationship' },
  binding: { name: 'Mapped to field', dash: '2 4' },
  computes: { name: 'Metric reads', dash: '6 4' },
  retrieval: { name: 'Retrieval path', dash: '6 4' },
  curated: { name: 'Curated reference', dash: '6 4' },
}

const STEP_X = 236, STEP_Y = 96, STEP_Y_TB = 118

/** Longest-path layering (sources left) of the main band, barycentre ordering inside each column,
    then a secondary band below: each band-1 node sits under its anchor's column (or right of its inputs).
    Pure and deterministic. */
function layout(nodes: CanvasNode[], links: CanvasLink[], vertical = false): Record<string, { x: number; y: number }> {
  const main = nodes.filter(n => !n.band), extra = nodes.filter(n => n.band)
  const mainIds = new Set(main.map(n => n.id)), ids = new Set(nodes.map(n => n.id))
  const valid = links.filter(l => ids.has(l.source) && ids.has(l.target) && l.source !== l.target)
  const lane: Record<string, number> = {}
  const visiting = new Set<string>()
  const depth = (id: string): number => {
    if (lane[id] !== undefined) return lane[id]
    const fixed = nodes.find(n => n.id === id)?.lane
    if (fixed !== undefined) return (lane[id] = fixed)
    if (visiting.has(id)) return 0  // cycle guard
    visiting.add(id)
    const parents = valid.filter(l => l.target === id && mainIds.has(l.source)).map(l => l.source)
    const value = parents.length ? Math.max(...parents.map(depth)) + 1 : 0
    visiting.delete(id)
    return (lane[id] = value)
  }
  main.forEach(n => depth(n.id))
  // Band 1: under the anchor, else one column right of the latest input, resolved in declaration order.
  extra.forEach(n => {
    if (n.anchor && lane[n.anchor] !== undefined) { lane[n.id] = lane[n.anchor]; return }
    const inputs = valid.filter(l => l.target === n.id && lane[l.source] !== undefined).map(l => lane[l.source])
    lane[n.id] = inputs.length ? Math.max(...inputs) + 1 : 0
  })
  const row: Record<string, number> = {}
  const pos: Record<string, { x: number; y: number }> = {}
  // LR: layers are columns, order runs down. TB: layers are rows, order runs across.
  const at = (layer: number, index: number, offset: number) => vertical
    ? { x: offset + index * STEP_X, y: layer * STEP_Y_TB }
    : { x: layer * STEP_X, y: offset + index * STEP_Y }
  const place = (list: CanvasNode[], top: number) => {
    const columns = new Map<number, CanvasNode[]>()
    list.forEach(n => columns.set(lane[n.id], [...(columns.get(lane[n.id]) || []), n]))
    let rows = 0
    ;[...columns.keys()].sort((a, b) => a - b).forEach(col => {
      const ordered = columns.get(col)!.map((n, index) => {
        const near = valid.flatMap(l => l.source === n.id ? [l.target] : l.target === n.id ? [l.source] : [])
          .map(id => row[id]).filter(Number.isFinite)
        return { n, b: near.length ? near.reduce((a, c) => a + c, 0) / near.length : index }
      }).sort((a, b) => a.b - b.b)
      ordered.forEach(({ n }, index) => { row[n.id] = index; pos[n.id] = at(col, index, top) })
      rows = Math.max(rows, ordered.length)
    })
    return rows
  }
  const mainRows = place(main, 0)
  if (extra.length) place(extra, vertical ? mainRows * STEP_X + 40 : mainRows * STEP_Y + 48)
  return pos
}

type CardData = CanvasNode & { selected: boolean; dimmed: boolean; onPath: boolean; vertical: boolean } & Record<string, unknown>

const Card = memo(function Card({ data }: NodeProps<Node<CardData>>) {
  const style = KIND_STYLE[data.kind]
  return <div className={`sc-card${data.selected ? ' is-selected' : ''}${data.dimmed ? ' is-dimmed' : ''}${data.onPath ? ' on-path' : ''}`}
    style={{ ['--sc-kind' as string]: style.color }} title={data.sub ? `${data.label}\n${data.sub}` : data.label}>
    <Handle type="target" position={data.vertical ? Position.Top : Position.Left} className="sc-handle" />
    <span className="sc-glyph" aria-hidden="true">{style.glyph}</span>
    <span className="sc-text">
      <span className="sc-kind">{style.name}{data.badge ? ` · ${data.badge}` : ''}</span>
      <strong>{data.label}</strong>
      {data.sub && <span className="sc-sub">{data.sub}</span>}
    </span>
    <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} className="sc-handle" />
  </div>
})
const nodeTypes = { card: Card }

export function SemanticCanvas({ nodes, links, selected, onSelect, path, ariaLabel, height = 480, direction = 'LR' }: {
  nodes: CanvasNode[]
  links: CanvasLink[]
  selected: string
  onSelect: (id: string) => void
  path?: { nodes: Set<string>; links: Set<string> }   // highlighted traversal, e.g. an intent's concepts
  ariaLabel: string
  height?: number
  direction?: 'LR' | 'TB'   // TB suits narrow panels
}) {
  const vertical = direction === 'TB'
  const positions = useMemo(() => layout(nodes, links, vertical), [nodes, links, vertical])
  const hasPath = Boolean(path && path.nodes.size)
  const flowNodes: Node<CardData>[] = nodes.map(n => ({
    id: n.id, type: 'card', position: positions[n.id] || { x: 0, y: 0 }, draggable: false,
    data: { ...n, vertical, selected: n.id === selected, onPath: Boolean(path?.nodes.has(n.id)),
      dimmed: hasPath && !path!.nodes.has(n.id) && n.id !== selected },
    ariaLabel: `${KIND_STYLE[n.kind].name} ${n.label}`,
  }))
  const flowEdges: Edge[] = links.filter(l => positions[l.source] && positions[l.target]).map(l => {
    const touches = l.source === selected || l.target === selected
    const onPath = Boolean(path?.links.has(l.id))
    const strong = touches || onPath
    const color = onPath ? '#ea580c' : touches ? 'var(--sc-accent)' : '#b9b3c9'
    return {
      // With a highlighted path, label only the path; otherwise label the selected node's links.
      id: l.id, source: l.source, target: l.target, type: 'default', label: (hasPath ? onPath : touches) ? l.label : undefined,
      animated: onPath, className: `sc-edge sc-edge-${l.kind}${hasPath && !onPath && !touches ? ' is-dimmed' : ''}`,
      style: { stroke: color, strokeWidth: strong ? 2.4 : 1.4, strokeDasharray: LINK_STYLE[l.kind].dash },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
      labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 4,
      labelStyle: { fontSize: 11, fontWeight: 600, fill: '#2a2440' },
      labelBgStyle: { fill: '#ffffff', fillOpacity: 0.92 },
    }
  })
  const kinds = [...new Set(nodes.map(n => n.kind))]
  const linkKinds = [...new Set(links.map(l => l.kind))]
  return <div className="sc-root">
    <div className="sc-stage" style={{ height }} aria-label={ariaLabel} role="group">
      {/* Remount when the node set changes (lens switch) so fitView frames the new graph. */}
      <ReactFlow key={nodes.map(n => n.id).join('|')} nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.08 }}
        minZoom={0.35} maxZoom={1.6} nodesDraggable={false} nodesConnectable={false} elementsSelectable
        onNodeClick={(_, node) => onSelect(node.id)} proOptions={{ hideAttribution: true }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#d9d8e1" />
        <Controls showInteractive={false} position="bottom-left" />
</ReactFlow>
    </div>
    <div className="sc-legend" aria-label="Legend">
      {kinds.map(kind => <span key={kind} className="sc-legend-item"><span className="sc-legend-glyph" style={{ background: KIND_STYLE[kind].color }}>{KIND_STYLE[kind].glyph}</span>{KIND_STYLE[kind].name}</span>)}
      {linkKinds.map(kind => <span key={kind} className="sc-legend-item"><svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke="#6b6584" strokeWidth="2" strokeDasharray={LINK_STYLE[kind].dash} /></svg>{LINK_STYLE[kind].name}</span>)}
      {hasPath && <span className="sc-legend-item"><svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke="#ea580c" strokeWidth="2.4" /></svg>Selected path</span>}
    </div>
    {/* Keyboard and screen-reader access to the same selection as the canvas. */}
    <div className="sc-list" role="listbox" aria-label={`${ariaLabel}: items`}>
      {nodes.map(n => <button key={n.id} type="button" role="option" aria-selected={n.id === selected}
        className={n.id === selected ? 'is-selected' : ''} onClick={() => onSelect(n.id)}>
        <span className="sc-legend-glyph" style={{ background: KIND_STYLE[n.kind].color }}>{KIND_STYLE[n.kind].glyph}</span>{n.label}
      </button>)}
    </div>
  </div>
}
