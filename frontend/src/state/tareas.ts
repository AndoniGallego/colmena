import { ref } from 'vue'

export const tareasOpen = ref(false)
let pushed = false

export function openTareas(): void {
  if (tareasOpen.value) return
  history.pushState({ ...(history.state ?? {}), orqTareas: true }, '')
  pushed = true
  tareasOpen.value = true
}

export function closeTareas(): void {
  if (!tareasOpen.value) return
  if (pushed && history.state?.orqTareas) history.back()
  else {
    pushed = false
    tareasOpen.value = false
  }
}

/** Al perder la sesión: cierra sin tocar el historial. */
export function resetTareas(): void {
  tareasOpen.value = false
  pushed = false
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (tareasOpen.value && !history.state?.orqTareas) {
      tareasOpen.value = false
      pushed = false
    }
  })
}
