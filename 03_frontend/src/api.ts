import axios from 'axios'

export const api = axios.create({ baseURL: '/api' })

export interface Alert {
  alert_id: string
  case_id?: string
  customer_id: string
  customer_name?: string | null
  risk_score: number
  risk_band: string
  status: string
  created_at: string
  scoring_run_at?: string | null
}

export interface AlertsResponse {
  alerts: Alert[]
  total: number
  open_count: number
}

export interface NetworkNode { id: string; type: string; is_root?: boolean; country?: string; label?: string }
export interface NetworkEdge {
  source: string; target: string; relation: 'shared_device' | 'fund_flow'
  amount?: number; count?: number
}
export interface NetworkGraph { nodes: NetworkNode[]; edges: NetworkEdge[]; hidden_flow_count?: number }

export interface CaseDetail {
  case_id: string
  alert_id: string
  customer_id: string
  customer_name: string
  customer_kyc_rating: string
  customer_industry?: string | null
  beneficial_owner?: string | null
  kyc_last_updated?: string | null
  kyc_documents?: KycDocument[]
  account_id?: string | null
  risk_score: number
  risk_band: string
  triggered_rules: string[]
  reason_codes?: string[]
  top_features?: Record<string, unknown>
  score_breakdown?: ScoreBreakdown | null
  model_version?: string
  account_age_days: number
  expected_monthly_turnover: number
  observed_outflow_30d: number | null
  observed_vs_expected_pct?: number | null
  pattern_start_at?: string | null
  latest_contributing_at?: string | null
  window_start_at?: string | null
  data_cutoff_at?: string | null
  scoring_run_at?: string | null
  alert_created_at?: string | null
  sla_deadline?: string | null
  transactions: Transaction[]
  network?: NetworkGraph
  analysis?: string | null
  analyzed_at?: string | null
  disposition?: string | null
}

export interface KycDocument { name: string; source: string; content: string }

export interface KnowledgeDocument {
  document_id: string; version_id: string; title: string; source: string;
  language: string; received_at: string; provenance: string; sha256: string;
  illustrative: boolean; page_count?: number; page?: number; text?: string;
  chunk_id?: string; retrieval_score?: number;
}
export interface KnowledgeLibrary {
  available: boolean; release_id: string | null; documents: KnowledgeDocument[];
  alert_cutoff?: string | null; note?: string;
}
export interface KnowledgeSearch {
  available: boolean; release_id?: string; mode?: string; note?: string;
  as_of?: string; hits: KnowledgeDocument[];
}
export const getKnowledgeLibrary = (alertId: string) =>
  api.get<KnowledgeLibrary>(`/alerts/${encodeURIComponent(alertId)}/knowledge`).then(r => r.data)
export const searchKnowledge = (alertId: string, release: string, query: string) =>
  api.get<KnowledgeSearch>(`/alerts/${encodeURIComponent(alertId)}/knowledge/search`, { params: { q: query, release } }).then(r => r.data)
export const knowledgeAssetUrl = (alertId: string, release: string, version: string, page = 1) =>
  `/api/alerts/${encodeURIComponent(alertId)}/knowledge/assets/${encodeURIComponent(version)}?release=${encodeURIComponent(release)}#page=${page}`

export interface SemanticField { name: string; description: string; label?: string; datatype?: string; role?: string; is_time?: boolean }
export interface SemanticGraph {
  version: string
  model: string
  nodes: { id: string; label: string; source: string; description: string;
    primary_key: string[]; fields: SemanticField[] }[]
  edges: { id: string; source: string; target: string; from_field: string;
    to_field: string; description: string; kind?: string }[]
  metrics: { id: string; description: string; expression?: string; datatype?: string; dataset?: string;
    grain?: string; unit?: string; concept?: string }[]
  ontology: { version: string; name?: string;
    concepts: { id: string; label: string; definition: string; synonyms: string[]; datasets?: string[]; metric?: string | null }[];
    relations: { id: string; source: string; target: string; description: string; multiplicity?: string }[] }
}

export interface SemanticIntent { description: string; concepts: string[]; allowed_conclusions: string[]; limitations: string[] }
export const getSemanticIntents = () =>
  api.get<{ version: string; intents: Record<string, SemanticIntent> }>('/semantic/intents').then(r => r.data)

