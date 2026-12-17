import type { KindNotch } from './notchAvisos'

export const esRutaNotch =(pathname: string) => pathname === '/notch' || pathname === '/notch/'

/** La ventana "Reunión" de la app de Windows carga la ruta del notch con `?vista=reunion`. */
export const esVistaReunion = (search: string) => new URLSearchParams(search).get('vista') === 'reunion'

export const SESION_RE = /^[A-Za-z0-9_.:-]{1,80}$/

export type TipoAvisoPuente = 'te-toca' | 'termino'

declare global {
  interface Window {
    __TAURI__?: {
      core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }
      event?: {
        listen?: (evento: string, cb: (e: unknown) => void) => Promise<unknown>
        emit?: (evento: string, payload?: unknown) => Promise<unknown>
      }
    }
  }
}

/** Un comando de la app que falla no corta nada, pero queda en la consola con su motivo. */
function avisarFallo(e: unknown) {
  console.warn('[puente] el comando de la app falló', e)
}

export interface Puente {
  enPrograma: boolean
  tamano(ancho: number, alto: number, foco: boolean): void
  forma(x: number, y: number, ancho: number, alto: number, radio: number): void
  arrastrar(): void
  abrirColmena(sessionId?: string | null): void
  /** Abre Colmena directo en un ítem de la Biblioteca (id de 32 hex); con otro id abre Colmena sin ítem. */
  abrirBiblioteca(item: string): void
  /**
   * Abre Colmena en un MR (`proyecto:iid`). Solo existe dentro del programa; si la app no lo sabe hacer (vieja), la
   * promesa se rechaza para que el notch lo diga.
   */
  abrirMr?(ref: string): Promise<void>
  /** Abre un enlace https en el navegador del sistema. Igual que `abrirMr`: solo en el programa, y rechaza si falla. */
  abrirUrl?(url: string): Promise<void>
  aviso(tipo: TipoAvisoPuente): void
  /** Trae al frente la ventana "Reunión" (la abre si hace falta); si estaba en el notch, sale con vuelo si `animar`. */
  /** `punto`: centro de la pastilla tocada (px CSS de la ventana del notch), de donde sale la abejita. */
  mostrarReunion(animar?: boolean, punto?: [number, number]): void
  /** Si la ventana "Reunión" está guardada en el notch. */
  ventanaEnNotch(): Promise<boolean>
  /** Cuántas sesiones esperan al usuario: la app lo muestra en el ícono de la bandeja. Una app vieja lo ignora. */
  bandejaContador?(n: number): void
  /** Muestra (o reemplaza) el aviso de Windows de esa sesión. Una app vieja lo ignora. */
  toastMostrar?(aviso: PayloadToast): void
  /** Quita el aviso de Windows de esa sesión o pedido. */
  toastQuitar?(clave: string): void
  /** Le dice a la app que el clic de un toast llegó al notch: sin acuse, la app abre la sesión. */
  toastAcuse?(): void
  /** Borra todos los avisos de Windows de Colmena (el notch arrancó y no sabe cuáles había). */
  toastLimpiar?(): void
}

const ITEM_BIBLIOTECA = /^[0-9a-f]{32}$/

export const MARGEN_X = 16
export const MARGEN_Y = 16

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export type RectPastillaForma = { x: number; y: number; ancho: number; alto: number; radio: number }

/**
 * Qué pedirle a la app al terminar el morph de la pastilla, en orden. Al encoger, la región nueva va
 * antes que el tamaño: con el orden al revés hay un cuadro en que la ventana ya cambió y la región
 * vieja deja ver más de lo pintado (el destello blanco alrededor de la pastilla).
 */
export function pasosFinMorph(despues: { ancho: number; alto: number } | null): Array<'forma' | 'tamano'> {
  return despues ? ['forma', 'tamano'] : ['forma']
}

/** Unión de dos rectángulos lógicos; el radio es el mayor de los dos. */
export function formaPara(a: RectPastillaForma, b?: RectPastillaForma): RectPastillaForma {
  if (!b) {
    return { ...a }
  }
  const x1 = Math.min(a.x, b.x)
  const y1 = Math.min(a.y, b.y)
  const x2 = Math.max(a.x + a.ancho, b.x + b.ancho)
  const y2 = Math.max(a.y + a.alto, b.y + b.alto)
  return {
    x: x1,
    y: y1,
    ancho: x2 - x1,
    alto: y2 - y1,
    radio: Math.max(a.radio, b.radio),
  }
}

export function ventanaPara(pastilla: { ancho: number; alto: number }): { ancho: number; alto: number } {
  return {
    ancho: clamp(Math.ceil(pastilla.ancho) + 2 * MARGEN_X, 120, 800),
    alto: clamp(Math.ceil(pastilla.alto) + MARGEN_Y, 40, 1400),
  }
}

export function pasosVentana(
  actual: { ancho: number; alto: number } | null,
  destino: { ancho: number; alto: number },
): { antes: { ancho: number; alto: number } | null; despues: { ancho: number; alto: number } | null } {
  if (!actual) {
    return { antes: destino, despues: null }
  }
  if (actual.ancho === destino.ancho && actual.alto === destino.alto) {
    return { antes: null, despues: null }
  }
  const gteW = destino.ancho >= actual.ancho
  const gteH = destino.alto >= actual.alto
  const lteW = destino.ancho <= actual.ancho
  const lteH = destino.alto <= actual.alto
  if (gteW && gteH) {
    return { antes: destino, despues: null }
  }
  if (lteW && lteH) {
    return { antes: null, despues: destino }
  }
  return {
    antes: { ancho: Math.max(actual.ancho, destino.ancho), alto: Math.max(actual.alto, destino.alto) },
    despues: destino,
  }
}

