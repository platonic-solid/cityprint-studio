import type { GenerateResult } from '@shared/types'
import type { GenerateInput } from './generate'
import { generateModel } from './generate'

interface GenerateMessage {
  type: 'generate'
  input: GenerateInput
}

self.onmessage = (event: MessageEvent<GenerateMessage>) => {
  if (event.data.type !== 'generate') return
  const input = event.data.input
  try {
    const result: GenerateResult = generateModel(input, (step, percent, detail) => {
      self.postMessage({ type: 'progress', step, percent, detail })
    })
    const transfer = result.layers.map((layer) => layer.positions.buffer)
    self.postMessage({ type: 'result', result }, { transfer })
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'The model could not be generated.'
    })
  }
}
