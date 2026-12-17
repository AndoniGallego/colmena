import { t } from '../i18n'

const MARCA = '<<<DATOS EXTERNOS'

/** Comienzos de los avisos que arma el backend (mrs, mrs_auto, mrs_api, avisos_origen, cursor_runner, copia_aparte).
 * Anclados al principio: así se pliegan aunque no traigan bloque de datos externos. */
const POR_TIPO: [RegExp, string][] = [
  [/^Colmena: terminó el Revisor/, 'chat.msg.avisoRevisor'],
  [/^Colmena: falló un job del pipeline del MR !(\d+)\./, 'chat.msg.avisoJob'],
  [/^Colmena: falló el pipeline del MR !(\d+)\./, 'chat.msg.avisoPipeline'],
  [/^Colmena: hay (?:un comentario|comentarios nuevos) en el MR !(\d+)\./, 'chat.msg.avisoComentario'],
  [/^Colmena: el MR !(\d+) tiene conflictos con /, 'chat.msg.avisoConflicto'],
  [/^Colmena: seguí con el MR !(\d+): revisá su estado en GitLab/, 'chat.msg.avisoSeguirMr'],
  [/^Actualizá el MR !(\d+) con los últimos cambios de la rama: push y descripción si hace falta\./, 'chat.msg.avisoActualizarMr'],
  [/^Colmena: la copia aparte (\S+)/, 'chat.msg.avisoCopia'],
  [new RegExp('^Colmena: (?:tu pedido (?:de pestaña|de tarea|de abeja|de Obrera|para cerrar) |no se puede cerrar Colmena |'
    + 'esa sesión comparte la pestaña |eso no se puede cerrar desde un pedido|no cerré lo que pediste |'
    + 'no se cerró lo que pediste |es el repo de Colmena y ahí no acepta |esa carpeta no está entre las que permite)'),
  'chat.msg.avisoPedido'],
]

const HIJA = /^Colmena: (?:la sesión «[^»]{1,200}» que pediste (?:terminó|se trabó)\. |terminó la [^«]{1,60}«)/

/** Mensaje automático de Colmena a una sesión: un aviso conocido, o «Colmena: » con un bloque de datos externos. */
export function esAvisoColmena(texto: string | null | undefined): boolean {
  if (!texto) return false
  if (texto.startsWith('Colmena: ') && texto.includes(MARCA)) return true
  return HIJA.test(texto) || POR_TIPO.some(([re]) => re.test(texto))
}

/** Línea corta del aviso («Aviso: «X» terminó»); sin nombre o verbo reconocibles, una línea genérica. */
export function resumenAviso(texto: string): string {
  const corte = texto.indexOf(MARCA)
  const cabeza = corte >= 0 ? texto.slice(0, corte) : texto
  const tipo = avisoPorTipo(cabeza)
  if (tipo) return tipo
  const nombre = /«([^»]{1,200})»/.exec(cabeza)?.[1]?.trim()
  if (nombre) {
    if (/que pediste se trabó/.test(cabeza)) return t('chat.msg.avisoTrabo', { n: nombre })
    if (/^Colmena: (la sesión «[^»]*» que pediste )?terminó/.test(cabeza)) return t('chat.msg.avisoTermino', { n: nombre })
  }
  return t('chat.msg.aviso')
}

function avisoPorTipo(cabeza: string): string | null {
  for (const [re, clave] of POR_TIPO) {
    const m = re.exec(cabeza)
    if (m) return t(clave, { n: m[1] ?? '' })
  }
  return null
}
