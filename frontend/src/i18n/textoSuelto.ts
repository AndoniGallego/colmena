import { parse } from '@vue/compiler-sfc'

/** Atributos cuyo valor lee el usuario (además de cualquier `*-label`). */
const ATRIBUTOS = new Set([
  'title', 'aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'placeholder', 'alt', 'label',
  'titulo', 'subtitulo', 'texto', 'mensaje', 'descripcion', 'detalle', 'note', 'cta', 'hint', 'empty', 'tooltip',
])
const IGNORAR = 'data-i18n-ignorar'

const tieneLetras = (s: string) => /\p{L}{2,}/u.test(s)
/** Una frase dentro de una expresión: dos palabras, o una palabra con mayúscula inicial. */
const esFrase = (s: string) => /\p{L}+[,.:]?\s+\p{L}+/u.test(s) || /^\p{Lu}\p{Ll}+/u.test(s.trim())

function literales(expr: string): string[] {
  return [...expr.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`/g)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? '')
    .filter(esFrase)
}

type Nodo = { type: number; content?: unknown; children?: Nodo[]; props?: Prop[] }
type Prop = { type: number; name: string; value?: { content: string }; exp?: { content?: string } }

/** Textos escritos a mano en el template de un .vue: lo que debería salir de los catálogos. */
export function textoSuelto(fuente: string): string[] {
  const ast = parse(fuente).descriptor.template?.ast as Nodo | undefined
  if (!ast) return []
  const out: string[] = []
  const visitar = (n: Nodo) => {
    if (n.type === 1 && n.props?.some((p) => p.type === 6 && p.name === IGNORAR)) return
    if (n.type === 2 && typeof n.content === 'string' && tieneLetras(n.content)) out.push(n.content.trim().replace(/\s+/g, ' '))
    if (n.type === 5) out.push(...literales(String((n.content as { content?: string })?.content ?? '')))
    for (const p of n.props ?? []) {
      if (p.type === 6 && (ATRIBUTOS.has(p.name) || p.name.endsWith('-label')) && p.value && tieneLetras(p.value.content)) {
        out.push(`${p.name}="${p.value.content}"`)
      }
      if (p.type === 7 && p.exp?.content) out.push(...literales(p.exp.content))
    }
    n.children?.forEach(visitar)
  }
  visitar(ast)
  return out
}
