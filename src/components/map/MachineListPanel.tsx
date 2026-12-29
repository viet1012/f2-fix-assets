import { Box, Chip, Divider, List, ListItemButton, ListItemText, Stack, Typography } from '@mui/material'
import type { Lang } from '../../types/fixedAsset'
import { EmptyState } from '../common/States'
import type { MapMachine } from './FloorMap'

interface Props {
  lang: Lang
  machines: readonly MapMachine[]
  canEdit: boolean
  onLocateMachine: (code: string) => void
}

/** Side list of a layout without zones (added in the app): the machines drawn on it. */
export function MachineListPanel({ lang, machines, canEdit, onLocateMachine }: Props) {
  const vi = lang === 'vi'
  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Box sx={{ px: 2, py: 1.5 }}>
        <Typography variant="subtitle1" component="h3">{vi ? 'Máy trên layout này' : 'Machines on this layout'}</Typography>
        <Typography variant="caption" color="text.secondary">{vi ? 'Chọn máy trên sơ đồ hoặc trong danh sách để xem chi tiết.' : 'Select a machine on the map or in the list to view it.'}</Typography>
      </Box>
      <Divider />
      {machines.length === 0 ? (
        <EmptyState compact title={vi ? 'Chưa đặt máy nào' : 'No machines yet'} description={canEdit ? (vi ? 'Bấm "Chỉnh sửa" để đặt máy lên layout.' : 'Press "Edit" to place machines.') : undefined} />
      ) : (
        <List dense disablePadding sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {machines.map((m) => (
            <ListItemButton key={m.code} onClick={() => onLocateMachine(m.code)} sx={{ py: 0.5 }}>
              <ListItemText primary={m.code} secondary={m.name} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: '0.8125rem' } }, secondary: { noWrap: true } }} />
              {!m.matched && <Chip size="small" variant="outlined" label={vi ? 'Ngoài dữ liệu' : 'Not in data'} />}
            </ListItemButton>
          ))}
        </List>
      )}
    </Stack>
  )
}