function sesionValida(id?: string | null): string | null {
  if (typeof id !== 'string' || !SESION_RE.test(id)) return null
  return id
}

/** Escucha un evento de la app de Windows; no hace nada fuera del programa. */
export function escuchar(evento: string, cb: () => void, w: Window = window): Promise<boolean> {
  const listen = w.__TAURI__?.event?.listen
  if (typeof listen !== 'function') return Promise.resolve(false)
  return listen(evento, () => cb()).then(
    () => true,
    () => false,
  )
}

/** Como `escuchar`, pero entrega el `payload` del evento. */
export function escucharDato(evento: string, cb: (payload: unknown) => void, w: Window = window): Promise<boolean> {
  const listen = w.__TAURI__?.event?.listen
  if (typeof listen !== 'function') return Promise.resolve(false)
  return listen(evento, (e) => cb((e as { payload?: unknown } | null)?.payload)).then(
    () => true,
    () => false,
  )
}

/** Avisa a la app de Windows; no hace nada fuera del programa. */
export function emitir(evento: string, w: Window = window): void {
  const emit = w.__TAURI__?.event?.emit
  if (typeof emit !== 'function') return
  emit(evento).catch(avisarFallo)
}

/**
 * Le dice a la app de Windows en qué idioma habla la pantalla (`es` o `en`), para que traduzca sus menús y avisos.
 * Comando `idioma_elegido` con `{ idioma }`. Una app vieja no lo tiene: se ignora el error.
 */
export function avisarIdioma(idioma: string, w: Window = window): void {
  const invoke = w.__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') return
  try {
    invoke('idioma_elegido', { idioma }).catch(avisarFallo)
  } catch {
    // app vieja: sigue con su idioma
  }
}

export function crearPuente(w: Window = window): Puente {
  const invoke = w.__TAURI__?.core?.invoke
  const enPrograma = typeof invoke === 'function'
  /** Deja el motivo en la consola y rechaza: el que llama lo muestra (no es un fallo mudo). */
  const invocarOFallar = (cmd: string, args: Record<string, unknown>): Promise<void> =>
    invoke!(cmd, args).then(
      () => undefined,
      (e: unknown) => {
        avisarFallo(e)
        throw e
      },
    )

  return {
    enPrograma,
    tamano(ancho, alto, foco) {
      if (!enPrograma) return
      invoke!('notch_tamano', { ancho, alto, foco }).catch(avisarFallo)
    },
    forma(x, y, ancho, alto, radio) {
      if (!enPrograma) return
      invoke!('notch_forma', { x, y, ancho, alto, radio }).catch(avisarFallo)
    },
    arrastrar() {
      if (!enPrograma) return
      invoke!('notch_arrastrar').catch(avisarFallo)
    },
    abrirColmena(sessionId) {
      const sesion = sesionValida(sessionId)
      if (enPrograma) {
        invoke!('abrir_colmena', { sesion }).catch(avisarFallo)
        return
      }
      w.open(sesion ? '/?session=' + encodeURIComponent(sesion) : '/', 'colmena')
    },
    abrirBiblioteca(item) {
      if (!ITEM_BIBLIOTECA.test(item)) {
        this.abrirColmena(null)
        return
      }
      if (enPrograma) {
        invoke!('abrir_biblioteca', { item }).catch(avisarFallo)
        return
      }
      w.open('/?biblioteca=' + item, 'colmena')
    },
    // Fuera del programa no se definen: quien los usa sabe que no hay cómo abrir (el renglón no es tocable).
    ...(enPrograma
      ? {
          abrirMr: (ref: string) => invocarOFallar('abrir_mr', { r: ref }),
          abrirUrl: (url: string) => invocarOFallar('abrir_url', { url }),
        }
      : {}),
    aviso(tipo) {
      if (!enPrograma) return
      invoke!('mostrar_aviso', { tipo }).catch(avisarFallo)
    },
    mostrarReunion(animar, punto) {
      if (!enPrograma) return
      const args = punto ? { animar: animar ?? true, punto } : { animar: animar ?? true }
      invoke!('reunion_mostrar_ventana', args).catch(avisarFallo)
    },
    bandejaContador(n) {
      if (!enPrograma) return
      try {
        invoke!('bandeja_contador', { n }).catch(avisarFallo)
      } catch {
        // app vieja o puente roto: el contador es un extra
      }
    },
    toastMostrar(aviso) {
      if (!enPrograma) return
      try {
        invoke!('toast_mostrar', { aviso }).catch(avisarFallo)
      } catch {
        // app vieja: sin toasts, queda el aviso del notch
      }
    },
    toastQuitar(clave) {
      if (!enPrograma) return
      try {
        invoke!('toast_quitar', { clave }).catch(avisarFallo)
      } catch {
        // app vieja: no había toast que quitar
      }
    },
    toastAcuse() {
      if (!enPrograma) return
      try {
        invoke!('toast_acuse').catch(avisarFallo)
      } catch {
        // app vieja: no espera acuse
      }
    },
    toastLimpiar() {
      if (!enPrograma) return
      try {
        invoke!('toast_limpiar').catch(avisarFallo)
      } catch {
        // app vieja: no había toasts
      }
    },
    async ventanaEnNotch() {
      if (!enPrograma) return false
      try {
        return (await invoke!('reunion_ventana_en_notch')) === true
      } catch {
        return false
      }
    },
  }
}

export interface PayloadToast {
  aviso_id: number
  kind: KindNotch
  sid: string
  titulo: string
  cuerpo: string
  opciones: string[]
  libre: boolean
  aprobar: boolean
  pedido?: string
  ref?: string
}
