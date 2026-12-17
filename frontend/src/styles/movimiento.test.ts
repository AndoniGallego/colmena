import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../', import.meta.url).pathname
const read = (rel: string) => readFileSync(root + rel, 'utf8')
const comp = (n: string) => read(`components/${n}`)

function walk(dir: string): string[] {
  return readdirSync(root + dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.(vue|css)$/.test(d.name) ? [`${dir}/${d.name}`] : [],
  )
}

function walkTs(dir: string): string[] {
  return readdirSync(root + dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walkTs(`${dir}/${d.name}`) : /\.ts$/.test(d.name) ? [`${dir}/${d.name}`] : [],
  )
}

describe('sin rebote en movimiento frecuente', () => {
  it.each(['MobileTabs.vue', 'MrsView.vue', 'SessionChatView.vue', 'QuestionStepper.vue'])(
    '%s no usa elastic',
    (f) => expect(comp(f)).not.toMatch(/elastic/),
  )
  it('el helper magnético vuelve con power3.out', () => {
    expect(read('motion/index.ts')).not.toMatch(/elastic/)
  })
  it('MobileTabs rota como mucho 8deg', () => {
    const rots = [...comp('MobileTabs.vue').matchAll(/rotation:\s*([^,}]+)/g)].flatMap((m) => [...m[1].matchAll(/\d+/g)].map((n) => Number(n[0])))
    expect(rots.every((n) => n <= 8)).toBe(true)
  })
})

