import { useState } from 'react'
import {
  exportMaterialProject,
  type ExportWorkspaceWriter,
} from '../export/exportMaterial'
import { getExportFolderPath } from '../export/exportPaths'
import { encodePixels } from '../export/imageEncode'
import type { MaterialProject } from '../graph/types'
import { WebGpuExportRenderer } from '../webgpu/mapExporter'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'

interface ExportPanelProps {
  project: MaterialProject
  projectPath: string
  workspace: PreviewWorkspaceReader
  writer: ExportWorkspaceWriter
}

export function ExportPanel({ project, projectPath, workspace, writer }: ExportPanelProps) {
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const folder = getExportFolderPath(projectPath)

  const handleExport = async () => {
    setExporting(true)
    setMessage(null)
    setError(null)
    let renderer: WebGpuExportRenderer | null = null
    try {
      renderer = await WebGpuExportRenderer.create()
      const result = await exportMaterialProject({
        project,
        projectPath,
        workspace,
        writer,
        renderer,
        encodeImage: encodePixels,
      })
      if (result.ok) {
        const count = result.files.length
        setMessage(
          `Exported ${count} map${count === 1 ? '' : 's'} and metadata.json to ${result.folder}.`,
        )
      } else {
        setError(result.error)
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : String(exportError))
    } finally {
      renderer?.dispose()
      setExporting(false)
    }
  }

  return (
    <section className="export-panel" aria-label="Export maps">
      <h2>Export</h2>
      <p className="hint">Target folder: {folder}</p>
      <button
        type="button"
        className="button-primary"
        disabled={exporting}
        onClick={() => void handleExport()}
      >
        {exporting ? 'Exporting…' : 'Export maps'}
      </button>
      {message ? (
        <p role="status" className="probe-ok">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
