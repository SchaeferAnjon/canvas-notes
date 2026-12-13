import type { CnFigApi } from '../shared/ai-fig'

declare global {
  interface Window {
    cnFig: CnFigApi
  }
}
