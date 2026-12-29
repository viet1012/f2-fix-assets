import { Alert, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Slider, Stack, TextField, Typography } from '@mui/material'
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined'
import { useEffect, useRef, useState } from 'react'
import { resetMapImage, saveMapImage, type ServerLayout } from '../../api/mapLayoutApi'
import type { CurrentLayout } from '../../hooks/useCurrentLayouts'
import type { Lang } from '../../types/fixedAsset'
import { BACKGROUND_ACCEPT, readBackground, renderBackground, type BackgroundSource } from '../../utils/backgroundFile'
import { matchPoints, sameFrame, type EditMachine, type MatrixProblem, type Matrix, type Point } from '../../utils/mapEditing'
import { MapScene } from './MapScene'
import { PointPicker } from './PointPicker'

interface Props {
  lang: Lang
  layout: CurrentLayout
  machines: readonly EditMachine[]
  /** Version the save starts from. */
  version: number
  /** The background was changed in the app before (it can be put back). */
  customized: boolean
  onSaved: (layout: ServerLayout) => void
  onClose: () => void
}

const MAX_POINTS = 3

const problemText = (p: MatrixProblem, vi: boolean) => ({
  close: vi ? 'Các điểm quá gần nhau hoặc nằm trên một đường thẳng. Chọn các điểm cách xa nhau.' : 'The points are too close together or on one line. Pick points far apart.',
  mirrored: vi ? 'Thứ tự các điểm trên hai ảnh không giống nhau.' : 'The points are not in the same order on both drawings.',
  skewed: vi ? 'Các điểm không khớp nhau (ảnh sẽ bị méo). Kiểm tra lại từng cặp điểm.' : 'The points do not match (the drawing would be distorted). Check each pair.',
})[p]

/**
 * Replaces the background of a layout. The new drawing is placed on the old one's frame (automatically when it has the
 * same proportions, else by 2-3 matching points), so zones and machines keep their place.
 */
