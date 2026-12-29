import type { FixedAsset } from '../types/fixedAsset'

/** Main machine of an accessory / upgrade code: "A-1334-1", "A-1334-K" -> "A-1334"; other codes are unchanged. */
export function mainMachineCode(code: string): string {
  return /^([A-Z]+-\d+)-/.exec(code.trim())?.[1] ?? code.trim()
}

/**
 * Drawn machine code -> its asset rows: the machine itself first, then its accessories ("A-1334", "A-1334-1", ...).
 * Drawings label only the main code, and some machines exist in the data only with a suffix ("A-006" -> "A-006-1").
 */
export function assetsByMachine<R extends Pick<FixedAsset, 'code'>>(rows: readonly R[]): Map<string, R[]> {
  const out = new Map<string, R[]>()
  for (const r of rows) {
    const main = mainMachineCode(r.code)
    const group = out.get(main)
    if (!group) out.set(main, [r])
    else if (r.code === main) group.unshift(r)
    else group.push(r)
  }
  return out
}
