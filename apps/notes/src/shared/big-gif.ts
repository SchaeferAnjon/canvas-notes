/** 大 GIF 提示转成视频（task-va5o6，main/big-gif.ts、renderer/media/big-gif.ts）：主进程和界面之间的接口 */

/** 提示一条：why 是 new（刚放进来）、old（库里本来就有，后台查到的）、push（推送前的大文件提醒）；text 是推送提醒那一句 */
export interface GifOffer {
  path: string
  bytes: number
  why: 'new' | 'old' | 'push'
  text?: string
}

/** 库里大于门槛（20 MB）的一个文件 */
export interface BigFile {
  path: string
  bytes: number
  gif: boolean
  /** 点过「不用」 */
  skipped: boolean
}

export interface GifSwapped {
  /** 新的 MP4（库里的相对路径） */
  mp4: string
  /** 改了链接的笔记 */
  notes: string[]
  commit: string | null
}

export interface CnGifApi {
  /** 界面听上以前排着的提示（取走） */
  offers(): Promise<GifOffer[]>
  onOffer(cb: (o: GifOffer) => void): () => void
  /** 库里所有大于门槛的文件（设置 › Git 和同步「大文件」） */
  large(): Promise<BigFile[]>
  /** 读库里这张 GIF（转换、估大小用） */
  read(path: string): Promise<Uint8Array>
  /** 点了「不用」：本机记下，以后不再问 */
  skip(path: string): Promise<void>
  /** 转好的 MP4 换下这张 GIF：存 MP4、改链接、GIF 移到废纸篓、提交一次 */
  swap(path: string, mp4: Uint8Array): Promise<GifSwapped>
}
