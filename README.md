# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
# Gateway telemetry API

### System Settings and Node Setup

Set `$env:IEEWS_ADMIN_TOKEN` in PowerShell before starting the backend to enable settings writes. Open **System Settings**, enter that key, and save the configuration. The key is used for the save request and is separate from the gateway's `IEEWS_TOKEN`. For a hosted dashboard, use an HTTPS backend so the key travels over an encrypted connection.

Register each station with its exact telemetry ID, role, latitude and longitude. A display name and expected update interval are optional. Registered stations appear on the seismic map and in Node Status before their first frame arrives. The expected interval marks telemetry late, and the stale timeout marks it stale. PGA and LoRa thresholds change dashboard classifications.

Retention defaults to zero days, which keeps all records. A positive value enables deletion of older saved telemetry in batches once a minute. The node registry and dashboard settings persist in the same SQLite database.

### Persistent storage on Windows

Use Node.js 24 to run the backend with its built-in SQLite module. From the dashboard project folder, run `npm ci`, then `node Server/server.js`. Keep the backend running while the gateway posts to `http://<Windows-PC-LAN-IP>:3000/api/telemetry`.

The backend creates `%LOCALAPPDATA%\IEEWS\telemetry.sqlite` automatically. Set the PowerShell environment variable `$env:IEEWS_DB_PATH` before starting the backend to use a different local disk path. Every accepted gateway frame is saved before the backend acknowledges it or sends its live WebSocket update. History survives backend restarts.

Open **Node Status → Saved telemetry** to browse history. `GET /api/telemetry/history` returns up to 50 records per page, newest first. Pass `node_id` to filter by node and use the response's `next_before` as the next request's `before` parameter. History has the same read access as the existing telemetry API. If the HTTP API uses a different origin from the WebSocket endpoint, set `VITE_API_URL` to the HTTP API origin before building the frontend.

Storage covers frames received at `POST /api/telemetry`. The legacy `/api/sensor` path remains available for the existing live stream. For a future Inner Node SD card replay workflow, plan stable frame identities and an acquisition timestamp so replayed records can be distinguished from live readings.

The ESP32 gateway posts version 1, newline-independent JSON frames to `POST /api/telemetry` (the HTTP request carries one JSON object). If `IEEWS_TOKEN` is configured, the gateway must send the same value as `x-api-key`.

- `GET /api/telemetry` returns the latest accepted frame for each node (in memory, up to 32 node IDs).
- WebSocket clients receive `NODE_TELEMETRY` for updates and `NODE_TELEMETRY_SNAPSHOT` on connect.
- Outer frames use `type: "outer_telemetry"`, `role: "OUTER"`; Inner frames use `type: "inner_status"`, `role: "INNER"`.
- Frames carry `version`, `node_id`, `seq`, `uptime_ms`, `seismic` (or `null` when unavailable), `power`, `status`, and `communication`.
- `source` is preserved as `HARDWARE` or `SIMULATOR`; reception time is added as `received_at`.
- Existing `POST/GET /api/sensor` and `SENSOR_DATA` WebSocket messages remain supported for older integrations.

The Node Status view displays per-node readings, health, age, alert and commanded outputs. A missing or stale frame is shown as unknown/stale; it is not treated as normal. The dashboard is monitoring-only and does not command hardware.

For a hosted HTTPS dashboard, configure `VITE_WS_URL` at frontend build time to the backend's secure WebSocket URL (`wss://...`). The ESP32 gateway's `TELEMETRY_URL` must point to the same deployed backend's HTTPS API endpoint. A static frontend deployment alone does not host the Express API or WebSocket server; those must run on a host that supports persistent WebSocket connections.
