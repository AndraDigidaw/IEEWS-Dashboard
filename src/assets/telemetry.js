import { isHardwareOuter, packetRssi, recordObservation } from './communication.js'

export const CONTROLLER_ID = 'INNER_NODE_201'
export const CONTROLLER_STALE_SECONDS = 15
const MAX_POINTS = 750
const LEGACY_CONFIRMATION_SAMPLES = 5
const COMMAND_FIELDS = ['siren_cmd', 'gas_cutoff_cmd', 'elevator_cmd', 'audio_cmd']

const measurement = (value, minimum = -Infinity) =>
  Number.isFinite(value) && value >= minimum ? value : null

export function normalizeTelemetry(data, legacy) {
  if (!data || !['string', 'number'].includes(typeof data.node_id) || !String(data.node_id).trim()) return null
  const time = Date.parse(legacy ? data.timestamp : data.received_at)
  if (!legacy && !Number.isFinite(time)) return null

  const node_id = String(data.node_id)
  const source = typeof data.source === 'string' && data.source ? data.source : 'UNKNOWN'
  const seismic = legacy ? data : data.seismic
  const reading = {
    timestamp: Number.isFinite(time) ? time : Date.now(),
    x: measurement(legacy ? seismic.x : seismic?.acc_x_g),
    y: measurement(legacy ? seismic.y : seismic?.acc_y_g),
    z: measurement(legacy ? seismic.z : seismic?.acc_z_g),
    pga: measurement(legacy ? seismic.pga : seismic?.pga_g, 0),
    staLta: measurement(legacy ? seismic.sta_lta : seismic?.sta_lta, 0),
  }
  return {
    ...data,
    node_id,
    source,
    legacy,
    key: JSON.stringify([node_id, source, legacy]),
    ...reading,
    hasSeismic: [reading.x, reading.y, reading.z, reading.pga, reading.staLta].some(Number.isFinite),
  }
}

export function controllerStatus(status) {
  const enabled = typeof status?.actuators_enabled === 'boolean' ? status.actuators_enabled : null
  const outputs = Object.fromEntries(COMMAND_FIELDS.map((field) => [
    field, typeof status?.outputs?.[field] === 'boolean' ? status.outputs[field] : null,
  ]))
  const active = status?.alert_active
  const pending = status?.pending_alert
  const state = active === true ? 'ALARM' : pending === true ? 'PENDING' : 'NORMAL'
  const valid = typeof active === 'boolean' && typeof pending === 'boolean' &&
    !(active && pending) && status?.system_state === state &&
    enabled !== null && Object.values(outputs).every((value) => value !== null) &&
    (!Object.values(outputs).some(Boolean) || (enabled && active))
  return { state: valid ? state : 'UNKNOWN', enabled, outputs }
}

export const initialTelemetry = {
  streams: {},
  hardwareNodes: {},
  controller: null,
  lastValidController: null,
  events: [],
  observation: null,
}

export function simulationLevel(pga, thresholds) {
  if (pga >= thresholds.critical) return 'CRITICAL'
  if (pga >= thresholds.warning) return 'WARNING'
  if (pga >= thresholds.elevated) return 'ELEVATED'
  return 'NORMAL'
}

function legacyAlert(previous, pga, thresholds) {
  if (pga === null) return previous
  const level = previous?.level ?? 'NORMAL'
  const candidate = simulationLevel(pga, thresholds)
  if (candidate === level) return { level, candidate, count: 0 }
  const count = previous?.candidate === candidate ? previous.count + 1 : 1
  return count >= LEGACY_CONFIRMATION_SAMPLES
    ? { level: candidate, candidate, count: 0 }
    : { level, candidate, count }
}

export function receiveTelemetry(previous, frame, thresholds) {
  const stream = previous.streams[frame.key]
  const last = stream?.latest
  const samePayload = frame.legacy
    ? ['x', 'y', 'z', 'pga', 'staLta'].every((field) => frame[field] === last?.[field])
    : frame.seq === last?.seq && frame.uptime_ms === last?.uptime_ms
  if (last && (frame.timestamp < last.timestamp ||
      (frame.timestamp === last.timestamp && samePayload))) {
    return previous
  }

  const { timestamp, x, y, z, pga, staLta } = frame
  const points = stream?.points ?? []
  const peak = stream?.peakPga ?? null
  const next = {
    ...previous,
    streams: {
      ...previous.streams,
      [frame.key]: {
        latest: frame,
        points: frame.hasSeismic ? [...points.slice(1 - MAX_POINTS), { timestamp, x, y, z, pga, staLta }] : points,
        peakPga: pga === null ? peak : Math.max(peak ?? pga, pga),
        legacyAlert: frame.legacy ? legacyAlert(stream?.legacyAlert, pga, thresholds) : null,
      },
    },
  }

  if (isHardwareOuter(frame)) {
    next.streams[frame.key].rssiPoints = [
      ...(stream?.rssiPoints ?? []).slice(1 - MAX_POINTS), { x: timestamp, y: packetRssi(frame) },
    ]
    next.observation = recordObservation(previous.observation, frame)
  }

  if (frame.legacy || frame.source !== 'HARDWARE') return next
  next.hardwareNodes = { ...previous.hardwareNodes, [frame.node_id]: frame }
  if (frame.node_id !== CONTROLLER_ID || frame.role !== 'INNER') return next

  const report = { ...controllerStatus(frame.status), timestamp }
  next.controller = report
  if (report.state === 'UNKNOWN') return next

  next.lastValidController = report
  const from = previous.lastValidController?.state ?? 'UNKNOWN'
  if (from !== report.state) {
    next.events = [{
      ...report,
      id: JSON.stringify([timestamp, frame.seq, frame.uptime_ms]),
      from,
      nodeId: frame.node_id,
      sequence: frame.seq,
      source: frame.source,
      pga,
      origin: typeof frame.status.alarm_origin === 'string' && frame.status.alarm_origin.trim()
        ? frame.status.alarm_origin.trim()
        : 'Unknown',
    }, ...previous.events]
  }
  return next
}

export function presentedControllerState(report, connectionStatus, now) {
  if (!report) return 'UNKNOWN'
  if (now - report.timestamp >= CONTROLLER_STALE_SECONDS * 1000) return 'OFFLINE'
  return connectionStatus === 'CONNECTED' ? report.state : 'UNKNOWN'
}

export const formatNumber = (value, unit = '', digits = 3) =>
  Number.isFinite(value) ? `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}` : 'Unavailable'

export const formatTime = (timestamp) =>
  Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Unavailable'

export function formatOutputs(outputs) {
  if (!outputs) return 'Unavailable'
  return Object.entries(outputs).map(([name, active]) =>
    `${name.replace(/_cmd$/, '').replaceAll('_', ' ')} ${active === true ? 'ON' : active === false ? 'OFF' : 'unknown'}`,
  ).join(' · ') || 'Unavailable'
}

export const formatEnabled = (enabled) => enabled === true ? 'Enabled' : enabled === false ? 'Disabled' : 'Unknown'
