import { coincide } from './teclas'
import { t } from '../i18n'

export const MAX_SECONDS = 120
export const WARN_AT = 110
export const MIN_SECONDS = 0.5
export const MIN_BYTES = 1200

const MIME_ORDER = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']

/** Chrome/Edge graban webm/opus; iOS solo mp4. Se pregunta en runtime y, si nada coincide, elige el navegador. */
export function pickMimeType(isSupported: (type: string) => boolean): string {
  for (const type of MIME_ORDER) {
    try {
      if (isSupported(type)) return type
    } catch {
      /* isTypeSupported puede tirar con tipos raros */
    }
  }
  return ''
}

export function extFor(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase()
  if (base.includes('mp4') || base.includes('m4a') || base.includes('aac')) return 'm4a'
  if (base.includes('ogg')) return 'ogg'
  if (base.includes('wav')) return 'wav'
  return 'webm'
}

/** Mete `insert` en la selección con un espacio de cortesía a cada lado; devuelve el cursor al final de lo insertado. */
export function insertAtCursor(text: string, start: number | null | undefined, end: number | null | undefined, insert: string) {
  const s = Math.max(0, Math.min(start ?? text.length, text.length))
  const e = Math.max(s, Math.min(end ?? s, text.length))
  const piece = insert.trim()
  if (!piece) return { text, cursor: s }
  const before = text.slice(0, s)
  const after = text.slice(e)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const tail = after && !/^\s/.test(after) ? ' ' : ''
  const head = before + lead + piece
  return { text: head + tail + after, cursor: head.length }
}

export type VozErrorKind =
  | 'permiso'
  | 'sin-microfono'
  | 'mic-ocupado'
  | 'no-soportado'
  | 'silencio'
  | 'corto'
  | 'ocupada'
  | 'larga'
  | 'modelo'
  | 'deshabilitada'
  | 'tiempo'
  | 'subida'
  | 'red'
  | 'server'

export interface VozError {
  kind: VozErrorKind
  title: string
  hint: string
}

/** Voz a 32 kbps: whisper la baja a 16 kHz igual, y un minuto pesa ~240 KB en vez de ~1 MB al subir por datos móviles. */
export const VOZ_BITS_POR_SEGUNDO = 32000

export function recorderOptions(mimeType: string): MediaRecorderOptions {
  return mimeType ? { mimeType, audioBitsPerSecond: VOZ_BITS_POR_SEGUNDO } : { audioBitsPerSecond: VOZ_BITS_POR_SEGUNDO }
}

export function isIOS(ua = '', platform = '', touchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && touchPoints > 1)
}

export function permissionHint(ios: boolean): string {
  return ios ? t('chat.voz.err.iosPermiso') : t('chat.voz.err.permisoHint')
}

export function vozError(kind: VozErrorKind, opts: { ios?: boolean; detail?: string } = {}): VozError {
  const copy: Record<VozErrorKind, [string, string]> = {
    permiso: [t('chat.voz.err.permiso'), permissionHint(!!opts.ios)],
    'sin-microfono': [t('chat.voz.err.sinMicrofono'), t('chat.voz.err.sinMicrofonoHint')],
    'mic-ocupado': [t('chat.voz.err.micOcupado'), t('chat.voz.err.micOcupadoHint')],
    'no-soportado': [t('chat.voz.err.noSoportado'), t('chat.voz.err.noSoportadoHint')],
    silencio: [t('chat.voz.err.silencio'), t('chat.voz.err.silencioHint')],
    corto: [t('chat.voz.err.corto'), t('chat.voz.err.cortoHint')],
    ocupada: [t('chat.voz.err.ocupada'), t('chat.voz.err.ocupadaHint')],
    larga: [t('chat.voz.err.larga'), t('chat.voz.err.largaHint')],
    modelo: [t('chat.voz.err.modelo'), t('chat.voz.err.modeloHint')],
    deshabilitada: [t('chat.voz.err.deshabilitada'), t('chat.voz.err.deshabilitadaHint')],
    tiempo: [t('chat.voz.err.tiempo'), t('chat.voz.err.tiempoHint')],
    subida: [t('chat.voz.err.subida'), t('chat.voz.err.subidaHint')],
    red: [t('chat.voz.err.red'), t('chat.voz.err.redHint')],
    server: [t('chat.voz.err.server'), t('chat.voz.err.serverHint')],
  }
  const [title, hint] = copy[kind]
  return { kind, title, hint }
}

export function kindFromMediaError(name: string): VozErrorKind {
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'permiso'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'sin-microfono'
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') return 'mic-ocupado'
  return 'server'
}

export function kindFromStatus(status: number): VozErrorKind {
  if (status === 0) return 'red'
  if (status === 409) return 'ocupada'
  if (status === 404) return 'deshabilitada'
  if (status === 413) return 'larga'
  if (status === 503) return 'modelo'
  if (status === 504) return 'tiempo'
  if (status === 408) return 'subida'
  return 'server'
}

type KeyLike = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'> & { key?: string }

/** Por defecto Ctrl+Shift+Espacio: Chrome/Edge ya usan Ctrl+Shift+M (perfil), Alt+Espacio (menú de la ventana) y Alt+Shift (idioma de Windows). */
export const SHORTCUT_COMBO = 'mod+shift+space'
export function isVozShortcut(e: KeyLike, combo: string = SHORTCUT_COMBO): boolean {
  return coincide({ ...e, key: e.key ?? '' }, combo)
}
