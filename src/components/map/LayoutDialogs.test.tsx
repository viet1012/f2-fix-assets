// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MapLayoutsProvider } from '../../hooks/MapLayoutsProvider'
import { button, drawn, empty, findButton, ROWS, saved, server, useMapServer, waitButton } from '../../test/mapServer'
import { readBackground, renderBackground } from '../../utils/backgroundFile'
import MapTab from './MapTab'

vi.mock('../../utils/backgroundFile', async (original) => ({ ...(await original<object>()), readBackground: vi.fn(), renderBackground: vi.fn() }))

useMapServer()
beforeEach(() => {
  vi.mocked(readBackground).mockResolvedValue({ image: {} as CanvasImageSource, url: 'blob:new', width: 4000, height: 2000, pages: 1, isPdf: false })
  vi.mocked(renderBackground).mockReset().mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
})

const show = () => render(<MapLayoutsProvider><MapTab rows={ROWS} lang="vi" /></MapLayoutsProvider>)
const place = (code: string, x: number) => ({ code, centers: [[x, 50]], outlines: [[[x - 1, 49], [x + 1, 49], [x + 1, 51]]] })
/** A layout someone added before: one machine with data, one without. */
const withCustom = () => {
  server.custom = [{ layoutId: 'c1', title: 'Kho mới', imgW: 1200, imgH: 600 }]
  server.layouts.set('c1', { ...empty('c1'), version: 2, imageId: 9, machines: [place('A-1334', 20), place('X-1', 70)] })
}

describe('adding a layout', () => {
  it('names it, takes a drawing, and goes on to placing machines', async () => {
    show()
    fireEvent.click(await waitButton('Thêm layout'))
    const name = await screen.findByLabelText('Tên layout')
    fireEvent.change(name, { target: { value: 'floor 1 - press' } })
    expect(screen.getByText('Đã có layout tên này')).toBeTruthy()
    fireEvent.change(name, { target: { value: '  Floor 3 -  Office ' } })
    expect(button('Thêm và đặt máy').disabled).toBe(true) // no drawing yet
    fireEvent.change(screen.getByLabelText('File ảnh nền'), { target: { files: [new File(['x'], 'new.png')] } })
    await screen.findByTestId('new-layout-preview')
    fireEvent.click(button('Xoay ảnh'))
    await waitFor(() => expect(vi.mocked(renderBackground).mock.calls.map((c) => c[2])).toEqual([{ imgW: 1200, imgH: 600 }, { imgW: 600, imgH: 1200 }]))
    await waitFor(() => expect(button('Thêm và đặt máy').disabled).toBe(false))
    fireEvent.click(button('Thêm và đặt máy'))

    // The editor opens on the new layout; machines of all data are offered.
    await waitFor(() => expect(screen.getByText('Chỉnh sửa: Floor 3 - Office')).toBeTruthy(), { timeout: 4000 })
    expect(server.posts[0].body).toMatchObject({ title: 'Floor 3 - Office', imgW: '600', imgH: '1200' })
    fireEvent.change(screen.getByLabelText('Mã máy mới'), { target: { value: 'A-9001' } })
    fireEvent.click(button('Đặt máy'))
    fireEvent.click(screen.getByTestId('edit-pick'), { clientX: 300, clientY: 600 })
    expect(drawn('A-9001')).toBeTruthy()
    fireEvent.click(button('Lưu vị trí'))
    await waitFor(() => expect(findButton('Lưu vị trí')).toBeNull())
    expect(server.posts[1].path).toBe('/cnew/machines')
    expect(saved()[0].centers).toEqual([[30, 60]])
    expect(document.querySelectorAll('.map-machine')).toHaveLength(1)
  })
  it('keeps the form and says why when the server refuses', async () => {
    show()
    fireEvent.click(await waitButton('Thêm layout'))
    fireEvent.change(await screen.findByLabelText('Tên layout'), { target: { value: 'Kho' } })
    fireEvent.change(screen.getByLabelText('File ảnh nền'), { target: { files: [new File(['x'], 'new.png')] } })
    await screen.findByTestId('new-layout-preview')
    server.down = true
    fireEvent.click(button('Thêm và đặt máy'))
    await screen.findByText(/Không thêm được layout. Chưa tạo bảng/)
    expect((screen.getByLabelText('Tên layout') as HTMLInputElement).value).toBe('Kho')
  })
})

describe('an added layout', () => {
  it('is visible to everyone, with its machines and their assets; only PE IT can change it', async () => {
    server.canEdit = false
    withCustom()
    show()
    fireEvent.click(await screen.findByText('Kho mới'))
    expect([...document.querySelectorAll('.map-machine')].map((e) => e.getAttribute('data-matched'))).toEqual(['true', 'false'])
    expect(screen.getByText('Máy trên layout này')).toBeTruthy()
    expect(document.querySelector('strong')!.textContent).toBe('1') // assets on this layout, not every asset without a zone
    for (const name of ['Thêm layout', 'Chỉnh sửa']) expect(findButton(name)).toBeNull()
    expect(screen.queryByLabelText('Đổi tên / xoá layout')).toBeNull()
    fireEvent.click(screen.getByText('A-1334', { selector: '.MuiListItemText-primary' }))
    expect(screen.getByText('Name A-1334')).toBeTruthy()
    expect(screen.queryByText(/khác với bản vẽ/)).toBeNull()
  })
  it('can be renamed and deleted; built-in layouts cannot', async () => {
    withCustom()
    show()
    await waitButton('Thêm layout')
    expect(screen.queryByLabelText('Đổi tên / xoá layout')).toBeNull()
    fireEvent.click(screen.getByText('Kho mới'))
    fireEvent.click(screen.getByLabelText('Đổi tên / xoá layout'))
    fireEvent.click(await screen.findByText('Đổi tên'))
    fireEvent.change(await screen.findByLabelText('Tên layout'), { target: { value: 'Kho B' } })
    fireEvent.click(button('Lưu tên'))
    await screen.findByText('Kho B')
    await waitFor(() => expect(findButton('Lưu tên')).toBeNull())

    fireEvent.click(screen.getByLabelText('Đổi tên / xoá layout'))
    fireEvent.click(await screen.findByText('Xoá layout'))
    await screen.findByText(/2 vị trí máy/)
    fireEvent.click(button('Xoá layout'))
    await waitFor(() => expect(screen.queryByText('Kho B')).toBeNull())
    expect(screen.getByRole('tab', { name: 'Floor 1 - Press' }).getAttribute('aria-selected')).toBe('true')
  })
  it('has no built-in background to go back to', async () => {
    withCustom()
    show()
    fireEvent.click(await screen.findByText('Kho mới'))
    fireEvent.click(button('Chỉnh sửa'))
    fireEvent.click(await waitButton('Đổi ảnh nền'))
    await screen.findByLabelText('File ảnh nền')
    expect(findButton('Dùng lại ảnh nền gốc')).toBeNull()
  })
})
