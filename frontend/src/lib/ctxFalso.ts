// Contexto 2D falso para tests: registra las llamadas y el globalAlpha de cada trazo.
export interface LlamadaCtx {
  fn: string
  args: unknown[]
  alfa: number
  /** strokeStyle, lineWidth y fillStyle vigentes en la llamada. */
  trazo?: unknown
  ancho?: number
  relleno?: unknown
  /** shadowBlur y shadowColor vigentes (el neón). */
  sombra?: number
  colorSombra?: unknown
}

export interface GradienteFalso {
  paradas: [number, string][]
  /** Argumentos con que se creó (el cónico: ángulo de inicio, x, y). */
  args?: unknown[]
  addColorStop(o: number, c: string): void
}

export function crearCtxFalso() {
  const llamadas: LlamadaCtx[] = []
  const gradientes: GradienteFalso[] = []
  const pila: { alfa: number; mezcla: string; sombra: number; colorSombra: unknown }[] = []
  const estado = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown, lineWidth: 1, lineCap: 'butt' }
  const gradiente = (args?: unknown[]): GradienteFalso => {
    const g: GradienteFalso = {
      args,
      paradas: [],
      addColorStop(o, c) {
        g.paradas.push([o, c])
      },
    }
    gradientes.push(g)
    return g
  }
  const reg =
    (fn: string) =>
    (...args: unknown[]) => {
      llamadas.push({ fn, args, alfa: estado.globalAlpha, trazo: ctx.strokeStyle, ancho: ctx.lineWidth, relleno: ctx.fillStyle, sombra: ctx.shadowBlur, colorSombra: ctx.shadowColor })
    }
  const ctx = {
    get globalAlpha() {
      return estado.globalAlpha
    },
    set globalAlpha(v: number) {
      estado.globalAlpha = v
    },
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
    shadowColor: 'transparent' as unknown,
    save() {
      pila.push({ alfa: estado.globalAlpha, mezcla: ctx.globalCompositeOperation, sombra: ctx.shadowBlur, colorSombra: ctx.shadowColor })
      llamadas.push({ fn: 'save', args: [], alfa: estado.globalAlpha })
    },
    restore() {
      const p = pila.pop()
      estado.globalAlpha = p?.alfa ?? 1
      ctx.globalCompositeOperation = p?.mezcla ?? 'source-over'
      ctx.shadowBlur = p?.sombra ?? 0
      ctx.shadowColor = p?.colorSombra ?? 'transparent'
      llamadas.push({ fn: 'restore', args: [], alfa: estado.globalAlpha })
    },
    createRadialGradient: () => gradiente(),
    createLinearGradient: () => gradiente(),
    createConicGradient: (...args: unknown[]) => gradiente(args),
    beginPath: reg('beginPath'),
    closePath: reg('closePath'),
    moveTo: reg('moveTo'),
    lineTo: reg('lineTo'),
    arc: reg('arc'),
    arcTo: reg('arcTo'),
    ellipse: reg('ellipse'),
    fill: reg('fill'),
    stroke: reg('stroke'),
    fillRect: reg('fillRect'),
    clearRect: reg('clearRect'),
    fillText: reg('fillText'),
    clip: reg('clip'),
    translate: reg('translate'),
    scale: reg('scale'),
    setTransform: reg('setTransform'),
  }
  const cuenta = (fn: string) => llamadas.filter((l) => l.fn === fn).length
  return { ctx: ctx as unknown as CanvasRenderingContext2D, llamadas, gradientes, cuenta }
}
