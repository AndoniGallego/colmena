<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from 'vue'
import { getIas, putContexto, putIas } from '../api/iasApi'
import { detalleApi } from '../lib/errores'
import { errorContexto, errorOrden, errorRango, estadoTexto, IAS, leerUmbral, nombreIa, opcionesIa, TRABAJOS, type ClaveContexto, type ContextoIa, type EstadoIa, type EstadoIas, type Ia, type Trabajo } from '../lib/ias'
import { t } from '../i18n'

const estado = ref<EstadoIas | null>(null)
const errorLeer = ref('')
const guardando = ref<string | null>(null)
const errorDe = ref<{ trabajo: Trabajo; texto: string } | null>(null)

const borrador = reactive<Record<string, string>>({})
const errorCtx = ref<{ ia: Ia; texto: string } | null>(null)

async function cargar() {
  errorLeer.value = ''
  errorDe.value = null
  errorCtx.value = null
  try {
    estado.value = await getIas()
  } catch (e) {
    errorLeer.value = detalleApi(e)
  }
}

async function guardar(trabajo: Trabajo, ia: Ia, modelo: string, campo: HTMLSelectElement | HTMLInputElement) {
  const actual = estado.value?.trabajos[trabajo]
  if (!actual || (actual.ia === ia && actual.modelo === modelo) || guardando.value) return
  guardando.value = trabajo
  errorDe.value = null
  try {
    estado.value = await putIas({ [trabajo]: { ia, modelo } })
  } catch (e) {
    errorDe.value = { trabajo, texto: detalleApi(e) }
  } finally {
    guardando.value = null
    // El campo se editó a mano: se lo devuelve a lo que quedó guardado (igual si el pedido falló).
    const guardado = estado.value?.trabajos[trabajo]
    if (guardado) campo.value = campo instanceof HTMLSelectElement ? guardado.ia : guardado.modelo
    // Mientras guardaba estaba apagado y el navegador le sacó el foco: se lo devuelve solo si no se fue a otro lado.
    void nextTick(() => {
      const f = document.activeElement
      if (!f || f === document.body || f === campo) campo.focus()
    })
  }
}

const CLAVES: readonly ClaveContexto[] = ['avisa', 'compacta']
const guardadoCtx = (ia: Ia, clave: ClaveContexto): number | null => estado.value?.contexto?.[ia]?.[clave] ?? null
const soporta = (ia: Ia): ClaveContexto[] => estado.value!.ias.find((x) => x.id === ia)?.contexto_soporta ?? []
const valorCtx = (ia: Ia, clave: ClaveContexto): string => borrador[`${ia}.${clave}`] ?? String(guardadoCtx(ia, clave) ?? '')
const iasConContexto = () => IAS.filter((ia) => estado.value!.ias.find((x) => x.id === ia)?.instalada)
const idsCtx = (ia: Ia) => ({ titulo: `ias-c-${ia}`, error: `ias-ce-${ia}` })
// El rango se marca al salir del campo; el orden, en vivo (cuando los dos ya son números válidos).
const confirmado = reactive<Record<string, boolean>>({})
const par = (ia: Ia) => [
  soporta(ia).includes('avisa') ? valorCtx(ia, 'avisa') : undefined,
  soporta(ia).includes('compacta') ? valorCtx(ia, 'compacta') : undefined,
] as const
const errorVivo = (ia: Ia): string => errorContexto(...par(ia))
const errorVisible = (ia: Ia): string => (confirmado[ia] ? errorRango(...par(ia)) : '') || errorOrden(...par(ia))
const errorMostrado = (ia: Ia): string => errorVisible(ia) || (errorCtx.value?.ia === ia ? errorCtx.value.texto : '')
const esAlerta = (ia: Ia): boolean => confirmado[ia] === true || !errorVisible(ia)
// El aviso en vivo (orden avisa < compacta) va en una región aria-live siempre montada: si naciera junto con el texto, no se anuncia.
const avisoVivo = (ia: Ia): string => (esAlerta(ia) ? '' : errorMostrado(ia))
const confirmar = (ia: Ia) => {
  confirmado[ia] = true
}
const describeCtx = (ia: Ia) => (errorMostrado(ia) ? idsCtx(ia).error : undefined)
const nombreCtx = (ia: Ia, clave: ClaveContexto) => `${t('ajustes.ias.contexto.de', { ia: nombreIa(ia) })} · ${t(`ajustes.ias.contexto.${clave}`)}`

async function guardarCtx(ia: Ia, campo: HTMLInputElement) {
  if (guardando.value || errorVivo(ia)) return
  const nuevo: ContextoIa = {}
  let igual = true
  for (const clave of soporta(ia)) {
    const n = leerUmbral(valorCtx(ia, clave))
    nuevo[clave] = n === 'invalido' ? null : n
    if (nuevo[clave] !== guardadoCtx(ia, clave)) igual = false
  }
  const limpiar = () => CLAVES.forEach((c) => delete borrador[`${ia}.${c}`])
  if (igual) return limpiar()
  guardando.value = `ctx-${ia}`
  errorCtx.value = null
  try {
    estado.value = await putContexto({ [ia]: nuevo })
  } catch (e) {
    errorCtx.value = { ia, texto: detalleApi(e) }
  } finally {
    guardando.value = null
    limpiar()
    campo.value = valorCtx(ia, campo.dataset.clave as ClaveContexto)
    void nextTick(() => {
      const f = document.activeElement
      if (!f || f === document.body || f === campo) campo.focus()
    })
  }
}

