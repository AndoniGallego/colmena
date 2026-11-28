import type { NodoTipo } from './diagrama'

/** Icons drawn from the node type, in Icon.vue's stroke style (24x24, round caps). The `icono` emoji of old diagrams is ignored. */
export type IconoDiagrama = 'persona' | 'app' | 'servicio' | 'datos' | 'externo' | 'nota'

export const ICONO_PATHS: Record<IconoDiagrama, string[]> = {
  persona: ['M12 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Z', 'M5 20c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5'],
  app: ['M6.5 4.5h11A2.5 2.5 0 0 1 20 7v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17V7a2.5 2.5 0 0 1 2.5-2.5Z', 'M4 9h16', 'M7 6.8h.01M9.5 6.8h.01'],
  servicio: [
    'M6 4h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'M6 13h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z',
    'M8 7.5h.01M8 16.5h.01',
  ],
  datos: ['M5 6c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5S5 7.4 5 6Z', 'M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6', 'M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5'],
  externo: ['M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z', 'M4 12h16', 'M12 4c2.2 2.2 3.3 4.9 3.3 8s-1.1 5.8-3.3 8c-2.2-2.2-3.3-4.9-3.3-8S9.8 6.2 12 4Z'],
  nota: ['M6 4h9l4 4v12H6Z', 'M15 4v4h4', 'M9 12h6M9 16h4'],
}

/** The icon a node type gets; boxes and decisions go without one. */
export function iconoDeTipo(tipo: NodoTipo): IconoDiagrama | '' {
  return tipo in ICONO_PATHS ? (tipo as IconoDiagrama) : ''
}

export const pathsIcono = (k: string): string[] => ICONO_PATHS[k as IconoDiagrama] ?? []
