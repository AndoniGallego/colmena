import { describe, expect, it } from 'vitest'

const erroresEnLugar = [
  { file: '../state/mrs.ts?raw', pattern: /mrs\.errFila\[ref\] = mensaje\(e, tr\('compartido\.mrs\.pausa'\)\)/ },
  { file: '../state/ordenTablero.ts?raw', pattern: /ordenError\.value = tr\('compartido\.orden\.guardar'\)/ },
  { file: '../components/BibViewer.vue?raw', pattern: /fallo\(t\('biblioteca\.noCopiarRuta'\)/ },
  { file: '../components/CloseSheet.vue?raw', pattern: /copiaFallo\(t\('hojas\.cerrar\.noCopio'\)/ },
]

describe('errores en el lugar (sin píldora)', () => {
  for (const { file, pattern } of erroresEnLugar) {
    it(`${file} reporta el fallo en estado o botón`, async () => {
      const src = (await import(/* @vite-ignore */ file)).default as string
      expect(src).toMatch(pattern)
    })
  }
})
