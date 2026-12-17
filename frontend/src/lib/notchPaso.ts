import type { Paso } from '../api/types'
import { t } from '../i18n'

export interface PasoEnPalabras {
  texto: string
  avance: string | null
  falla: boolean
}

const nombreDeArchivo = (ruta: string) => ruta.split(/[\\/]/).filter(Boolean).pop() ?? ruta

function deHerramienta(nombre: string, resumen: string): string {
  const arg = resumen.trim()
  const conArg = (clave: string, param: string, valor: string) => t(`notch.paso.${clave}`, { [param]: valor })
  if (nombre.startsWith('mcp__')) {
    const srv = nombre.split('__')[1]
    return srv ? t('notch.paso.usa', { nombre: srv }) : t('notch.paso.usa', { nombre })
  }
  switch (nombre) {
    case 'Bash':
      if (arg) return conArg('corre', 'cmd', arg)
      break
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
      if (arg) return conArg('edita', 'archivo', nombreDeArchivo(arg))
      break
    case 'Read':
      if (arg) return conArg('lee', 'archivo', nombreDeArchivo(arg))
      break
    case 'Grep':
    case 'Glob':
      if (arg) return conArg('busca', 'texto', arg)
      break
    case 'Task':
    case 'Agent':
      return t('notch.paso.delego')
    case 'WebFetch':
    case 'WebSearch':
      return t('notch.paso.web')
  }
  return t('notch.paso.usa', { nombre })
}

/** Lo último que hace una sesión, en una frase corta para el notch abierto. */
export function pasoEnPalabras(p: Paso | null, linea: string, subagentes: number): PasoEnPalabras {
  let texto = linea
  let avance: string | null = null
  let falla = false
  if (p) {
    avance = p.avance ?? null
    falla = p.falla === true
    texto = p.fuente === 'herramienta' && p.herramienta ? deHerramienta(p.herramienta, p.texto) : p.texto
  }
  if (subagentes > 0) texto = `${texto} · ${t('notch.paso.ag', { n: subagentes }, subagentes)}`
  return { texto, avance, falla }
}
