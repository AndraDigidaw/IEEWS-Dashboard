import { useState } from 'react'
import { formatEnabled, formatNumber, formatOutputs, formatTime } from '../telemetry'

const STATES = { NORMAL: 'normal', PENDING: 'warning', ALARM: 'critical' }

export function ControllerEventTable({ events, compact = false }) {
  if (!events.length) return <div className="empty-history">No controller transitions recorded.</div>
  return (
    <div className="event-table-wrapper">
      <table className="event-table">
        <thead>
          <tr>
            <th>Received</th><th>State transition</th><th>PGA proxy</th><th>Source</th>
            {!compact && <><th>Controller</th><th>Sequence</th><th>Commanded actuators</th><th>Origin</th></>}
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td>{formatTime(event.timestamp)}</td>
              <td><span className={`event-badge ${STATES[event.state]}`}>{event.from} → {event.state}</span></td>
              <td>{formatNumber(event.pga, 'g')}</td>
              <td>{event.source}</td>
              {!compact && <>
                <td>{event.nodeId}</td>
                <td>{event.sequence ?? 'Unavailable'}</td>
                <td>{formatEnabled(event.enabled)} · {formatOutputs(event.outputs)}</td>
                <td>{event.origin}</td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ControllerHistory({ events, onClear }) {
  const [filter, setFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const filtered = events.filter((event) =>
    (filter === 'ALL' || event.state === filter) &&
    [event.nodeId, event.sequence, event.source, event.origin, event.from, event.state, formatTime(event.timestamp)]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <>
      <div className="welcome">
        <div>
          <h2>Event History</h2>
          <p>Prototype controller state transitions observed in this dashboard session</p>
        </div>
      </div>
      <div className="panel history-panel">
        <div className="panel-header">
          <h3>Controller Records</h3>
          <button className="history-clear-button" type="button" disabled={!events.length}
            onClick={() => { if (window.confirm('Clear this session’s controller history?')) onClear() }}>
            Clear History
          </button>
        </div>
        <div className="history-controls">
          <input type="search" aria-label="Search events" placeholder="Search events…"
            value={search} onChange={(event) => setSearch(event.target.value)} />
          <select aria-label="New controller state" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="ALL">All states</option>
            {Object.keys(STATES).map((state) => <option key={state}>{state}</option>)}
          </select>
        </div>
        <ControllerEventTable events={filtered} />
        <div className="history-footer">Showing {filtered.length} of {events.length} records</div>
      </div>
    </>
  )
}
