import { useEffect, useMemo, useState } from 'react'
import { getKnowledgeLibrary, getSemanticGraph, getSemanticIntents } from '../api'
import type { CaseDetail, KnowledgeLibrary, SemanticGraph as GraphModel, SemanticIntent } from '../api'
import { SemanticCanvas, type CanvasLink, type CanvasNode } from './SemanticCanvas'
import './SemanticGraph.css'

type Lens = 'model' | 'metrics' | 'ontology'
const INDEX = 'lance_kyc'

function accountValue(id: string, detail: CaseDetail) {
  switch (id) {
    case 'customer': case 'kyc_declaration': return `${detail.customer_name} · ${detail.customer_id}`
    case 'account': return detail.account_id || 'No account ID recorded'
    case 'transaction': case 'observed_outbound_flow_30d': return detail.observed_outflow_30d == null
      ? 'No 30-day outflow available in this case view'
      : `30-day recorded outflow: ${detail.observed_outflow_30d.toLocaleString('en-SG')}`
    case 'alert': case 'account_priority_score': return `Review priority: ${(detail.risk_score * 100).toFixed(1)}% (a ranking, not a probability)`
    case 'case': return detail.case_id
    case 'evidence': return 'See the KYC Documents and AI Findings tabs'
    default: return ''
  }
}

/** Project the API graph into canvas nodes and links for one lens. */
function project(model: GraphModel, lens: Lens): { nodes: CanvasNode[]; links: CanvasLink[] } {
  const dataset = (n: GraphModel['nodes'][number], lane?: number): CanvasNode =>
    ({ id: n.id, kind: 'dataset', label: n.label, sub: n.source, badge: `${n.fields.length} fields`, lane })
  if (lens === 'model') {
    return {
      nodes: [...model.nodes.map(n => dataset(n)), { id: INDEX, kind: 'index', label: 'KYC page index', sub: 'LanceDB · PDF / OCR' }],
      links: [
        // Joins point from the referenced (parent) dataset to the referencing one, so parents come first.
        ...model.edges.map(e => ({ id: e.id, source: e.target, target: e.source, kind: 'join' as const, label: e.id.replaceAll('_', ' ') })),
        { id: 'kyc_retrieval', source: 'evidence', target: INDEX, kind: 'retrieval', label: 'cited pages' },
      ],
    }
  }
  if (lens === 'metrics') {
    const read = new Set(model.metrics.map(m => m.dataset).filter(Boolean))
    const ratio = (m: GraphModel['metrics'][number]) => !m.dataset && Boolean(m.expression?.includes('/'))
    return {
      nodes: [
        ...model.nodes.filter(n => read.has(n.id)).map(n => dataset(n, 0)),
        ...model.metrics.map(m => ({ id: `metric:${m.id}`, kind: 'metric' as const, label: m.id.replaceAll('_', ' '), sub: m.expression, lane: ratio(m) ? 2 : 1 })),
      ],
      links: [
        ...model.metrics.filter(m => m.dataset).map(m => ({ id: `reads:${m.id}`, source: m.dataset!, target: `metric:${m.id}`, kind: 'computes' as const, label: m.grain || 'reads' })),
        ...model.metrics.filter(ratio).flatMap(m => m.expression!.split('/').map(part => part.trim())
          .filter(part => model.metrics.some(x => x.id === part))
          .map(part => ({ id: `ratio:${m.id}:${part}`, source: `metric:${part}`, target: `metric:${m.id}`, kind: 'computes' as const, label: 'ratio' }))),
      ],
    }
  }
  const nodes: CanvasNode[] = [
    ...model.ontology.concepts.map(c => ({ id: c.id, kind: (c.metric ? 'computed' : 'concept') as CanvasNode['kind'], label: c.label,
      sub: c.datasets?.length ? `→ ${c.datasets.join(', ')}` : c.metric ? `metric ${c.metric}` : 'computed by the scoring job' })),
  ]
  const links: CanvasLink[] = model.ontology.relations.map(r => ({
    id: `rel:${r.id}:${r.source}`, source: r.source, target: r.target, kind: 'relation' as const,
    label: `${r.id}${r.multiplicity ? ` · ${r.multiplicity.replace('To', ':').toLowerCase()}` : ''}`,
  }))
  return { nodes, links }
}

