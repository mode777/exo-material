import { ExoProtocolError } from '@exo/plugin-sdk'
import { describe, expect, it } from 'vitest'
import { errorDetails } from './observation'

describe('errorDetails', () => {
  it('keeps protocol error codes and details', () => {
    const error = new ExoProtocolError('unsupported-version', 'Protocol mismatch', {
      expected: '1',
      received: '2',
    })
    expect(errorDetails(error)).toEqual({
      code: 'unsupported-version',
      expected: '1',
      received: '2',
      message: 'Protocol mismatch',
    })
  })

  it('handles plain errors and non-errors', () => {
    expect(errorDetails(new Error('boom'))).toEqual({ message: 'boom' })
    expect(errorDetails('boom')).toEqual({ message: 'boom' })
  })
})
