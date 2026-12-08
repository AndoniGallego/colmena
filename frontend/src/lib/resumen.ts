import type { Propuesta, ResumenSemanal, Seguimiento } from '../api/types'
import { t } from '../i18n'

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const suma = (v: unknown): number => Object.values(obj(v)).reduce<number>((a, n) => a + (num(n) ?? 0), 0)

function propuesta(v: unknown): Propuesta | null {
  const o = obj(v)
  const id = str(o.id)
  const texto = str(o.texto)
  if (!id || !texto) return null
  const m = obj(o.metrica)
  return {
    id, texto,
    ...(o.regla ? { regla: str(o.regla) } : {}),
    ...(o.clave ? { clave: str(o.clave) } : {}),
    ...(o.metrica ? { metrica: { nombre: str(m.nombre) || undefined, valor: num(m.valor) } } : {}),
    ...(num(o.peso) !== undefined ? { peso: num(o.peso) } : {}),
    ...(o.volvio === true ? { volvio: true } : {}),
  }
}

const TENDENCIAS = ['bajo', 'subio', 'igual']

function seguimiento(v: unknown): Seguimiento | null {
  const p = propuesta(v)
  if (!p) return null
  const o = obj(v)
  return { id: p.id, texto: p.texto, base: num(o.base) ?? null, valor: num(o.valor) ?? null, tendencia: TENDENCIAS.includes(o.tendencia) ? o.tendencia : undefined }
}

const lista = <T>(v: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(f).filter((x): x is T => x !== null) : [])