export const getSemanticGraph = () =>
  api.get<SemanticGraph>('/semantic/graph').then(r => r.data)

export interface SemanticContractSource {
  filename: string
  title: string
  description: string
  content: string
}

export const getSemanticContracts = () =>
  api.get<{ contracts: SemanticContractSource[] }>('/semantic/contracts').then(r => r.data.contracts)

export interface ScoreSignal {
  label: string
  key: string
  weight: number
  value: number
  contribution: number
}

export interface ScoreBreakdown {
  method: string
  account_evidence_score: number | null
  daily_queue_percentile: number
  display_priority_score: number
  base_priority?: number
  rank_contribution?: number
  jitter_contribution?: number
  signals: ScoreSignal[]
}

export interface TxFlag { key: string; label: string; why: string }

export interface Transaction {
  transaction_id?: string
  event_time: string
  direction: string
  amount: number
  channel: string
  counterparty_name: string
  counterparty_country: string
  typology?: string
  is_suspicious: number
  score: number | null
  label?: number | null   // analyst per-tx label: 1 suspicious, 0 clean, null unset
  from_account_id?: string | null
  to_account_id?: string | null
  currency?: string | null
  mcc?: string | null
  reference?: string | null
  flags?: TxFlag[]
}

export interface Stats {
  total_alerts: number
  open_alerts: number
  critical_alerts: number
  total_cases: number
  total_annotations: number
  total_labelled: number
  suspicious_labelled: number
  human_labelled: number
}

export interface ModelRun {
  run_id: string
  model_version: string
  status: string
  metrics?: string        // JSON string: { pr_auc, recall_top2pct, ... }
  pr_auc?: number         // present only in DEMO fallback rows
  recall_top2pct?: number
  created_at: string
}

export interface Deployment {
  deployment_id: string
  model_version: string
  status: string          // CHAMPION | CANARY | SHADOW | RETIRED
  traffic_pct?: number
  deployed_at?: string
}

export interface DriftResult {
  features: { feature: string; psi: number }[]
  computed_at: string
}

export interface EnvironmentHealth {
  source_backend: 'impala' | 'csv'
  source_ok: boolean
  active_model: { alias: string; reachable: boolean; message: string }
  champion_artifact_present: boolean
}

export type AlertSort = 'risk_score' | 'newest' | 'oldest'

export type AlertStatus = 'OPEN' | 'PROPOSED' | 'PENDING' | 'CLOSED'

export const getEnvironmentHealth = () =>
  api.get<EnvironmentHealth>('/health/environment').then(r => r.data)

export const getAlerts = (status: string = 'OPEN', limit = 50, sort: AlertSort = 'risk_score') =>
  api.get<AlertsResponse>('/alerts', { params: { status, limit, sort } }).then(r => r.data)

export const getAlertCounts = () =>
  api.get<{ counts: Record<AlertStatus, number> }>('/alerts/counts').then(r => r.data.counts)

export const getAlertDetail = (alertId: string) =>
  api.get<CaseDetail>(`/alerts/${alertId}/detail`).then(r => r.data)

export const getStats = () =>
  api.get<Stats>('/stats').then(r => r.data)