export function SemanticGraph({ detail }: { detail: CaseDetail }) {
  const [model, setModel] = useState<GraphModel | null>(null)
  const [intents, setIntents] = useState<Record<string, SemanticIntent>>({})
  const [failed, setFailed] = useState(false)
  const [lens, setLens] = useState<Lens>('model')
  const [selected, setSelected] = useState('account')
  const [intent, setIntent] = useState('')
  const [library, setLibrary] = useState<KnowledgeLibrary | null>(null)

  useEffect(() => {
    let active = true
    getSemanticGraph().then(value => { if (active) setModel(value) }).catch(() => { if (active) setFailed(true) })
    getSemanticIntents().then(value => { if (active) setIntents(value.intents) }).catch(() => undefined)
    return () => { active = false }
  }, [])
  useEffect(() => {
    let active = true
    getKnowledgeLibrary(detail.alert_id).then(value => { if (active) setLibrary(value) })
      .catch(() => { if (active) setLibrary({ available: false, release_id: null, documents: [] }) })
    return () => { active = false }
  }, [detail.alert_id])

  const view = useMemo(() => model ? project(model, lens) : { nodes: [], links: [] }, [model, lens])
  const path = useMemo(() => {
    if (!model || !intent || !intents[intent]) return undefined
    const concepts = new Set(intents[intent].concepts)
    if (lens === 'ontology') {
      return { nodes: concepts, links: new Set(view.links.filter(l => concepts.has(l.source) && concepts.has(l.target)).map(l => l.id)) }
    }
    const datasets = new Set(model.ontology.concepts.filter(c => concepts.has(c.id)).flatMap(c => c.datasets || []))
    const metrics = lens === 'metrics' ? model.ontology.concepts.filter(c => concepts.has(c.id) && c.metric).map(c => `metric:${c.metric}`) : []
    const nodes = new Set([...datasets, ...metrics])
    return { nodes, links: new Set(view.links.filter(l => nodes.has(l.source) && nodes.has(l.target)).map(l => l.id)) }
  }, [model, intent, intents, lens, view.links])

  if (failed) return <p role="status">The model graph is unavailable. Account data remains above.</p>
  if (!model) return <p role="status">Loading the model graph…</p>

  const switchLens = (next: Lens) => {
    setLens(next)
    setSelected(next === 'metrics' ? 'metric:observed_outbound_flow_30d' : 'account')
  }
  const cutoff = detail.data_cutoff_at ? new Date(detail.data_cutoff_at).getTime() : null
  const eligibleDocuments = library?.documents.filter(item => cutoff == null || new Date(item.received_at).getTime() <= cutoff).length || 0
  const dataset = model.nodes.find(n => n.id === selected)
  const metric = model.metrics.find(m => `metric:${m.id}` === selected)
  const concept = model.ontology.concepts.find(c => c.id === (dataset ? dataset.id : selected))
  const relations = model.ontology.relations.filter(r => r.source === selected || r.target === selected)
  const joins = model.edges.filter(e => e.source === selected || e.target === selected)

  return <div className="semantic-map">
    <div className="semantic-map-toolbar">
      <div role="group" aria-label="Lens" className="semantic-lens">
        <button type="button" aria-pressed={lens === 'model'} onClick={() => switchLens('model')}>Model &amp; lineage</button>
        <button type="button" aria-pressed={lens === 'metrics'} onClick={() => switchLens('metrics')}>Metrics</button>
        <button type="button" aria-pressed={lens === 'ontology'} onClick={() => switchLens('ontology')}>Ontology</button>
      </div>
      <label className="semantic-intent">Highlight intent
        <select value={intent} onChange={e => setIntent(e.target.value)}>
          <option value="">None</option>
          {Object.entries(intents).map(([id, spec]) => <option key={id} value={id} title={spec.description}>{id.replaceAll('_', ' ')}</option>)}
        </select>
      </label>
      <span className="semantic-version">Ossie {model.version} · {model.model}{model.ontology.name ? ` · ${model.ontology.name}` : ''}</span>
    </div>
    <p className="semantic-map-caption">{lens === 'model'
      ? 'Solid arrows are Ossie-declared joins, from the referenced dataset down to the one that references it. The dashed arrow is the KYC page-retrieval path.'
      : lens === 'metrics' ? 'Each Ossie metric with the dataset it reads and its grain. The ratio divides two declared metrics.'
      : 'Concepts and relationships from the Layer 4 ontology. Each card shows the dataset it is mapped to; pink cards are computed values.'}
      {intent && intents[intent] ? ` Highlighted: concepts the ${intent.replaceAll('_', ' ')} intent may use.` : ''}</p>
    <SemanticCanvas nodes={view.nodes} links={view.links} selected={selected} onSelect={setSelected} path={path}
      ariaLabel={lens === 'model' ? 'Ossie model and data lineage' : 'AML ontology'} direction={lens === 'metrics' ? 'LR' : 'TB'} height={lens === 'metrics' ? 600 : 560} />
    <div className="semantic-map-detail" aria-live="polite">
      {selected === INDEX ? <>
        <div>
          <span className="semantic-map-eyebrow">KYC evidence index</span>
          <h3>PDF, image and text → searchable pages</h3>
          <p>Native PDF text or OCR from scanned pages is split into cited chunks. Original files stay in the same versioned release.</p>
          <p className="semantic-map-current">{!library ? 'Checking indexed documents…' : !library.available
            ? 'KYC index unavailable' : cutoff == null
              ? `${library.documents.length} document versions linked to this customer/account`
              : `${library.documents.length} document versions linked to this customer/account; ${eligibleDocuments} received by the alert cutoff`}</p>
        </div>
        <div>
          <span className="semantic-map-eyebrow">LanceDB structure and function</span>
          <p><strong>documents:</strong> version, scope, receipt time and asset hash.</p>
          <p><strong>chunks:</strong> page, extracted text, OCR evidence and chunk ID.</p>
          <p><strong>Search:</strong> bilingual full-text; vector search when an embedding model is configured.</p>
        </div>
      </> : metric ? <>
        <div>
          <span className="semantic-map-eyebrow">Metric</span>
          <h3>{metric.id}</h3>
          <p>{metric.description}</p>
          <p className="semantic-map-current">{accountValue(metric.concept || '', detail)}</p>
        </div>
        <div>
          <span className="semantic-map-eyebrow">Definition</span>
          <pre className="semantic-map-formula">{metric.expression}</pre>
          <p>Grain: <strong>{metric.grain || '—'}</strong> · Unit: <strong>{metric.unit || '—'}</strong> · Type: <strong>{metric.datatype || '—'}</strong></p>
        </div>
      </> : <>
        <div>
          <span className="semantic-map-eyebrow">{dataset ? 'Dataset' : 'Concept'} · business meaning</span>
          <h3>{concept?.label || dataset?.label || selected}</h3>
          <p>{concept?.definition || dataset?.description || 'No definition supplied in this model.'}</p>
          {accountValue(selected, detail) && <p className="semantic-map-current">This account: {accountValue(selected, detail)}</p>}
          {concept && concept.synonyms.length > 0 && <div className="semantic-map-attributes" aria-label="Synonyms">{concept.synonyms.map(s => <span key={s}>{s}</span>)}</div>}
        </div>
        <div>
          {dataset ? <>
            <span className="semantic-map-eyebrow">Fields · source {dataset.source}</span>
            <table className="semantic-fields"><tbody>{dataset.fields.map(f => <tr key={f.name}>
              <td><code>{f.name}</code>{dataset.primary_key.includes(f.name) ? ' 🔑' : ''}</td><td>{f.datatype}</td><td title={f.description}>{f.role || f.label}</td>
            </tr>)}</tbody></table>
            <ul>{joins.map(edge => <li key={edge.id}><code>{edge.from_field} → {edge.to_field}</code> {edge.description}</li>)}</ul>
          </> : <>
            <span className="semantic-map-eyebrow">Relationships and mapping</span>
            <ul>{relations.map(r => <li key={`${r.id}${r.source}`}><strong>{r.source} {r.id} {r.target}</strong> ({r.multiplicity}) {r.description}</li>)}</ul>
            <p>Mapped to: <strong>{concept?.datasets?.join(', ') || (concept?.metric ? `metric ${concept.metric}` : 'no table (scoring job output)')}</strong></p>
          </>}
        </div>
      </>}
    </div>
  </div>
}
