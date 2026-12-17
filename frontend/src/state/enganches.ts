import type { PedidoPermiso } from '../api/types'
import { enganchar, opcionesArranque } from './app'

/**
 * Reacciones del arranque a eventos del servidor que cargan módulos de state/ que leen app.ts.
 * Se registran desde main.ts; los imports son diferidos para no cargar motion ni el puente de
 * Windows hasta que haga falta.
 */

let frenarNavegadorDe = ''
let lectorReunionDe = ''
let soltarLector: (() => void) | null = null

/** Con la app de Windows: engancha el lector de subtítulos (una vez por conexión) y se pone al día con el back. */
async function conectarReunion(device: string) {
  const invoke = window.__TAURI__?.core?.invoke
  const listen = window.__TAURI__?.event?.listen
  try {
    const m = await import('./reunion')
    m.fijarDevice(device)
    if (!opcionesArranque().vistaReunion && lectorReunionDe !== device && typeof invoke === 'function' && typeof listen === 'function') {
      lectorReunionDe = device
      soltarLector?.()
      soltarLector = null
      m.fijarLector(null)
      const puente = await import('../lib/reunionPuente')
      const nuevo = await puente.conectarLector({
        listen: listen as never,
        invoke,
        post: m.postear,
        reunionId: m.idParaTexto,
        device,
        alLector: m.alLector,
      })
      soltarLector = nuevo
      m.fijarLector(nuevo)
    }
    await m.alReconectar()
  } catch (e) {
    lectorReunionDe = ''
    console.warn('[reunion] no se pudo conectar el lector', e)
  }
}

enganchar({
  // dialogo carga motion, que necesita el navegador.
  onPermisos: (pedidos: PedidoPermiso[]) => {
    void import('./permisos').then((m) => m.actualizarPedidos(pedidos))
    void import('./dialogo').then((m) => m.onPermisosPedidos(pedidos))
  },
  onNavegador: (orden, device) => {
    const invoke = window.__TAURI__?.core?.invoke
    const o = opcionesArranque()
    if (o.pcNudo !== true || o.vistaReunion || typeof invoke !== 'function') return
    void Promise.all([import('../lib/navegadorPcPuente'), import('../lib/pcPuente')]).then(([m, pc]) => {
      if (frenarNavegadorDe !== device) {
        frenarNavegadorDe = device
        void m
          .escucharFrenarNavegador(device, { listen: window.__TAURI__?.event?.listen, post: pc.postJson })
          .then((ok) => {
            if (!ok && frenarNavegadorDe === device) frenarNavegadorDe = ''
          })
      }
      const ord = m.normalizarOrdenNavegador(orden)
      if (ord) void m.atenderOrdenNavegador(ord, device, { invoke, post: pc.postJson })
    }).catch((e) => console.warn('[navegador] no se pudo cargar el puente', e))
  },
  onReunion: (evento, data, device) => {
    if (opcionesArranque().pcNudo !== true) return
    void import('./reunion').then((m) => {
      m.fijarDevice(device)
      m.aplicarServidor(evento, data)
    })
  },
  onPcListo: (device) => {
    const o = opcionesArranque()
    if (o.pcNudo !== true) return
    void conectarReunion(device)
  },
  abrirVivo: (paneId, titulo) => void import('./terminalVivo').then((m) => m.abrirVivo(paneId, titulo)),
})
