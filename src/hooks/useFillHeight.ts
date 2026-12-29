import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * Height in px that makes `ref`'s element end `bottomGap` px above the window's bottom edge while the page is scrolled
 * to the top, so the page needs no scrolling. Never below `min`; undefined until measured.
 * Follows window resizes and content above changing height (inside the closest <main>), e.g. filters collapsing.
 */
export function useFillHeight(ref: RefObject<HTMLElement | null>, bottomGap: number, min: number) {
  const [height, setHeight] = useState<number>()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      if (el.offsetParent === null) return // hidden tab: keep the last height
      const top = el.getBoundingClientRect().top + window.scrollY
      setHeight(Math.max(min, Math.floor(window.innerHeight - top - bottomGap)))
    }
    measure()
    window.addEventListener('resize', measure)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    const main = el.closest('main')
    if (main) ro?.observe(main)
    return () => {
      window.removeEventListener('resize', measure)
      ro?.disconnect()
    }
  }, [ref, bottomGap, min])
  return height
}
