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

db.exec(`CREATE TABLE IF NOT EXISTS diagnostic_runs (
  sid INTEGER PRIMARY KEY, peer INTEGER NOT NULL, distance REAL, environment TEXT NOT NULL,
  probes INTEGER NOT NULL, interval_ms INTEGER NOT NULL, started TEXT NOT NULL, stopped TEXT
);
CREATE TABLE IF NOT EXISTS diagnostic_results (
  sid INTEGER, controller TEXT, boot INTEGER, seq INTEGER, payload TEXT NOT NULL,
  PRIMARY KEY(sid,controller,boot,seq)
);`)
export function startRun({sid,peer,distance,environment,probes,interval_ms}) {
  db.prepare('INSERT INTO diagnostic_runs VALUES(?,?,?,?,?,?,?,NULL)').run(
    sid,peer,distance,environment,probes,interval_ms,new Date().toISOString())
}
export function stopRun(sid) {
  return db.prepare('UPDATE diagnostic_runs SET stopped=? WHERE sid=? AND stopped IS NULL')
    .run(new Date().toISOString(),sid).changes
}
export function runs() {
  return db.prepare('SELECT * FROM diagnostic_runs ORDER BY started DESC').all()
}
export function recordResult(frame) {
  return db.prepare(`INSERT OR IGNORE INTO diagnostic_results
    SELECT sid,?,?,?,? FROM diagnostic_runs WHERE sid=? AND peer=? AND stopped IS NULL`)
    .run(frame.node_id,frame.boot,frame.seq,JSON.stringify(frame),frame.session,frame.peer).changes
}
export function results(sid) {
  return db.prepare('SELECT payload FROM diagnostic_results WHERE sid=? ORDER BY rowid')
    .all(sid).map(row=>JSON.parse(row.payload))
}
export function linkHistory(node) {
  const rows=db.prepare(`SELECT payload FROM telemetry WHERE node_id=?
    AND json_extract(payload,'$.source')='HARDWARE' ORDER BY id DESC LIMIT 500`).all(node)
  return rows.reverse().map(row=>JSON.parse(row.payload))
}

export function linkNodes() {
  return db.prepare("SELECT DISTINCT node_id FROM telemetry WHERE json_extract(payload,'$.source')='HARDWARE' ORDER BY node_id").all().map(row=>row.node_id)
}
