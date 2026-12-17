import { crearUsoVistas, type DetalleVista, type NombreVista } from '../lib/usoVistas'
import { telemetriaVistas } from './app'

const uso = crearUsoVistas({
  enviar: (vistas) => telemetriaVistas(vistas),
  ahora: () => Date.now(),
  programar: (fn, ms) => setTimeout(fn, ms),
  cancelar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
})

export const registrarUso = (nombre: NombreVista, detalle?: DetalleVista) => uso.registrar(nombre, detalle)
export const vaciarUso = () => uso.vaciar()

