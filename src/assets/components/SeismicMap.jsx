import { useEffect } from 'react'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './SeismicMap.css'
import { telemetryStatus } from '../../../shared/dashboardSettings'
import { CONTROLLER_ID, CONTROLLER_STALE_SECONDS, formatNumber } from '../telemetry'

const icons = Object.fromEntries([
  ['INNER', '#3b82f6'],
  ['OUTER', '#22c55e'],
].map(([role, color]) => [role, L.divIcon({
  className: 'sensor-map-marker-wrapper',
  html: '<div class="sensor-map-marker" style="--marker-color: ' + color + '"><div class="sensor-map-marker-core"></div></div>',
  iconSize: [32, 32],
  iconAnchor: [16, 16],
})]))

function FitLocations({ locations }) {
  const map = useMap()
  useEffect(() => {
    map.fitBounds(locations.map(({ lat, lng }) => [lat, lng]), { padding: [40, 40], maxZoom: 16 })
  }, [map, locations])
  return null
}

export default function SeismicMap({ locations, telemetry, staleSeconds }) {
  return (
    <div className="seismic-map-page">
      <header className="seismic-map-header"><h2>Seismic Map</h2></header>
      {locations.length === 0 ? (
        <p>Register node locations in System Settings to place them on the map.</p>
      ) : (
        <div className="seismic-map-container">
          <MapContainer center={[locations[0].lat, locations[0].lng]} zoom={13} className="seismic-leaflet-map">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitLocations locations={locations} />
            {locations.map((node) => {
              const reading = telemetry[node.id]
              const timeout = node.id === CONTROLLER_ID ? CONTROLLER_STALE_SECONDS : staleSeconds
              const status = telemetryStatus(reading?.received_at, timeout, node.expectedSeconds)
              return (
                <Marker key={node.id} position={[node.lat, node.lng]} icon={icons[node.role]} title={node.name || node.id}>
                  <Popup>
                    <strong>{node.name || node.id}</strong>
                    <div>{node.id} · {node.role}</div>
                    <div>{node.lat}, {node.lng}</div>
                    <div>{status}</div>
                    <div>Firmware PGA proxy · {formatNumber(reading?.pga, 'g')}</div>
                  </Popup>
                </Marker>
              )
            })}
          </MapContainer>
        </div>
      )}
    </div>
  )
}