export function BackgroundDialog({ lang, layout, machines, version, customized, onSaved, onClose }: Props) {
  const vi = lang === 'vi'
  const size = { imgW: layout.imgW, imgH: layout.imgH }
  const rotationDeg = layout.rotationDeg ?? 0
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [page, setPage] = useState(1)
  const [source, setSource] = useState<BackgroundSource | null>(null)
  const [oldPoints, setOldPoints] = useState<Point[]>([])
  const [newPoints, setNewPoints] = useState<Point[]>([])
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null)
  const [oldOpacity, setOldOpacity] = useState(40)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url) }, [source])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url) }, [preview])

  const run = async (work: () => Promise<void>, failed: string) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(`${failed} ${e instanceof Error ? e.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const show = async (from: BackgroundSource, matrix: Matrix) => {
    const blob = await renderBackground(from, matrix, size)
    setPreview({ blob, url: URL.createObjectURL(blob) })
  }

  const open = (picked: File, pageNumber: number) => run(async () => {
    const next = await readBackground(picked, pageNumber)
    setFile(picked)
    setPage(pageNumber)
    setSource(next)
    setNewPoints([])
    setOldPoints([])
    setPreview(null)
    const matrix = sameFrame(next.width, next.height, size, rotationDeg)
    if (matrix) await show(next, matrix)
  }, vi ? 'Không đọc được file này.' : 'Could not read this file.')

  const align = () => {
    if (!source) return
    const matrix = matchPoints(newPoints, oldPoints)
    if (typeof matrix === 'string') setError(problemText(matrix, vi))
    else void run(() => show(source, matrix), vi ? 'Không dựng được ảnh.' : 'Could not draw the image.')
  }
  const save = () => preview && run(async () => onSaved(await saveMapImage(layout.id, version, preview.blob)), vi ? 'Không lưu được ảnh nền.' : 'Could not save the background.')
  const reset = () => run(async () => onSaved(await resetMapImage(layout.id, version)), vi ? 'Không lưu được.' : 'Could not save.')

  const add = (set: typeof setOldPoints) => (p: Point) => { setError(''); set((list) => (list.length < MAX_POINTS ? [...list, p] : list)) }
  const ready = newPoints.length === oldPoints.length && newPoints.length >= 2
  const pick = () => fileRef.current?.click()

  return (
    <Dialog open fullWidth maxWidth="xl" onClose={() => { if (!busy) onClose() }} aria-labelledby="background-title">
      <DialogTitle id="background-title">{vi ? `Đổi ảnh nền: ${layout.title}` : `Change background: ${layout.title}`}</DialogTitle>
      <DialogContent>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept={BACKGROUND_ACCEPT}
          aria-label={vi ? 'File ảnh nền' : 'Background file'}
          onChange={(e) => {
            const picked = e.target.files?.[0]
            e.target.value = ''
            if (picked) void open(picked, 1)
          }}
        />
        <Stack spacing={1.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <Stack direction="row" useFlexGap spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Button variant={source ? 'outlined' : 'contained'} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileUploadOutlined />} disabled={busy} onClick={pick}>
              {source ? (vi ? 'Chọn file khác' : 'Pick another file') : (vi ? 'Chọn file PNG, JPG hoặc PDF' : 'Pick a PNG, JPG or PDF file')}
            </Button>
            {file && <Typography variant="body2" noWrap sx={{ maxWidth: 420 }}>{file.name}</Typography>}
            {file && source && source.pages > 1 && (
              <TextField
                select
                size="small"
                label={vi ? 'Trang' : 'Page'}
                value={page}
                disabled={busy}
                slotProps={{ select: { native: true } }}
                onChange={(e) => void open(file, Number(e.target.value))}
              >
                {Array.from({ length: source.pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </TextField>
            )}
            {!source && customized && <Button color="inherit" disabled={busy} onClick={() => void reset()}>{vi ? 'Dùng lại ảnh nền gốc' : 'Back to the original background'}</Button>}
          </Stack>

          {!source && (
            <Typography variant="body2" color="text.secondary">
              {vi ? 'Vị trí máy và ranh giới khu vực được giữ nguyên. Ảnh mới sẽ được căn khớp với ảnh đang dùng.' : 'Machines and zone boundaries stay. The new drawing is matched to the current one.'}
            </Typography>
          )}

          {source && !preview && (
            <>
              <Alert severity="info">
                {vi
                  ? 'Bấm cùng một vị trí trên cả hai ảnh, 2 hoặc 3 cặp điểm cách xa nhau (ví dụ các góc nhà xưởng). Lăn chuột để phóng to cho chính xác.'
                  : 'Click the same spot on both drawings, 2 or 3 pairs far apart (e.g. the corners of the building). Scroll to zoom in.'}
              </Alert>
              <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
                {([
                  { key: 'old', label: vi ? 'Ảnh đang dùng' : 'Current drawing', points: oldPoints, set: setOldPoints, image: layout.imageData, w: layout.imgW, h: layout.imgH, rotation: rotationDeg },
                  { key: 'new', label: vi ? 'Ảnh mới' : 'New drawing', points: newPoints, set: setNewPoints, image: source.url, w: source.width, h: source.height, rotation: 0 },
                ]).map((p) => (
                  <Box key={p.key} data-testid={`pick-${p.key}`}>
                    <Typography variant="subtitle2">{p.label} · {p.points.length} {vi ? 'điểm' : 'points'}</Typography>
                    <Card variant="outlined" sx={{ height: '52vh', minHeight: 280 }}>
                      <PointPicker key={p.image} lang={lang} title={p.label} imageData={p.image} width={p.w} height={p.h} rotationDeg={p.rotation} points={p.points} onPick={add(p.set)} />
                    </Card>
                  </Box>
                ))}
              </Box>
            </>
          )}

          {preview && (
            <>
              <Stack direction="row" useFlexGap spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2">{vi ? 'Kiểm tra ảnh mới khớp với ảnh cũ và viền máy (xanh) trước khi lưu.' : 'Check that the new drawing matches the old one and the machines (green) before saving.'}</Typography>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', width: 260 }}>
                  <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>{vi ? 'Hiện ảnh cũ (đỏ)' : 'Old drawing (red)'}</Typography>
                  <Slider size="small" value={oldOpacity} aria-label={vi ? 'Độ rõ của ảnh cũ' : 'Old drawing opacity'} onChange={(_, v) => setOldOpacity(v as number)} />
                </Stack>
              </Stack>
              <Card variant="outlined" sx={{ height: '58vh', minHeight: 300 }} data-testid="background-preview">
                <MapScene
                  lang={lang}
                  title={vi ? 'Xem trước ảnh nền mới' : 'Preview of the new background'}
                  imageData={preview.url}
                  imgW={layout.imgW}
                  imgH={layout.imgH}
                  rotationDeg={rotationDeg}
                  fit="contain"
                  explore
                  sceneSx={{
                    // Old drawing: black lines -> red, white stays invisible (multiply).
                    '& .old-drawing': { position: 'absolute', inset: 0, mixBlendMode: 'multiply', pointerEvents: 'none', isolation: 'isolate' },
                    '& .old-drawing img': { width: '100%', height: '100%', display: 'block' },
                    '& .old-drawing::after': { content: '""', position: 'absolute', inset: 0, bgcolor: '#ef4444', mixBlendMode: 'lighten' },
                    '& path': { fill: 'none', stroke: '#059669', strokeWidth: 1.3, vectorEffect: 'non-scaling-stroke', pointerEvents: 'none' },
                  }}
                  svg={machines.map((m) => (
                    <path key={m.code} d={m.places.flatMap((p) => p.outlines).map((r) => `M${r.map(([x, y]) => `${x} ${y}`).join('L')}Z`).join('')} />
                  ))}
                  svgProps={{ 'aria-hidden': true, focusable: 'false' }}
                >
                  <Box className="old-drawing" style={{ opacity: oldOpacity / 100 }}><img src={layout.imageData} alt="" /></Box>
                </MapScene>
              </Card>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {source && !preview && (
          <>
            <Button color="inherit" disabled={busy || (!newPoints.length && !oldPoints.length)} onClick={() => { setNewPoints([]); setOldPoints([]); setError('') }}>{vi ? 'Xoá điểm' : 'Clear points'}</Button>
            <Button variant="contained" disabled={busy || !ready} onClick={align}>{vi ? 'Xem trước' : 'Preview'}</Button>
          </>
        )}
        {preview && (
          <>
            <Button color="inherit" disabled={busy} onClick={() => setPreview(null)}>{vi ? 'Căn lại bằng điểm' : 'Match by points'}</Button>
            <Button variant="contained" disabled={busy} onClick={() => void save()}>{vi ? 'Lưu ảnh nền' : 'Save background'}</Button>
          </>
        )}
        <Box sx={{ flex: 1 }} />
        <Button color="inherit" disabled={busy} onClick={onClose}>{vi ? 'Đóng' : 'Close'}</Button>
      </DialogActions>
    </Dialog>
  )
}
