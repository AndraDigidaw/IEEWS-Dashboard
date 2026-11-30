import { useState } from 'react'
import { simulationLevel } from './assets/telemetry'

const scenarios = [
  {
    name: 'NORMAL',
    pga: 0.020,
    description: 'No significant seismic activity detected.',
    className: 'alert-normal',
    icon: '✓',
  },
  {
    name: 'ELEVATED',
    pga: 0.080,
    description: 'Elevated ground acceleration detected.',
    className: 'alert-elevated',
    icon: '!',
  },
  {
    name: 'WARNING',
    pga: 0.150,
    description: 'Significant seismic activity detected.',
    className: 'alert-warning',
    icon: '!',
  },
  {
    name: 'CRITICAL',
    pga: 0.300,
    description: 'Critical acceleration level detected.',
    className: 'alert-critical',
    icon: '!!',
  },
]

function SimulationTestMode({ thresholds }) {
  const [selectedScenario, setSelectedScenario] = useState(0)

  const current = scenarios[selectedScenario]

  return (
    <div className="simulation-panel panel">

      <div className="panel-header">
        <div>
          <h3>Simulation Test Mode</h3>
          <p>Manually test earthquake alert conditions</p>
        </div>

        <span className="demo-tag">TEST MODE</span>
      </div>

      <div className="simulation-buttons">

        {scenarios.map((scenario, index) => (
          <button
            key={scenario.name}
            type="button"
            aria-pressed={selectedScenario === index}
            className={`scenario-button ${
              selectedScenario === index ? 'selected' : ''
            }`}
            onClick={() => setSelectedScenario(index)}
          >
            {scenario.name}
          </button>
        ))}

      </div>

      <div className={`simulation-result ${current.className}`}>

        <div className="alert-icon">
          {current.icon}
        </div>

        <h2>{current.name}</h2>

        <p>{current.description}</p>

        <div className="simulation-pga">
          Simulated PGA:{' '}
          <strong>{current.pga.toFixed(3)} g</strong>
        </div>
        <p>Configured threshold result · {simulationLevel(current.pga, thresholds)}</p>

      </div>

      <p className="simulation-note">
        Local simulation using synthetic PGA values.
      </p>

    </div>
  )
}

export default SimulationTestMode

