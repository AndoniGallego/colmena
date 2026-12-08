import { t as tr } from '../i18n'
export const MAX_FILES = 5
export const MAX_BYTES = 20 * 1024 * 1024
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024
export const ACCEPT = 'image/*,application/pdf,.txt,.md,.log,.json,.csv,.yaml,.yml,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm'

export type AttachKind = 'image' | 'pdf' | 'text' | 'video'

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'])
const TEXT = new Set(['txt', 'md', 'log', 'json', 'csv', 'yaml', 'yml'])
const VIDEO = new Set(['mp4', 'mov', 'webm'])

export const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

export function kindOf(name: string): AttachKind | null {
  const ext = extOf(name)
  if (IMAGE.has(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  if (VIDEO.has(ext)) return 'video'
  return TEXT.has(ext) ? 'text' : null
}

export function checkFile(file: { name: string; size: number }, count: number): string | null {
  if (count >= MAX_FILES) return tr('compartido.adjuntos.maximo', { n: MAX_FILES })
  if (!kindOf(file.name)) return tr('compartido.adjuntos.tipo')
  if (file.size === 0) return tr('compartido.adjuntos.vacio')
  if (kindOf(file.name) === 'video') return file.size > MAX_VIDEO_BYTES ? tr('compartido.adjuntos.pesadoVideo') : null
  return file.size > MAX_BYTES ? tr('compartido.adjuntos.pesado') : null
}

let srcOf = (id: string) => `/api/uploads/${encodeURIComponent(id)}`
export const uploadSrc = (id: string) => srcOf(id)
let posterOf = (id: string) => `${srcOf(id)}/poster`
/** First frame of a prepared video, served by the server once the video is ready. */
export const posterSrc = (id: string) => posterOf(id)
export const setPosterSrc = (fn: (id: string) => string) => (posterOf = fn)
export const setUploadSrc = (fn: (id: string) => string) => (srcOf = fn)

const ID = String.raw`\d{8}-\d{6}-[a-z0-9-]{1,70}\.[a-z0-9]{2,4}`
const ID_ONLY = new RegExp(`^${ID}$`)
export const isUploadId = (id: string) => ID_ONLY.test(id)
const WRAPPED = new RegExp(String.raw`\s*\(Adjunto: [^)]*?/(${ID})\)`, 'g')
// The server adds where the frames and transcript of a video are, for Claude; the thread doesn't show it.
const VIDEO_NOTE = new RegExp(String.raw`(/${ID}) \[video: [^\]]*\]`, 'g')
const BARE = new RegExp(String.raw`^Te paso ((?:\S*/${ID}(?:, )?)+)$`)

/** The server writes attachments into the text as paths; the thread shows them as thumbnails instead. */
export function splitAttachments(raw: string): { text: string; ids: string[]; images: number } {
  const ids: string[] = []
  raw = raw.replace(VIDEO_NOTE, '$1')
  let text = raw
  const bare = BARE.exec(raw.trim())
  if (bare) {
    for (const m of bare[1].matchAll(new RegExp(`/(${ID})`, 'g'))) ids.push(m[1])
    text = ''
  } else {
    text = raw.replace(WRAPPED, (_, id) => (ids.push(id), ''))
  }
  const lines = text.split('\n')
  const images = lines.filter((l) => l.trim() === '[imagen]').length
  return { text: lines.filter((l) => l.trim() !== '[imagen]').join('\n').trim(), ids, images }
}

export const kindFromId = (id: string): AttachKind => kindOf(id) ?? 'text'

export const attachmentLabel = (id: string) => id.replace(/^\d{8}-\d{6}-/, '')
