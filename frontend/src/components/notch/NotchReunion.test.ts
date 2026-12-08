// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  acciones: {
    cargarRepos: vi.fn(async () => undefined),
    escuchar: vi.fn(async (_r: string[], _t: boolean, _tema?: string) => undefined),
    tocar: vi.fn(async (_id: string) => undefined),
    descartar: vi.fn(async (_id: string) => undefined),
    anotar: vi.fn(async (_id: string) => undefined),
    guardarEnMemoria: vi.fn(async (_id: string) => undefined),
    preguntarUltimo: vi.fn(async () => undefined),
    pausar: vi.fn(async () => undefined),
    seguir: vi.fn(async () => undefined),
    terminar: vi.fn(async () => undefined),
    nuevaReunion: vi.fn(),
    mostrarAhora: vi.fn(async (_p: string) => undefined),
    cargarNudo: vi.fn(async () => undefined),
  },
  abrirColmena: vi.fn(),
  abrirBiblioteca: vi.fn(),
}))

vi.mock('../../state/reunion', async () => {
  const { ref } = await import('vue')
  const real = await vi.importActual<typeof import('../../state/reunion')>('../../state/reunion')
  return {
    ...h.acciones,
    inicial: real.inicial,
    reunion: ref(real.inicial()),
    repos: ref([
      { ruta: '/home/u/development/ps9', nombre: 'ps9' },
      { ruta: '/home/u/development/colmena', nombre: 'colmena' },
    ]),
    errorReunion: ref<string | null>(null),
    guardandoMemoria: ref<string[]>([]),
    mirando: ref<string | null>(null),
    nudoPrendido: ref<boolean | null>(true),
    puedeMostrar: real.puedeMostrar,
  }
})
vi.mock('../../state/notch', () => ({
  iniciarContadorBandeja: () => () => {}, abrirColmena: h.abrirColmena, abrirBiblioteca: h.abrirBiblioteca }))
vi.mock('../../state/app', async () => {
  const { ref } = await import('vue')
  return { pcNudoActivo: ref(true) }
})

import { pcNudoActivo } from '../../state/app'
import { inicial, reunion, errorReunion, guardandoMemoria, mirando, nudoPrendido, type EstadoReunionFront } from '../../state/reunion'
import NotchReunion from './NotchReunion.vue'

const poner = (extra: Partial<EstadoReunionFront>) => {
  reunion.value = { ...inicial(), reunion: 'r1', estado: 'escuchando', lector: 'escuchando', copiloto: 'listo', ...extra }
}
const linea = (id: string, extra: Record<string, unknown> = {}) => ({ id, texto: `texto ${id}`, tipo: 'pregunta' as const, ...extra })
const boton = (w: ReturnType<typeof mount>, texto: string) => w.findAll('button').find((b) => b.text() === texto)

beforeEach(() => {
  vi.clearAllMocks()
  reunion.value = inicial()
  errorReunion.value = null
  mirando.value = null
  nudoPrendido.value = true
  pcNudoActivo.value = true
})

