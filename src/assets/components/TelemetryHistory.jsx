import { useEffect, useState } from 'react'

function historyUrl(nodeId, before) {
  const wsUrl = import.meta.env.VITE_WS_URL || `ws://${window.location.hostname}:3000`
  const apiOrigin = import.meta.env.VITE_API_URL ||
    new URL(wsUrl).origin.replace(/^ws/, 'http')
  const url = new URL('/api/telemetry/history', apiOrigin)
  if (nodeId) url.searchParams.set('node_id', nodeId)
  if (before !== null) url.searchParams.set('before', before)
  return url
}

export default function TelemetryHistory() {
  const [nodeInput, setNodeInput] = useState('')
  const [query, setQuery] = useState({ nodeId: '', before: null })
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(historyUrl(query.nodeId, query.before), { signal: controller.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const page = await response.json()
        if (!controller.signal.aborted) setResult({ page })
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: error.message })
      }
    }
    load()
    return () => controller.abort()
  }, [query])

  function requestPage(nodeId, before) {
    setResult(null)
    setQuery({ nodeId, before })
  }

  return (
    <section className="panel history-panel">
      <h3>Saved telemetry</h3>
      <form className="history-controls" onSubmit={(event) => {
        event.preventDefault()
        requestPage(nodeInput.trim(), null)
      }}>
        <input aria-label="Node ID" placeholder="Node ID (optional)" value={nodeInput}
          onChange={(event) => setNodeInput(event.target.value)} />
        <button className="history-clear-button" type="submit">Load latest</button>
        <button className="history-clear-button" type="button"
          disabled={result?.page?.next_before == null}
          onClick={() => requestPage(query.nodeId, result.page.next_before)}>Older frames</button>
      </form>
      {!result && <p role="status">Loading saved telemetry…</p>}
      {result?.error && <p role="alert">Could not load saved telemetry ({result.error}).</p>}
      {result?.page?.data.length === 0 && <p>No saved frames for this filter.</p>}
      {result?.page?.data.length > 0 && (
        <div className="event-table-wrapper">
          <table className="event-table">
            <thead>
              <tr>
                <th>Received</th><th>Node</th><th>Source</th>
                <th>X / Y / Z (g)</th><th>PGA (g)</th><th>STA/LTA</th><th>State</th>
              </tr>
            </thead>
            <tbody>
              {result.page.data.map(({ id, frame }) => (
                <tr key={id}>
                  <td>{new Date(frame.received_at).toLocaleString()}</td>
                  <td>{frame.node_id}</td>
                  <td>{frame.source}</td>
                  <td>{frame.seismic ? [frame.seismic.acc_x_g, frame.seismic.acc_y_g, frame.seismic.acc_z_g].map((value) => value.toFixed(3)).join(' / ') : '—'}</td>
                  <td>{frame.seismic?.pga_g?.toFixed(3) ?? '—'}</td>
                  <td>{frame.seismic?.sta_lta?.toFixed(2) ?? '—'}</td>
                  <td>{frame.status.system_state ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
