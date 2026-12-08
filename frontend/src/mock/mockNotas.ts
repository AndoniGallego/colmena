import { tx } from './tx'
import { ApiError, type Api, type Nota } from '../api/types'

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

function ejemplo(): Nota[] {
  return [
    { id: 'n1', tipo: 'recordatorio', texto: tx('Revisar el MR del checkout con cuotas antes de mañana', 'Review the installments checkout MR before tomorrow'), hecha_at: null, creada_at: hace(20), editada_at: hace(20), origen: null },
    { id: 'n2', tipo: 'recordatorio', texto: tx('Probar la lista de compras desde la PC', 'Try the shopping list from the PC'), hecha_at: hace(30), creada_at: hace(300), editada_at: hace(30), origen: null },
    { id: 'n3', tipo: 'apunte', texto: tx('El puerto 8080 de la tienda local solo responde por el túnel, no por la red del café', 'Port 8080 of the local store only answers through the tunnel, not on the cafe network'), hecha_at: null, creada_at: hace(600), editada_at: hace(600), origen: null },
    { id: 'n4', tipo: 'apunte', texto: tx('Acordarse de preguntarle a Bruno por el flujo de pedidos', 'Remember to ask Bruno about the order flow'), hecha_at: null, creada_at: hace(1500), editada_at: hace(1500), origen: { sid: '5f0c2a71-8e4b-4d0a-9a51-2c7e3b9d1f64', nombre: tx('Entorno local de la tienda', 'Local store environment'), ts: hace(1500) } },
  ]
}

export function createMockNotas(): Pick<Api, 'listarNotas' | 'crearNota' | 'editarNota' | 'borrarNota'> {
  let lista = ejemplo()
  let version = 1
  let seq = 4
  const pend = () => lista.filter((n) => n.tipo === 'recordatorio' && !n.hecha_at).length
  const buscar = (id: string) => {
    const n = lista.find((x) => x.id === id)
    if (!n) throw new ApiError(404, tx('Nota no encontrada', 'Note not found'))
    return n
  }
  return {
    listarNotas: async () => ({ notas: lista.map((n) => ({ ...n })), pendientes: pend(), version }),
    crearNota: async (b) => {
      const ahora = new Date().toISOString()
      const n: Nota = { id: `n${++seq}`, tipo: b.tipo, texto: b.texto, hecha_at: null, creada_at: ahora, editada_at: ahora, origen: b.origen ?? null }
      lista = [...lista, n]
      version++
      return { ...n }
    },
    editarNota: async (id, b) => {
      const n = buscar(id)
      const tipo = b.tipo ?? n.tipo
      const hecha_at = tipo === 'apunte' ? null : b.hecha === undefined ? n.hecha_at : b.hecha ? new Date().toISOString() : null
      const nueva: Nota = { ...n, tipo, texto: b.texto ?? n.texto, hecha_at, editada_at: new Date().toISOString() }
      lista = lista.map((x) => (x.id === id ? nueva : x))
      version++
      return { ...nueva }
    },
    borrarNota: async (id) => {
      buscar(id)
      lista = lista.filter((x) => x.id !== id)
      version++
    },
  }
}
