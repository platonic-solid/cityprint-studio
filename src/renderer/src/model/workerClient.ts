import type { GenerateResult } from '@shared/types'
import type { GenerateInput } from './generate'

export interface GenerateProgress {
  step: string
  percent: number
  detail?: string
}

export function generateInWorker(
  input: GenerateInput,
  onProgress: (progress: GenerateProgress) => void
): Promise<GenerateResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const finish = () => worker.terminate()
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data
      if (data.type === 'progress') {
        onProgress({ step: data.step, percent: data.percent, detail: data.detail })
        return
      }
      if (data.type === 'result') {
        finish()
        resolve(data.result as GenerateResult)
        return
      }
      if (data.type === 'error') {
        finish()
        reject(new Error(data.message))
      }
    }
    worker.onerror = (event) => {
      finish()
      reject(new Error(event.message || 'The modeling worker stopped unexpectedly.'))
    }
    worker.postMessage({ type: 'generate', input })
  })
}
