import { t } from '../i18n'

/** Nombre y para qué sirve cada ícono de la barra: los usan el cartel rápido y el menú ⋯ del celu. */
const accion = (clave: string) => ({
  get nombre() {
    return t(`compartido.barra.${clave}.nombre`)
  },
  get desc() {
    return t(`compartido.barra.${clave}.desc`)
  },
})
const soloDesc = (clave: string) => ({
  get desc() {
    return t(`compartido.barra.${clave}.desc`)
  },
})

export const ACCIONES_BARRA = {
  ajustes: accion('ajustes'),
  entornos: accion('entornos'),
  kit: accion('kit'),
  navegador: accion('navegador'),
  tareas: accion('tareas'),
  limpiar: accion('limpiar'),
  salir: accion('salir'),
  avisos: accion('avisos'),
  tema: soloDesc('tema'),
  conexion: soloDesc('conexion'),
}

export type Cartel = { nombre: string; desc: string }
