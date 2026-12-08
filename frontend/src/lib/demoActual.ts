import { esDemo } from './modoDemo'

/** Build con `VITE_DEMO=1`: sin backend, con datos de ejemplo. */
export const DEMO = esDemo(import.meta.env.VITE_DEMO)

/** En demo ningún `fetch` sale a la red: `main.ts` le pasa el router de demo (import dinámico) y lo que no tenga ruta recibe un 404. */
export function bloquearRedEnDemo(win: { fetch: typeof fetch }, f: typeof fetch): void {
  win.fetch = f
}
