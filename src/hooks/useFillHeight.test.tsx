// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useFillHeight } from './useFillHeight'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Box() {
  const ref = useRef<HTMLDivElement>(null)
  const height = useFillHeight(ref, 12, 420)
  return <div ref={ref} data-testid="box">{height}</div>
}

it('fills the window below the element, follows resizes, keeps the minimum and the last height while hidden', () => {
  let top = 200
  let parent: Element | null = document.body
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 100, 100))
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => parent)
  const resize = (h: number) => act(() => { window.innerHeight = h; window.dispatchEvent(new Event('resize')) })
  window.innerHeight = 1000
  render(<Box />)
  const text = () => screen.getByTestId('box').textContent
  expect(text()).toBe('788')
  resize(900)
  expect(text()).toBe('688')
  resize(500)
  expect(text()).toBe('420')
  parent = null // hidden tab
  top = 0
  resize(1000)
  expect(text()).toBe('420')
})
