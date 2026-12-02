import ieewsLogo from './assets/ieews-logo-symbol.png'
import { useState, useCallback, useEffect } from 'react'
import './App.css'
import SimulationTestMode from './SimulationTestMode'
import SeismicMap from './assets/components/SeismicMap'
import useSensorStream from './assets/useSensorStream'
import CommunicationPerformance from './assets/components/CommunicationPerformance'
import TelemetryHistory from './assets/components/TelemetryHistory'
import SystemSettings from './assets/components/SystemSettings'
import ControllerHistory, { ControllerEventTable } from './assets/components/ControllerHistory'
import { ControllerPanel, SensorMetrics, SensorTrend } from './assets/components/HardwareMonitoring'
import { apiUrl } from './assets/apiUrl'
import { DEFAULT_SETTINGS, telemetryStatus } from '../shared/dashboardSettings'
import {
  CONTROLLER_ID, CONTROLLER_STALE_SECONDS, controllerStatus, formatEnabled, formatNumber, formatOutputs,
  presentedControllerState,
} from './assets/telemetry'

const menuItems = [
  { label: 'Overview', icon: '⌂' },
  { label: 'Seismic Monitoring', icon: '⌁' },
  { label: 'Seismic Map', icon: '⌖' },
  { label: 'Node Status', icon: '▣' },
  { label: 'Communication & Performance', icon: '~' },
  { label: 'Event History', icon: '◷' },
]


