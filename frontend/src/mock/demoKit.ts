import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

const REGLAS = () => [
  { id: 'idioma', titulo: tx('Idioma de trabajo', 'Working language'), proposito: tx('Cómo se habla con la persona y qué va tal cual en el código.', 'How to talk to the person and what stays untouched in code.') },
  { id: 'contexto', titulo: tx('Umbral de contexto', 'Context threshold'), proposito: tx('Cuándo guardar lo hecho y cuándo compactar la sesión.', 'When to save progress and when to compact the session.') },
  { id: 'revisor', titulo: tx('Revisor independiente', 'Independent reviewer'), proposito: tx('Una segunda mirada antes de cerrar un tramo con lógica de negocio.', 'A second pair of eyes before closing a stretch that changes business logic.') },
  { id: 'commits', titulo: tx('Commits chicos', 'Small commits'), proposito: tx('Un cambio por commit, con mensaje que explique el porqué.', 'One change per commit, with a message that explains why.') },
  { id: 'webs', titulo: tx('Leer páginas web', 'Reading web pages'), proposito: tx('Qué hacer cuando un sitio bloquea o pide un login.', 'What to do when a site blocks access or asks for a login.') },
]

const SKILLS = () => [
  { id: 'diseno-ui', nombre: 'diseno-ui', que_hace: tx('Revisa y pule interfaces para celular y escritorio.', 'Reviews and polishes interfaces for phone and desktop.') },
  { id: 'romper-ui', nombre: 'romper-ui', que_hace: tx('Prueba una pantalla con los peores datos realistas.', 'Tries a screen with the worst realistic data.') },
  { id: 'diagramas', nombre: 'diagramas', que_hace: tx('Dibuja arquitecturas, secuencias y procesos.', 'Draws architectures, sequences and processes.') },
  { id: 'tablero', nombre: 'tablero', que_hace: tx('Muestra el tablero de sesiones y pasa contexto entre ellas.', 'Shows the session board and hands context between sessions.') },
  { id: 'chrome', nombre: 'chrome', que_hace: tx('Abre un navegador aparte para probar páginas.', 'Opens a separate browser to test pages.') },
  { id: 'respaldo', nombre: 'respaldo', que_hace: tx('Pide abrir pestañas cuando falta la herramienta.', 'Asks to open tabs when the tool is missing.') },
]

const HOOKS = () => [
  { id: 'guardia-bash', nombre: 'guardia-bash', que_hace: tx('Frena comandos peligrosos antes de correrlos.', 'Stops dangerous commands before they run.') },
  { id: 'aviso-fin', nombre: 'aviso-fin', que_hace: tx('Avisa cuando una sesión termina un tramo.', 'Notifies when a session finishes a stretch.') },
  { id: 'umbral', nombre: 'umbral', que_hace: tx('Recuerda guardar el trabajo al llegar al umbral de contexto.', 'Reminds to save work when the context threshold is reached.') },
]

const TEXTO_REGLA = (id: string): string =>
  tx(
    `# ${REGLAS().find((r) => r.id === id)?.titulo ?? id}\n\nRegla de ejemplo de la demo.\n\n- Es corta y se lee en un minuto.\n- Vive en la Biblioteca y la leen todas las sesiones.\n- Se cambia desde acá, sin tocar archivos a mano.`,
    `# ${REGLAS().find((r) => r.id === id)?.titulo ?? id}\n\nExample rule from the demo.\n\n- It is short and takes a minute to read.\n- It lives in the Library and every session reads it.\n- It is changed from here, no hand-editing files.`,
  )

export function rutasKit(): RutaDemo[] {
  return [
    { metodo: 'GET', patron: /^\/api\/kit$/, responder: () => ({ estado: { al_dia: true, problemas: [] }, reglas: REGLAS(), skills: SKILLS(), hooks: HOOKS() }) },
    { metodo: 'GET', patron: /^\/api\/kit\/regla\/([^/]+)$/, responder: (m) => ({ texto: TEXTO_REGLA(decodeURIComponent(m[1])) }) },
    { metodo: 'POST', patron: /^\/api\/kit\/arreglar$/, responder: () => ({ ok: true, error: '', estado: { al_dia: true, problemas: [] } }) },
  ]
}