export const investigateCase = (caseId: string) =>
  fetch(`/api/cases/${caseId}/investigate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stream: true }),
  })

export const disposeCase = (caseId: string, body: { disposition: string; notes: string; adjudicator: string }) =>
  api.post(`/cases/${caseId}/dispose`, body).then(r => r.data)

export const setTransactionLabels = (
  caseId: string,
  labels: { transaction_id: string; label: number | null }[],
  labeledBy = '',
) => api.post(`/cases/${caseId}/transaction-labels`, { labels, labeled_by: labeledBy }).then(r => r.data)

export const getModelRuns = () =>
  api.get<{ runs: ModelRun[] }>('/model/runs').then(r => r.data.runs)

export const getDeployments = () =>
  api.get<{ deployments: Deployment[] }>('/model/deployments').then(r => r.data.deployments)

export const getDrift = () =>
  api.get<DriftResult>('/model/drift').then(r => r.data)

export interface ScoreBin { bucket: string; count: number }
export interface AlertBand { band: string; count: number }

export const getScoreHistogram = () =>
  api.get<{ bins: ScoreBin[] }>('/model/score-histogram').then(r => r.data.bins)

export const getAlertBands = () =>
  api.get<{ bands: AlertBand[] }>('/model/alert-bands').then(r => r.data.bands)

export const triggerRetrain = () =>
  api.post('/model/retrain').then(r => r.data)

// Retraining pipeline as an SSE stream (create-job → run → canary → promote).
export const retrainStream = () =>
  fetch('/api/model/retrain/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })

/** Read a `data: {json}\n\n` SSE response and invoke onEvent per parsed event.
 *  Buffers across chunk boundaries so split lines don't drop events. */
export async function streamSSE(
  res: Response,
  onEvent: (e: Record<string, unknown>) => void,
) {
  if (!res.body) return
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''          // keep the trailing partial line
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const raw = line.slice(6).trim()
      if (!raw || raw === '[DONE]') continue
      try { onEvent(JSON.parse(raw)) } catch { /* ignore malformed frame */ }
    }
  }
}

export interface CaiiEndpoint {
  name: string
  base_url: string
  model: string
}

export const getCaiiEndpoints = () =>
  api.get<{ endpoints: CaiiEndpoint[] }>('/config/llm/caii-endpoints').then(r => r.data.endpoints)

export const setLlmProvider = (body: { provider: string; base_url?: string; model?: string }) =>
  api.post('/config/llm', body).then(r => r.data)

export interface LlmModel {
  id: number
  alias: string
  provider: string
  model_identifier: string
  api_base: string | null
  api_key: string        // masked from the server
  is_active: number
}

export interface RegisterModelBody {
  alias: string
  provider: string
  model_identifier: string
  api_base?: string
  api_key?: string
}

export const getLlmModels = () =>
  api.get<{ models: LlmModel[] }>('/config/llm/models').then(r => r.data.models)

export const registerLlmModel = (body: RegisterModelBody) =>
  api.post('/config/llm/models', body).then(r => r.data)

export const activateLlmModel = (id: number) =>
  api.post(`/config/llm/models/${id}/activate`).then(r => r.data)

export const updateLlmModel = (id: number, body: RegisterModelBody) =>
  api.put(`/config/llm/models/${id}`, body).then(r => r.data)

export const testLlmModel = (id: number) =>
  api.post<{ ok: boolean; message: string }>(`/config/llm/models/${id}/test`).then(r => r.data)

// ── MCP tool servers (Tools view) ──────────────────────────────────────────

export interface ToolConfig {
  id: number
  kind: string
  name: string
  transport: string
  url: string
  api_key: string        // masked from the server
  enabled: number
}

export interface ToolConfigBody {
  name: string
  url: string
  api_key?: string
  enabled: boolean
}

export interface ToolTestResult {
  ok: boolean
  tools?: string[]
  count?: number
  message?: string
}

export const getTools = () =>
  api.get<{ tools: ToolConfig[] }>('/config/tools').then(r => r.data.tools)

export const registerTool = (body: ToolConfigBody) =>
  api.post('/config/tools', body).then(r => r.data)

export const updateTool = (id: number, body: ToolConfigBody) =>
  api.put(`/config/tools/${id}`, body).then(r => r.data)

export const testTool = (id: number) =>
  api.post<ToolTestResult>(`/config/tools/${id}/test`).then(r => r.data)

// ── Embedded Cloudera MCP servers ──────────────────────────────────────────

export interface EmbeddedServer {
  name: string
  enabled: boolean
  configured: boolean
  params: Record<string, string>
  required: string[]
  fields: string[]
}

export const getEmbedded = () =>
  api.get<{ servers: EmbeddedServer[] }>('/config/embedded').then(r => r.data.servers)

export const updateEmbedded = (name: string, body: { params: Record<string, string>; enabled: boolean }) =>
  api.put(`/config/embedded/${name}`, body).then(r => r.data)

export const testEmbedded = (name: string, params: Record<string, string>) =>
  api.post<ToolTestResult>(`/config/embedded/${name}/test`, { params }).then(r => r.data)