function App() {
  const [activePage, setActivePage] = useState('Overview')
  const [communicationNode, setCommunicationNode] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [now, setStatusClock] = useState(Date.now)

  useEffect(() => {
    const timer = window.setInterval(() => setStatusClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [settingsError, setSettingsError] = useState('')
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const applySettings = useCallback((saved) => {
    setSettings(saved)
    setSettingsLoaded(true)
    setSettingsError('')
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    async function loadSettings() {
      try {
        const response = await fetch(apiUrl('/api/settings'), { signal: controller.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const saved = await response.json()
        if (!controller.signal.aborted) {
          applySettings(saved)
        }
      } catch (error) {
        if (!controller.signal.aborted) setSettingsError(`Could not load saved settings. ${error.message}`)
      }
    }
    loadSettings()
    return () => controller.abort()
  }, [applySettings])


  const {
    streams, hardwareNodes, controller, lastValidController, events, connectionStatus, clearEvents, observation, startRecording, stopRecording,
  } = useSensorStream(settings, applySettings)
  const availableStreams = Object.values(streams)
  const hardwareStreams = availableStreams.filter(({ latest }) => !latest.legacy && latest.source === 'HARDWARE')
  const selected = streams[selectedKey] ??
    hardwareStreams.find(({ latest }) => latest.role === 'OUTER') ??
    hardwareStreams[0] ?? availableStreams[0]
  const state = presentedControllerState(controller, connectionStatus, now)
  const controllerPanel = <ControllerPanel state={state} report={controller} lastValid={lastValidController} />
  const trend = (
    <SensorTrend streams={availableStreams} selected={selected}
      onSelect={setSelectedKey} connectionStatus={connectionStatus} />
  )

  const innerAvailability = telemetryStatus(hardwareNodes[CONTROLLER_ID]?.received_at, CONTROLLER_STALE_SECONDS)
  const outerNodes = Object.values(hardwareNodes).filter((node) => node.role === 'OUTER')
  const outerOnline = outerNodes.filter((node) => telemetryStatus(node.received_at, settings.staleSeconds) === 'Online').length

  const configuredNodes = settings.nodes.map((entry) => ({
    ...entry, node_id: entry.id, ...hardwareNodes[entry.id],
  }))
  const nodes = [...configuredNodes, ...Object.values(hardwareNodes).filter(
    (node) => !settings.nodes.some((entry) => entry.id === node.node_id),
  )].sort((a, b) => a.role.localeCompare(b.role) || a.node_id.localeCompare(b.node_id))
  const nodeStatusPage = (
    <>
      <div className="welcome">
        <div>
          <h2>Node Status</h2>
          <p>Monitoring communication and hardware conditions</p>
        </div>
        <span className="demo-tag">LIVE TELEMETRY</span>
      </div>

      {nodes.length === 0 ? (
        <div className="panel empty-history">Waiting for node telemetry from the gateway. No node is assumed healthy while data is missing.</div>
      ) : (
        <div className="node-grid">
          {nodes.map((node) => {
            const receivedAt = new Date(node.received_at).getTime()
            const ageMs = Number.isFinite(receivedAt) ? Math.max(0, now - receivedAt) : Infinity
            const connection = telemetryStatus(node.received_at, node.node_id === CONTROLLER_ID ? CONTROLLER_STALE_SECONDS : settings.staleSeconds, node.expectedSeconds)
            const seismic = node.seismic
            const status = node.status || {}
            const link = node.communication
            const received = link?.packets_received
            const missing = link?.packets_missing
            const hasDelivery = Number.isSafeInteger(received) && received > 1 &&
              Number.isSafeInteger(missing) && missing >= 0
            const reported = controllerStatus(status)
            return (
              <div className="panel node-card" key={node.node_id}>
                <div className="panel-header">
                  <div>
                    <h3>{node.name || node.node_id}</h3>
                    <p>{node.role === 'INNER' ? 'Inner Node · LoRa receiver / local controller' : 'Outer Node · seismic sensor / LoRa transmitter'}</p>
                  </div>
                  <span className={`event-badge ${connection === 'Online' ? 'normal' : 'warning'}`}>{connection}</span>
                </div>
                <div className="node-details">
                  <div><span>Role / source</span><strong>{node.node_id} / {node.role} / {node.source || 'UNKNOWN'}</strong></div>
                  <div><span>Last gateway update</span><strong>{ageMs === Infinity ? 'Unknown' : `${Math.floor(ageMs / 1000)}s ago`}</strong></div>
                  <div><span>Sequence / uptime</span><strong>{node.received_at ? `${node.seq} / ${Math.floor(node.uptime_ms / 1000)}s` : 'Unavailable'}</strong></div>
                  <div><span>Acceleration X / Y / Z</span><strong>{seismic ? `${formatNumber(seismic.acc_x_g)} / ${formatNumber(seismic.acc_y_g)} / ${formatNumber(seismic.acc_z_g)} g` : 'Unavailable'}</strong></div>
                  <div><span>Firmware PGA proxy / STA:LTA</span><strong>{seismic ? `${formatNumber(seismic.pga_g)} g / ${formatNumber(seismic.sta_lta, '', 2)}` : 'Unavailable'}</strong></div>
                  <div><span>Battery</span><strong>{node.power?.battery_mv == null ? 'Unavailable' : `${formatNumber(node.power.battery_mv, '', 0)} mV`}</strong></div>
                  <div><span>Sensor / LoRa</span><strong>{status.sensor_ok == null ? 'Unknown' : status.sensor_ok ? 'OK' : 'Fault'} / {status.radio_ok == null ? 'Unknown' : status.radio_ok ? 'OK' : 'Fault'}</strong></div>
                  {node.role === 'INNER' && <>
                    <div><span>Last reported state</span><strong>{reported.state}</strong></div>
                    <div><span>Actuator enable</span><strong>{formatEnabled(reported.enabled)}</strong></div>
                    <div><span>Commanded outputs</span><strong>{formatOutputs(node.received_at ? reported.outputs : null)}</strong></div>
                  </>}
                  {node.role === 'OUTER' && <>
                    <div><span>LoRa RSSI (last packet)</span><strong>{Number.isFinite(link?.rssi_dbm) ? `${link.rssi_dbm} dBm${link.rssi_dbm < settings.weakRssi ? ' (weak)' : ''}` : 'Unavailable'}</strong></div>
                    <div><span>LoRa telemetry delivery</span><strong>{hasDelivery ? `${(100 * received / (received + missing)).toFixed(1)}%${100 * received / (received + missing) < settings.lowDelivery ? ' (low)' : ''}` : 'Awaiting packet counts'}</strong></div>
                    <div><span>Received / inferred missing</span><strong>{Number.isSafeInteger(received) && received > 0 ? `${received} / ${missing}` : 'Unavailable'}</strong></div>
                  </>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="panel history-panel">
        <div className="panel-header">
          <div>
            <h3>Communication Architecture</h3>
            <p>Outer → Inner over LoRa; Inner → Gateway over UART; Gateway → backend over Wi-Fi</p>
          </div>
        </div>

        <div className="communication-flow">
          <div className="flow-node">
            <strong>OUTER NODE</strong>
            <small>ESP32 + ADXL345</small>
          </div>

          <div className="flow-link">
            <span>LoRa E220</span>
            <div>→</div>
          </div>

          <div className="flow-node">
            <strong>INNER NODE</strong>
            <small>ESP32 Receiver / controller</small>
          </div>

          <div className="flow-link">
            <span>UART 115200</span>
            <div>→</div>
          </div>

          <div className="flow-node">
            <strong>WEB GATEWAY</strong>
            <small>ESP32 · Wi-Fi + HTTP</small>
          </div>

          <div className="flow-link">
            <span>HTTP / WebSocket</span>
            <div>→</div>
          </div>

          <div className="flow-node">
            <strong>DASHBOARD</strong>
            <small>Backend + React</small>
          </div>
        </div>
      </div>
    </>
  )


  const renderPage = () => {
    switch (activePage) {
      case 'Overview':
        return (
          <>
            <div className="welcome">
              <div>
                <h2>Seismic Monitoring Dashboard</h2>
                <p>Hardware telemetry and prototype controller status</p>
              </div>
            </div>
            <SensorMetrics selected={selected}>
              <div className="stat-card">
                <p>Inner Node</p>
                <h2 className={innerAvailability === 'Online' ? 'online' : undefined}>{innerAvailability}</h2>
                <small>{CONTROLLER_ID}</small>
              </div>
              <div className="stat-card">
                <p>Outer Nodes</p>
                <h2 className={outerOnline ? 'online' : undefined}>
                  {outerNodes.length ? outerOnline + ' of ' + outerNodes.length + ' online' : 'Awaiting first telemetry'}
                </h2>
                <small>Hardware nodes seen this session</small>
              </div>
            </SensorMetrics>
            <div className="monitoring-grid">
              {trend}
              {controllerPanel}
            </div>
            <div className="panel history-panel">
              <div className="panel-header">
                <div>
                  <h3>Recent Controller Events</h3>
                  <p>This dashboard session</p>
                </div>
                <button className="history-clear-button" type="button" onClick={() => setActivePage('Event History')}>
                  View All
                </button>
              </div>
              <ControllerEventTable events={events.slice(0, 5)} compact />
            </div>
          </>
        )

      case 'Seismic Monitoring':
        return (
          <>
            <div className="welcome">
              <div>
                <h2>Seismic Monitoring</h2>
                <p>Received acceleration measurements by node and source</p>
              </div>
            </div>
            <SensorMetrics selected={selected} />
            {trend}
            {controllerPanel}
            <div className="panel history-panel">
              <h3>Measurement Information</h3>
              <div className="empty-history">
                <p>Nominal sensor sampling is 100 Hz (10 ms). The Inner Node sends telemetry at approximately 1 Hz and each Outer Node at approximately 0.2 Hz.</p>
                <p>The charts show sparse telemetry trends. Hardware PGA is a firmware-reported proxy.</p>
              </div>
            </div>
            <SimulationTestMode thresholds={settings} />
          </>
        )

      case 'Seismic Map':
        return (
          <SeismicMap
            locations={settings.nodes}
            telemetry={hardwareNodes}
            staleSeconds={settings.staleSeconds}
          />
        )

      case 'Node Status':
        return <>{nodeStatusPage}<TelemetryHistory /></>

      case 'Communication & Performance':
        return (
          <>
            <CommunicationPerformance streams={hardwareStreams} settings={settings} now={now}
              connectionStatus={connectionStatus} observation={observation} selectedId={communicationNode}
              onSelect={(id) => {
                stopRecording('The selected Outer node changed.')
                setCommunicationNode(id)
              }}
              onStart={(id, staleSeconds) => {
                setCommunicationNode(id)
                startRecording(id, staleSeconds)
              }} onStop={stopRecording} />
            {controllerPanel}
          </>
        )

      case 'Event History':
        return <ControllerHistory events={events} onClear={clearEvents} />

      case 'System Settings':
        return (
          <>
            <div className="welcome"><h2>System Settings</h2></div>
            {settingsError && <p role="alert">{settingsError}</p>}
            {settingsLoaded && <SystemSettings settings={settings} onSave={applySettings} />}
          </>
        )

      default:
        return null
    }
  }

  // MAIN LAYOUT
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <div className="brand">
          <img
            src={ieewsLogo}
            alt="IEEWS Logo"
            className="brand-logo"
          />
          <div className="brand-copy">
            <h2>{settings.systemName}</h2>
            <span>PROTOTYPE MONITORING</span>
          </div>
        </div>

        <nav className="nav-section" aria-label="Main navigation">
          <p className="nav-label">MAIN MENU</p>

          <div className="nav-list">
            {menuItems.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-current={activePage === item.label ? 'page' : undefined}
                className={`nav-item ${activePage === item.label ? 'active' : ''}`}
                onClick={() => setActivePage(item.label)}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="nav-text">{item.label}</span>
                {activePage === item.label && <span className="nav-active-indicator" />}
              </button>
            ))}
          </div>
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            aria-current={activePage === 'System Settings' ? 'page' : undefined}
            className={`nav-item settings-nav-item ${activePage === 'System Settings' ? 'active' : ''}`}
            onClick={() => setActivePage('System Settings')}
          >
            <span className="nav-icon" aria-hidden="true">⚙</span>
            <span className="nav-text">System Settings</span>
            {activePage === 'System Settings' && <span className="nav-active-indicator" />}
          </button>

          <div className="sidebar-footer">
            <img
              src={ieewsLogo}
              alt=""
              aria-hidden="true"
              className="sidebar-footer-logo"
            />
            <div>
              <strong>IEEWS Dashboard</strong>
              <p>Version 1.0.0 · 2026</p>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <h1>
              {activePage === 'Overview' ? 'System Overview' : activePage}
            </h1>
            <p>{settings.projectName}{settings.location && ` ? ${settings.location}`}</p>
          </div>

          <div className={`system-status ${connectionStatus.toLowerCase()}`}>
            <span className="status-dot" aria-hidden="true" />
            WEBSOCKET · {connectionStatus}
          </div>
        </header>

        <section className="content">
          {renderPage()}

          <footer>
            IEEWS Monitoring System · Capstone Project · 2026
          </footer>
        </section>
      </main>
    </div>
  )
}

export default App