describe('entradas de preguntas cortas y sin rebote', () => {
  const entradas = (f: string) =>
    comp(f).split('\n').filter((l) => /\.from\(q\('\.pane \.opt|\.from\(sel\('\.opt|desdeSiHay\(tl, (q|sel)\('\.(pane )?\.?opt|gsap\.from\(el\.parentElement/.test(l))
  it.each(['PreguntasDock.vue', 'QuestionStepper.vue'])('%s entra con power3.out <= 0.3s', (f) => {
    const ls = entradas(f)
    expect(ls.length).toBeGreaterThan(0)
    for (const l of ls) {
      expect(l).toMatch(/ease:\s*'power3\.out'/)
      expect(Number(/duration:\s*([\d.]+)/.exec(l)![1])).toBeLessThanOrEqual(0.3)
    }
    expect(comp(f)).not.toMatch(/back\.out/)
  })
})

describe('sin blur animado', () => {
  it.each(['QuestionStepper.vue', 'PreguntasDock.vue'])('%s no anima filter', (f) => {
    expect(comp(f)).not.toMatch(/filter:\s*'blur/)
  })
  it.each(['AvisosBell.vue', 'ListoOverlay.vue'])('%s oscurece sin blur', (f) => {
    expect(comp(f)).not.toMatch(/backdrop-filter:\s*blur/)
  })
  it('AvisosBell mantiene el oscurecido del fondo', () => {
    expect(comp('AvisosBell.vue')).toMatch(/\.back\s*\{[^}]*background:\s*rgb\(/)
  })
  it('el scrim no usa backdrop-filter', () => {
    const css = read('styles/ui.css')
    const scrim = css.match(/\.sheet-scrim\s*\{[^}]*\}/)![0]
    expect(scrim).not.toMatch(/backdrop-filter/)
  })
})

describe('tokens de movimiento', () => {
  const base = read('styles/base.css')
  it('define --press-scale y --ease-sheet', () => {
    expect(base).toMatch(/--press-scale:\s*0\.96/)
    expect(base).toMatch(/--ease-sheet:\s*cubic-bezier\(0\.32,\s*0\.72,\s*0,\s*1\)/)
  })
  it.each(['ConfirmSheet.vue'])('%s entra con --ease-sheet', (f) => {
    expect(comp(f)).toMatch(/\.qs-enter-active \.qs\s*\{\s*transition:\s*transform 0\.[45]\d?s var\(--ease-sheet\)/)
  })
  it('ningún :active escala por debajo de 0.96', () => {
    for (const f of walk('.')) {
      if (f.endsWith('.test.ts')) continue
      const src = read(f)
      for (const m of src.matchAll(/[^{}]*:active[^{}]*\{([^{}]*)\}/g)) {
        expect(m[1], f).not.toMatch(/scale:\s*0\.(8\d?|9[0-5]?)\b/)
        expect(m[1], f).not.toMatch(/scale\(0\.(8\d?|9[0-5]?)\)/)
      }
    }
  })
  it('.btn-back y AttachChip usan --press-scale', () => {
    expect(read('styles/ui.css')).toMatch(/\.btn-back:active[^{]*\{\s*scale:\s*var\(--press-scale\)/)
    expect(comp('AttachChip.vue')).toMatch(/:active\s*\{\s*scale:\s*var\(--press-scale\)/)
  })
})

describe('respeta reduced-motion vía isSoft', () => {
  it('SessionChatView no lee matchMedia directo', () => {
    expect(comp('SessionChatView.vue')).not.toMatch(/matchMedia\('\(prefers-reduced-motion/)
  })
  it('SessionChatView y BoardPanel importan isSoft', () => {
    expect(comp('SessionChatView.vue')).toMatch(/import \{[^}]*isSoft[^}]*\} from '\.\.\/motion'/)
    expect(comp('BoardPanel.vue')).toMatch(/import \{[^}]*isSoft[^}]*\} from '\.\.\/motion'/)
  })
})

describe('lenguaje de movimiento miel', () => {
  const base = read('styles/base.css')
  const token = (n: string) => new RegExp(`${n}:\\s*([^;]+);`).exec(base)?.[1].trim() ?? ''
  const resolver = (n: string): string => {
    const v = token(n)
    const ref = /^var\((--[\w-]+)\)$/.exec(v)
    return ref ? resolver(ref[1]) : v
  }
  const picoLinear = (v: string) => {
    const cuerpo = /^linear\(([^)]*)\)$/.exec(v)?.[1] ?? ''
    return Math.max(...cuerpo.split(',').map((p) => parseFloat(p.trim().split(/\s+/)[0])))
  }

  it('define los tokens mov-* y las duraciones', () => {
    expect(token('--mov-entra')).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(token('--mov-sale')).toBe('cubic-bezier(0.4, 0, 1, 1)')
    expect(token('--mov-asienta')).toMatch(/^linear\(/)
    expect(token('--dur-1')).toBe('120ms')
    expect(token('--dur-2')).toBe('200ms')
    expect(token('--dur-3')).toBe('320ms')
    expect(token('--dur-4')).toBe('520ms')
  })
  it('--spring y --spring-soft son --mov-asienta', () => {
    expect(token('--spring')).toBe('var(--mov-asienta)')
    expect(token('--spring-soft')).toBe('var(--mov-asienta)')
  })
  it.each(['--mov-asienta', '--spring', '--spring-soft'])('%s pasa de 1 como mucho 1.03', (n) => {
    const pico = picoLinear(resolver(n))
    expect(pico).toBeGreaterThan(1)
    expect(pico).toBeLessThanOrEqual(1.03)
  })
  it('orq.spring de GSAP no pasa de 1.03', () => {
    const m = /CustomEase\.create\('orq\.spring',\s*'([^']+)'/.exec(read('motion/index.ts'))!
    const ys = [...m[1].matchAll(/[-\d.]+,([-\d.]+)/g)].map((x) => Number(x[1]))
    expect(Math.max(...ys)).toBeLessThanOrEqual(1.03)
  })

  const PERMITIDOS_REBOTE: string[] = [
    'components/NavMark.vue',
    // Pedido de Ando: Colmena y Meet salen de adentro de un anillo "como si los escupiera".
    'components/notch/NotchCabecera.vue',
  ]
  const fuentes = () =>
    walk('.').concat(walkTs('.')).filter((f) => !/\.test\.ts$/.test(f))
  it('nadie rebota fuera de los momentos de logro', () => {
    const malos = fuentes()
      .map((f) => f.replace(/^\.\//, ''))
      .filter((f) => !PERMITIDOS_REBOTE.includes(f))
      .filter((f) => /elastic|back\.(out|in|inOut)|bounce/.test(read(f)))
    expect(malos).toEqual([])
  })
  it('la lista permitida solo se achica: cada archivo sigue rebotando', () => {
    const sobran = PERMITIDOS_REBOTE.filter((f) => !/elastic|back\.(out|in|inOut)|bounce/.test(read(f)))
    expect(sobran).toEqual([])
  })
  it('orq.pop solo en momentos de logro', () => {
    const usos = fuentes().map((f) => f.replace(/^\.\//, '')).filter((f) => !PERMITIDOS_REBOTE.includes(f) && f !== 'motion/index.ts' && /orq\.pop/.test(read(f)))
    expect(usos).toEqual([])
  })
  it('TopBar y RollingNumber no rebotan', () => {
    for (const f of ['TopBar.vue', 'RollingNumber.vue']) expect(comp(f)).not.toMatch(/elastic|back\.out|bounce/)
  })
})

describe('movimiento del panel del notch', () => {
  const panel = read('lib/notchMovimientoPanel.ts')
  it('sin loops: ni repeat ni yoyo', () => {
    expect(panel).not.toMatch(/repeat\s*:/)
    expect(panel).not.toMatch(/yoyo/)
  })
  it('entra con power3.out y sale con power2.in', () => {
    expect(panel).toMatch(/const ENTRA = 'power3\.out'/)
    expect(panel).toMatch(/const SALE = 'power2\.in'/)
  })
  it('no anima alto ni ancho: solo la pastilla cambia de tamaño', () => {
    expect(panel).not.toMatch(/\b(height|width|maxHeight)\s*:/)
  })
  it('la cascada de NotchPill entra con power3.out y respeta el tope', () => {
    const pill = comp('notch/NotchPill.vue')
    expect(pill).toMatch(/TOPE_CASCADA_S/)
    expect(pill).toMatch(/stagger,\s*\n\s*delay,\s*\n\s*ease: 'power3\.out'/)
  })
})

describe('presión y hover de los botones del notch abierto (5.7.11)', () => {
  const ui = read('styles/ui.css')
  it('.notch-toque escala a .97 al apretar y cambia de color en 150 ms', () => {
    expect(ui).toMatch(/\.notch-toque\s*\{[^}]*transition:[^;]*150ms/)
    expect(ui).toMatch(/\.notch-toque:active[^{]*\{[^}]*transform:\s*scale\(0?\.97\)/)
  })
  it('sin escala con movimiento reducido', () => {
    expect(ui).toMatch(/\[data-motion='soft'\][^{]*\.notch-toque:active[^{]*\{[^}]*transform:\s*none/)
  })
  // Con lo de T11: NotchTrabajando, NotchHoy, NotchBarra y NotchToast (ruling P8).
  it.each(['NotchCabecera.vue', 'NotchTeToca.vue', 'NotchTarjeta.vue', 'NotchTrabajando.vue', 'NotchHoy.vue', 'NotchBarra.vue', 'NotchToast.vue'])('todos los button de %s usan .notch-toque', (f) => {
    const src = comp(`notch/${f}`)
    const tpl = src.slice(src.indexOf('<template>'), src.lastIndexOf('</template>'))
    const botones = [...tpl.matchAll(/<button\b[^>]*>/g)].map((b) => b[0])
    expect(botones.length).toBeGreaterThan(0)
    for (const b of botones) expect(b, f).toMatch(/\bclass="[^"]*\bnotch-toque\b/)
  })
})
