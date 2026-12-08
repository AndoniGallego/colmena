import { reactive, watch } from 'vue'
import type { Aviso } from '../api/types'
import { destinoDeAviso, mezclarAvisos } from '../lib/avisos'
import { hastaMarcarLeido } from '../lib/avisosEntrada'
import { auth, avisoEvent, avisosLeidosEvent, getAvisos, marcarAvisosLeidos } from './app'
import { abrirColmena, abrirSesion } from './notch'
import { t } from '../i18n'

/**
 * Centro de avisos del notch: la misma lista que la campana de Colmena, sin lo que solo tiene sentido
 * dentro de Colmena (terminales, MRs, piezas). Al entrar no marca nada; al abrirlo, sí.
 */

const PAGE = 30

export const centro = reactive({
  abierto: false,
  loaded: false,
  error: '',
  items: [] as Aviso[],
  hayMas: false,
  cargandoMas: false,
  noLeidos: 0,
  leidosHasta: 0,
  /** Lo que estaba sin leer al abrir: se marca como nuevo mientras está abierto. */
  nuevosDesde: 0,
})

let seq = 0
let iniciado = false

export function _resetCentro(): void {
  seq++
  Object.assign(centro, { abierto: false, loaded: false, error: '', items: [], hayMas: false, cargandoMas: false, noLeidos: 0, leidosHasta: 0, nuevosDesde: 0 })
}

export async function refrescarCentro(): Promise<void> {
  const mine = ++seq
  try {
    const page = await getAvisos(PAGE)
    if (mine !== seq) return
    centro.items = mezclarAvisos(centro.items, page.items)
    if (!centro.loaded || page.items.length >= centro.items.length) centro.hayMas = page.hayMas
    centro.noLeidos = page.noLeidos
    centro.leidosHasta = page.leidosHasta
    centro.loaded = true
    centro.error = ''
  } catch {
    if (mine === seq && !centro.loaded) centro.error = t('compartido.avisos.leer')
  }
}

export async function masAvisosCentro(): Promise<void> {
  const last = centro.items[centro.items.length - 1]
  if (!last || !centro.hayMas || centro.cargandoMas) return
  centro.cargandoMas = true
  try {
    const page = await getAvisos(PAGE, last.id)
    centro.items = mezclarAvisos(centro.items, page.items)
    centro.hayMas = page.hayMas
  } catch {
    // el botón sigue para reintentar
  } finally {
    centro.cargandoMas = false
  }
}

export async function abrirCentro(): Promise<void> {
  centro.abierto = true
  centro.nuevosDesde = centro.leidosHasta
  await refrescarCentro()
  if (!centro.abierto) return
  centro.nuevosDesde = centro.leidosHasta
  const top = hastaMarcarLeido(centro.leidosHasta, centro.items)
  if (!top || !centro.noLeidos) return
  const antes = centro.noLeidos
  centro.noLeidos = 0
  centro.leidosHasta = top
  try {
    centro.noLeidos = await marcarAvisosLeidos(top, undefined)
  } catch {
    centro.noLeidos = antes
  }
}

export function cerrarCentro(): void {
  centro.abierto = false
}

export function tocarAvisoCentro(a: Aviso): void {
  const d = destinoDeAviso(a)
  if (d.tipo === 'sesion') abrirSesion(d.id)
  else abrirColmena()
}

export function iniciarCentroNotch(): void {
  if (iniciado) return
  iniciado = true
  watch(
    () => auth.value,
    (v) => v === 'ready' && void refrescarCentro(),
    { immediate: true },
  )
  watch(avisoEvent, (e) => e && void refrescarCentro())
  watch(avisosLeidosEvent, (e) => e && void refrescarCentro())
}
