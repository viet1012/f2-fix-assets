import { Alert, Button, Card, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import RotateRightRounded from '@mui/icons-material/RotateRightRounded'
import { useEffect, useState } from 'react'
import { createMapLayout, deleteMapLayout, renameMapLayout } from '../../api/mapLayoutApi'
import type { CurrentLayout } from '../../hooks/useCurrentLayouts'
import { useMapLayouts } from '../../hooks/mapLayoutsContext'
import type { Lang } from '../../types/fixedAsset'
import { readBackground, renderBackground, type BackgroundSource } from '../../utils/backgroundFile'
import { newFrame, type ImageSize } from '../../utils/mapEditing'
import { BackgroundFilePicker } from './BackgroundFilePicker'
import { MapScene } from './MapScene'

/** Same limit as the server (MapLayoutService.MAX_TITLE). */
const MAX_TITLE = 60

interface Props {
  lang: Lang
  /** Titles of the other layouts: a new one must differ. */
  titles: readonly string[]
  /** `layoutId`: the layout to show now (undefined after a delete). */
  onDone: (layoutId?: string) => void
  onClose: () => void
}

const cleanTitle = (title: string) => title.trim().replace(/\s+/g, ' ')

function useTitle(lang: Lang, titles: readonly string[], initial = '') {
  const vi = lang === 'vi'
  const [input, setInput] = useState(initial)
  const title = cleanTitle(input)
  const taken = titles.some((t) => t.toLowerCase() === title.toLowerCase())
  const field = (disabled: boolean) => (
    <TextField
      autoFocus
      fullWidth
      size="small"
      label={vi ? 'Tên layout' : 'Layout name'}
      placeholder={vi ? 'Ví dụ: Floor 3 - Office' : 'E.g. Floor 3 - Office'}
      value={input}
      disabled={disabled}
      error={taken}
      helperText={taken ? (vi ? 'Đã có layout tên này' : 'A layout with this name exists') : undefined}
      onChange={(e) => setInput(e.target.value)}
      slotProps={{ htmlInput: { maxLength: MAX_TITLE } }}
    />
  )
  return { title, valid: title !== '' && !taken, field }
}

function useWork() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
  return { busy, error, run }
}

