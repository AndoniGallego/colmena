import { diarioMock } from './mockDiario'
import type { RutaDemo } from './tiposDemo'

export function rutasDiario(): RutaDemo[] {
  return [
    { metodo: 'GET', patron: /^\/api\/diario$/, responder: () => diarioMock('normal') },
    { metodo: 'POST', patron: /^\/api\/diario\/refrescar$/, responder: () => diarioMock('normal') },
    { metodo: 'POST', patron: /^\/api\/diario\/buen-dia$/, responder: () => ({ ok: true }) },
    { metodo: 'GET', patron: /^\/api\/notch\/destino$/, responder: () => ({ session_id: 'sesion-pagos' }) },
  ]
}
