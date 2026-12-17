import type { TrabajadorCursor } from '../api/cursorApi'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

const RAIZ = '/home/usuario/proyectos'
const PROYECTOS = ['tienda-demo', 'api-pagos-demo', 'blog-estatico', 'app-recetas']
const HEX = (n: number) => n.toString(16).padStart(32, '0')
const seg = () => Math.floor(Date.now() / 1000)

const trabajadoresIniciales = (): TrabajadorCursor[] => {
  const base = seg()
  return [
    {
      id: HEX(0xd1), nombre: tx('Actualizar dependencias', 'Update dependencies'), estado: 'corriendo', ruta: `${RAIZ}/api-pagos-demo-copia`, rama: 'chore/dependencias', base: 'main',
      inicio: base - 420, fin: null, codigo: null, archivos: ['package.json'], resumen: '', pedido: tx('Listá las dependencias desactualizadas.', 'List the outdated dependencies.'),
      origen: { tipo: 'claude', nombre: tx('Tienda plugins', 'Plugins shop') }, log_recortado: false, ia: 'cursor', tipo: 'obrera',
    },
    {
      id: HEX(0xd2), nombre: tx('Arreglar el formulario de contacto', 'Fix the contact form'), estado: 'ok', ruta: `${RAIZ}/blog-estatico-copia`, rama: 'fix/formulario', base: 'main',
      inicio: base - 5400, fin: base - 4200, codigo: 0, archivos: ['src/contacto.ts', 'src/contacto.test.ts'], resumen: tx('Validé el correo antes de enviar y agregué un test.', 'Validated the email before sending and added a test.'),
      pedido: tx('El formulario deja enviar correos vacíos.', 'The form lets empty emails through.'), origen: { tipo: 'manual' }, log_recortado: false, ia: 'cursor', tipo: 'obrera',
    },
  ]
}

const LOG = (t: TrabajadorCursor) =>
  t.estado === 'ok'
    ? tx('Leyendo el formulario…\nAgregué la validación.\nCorrí los tests: todos en verde.\nListo.', 'Reading the form...\nAdded the validation.\nRan the tests: all green.\nDone.')
    : tx('Leyendo package.json…\nBuscando versiones nuevas…\nPreparando el cambio.', 'Reading package.json...\nLooking for newer versions...\nPreparing the change.')

export function rutasCursor(): RutaDemo[] {
  let trabajadores = trabajadoresIniciales()

  return [
    { metodo: 'GET', patron: /^\/api\/terminales\/carpetas$/, responder: () => ({
      carpetas: PROYECTOS.map((nombre) => ({ ruta: `${RAIZ}/${nombre}`, nombre, repo: true })),
      grupos: [],
    }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/estado$/, responder: () => ({
      disponible: true, corriendo: trabajadores.filter((t) => t.estado === 'corriendo').length, max_simultaneos: 3, disponibles: { cursor: true, claude: true },
    }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/trabajadores$/, responder: () => ({ trabajadores }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/trabajadores\/([a-f0-9]{32})\/log$/, responder: (m) => {
      const t = trabajadores.find((x) => x.id === m[1])
      return { texto: t ? LOG(t) : '' }
    } },
    { metodo: 'POST', patron: /^\/api\/cursor\/trabajadores\/([a-f0-9]{32})\/cancelar$/, responder: (m) => {
      trabajadores = trabajadores.map((t) => (t.id === m[1] && t.estado === 'corriendo' ? { ...t, estado: 'cancelado', fin: seg(), codigo: null } : t))
      return { ok: true }
    } },
  ]
}
