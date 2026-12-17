/** Se avisa al servidor si el chat está abierto, a la vista y hay termino o la sesión quedó en done. */
export function shouldMarkSeen(opts: {
  termino: boolean | undefined
  status?: string
  sessionOpen: boolean
  visible: boolean
}): boolean {
  const { termino, status, sessionOpen, visible } = opts
  return sessionOpen && visible && (!!termino || status === 'done')
}
