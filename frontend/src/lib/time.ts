import { onBeforeUnmount, ref } from 'vue'
import { localeIntl, t as tr } from '../i18n'

const now = ref(Date.now())
let users = 0
let timer: ReturnType<typeof setInterval> | undefined

/** Shared ticking clock (30 s) for relative timestamps. */
export function useNow() {
  if (users++ === 0) timer = setInterval(() => (now.value = Date.now()), 30_000)
  onBeforeUnmount(() => {
    if (--users === 0) clearInterval(timer)
  })
  return now
}

export function ago(iso: string | null | undefined, at: number): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((at - t) / 1000))
  if (s < 45) return tr('tiempo.recien')
  const m = Math.round(s / 60)
  if (m < 60) return tr('tiempo.min', { m })
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 && h < 6 ? tr('tiempo.horaMin', { h, m: m % 60 }) : tr('tiempo.hora', { h })
  const d = Math.floor(h / 24)
  return d === 1 ? tr('tiempo.ayer') : tr('tiempo.dias', { d })
}

export function clock(at: number): string {
  return new Date(at).toLocaleTimeString(localeIntl(), { hour: '2-digit', minute: '2-digit' })
}

export function fechaLarga(iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  return new Date(t).toLocaleString(localeIntl(), opts ?? {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
