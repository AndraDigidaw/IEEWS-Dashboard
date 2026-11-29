export const DEFAULT_SETTINGS = {
  systemName: 'IEEWS',
  projectName: 'Integrated Earthquake Early Warning System',
  location: '',
  elevated: 0.05,
  warning: 0.10,
  critical: 0.20,
  staleSeconds: 15,
  weakRssi: -110,
  lowDelivery: 90,
  retentionDays: 0,
  nodes: [],
}

const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max
const shortText = (value, max) => typeof value === 'string' && value.length <= max

export function validateSettings(value) {
  if (!value || !shortText(value.systemName, 40) || !value.systemName.trim() ||
      !shortText(value.projectName, 100) || !value.projectName.trim() ||
      !shortText(value.location, 100)) return 'Enter a system name and project name within the field limits.'
  if (!between(value.elevated, 0, 16) || !between(value.warning, 0, 16) ||
      !between(value.critical, 0, 16) || value.elevated >= value.warning ||
      value.warning >= value.critical) return 'Use increasing PGA thresholds between 0 and 16 g.'
  if (!between(value.staleSeconds, 1, 86400) || !between(value.weakRssi, -256, 0) ||
      !between(value.lowDelivery, 0, 100) || !Number.isInteger(value.retentionDays) ||
      !between(value.retentionDays, 0, 3650)) return 'Check the monitoring thresholds and history retention.'
  if (!Array.isArray(value.nodes) || value.nodes.length > 64) return 'Register up to 64 nodes.'
  const ids = new Set()
  for (const node of value.nodes) {
    if (!node || typeof node.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(node.id) ||
        ids.has(node.id) || !['INNER', 'OUTER'].includes(node.role) ||
        !shortText(node.name, 80) || !between(node.lat, -90, 90) ||
        !between(node.lng, -180, 180) ||
        (node.expectedSeconds != null && !between(node.expectedSeconds, 1, value.staleSeconds))) {
      return 'Check each node’s ID, role, coordinates, and expected interval. The interval must be at most the stale timeout.'
    }
    ids.add(node.id)
  }
  return null
}

export function telemetryStatus(receivedAt, staleSeconds, expectedSeconds) {
  const time = Date.parse(receivedAt)
  if (!Number.isFinite(time)) return 'Awaiting first telemetry'
  const age = (Date.now() - time) / 1000
  if (age >= staleSeconds) return 'Stale'
  if (expectedSeconds != null && age >= expectedSeconds) return 'Late'
  return 'Online'
}
