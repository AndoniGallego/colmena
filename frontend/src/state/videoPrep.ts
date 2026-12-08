import type { VideoEstado } from '../api/types'

export type { VideoEstado }

const abortado = () => new DOMException('aborted', 'AbortError')

function pausaReal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((res, rej) => {
    const t = setTimeout(res, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), rej(abortado())), { once: true })
  })
}

/** Asks the server how the video preparation goes until it is ready; rejects with the server's reason. */
export async function esperarVideo(
  id: string,
  onProgress: (p: number) => void,
  signal: AbortSignal,
  get: (id: string, signal: AbortSignal) => Promise<VideoEstado>,
  pausa: (ms: number, signal: AbortSignal) => Promise<void> = pausaReal,
): Promise<void> {
  for (let vuelta = 0; ; vuelta++) {
    if (signal.aborted) throw abortado()
    const e = await get(id, signal)
    if (e.estado === 'error') throw new Error(e.error || 'error')
    onProgress(e.progreso)
    if (e.estado === 'listo') return
    // Arranca rápido para que el progreso se vea vivo y después espacia: un video largo tarda minutos.
    await pausa(Math.min(800 + vuelta * 400, 4000), signal)
    if (signal.aborted) throw abortado()
  }
}
