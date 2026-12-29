import type { MachinePosition } from '../data/machinePositions'

/** Editing of machine outlines. Points are [x, y] in % of the layout image; sizes and angles need the image's px size. */
export type Point = readonly [number, number]
export interface ImageSize {
  imgW: number
  imgH: number
}

/** One spot a machine is drawn at (a machine can be drawn at several). */
export interface Place {
  center: Point
  outlines: readonly (readonly Point[])[]
}
export interface EditMachine {
  code: string
  uncertain?: boolean
  places: readonly Place[]
}

export interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

/** Size of a new machine and the smallest one a resize allows, in image px. */
const NEW_SIZE = { w: 26, h: 18 }
const MIN_SIZE = 3
/** Same rule as the server (MapLayoutService.CODE). */
const CODE = /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,49}$/u

export const normalizeCode = (input: string) => input.trim().toUpperCase()
export const isValidCode = (code: string) => CODE.test(code)

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const mapPlace = (p: Place, f: (q: Point) => Point): Place => ({ center: f(p.center), outlines: p.outlines.map((r) => r.map(f)) })

export function placeBounds(p: Place): Bounds {
  const pts = p.outlines.flat()
  const xs = pts.map((q) => q[0])
  const ys = pts.map((q) => q[1])
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

/** Moves the place, stopping at the image edges. */
export function movePlace(p: Place, dx: number, dy: number): Place {
  const b = placeBounds(p)
  const x = clamp(dx, -b.left, 100 - b.right)
  const y = clamp(dy, -b.top, 100 - b.bottom)
  return mapPlace(p, ([a, c]) => [clamp(a + x, 0, 100), clamp(c + y, 0, 100)])
}

/** Stretches the place so its bottom-right corner lands on `corner`; the top-left corner stays. */
export function resizePlace(p: Place, corner: Point, { imgW, imgH }: ImageSize): Place {
  const b = placeBounds(p)
  const w = Math.max((MIN_SIZE / imgW) * 100, Math.min(corner[0], 100) - b.left)
  const h = Math.max((MIN_SIZE / imgH) * 100, Math.min(corner[1], 100) - b.top)
  const sx = w / (b.right - b.left || 1)
  const sy = h / (b.bottom - b.top || 1)
  return movePlace(mapPlace(p, ([x, y]) => [b.left + (x - b.left) * sx, b.top + (y - b.top) * sy]), 0, 0)
}

/** Quarter turn about the middle of the place (in px, so the shape is kept). */
export function rotatePlace(p: Place, { imgW, imgH }: ImageSize): Place {
  const b = placeBounds(p)
  const cx = (b.left + b.right) / 2
  const cy = (b.top + b.bottom) / 2
  return movePlace(mapPlace(p, ([x, y]) => [cx - ((y - cy) * imgH) / imgW, cy + ((x - cx) * imgW) / imgH]), 0, 0)
}

/** Rectangle for a machine added at a point. */
export function newPlace([x, y]: Point, { imgW, imgH }: ImageSize): Place {
  const w = (NEW_SIZE.w / imgW) * 50
  const h = (NEW_SIZE.h / imgH) * 50
  const p: Place = { center: [0, 0], outlines: [[[-w, -h], [w, -h], [w, h], [-w, h]]] }
  const b = { x: clamp(x, w, 100 - w), y: clamp(y, h, 100 - h) }
  return mapPlace(p, ([a, c]) => [a + b.x, c + b.y])
}

/** Every outline goes to the nearest centre, so each spot of a machine can be moved or removed on its own. */
export function toEditMachine(m: MachinePosition, { imgW, imgH }: ImageSize): EditMachine {
  const outlines: Point[][][] = m.centers.map(() => [])
  for (const ring of m.outlines as unknown as Point[][]) {
    const b = placeBounds({ center: [0, 0], outlines: [ring] })
    const distance = (c: number[]) =>
      Math.hypot((Math.max(b.left - c[0], 0, c[0] - b.right) * imgW) / 100, (Math.max(b.top - c[1], 0, c[1] - b.bottom) * imgH) / 100)
    const d = m.centers.map(distance)
    outlines[d.indexOf(Math.min(...d))].push(ring)
  }
  const places = m.centers.map((c, i): Place => {
    const center: Point = [c[0], c[1]]
    return outlines[i].length ? { center, outlines: outlines[i] } : newPlace(center, { imgW, imgH })
  })
  return { code: m.code, ...(m.uncertain ? { uncertain: true } : {}), places }
}

const round = ([x, y]: Point) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]

export function toMachinePosition(m: EditMachine): MachinePosition {
  return {
    code: m.code,
    ...(m.uncertain ? { uncertain: true } : {}),
    centers: m.places.map((p) => round(p.center)),
    outlines: m.places.flatMap((p) => p.outlines.map((r) => r.map(round))),
  }
}

export interface Changes {
  added: string[]
  removed: string[]
  changed: string[]
}

/** Codes that differ between two states (a renamed machine is one removed and one added). */
export function changesBetween(before: readonly EditMachine[], after: readonly EditMachine[]): Changes {
  const old = new Map(before.map((m) => [m.code, m]))
  const now = new Set(after.map((m) => m.code))
  const same = (a: EditMachine, b: EditMachine) => a === b || JSON.stringify(toMachinePosition(a)) === JSON.stringify(toMachinePosition(b))
  return {
    added: after.filter((m) => !old.has(m.code)).map((m) => m.code),
    removed: before.filter((m) => !now.has(m.code)).map((m) => m.code),
    changed: after.filter((m) => old.has(m.code) && !same(old.get(m.code)!, m)).map((m) => m.code),
  }
}