// Por ahora la principal es siempre Claude: las pestañas dependen de sus transcripts y ganchos.
const PRINCIPAL: Ia = 'claude'
const papel = (ia: EstadoIa): string =>
  ia.id === PRINCIPAL ? t('ajustes.ias.tuyas.principal') : ia.instalada ? t('ajustes.ias.tuyas.ayudante') : ''

defineExpose({ cargar })

const iaDe = (trabajo: Trabajo) => estado.value!.trabajos[trabajo].ia
const ids = (trabajo: Trabajo) => ({ titulo: `ias-t-${trabajo}`, estado: `ias-s-${trabajo}`, error: `ias-e-${trabajo}` })
const describe = (trabajo: Trabajo) => {
  const lista = [infoDe(trabajo) ? ids(trabajo).estado : '', errorDe.value?.trabajo === trabajo ? ids(trabajo).error : ''].filter(Boolean)
  return lista.length ? lista.join(' ') : undefined
}
const nombreCampo = (trabajo: Trabajo, campo: string) => `${t(`ajustes.ias.trabajo.${trabajo}`)} · ${campo}`
const infoDe = (trabajo: Trabajo) => estado.value!.ias.find((x) => x.id === iaDe(trabajo))

onMounted(cargar)
</script>

<template>
  <div class="ui-card ias">
    <div v-if="errorLeer" class="fallo">
      <p role="alert">{{ errorLeer }}</p>
      <button type="button" class="btn btn-sm" data-reintentar @click="cargar">{{ t('ajustes.ias.reintentar') }}</button>
    </div>
    <p v-else-if="!estado" class="vacio" role="status">{{ t('ajustes.ias.cargando') }}</p>
    <template v-else>
      <section class="tuyas" aria-labelledby="ias-tuyas">
        <div class="tuyas-cab">
          <h3 id="ias-tuyas">{{ t('ajustes.ias.tuyas.titulo') }}</h3>
          <p>{{ t('ajustes.ias.tuyas.nota') }}</p>
        </div>
        <ul>
          <li v-for="ia in estado.ias" :key="ia.id" class="tu-ia" :data-tu-ia="ia.id">
            <span class="tu-nombre">{{ nombreIa(ia.id) }}</span>
            <span v-if="papel(ia)" class="tu-papel" :class="{ principal: ia.id === PRINCIPAL }">{{ papel(ia) }}</span>
            <small class="tu-estado">{{ estadoTexto(ia) }}</small>
          </li>
        </ul>
      </section>
      <div v-for="trabajo in TRABAJOS" :key="trabajo" class="fila" role="group" :data-trabajo="trabajo" :aria-labelledby="ids(trabajo).titulo">
        <span class="r-txt">
          <span :id="ids(trabajo).titulo">{{ t(`ajustes.ias.trabajo.${trabajo}`) }}</span>
          <small v-if="infoDe(trabajo)" :id="ids(trabajo).estado">{{ estadoTexto(infoDe(trabajo)!) }}</small>
        </span>
        <div class="ctl">
          <label class="campo">
            <span>{{ t('ajustes.ias.iaDe') }}</span>
            <select :value="iaDe(trabajo)" :disabled="guardando !== null" :aria-label="nombreCampo(trabajo, t('ajustes.ias.iaDe'))" :aria-describedby="describe(trabajo)" @change="guardar(trabajo, ($event.target as HTMLSelectElement).value as Ia, '', $event.target as HTMLSelectElement)">
              <option v-for="o in opcionesIa(trabajo, estado.ias)" :key="o.value" :value="o.value" :disabled="o.disabled && o.value !== iaDe(trabajo)">
                {{ o.motivo ? `${o.label} · ${o.motivo}` : o.label }}
              </option>
            </select>
          </label>
          <label class="campo">
            <span>{{ t('ajustes.ias.modelo') }}</span>
            <input
              :value="estado.trabajos[trabajo].modelo"
              :list="`ias-modelos-${trabajo}`"
              :placeholder="t('ajustes.ias.modeloVacio')"
              :disabled="guardando !== null"
              :aria-label="nombreCampo(trabajo, t('ajustes.ias.modelo'))"
              :aria-describedby="describe(trabajo)"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              @change="guardar(trabajo, iaDe(trabajo), ($event.target as HTMLInputElement).value.trim(), $event.target as HTMLInputElement)"
            />
            <datalist :id="`ias-modelos-${trabajo}`">
              <option v-for="m in estado.modelos[iaDe(trabajo)] ?? []" :key="m" :value="m" />
            </datalist>
          </label>
        </div>
        <p v-if="errorDe?.trabajo === trabajo" :id="ids(trabajo).error" class="error" role="alert">{{ errorDe.texto }}</p>
      </div>
      <div class="ctx-cab">
        <h3>{{ t('ajustes.ias.contexto.titulo') }}</h3>
        <p>{{ t('ajustes.ias.contexto.nota') }}</p>
      </div>
      <div v-for="ia in iasConContexto()" :key="ia" class="fila" role="group" :data-contexto="ia" :aria-labelledby="idsCtx(ia).titulo">
        <span class="r-txt">
          <span :id="idsCtx(ia).titulo">{{ t('ajustes.ias.contexto.de', { ia: nombreIa(ia) }) }}</span>
          <small v-if="!soporta(ia).length">{{ t('ajustes.ias.contexto.noSoporta') }}</small>
        </span>
        <div v-if="soporta(ia).length" class="ctl">
          <label v-for="clave in soporta(ia)" :key="clave" class="campo">
            <span>{{ t(`ajustes.ias.contexto.${clave}`) }}</span>
            <input
              :value="valorCtx(ia, clave)"
              :data-clave="clave"
              :placeholder="t('ajustes.ias.contexto.vacio')"
              :disabled="guardando !== null"
              :aria-label="nombreCtx(ia, clave)"
              :aria-invalid="errorVisible(ia) ? 'true' : undefined"
              :aria-describedby="describeCtx(ia)"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              @input="borrador[`${ia}.${clave}`] = ($event.target as HTMLInputElement).value; confirmado[ia] = false"
              @blur="confirmar(ia)"
              @change="confirmar(ia); guardarCtx(ia, $event.target as HTMLInputElement)"
            />
          </label>
        </div>
        <p v-if="errorMostrado(ia) && esAlerta(ia)" :id="idsCtx(ia).error" class="error" role="alert">{{ errorMostrado(ia) }}</p>
        <p :id="avisoVivo(ia) ? idsCtx(ia).error : undefined" class="error" :class="{ 'sr-only': !avisoVivo(ia) }" aria-live="polite">{{ avisoVivo(ia) }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ias { padding: 4px 18px; }
.tuyas { display: grid; gap: 10px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.tuyas-cab { display: grid; gap: 4px; }
.tuyas-cab h3 { margin: 0; font-size: var(--t-lg); font-weight: 540; color: var(--text); }
.tuyas-cab p { margin: 0; font-size: var(--t-sm); line-height: 1.4; color: var(--text-3); text-wrap: pretty; }
.tuyas ul { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.tu-ia { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 44px; padding: 6px 0; }
.tu-nombre { font-size: var(--t-md); font-weight: 540; color: var(--text); }
.tu-papel { padding: 2px 8px; font-size: var(--t-sm); color: var(--text-3); background: var(--bg-2); border-radius: var(--r-pill); }
.tu-papel.principal { color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); background: transparent; }
.tu-estado { margin-left: auto; font-size: var(--t-sm); color: var(--text-3); text-align: right; }
.fila { display: grid; gap: 12px; padding: 16px 0; }
.fila + .fila { border-top: 1px solid var(--line); }
.r-txt { display: grid; gap: 3px; min-width: 0; font-size: var(--t-lg); font-weight: 540; color: var(--text); }
.r-txt small { font-size: var(--t-sm); font-weight: 400; line-height: 1.4; color: var(--text-3); text-wrap: pretty; }
.ctl { display: grid; gap: 10px; min-width: 0; }
.campo { display: grid; gap: 4px; min-width: 0; }
.campo > span { font-size: var(--t-sm); color: var(--text-4); }
.campo select,
.campo input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 0 12px;
  font-size: 16px;
  color: var(--text);
  background: var(--bg-2);
  border: 0;
  border-radius: var(--r-md);
  box-shadow: var(--sombra-aro-2);
  transition: opacity 0.2s;
}
.campo input::placeholder { color: var(--text-4); }
.campo select:focus-visible,
.campo input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.campo select:disabled,
.campo input:disabled { opacity: 0.55; cursor: progress; }
.ctx-cab { display: grid; gap: 4px; padding: 16px 0 0; border-top: 1px solid var(--line); }
.ctx-cab h3 { margin: 0; font-size: var(--t-lg); font-weight: 540; color: var(--text); }
.ctx-cab p { margin: 0; font-size: var(--t-sm); line-height: 1.4; color: var(--text-3); text-wrap: pretty; }
.campo input[aria-invalid='true'] { box-shadow: var(--sombra-peligro-15); }
.error { margin: 0; font-size: var(--t-md); line-height: 1.4; color: var(--danger); overflow-wrap: anywhere; }
.vacio { margin: 0; padding: 18px 0; font-size: var(--t-md); color: var(--text-3); }
.fallo { display: grid; justify-items: start; gap: 12px; padding: 16px 0; }
.fallo p { margin: 0; font-size: var(--t-md); color: var(--danger); overflow-wrap: anywhere; }
@media (min-width: 640px) {
  .fila { grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); align-items: start; gap: 12px 24px; }
  .ctl { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .error { grid-column: 1 / -1; }
}
</style>
