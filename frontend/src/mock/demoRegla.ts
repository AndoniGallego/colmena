import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

/** «Que no se repita» en la demo: arma un borrador de regla y lo da por guardado sin escribir nada. */
export function rutasRegla(): RutaDemo[] {
  let n = 0
  const id = () => (++n).toString(16).padStart(32, '0')
  return [
    {
      metodo: 'POST', patron: /^\/api\/regla-error\/proponer$/,
      responder: (_m, cuerpo) => {
        const c = cuerpo as { detalle?: unknown }
        const detalle = typeof c.detalle === 'string' ? c.detalle.slice(0, 120) : ''
        return {
          id: id(),
          tipo: 'regla',
          titulo: tx('No repetir este error', "Don't repeat this mistake"),
          texto: tx(`Antes de repetirlo, revisá esto: ${detalle}`, `Before doing it again, check this: ${detalle}`),
          patron: '',
          mensaje: '',
          destino: 'kit',
          tiene_repo: true,
        }
      },
    },
    { metodo: 'POST', patron: /^\/api\/regla-error\/[a-f0-9]{32}\/aprobar$/, responder: () => ({ archivo: 'kit/reglas/trabajo/no-repetir.md' }) },
    { metodo: 'POST', patron: /^\/api\/regla-error\/[a-f0-9]{32}\/rechazar$/, responder: () => ({ ok: true }) },
  ]
}
