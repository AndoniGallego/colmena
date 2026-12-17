import type { EstadoIas } from '../lib/ias'
import type { MemoriaEngram } from '../api/engramOrdenApi'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

type Memoria = MemoriaEngram & { vencida?: boolean; sugerida?: boolean }

const iasIniciales = (): EstadoIas => ({
  trabajos: {
    obrera: { ia: 'claude', modelo: '' },
    revisor: { ia: 'claude', modelo: '' },
    reunion: { ia: 'claude', modelo: '' },
    mrs: { ia: 'claude', modelo: '' },
    memorias: { ia: 'claude', modelo: '' },
  },
  ias: [
    { id: 'claude', nombre: 'Claude', instalada: true, logueada: true, obrera: true, probada: true, contexto_soporta: ['avisa', 'compacta'] },
    { id: 'cursor', nombre: 'Cursor', instalada: true, logueada: false, obrera: true, probada: false, contexto_soporta: [] },
    { id: 'codex', nombre: 'Codex', instalada: true, logueada: true, obrera: true, probada: true, contexto_soporta: ['compacta'] },
    { id: 'gemini', nombre: 'Gemini', instalada: true, logueada: true, obrera: false, probada: true, contexto_soporta: [] },
  ],
  modelos: { claude: ['sonnet', 'opus', 'haiku'], cursor: [], codex: ['gpt-5'], gemini: ['gemini-pro'] },
  contexto: { claude: { avisa: 35, compacta: 40 }, cursor: {}, codex: {}, gemini: {} },
})

const fecha = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10)

const memoriasIniciales = (): Memoria[] => [
  { id: 101, titulo: tx('Los pagos se reintentan tres veces', 'Payments are retried three times'), tipo: 'decision', fecha: fecha(12), extracto: tx('api-pagos-demo reintenta con espera creciente y corta al tercer fallo.', 'api-pagos-demo retries with growing backoff and stops at the third failure.'), fijada: true },
  { id: 102, titulo: tx('Convención de ramas en tienda-demo', 'Branch convention in tienda-demo'), tipo: 'convencion', fecha: fecha(40), extracto: tx('Las ramas de trabajo se llaman feature/ más el nombre corto de la tarea.', 'Work branches are named feature/ plus the short task name.'), fijada: true },
  { id: 103, titulo: tx('El carrito se guarda en el navegador', 'The cart is saved in the browser'), tipo: 'patron', fecha: fecha(95), extracto: tx('tienda-demo guarda el carrito en el navegador hasta que se confirma el pedido.', 'tienda-demo keeps the cart in the browser until the order is confirmed.'), fijada: false, vencida: true },
  { id: 104, titulo: tx('Resumen de la sesión del blog', 'Blog session summary'), tipo: 'resumen', fecha: fecha(80), extracto: tx('Se migraron los posts a Markdown y se arregló el feed.', 'The posts were migrated to Markdown and the feed was fixed.'), fijada: false, vencida: true },
  { id: 105, titulo: tx('Preferir tests chicos en app-recetas', 'Prefer small tests in app-recetas'), tipo: 'preferencia', fecha: fecha(20), extracto: tx('Un test por comportamiento, con datos mínimos.', 'One test per behavior, with minimal data.'), fijada: false, sugerida: true },
  { id: 106, titulo: tx('Puerto del entorno local de la tienda', 'Local store environment port'), tipo: 'regla', fecha: fecha(33), extracto: tx('tienda-demo usa el puerto 8080 y la API de pagos el 8082.', 'tienda-demo uses port 8080 and the payments API uses 8082.'), fijada: false, sugerida: true },
  { id: 107, titulo: tx('Cómo se publica el blog', 'How the blog is published'), tipo: 'patron', fecha: fecha(55), extracto: tx('blog-estatico se publica con un script que sube la carpeta dist.', 'blog-estatico is published with a script that uploads the dist folder.'), fijada: false, sugerida: true },
  { id: 108, titulo: tx('Cómo se publica el blog (versión vieja)', 'How the blog is published (old version)'), tipo: 'patron', fecha: fecha(150), extracto: tx('El blog se subía a mano por FTP antes del script.', 'The blog used to be uploaded by hand over FTP before the script.'), fijada: false },
]

const limpia = ({ vencida: _v, sugerida: _s, ...m }: Memoria): MemoriaEngram => m

