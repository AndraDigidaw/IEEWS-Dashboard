import assert from 'node:assert/strict'
import test from 'node:test'
import { observationTotals, packetRssi, startObservation, stopObservation } from '../src/assets/communication.js'
import { initialTelemetry, normalizeTelemetry, receiveTelemetry } from '../src/assets/telemetry.js'

function frame(received, missing, overrides = {}) {
  return normalizeTelemetry({
    source: 'HARDWARE', type: 'outer_telemetry', node_id: 'OUTER_NODE_101',
    received_at: new Date(10000 + received * 1000).toISOString(),
    seq: received + missing, uptime_ms: received * 1000,
    communication: { packets_received: received, packets_missing: missing, link_received_ms: received * 1000 },
    ...overrides,
  }, false)
}

test('captures one baseline and freezes eight received, two missing and 80 percent', () => {
  const first = frame(10, 2), last = frame(18, 4)
  let state = { ...receiveTelemetry(initialTelemetry, first), observation: startObservation(first.node_id, first, first.timestamp) }
  assert.equal(observationTotals(state.observation).delivery, null)
  state = receiveTelemetry(state, first)
  state = receiveTelemetry(state, last)
  assert.deepEqual(observationTotals(state.observation), { received: 8, missing: 2, delivery: 80 })
  state.observation = stopObservation(state.observation, last.timestamp)
  const later = receiveTelemetry(state, frame(20, 6))
  assert.equal(later.observation, state.observation)
})

test('waits for a usable hardware baseline and keeps simulator and other nodes out', () => {
  let state = { ...initialTelemetry, observation: startObservation('OUTER_NODE_101', null, 0) }
  for (const candidate of [frame(1, 0, { communication: {} }),
    frame(2, 0, { source: 'SIMULATOR' }), frame(3, 0, { node_id: 'OUTER_NODE_102' })]) {
    state = receiveTelemetry(state, candidate)
    assert.equal(state.observation.baseline, null)
  }
  state = receiveTelemetry(state, frame(4, 0))
  assert.deepEqual(observationTotals(state.observation), { received: 0, missing: 0, delivery: null })
})

test('invalidates counter or uptime resets and preserves an interruption across reconnect', () => {
  const first = frame(10, 2)
  const started = { ...initialTelemetry, observation: startObservation(first.node_id, first, first.timestamp) }
  for (const invalid of [
    frame(11, 3, { uptime_ms: 10 }),
    frame(11, 3, { communication: { packets_received: 11, packets_missing: 3, link_received_ms: 10 } }),
    frame(11, 1), frame(11, 3, { communication: {} }),
  ]) {
    const state = receiveTelemetry(started, invalid)
    assert.ok(state.observation.issue)
    assert.equal(observationTotals(state.observation).delivery, null)
  }
  const stopped = stopObservation(started.observation, 22000, 'Connection lost')
  assert.equal(receiveTelemetry({ ...started, observation: stopped }, frame(13, 3)).observation, stopped)
})

test('stores measured RSSI directly, preserves null gaps and deduplicates reconnect snapshots', () => {
  const first = frame(10, 2)
  first.communication.rssi_dbm = 0x9c - 256
  const second = frame(11, 2)
  const state = receiveTelemetry(receiveTelemetry(initialTelemetry, first), second)
  assert.equal(receiveTelemetry(state, second), state)
  assert.equal(receiveTelemetry(state, first), state)
  assert.deepEqual(state.streams[first.key].rssiPoints, [
    { x: first.timestamp, y: -100 }, { x: second.timestamp, y: null },
  ])
  for (const value of [0, -257, 1, '-100', null]) {
    assert.equal(packetRssi({ communication: { rssi_dbm: value } }), null)
  }
})

test('controller alarm transitions still propagate while the Outer recording is active', () => {
  const outer = frame(10, 0)
  let state = {
    ...receiveTelemetry(initialTelemetry, outer),
    observation: startObservation(outer.node_id, outer, outer.timestamp),
  }
  const recording = state.observation
  for (const [index, system_state] of ['NORMAL', 'ALARM', 'NORMAL'].entries()) {
    const controller = normalizeTelemetry({
      type: 'inner_status', role: 'INNER', source: 'HARDWARE', node_id: 'INNER_NODE_201',
      received_at: new Date(21000 + index * 1000).toISOString(), seq: index + 1, uptime_ms: index * 1000,
      status: {
        system_state, alert_active: system_state === 'ALARM', pending_alert: false, actuators_enabled: false,
        outputs: { siren_cmd: false, gas_cutoff_cmd: false, elevator_cmd: false, audio_cmd: false },
      },
    }, false)
    state = receiveTelemetry(state, controller)
    assert.equal(state.controller.state, system_state)
    assert.equal(state.observation, recording)
  }
  assert.deepEqual(state.events.map((event) => event.state), ['NORMAL', 'ALARM', 'NORMAL'])
})
