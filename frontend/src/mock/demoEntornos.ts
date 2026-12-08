import type { Entorno } from '../api/entornosApi'
import type { RutaDemo } from './tiposDemo'

const entornos = (): Entorno[] => [
  {
    nombre: 'tienda-demo',
    carpeta: '/home/usuario/proyectos/tienda-demo',
    principal: 8080,
    puertos: [
      { puerto: 8080, servicio: 'web', puerto_contenedor: 80, abrible: true },
      { puerto: 3306, servicio: 'db', puerto_contenedor: 3306, abrible: false },
    ],
    salud: 'verde',
    apagado: false,
    servicios: [
      { servicio: 'web', estado: 'corriendo', codigo: null, hace_s: 5400 },
      { servicio: 'db', estado: 'corriendo', codigo: null, hace_s: 5400 },
    ],
  },
  {
    nombre: 'api-pagos-demo',
    carpeta: '/home/usuario/proyectos/api-pagos-demo',
    principal: 8090,
    puertos: [
      { puerto: 8090, servicio: 'api', puerto_contenedor: 8000, abrible: true },
      { puerto: 6379, servicio: 'cache', puerto_contenedor: 6379, abrible: false },
    ],
    salud: 'rojo',
    apagado: false,
    servicios: [
      { servicio: 'api', estado: 'corriendo', codigo: null, hace_s: 1200 },
      { servicio: 'cache', estado: 'caido', codigo: 137, hace_s: 300 },
    ],
  },
]

const RESPUESTA = JSON.stringify({ estado: 'ok', version: '1.4.2' })

const limites = () => {
  const ahora = Date.now()
  return {
    five_hour: { pct: 40, resets_at: new Date(ahora + 2.5 * 3_600_000).toISOString(), vencido: false },
    seven_day: { pct: 65, resets_at: new Date(ahora + 3.2 * 86_400_000).toISOString(), vencido: false },
    actualizado: new Date(ahora - 45_000).toISOString(),
    edad_s: 45,
  }
}

export function rutasEntornos(): RutaDemo[] {
  return [
    { metodo: 'GET', patron: /^\/api\/entornos$/, responder: () => ({ entornos: entornos(), error: null }) },
    {
      metodo: 'POST',
      patron: /^\/api\/entornos\/probar$/,
      responder: () => ({
        codigo: 200,
        ms: 38,
        tipo: 'application/json',
        encabezados: [['content-type', 'application/json']],
        cuerpo: RESPUESTA,
        bytes: RESPUESTA.length,
        truncado: false,
      }),
    },
    { metodo: 'GET', patron: /^\/api\/uso\/limites$/, responder: () => limites() },
  ]
}