/** Lee el JSON del resumen semanal sin romper si falta una sección; null si no es un objeto. */
export function toResumen(raw: string): ResumenSemanal | null {
  let d: unknown
  try {
    d = JSON.parse(raw)
  } catch {
    return null
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const o = obj(d)
  const p = obj(o.propuestas)
  return {
    semana: str(o.semana),
    desde: str(o.desde),
    hasta: str(o.hasta),
    resumen: obj(o.resumen),
    propuestas: {
      nuevas: lista(p.nuevas, propuesta),
      mas_adelante: lista(p.mas_adelante, propuesta),
      seguimiento: lista(p.seguimiento, seguimiento),
      volvio: lista(p.volvio, propuesta),
    },
  }
}

export interface SeccionResumen {
  clave: string
  titulo: string
  numero: number
  frase: string
}


/** Una línea por sección del resumen: el número grande y una frase. Las que faltan dan 0. */
export function seccionesDe(r: ResumenSemanal): SeccionResumen[] {
  const s = obj(r.resumen)
  const top = Array.isArray(s.errores?.top) ? s.errores.top : []
  const errores = top.reduce((a: number, e: any) => a + (num(e?.n) ?? 0), 0)
  const pedidos = suma(s.pedidos?.por_tipo)
  const sinRespuesta = num(s.respuesta?.sin_respuesta) ?? 0
  const trabas = suma(s.trabas?.por_tipo)
  const corridos = num(s.comandos?.corridos) ?? 0
  const fallaron = suma(s.comandos?.fallos)
  const noCorridos = num(s.comandos?.no) ?? 0
  const frenados = num(s.cierres?.frenados) ?? 0
  const pct = num(s.cierres?.resueltos_pct)
  const appErrores = suma(s.app?.errores)
  const tuneles = num(s.app?.tuneles_fallidos) ?? 0
  const desconexiones = num(s.app?.desconexiones) ?? 0
  const seguidas = (r.propuestas?.seguimiento ?? []).length
  return [
    { clave: 'errores', titulo: t('tarjetas.resumen.sec.errores.titulo'), numero: errores, frase: errores ? t('tarjetas.resumen.sec.errores.frase', { distintos: t('tarjetas.resumen.distintos', top.length) }) : t('tarjetas.resumen.sec.errores.vacia') },
    { clave: 'pedidos', titulo: t('tarjetas.resumen.sec.pedidos.titulo'), numero: pedidos, frase: pedidos ? t('tarjetas.resumen.sec.pedidos.frase') : t('tarjetas.resumen.sec.pedidos.vacia') },
    { clave: 'respuesta', titulo: t('tarjetas.resumen.sec.respuesta.titulo'), numero: sinRespuesta, frase: sinRespuesta ? t('tarjetas.resumen.sec.respuesta.frase') : t('tarjetas.resumen.sec.respuesta.vacia') },
    { clave: 'trabas', titulo: t('tarjetas.resumen.sec.trabas.titulo'), numero: trabas, frase: trabas ? t('tarjetas.resumen.sec.trabas.frase') : t('tarjetas.resumen.sec.trabas.vacia') },
    { clave: 'comandos', titulo: t('tarjetas.resumen.sec.comandos.titulo'), numero: corridos, frase: t('tarjetas.resumen.sec.comandos.frase', { fallaron: t('tarjetas.resumen.fallaron', fallaron), rechazados: t('tarjetas.resumen.rechazados', noCorridos) }) },
    { clave: 'cierres', titulo: t('tarjetas.resumen.sec.cierres.titulo'), numero: frenados, frase: frenados ? (pct === undefined ? t('tarjetas.resumen.sec.cierres.frase') : t('tarjetas.resumen.sec.cierres.frasePct', { pct })) : t('tarjetas.resumen.sec.cierres.vacia') },
    { clave: 'app', titulo: t('tarjetas.resumen.sec.app.titulo'), numero: appErrores, frase: t('tarjetas.resumen.sec.app.frase', { tuneles: t('tarjetas.resumen.tuneles', tuneles), desconexiones: t('tarjetas.resumen.desconexiones', desconexiones) }) },
    { clave: 'seguimiento', titulo: t('tarjetas.resumen.sec.seguimiento.titulo'), numero: seguidas, frase: seguidas ? t('tarjetas.resumen.sec.seguimiento.frase') : t('tarjetas.resumen.sec.seguimiento.vacia') },
  ]
}

export interface LineaDetalle {
  etiqueta: string
  valor: string
}

const seg = (s: unknown): string => {
  const n = num(s)
  if (n === undefined) return '—'
  return n < 60 ? `${Math.round(n)} s` : `${Math.round(n / 60)} min`
}

const ESTADOS = ['rechazado', 'vencido', 'descartado']
const CANALES = ['en_app', 'celu']
const AVISOS = ['asks', 'blocked']

const cuentas = (v: unknown, etiqueta: (k: string) => string): LineaDetalle[] =>
  Object.entries(obj(v)).map(([k, n]) => ({ etiqueta: etiqueta(k), valor: String(num(n) ?? 0) }))

/** Lista corta "etiqueta: valor" de lo que trae el resumen para una sección; vacía si no hay nada. */
export function detalleDe(clave: string, resumen: Record<string, any>): LineaDetalle[] {
  const s = obj(resumen)
  switch (clave) {
    case 'pedidos': {
      const p = obj(s.pedidos)
      const lineas = cuentas(p.por_tipo, (k) => t('tarjetas.resumen.det.pedidosDe', { k }))
      for (const [estado, motivos] of Object.entries(obj(p.por_motivo))) {
        for (const [motivo, n] of Object.entries(obj(motivos))) {
          lineas.push({ etiqueta: `${ESTADOS.includes(estado) ? t(`tarjetas.resumen.det.estado.${estado}`) : estado} (${motivo})`, valor: String(num(n) ?? 0) })
        }
      }
      if (num(p.mediana_s) !== undefined) lineas.push({ etiqueta: t('tarjetas.resumen.det.tiempoTipico'), valor: seg(p.mediana_s) })
      return lineas
    }
    case 'respuesta': {
      const r = obj(s.respuesta)
      const lineas: LineaDetalle[] = []
      for (const aviso of AVISOS) {
        for (const canal of CANALES) {
          const g = obj(obj(r[aviso])[canal])
          if (!num(g.n)) continue
          lineas.push({ etiqueta: t('tarjetas.resumen.det.avisoCanal', { aviso: t(`tarjetas.resumen.det.aviso.${aviso}`), donde: t(`tarjetas.resumen.det.canal.${canal}`) }), valor: t('tarjetas.resumen.det.medianaP90', { mediana: seg(g.mediana_s), p90: seg(g.p90_s), n: g.n }) })
        }
      }
      lineas.push({ etiqueta: t('tarjetas.resumen.det.sinRespuesta'), valor: String(num(r.sin_respuesta) ?? 0) })
      return lineas
    }
    case 'trabas': {
      const tr = obj(s.trabas)
      const lineas = cuentas(tr.por_tipo, (k) => t('tarjetas.resumen.det.trabasDe', { k }))
      if (num(tr.mediana_s) !== undefined) lineas.push({ etiqueta: t('tarjetas.resumen.det.duracionTipica'), valor: seg(tr.mediana_s) })
      return [...lineas, ...cuentas(tr.por_fin, (k) => t('tarjetas.resumen.det.terminaron', { k }))]
    }
    case 'comandos': {
      const c = obj(s.comandos)
      return [
        { etiqueta: t('tarjetas.resumen.det.corridos'), valor: String(num(c.corridos) ?? 0) },
        ...cuentas(c.fallos, (k) => t('tarjetas.resumen.det.fallaronCodigo', { k })),
        { etiqueta: t('tarjetas.resumen.det.rechazados'), valor: String(num(c.no) ?? 0) },
      ]
    }
    case 'cierres': {
      const c = obj(s.cierres)
      const pct = num(c.resueltos_pct)
      return [
        { etiqueta: t('tarjetas.resumen.det.frenados'), valor: String(num(c.frenados) ?? 0) },
        ...(pct === undefined ? [] : [{ etiqueta: t('tarjetas.resumen.det.resueltos'), valor: `${pct}%` }]),
      ]
    }
    case 'app': {
      const a = obj(s.app)
      return [
        ...cuentas(a.errores, (k) => t('tarjetas.resumen.det.erroresK', { k })),
        { etiqueta: t('tarjetas.resumen.det.tuneles'), valor: String(num(a.tuneles_fallidos) ?? 0) },
        { etiqueta: t('tarjetas.resumen.det.desconexiones'), valor: String(num(a.desconexiones) ?? 0) },
      ]
    }
    default:
      return []
  }
}
