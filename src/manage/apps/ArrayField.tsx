// The repeated-group widget: Menu Board's items, World Clock's cities.
//
// Each row is a set of sub-fields composed into a single token by the
// item schema's `x-format`, which is what the launch URL carries
// (`item=Coffee|Espresso|3.10`). The composer and parser come from the
// store's own format helpers, so a row built here produces the token
// the app expects.

import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  applyItemFormat,
  fieldNames,
  parseItemToken,
} from '../../apps/item-format.ts'
import type { SettingSchema, SettingValue } from '../../apps/types.ts'

type Row = Record<string, string>

export function ArrayField({
  schema,
  value,
  onChange,
}: {
  schema: SettingSchema
  value: SettingValue
  onChange: (next: SettingValue) => void
}) {
  // Memoised on schema.items rather than derived inline: a manifest
  // whose array has no `items` would otherwise produce a fresh `{}` per
  // render, changing the keys and firing the effect below, which calls
  // onChange and re-renders the parent. That loop is reachable from a
  // manifest we do not control.
  const item = useMemo(() => schema.items ?? {}, [schema.items])
  const itemProps = item.properties ?? {}
  const keys = useMemo(() => fieldNames(item), [item])
  const format = item['x-format']
  const required = item.required ?? []
  const maxItems =
    typeof schema.maxItems === 'number' ? schema.maxItems : Infinity

  const [rows, setRows] = useState<Row[]>(() => seedRows(value, keys, format))

  const tokenFor = useCallback(
    (row: Row): string =>
      format
        ? applyItemFormat(format, row)
        : String(row[keys[0] ?? ''] ?? '').trim(),
    [format, keys],
  )

  useEffect(() => {
    const tokens = rows.map(tokenFor).filter(Boolean)
    // No rows, or only blank ones, means the setting is unset rather
    // than set to an empty list: an empty array would be saved into the
    // app values while the launch URL carries no token at all.
    onChange(tokens.length ? tokens : undefined)
    // onChange identity changes on every parent render; the tokens are
    // what matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, tokenFor])

  const update = (index: number, key: string, next: string) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, [key]: next } : row)),
    )

  return (
    <div>
      {rows.length === 0 && (
        <p style={{ opacity: 0.7, margin: '0 0 0.5rem' }}>
          None yet, use Add to create one.
        </p>
      )}

      {rows.map((row, index) => (
        <div
          key={index}
          style={{
            display: 'flex',
            gap: '0.5rem',
            alignItems: 'center',
            marginBottom: '0.5rem',
          }}
        >
          {keys.map((key) => (
            <input
              key={key}
              type="text"
              className="app-input"
              placeholder={itemProps[key]?.title ?? key}
              aria-label={itemProps[key]?.title ?? key}
              required={required.includes(key)}
              value={row[key] ?? ''}
              onChange={(event) => update(index, key, event.target.value)}
            />
          ))}
          <button
            type="button"
            className="app-btn app-btn-icon"
            title="Remove"
            onClick={() =>
              setRows((current) => current.filter((_row, i) => i !== index))
            }
          >
            <i className="ti ti-trash" />
          </button>
        </div>
      ))}

      <button
        type="button"
        className="app-btn app-btn-light"
        disabled={rows.length >= maxItems}
        onClick={() =>
          setRows((current) => [
            ...current,
            Object.fromEntries(keys.map((key) => [key, ''])),
          ])
        }
      >
        <i className="ti ti-plus" />
        <span>Add</span>
      </button>
    </div>
  )
}

/** Rebuilds editable rows from saved tokens. A token with fewer parts
 * than the format has fields is genuinely ambiguous (the composer drops
 * a blank field along with its separator), which parseItemToken
 * resolves the same way the store does. */
function seedRows(
  value: SettingValue,
  keys: string[],
  format: string | undefined,
): Row[] {
  if (!Array.isArray(value)) return []

  return value.map((token) => {
    const text = String(token ?? '')
    if (format) return parseItemToken(format, text) as Row
    const first = keys[0]
    return first ? { [first]: text } : {}
  })
}
