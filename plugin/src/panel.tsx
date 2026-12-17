import './nodes'
import '@exo/plugin-sdk/theme.css'
import './styles.css'
import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import { followTheme } from '@exo/plugin-sdk/theme'
import { createRoot } from 'react-dom/client'
import { MaterialSidebarApp } from './components/MaterialSidebarApp'
import { errorDetails } from './observation'
import { createViewPanelBridge } from './panelBridge'

async function main(): Promise<void> {
  const container = document.getElementById('root')
  if (!container) throw new Error('The panel page has no #root container.')
  const root = createRoot(container)

  try {
    const connection = await connectBrowserPlugin()
    if (connection.mode !== 'view') {
      throw new Error('The panel entry must be mounted in view mode.')
    }
    const view = connection.view

    let stopTheme = (): void => undefined
    try {
      stopTheme = await followTheme(view, {
        onTheme: (theme) => {
          document.documentElement.dataset.materialTheme =
            theme === 'high-contrast' ? 'high-contrast' : theme
        },
      })
    } catch (error) {
      console.error('EXO_MATERIAL_PANEL_THEME_ERROR', errorDetails(error))
    }

    const bridge = createViewPanelBridge(view)
    view.onDispose(() => {
      stopTheme()
      bridge.dispose()
    })

    root.render(<MaterialSidebarApp bridge={bridge} />)
    console.log('EXO_MATERIAL_PANEL_READY', view.view.id, view.view.instanceId)
  } catch (error) {
    const details = errorDetails(error)
    root.render(
      <main className="app app-boot">
        <h1>Exo Material Panel</h1>
        <p role="alert" className="error">
          {details.message}
        </p>
      </main>,
    )
    console.error('EXO_MATERIAL_PANEL_ERROR', details)
  }
}

void main()
