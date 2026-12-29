import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { CustomLayout, ServerLayout } from '../api/mapLayoutApi'
import MapTab from '../components/map/MapTab'
import { machinesOnLayout } from '../data/machinePositions'
import { MapLayoutsProvider } from '../hooks/MapLayoutsProvider'
import type { FixedAsset } from '../types/fixedAsset'

const asset = (code: string): FixedAsset => ({
  code, name: `Name ${code}`, group: '', floor: '1F', position: 'A6 A6-1', cost: 100, maker: '', pic: 'PIC1', pic_approved: '', status: 'Using',
  kind: 'Machinery', div: 'KVH', factory: 'Factory 2', depYears: null, dateStart: null, photoEval: null, hasPhoto: true,
})
export const ROWS = [asset('A-1334'), asset('A-9001')]
export const machines = machinesOnLayout('floor1')
/** What the server returns for floor 1 unless a test clears it: a few real machines, so tests stay fast. */
export const FEW = machines.filter((m) => ['A-1334', 'A-006', 'A-1039', 'A-1335'].includes(m.code))
// The default message prints the whole page on every poll.
configure({ getElementError: (message) => new Error(message ?? 'element not found') })
export const drawn = (code: string) => document.querySelector(`.edit-machine[data-machine="${code}"]`)!
/** By text: a role query walks the whole map (hundreds of machines) each time. */
export const findButton = (name: string) => screen.queryAllByText(name).map((e) => e.closest('button')).find((b) => b !== null) ?? null
export const button = (name: string) => {
  const found = findButton(name)
  if (!found) throw new Error(`no button "${name}"`)
  return found
}
export const waitButton = (name: string) => waitFor(() => button(name), { timeout: 4000 })

/** Minimal server: canEdit, stored layouts, version check. */
export const server = { canEdit: true, down: false, layouts: new Map<string, ServerLayout>(), custom: [] as CustomLayout[], posts: [] as { path: string; body: unknown }[], gets: 0 }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
export const empty = (layoutId: string): ServerLayout => ({ layoutId, version: 0, machines: layoutId === 'floor1' ? FEW : null, imageId: null, updatedBy: null, updatedByName: null, updatedAt: null })

/** Call at the top of a test file. */
export function useMapServer() {
  // The first test of a file also loads the editor's modules.
  vi.setConfig({ testTimeout: 20000 })
  beforeEach(() => {
    Object.assign(server, { canEdit: true, down: false, layouts: new Map([['floor1', empty('floor1')]]), custom: [], posts: [], gets: 0 })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split('/api/map-layouts')[1]
      if (path === undefined) throw new Error(`unexpected request ${String(input)}`)
      if (server.down) return json(503, { error: 'Chưa tạo bảng' })
      if (init?.method !== 'POST') {
        server.gets++
        return json(200, { canEdit: server.canEdit, layouts: [...server.layouts.values()], custom: server.custom })
      }
      const [, id, ...action] = path.split('/')
      const body = init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init.body))
      server.posts.push({ path, body })
      if (id === undefined) {
        const added: CustomLayout = { layoutId: 'cnew', title: body.title, imgW: Number(body.imgW), imgH: Number(body.imgH) }
        server.custom = [...server.custom, added]
        server.layouts.set('cnew', { ...empty('cnew'), version: 1, machines: [], imageId: 7 })
        return json(200, added)
      }
      if (action[0] === 'rename') {
        server.custom = server.custom.map((c) => (c.layoutId === id ? { ...c, title: body.title } : c))
        return json(200, server.custom.find((c) => c.layoutId === id))
      }
      if (action[0] === 'delete') {
        server.custom = server.custom.filter((c) => c.layoutId !== id)
        return new Response(null, { status: 200 })
      }
      const old = server.layouts.get(id) ?? empty(id)
      if (Number(body.baseVersion) !== old.version) return json(409, { error: 'Người khác vừa lưu thay đổi khác cho sơ đồ này.' })
      const next: ServerLayout = {
        ...old, version: old.version + 1, updatedBy: 'pe1', updatedByName: 'PE One', updatedAt: '2026-12-29T10:00:00',
        ...(action.join('/') === 'machines' ? { machines: body.machines } : { imageId: action.length > 1 ? null : 7 }),
      }
      server.layouts.set(id, next)
      return json(200, next)
    }))
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => '' })
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
}

export const open = async (floorTitle?: string) => {
  render(<MapLayoutsProvider><MapTab rows={ROWS} lang="vi" /></MapLayoutsProvider>)
  const edit = await waitButton('Chỉnh sửa')
  if (floorTitle) fireEvent.click(screen.getByText(floorTitle))
  fireEvent.click(edit)
  await waitFor(() => expect(button('Lưu vị trí')).toBeTruthy(), { timeout: 10000 })
}
/** jsdom may lack PointerEvent: mouse events under the pointer names carry the coordinates. */
const pointer = (target: Element | Window, type: string, x: number, y: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  act(() => { target.dispatchEvent(e) })
}
export const drag = (target: Element, dx: number, dy: number) => {
  pointer(target, 'pointerdown', 500, 500)
  pointer(window, 'pointermove', 500 + dx, 500 + dy)
  pointer(window, 'pointerup', 500 + dx, 500 + dy)
}
export const saved = () => (server.posts[server.posts.length - 1].body as { machines: { code: string; centers: number[][] }[] }).machines
export const centerOf = (code: string) => machines.find((m) => m.code === code)!.centers[0]
