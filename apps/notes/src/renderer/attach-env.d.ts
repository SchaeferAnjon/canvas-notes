import type { CnAttachApi } from '../shared/attach'
import type { CnGifApi } from '../shared/big-gif'

declare global {
  interface Window {
    cnAttach: CnAttachApi
    cnGif: CnGifApi
  }
}
