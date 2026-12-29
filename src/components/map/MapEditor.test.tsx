// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ServerLayout } from '../../api/mapLayoutApi'
import { machinesOnLayout } from '../../data/machinePositions'
import { FLOORS } from '../../data/mapData'
import { MapLayoutsProvider } from '../../hooks/MapLayoutsProvider'
import { button, centerOf, drag, drawn, empty, FEW, findButton, machines, open, ROWS, saved, server, useMapServer, waitButton } from '../../test/mapServer'
import MapTab from './MapTab'

useMapServer()

describe('who may edit', () => {
  it('shows no edit button to other sections, and asks the server once', async () => {
    server.canEdit = false
    server.layouts.clear()
    render(<MapLayoutsProvider><MapTab rows={ROWS} lang="vi" /></MapLayoutsProvider>)
    expect(screen.getByText('Đang tải sơ đồ...')).toBeTruthy()
    await screen.findByTestId('map-tab')
    expect(findButton('Chỉnh sửa')).toBeNull()
    expect(document.querySelectorAll('.map-machine')).toHaveLength(214)
    expect(server.gets).toBe(1)
  })
  it('falls back to the built-in map when the server fails, and can retry', async () => {
    server.down = true
    render(<MapLayoutsProvider><MapTab rows={ROWS} lang="vi" /></MapLayoutsProvider>)
    const chip = (await screen.findByText('Sơ đồ gốc')).closest('.MuiChip-root')!
    expect(document.querySelectorAll('.map-machine')).toHaveLength(214)
    server.down = false
    fireEvent.click(chip)
    await waitButton('Chỉnh sửa')
    expect(screen.queryByText('Sơ đồ gốc')).toBeNull()
  })
  it('shows positions and background saved in the app', async () => {
    server.layouts.set('floor1', { ...empty('floor1'), version: 3, imageId: 9, machines: [{ code: 'A-9001', centers: [[50, 50]], outlines: [[[49, 49], [51, 49], [51, 51]]] }] as unknown as ServerLayout['machines'] })
    render(<MapLayoutsProvider><MapTab rows={ROWS} lang="vi" /></MapLayoutsProvider>)
    await screen.findByTestId('map-tab')
    expect([...document.querySelectorAll('.map-machine')].map((e) => e.getAttribute('data-machine'))).toEqual(['A-9001'])
    expect(screen.getByAltText(FLOORS[0].title).getAttribute('src')).toContain('/api/map-layouts/images/9')
  })
})

