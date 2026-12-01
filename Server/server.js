import { startRun, stopRun, runs, recordResult, results, linkHistory, linkNodes } from './telemetryStore.js'
import express from 'express'
import cors from 'cors'
import { createServer } from 'http'
import { WebSocketServer } from 'ws'
import { pruneTelemetry, readSettings, readTelemetry, saveSettings, saveTelemetry } from './telemetryStore.js'
import { DEFAULT_SETTINGS, validateSettings } from '../shared/dashboardSettings.js'

const app = express()
const server = createServer(app)

const PORT = Number(process.env.IEEWS_PORT ?? 3000)

// Optional shared secret. If IEEWS_TOKEN is set, every POST must send it
// in the "x-api-key" header. Leave it unset while testing with the simulator.
//   Run with:  IEEWS_TOKEN=rahasia123 node server/server.js
const API_TOKEN = process.env.IEEWS_TOKEN || ''
const ADMIN_TOKEN = process.env.IEEWS_ADMIN_TOKEN || ''
let settings = { ...DEFAULT_SETTINGS, ...readSettings() }

// Reject impossible values (ADXL345 max range is +-16 g).
const MAX_ABS_G = 16

// Middleware
app.use(cors())
app.use(express.json())

app.get('/api/settings', (req, res) => {
  res.set('Cache-Control', 'no-store').json(settings)
})

app.put('/api/settings', (req, res) => {
  if (!ADMIN_TOKEN) return res.status(503).json({ message: 'Set IEEWS_ADMIN_TOKEN on the backend to enable editing.' })
  if (req.get('x-admin-key') !== ADMIN_TOKEN) return res.status(401).json({ message: 'Invalid admin key.' })
  const error = validateSettings(req.body)
  if (error) return res.status(400).json({ message: error })
  const updated = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((key) => [key, req.body[key]]))
  updated.nodes = updated.nodes.map(({ id, name, role, lat, lng, expectedSeconds }) => ({
    id, name, role, lat, lng, expectedSeconds: expectedSeconds ?? null,
  }))
  saveSettings(updated)
  settings = updated
  broadcast({ type: 'DASHBOARD_SETTINGS', data: settings })
  res.json(settings)
})

setInterval(() => {
  if (settings.retentionDays === 0) return
  const cutoff = new Date(Date.now() - settings.retentionDays * 86400000).toISOString()
  try {
    pruneTelemetry(cutoff)
  } catch (error) {
    console.error('Telemetry retention cleanup failed:', error.message)
  }
}, 60000)

// WebSocket server
const wss = new WebSocketServer({ server })

// Latest sensor reading
let latestReading = null
const latestTelemetryByStream = new Map()
const MAX_TELEMETRY_NODES = 32

// Packet counter, printed every 5 seconds to help debug the hardware link
let packetsSinceLastLog = 0
let lastNodeId = '-'

setInterval(() => {
  if (packetsSinceLastLog > 0) {
    console.log(
      `[${new Date().toLocaleTimeString()}] ${packetsSinceLastLog} packets in 5s from ${lastNodeId}`
    )
    packetsSinceLastLog = 0
  }
}, 5000)

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'IEEWS Backend is running',
    timestamp: new Date().toISOString(),
  })
})

