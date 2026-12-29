import { Button, CircularProgress, Stack, TextField, Typography } from '@mui/material'
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined'
import { useRef, type ReactNode } from 'react'
import type { Lang } from '../../types/fixedAsset'
import { BACKGROUND_ACCEPT } from '../../utils/backgroundFile'

interface Props {
  lang: Lang
  file: File | null
  /** Pages of the file shown (0 = none read yet), and the one in use. */
  pages: number
  page: number
  busy: boolean
  onOpen: (file: File, page: number) => void
  /** More buttons in the same row. */
  children?: ReactNode
}

/** Picks a drawing (PNG / JPG / PDF) and, in a PDF of several pages, the page. */
export function BackgroundFilePicker({ lang, file, pages, page, busy, onOpen, children }: Props) {
  const vi = lang === 'vi'
  const input = useRef<HTMLInputElement>(null)
  return (
    <Stack direction="row" useFlexGap spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <input
        ref={input}
        type="file"
        hidden
        accept={BACKGROUND_ACCEPT}
        aria-label={vi ? 'File ảnh nền' : 'Background file'}
        onChange={(e) => {
          const picked = e.target.files?.[0]
          e.target.value = ''
          if (picked) onOpen(picked, 1)
        }}
      />
      <Button variant={pages ? 'outlined' : 'contained'} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileUploadOutlined />} disabled={busy} onClick={() => input.current?.click()}>
        {pages ? (vi ? 'Chọn file khác' : 'Pick another file') : (vi ? 'Chọn file PNG, JPG hoặc PDF' : 'Pick a PNG, JPG or PDF file')}
      </Button>
      {file && <Typography variant="body2" noWrap sx={{ maxWidth: 420 }}>{file.name}</Typography>}
      {file && pages > 1 && (
        <TextField
          select
          size="small"
          label={vi ? 'Trang' : 'Page'}
          value={page}
          disabled={busy}
          slotProps={{ select: { native: true } }}
          onChange={(e) => onOpen(file, Number(e.target.value))}
        >
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </TextField>
      )}
      {children}
    </Stack>
  )
}
