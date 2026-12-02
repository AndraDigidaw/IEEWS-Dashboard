import { Chart as ChartJS, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { telemetryStatus } from '../../../shared/dashboardSettings'
import { isHardwareOuter, observationTotals, packetRssi } from '../communication'
import { formatNumber, formatTime } from '../telemetry'

ChartJS.register(LinearScale, LineElement, PointElement, Tooltip)

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  scales: {
    x: {
      type: 'linear',
      title: { display: true, text: 'Server receipt time' },
      ticks: { maxTicksLimit: 8, maxRotation: 0, callback: (time) => new Date(time).toLocaleTimeString() },
    },
    y: { title: { display: true, text: 'Received signal strength (dBm)' } },
  },
  plugins: {
    tooltip: {
      callbacks: {
        title: ([point]) => formatTime(point.parsed.x),
        label: (point) => formatNumber(point.parsed.y, 'dBm', 0),
      },
    },
  },
}

export default function CommunicationPerformance({
  streams, settings, now, connectionStatus, observation, selectedId, onSelect, onStart, onStop,
}) {
  const outerStreams = new Map(streams.filter(({ latest }) => isHardwareOuter(latest))
    .map((stream) => [stream.latest.node_id, stream]))
  const registered = new Map(settings.nodes.filter((node) => node.role === 'OUTER').map((node) => [node.id, node]))
  const nodeIds = [...new Set([...outerStreams.keys(), ...registered.keys()])].sort()
  const nodeId = nodeIds.includes(selectedId) ? selectedId : (nodeIds[0] ?? '')
  const stream = outerStreams.get(nodeId)
  const latest = stream?.latest
  const node = registered.get(nodeId)
  const signal = latest ? packetRssi(latest) : null
  const points = stream?.rssiPoints ?? []
  const status = latest ? telemetryStatus(latest.received_at, settings.staleSeconds, node?.expectedSeconds) : 'Waiting for hardware'
  const age = latest ? Math.max(0, Math.floor((now - latest.timestamp) / 1000)) : null
  const running = observation?.endedAt === null
  const elapsed = observation ? Math.max(0, Math.floor(((observation.endedAt ?? now) - observation.startedAt) / 1000)) : null
  const { received, missing, delivery } = observationTotals(observation)
  const recordingStatus = observation?.issue
    ? 'Incomplete. ' + observation.issue + ' Start a new test to establish a baseline.'
    : !observation ? 'Ready to record.'
      : !observation.baseline ? (running ? 'Waiting for first hardware frame with usable counters.' : 'Stopped without a usable baseline.')
        : running ? 'Recording.' : 'Stopped. Summary frozen.'

  return (
    <>
      <section className="panel node-card" aria-label="Outer node link">
        <div className="panel-header">
          <div>
            <h3>{node?.name || nodeId || 'Outer node'} → Inner receiver</h3>
            <p>{nodeId ? nodeId + ' · OUTER · HARDWARE' : 'Waiting for hardware'}</p>
          </div>
          <span className={status === 'Online' ? 'event-badge normal' : 'event-badge warning'}>{status}</span>
        </div>
        <label className="node-selector">
          <span>Outer node</span>
          <select value={nodeId} disabled={!nodeIds.length} onChange={(event) => onSelect(event.target.value)}>
            {!nodeIds.length && <option value="">Waiting for hardware</option>}
            {nodeIds.map((id) => <option value={id} key={id}>{registered.get(id)?.name || id}</option>)}
          </select>
        </label>
        <div className="node-details">
          <div><span>Last server receipt</span><strong>{formatTime(latest?.timestamp)}</strong></div>
          <div><span>Age</span><strong>{age === null ? 'Unavailable' : age + 's ago'}</strong></div>
          <div><span>Latest packet RSSI</span><strong>{formatNumber(signal, 'dBm', 0)}</strong></div>
        </div>
      </section>

      <section className="panel history-panel">
        <div className="panel-header">
          <div>
            <h3>Dashboard recording</h3>
            <p>Start and stop control the observation window in this browser. The nodes continue their normal transmissions.</p>
          </div>
        </div>
        <div className="settings-action-buttons">
          <button className="settings-save-button" type="button"
            disabled={!nodeId || running || connectionStatus !== 'CONNECTED'}
            onClick={() => onStart(nodeId, settings.staleSeconds)}>Start test</button>
          <button className="settings-reset-button" type="button" disabled={!running} onClick={() => onStop()}>Stop test</button>
        </div>
        <p className="stream-note" role="status">{recordingStatus}</p>
        <div className="node-details">
          <div><span>Recorded node</span><strong>{observation?.nodeId ?? 'Unavailable'}</strong></div>
          <div><span>Elapsed time</span><strong>{formatNumber(elapsed, 's', 0)}</strong></div>
          <div><span>Received summaries</span><strong>{formatNumber(received, '', 0)}</strong></div>
          <div><span>Missing summaries (observed gaps)</span><strong>{formatNumber(missing, '', 0)}</strong></div>
          <div><span>Delivery across observed sequences</span><strong>{delivery === null ? 'Unavailable' : delivery.toFixed(1) + '%'}</strong></div>
        </div>
        <p className="stream-note">Loss after the last received frame is unknown. Live stream {connectionStatus.toLowerCase()}.</p>
      </section>

      <section className="panel acceleration-panel">
        <div className="panel-header"><h3>Packet RSSI history</h3></div>
        {points.some(({ y }) => y !== null)
          ? <div className="trend-plot">
              <Line aria-label="Received signal strength by server receipt time" options={chartOptions}
                data={{ datasets: [{ data: points, borderColor: '#b91c1c', borderWidth: 1.2, pointRadius: 2, spanGaps: false }] }} />
            </div>
          : <p className="stream-note">No packet RSSI has been reported in this live history. RSSI requires the Inner E220 packet RSSI setting and the matching receiver firmware build flag.</p>}
      </section>
    </>
  )
}
