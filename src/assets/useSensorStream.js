import { useState, useEffect, useRef } from 'react'
import { startObservation, stopObservation } from './communication'
import { initialTelemetry, normalizeTelemetry, receiveTelemetry } from './telemetry'

const WS_URL =
  import.meta.env.VITE_WS_URL || `ws://${window.location.hostname}:3000`
const mixedContent = window.location.protocol === 'https:' && WS_URL.startsWith('ws://')
const MAX_BACKOFF_MS = 10000

export default function useSensorStream(settings, onSettings) {
  const [connectionStatus, setConnectionStatus] = useState(mixedContent ? 'UNAVAILABLE' : 'CONNECTING')
  const [telemetry, setTelemetry] = useState(initialTelemetry)

  const settingsRef = useRef(settings)
  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    // Prevent Mixed Content SecurityError when hosted over HTTPS without a WSS endpoint
    if (mixedContent) return

    let ws
    let retryTimer
    let attempt = 0
    let closedByUs = false

    const connect = () => {
      setConnectionStatus(attempt === 0 ? 'CONNECTING' : 'RECONNECTING')

      try {
        ws = new WebSocket(WS_URL)
      } catch (error) {
        console.warn('WebSocket initialization skipped:', error)
        setConnectionStatus('UNAVAILABLE')
        return
      }

      ws.onopen = () => {
        attempt = 0
        setConnectionStatus('CONNECTED')
      }

      ws.onmessage = (message) => {
        try {
          const packet = JSON.parse(message.data)
          if (packet.type === 'DASHBOARD_SETTINGS') {
            settingsRef.current = packet.data
            onSettings?.(packet.data)
            return
          }

          const legacy = packet.type === 'SENSOR_DATA'
          const frames = packet.type === 'NODE_TELEMETRY_SNAPSHOT' && Array.isArray(packet.data)
            ? packet.data
            : legacy || packet.type === 'NODE_TELEMETRY' ? [packet.data] : []
          const readings = frames.map((frame) => normalizeTelemetry(frame, legacy)).filter(Boolean)
          const thresholds = settingsRef.current
          if (readings.length) {
            setTelemetry((previous) => readings.reduce(
              (state, frame) => receiveTelemetry(state, frame, thresholds), previous,
            ))
          }
        } catch (error) {
          console.error('Invalid WebSocket message:', error)
        }
      }

      ws.onerror = () => {
        // onclose fires right after and schedules the retry.
      }

      ws.onclose = () => {
        if (closedByUs) return
        const disconnectedAt = Date.now()
        setTelemetry((previous) => ({
          ...previous,
          observation: stopObservation(previous.observation, disconnectedAt, 'The dashboard lost its live connection.'),
        }))
        setConnectionStatus('DISCONNECTED')
        const delay = Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS)
        attempt += 1
        retryTimer = setTimeout(connect, delay)
      }
    }

    retryTimer = setTimeout(connect, 0)

    return () => {
      closedByUs = true
      clearTimeout(retryTimer)
      ws?.close()
    }
  }, [onSettings])

  function clearEvents() {
    setTelemetry((previous) => ({ ...previous, events: [] }))
  }

  function startRecording(nodeId, staleSeconds) {
    const startedAt = Date.now()
    setTelemetry((previous) => {
      const latest = previous.hardwareNodes[nodeId]
      const fresh = latest && startedAt - latest.timestamp < staleSeconds * 1000
      return { ...previous, observation: startObservation(nodeId, fresh ? latest : null, startedAt) }
    })
  }

  function stopRecording(issue) {
    const stoppedAt = Date.now()
    setTelemetry((previous) => ({
      ...previous,
      observation: stopObservation(previous.observation, stoppedAt, issue),
    }))
  }

  return { ...telemetry, connectionStatus, clearEvents, startRecording, stopRecording }
}
