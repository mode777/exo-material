import type { ExportFormat, ExportResolution, ExportSettings } from '../graph/types'
import { NumericControl } from './NumericControl'

interface ExportSettingsPanelProps {
  settings: ExportSettings
  onChange: (patch: Partial<ExportSettings>) => void
}

export function ExportSettingsPanel({ settings, onChange }: ExportSettingsPanelProps) {
  return (
    <section className="export-settings-panel" aria-label="Export settings">
      <h2>Export settings</h2>
      <label className="field-row">
        <span>Resolution</span>
        <select
          aria-label="Export resolution"
          value={settings.resolution}
          onChange={(event) => onChange({ resolution: event.target.value as ExportResolution })}
        >
          <option value="1k">1k</option>
          <option value="2k">2k</option>
          <option value="4k">4k</option>
        </select>
      </label>
      <label className="field-row">
        <span>Format</span>
        <select
          aria-label="Export format"
          value={settings.format}
          onChange={(event) => onChange({ format: event.target.value as ExportFormat })}
        >
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
        </select>
      </label>
      <div className="field-row">
        <span>JPG quality</span>
        <NumericControl
          label="JPG quality"
          value={settings.jpgQuality}
          min={0}
          max={1}
          step={0.05}
          disabled={settings.format !== 'jpg'}
          onChange={(next) => onChange({ jpgQuality: next })}
        />
      </div>
    </section>
  )
}
