// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { machinesOnLayout } from '../../data/machinePositions'
import { FLOORS } from '../../data/mapData'
import type { FixedAsset } from '../../types/fixedAsset'
import { assetsByMachine, mainMachineCode } from '../../utils/machinePosition'
import MapTab from './MapTab'

afterEach(cleanup)

const asset = (code: string, position: string, over: Partial<FixedAsset> = {}): FixedAsset => ({
  code, name: `Name ${code}`, group: '', floor: '1F', position, cost: 100, maker: 'Maker', pic: 'PIC1', pic_approved: '', status: 'Using',
  kind: 'Machinery', div: 'KVH', factory: 'Factory 2', depYears: null, dateStart: null, photoEval: null, hasPhoto: true, ...over,
})
const ROWS = [asset('A-1334-1', 'A6 A6-1'), asset('A-1334', 'A6 A6-1'), asset('A-006-1', 'A6 A6-4'), asset('A-1070', 'A40 A40-1', { floor: '2F' })]
const outline = (code: string) => document.querySelector(`[data-machine="${code}"]`)!

describe('machine positions data', () => {
  it('covers Factory A, B and C and stays inside the images', () => {
    expect(FLOORS.map((f) => machinesOnLayout(f.id).length)).toEqual([214, 132, 0, 163, 0])
    for (const f of FLOORS) {
      const machines = machinesOnLayout(f.id)
      expect(new Set(machines.map((m) => m.code)).size).toBe(machines.length)
      for (const m of machines) {
        expect(m.centers.length).toBeGreaterThan(0)
        for (const v of [...m.centers, ...m.outlines.flat()].flat()) expect(v >= 0 && v <= 100, `${m.code} ${v}`).toBe(true)
      }
    }
  })

  // Known machines (recorded sub-zone) land inside that sub-zone: catches a wrong PDF -> image transform.
  it.each([['floor1', 'A-1334', 'A6-1'], ['floor1', 'A-1039', 'A1-1'], ['floor2', 'A-1422', 'A13-2'], ['floor2', 'A-2000', 'A15-3']] as const)('%s: %s is in %s', (id, code, zone) => {
    const [x, y] = machinesOnLayout(id).find((m) => m.code === code)!.centers[0]
    const [tl, , br] = FLOORS.find((f) => f.id === id)!.subAreas.find((a) => a.code === zone)!.points
    expect(x > tl.x && x < br.x && y > tl.y && y < br.y).toBe(true)
  })
})

describe('machine codes', () => {
  it('groups accessories under the main machine, machine first', () => {
    expect(['A-1334-K', 'A-1334', 'SOF_12'].map(mainMachineCode)).toEqual(['A-1334', 'A-1334', 'SOF_12'])
    expect(assetsByMachine(ROWS).get('A-1334')!.map((r) => r.code)).toEqual(['A-1334', 'A-1334-1'])
  })
})

describe('MapTab machines', () => {
  it('draws machines, marks those without data, and shows the clicked one', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    expect(document.querySelectorAll('.map-machine')).toHaveLength(214)
    expect(outline('A-1334').getAttribute('data-matched')).toBe('true')
    expect(outline('A-006').getAttribute('data-matched')).toBe('true')
    expect(outline('A-1335').getAttribute('data-matched')).toBe('false')
    fireEvent.click(outline('A-1334'))
    expect(outline('A-1334').getAttribute('data-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: 'A-1334' })).toBeTruthy()
    expect(screen.getByText('Name A-1334-1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn máy' }))
    expect(outline('A-1334').getAttribute('data-selected')).toBe('false')
  })

  it('warns when the data places the machine on another layout', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    fireEvent.click(outline('A-1070'))
    expect(screen.getByText(/Dữ liệu ghi máy ở A40 A40-1 \(Floor 2 - All\)/)).toBeTruthy()
  })

  it('locates a machine from the zone list', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    fireEvent.click(screen.getByRole('button', { name: 'A6-1: 2 tài sản' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xem vị trí A-1334-1' }))
    expect(outline('A-1334').getAttribute('data-selected')).toBe('true')
  })

  it('labels every machine from 200% zoom, and both layers can be hidden', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    expect(document.querySelectorAll('.machine-label')).toHaveLength(0)
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    expect(document.querySelectorAll('.machine-label')).toHaveLength(214)
    fireEvent.click(screen.getByLabelText('Nhãn khu vực'))
    expect(document.querySelectorAll('.marker-badge')).toHaveLength(0)
    fireEvent.click(screen.getByLabelText('Vị trí máy'))
    expect(document.querySelectorAll('.map-machine')).toHaveLength(0)
  })
})

describe('MapTab zoom and full screen', () => {
  const viewport = () => screen.getByTestId('map-viewport')
  const level = () => screen.getByRole('button', { name: /^Mức zoom/ }).textContent

  it('zooms with the wheel, and from the level menu up to 600%; at 100% scrolling down moves the page', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    // fireEvent returns false when the default action (page scroll / browser zoom) was prevented.
    expect(fireEvent.wheel(viewport(), { deltaY: -100 })).toBe(false)
    expect(level()).toBe('125%')
    expect(fireEvent.wheel(viewport(), { deltaY: 100 })).toBe(false)
    expect(level()).toBe('100%')
    expect(fireEvent.wheel(viewport(), { deltaY: 100 })).toBe(true)
    expect(fireEvent.wheel(viewport(), { deltaY: 100, ctrlKey: true })).toBe(false)
    expect(fireEvent.wheel(viewport(), { deltaY: -100, shiftKey: true })).toBe(true)
    expect(level()).toBe('100%')
    fireEvent.click(screen.getByRole('button', { name: /^Mức zoom/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: '600%' }))
    expect(level()).toBe('600%')
  })

  it('zooming keeps the point under the pointer in place', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    const el = viewport()
    const scene = document.querySelector('.map-scene')!
    // Layout stand-in: a 1000x600 viewport; the scene is 1000x600 at 100% and moves with the scroll position.
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 1000, 600))
    vi.spyOn(scene, 'getBoundingClientRect').mockImplementation(() => {
      const z = parseInt(level()!) / 100
      return new DOMRect(-el.scrollLeft, -el.scrollTop, 1000 * z, 600 * z)
    })
    fireEvent.wheel(el, { deltaY: -100, clientX: 800, clientY: 400 })
    expect([el.scrollLeft, el.scrollTop]).toEqual([200, 100]) // (800, 400) * 1.25 - (800, 400)
  })

  it('dragging pans and does not select; a plain click still does', async () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    const m = outline('A-1334')
    viewport().scrollLeft = 100
    fireEvent.pointerDown(m, { button: 0, pointerType: 'mouse', clientX: 50, clientY: 50 })
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 50 })
    fireEvent.pointerUp(window)
    fireEvent.click(m)
    expect(viewport().scrollLeft).toBe(130)
    expect(m.getAttribute('data-selected')).toBe('false')
    await new Promise((done) => setTimeout(done))
    fireEvent.click(m)
    expect(outline('A-1334').getAttribute('data-selected')).toBe('true')
  })

  it('full screen: Esc closes an open menu first, then leaves it and restores page scrolling', () => {
    render(<MapTab rows={ROWS} lang="vi" />)
    const tab = screen.getByTestId('map-tab')
    fireEvent.click(screen.getByRole('button', { name: 'Toàn màn hình' }))
    expect(tab.dataset.fullscreen).toBe('true')
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.click(screen.getByRole('button', { name: 'Chú giải' }))
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Chú giải' }), { key: 'Escape' })
    expect(tab.dataset.fullscreen).toBe('true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(tab.dataset.fullscreen).toBe('false')
  })
})
