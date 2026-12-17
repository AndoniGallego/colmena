import { pedirCrudo } from '../api/cliente'

/** `invoke` de Tauri: los puentes de la app de Windows reciben esto para poder probarse sin la app. */
export type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
export type Post = (url: string, body: unknown) => Promise<unknown>

export async function postJson(url: string, body: unknown): Promise<void> {
  await pedirCrudo(url, { method: 'POST', body: JSON.stringify(body) })
}
