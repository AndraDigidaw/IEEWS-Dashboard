const isCounter = (value) => Number.isSafeInteger(value) && value >= 0

export const isHardwareOuter = (frame) =>
  !frame.legacy && frame.source === 'HARDWARE' && frame.type === 'outer_telemetry'

export function packetRssi(frame) {
  const value = frame.communication?.rssi_dbm
  return Number.isInteger(value) && value >= -256 && value < 0 ? value : null
}

function counters(frame) {
  const link = frame.communication
  if (!link || ![link.packets_received, link.packets_missing, link.link_received_ms,
    frame.seq, frame.uptime_ms].every(isCounter) || link.packets_received === 0) return null
  return {
    received: link.packets_received,
    missing: link.packets_missing,
    receiverTime: link.link_received_ms,
    sequence: frame.seq,
    uptime: frame.uptime_ms,
  }
}

export function startObservation(nodeId, latest, startedAt) {
  const baseline = latest && latest.node_id === nodeId && isHardwareOuter(latest) ? counters(latest) : null
  return { nodeId, startedAt, endedAt: null, issue: null, baseline, last: baseline }
}

export function stopObservation(observation, time, issue = null) {
  if (!observation || observation.endedAt !== null) return observation
  return { ...observation, endedAt: time, issue }
}

export function recordObservation(observation, frame) {
  if (!observation || observation.endedAt !== null || observation.nodeId !== frame.node_id ||
      !isHardwareOuter(frame)) return observation

  const current = counters(frame)
  const { baseline, last } = observation
  if (!baseline) return current ? { ...observation, baseline: current, last: current } : observation
  if (!current || current.uptime < last.uptime || current.receiverTime < last.receiverTime ||
      current.sequence <= last.sequence || current.received <= last.received || current.missing < last.missing) {
    return stopObservation(observation, frame.timestamp, 'Counter or clock continuity was lost.')
  }
  return { ...observation, last: current }
}

export function observationTotals(observation) {
  if (!observation?.baseline || observation.issue) return { received: null, missing: null, delivery: null }
  const received = observation.last.received - observation.baseline.received
  const missing = observation.last.missing - observation.baseline.missing
  const total = received + missing
  return { received, missing, delivery: total > 0 ? 100 * received / total : null }
}
