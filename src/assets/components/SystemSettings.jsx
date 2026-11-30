import { useState } from 'react'
import { DEFAULT_SETTINGS, validateSettings } from '../../../shared/dashboardSettings'
import { apiUrl } from '../apiUrl'

const fields = [
  ['systemName', 'System name', 'text', 40],
  ['projectName', 'Project name', 'text', 100],
  ['location', 'Site name', 'text', 100],
  ['staleSeconds', 'Other nodes stale after (controller uses 15 sec)', 'number'],
  ['weakRssi', 'Flag RSSI below (dBm)', 'number'],
  ['lowDelivery', 'Flag delivery below (%)', 'number'],
  ['elevated', 'Simulation and legacy elevated PGA (g)', 'number'],
  ['warning', 'Simulation and legacy warning PGA (g)', 'number'],
  ['critical', 'Simulation and legacy critical PGA (g)', 'number'],
  ['retentionDays', 'History retention in days (0 keeps all)', 'number'],
]
const number = (value) => String(value).trim() === '' ? NaN : Number(value)

export default function SystemSettings({ settings, onSave }) {
  const [draft, setDraft] = useState(null)
  const [key, setKey] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const current = draft ?? settings
  const update = (changes) => setDraft({ ...current, ...changes })
  const updateNode = (index, changes) => update({
    nodes: current.nodes.map((node, i) => i === index ? { ...node, ...changes } : node),
  })

  async function save(event) {
    event.preventDefault()
    const value = { ...current }
    for (const [field, , type] of fields) if (type === 'number') value[field] = number(value[field])
    value.nodes = current.nodes.map((node) => ({
      ...node, id: node.id.trim(), name: node.name.trim(), lat: number(node.lat), lng: number(node.lng),
      expectedSeconds: String(node.expectedSeconds ?? '').trim() === '' ? null : number(node.expectedSeconds),
    }))
    const error = validateSettings(value)
    if (error) return setMessage(error)
    if (value.retentionDays > 0 && value.retentionDays !== settings.retentionDays &&
        !window.confirm(`Delete saved telemetry older than ${value.retentionDays} days?`)) return
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(apiUrl('/api/settings'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
        body: JSON.stringify(value),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || `HTTP ${response.status}`)
      onSave(result)
      setDraft(null)
      setKey('')
      setMessage('Settings saved.')
    } catch (failure) {
      setMessage(`Could not save settings. ${failure.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save}>
      <div className="settings-grid">
        <section className="panel settings-panel">
          <h3>Monitoring and storage</h3>
          <div className="settings-fields">
            {fields.map(([field, label, type, max]) => (
              <label className="settings-field" key={field}>
                <span>{label}</span>
                <input type={type} maxLength={max} step={type === 'number' ? 'any' : undefined}
                  value={current[field]} onChange={(event) => update({ [field]: event.target.value })} />
              </label>
            ))}
          </div>
        </section>
        <section className="panel settings-panel">
          <h3>Node Setup</h3>
          <p className="settings-help">Use the exact node ID reported by the firmware. Enter installation coordinates in decimal degrees.</p>
          {current.nodes.map((node, index) => (
            <fieldset className="settings-fields" key={index}>
              <legend>Node {index + 1}</legend>
              {[
                ['id', 'Node ID', 'text'], ['name', 'Display name', 'text'],
                ['lat', 'Latitude', 'number'], ['lng', 'Longitude', 'number'],
                ['expectedSeconds', 'Expected update interval (seconds, optional)', 'number'],
              ].map(([field, label, type]) => (
                <label className="settings-field" key={field}>
                  <span>{label}</span>
                  <input type={type} step={type === 'number' ? 'any' : undefined}
                    value={node[field] ?? ''} onChange={(event) => updateNode(index, { [field]: event.target.value })} />
                </label>
              ))}
              <label className="settings-field"><span>Role</span>
                <select value={node.role} onChange={(event) => updateNode(index, { role: event.target.value })}>
                  <option value="OUTER">Outer</option><option value="INNER">Inner</option>
                </select>
              </label>
              <button type="button" className="settings-reset-button"
                onClick={() => update({ nodes: current.nodes.filter((_, i) => i !== index) })}>Remove node</button>
            </fieldset>
          ))}
          <button type="button" className="settings-reset-button" disabled={current.nodes.length >= 64}
            onClick={() => update({ nodes: [...current.nodes, { id: '', name: '', role: 'OUTER', lat: '', lng: '' }] })}>
            Add node
          </button>
        </section>
      </div>
      <div className="settings-actions">
        <label className="settings-field"><span>Backend admin key</span>
          <input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} required />
        </label>
        <div className="settings-action-buttons">
          <button type="button" className="settings-reset-button" onClick={() => update({ ...DEFAULT_SETTINGS, nodes: current.nodes })}>Restore monitoring defaults</button>
          <button className="settings-save-button" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
        </div>
      </div>
      <p role="status">{message}</p>
    </form>
  )
}
