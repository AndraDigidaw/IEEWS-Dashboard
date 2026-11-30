import AccelerationChart from './AccelerationChart'
import { CONTROLLER_ID, formatEnabled, formatNumber, formatOutputs, formatTime } from '../telemetry'

const CONTROLLER_STATES = {
  NORMAL: ['normal', '✓', 'Controller reports no active or pending alarm.'],
  PENDING: ['warning', '!', 'Controller is evaluating a pending alarm.'],
  ALARM: ['critical', '!!', 'Controller reports an active prototype alarm.'],
  UNKNOWN: ['unknown', '?', 'Current controller state is unavailable.'],
  OFFLINE: ['unknown', '?', 'Controller telemetry is at least 15 seconds old.'],
}

const MMI_SCALE = [
  [0.0017, 'I'], [0.014, 'II–III'], [0.039, 'IV'], [0.092, 'V'],
  [0.18, 'VI'], [0.34, 'VII'], [0.65, 'VIII'], [1.24, 'IX'], [Infinity, 'X+'],
]

function StreamSelector({ streams, selected, onSelect }) {
  return (
    <label className="node-selector">
      <span>Seismic node</span>
      <select value={selected?.latest.key ?? ''} onChange={(event) => onSelect(event.target.value)}>
        {streams.length === 0 && <option value="">Awaiting telemetry</option>}
        {streams.map(({ latest }) => (
          <option key={latest.key} value={latest.key}>
            {latest.node_id}{latest.role ? ` · ${latest.role}` : ''} · {latest.source}{latest.legacy ? ' (legacy)' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

export function SensorMetrics({ selected, children }) {
  const reading = selected?.latest
  const mmi = reading && !reading.legacy && Number.isFinite(reading.pga)
    ? MMI_SCALE.find(([max]) => reading.pga < max)[1]
    : 'Unavailable'
  const details = [
    ['Latest PGA proxy', formatNumber(reading?.pga, 'g'), reading?.legacy ? 'Legacy stream value' : 'Firmware-reported proxy'],
    ['Session peak PGA proxy', formatNumber(selected?.peakPga, 'g'), 'Highest value for this stream'],
    ['STA/LTA', formatNumber(reading?.staLta, '', 2), 'Latest reported ratio'],
    ['Estimated MMI', mmi, 'Unvalidated proxy from latest PGA'],
    ['Last seismic measurement', formatTime(selected?.points.at(-1)?.timestamp), 'Telemetry receipt time'],
    ['Last telemetry update', formatTime(reading?.timestamp), 'Selected stream'],
  ]
  return (
    <div className="stats-grid sensor-metrics">
      {details.map(([label, value, description]) => (
        <div className="stat-card" key={label}>
          <p>{label}</p>
          <h2>{value}</h2>
          <small>{description}</small>
        </div>
      ))}
      {children}
    </div>
  )
}

export function SensorTrend({ streams, selected, onSelect, connectionStatus }) {
  const legacyAlert = selected?.legacyAlert
  return (
    <div className="panel acceleration-panel">
      <div className="panel-header">
        <div>
          <h3>Acceleration Monitoring</h3>
          <p>Sparse telemetry trends</p>
        </div>
      </div>
      <StreamSelector streams={streams} selected={selected} onSelect={onSelect} />
      <div className="chart-placeholder">
        <AccelerationChart points={selected?.points ?? []} connectionStatus={connectionStatus} />
      </div>
      {selected?.latest.legacy && (
        <p className="stream-note">
          Legacy threshold test · {selected.latest.source} · {legacyAlert?.level ?? 'Unavailable'}
          {legacyAlert?.count > 0 && ` · ${legacyAlert.candidate} confirmation ${legacyAlert.count}/5`}
        </p>
      )}
    </div>
  )
}

export function ControllerPanel({ state, report, lastValid }) {
  const [style, icon, description] = CONTROLLER_STATES[state]
  return (
    <div className="panel alert-panel">
      <div className="panel-header">
        <div>
          <h3>Controller Alarm</h3>
          <p>{CONTROLLER_ID} · Prototype local controller</p>
        </div>
        <span className="live-tag">HARDWARE</span>
      </div>
      <div className={`alert-normal alert-${style}`} role="status" aria-live={state === 'ALARM' ? 'assertive' : 'polite'}>
        <div className="alert-icon" aria-hidden="true">{icon}</div>
        <h2>{state}</h2>
        <p>{description}</p>
      </div>
      <div className="node-details controller-details">
        <div><span>Latest controller telemetry</span><strong>{formatTime(report?.timestamp)}</strong></div>
        <div><span>Last valid reported state</span><strong>{lastValid ? `${lastValid.state} · ${formatTime(lastValid.timestamp)}` : 'Unavailable'}</strong></div>
        <div><span>Last reported actuator enable</span><strong>{formatEnabled(lastValid?.enabled)}</strong></div>
        <div><span>Last commanded outputs</span><strong>{formatOutputs(lastValid?.outputs)}</strong></div>
      </div>
    </div>
  )
}
