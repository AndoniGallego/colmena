import { describe, expect, it } from 'vitest'
import { arrobaEn, barraEn, comandoDe, enModoComando, filtrarComandos, filtrarCorridos, insertarArchivo, insertarComando, type Opcion } from './composerPrefijos'

describe('modo comando (!)', () => {
  it('se activa solo si el mensaje empieza con !', () => {
    expect(enModoComando('!git status')).toBe(true)
    expect(enModoComando('!')).toBe(true)
    expect(enModoComando('hola !ls')).toBe(false)
    expect(enModoComando(' !ls')).toBe(false)
    expect(enModoComando('')).toBe(false)
  })

  it('el comando es lo que sigue al !, sin espacios en los bordes', () => {
    expect(comandoDe('!  git status ')).toBe('git status')
    expect(comandoDe('!')).toBe('')
  })
})

describe('@archivo', () => {
  it('detecta la @ que se está escribiendo bajo el cursor', () => {
    expect(arrobaEn('mirá @src/ap', 12)).toEqual({ inicio: 5, q: 'src/ap' })
    expect(arrobaEn('@', 1)).toEqual({ inicio: 0, q: '' })
    expect(arrobaEn('hola\n@bo', 8)).toEqual({ inicio: 5, q: 'bo' })
  })

  it('no la detecta en un mail, tras un espacio o en modo comando', () => {
    expect(arrobaEn('ando@mail.com', 13)).toBeNull()
    expect(arrobaEn('@src y algo', 11)).toBeNull()
    expect(arrobaEn('sin arroba', 10)).toBeNull()
    expect(arrobaEn('!ls @src', 8)).toBeNull()
  })

  it('insertar reemplaza la @ escrita por la ruta y deja un espacio', () => {
    const out = insertarArchivo('mirá @ap y listo', { inicio: 5, q: 'ap' }, 'src/app.py')
    expect(out.texto).toBe('mirá @src/app.py y listo')
    expect(out.cursor).toBe('mirá @src/app.py '.length)
    const fin = insertarArchivo('@bo', { inicio: 0, q: 'bo' }, 'Boton.vue')
    expect(fin).toEqual({ texto: '@Boton.vue ', cursor: 11 })
  })
})

describe('insertar rutas con espacios', () => {
  it('las pone entre comillas como pide Claude Code', () => {
    const out = insertarArchivo('@my', { inicio: 0, q: 'my' }, 'src/my file.txt')
    expect(out).toEqual({ texto: '@"src/my file.txt" ', cursor: 19 })
  })
})

describe('/comando', () => {
  it('se activa si el mensaje empieza con / y el cursor está en la primera palabra', () => {
    expect(barraEn('/', 1)).toEqual({ q: '' })
    expect(barraEn('/comp', 5)).toEqual({ q: 'comp' })
    expect(barraEn('/comp', 3)).toEqual({ q: 'co' })
    expect(barraEn('/plugin:brain', 13)).toEqual({ q: 'plugin:brain' })
  })

  it('no se activa en otro lugar, con espacio antes, tras la primera palabra, con ruta o en modo comando', () => {
    expect(barraEn('hola /comp', 10)).toBeNull()
    expect(barraEn(' /comp', 6)).toBeNull()
    expect(barraEn('/compact algo', 13)).toBeNull()
    expect(barraEn('/home/cc/x', 10)).toBeNull()
    expect(barraEn('!/ls', 4)).toBeNull()
    expect(barraEn('', 0)).toBeNull()
  })

  it('insertar reemplaza la primera palabra por /nombre y deja un espacio', () => {
    expect(insertarComando('/co', 'compact')).toEqual({ texto: '/compact ', cursor: 9 })
    expect(insertarComando('/co resto', 'compact')).toEqual({ texto: '/compact resto', cursor: 9 })
  })

  const lista: Opcion[] = [
    { nombre: 'review', descripcion: 'Revisa el código', origen: 'integrado' },
    { nombre: 'compact', descripcion: 'Resume la conversación', origen: 'integrado' },
    { nombre: 'my-compactador', descripcion: '', origen: 'usuario' },
    { nombre: 'plugin:diagramas', descripcion: 'Dibuja cosas', origen: 'plugin' },
  ]

  it('filtra por nombre primero (empieza, contiene) y después por descripción, sin mayúsculas ni tildes', () => {
    expect(filtrarComandos(lista, 'comp').map((c) => c.nombre)).toEqual(['compact', 'my-compactador'])
    expect(filtrarComandos(lista, 'REVISA').map((c) => c.nombre)).toEqual(['review'])
    expect(filtrarComandos(lista, 'codigo').map((c) => c.nombre)).toEqual(['review'])
    expect(filtrarComandos(lista, 'diagr').map((c) => c.nombre)).toEqual(['plugin:diagramas'])
    expect(filtrarComandos(lista, 'zzz')).toEqual([])
  })

  it('sin consulta devuelve todos hasta el tope', () => {
    expect(filtrarComandos(lista, '')).toHaveLength(4)
    const muchos = Array.from({ length: 80 }, (_, i) => ({ nombre: `c${i}`, descripcion: '', origen: 'usuario' as const }))
    expect(filtrarComandos(muchos, '')).toHaveLength(30)
  })
})

describe('sugerencias de !', () => {
  it('filtra por lo escrito tras el ! sin repetir el comando exacto', () => {
    const corridos = ['git status', 'git diff', 'ls -la', 'npm test']
    expect(filtrarCorridos(corridos, '')).toEqual(corridos)
    expect(filtrarCorridos(corridos, 'git')).toEqual(['git status', 'git diff'])
    expect(filtrarCorridos(corridos, 'GIT s')).toEqual(['git status'])
    expect(filtrarCorridos(corridos, 'ls -la')).toEqual([])
    expect(filtrarCorridos(corridos, 'zzz')).toEqual([])
  })
})