/** Screen position inside the displayed (rotated) scene, 0-1 from its top-left corner -> % of the unrotated image. */
export function sceneToImage(u: number, v: number, rotationDeg = 0): Point {
  switch (((rotationDeg % 360) + 360) % 360) {
    case 90: return [v * 100, (1 - u) * 100]
    case 180: return [(1 - u) * 100, (1 - v) * 100]
    case 270: return [(1 - v) * 100, u * 100]
    default: return [u * 100, v * 100]
  }
}

/** Movement to the right / down on screen -> the same movement in the image. */
export function screenDelta(dx: number, dy: number, rotationDeg = 0): Point {
  const [x0, y0] = sceneToImage(0, 0, rotationDeg)
  const [x1, y1] = sceneToImage(dx, dy, rotationDeg)
  return [(x1 - x0) / 100, (y1 - y0) / 100]
}

/** x' = a·x + c·y + e, y' = b·x + d·y + f (the argument order of CanvasRenderingContext2D.setTransform). */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export type MatrixProblem = 'close' | 'mirrored' | 'skewed'

/**
 * Transform that puts the points `from` (new drawing, px) on the points `to` (layout frame, px): 2 pairs = shift, scale
 * and turn; 3 pairs = also a different scale per direction. A string says why the points cannot be right.
 */
export function matchPoints(from: readonly Point[], to: readonly Point[]): Matrix | MatrixProblem {
  const [p, q, r] = from
  const [s, t, u] = to
  const ux = q[0] - p[0]
  const uy = q[1] - p[1]
  const len = ux * ux + uy * uy
  if (len < 1 || Math.hypot(t[0] - s[0], t[1] - s[1]) < 20) return 'close'
  let m: number[]
  if (from.length < 3) {
    const tx = t[0] - s[0]
    const ty = t[1] - s[1]
    const a = (ux * tx + uy * ty) / len
    const b = (ux * ty - uy * tx) / len
    m = [a, b, -b, a]
  } else {
    const vx = r[0] - p[0]
    const vy = r[1] - p[1]
    const det = ux * vy - uy * vx
    // Nearly on one line: the third point says nothing about the other direction.
    if (Math.abs(det) < 0.05 * len || Math.abs(det) < 0.05 * (vx * vx + vy * vy)) return 'close'
    const solve = (i: 0 | 1) => {
      const du = t[i] - s[i]
      const dv = u[i] - s[i]
      return [(du * vy - dv * uy) / det, (dv * ux - du * vx) / det]
    }
    const [a, c] = solve(0)
    const [b, d] = solve(1)
    m = [a, b, c, d]
    if (a * d - b * c <= 0) return 'mirrored'
    // Same drawing, other page size: both directions scale alike and stay perpendicular.
    const l1 = Math.hypot(a, b)
    const l2 = Math.hypot(c, d)
    if (Math.max(l1, l2) / Math.min(l1, l2) > 1.15 || Math.abs(a * c + b * d) / (l1 * l2) > 0.1) return 'skewed'
  }
  const [a, b, c, d] = m
  return [a, b, c, d, s[0] - a * p[0] - c * p[1], s[1] - b * p[0] - d * p[1]]
}

/** Transform for a drawing with the frame's proportions (within 1%), as is or turned like the layout is shown; else null. */
export function sameFrame(w: number, h: number, { imgW, imgH }: ImageSize, rotationDeg = 0): Matrix | null {
  const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.01
  if (near(w / h, imgW / imgH)) return [imgW / w, 0, 0, imgH / h, 0, 0]
  if (!near(w / h, imgH / imgW)) return null
  // Drawing as seen on screen (turned): undo that turn.
  if (rotationDeg === 90) return [0, -imgH / w, imgW / h, 0, 0, imgH]
  if (rotationDeg === 270) return [0, imgH / w, -imgW / h, 0, imgW, 0]
  return null
}

/** Long side of the frame of a layout added in the app, px (like the built-in ones); its short side must stay usable. */
const FRAME_SIDE = 1200
const MIN_FRAME_SIDE = 150

/** Frame and transform for a new layout: the whole drawing, turned clockwise by `turns` quarters. null: far too long and thin. */
export function newFrame(w: number, h: number, turns = 0): { size: ImageSize; matrix: Matrix } | null {
  const s = FRAME_SIDE / Math.max(w, h)
  const [fw, fh] = [w * s, h * s]
  if (Math.min(fw, fh) < MIN_FRAME_SIDE) return null
  const quarter = ((turns % 4) + 4) % 4
  const matrix = ([[s, 0, 0, s, 0, 0], [0, s, -s, 0, fh, 0], [-s, 0, 0, -s, fw, fh], [0, -s, s, 0, 0, fw]] as const)[quarter]
  const [imgW, imgH] = (quarter % 2 ? [fh, fw] : [fw, fh]).map(Math.round)
  return { size: { imgW, imgH }, matrix }
}

export const scaleMatrix = (m: Matrix, k: number) => m.map((v) => v * k) as unknown as Matrix
