// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { describe, expect, it } from 'vitest'
import { claveDePlan, PLAN_ULTIMOS, toPlan } from '../lib/plan'
import PlanBarra from './PlanBarra.vue'
import PlanCard from './PlanCard.vue'

const plan = (estados: string[]) => toPlan({ id: 'a', titulo: 'Mi plan', pasos: estados.map((estado, i) => ({ texto: `paso ${i + 1}`, estado })) })!

describe('PlanCard', () => {
  it('muestra los pasos y el avance', () => {
    const w = mount(PlanCard, { props: { data: plan(['hecho', 'en_curso', 'pendiente']) } })
    expect(w.text()).toContain('1/3')
    expect(w.findAll('li')).toHaveLength(3)
    expect(w.find('li[data-estado=en_curso]').text()).toContain('paso 2')
  })
  it('una versión vieja del mismo plan queda en una línea', () => {
    const vieja = plan(['en_curso', 'pendiente'])
    const ultimos = computed(() => new Map([['a', claveDePlan(plan(['hecho', 'en_curso']))]]))
    const w = mount(PlanCard, { props: { data: vieja }, global: { provide: { [PLAN_ULTIMOS as symbol]: ultimos } } })
    expect(w.text()).toBe('Plan actualizado · Mi plan')
    expect(w.findAll('li')).toHaveLength(0)
  })
})

describe('PlanBarra', () => {
  it('dice 3/5 y el paso en curso; tocar despliega todos', async () => {
    const w = mount(PlanBarra, { props: { vigentes: [plan(['hecho', 'hecho', 'hecho', 'en_curso', 'pendiente'])] } })
    expect(w.text()).toContain('3/5')
    expect(w.text()).toContain('paso 4')
    expect(w.findAll('li')).toHaveLength(0)
    await w.find('button').trigger('click')
    expect(w.findAll('li')).toHaveLength(5)
  })
  it('sin plan vigente no dibuja nada', () => {
    expect(mount(PlanBarra, { props: { vigentes: [] } }).find('section').exists()).toBe(false)
  })
})
