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

The ESP32 gateway posts version 1, newline-independent JSON frames to `POST /api/telemetry` (the HTTP request carries one JSON object). If `IEEWS_TOKEN` is configured, the gateway must send the same value as `x-api-key`.

- `GET /api/telemetry` returns the latest accepted frame for each node (in memory, up to 32 node IDs).
- WebSocket clients receive `NODE_TELEMETRY` for updates and `NODE_TELEMETRY_SNAPSHOT` on connect.
- Outer frames use `type: "outer_telemetry"`, `role: "OUTER"`; Inner frames use `type: "inner_status"`, `role: "INNER"`.
- Frames carry `version`, `node_id`, `seq`, `uptime_ms`, `seismic` (or `null` when unavailable), `power`, `status`, and `communication`.
- `source` is preserved as `HARDWARE` or `SIMULATOR`; reception time is added as `received_at`.
- Existing `POST/GET /api/sensor` and `SENSOR_DATA` WebSocket messages remain supported for older integrations.

The Node Status view displays per-node readings, health, age, alert and commanded outputs. A missing or stale frame is shown as unknown/stale; it is not treated as normal. The dashboard is monitoring-only and does not command hardware.

For a hosted HTTPS dashboard, configure `VITE_WS_URL` at frontend build time to the backend's secure WebSocket URL (`wss://...`). The ESP32 gateway's `TELEMETRY_URL` must point to the same deployed backend's HTTPS API endpoint. A static frontend deployment alone does not host the Express API or WebSocket server; those must run on a host that supports persistent WebSocket connections.
