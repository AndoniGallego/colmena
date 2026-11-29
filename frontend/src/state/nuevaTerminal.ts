import { ref } from 'vue'

/** Hoja «Nueva terminal»: la abren el botón del tablero y el buscador Ctrl+K. */
export const nuevaAbierta = ref(false)
export const nuevaGrupo = ref<string | undefined>(undefined)

export function abrirNuevaTerminal(grupo?: string): void {
  nuevaGrupo.value = grupo
  nuevaAbierta.value = true
}
