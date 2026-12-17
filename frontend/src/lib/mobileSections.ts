export type MobileView = 'board' | 'mrs' | 'biblioteca' | (string & {})

/** Orden de tabs en celu; sin MRs si no están habilitados. Las secciones extra van después de MRs y antes de la Biblioteca. */
export function mobilePageOrder(mrsHabilitado: boolean, extras: { id: string }[] = []): MobileView[] {
  return ['board', ...(mrsHabilitado ? ['mrs'] : []), ...extras.map((e) => e.id), 'biblioteca']
}

export function mobilePageIndex(order: MobileView[], view: MobileView): number {
  const i = order.indexOf(view)
  return i >= 0 ? i : 0
}
