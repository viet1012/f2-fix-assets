import { describe, expect, it } from 'vitest'
import { machinesOnLayout } from '../data/machinePositions'
import { FLOORS } from '../data/mapData'
import { outputScale, thickenLines } from './backgroundFile'
import {
  changesBetween, isValidCode, matchPoints, movePlace, newFrame, newPlace, normalizeCode, placeBounds, resizePlace, rotatePlace, sameFrame, sceneToImage,
  screenDelta, toEditMachine, toMachinePosition, type Matrix, type Place, type Point,
} from './mapEditing'

const SIZE = { imgW: 1000, imgH: 500 }
const box = (l: number, t: number, r: number, b: number): Place => ({ center: [(l + r) / 2, (t + b) / 2], outlines: [[[l, t], [r, t], [r, b], [l, b]]] })
const run = ([a, b, c, d, e, f]: Matrix, [x, y]: Point) => [a * x + c * y + e, b * x + d * y + f]
const near = (got: readonly number[], want: readonly number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 6))

describe('built-in machines in the editor', () => {
  it.each(FLOORS.map((f) => [f.id, f] as const))('%s: opening and saving without a change keeps every machine', (id, floor) => {
    const before = machinesOnLayout(id)
    const machines = before.map((m) => toEditMachine(m, floor))
    const after = machines.map(toMachinePosition)
    after.forEach((m, i) => {
      expect(isValidCode(m.code), m.code).toBe(true)
      expect(m.code).toBe(before[i].code)
      expect(m.uncertain ?? false).toBe(before[i].uncertain ?? false)
      expect(m.centers).toEqual(before[i].centers)
      // Same outlines (possibly regrouped by place); none may get lost.
      const key = (o: unknown) => (o as number[][][]).map((r) => JSON.stringify(r)).sort()
      const kept = key(m.outlines)
      for (const ring of key(before[i].outlines)) expect(kept, m.code).toContain(ring)
      for (const v of m.outlines.flat(2)) expect(v >= 0 && v <= 100).toBe(true)
    })
    expect(changesBetween(machines, before.map((m) => toEditMachine(m, floor)))).toEqual({ added: [], removed: [], changed: [] })
  })
})

describe('editing a place', () => {
  it('moves, but not over the image edge', () => {
    expect(placeBounds(movePlace(box(10, 10, 20, 20), 5, -3))).toEqual({ left: 15, top: 7, right: 25, bottom: 17 })
    expect(placeBounds(movePlace(box(10, 10, 20, 20), 500, -500))).toEqual({ left: 90, top: 0, right: 100, bottom: 10 })
  })
  it('resizes from the top-left corner, never to nothing', () => {
    expect(placeBounds(resizePlace(box(10, 10, 20, 20), [30, 15], SIZE))).toEqual({ left: 10, top: 10, right: 30, bottom: 15 })
    const small = placeBounds(resizePlace(box(10, 10, 20, 20), [0, 0], SIZE))
    expect(small.left).toBe(10)
    expect(small.right).toBeGreaterThan(10)
    expect(small.bottom).toBeGreaterThan(10)
  })
  it('turns by 90 degrees in px: width and height swap, four turns give the start', () => {
    const p = box(40, 40, 44, 60) // 40 x 100 px
    const b = placeBounds(rotatePlace(p, SIZE))
    expect([(b.right - b.left) * 10, (b.bottom - b.top) * 5].map(Math.round)).toEqual([100, 40])
    const back = placeBounds([1, 2, 3, 4].reduce((q) => rotatePlace(q, SIZE), p))
    near([back.left, back.top, back.right, back.bottom], [40, 40, 44, 60])
  })
  it('puts a new machine at the click, inside the image', () => {
    near(newPlace([50, 50], SIZE).center, [50, 50])
    const b = placeBounds(newPlace([0, 100], SIZE))
    expect(b.left).toBeCloseTo(0)
    expect(b.bottom).toBeCloseTo(100)
  })
  it('checks codes', () => {
    expect(normalizeCode(' a-12 ')).toBe('A-12')
    expect(['A-1334', 'SOF_12', 'MÁY 1'].every(isValidCode)).toBe(true)
    expect(['', '-1', 'A<b>', 'A'.repeat(51)].some(isValidCode)).toBe(false)
  })
  it('reports added, removed and changed machines', () => {
    const a = { code: 'A', places: [box(1, 1, 2, 2)] }
    const b = { code: 'B', places: [box(3, 3, 4, 4)] }
    expect(changesBetween([a, b], [{ ...a, places: [box(1, 1, 3, 2)] }, { ...b, code: 'C' }])).toEqual({ added: ['C'], removed: ['B'], changed: ['A'] })
  })
})

