import { ref } from 'vue'
import { getAtajosPc, normalizarEstadoAtajosPc, postCambiarAtajoPc, type EstadoAtajosPc } from '../api/atajosPcApi'
import type { AccionPc } from '../lib/atajosWindows'
import { t } from '../i18n'

/** Último informe de la PC; sin informe (`atajos: null`) no hay nada que mostrar. */
export const atajosPc = ref<EstadoAtajosPc>({ conectada: false, atajos: null })

export function aplicarAtajosPc(raw: unknown): void {
  atajosPc.value = normalizarEstadoAtajosPc(raw)
}

export async function cargarAtajosPc(): Promise<void> {
  try {
    atajosPc.value = await getAtajosPc()
  } catch {
    /* queda lo último que se supo */
  }
}

const FLECHAS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }

/** Las teclas de la combinación como se muestran: Space→Espacio, flechas con su símbolo. */
export function partesAtajoPc(atajo: string): string[] {
  return atajo.split('+').map((p) => (p === 'Space' ? t('compartido.teclas.espacio') : (FLECHAS[p] ?? p)))
}
export const etiquetaAtajoPc = (atajo: string): string => partesAtajoPc(atajo).join('+')

function aplicarActivo(accion: AccionPc, activo: string | undefined) {
  const e = atajosPc.value
  if (!activo || !e.atajos) return
  atajosPc.value = { ...e, atajos: e.atajos.map((f) => (f.accion === accion ? { ...f, atajo: activo } : f)) }
}

/** null si la PC lo aplicó; si no, el texto para mostrar en la fila. */
export async function cambiarAtajoPc(accion: AccionPc, atajo: string): Promise<string | null> {
  let r
  try {
    r = await postCambiarAtajoPc(accion, atajo)
  } catch {
    return t('ajustes.atajosPc.error.falloPc')
  }
  aplicarActivo(accion, r.activo)
  switch (r.codigo) {
    case 'ok':
      return null
    case 'ocupado':
      return t('ajustes.atajosPc.error.ocupado', { activo: etiquetaAtajoPc(r.activo ?? '') })
    case 'duplicado':
      return t('ajustes.atajosPc.error.duplicado', { otra: r.otra ? t(`ajustes.atajosPc.accion.${r.otra}`) : '' })
    case 'invalido':
      return t('ajustes.atajosPc.error.invalido')
    case 'vencido':
      return t('ajustes.atajosPc.error.vencido')
    case 'sin_pc':
      return t('ajustes.atajosPc.error.sinPc')
    case 'en_curso':
      return t('ajustes.atajosPc.error.enCurso')
    default:
      return t('ajustes.atajosPc.error.falloPc')
  }
}