describe('editing machines', () => {
  it('drags a machine, saves it, and the map shows it there (all 214 machines)', async () => {
    server.layouts.clear()
    await open()
    expect(button('Lưu vị trí').disabled).toBe(true)
    drag(drawn('A-1334'), 20, -30) // 1000 px scene: 2% right, 3% up
    expect(screen.getByText('1 sửa')).toBeTruthy()
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(findButton('Lưu vị trí')).toBeNull())
    expect(server.posts.map((p) => p.path)).toEqual(['/floor1/machines'])
    expect(saved()).toHaveLength(214)
    const [x, y] = centerOf('A-1334')
    const [sx, sy] = saved().find((m) => m.code === 'A-1334')!.centers[0]
    expect(sx).toBeCloseTo(x + 2, 1)
    expect(sy).toBeCloseTo(y - 3, 1)
    // Untouched machines are sent exactly as they were.
    expect(saved().find((m) => m.code === 'A-006')!.centers).toEqual(machines.find((m) => m.code === 'A-006')!.centers)
  }, 20000)
  it('follows the screen on the turned Mold layout', async () => {
    await open('Floor 1 - Mold')
    const first = machinesOnLayout('floor4')[0]
    drag(drawn(first.code), 20, 0) // right on screen = up in the image
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(server.posts).toHaveLength(1))
    const [x, y] = saved().find((m) => m.code === first.code)!.centers[0]
    expect(x).toBeCloseTo(first.centers[0][0], 1)
    expect(y).toBeCloseTo(first.centers[0][1] - 2, 1)
  })
  it('a click only selects; arrow keys nudge (one undo step); undo restores', async () => {
    await open()
    drag(drawn('A-1334'), 1, 0)
    expect(screen.getByText('Chưa có thay đổi')).toBeTruthy()
    const dialog = document.querySelector('.MuiDialog-paperFullScreen')!
    for (let i = 0; i < 5; i++) fireEvent.keyDown(dialog, { key: 'ArrowRight', shiftKey: true })
    expect(screen.getByText('1 sửa')).toBeTruthy()
    fireEvent.keyDown(dialog, { key: 'z', ctrlKey: true })
    expect(screen.getByText('Chưa có thay đổi')).toBeTruthy()
  })
  it('adds a machine with a click on the map, and refuses a code that is already there', async () => {
    await open()
    const code = screen.getByLabelText('Mã máy mới')
    fireEvent.change(code, { target: { value: 'a-1334' } })
    expect(screen.getByText('A-1334 đã có trên sơ đồ này')).toBeTruthy()
    expect(button('Đặt máy').disabled).toBe(true)
    fireEvent.change(code, { target: { value: 'a-9001' } })
    fireEvent.click(button('Đặt máy'))
    fireEvent.click(screen.getByTestId('edit-pick'), { clientX: 300, clientY: 600 })
    expect(screen.getByText('1 thêm')).toBeTruthy()
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(server.posts).toHaveLength(1))
    expect(saved()).toHaveLength(FEW.length + 1)
    expect(saved().find((m) => m.code === 'A-9001')!.centers).toEqual([[30, 60]])
  })
  it('deletes with the Delete key, but not while typing', async () => {
    await open()
    drag(drawn('A-1334'), 0, 0)
    fireEvent.keyDown(screen.getByLabelText('Mã máy'), { key: 'Delete' })
    expect(drawn('A-1334')).toBeTruthy()
    fireEvent.keyDown(document.querySelector('.MuiDialog-paperFullScreen')!, { key: 'Delete' })
    expect(drawn('A-1334')).toBeNull()
    expect(screen.getByText('1 xoá')).toBeTruthy()
  })
  it('applies a new code when another machine is pressed while typing', async () => {
    await open()
    drag(drawn('A-1334'), 0, 0)
    const field = screen.getByLabelText('Mã máy') as HTMLInputElement
    field.focus()
    fireEvent.change(field, { target: { value: 'a-7777' } })
    drag(drawn('A-006'), 0, 0)
    expect(drawn('A-7777')).toBeTruthy()
    expect(drawn('A-1334')).toBeNull()
    expect((screen.getByLabelText('Mã máy') as HTMLInputElement).value).toBe('A-006')
    expect(document.activeElement).not.toBe(field)
  })
  it('keeps the edits when someone else saved first, and can load their version', async () => {
    await open()
    server.layouts.set('floor1', { ...empty('floor1'), version: 1, imageId: null })
    drag(drawn('A-1334'), 20, 0)
    fireEvent.click(button('Lưu vị trí'))
    await screen.findByText(/Người khác vừa lưu/)
    expect(screen.getByText('1 sửa')).toBeTruthy()
    fireEvent.click(button('Tải bản mới nhất'))
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ thay đổi' }))
    await screen.findByText('Chưa có thay đổi')
    drag(drawn('A-1334'), 20, 0)
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(server.layouts.get('floor1')!.version).toBe(2))
  })
  it('asks before leaving with unsaved changes', async () => {
    await open()
    drag(drawn('A-1334'), 20, 0)
    fireEvent.click(button('Thoát'))
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa tiếp' }))
    expect(button('Lưu vị trí')).toBeTruthy()
    fireEvent.click(button('Thoát'))
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ thay đổi' }))
    await waitFor(() => expect(findButton('Lưu vị trí')).toBeNull())
    expect(server.posts).toEqual([])
  })
})
