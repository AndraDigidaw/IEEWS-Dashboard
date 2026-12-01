import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const path = process.env.IEEWS_DB_PATH
  ? resolve(process.env.IEEWS_DB_PATH)
  : join(process.env.LOCALAPPDATA || homedir(), 'IEEWS', 'telemetry.sqlite')

mkdirSync(dirname(path), { recursive: true })
const db = new DatabaseSync(path)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  CREATE TABLE IF NOT EXISTS telemetry (
    id INTEGER PRIMARY KEY,
    node_id TEXT NOT NULL,
    received_at TEXT NOT NULL,
    payload TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS telemetry_node_id ON telemetry (node_id, id);
  CREATE INDEX IF NOT EXISTS telemetry_received_at ON telemetry (received_at);
  CREATE TABLE IF NOT EXISTS dashboard_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT NOT NULL
  ) STRICT;
`)

const getSettings = db.prepare('SELECT payload FROM dashboard_settings WHERE id = 1')
const putSettings = db.prepare(`INSERT INTO dashboard_settings (id, payload) VALUES (1, ?)
  ON CONFLICT(id) DO UPDATE SET payload = excluded.payload`)
const prune = db.prepare(`DELETE FROM telemetry WHERE id IN (
  SELECT id FROM telemetry WHERE received_at < ? ORDER BY received_at LIMIT 5000
)`)

export function readSettings() {
  const row = getSettings.get()
  return row ? JSON.parse(row.payload) : null
}

export function saveSettings(settings) {
  putSettings.run(JSON.stringify(settings))
}

export function pruneTelemetry(cutoff) {
  return prune.run(cutoff).changes
}

const insert = db.prepare('INSERT INTO telemetry (node_id, received_at, payload) VALUES (?, ?, ?)')
const page = db.prepare('SELECT id, payload FROM telemetry WHERE id < ? ORDER BY id DESC LIMIT ?')
const nodePage = db.prepare('SELECT id, payload FROM telemetry WHERE node_id = ? AND id < ? ORDER BY id DESC LIMIT ?')

export function saveTelemetry(frame) {
  insert.run(frame.node_id, frame.received_at, JSON.stringify(frame))
}

export function readTelemetry({ nodeId, before, limit }) {
  const rows = nodeId ? nodePage.all(nodeId, before, limit + 1) : page.all(before, limit + 1)
  const records = rows.slice(0, limit)
  return {
    data: records.map(({ id, payload }) => ({ id, frame: JSON.parse(payload) })),
    next_before: rows.length > limit ? records.at(-1).id : null,
  }
}
