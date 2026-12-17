import './nodes'
import '@exo/plugin-sdk/theme.css'
import './styles.css'
import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import { followTheme } from '@exo/plugin-sdk/theme'
import { createRoot } from 'react-dom/client'
import { MaterialEditorApp } from './components/MaterialEditorApp'
import { errorDetails } from './observation'
import { MaterialEditorSession } from './session'

async function main(): Promise<void> {
  const container = document.getElementById('root')
  if (!container) throw new Error('The editor page has no #root container.')
  const root = createRoot(container)

  try {
    const connection = await connectBrowserPlugin()
    if (connection.mode !== 'editor') {
      throw new Error('The editor entry must be mounted in editor mode.')
    }
    const editor = connection.editor
    const session = new MaterialEditorSession(editor)

    let stopTheme = (): void => undefined
    try {
      stopTheme = await followTheme(editor, {
        onTheme: (theme) => {
          document.documentElement.dataset.materialTheme =
            theme === 'high-contrast' ? 'high-contrast' : theme
        },
      })
    } catch (error) {
      console.error('EXO_MATERIAL_THEME_ERROR', errorDetails(error))
    }

    editor.onDispose(() => {
      stopTheme()
      session.dispose()
    })

    root.render(<MaterialEditorApp session={session} editor={editor} />)
    await session.start()
    console.log('EXO_MATERIAL_EDITOR_READY', editor.file.path, editor.file.version)
  } catch (error) {
    const details = errorDetails(error)
    root.render(<MaterialEditorApp bootError={details.message} />)
    console.error('EXO_MATERIAL_EDITOR_ERROR', details)
  }
}

void main()
