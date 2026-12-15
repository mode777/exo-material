import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import { errorDetails, renderObservation } from './observation'

async function main(): Promise<void> {
  try {
    const connection = await connectBrowserPlugin()
    if (connection.mode !== 'register') {
      throw new Error('The controller entry must be mounted in register mode.')
    }
    connection.registration.register({
      glob: '**/*.material.json',
      entry: 'editor.html',
      label: 'Material',
    })
    const ack = await connection.registration.complete()
    renderObservation(
      { mode: 'register', phase: 'complete', accepted: ack.accepted, rejected: ack.rejected },
      `Exo material register ${ack.accepted.length} accepted`,
    )
    console.log('EXO_MATERIAL_REGISTER', ack.accepted, ack.rejected)
  } catch (error) {
    const details = errorDetails(error)
    renderObservation(
      { mode: 'register', phase: 'error', error: details },
      'Exo material register error',
    )
    console.error('EXO_MATERIAL_REGISTER_ERROR', details)
  }
}

void main()
