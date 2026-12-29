import type { ImageSize, Matrix } from './mapEditing'
import { scaleMatrix } from './mapEditing'

/** A drawing read from a file, ready to be placed on the layout frame. */
export interface BackgroundSource {
  image: CanvasImageSource
  /** For <img>. */
  url: string
  width: number
  height: number
  pages: number
  /** Thin CAD lines (PDF): thickened when drawn, or they fade to pale gray at 100% zoom. */
  isPdf: boolean
}

export const BACKGROUND_ACCEPT = '.png,.jpg,.jpeg,.pdf'
/** Long side of a rendered PDF page, px. */
const PDF_SIDE = 5000
/** Long side of the stored image, px (a whole multiple of the frame, like the built-in images). */
const OUTPUT_SIDE = 3600

/** Largest image the server takes. Photos and scans can get there; line drawings stay far below. */
const MAX_BYTES = 15 * 1024 * 1024

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'))

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  return { canvas, ctx }
}

async function readPdf(file: File, pageNumber: number): Promise<BackgroundSource> {
  // Only loaded for a PDF. The worker is bundled as .js: some web servers do not serve .mjs as JavaScript.
  const [pdfjs, { default: PdfWorker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')])
  const port = new PdfWorker()
  const worker = pdfjs.PDFWorker.create({ port })
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), worker })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(Math.min(pageNumber, pdf.numPages))
    const size = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: PDF_SIDE / Math.max(size.width, size.height) })
    const { canvas } = newCanvas(Math.round(viewport.width), Math.round(viewport.height))
    await page.render({ canvas, viewport }).promise
    return { image: canvas, url: URL.createObjectURL(await toBlob(canvas)), width: canvas.width, height: canvas.height, pages: pdf.numPages, isPdf: true }
  } finally {
    await task.destroy()
    worker.destroy()
    port.terminate()
  }
}

/** Reads a PNG / JPG / PDF; rejects when the file is something else or broken. Revoke `url` when done. */
export async function readBackground(file: File, page = 1): Promise<BackgroundSource> {
  if (/\.pdf$/i.test(file.name)) return readPdf(file, page)
  const image = await createImageBitmap(file)
  return { image, url: URL.createObjectURL(file), width: image.width, height: image.height, pages: 1, isPdf: false }
}

/** Darkest value of each pixel and its right / lower neighbours: every line gets 1 px thicker. In place, RGBA. */
export function thickenLines(data: Uint8ClampedArray, width: number, height: number): void {
  const row = width * 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * row + x * 4
      const right = x + 1 < width ? 4 : 0
      const down = y + 1 < height ? row : 0
      // Neighbours to the right and below are still unchanged at this point.
      for (let c = i; c < i + 3; c++) data[c] = Math.min(data[c], data[c + right], data[c + down], data[c + right + down])
    }
  }
}

export const outputScale = ({ imgW, imgH }: ImageSize) => Math.min(4, Math.max(2, Math.round(OUTPUT_SIDE / Math.max(imgW, imgH))))

/** Draws the source on the layout frame (`matrix`: source px -> frame px) as the PNG to store, smaller when it would be too big to save. */
export async function renderBackground(source: BackgroundSource, matrix: Matrix, size: ImageSize): Promise<Blob> {
  for (let k = outputScale(size); ; k--) {
    const png = await renderAt(source, matrix, size, k)
    if (png.size <= MAX_BYTES || k === 1) return png
  }
}

function renderAt(source: BackgroundSource, matrix: Matrix, size: ImageSize, k: number): Promise<Blob> {
  const { canvas, ctx } = newCanvas(size.imgW * k, size.imgH * k)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.setTransform(...scaleMatrix(matrix, k))
  ctx.drawImage(source.image, 0, 0)
  if (source.isPdf) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    thickenLines(pixels.data, canvas.width, canvas.height)
    ctx.putImageData(pixels, 0, 0)
  }
  return toBlob(canvas)
}
