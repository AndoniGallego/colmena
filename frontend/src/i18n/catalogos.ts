import esComun from './es/comun'
import enComun from './en/comun'
import esAjustes from './es/ajustes'
import enAjustes from './en/ajustes'
import esTablero from './es/tablero'
import enTablero from './en/tablero'
import esHojas from './es/hojas'
import enHojas from './en/hojas'
import esChat from './es/chat'
import enChat from './en/chat'
import esTarjetas from './es/tarjetas'
import enTarjetas from './en/tarjetas'
import esSecciones from './es/secciones'
import enSecciones from './en/secciones'
import esBiblioteca from './es/biblioteca'
import enBiblioteca from './en/biblioteca'
import esCambios from './es/cambios'
import enCambios from './en/cambios'
import esTerminales from './es/terminales'
import enTerminales from './en/terminales'
import esHoras from './es/horas'
import enHoras from './en/horas'
import esCompartido from './es/compartido'
import enCompartido from './en/compartido'
import esNotch from './es/notch'
import enNotch from './en/notch'

/**
 * Un archivo por pantalla o grupo en es/ y en/, con las mismas claves. es es el texto de siempre.
 * Cada grupo usa su propio prefijo de primer nivel (tablero., chat., ...) para no pisar a otro.
 * Sintaxis de vue-i18n: {x} es un valor, '|' separa plurales; '@', '{', '}', '|' y '$' literales van como {'@'}.
 */
export const es = { ...esComun, ...esAjustes, ...esTablero, ...esHojas, ...esChat, ...esTarjetas, ...esSecciones, ...esBiblioteca, ...esCambios, ...esTerminales, ...esCompartido, ...esHoras, ...esNotch }
export const en: typeof es = { ...enComun, ...enAjustes, ...enTablero, ...enHojas, ...enChat, ...enTarjetas, ...enSecciones, ...enBiblioteca, ...enCambios, ...enTerminales, ...enCompartido, ...enHoras, ...enNotch }