describe('turned layouts', () => {
  it('maps the screen to the image', () => {
    // Turned clockwise by 90: the image's bottom-left corner is at the top left of the screen.
    expect(sceneToImage(0, 0, 90)).toEqual([0, 100])
    expect(sceneToImage(1, 0, 90)).toEqual([0, 0])
    expect(sceneToImage(0.2, 0.3)).toEqual([20, 30])
    near(screenDelta(0.1, 0, 90), [0, -0.1])
    near(screenDelta(0, 0.1, 90), [0.1, 0])
    near(screenDelta(0.1, 0, 270), [0, 0.1])
  })
})

describe('placing a new background', () => {
  const real: Matrix = [0.5, 0.1, -0.1, 0.5, 30, 40]
  const pts: Point[] = [[100, 100], [1500, 120], [200, 900]]
  const to = pts.map((p) => run(real, p) as unknown as Point)
  it('finds the transform from 2 or 3 points', () => {
    for (const n of [2, 3]) {
      const m = matchPoints(pts.slice(0, n), to.slice(0, n)) as Matrix
      near(run(m, [700, 333]), run(real, [700, 333]))
    }
  })
  it('refuses points that cannot be right', () => {
    expect(matchPoints([[0, 0], [0, 0]], [[0, 0], [100, 0]])).toBe('close')
    expect(matchPoints([[0, 0], [500, 0], [1000, 1]], [[0, 0], [250, 0], [500, 1]])).toBe('close')
    expect(matchPoints([[0, 0], [500, 0], [0, 500]], [[0, 0], [0, 500], [500, 0]])).toBe('mirrored')
    expect(matchPoints([[0, 0], [500, 0], [0, 500]], [[0, 0], [500, 0], [0, 200]])).toBe('skewed')
  })
  it('needs no points when the proportions are the same, also when the file is turned like the screen', () => {
    near(run(sameFrame(4000, 2000, SIZE)!, [4000, 2000]), [1000, 500])
    expect(sameFrame(4000, 3000, SIZE)).toBeNull()
    expect(sameFrame(2000, 4000, SIZE)).toBeNull() // would have to be turned, but the layout is not
    for (const deg of [90, 270]) {
      const m = sameFrame(2000, 4000, SIZE, deg)!
      for (const [u, v] of [[0, 0], [1, 0], [0.25, 0.75]]) {
        const [x, y] = sceneToImage(u, v, deg)
        near(run(m, [u * 2000, v * 4000]), [x * 10, y * 5])
      }
    }
  })
  it('frames a new layout: whole drawing, turned clockwise', () => {
    expect(newFrame(5000, 2500)!.size).toEqual({ imgW: 1200, imgH: 600 })
    expect(newFrame(5000, 2500, 1)!.size).toEqual({ imgW: 600, imgH: 1200 })
    expect(newFrame(9000, 1000)).toBeNull()
    // Where the drawing's top-left and bottom-right corners go.
    const want = [[[0, 0], [1200, 600]], [[600, 0], [0, 1200]], [[1200, 600], [0, 0]], [[0, 1200], [600, 0]]]
    want.forEach(([tl, br], turns) => {
      const { matrix } = newFrame(5000, 2500, turns)!
      near(run(matrix, [0, 0]), tl)
      near(run(matrix, [5000, 2500]), br)
    })
  })
  it('stores 2-4x the frame and thickens thin lines', () => {
    expect(FLOORS.map((f) => outputScale(f))).toEqual([3, 3, 4, 4, 3])
    const px = new Uint8ClampedArray(4 * 4 * 1).fill(255)
    px.set([0, 0, 0], 4 * 2)
    thickenLines(px, 4, 1)
    expect([0, 1, 2, 3].map((x) => px[x * 4])).toEqual([255, 0, 0, 255])
  })
})
