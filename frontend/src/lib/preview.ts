import { t as tr } from '../i18n'
import { bloquesDeTarjeta } from './bloques'
import { esAvisoColmena, resumenAviso } from './avisoColmena'
import { LEGACY_FENCE } from './legado'

const END_PUNCT = /[.:!?…]$/

interface Seg {
  text: string
  kind: 'p' | 'h' | 'li'
}

function inline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(\*\*|__)/g, '')
    .replace(/`/g, '')
}

const CAMPO = /"(titulo|pregunta)"\s*:\s*"((?:[^"\\]|\\.)*)"/
const EN_PREVIEW = ['estado', 'pruebas', 'opciones', 'diagrama', 'formulario', 'plan', 'kanban', 'timeline', 'grafico', LEGACY_FENCE]

/** Diagram and options blocks become a short phrase: their JSON never reaches a preview. */
export function sinBloques(src: string): string {
  let out = ''
  let desde = 0
  for (const b of bloquesDeTarjeta(src, EN_PREVIEW)) {
    out += src.slice(desde, b.inicio)
    desde = b.fin
    if (b.fuente === 'estado' || b.fuente === 'pruebas') continue
    const m = CAMPO.exec(src.slice(b.cuerpoInicio, b.cuerpoFin))
    let t = ''
    if (m) {
      try {
        t = String(JSON.parse(`"${m[2]}"`)).trim()
      } catch {
        t = m[2].trim()
      }
    }
    if (b.fuente === 'opciones') out += `${t || tr('compartido.preview.opciones')}\n`
    else if (b.fuente === 'formulario') out += `${t ? tr('compartido.preview.formulario', { t: t + (/[.!?…]$/.test(t) ? '' : '.') }) : tr('compartido.preview.formularioVacio')}\n`
    else if (b.fuente === 'plan') out += `${t ? tr('compartido.preview.plan', { t: t + (/[.!?…]$/.test(t) ? '' : '.') }) : tr('compartido.preview.planVacio')}\n`
    else if (b.fuente === 'kanban' || b.fuente === 'timeline' || b.fuente === 'grafico') out += `${t ? tr(`compartido.preview.${b.fuente}`, { t: t + (/[.!?…]$/.test(t) ? '' : '.') }) : tr(`compartido.preview.${b.fuente}Vacio`)}\n`
    else out += `${t ? tr('compartido.preview.diagrama', { t: t + (/[.!?…]$/.test(t) ? '' : '.') }) : tr('compartido.preview.diagramaVacio')}\n`
  }
  return out + src.slice(desde)
}

/** Markdown → una línea de texto plano para previews; el recorte lo hace el CSS (line-clamp). */
export function plainPreview(src: string | null | undefined): string {
  if (!src) return ''
  if (esAvisoColmena(src)) return resumenAviso(src)
  const segs: Seg[] = []
  let fence = false
  for (const raw of sinBloques(src.replace(/\r/g, '')).split('\n')) {
    const line = raw.trim()
    if (/^(```|~~~)/.test(line)) {
      fence = !fence
      continue
    }
    if (!line) continue
    if (fence) {
      segs.push({ text: line, kind: 'p' })
      continue
    }
    if (/^([-*_]\s*){3,}$/.test(line) || /^\|?[\s:|-]+\|?$/.test(line) && line.includes('-') && line.includes('|')) continue
    let m: RegExpMatchArray | null
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) segs.push({ text: inline(m[1]).trim(), kind: 'h' })
    else if ((m = line.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/))) segs.push({ text: inline(m[1]).trim(), kind: 'li' })
    else if (line.includes('|') && /^\|.*\|$/.test(line)) {
      const cells = line.slice(1, -1).split('|').map((c) => inline(c).trim()).filter(Boolean)
      segs.push({ text: cells.join(' · '), kind: 'p' })
    } else segs.push({ text: inline(line.replace(/^>+\s?/, '')).trim(), kind: 'p' })
  }
  let out = ''
  let prev: Seg | null = null
  for (const s of segs) {
    if (!s.text) continue
    if (prev) {
      if (prev.kind === 'h' && !END_PUNCT.test(out)) out += '.'
      out += s.kind === 'li' && prev.kind === 'li' ? ' · ' : ' '
    }
    out += s.text
    prev = s
  }
  return out.replace(/\s+/g, ' ').trim()
}