export function rutasAjustes(): RutaDemo[] {
  let ias = iasIniciales()
  let memorias = memoriasIniciales()
  let contador = 200
  const quitar = (id: number) => { memorias = memorias.filter((m) => m.id !== id) }
  const marcar = (id: number, cambio: Partial<Memoria>) => {
    memorias = memorias.map((m) => (m.id === id ? { ...m, ...cambio } : m))
  }
  const idDe = (m: RegExpMatchArray) => Number(m[1])
  const ruta = (resto: string) => new RegExp(`^/api/memoria/engram${resto}$`)
  let foco: { activo: boolean; hasta: number | null; retenidos: number } = { activo: false, hasta: null, retenidos: 0 }

  return [
    { metodo: 'GET', patron: /^\/api\/avisos\/foco$/, responder: () => foco },
    {
      metodo: 'POST', patron: /^\/api\/avisos\/foco$/,
      responder: (_m, cuerpo) => {
        const c = cuerpo as { activo?: unknown; hasta?: unknown }
        const activo = c.activo === true
        const hm = typeof c.hasta === 'string' ? /^(\d{2}):(\d{2})$/.exec(c.hasta) : null
        let hasta: number | null = null
        if (activo && hm) {
          const d = new Date()
          d.setHours(Number(hm[1]), Number(hm[2]), 0, 0)
          if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1)
          hasta = Math.floor(d.getTime() / 1000)
        }
        foco = { activo, hasta, retenidos: 0 }
        return foco
      },
    },
    { metodo: 'POST', patron: /^\/api\/avisos\/foco\/resumen-visto$/, responder: () => ({ ok: true }) },
    { metodo: 'GET', patron: /^\/api\/ias$/, responder: () => ias },
    {
      metodo: 'PUT', patron: /^\/api\/ias$/,
      responder: (_m, cuerpo) => {
        const c = cuerpo as { trabajos?: Partial<EstadoIas['trabajos']>; contexto?: Record<string, object> }
        ias = {
          ...ias,
          trabajos: { ...ias.trabajos, ...(c.trabajos ?? {}) },
          contexto: Object.fromEntries(Object.entries(ias.contexto).map(([k, v]) => [k, { ...v, ...(c.contexto?.[k] ?? {}) }])) as EstadoIas['contexto'],
        }
        return ias
      },
    },
    {
      metodo: 'GET', patron: ruta(''),
      responder: () => ({
        total: memorias.length,
        fijadas: memorias.filter((m) => m.fijada).map(limpia),
        vencidas: memorias.filter((m) => m.vencida && !m.fijada).map(limpia),
        vencidas_total: memorias.filter((m) => m.vencida && !m.fijada).length,
        resumenes_viejos: memorias.filter((m) => m.tipo === 'resumen').length,
        dias: 30,
        sugeridas: memorias.filter((m) => m.sugerida && !m.fijada).map(limpia),
      }),
    },
    {
      metodo: 'GET', patron: ruta('/buscar'),
      responder: (_m, _c, url) => {
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        return { items: memorias.filter((m) => `${m.titulo} ${m.extracto}`.toLowerCase().includes(q)).map(limpia) }
      },
    },
    { metodo: 'POST', patron: ruta('/(\\d+)/fijar'), responder: (m, cuerpo) => {
      marcar(idDe(m), { fijada: (cuerpo as { fijar?: boolean }).fijar !== false })
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/(\\d+)/revisada'), responder: (m) => {
      marcar(idDe(m), { vencida: false, fecha: fecha(0) })
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/(\\d+)/descartar'), responder: (m) => {
      quitar(idDe(m))
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/archivar'), responder: () => {
      const viejos = memorias.filter((m) => m.tipo === 'resumen' && !m.fijada)
      viejos.forEach((m) => quitar(m.id))
      return { archivados: viejos.length, respaldo: viejos.length ? '~/proyectos/respaldos/memorias-resumenes.json' : null }
    } },
    {
      metodo: 'POST', patron: ruta('/parecidas'),
      responder: () => {
        const items = memorias.filter((m) => m.id === 107 || m.id === 108).map(limpia)
        return { grupos: items.length === 2 ? [{ tema: tx('Cómo se publica el blog', 'How the blog is published'), items }] : [], nota: '' }
      },
    },
    {
      metodo: 'POST', patron: ruta('/borrador'),
      responder: () => ({
        titulo: tx('Cómo se publica el blog', 'How the blog is published'),
        contenido: tx('blog-estatico se publica con un script que sube la carpeta dist. Antes se subía a mano por FTP.', 'blog-estatico is published with a script that uploads the dist folder. It used to be uploaded by hand over FTP.'),
        tipo: 'patron', fingerprint: 'huella-demo',
      }),
    },
    {
      metodo: 'POST', patron: ruta('/juntar'),
      responder: (_m, cuerpo) => {
        const c = cuerpo as { ids?: number[]; titulo?: string; contenido?: string; tipo?: string }
        ;(c.ids ?? []).forEach(quitar)
        const id = ++contador
        memorias = [...memorias, { id, titulo: c.titulo ?? '', tipo: c.tipo ?? 'patron', fecha: fecha(0), extracto: (c.contenido ?? '').slice(0, 200), fijada: false, sugerida: true }]
        return { id }
      },
    },
  ]
}