/** New layout: a name and a drawing (PNG / JPG / PDF). Its machines are placed in the editor afterwards. */
export function AddLayoutDialog({ lang, titles, onDone, onClose }: Props) {
  const vi = lang === 'vi'
  const { load } = useMapLayouts()
  const { title, valid, field } = useTitle(lang, titles)
  const { busy, error, run } = useWork()
  const [file, setFile] = useState<File | null>(null)
  const [page, setPage] = useState(1)
  const [turns, setTurns] = useState(0)
  const [source, setSource] = useState<BackgroundSource | null>(null)
  const [preview, setPreview] = useState<{ blob: Blob; url: string; size: ImageSize } | null>(null)

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url) }, [source])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url) }, [preview])

  const show = async (from: BackgroundSource, quarter: number) => {
    const frame = newFrame(from.width, from.height, quarter)
    if (!frame) throw new Error(vi ? 'Ảnh quá dài và hẹp.' : 'The image is too long and thin.')
    const blob = await renderBackground(from, frame.matrix, frame.size)
    setTurns(quarter)
    setPreview({ blob, url: URL.createObjectURL(blob), size: frame.size })
  }
  const open = (picked: File, pageNumber: number) => run(async () => {
    const next = await readBackground(picked, pageNumber)
    setPreview(null)
    setFile(picked)
    setPage(pageNumber)
    setSource(next)
    await show(next, 0)
  }, vi ? 'Không đọc được file này.' : 'Could not read this file.')
  const turn = () => source && run(() => show(source, turns + 1), vi ? 'Không dựng được ảnh.' : 'Could not draw the image.')
  const save = () => preview && run(async () => {
    const { layoutId } = await createMapLayout(title, preview.size, preview.blob)
    await load().catch(() => {}) // the change itself is saved
    onDone(layoutId)
  }, vi ? 'Không thêm được layout.' : 'Could not add the layout.')

  return (
    <Dialog open fullWidth maxWidth="lg" onClose={() => { if (!busy) onClose() }} aria-labelledby="add-layout-title">
      <DialogTitle id="add-layout-title">{vi ? 'Thêm layout mới' : 'Add a layout'}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {field(busy)}
          <BackgroundFilePicker lang={lang} file={file} pages={source?.pages ?? 0} page={page} busy={busy} onOpen={(f, n) => void open(f, n)}>
            {preview && <Button color="inherit" startIcon={<RotateRightRounded />} disabled={busy} onClick={() => void turn()}>{vi ? 'Xoay ảnh' : 'Turn image'}</Button>}
          </BackgroundFilePicker>
          {preview ? (
            <Card variant="outlined" sx={{ height: '52vh', minHeight: 280 }} data-testid="new-layout-preview">
              <MapScene lang={lang} title={vi ? 'Xem trước layout mới' : 'Preview of the new layout'} imageData={preview.url} {...preview.size} fit="contain" explore />
            </Card>
          ) : (
            <Typography variant="body2" color="text.secondary">
              {vi
                ? 'Sau khi thêm, màn hình chỉnh sửa mở ra để đặt máy lên layout. Layout mới chưa có khu vực (zone), nên không dùng được ở tab Di dời máy.'
                : 'After adding it, the editor opens to place machines on it. A new layout has no zones, so it is not offered in the relocation tab.'}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" disabled={busy} onClick={onClose}>{vi ? 'Huỷ' : 'Cancel'}</Button>
        <Button variant="contained" disabled={busy || !valid || !preview} onClick={() => void save()}>{vi ? 'Thêm và đặt máy' : 'Add and place machines'}</Button>
      </DialogActions>
    </Dialog>
  )
}

export function RenameLayoutDialog({ lang, titles, layout, onDone, onClose }: Props & { layout: CurrentLayout }) {
  const vi = lang === 'vi'
  const { load } = useMapLayouts()
  const { title, valid, field } = useTitle(lang, titles, layout.title)
  const { busy, error, run } = useWork()
  const save = () => run(async () => {
    await renameMapLayout(layout.id, title)
    await load().catch(() => {}) // the change itself is saved
    onDone(layout.id)
  }, vi ? 'Không đổi được tên.' : 'Could not rename it.')
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={() => { if (!busy) onClose() }} aria-labelledby="rename-layout-title">
      <DialogTitle id="rename-layout-title">{vi ? 'Đổi tên layout' : 'Rename layout'}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {field(busy)}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" disabled={busy} onClick={onClose}>{vi ? 'Huỷ' : 'Cancel'}</Button>
        <Button variant="contained" disabled={busy || !valid || title === layout.title} onClick={() => void save()}>{vi ? 'Lưu tên' : 'Save name'}</Button>
      </DialogActions>
    </Dialog>
  )
}

export function DeleteLayoutDialog({ lang, layout, machineCount, onDone, onClose }: Omit<Props, 'titles'> & { layout: CurrentLayout; machineCount: number }) {
  const vi = lang === 'vi'
  const { load } = useMapLayouts()
  const { busy, error, run } = useWork()
  const remove = () => run(async () => {
    await deleteMapLayout(layout.id)
    await load().catch(() => {}) // the change itself is saved
    onDone()
  }, vi ? 'Không xoá được layout.' : 'Could not delete the layout.')
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={() => { if (!busy) onClose() }} aria-labelledby="delete-layout-title">
      <DialogTitle id="delete-layout-title">{vi ? `Xoá "${layout.title}"?` : `Delete "${layout.title}"?`}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <DialogContentText>
          {vi
            ? `Layout này và ${machineCount} vị trí máy trên đó sẽ không còn hiện với mọi người. Dữ liệu tài sản không bị ảnh hưởng.`
            : `This layout and the ${machineCount} machine positions on it will no longer be shown to anyone. Asset data is not affected.`}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" disabled={busy} onClick={onClose}>{vi ? 'Huỷ' : 'Cancel'}</Button>
        <Button color="error" variant="contained" disabled={busy} onClick={() => void remove()}>{vi ? 'Xoá layout' : 'Delete layout'}</Button>
      </DialogActions>
    </Dialog>
  )
}