describe('NotchReunion', () => {
  it('inactiva: selector con Todos marcado, ayuda y Escuchar', async () => {
    const w = mount(NotchReunion)
    await flushPromises()
    expect(h.acciones.cargarRepos).toHaveBeenCalled()
    expect(boton(w, 'Todos')?.attributes('aria-pressed')).toBe('true')
    expect(boton(w, 'ps9')?.attributes('aria-pressed')).toBe('false')
    expect(w.text()).toContain('Abrí Subtítulos en vivo (Win+Ctrl+L)')
    await boton(w, 'Escuchar')!.trigger('click')
    expect(h.acciones.escuchar).toHaveBeenCalledWith([], true, '')
  })

  it('tema opcional: campo con su rótulo, tope de 200 y se manda al Escuchar', async () => {
    const w = mount(NotchReunion)
    const campo = w.find('input#reunion-tema')
    expect(w.find('label[for="reunion-tema"]').text()).toBe('Tema (opcional)')
    expect(campo.attributes('maxlength')).toBe('200')
    await campo.setValue('Plux en ps9')
    await boton(w, 'Escuchar')!.trigger('click')
    expect(h.acciones.escuchar).toHaveBeenCalledWith([], true, 'Plux en ps9')
  })

  it('después de empezar el tema se vacía, así la reunión siguiente no arrastra el anterior', async () => {
    const w = mount(NotchReunion)
    await w.find('input#reunion-tema').setValue('Plux')
    await boton(w, 'Escuchar')!.trigger('click')
    await flushPromises()
    expect((w.find('input#reunion-tema').element as HTMLInputElement).value).toBe('')
  })

  it('Enter en el tema empieza igual que Escuchar', async () => {
    const w = mount(NotchReunion)
    const campo = w.find('input#reunion-tema')
    await campo.setValue('Plux')
    await campo.trigger('keydown', { key: 'Enter' })
    expect(h.acciones.escuchar).toHaveBeenCalledWith([], true, 'Plux')
  })

  const AVISO_CAJITA = 'Poné Subtítulos en "Superpuesto en la pantalla" para que no se vea al compartir'

  it('con la cajita acoplada muestra el aviso de Superpuesto', () => {
    poner({ cajitaAcoplada: true })
    const aviso = mount(NotchReunion).findAll('[role="status"]').find((x) => x.text() === AVISO_CAJITA)
    expect(aviso?.exists()).toBe(true)
  })

  it('el aviso de la cajita no sale pausada ni sin la cajita acoplada', () => {
    poner({ cajitaAcoplada: true, estado: 'pausada' })
    expect(mount(NotchReunion).text()).not.toContain(AVISO_CAJITA)
    poner({ cajitaAcoplada: false })
    expect(mount(NotchReunion).text()).not.toContain(AVISO_CAJITA)
  })

  it('Enter durante una composición IME no empieza', async () => {
    const w = mount(NotchReunion)
    const campo = w.find('input#reunion-tema')
    await campo.setValue('Plux')
    await campo.trigger('keydown', { key: 'Enter', isComposing: true })
    await campo.trigger('keydown', { key: 'Enter', keyCode: 229 })
    expect(h.acciones.escuchar).not.toHaveBeenCalled()
    await campo.trigger('keydown', { key: 'Enter' })
    expect(h.acciones.escuchar).toHaveBeenCalledWith([], true, 'Plux')
  })

  it('en curso no se muestra el campo del tema', () => {
    poner({})
    expect(mount(NotchReunion).find('input#reunion-tema').exists()).toBe(false)
  })

  it('elegir un repo desmarca Todos y se manda esa ruta', async () => {
    const w = mount(NotchReunion)
    await boton(w, 'ps9')!.trigger('click')
    expect(boton(w, 'Todos')?.attributes('aria-pressed')).toBe('false')
    expect(boton(w, 'ps9')?.attributes('aria-pressed')).toBe('true')
    await boton(w, 'Escuchar')!.trigger('click')
    expect(h.acciones.escuchar).toHaveBeenCalledWith(['/home/u/development/ps9'], false, '')
    await boton(w, 'ps9')!.trigger('click')
    expect(boton(w, 'Todos')?.attributes('aria-pressed')).toBe('true')
  })

  describe('guardar en mi memoria de trabajo', () => {
    const memo = (w: ReturnType<typeof mount>) => w.findAll('button[aria-label="Guardar en mi memoria de trabajo"]')
    it('aparece solo en líneas anotadas y con la memoria configurada', () => {
      poner({ memoriaTrabajo: true, lineas: [linea('l2'), linea('l1', { nota: 'n_1' })] })
      const w = mount(NotchReunion)
      expect(memo(w)).toHaveLength(1)
      expect(memo(w)[0].text()).toBe('Guardar en mi memoria')
    })
    it('sin memoria configurada no aparece', () => {
      poner({ memoriaTrabajo: false, lineas: [linea('l1', { nota: 'n_1' })] })
      expect(memo(mount(NotchReunion))).toHaveLength(0)
    })
    it('al tocarlo llama a guardarEnMemoria sin disparar tocar', async () => {
      poner({ memoriaTrabajo: true, lineas: [linea('l1', { nota: 'n_1' })] })
      const w = mount(NotchReunion)
      await memo(w)[0].trigger('click')
      expect(h.acciones.guardarEnMemoria).toHaveBeenCalledWith('l1')
      expect(h.acciones.tocar).not.toHaveBeenCalled()
    })
    it('mientras guarda queda deshabilitado', () => {
      poner({ memoriaTrabajo: true, lineas: [linea('l1', { nota: 'n_1' })] })
      guardandoMemoria.value = ['l1']
      expect(memo(mount(NotchReunion))[0].attributes('disabled')).toBeDefined()
      guardandoMemoria.value = []
    })
    it('ya guardada muestra "En tu memoria" y no el botón', () => {
      poner({ memoriaTrabajo: true, lineas: [linea('l1', { nota: 'n_1', memoria: true })] })
      const w = mount(NotchReunion)
      expect(memo(w)).toHaveLength(0)
      expect(w.find('.en-memoria').text()).toBe('En tu memoria')
    })
  })

  describe('descartar y anotar por línea', () => {
    const por = (w: ReturnType<typeof mount>, etiqueta: string) => w.findAll(`button[aria-label="${etiqueta}"]`)
    it('cada línea detectada lleva Descartar y Anotar, las de Mostrame no', () => {
      poner({ lineas: [linea('l3', { tipo: 'mostrar' }), linea('l2', { tipo: 'requerimiento' }), linea('l1')] })
      const w = mount(NotchReunion)
      expect(por(w, 'Descartar')).toHaveLength(2)
      expect(por(w, 'Anotar')).toHaveLength(2)
      expect(w.findAll('li.linea')[0].find('button.acc').exists()).toBe(false)
    })
    it('Descartar llama a descartar sin disparar tocar', async () => {
      poner({ lineas: [linea('l1')] })
      const w = mount(NotchReunion)
      await por(w, 'Descartar')[0].trigger('click')
      expect(h.acciones.descartar).toHaveBeenCalledWith('l1')
      expect(h.acciones.tocar).not.toHaveBeenCalled()
    })
    it('Anotar llama a anotar sin disparar tocar', async () => {
      poner({ lineas: [linea('l1')] })
      const w = mount(NotchReunion)
      await por(w, 'Anotar')[0].trigger('click')
      expect(h.acciones.anotar).toHaveBeenCalledWith('l1')
      expect(h.acciones.tocar).not.toHaveBeenCalled()
    })
    it('una línea anotada muestra el sello y no se puede anotar de nuevo', () => {
      poner({ lineas: [linea('l1', { nota: 'n_1' })] })
      const w = mount(NotchReunion)
      expect(w.find('.sello').text()).toBe('Anotada')
      expect(w.find('button[aria-label="Anotar"]').exists()).toBe(false)
      expect(por(w, 'Descartar')).toHaveLength(1)
    })
    it('una línea que el Copiloto está buscando no se puede descartar', () => {
      poner({ lineas: [linea('l1', { respuesta: { estado: 'buscando', texto: '', archivos: [] } })] })
      const w = mount(NotchReunion)
      expect(por(w, 'Descartar')[0].attributes('disabled')).toBeDefined()
    })
  })

  it('escuchando: lista las líneas y al tocar una muestra buscando… y llama a tocar', async () => {
    poner({ lineas: [linea('l2'), linea('l1')] })
    h.acciones.tocar.mockImplementationOnce(async (id: string) => {
      reunion.value = {
        ...reunion.value,
        lineas: reunion.value.lineas.map((l) => (l.id === id ? { ...l, respuesta: { estado: 'buscando' as const, texto: '', archivos: [] } } : l)),
      }
    })
    const w = mount(NotchReunion)
    expect(w.findAll('li.linea')).toHaveLength(2)
    await w.findAll('button.texto')[0].trigger('click')
    expect(h.acciones.tocar).toHaveBeenCalledWith('l2')
    expect(w.text()).toContain('buscando…')
  })

  it('una respuesta muestra el texto y los archivos como chips', () => {
    poner({ lineas: [linea('l1', { respuesta: { estado: 'lista', texto: 'Sí, en el módulo X', archivos: ['src/pagos/reembolso.py', 'README.md'] } })] })
    const w = mount(NotchReunion)
    expect(w.text()).toContain('Sí, en el módulo X')
    const chips = w.findAll('.archivo')
    expect(chips.map((c) => c.text())).toEqual(['pagos/reembolso.py', 'README.md'])
    expect(chips[0].attributes('title')).toBe('src/pagos/reembolso.py')
  })

  it('con tope avisa y ofrece Preguntar por lo último', async () => {
    poner({ tope: true, detecciones: 12, topeDetecciones: 12 })
    const w = mount(NotchReunion)
    expect(w.text()).toContain('Llegué al tope de detecciones de esta reunión')
    await boton(w, 'Preguntar por lo último')!.trigger('click')
    expect(h.acciones.preguntarUltimo).toHaveBeenCalled()
  })

  it('con el tope en 0 dice que es solo a mano y no habla de tope', () => {
    poner({ soloAMano: true })
    const w = mount(NotchReunion)
    expect(w.text()).toContain('preguntá a mano')
    expect(w.text()).not.toContain('Llegué al tope')
    expect(boton(w, 'Preguntar por lo último')).toBeTruthy()
  })

  it('sin tope no ofrece Preguntar por lo último', () => {
    poner({})
    expect(boton(mount(NotchReunion), 'Preguntar por lo último')).toBeUndefined()
  })

  it('lector sin_subtitulos: pide abrirlos', () => {
    poner({ lector: 'sin_subtitulos' })
    expect(mount(NotchReunion).text()).toContain('No encuentro los subtítulos: abrilos con Win+Ctrl+L')
  })

  it('sinTexto escuchando: avisa que no llega texto de los Subtítulos', () => {
    poner({ sinTexto: true })
    const w = mount(NotchReunion)
    const aviso = w.findAll('[role="status"]').find((p) => p.text().includes('Hace 2 minutos que no llega texto'))
    expect(aviso?.text()).toBe('Hace 2 minutos que no llega texto de los Subtítulos. Revisá que estén abiertos y mostrando lo que se dice.')
  })

  it('sin sinTexto, o fuera de escuchando, no avisa que no llega texto', () => {
    poner({})
    expect(mount(NotchReunion).text()).not.toContain('no llega texto')
    poner({ sinTexto: true, estado: 'pausada' })
    expect(mount(NotchReunion).text()).not.toContain('no llega texto')
  })

  it('sin_pc y llena muestran su texto', () => {
    poner({ estado: 'sin_pc' })
    expect(mount(NotchReunion).text()).toContain('Perdí la conexión con la PC')
  })

  it('llena: Terminar queda habilitado, destacado y cierra la reunión', async () => {
    poner({ estado: 'llena' })
    const w = mount(NotchReunion)
    expect(w.text()).toContain('largo máximo')
    const t = boton(w, 'Terminar')!
    expect(t.attributes('disabled')).toBeUndefined()
    expect(t.classes()).toContain('principal')
    await t.trigger('click')
    expect(h.acciones.terminar).toHaveBeenCalled()
  })

  it('guardada: Ver en la Biblioteca abre ese ítem y Empezar otra vuelve al selector', async () => {
    const id = '0123456789abcdef0123456789abcdef'
    poner({ estado: 'guardada', biblioteca: id })
    const w = mount(NotchReunion)
    expect(w.text()).toContain('Reunión guardada')
    await boton(w, 'Ver en la Biblioteca')!.trigger('click')
    expect(h.abrirBiblioteca).toHaveBeenCalledWith(id)
    expect(h.abrirColmena).not.toHaveBeenCalled()
    await boton(w, 'Empezar otra')!.trigger('click')
    expect(h.acciones.nuevaReunion).toHaveBeenCalled()
  })

  it('guardada sin id de Biblioteca abre Colmena en general', async () => {
    poner({ estado: 'guardada', biblioteca: null })
    await boton(mount(NotchReunion), 'Ver en la Biblioteca')!.trigger('click')
    expect(h.abrirColmena).toHaveBeenCalled()
    expect(h.abrirBiblioteca).not.toHaveBeenCalled()
  })

  it('Pausar, Seguir y Terminar llaman a las acciones', async () => {
    poner({})
    const w = mount(NotchReunion)
    await boton(w, 'Pausar')!.trigger('click')
    expect(h.acciones.pausar).toHaveBeenCalled()
    await boton(w, 'Terminar')!.trigger('click')
    expect(h.acciones.terminar).toHaveBeenCalled()
    poner({ estado: 'pausada' })
    await w.vm.$nextTick()
    await boton(w, 'Seguir')!.trigger('click')
    expect(h.acciones.seguir).toHaveBeenCalled()
  })

  describe('Mostrame', () => {
    it('al montar consulta el estado del nudo', () => {
      poner({})
      mount(NotchReunion)
      expect(h.acciones.cargarNudo).toHaveBeenCalled()
    })
    it('con el nudo apagado el botón está deshabilitado y dice por qué', () => {
      poner({})
      nudoPrendido.value = false
      const w = mount(NotchReunion)
      expect(boton(w, 'Mostrame')!.attributes('disabled')).toBeDefined()
      expect(w.text()).toContain('Prendé la Danza en la bandeja')
    })
    it('con el Copiloto ocupado, deshabilitado', () => {
      poner({ ocupado: true })
      const w = mount(NotchReunion)
      expect(boton(w, 'Mostrame')!.attributes('disabled')).toBeDefined()
      expect(w.text()).toContain('El Zumbido está ocupado')
    })
    it('el click refresca el nudo y llama a mostrarAhora con el texto del campo', async () => {
      poner({})
      const w = mount(NotchReunion)
      h.acciones.cargarNudo.mockClear()
      const campo = w.find('input[type="text"]')
      expect(campo.attributes('maxlength')).toBe('300')
      expect(campo.attributes('placeholder')).toBe('¿Qué querés que te muestre?')
      await campo.setValue('¿cómo exporto esto?')
      await boton(w, 'Mostrame')!.trigger('click')
      expect(h.acciones.cargarNudo).toHaveBeenCalled()
      expect(h.acciones.mostrarAhora).toHaveBeenCalledWith('¿cómo exporto esto?')
    })
    it('con mirando se ve "Mirando la ventana…" y el botón queda deshabilitado', () => {
      poner({})
      mirando.value = 'capturando'
      const w = mount(NotchReunion)
      expect(w.find('[role="status"].mirando').text()).toContain('Mirando la ventana…')
      expect(boton(w, 'Mostrame')!.attributes('disabled')).toBeDefined()
    })
    it('una línea mostrar lleva la etiqueta Mostrame y no es tocable', () => {
      poner({ lineas: [linea('l1', { tipo: 'mostrar' })] })
      const w = mount(NotchReunion)
      const t = w.find('button.texto')
      expect(t.find('.tipo').text()).toBe('Mostrame')
      expect(t.attributes('disabled')).toBeDefined()
    })
    it('una línea clave lleva la etiqueta Clave, no es tocable y se puede anotar', () => {
      poner({ lineas: [linea('l1', { tipo: 'clave' })] })
      const w = mount(NotchReunion)
      const t = w.find('button.texto')
      expect(t.find('.tipo').text()).toBe('Clave')
      expect(t.attributes('disabled')).toBeDefined()
      expect(w.findAll('button[aria-label="Anotar"]')).toHaveLength(1)
    })
    it('sin pcNudo no hay botón', () => {
      pcNudoActivo.value = false
      poner({})
      expect(boton(mount(NotchReunion), 'Mostrame')).toBeUndefined()
    })
  })

  it('un error de la acción se muestra como alerta', async () => {
    errorReunion.value = 'Ya hay una reunión en curso.'
    const w = mount(NotchReunion)
    expect(w.find('[role="alert"]').text()).toBe('Ya hay una reunión en curso.')
  })

  describe('layout de la ventana', () => {
    it('una sola barra arriba con los controles de ícono, antes de la lista', () => {
      poner({ lineas: [linea('a')], detecciones: 3, topeDetecciones: 180 })
      const w = mount(NotchReunion, { props: { ventana: true } })
      expect(w.classes()).toContain('en-ventana')
      const barra = w.find('header.barra')
      expect(barra.find('button[aria-label="Pausar"]').exists()).toBe(true)
      expect(barra.find('button[aria-label="Terminar"]').exists()).toBe(true)
      expect(w.findAll('header')).toHaveLength(1)
      expect(w.text()).not.toContain('3/180')
      const html = w.html()
      expect(html.indexOf('class="barra"')).toBeLessThan(html.indexOf('class="scroll"'))
    })

    it('las notas son una lista sin cajas: rayita por tipo, etiqueta y hora a la derecha', () => {
      const ts = new Date(2026, 10, 26, 12, 31).getTime() / 1000
      poner({ lineas: [linea('a', { tipo: 'requerimiento', ts }), linea('b', { tipo: 'clave' })] })
      const w = mount(NotchReunion, { props: { ventana: true } })
      const [a, b] = w.findAll('li.linea')
      expect(a.classes()).toContain('k-requerimiento')
      expect(a.find('.tipo').text()).toBe('Pedido')
      expect(a.find('time.hora').text()).toBe('12:31')
      expect(b.find('time.hora').exists()).toBe(false)
    })

    it('achicada muestra solo la barra y la última nota en una línea; tocarla la agranda', async () => {
      poner({ lineas: [linea('nueva', { tipo: 'requerimiento' }), linea('vieja')] })
      const w = mount(NotchReunion, { props: { ventana: true, achicable: true, achicada: true } })
      expect(w.find('.scroll').exists()).toBe(false)
      const ultima = w.find('button.ultima')
      expect(ultima.text()).toContain('texto nueva')
      expect(ultima.text()).not.toContain('texto vieja')
      await ultima.trigger('click')
      expect(w.emitted('achicar')).toHaveLength(1)
    })

    it('achicada con una alerta (llena) muestra el aviso en la línea corta en vez de la última nota', () => {
      poner({ estado: 'llena', lineas: [linea('nueva')] })
      const w = mount(NotchReunion, { props: { ventana: true, achicable: true, achicada: true } })
      const ultima = w.find('.ultima')
      expect(ultima.text()).toContain('largo máximo')
      expect(ultima.text()).not.toContain('texto nueva')
      expect(ultima.classes()).toContain('alerta')
    })

    it('achicada y sin notas lo dice en la misma línea', () => {
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true, achicable: true, achicada: true } })
      expect(w.find('.ultima').text()).toContain('Sin notas todavía')
      expect(w.find('.vacio').exists()).toBe(false)
    })

    it('el botón Achicar de la barra pide achicar', async () => {
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true, achicable: true } })
      await w.find('button[aria-label="Achicar"]').trigger('click')
      expect(w.emitted('achicar')).toHaveLength(1)
      expect(mount(NotchReunion, { props: { ventana: true } }).find('button[aria-label="Achicar"]').exists()).toBe(false)
    })

    it('la lista de líneas es el único contenedor de scroll', () => {
      poner({ lineas: [linea('a'), linea('b')] })
      const w = mount(NotchReunion, { props: { ventana: true } })
      const sc = w.find('.scroll')
      expect(sc.exists()).toBe(true)
      expect(sc.findAll('li.linea')).toHaveLength(2)
      expect(sc.find('.controles').exists()).toBe(false)
    })

    it('sin líneas muestra un estado vacío cuidado, no solo texto suelto', () => {
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true } })
      expect(w.find('.scroll').exists()).toBe(false)
      expect(w.find('.vacio .onda').exists()).toBe(false)
      expect(w.find('.vacio .latido').exists()).toBe(true)
      expect(w.find('.vacio').text()).toContain('Escuchando…')
      expect(w.find('.vacio').text()).toContain('Las preguntas aparecen acá.')
    })

    it('sin la prop (notch) no fija el alto', () => {
      poner({})
      expect(mount(NotchReunion).classes()).not.toContain('en-ventana')
    })
  })

  describe('guardar en el notch', () => {
    const conTauri = () => {
      const invoke = vi.fn(async () => undefined)
      ;(window as unknown as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke } }
      return invoke
    }
    const sinTauri = () => delete (window as unknown as { __TAURI__?: unknown }).__TAURI__

    it('en la ventana con reunión en curso hay un botón que pide guardarla', async () => {
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true, sinMarco: true } })
      const b = w.find('button[aria-label="Guardar en la Piquera"]')
      expect(b.exists()).toBe(true)
      await b.trigger('click')
      expect(w.emitted('al-notch')).toHaveLength(1)
    })

    it('no aparece en el notch ni con la reunión guardada', () => {
      poner({})
      expect(mount(NotchReunion).find('button[aria-label="Guardar en la Piquera"]').exists()).toBe(false)
      poner({ estado: 'guardada' })
      expect(mount(NotchReunion, { props: { ventana: true, sinMarco: true } }).find('button[aria-label="Guardar en la Piquera"]').exists()).toBe(false)
    })

    it('en la ventana vieja (con marco de Windows) no hay botón ni arrastre', async () => {
      const invoke = conTauri()
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true } })
      expect(w.find('button[aria-label="Guardar en la Piquera"]').exists()).toBe(false)
      await w.find('header.barra').trigger('pointerdown')
      expect(invoke).not.toHaveBeenCalled()
      sinTauri()
    })

    it('apretar el encabezado arrastra la ventana, pero no sobre un botón', async () => {
      const invoke = conTauri()
      poner({})
      const w = mount(NotchReunion, { props: { ventana: true, sinMarco: true } })
      await w.find('header.barra').trigger('pointerdown')
      expect(invoke).toHaveBeenCalledWith('reunion_arrastrar')
      invoke.mockClear()
      await w.find('h3').trigger('pointerdown')
      expect(invoke).toHaveBeenCalledWith('reunion_arrastrar')
      invoke.mockClear()
      await w.find('button[aria-label="Pausar"]').trigger('pointerdown')
      expect(invoke).not.toHaveBeenCalled()
      sinTauri()
    })
  })
})

