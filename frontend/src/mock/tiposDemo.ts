export type RutaDemo = {
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE'
  patron: RegExp
  responder: (m: RegExpMatchArray, cuerpo: unknown, url: URL) => unknown | Response
}
