import type { WebSocketLike } from './vivo'

export type FabricaSocket = (url: string) => WebSocketLike

const porDefecto: FabricaSocket = (url) => new WebSocket(url) as unknown as WebSocketLike

let fabrica: FabricaSocket = porDefecto

export function crearSocketVivo(url: string): WebSocketLike {
  return fabrica(url)
}

export function usarFabricaSocket(f: FabricaSocket | null): void {
  fabrica = f ?? porDefecto
}
