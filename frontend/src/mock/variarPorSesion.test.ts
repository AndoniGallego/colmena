// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createMockApi } from './mockApi'
import { mockCambios } from './mockCambios'
import { semilla } from './variarPorSesion'

const SIDS = ['mock-w1-p1', 'mock-wC-p1', 'mock-wC-p2', 'mock-wC-p3', 'mock-wP-p1', 'mock-w5-pF', 'mock-wS-p1']

describe('el mock varía por sesión', () => {
  it('semilla es estable y distingue sesiones', () => {
    expect(semilla('mock-wC-p2')).toBe(semilla('mock-wC-p2'))
    expect(new Set(SIDS.map(semilla)).size).toBe(SIDS.length)
  })

  it('la tira de subagentes no es igual en todas las sesiones', async () => {
    const api = createMockApi(() => {})
    const listas = await Promise.all(SIDS.map((s) => api.getSubagentes(s)))
    const firmas = new Set(listas.map((l) => JSON.stringify(l.map((x) => x.id))))
    expect(firmas.size).toBeGreaterThan(2)
    expect(listas[0]).toHaveLength(3)
  })

  it('los Cambios no dan el mismo total en todas las sesiones', async () => {
    const totales = await Promise.all(SIDS.map(async (s) => (await mockCambios(s)).archivos_total))
    expect(new Set(totales).size).toBeGreaterThan(1)
    expect(totales[0]).toBe(4)
    for (const [i, s] of SIDS.entries()) expect((await mockCambios(s)).archivos).toHaveLength(totales[i])
  })
})

describe('la Biblioteca de la demo', () => {
  it('atribuye a la sesión principal lo que su chat produce (diagramas y capturas)', async () => {
    const { createMockLibrary, MOCK_LIB_IDS } = await import('./mockLibrary')
    const lib = createMockLibrary()
    const ids = [MOCK_LIB_IDS.secuencia, MOCK_LIB_IDS.mensaje, MOCK_LIB_IDS.bife, MOCK_LIB_IDS.llano, MOCK_LIB_IDS.diagramaArq, MOCK_LIB_IDS.diagramaChico, MOCK_LIB_IDS.captura1, MOCK_LIB_IDS.captura7]
    for (const id of ids) expect(lib.item(id).session_id).toBe('mock-w1-p1')
  })
})
