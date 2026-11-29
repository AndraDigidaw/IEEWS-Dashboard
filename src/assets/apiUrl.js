export function apiUrl(path) {
  const wsUrl = import.meta.env.VITE_WS_URL || `ws://${window.location.hostname}:3000`
  return new URL(path, import.meta.env.VITE_API_URL || new URL(wsUrl).origin.replace(/^ws/, 'http'))
}
