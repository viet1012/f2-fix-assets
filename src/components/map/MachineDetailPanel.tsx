import { Alert, Box, Divider, IconButton, List, ListItem, Stack, Tooltip, Typography } from '@mui/material'
import CloseRounded from '@mui/icons-material/CloseRounded'
import type { FixedAsset, Lang } from '../../types/fixedAsset'
import { glassIconButton } from '../../theme/liquidGlass'
import { formatMoney } from '../../utils/fixedAsset'
import { EmptyState } from '../common/States'

interface Props {
  lang: Lang
  code: string
  /** The code was hard to read on the drawing. */
  uncertain: boolean
  /** The machine's asset row, then its accessories (assetsByMachine). */
  rows: FixedAsset[]
  /** Title of the layout the data places the machine on, when it is not the one it is drawn on. */
  otherLayout?: string
  onClose: () => void
}

export function MachineDetailPanel({ lang, code, uncertain, rows, otherLayout, onClose }: Props) {
  const vi = lang === 'vi'
  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Stack direction="row" sx={{ px: 2, py: 1.5, alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="overline" color="text.secondary">{vi ? 'Máy' : 'Machine'}</Typography>
          <Typography variant="h2" component="h3">{code}</Typography>
        </Box>
        <Tooltip title={vi ? 'Bỏ chọn máy' : 'Clear selection'}>
          <IconButton size="small" aria-label={vi ? 'Bỏ chọn máy' : 'Clear machine selection'} onClick={onClose} sx={(theme) => glassIconButton(theme, 30)}>
            <CloseRounded fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
      {uncertain && <Alert severity="warning" sx={{ mx: 2, mb: 1 }}>{vi ? 'Mã máy trên bản vẽ khó đọc, cần kiểm tra lại.' : 'The code on the drawing is hard to read; please verify.'}</Alert>}
      {otherLayout && (
        <Alert severity="warning" sx={{ mx: 2, mb: 1 }}>
          {vi ? `Dữ liệu ghi máy ở ${rows[0].position} (${otherLayout}), khác với bản vẽ.` : `The data places it at ${rows[0].position} (${otherLayout}), unlike the drawing.`}
        </Alert>
      )}
      <Divider />
      {rows.length === 0 ? (
        <EmptyState compact title={vi ? 'Không có trong dữ liệu tài sản đang lọc' : 'Not in the filtered asset data'} />
      ) : (
        <List dense disablePadding sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {rows.map((r) => (
            <ListItem key={r.code} divider sx={{ display: 'block', py: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 700, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.78rem' }}>{r.code}</Typography>
              <Typography variant="body2" sx={{ lineHeight: 1.35 }}>{r.name}</Typography>
              <Typography variant="caption" color="text.secondary" component="div">{[r.position, r.maker, r.status].filter(Boolean).join(' · ')}</Typography>
              <Typography variant="caption" color="text.secondary" component="div">{[r.pic, formatMoney(r.cost)].filter(Boolean).join(' · ')}</Typography>
            </ListItem>
          ))}
        </List>
      )}
    </Stack>
  )
}