function validTelemetry(body) {
  if (!body || body.version !== 1 || !Number.isInteger(body.seq) || body.seq < 0 ||
      !Number.isInteger(body.uptime_ms) || body.uptime_ms < 0) return false
  const outer = body.type === 'outer_telemetry' && body.role === 'OUTER'
  const inner = body.type === 'inner_status' && body.role === 'INNER'
  if ((!outer && !inner) || typeof body.node_id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(body.node_id) ||
      !body.status || typeof body.status !== 'object' || Array.isArray(body.status)) return false

  if (body.seismic === null) return !outer || body.status.sensor_ok === false
  const seismic = body.seismic
  if (!seismic || typeof seismic !== 'object' || Array.isArray(seismic)) return false
  const axes = [seismic.acc_x_g, seismic.acc_y_g, seismic.acc_z_g]
  return axes.every((value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_ABS_G) &&
    typeof seismic.pga_g === 'number' && Number.isFinite(seismic.pga_g) && seismic.pga_g >= 0 &&
    typeof seismic.sta_lta === 'number' && Number.isFinite(seismic.sta_lta) && seismic.sta_lta >= 0
}

function broadcast(packet) {
  const serialized = JSON.stringify(packet)
  wss.clients.forEach((client) => {
    if (client.readyState === 1) client.send(serialized)
  })
}

// Keep reconnect snapshots independent by node and source.
const integer = (n,min,max) => Number.isInteger(n) && n>=min && n<=max
app.get('/api/diagnostics', (req,res)=>res.json(runs()))
app.get('/api/diagnostics/:sid', (req,res)=>res.json(results(Number(req.params.sid))))
app.get('/api/link-history', (req,res)=>res.json(linkNodes()))
app.get('/api/link-history/:node', (req,res)=>res.json(linkHistory(req.params.node)))
app.post('/api/diagnostics', (req,res)=>{
  const r=req.body
  if (!integer(r?.sid,1,4294967295) || !integer(r.peer,1,65535) || !integer(r.probes,1,256) ||
      !integer(r.interval_ms,5000,3600000) || typeof r.environment!=='string' || r.environment.length>160 ||
      !(r.distance===null || (Number.isFinite(r.distance) && r.distance>=0))) return res.sendStatus(400)
  try { startRun(r); res.sendStatus(201) } catch { res.status(409).send('Session ID already used or storage unavailable') }
})
app.post('/api/diagnostics/:sid/stop',(req,res)=>res.sendStatus(stopRun(Number(req.params.sid))?200:404))
app.post('/api/telemetry', (req, res) => {
  if (API_TOKEN && req.get('x-api-key') !== API_TOKEN) {
    return res.status(401).json({ status: 'ERROR', message: 'Unauthorized' })
  }
  if (req.body?.type === 'diagnostic') {
    const f=req.body
    const u32=n=>integer(n,0,4294967295)
    if (f.source!=='HARDWARE' || f.version!==1 || f.role!=='INNER' || !/^INNER_NODE_[0-9]{1,5}$/.test(f.node_id) ||
        !integer(f.session,1,4294967295) || !integer(f.peer,1,65535) || !u32(f.boot) || !u32(f.uptime_ms) ||
        !integer(f.seq,1,256) || !integer(f.acked,0,f.seq) ||
        !(f.rssi_dbm===null || integer(f.rssi_dbm,-256,-1)) ||
        !(f.rtt_ms===null ? [f.receiver_boot,f.unique_rx,f.duplicates,f.reordered].every(v=>v===null) :
          integer(f.rtt_ms,0,1999) && u32(f.receiver_boot) && integer(f.unique_rx,1,f.seq) && u32(f.duplicates) && u32(f.reordered)))
      return res.sendStatus(400)
    const frame={...f, received_at:new Date().toISOString()}
    if (recordResult(frame)) broadcast({type:'DIAGNOSTIC',data:frame})
    return res.sendStatus(200)
  }
  if (!validTelemetry(req.body)) {
    return res.status(400).json({ status: 'ERROR', message: 'Invalid telemetry frame' })
  }

  const received = {
    ...req.body,
    source: req.body.source === 'SIMULATOR' ? 'SIMULATOR' : 'HARDWARE',
    received_at: new Date().toISOString(),
  }
  try {
    saveTelemetry(received)
  } catch (error) {
    console.error('Could not save telemetry:', error.message)
    return res.status(503).json({ status: 'ERROR', message: 'Telemetry storage unavailable' })
  }
  const streamKey = `${received.source}:${received.node_id}`
  latestTelemetryByStream.delete(streamKey)
  latestTelemetryByStream.set(streamKey, received)
  const sourceKeys = [...latestTelemetryByStream.keys()].filter((key) => key.startsWith(`${received.source}:`))
  if (sourceKeys.length > MAX_TELEMETRY_NODES) {
    latestTelemetryByStream.delete(sourceKeys[0])
  }
  packetsSinceLastLog += 1
  lastNodeId = received.node_id
  broadcast({ type: 'NODE_TELEMETRY', data: received })
  res.json({ status: 'SUCCESS', message: 'Telemetry received', data: received })
})

app.get('/api/telemetry', (req, res) => {
  const latestByNode = new Map()
  for (const frame of latestTelemetryByStream.values()) {
    latestByNode.delete(frame.node_id)
    latestByNode.set(frame.node_id, frame)
  }
  res.json({ status: 'OK', data: [...latestByNode.values()].slice(-MAX_TELEMETRY_NODES) })
})

app.get('/api/telemetry/history', (req, res) => {
  const { node_id: nodeId, before: cursor } = req.query
  const before = cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(cursor)
  if ((nodeId !== undefined && (typeof nodeId !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(nodeId))) ||
      (cursor !== undefined && (typeof cursor !== 'string' || !/^\d+$/.test(cursor))) ||
      !Number.isSafeInteger(before) || before < 1) {
    return res.status(400).json({ status: 'ERROR', message: 'Invalid node ID or page cursor' })
  }
  res.set('Cache-Control', 'no-store')
  res.json(readTelemetry({ nodeId, before, limit: 50 }))
})

// Receive sensor data
app.post('/api/sensor', (req, res) => {
  if (API_TOKEN && req.get('x-api-key') !== API_TOKEN) {
    return res.status(401).json({
      status: 'ERROR',
      message: 'Unauthorized',
    })
  }

  const { node_id, x, y, z, pga, source } = req.body ?? {}

  const xValue = Number(x)
  const yValue = Number(y)
  const zValue = Number(z)

  const axesValid = [x, y, z].every(
    (value) => value !== undefined && value !== null && value !== ''
  ) && [xValue, yValue, zValue].every(
    (value) => Number.isFinite(value) && Math.abs(value) <= MAX_ABS_G
  )

  if (!node_id || !axesValid) {
    return res.status(400).json({
      status: 'ERROR',
      message: 'Invalid sensor data',
    })
  }

  // The ESP may omit "pga" to keep the LoRa packet small.
  // If it is missing or invalid, compute it from the three axes.
  const suppliedPga = Number(pga)
  const hasValidPga =
    pga !== undefined &&
    pga !== null &&
    pga !== '' &&
    Number.isFinite(suppliedPga) &&
    suppliedPga >= 0

  latestReading = {
    node_id,
    source: source || 'HARDWARE',
    x: xValue,
    y: yValue,
    z: zValue,
    pga: hasValidPga
      ? suppliedPga
      : Math.sqrt(xValue * xValue + yValue * yValue + zValue * zValue),
    timestamp: new Date().toISOString(),
  }

  packetsSinceLastLog += 1
  lastNodeId = node_id

  // Broadcast to connected dashboard clients
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(JSON.stringify({
        type: 'SENSOR_DATA',
        data: latestReading,
      }))
    }
  })

  res.json({
    status: 'SUCCESS',
    message: 'Sensor data received',
    data: latestReading,
  })
})

// Get latest sensor reading
app.get('/api/sensor', (req, res) => {
  res.json({
    status: 'OK',
    data: latestReading,
  })
})

// WebSocket connection
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'DASHBOARD_SETTINGS', data: settings }))
  console.log('Dashboard connected via WebSocket')

  if (latestReading) {
    ws.send(JSON.stringify({
      type: 'SENSOR_DATA',
      data: latestReading,
    }))
  }

  if (latestTelemetryByStream.size > 0) {
    ws.send(JSON.stringify({
      type: 'NODE_TELEMETRY_SNAPSHOT',
      data: [...latestTelemetryByStream.values()],
    }))
  }

  ws.on('close', () => {
    console.log('Dashboard disconnected')
  })
})

// Start backend
server.listen(PORT, process.env.IEEWS_BIND || '0.0.0.0', () => {
  console.log('================================')
  console.log('IEEWS BACKEND RUNNING')
  console.log(`HTTP:      http://localhost:${server.address().port}`)
  console.log(`WebSocket: ws://localhost:${server.address().port}`)
  console.log(API_TOKEN ? 'API token: ENABLED' : 'API token: disabled')
  console.log('================================')
})
