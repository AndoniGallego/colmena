// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeMr } from '../api/mrsApi'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

const { cuentaCampana } = await import('./centroActividad')
const { mrs } = await import('./mrs')

const mr = (ref: string, sinVer: number) =>
  normalizeMr({
    ref, project_id: 7, iid: Number(ref.split(':')[1]), repo: 'g/r', repo_corto: 'r', titulo: 'x', rama: 'f', target: 'main', rol: 'autor',
    sha: 'a'.repeat(40), pipeline: { estado: 'fallo', id: 1, url: '' }, actualizado: new Date().toISOString(),
    necesita: [{ clave: `pipeline:${ref}`, tipo: 'pipeline', texto: 'Falló el pipeline' }], sin_ver: sinVer,
  })!

describe('campana y MRs vistos', () => {
  beforeEach(() => {
    mrs.items = []
  })

  it('cuentaCampana descuenta los MRs con sin_ver === 0', () => {
    mrs.items = [mr('7:1', 1), mr('7:2', 0)]
    expect(cuentaCampana.value).toBe(1)
  })
})
