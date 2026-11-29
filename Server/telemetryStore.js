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
`)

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
