import type { PedidoPermiso } from '../api/types'
import { enganchar, opcionesArranque } from './app'

/**
 * Reacciones del arranque a eventos del servidor que cargan módulos de state/ que leen app.ts.
 * Se registran desde main.ts; los imports son diferidos para no cargar motion ni el puente de
 * Windows hasta que haga falta.
 */

let salirNudoDe = ''
let frenarNavegadorDe = ''
let lectorReunionDe = ''
let atajosPcDe = ''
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

/** Con la app de Windows: manda el informe de atajos y, una vez por device, escucha los cambios hechos en la PC. */
async function conectarAtajosPc(device: string) {
  const invoke = window.__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') return
  try {
    const [m, nudo] = await Promise.all([import('../lib/atajosPcPuente'), import('../lib/nudoPuente')])
    const deps = { invoke, post: nudo.postJson }
    await m.informarAtajosPc(device, deps)
    if (atajosPcDe !== device) {
      atajosPcDe = device
      if (!(await m.escucharCambiosAtajosPc(device, { ...deps, listen: window.__TAURI__?.event?.listen }))) atajosPcDe = ''
    }
  } catch (e) {
    atajosPcDe = ''
    console.warn('[atajos-pc] no se pudo conectar', e)
  }
}

enganchar({
  onNotas: (d) => void import('./notas').then((m) => m.onNotas(d)).catch(() => undefined),
  cargarNotas: () => void import('./notas').then((m) => m.cargarNotas()).catch(() => undefined),
  // dialogo carga motion, que necesita el navegador.
  onPermisos: (pedidos: PedidoPermiso[]) => {
    void import('./permisos').then((m) => m.actualizarPedidos(pedidos))
    void import('./dialogo').then((m) => m.onPermisosPedidos(pedidos))
  },
  onNudo: (orden, device) => {
    const invoke = window.__TAURI__?.core?.invoke
    const o = opcionesArranque()
    if (o.pcNudo !== true || o.vistaReunion || typeof invoke !== 'function') return
    void import('../lib/nudoPuente').then((m) => {
      if (salirNudoDe !== device) {
        salirNudoDe = device
        void m
          .escucharSalirNudo(device, { listen: window.__TAURI__?.event?.listen, post: m.postJson })
          .then((ok) => {
            if (!ok && salirNudoDe === device) salirNudoDe = ''
          })
      }
      const ord = m.normalizarOrdenNudo(orden)
      if (ord) void m.atenderOrdenNudo(ord, device, { invoke, post: m.postJson })
    }).catch((e) => console.warn('[nudo] no se pudo cargar el puente', e))
  },
  onNavegador: (orden, device) => {
    const invoke = window.__TAURI__?.core?.invoke
    const o = opcionesArranque()
    if (o.pcNudo !== true || o.vistaReunion || typeof invoke !== 'function') return
    void Promise.all([import('../lib/navegadorPcPuente'), import('../lib/nudoPuente')]).then(([m, nudo]) => {
      if (frenarNavegadorDe !== device) {
        frenarNavegadorDe = device
        void m
          .escucharFrenarNavegador(device, { listen: window.__TAURI__?.event?.listen, post: nudo.postJson })
          .then((ok) => {
            if (!ok && frenarNavegadorDe === device) frenarNavegadorDe = ''
          })
      }
      const ord = m.normalizarOrdenNavegador(orden)
      if (ord) void m.atenderOrdenNavegador(ord, device, { invoke, post: nudo.postJson })
    }).catch((e) => console.warn('[navegador] no se pudo cargar el puente', e))
  },
  onAtajosPcPedido: (pedido, device) => {
    const invoke = window.__TAURI__?.core?.invoke
    const o = opcionesArranque()
    if (o.pcNudo !== true || o.vistaReunion || typeof invoke !== 'function') return
    void Promise.all([import('../lib/atajosPcPuente'), import('../lib/nudoPuente')]).then(([m, nudo]) => {
      const p = m.normalizarPedidoAtajosPc(pedido)
      if (p) void m.atenderPedidoAtajosPc(p, device, { invoke, post: nudo.postJson })
    }).catch((e) => console.warn('[atajos-pc] no se pudo cargar el puente', e))
  },
  onAtajosPc: (data) => void import('./atajosPc').then((m) => m.aplicarAtajosPc(data)).catch((e) => console.warn('[atajos-pc] no se pudo aplicar el informe', e)),
  onReunion: (evento, data, device) => {
    if (opcionesArranque().pcNudo !== true) return
    void import('./reunion').then((m) => {
      m.fijarDevice(device)
      m.aplicarServidor(evento, data)
    })
  },
  onGuia: (data, device) => {
    const o = opcionesArranque()
    if (o.pcNudo !== true || o.vistaReunion) return
    void import('./guia').then((m) => {
      m.fijarDevice(device)
      void m.aplicarServidorGuia(data)
    })
  },
  onPcListo: (device) => {
    const o = opcionesArranque()
    if (o.pcNudo !== true) return
    void conectarReunion(device)
    if (!o.vistaReunion) void conectarAtajosPc(device)
    if (!o.vistaReunion) void import('./guia').then((m) => m.fijarDevice(device))
  },
  abrirVivo: (paneId, titulo) => void import('./terminalVivo').then((m) => m.abrirVivo(paneId, titulo)),
})
