import { gsap, isSoft } from '../motion'

export function sacudir(el: Element | null | undefined, run: (fn: () => void) => void) {
  if (!el || isSoft()) return
  run(() => {
    gsap.fromTo(
      el,
      { x: 0 },
      {
        x: 0,
        duration: 0.45,
        ease: 'elastic.out(1, 0.55)',
        keyframes: [{ x: -9 }, { x: 8 }, { x: -5 }, { x: 3 }, { x: 0 }],
      },
    )
  })
}
