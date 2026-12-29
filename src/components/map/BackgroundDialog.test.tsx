// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FLOORS } from '../../data/mapData'
import { button, drag, drawn, empty, findButton, open, server, useMapServer, waitButton } from '../../test/mapServer'
import { readBackground, renderBackground } from '../../utils/backgroundFile'

vi.mock('../../utils/backgroundFile', async (original) => ({ ...(await original<object>()), readBackground: vi.fn(), renderBackground: vi.fn() }))

useMapServer()

describe('changing the background', () => {
  const source = (width: number, height: number) => ({ image: {} as CanvasImageSource, url: 'blob:new', width, height, pages: 1, isPdf: false })
  const pick = async () => {
    fireEvent.click(button('Đổi ảnh nền'))
    fireEvent.change(await screen.findByLabelText('File ảnh nền'), { target: { files: [new File(['x'], 'new.png')] } })
  }
  beforeEach(() => { vi.mocked(renderBackground).mockResolvedValue(new Blob(['png'], { type: 'image/png' })) })

  it('same proportions: preview at once, save, and unsaved positions are kept and still save', async () => {
    vi.mocked(readBackground).mockResolvedValue(source(FLOORS[0].imgW * 2, FLOORS[0].imgH * 2))
    await open()
    drag(drawn('A-1334'), 20, 0)
    await pick()
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu ảnh nền' }))
    await waitFor(() => expect(findButton('Lưu ảnh nền')).toBeNull())
    expect(server.posts[0].path).toBe('/floor1/image')
    expect(screen.getByText('1 sửa')).toBeTruthy()
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(server.layouts.get('floor1')!.version).toBe(2))
    expect(server.layouts.get('floor1')!.imageId).toBe(7)
  })
  it('other proportions: matched by two points', async () => {
    vi.mocked(readBackground).mockResolvedValue(source(2000, 2000))
    await open()
    await pick()
    const layer = async (side: string) => (await screen.findByTestId(`pick-${side}`)).querySelector('.pick-layer')!
    fireEvent.click(await layer('new'), { clientX: 100, clientY: 100 })
    fireEvent.click(await layer('new'), { clientX: 900, clientY: 100 })
    fireEvent.click(await layer('old'), { clientX: 0, clientY: 0 })
    expect(button('Xem trước').disabled).toBe(true)
    fireEvent.click(await layer('old'), { clientX: 1000, clientY: 0 })
    fireEvent.click(button('Xem trước'))
    await screen.findByTestId('background-preview')
    const [a, b, c, d, e, f] = vi.mocked(renderBackground).mock.calls[0][1]
    const k = FLOORS[0].imgW / 1600
    ;[a, b, c, d, e, f].forEach((v, i) => expect(v).toBeCloseTo([k, 0, 0, k, -200 * k, -200 * k][i], 6))
  })
  it('reports an unreadable file', async () => {
    vi.mocked(readBackground).mockRejectedValue(new Error('broken'))
    await open()
    await pick()
    await screen.findByText(/Không đọc được file này. broken/)
  })
  it('goes back to the built-in background', async () => {
    server.layouts.set('floor1', { ...empty('floor1'), version: 1, imageId: 5 })
    await open()
    fireEvent.click(button('Đổi ảnh nền'))
    fireEvent.click(await screen.findByRole('button', { name: 'Dùng lại ảnh nền gốc' }))
    await waitFor(() => expect(server.posts.map((p) => p.path)).toEqual(['/floor1/image/reset']))
    await waitFor(() => expect(server.layouts.get('floor1')!.imageId).toBeNull())
  })
})
