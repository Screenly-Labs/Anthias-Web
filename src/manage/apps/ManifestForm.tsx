// The manifest-driven config form.
//
// An app's manifest describes its settings as JSON Schema; widgetFor()
// decides which control each one gets, so a new schema type is handled
// in one place rather than here.

import { useState } from 'react'

import { selectOptionLabel } from '../../apps/select-label.ts'
import type {
  AppManifest,
  SettingSchema,
  SettingValue,
  SettingValues,
} from '../../apps/types.ts'
import { widgetFor } from '../../apps/widget-for.ts'
import { ArrayField } from './ArrayField.tsx'

export function defaultsOf(manifest: AppManifest): SettingValues {
  const properties = manifest.settings?.properties ?? {}
  const defaults: SettingValues = {}
  for (const [key, schema] of Object.entries(properties)) {
    if (schema.default !== undefined) {
      defaults[key] = schema.default as SettingValue
    }
  }
  return defaults
}

export function ManifestForm({
  manifest,
  values,
  onChange,
}: {
  manifest: AppManifest
  values: SettingValues
  onChange: (key: string, value: SettingValue) => void
}) {
  const properties = manifest.settings?.properties ?? {}
  const entries = Object.entries(properties)

  if (!entries.length) {
    return (
      <p style={{ opacity: 0.7 }}>
        This app has nothing to configure. Add it and it plays as it is.
      </p>
    )
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {entries.map(([key, schema]) => {
        const widget = widgetFor(schema)
        // An object that isn't a {lat,lng} pair has no generic control.
        // Skipping beats mis-rendering it into a wrong launch URL.
        if (widget === 'unsupported') return null

        const current = key in values ? values[key] : schema.default

        return (
          <div key={key}>
            <label
              className="block font-semibold text-sm"
              htmlFor={`app-setting-${key}`}
              style={{ marginBottom: '0.35rem' }}
            >
              {schema.title ?? key}
            </label>
            {schema.description && (
              <p
                style={{
                  opacity: 0.7,
                  fontSize: '0.8rem',
                  margin: '0 0 0.4rem',
                }}
              >
                {schema.description}
              </p>
            )}
            <Control
              id={`app-setting-${key}`}
              widget={widget}
              schema={schema}
              value={current as SettingValue}
              onChange={(next) => onChange(key, next)}
            />
          </div>
        )
      })}
    </div>
  )
}

function Control({
  id,
  widget,
  schema,
  value,
  onChange,
}: {
  id: string
  widget: string
  schema: SettingSchema
  value: SettingValue
  onChange: (next: SettingValue) => void
}) {
  switch (widget) {
    case 'select':
      return (
        <select
          id={id}
          className="app-select"
          value={String(value ?? '')}
          onChange={(event) => onChange(coerce(schema, event.target.value))}
        >
          {(schema.enum ?? []).map((option) => (
            <option key={String(option)} value={String(option)}>
              {selectOptionLabel(schema, option as SettingValue)}
            </option>
          ))}
        </select>
      )

    case 'toggle':
      return (
        <div className="app-check app-switch m-0">
          <input
            id={id}
            type="checkbox"
            className="app-check-input"
            checked={Boolean(value)}
            onChange={(event) => onChange(event.target.checked)}
          />
        </div>
      )

    case 'number':
      return (
        <input
          id={id}
          type="number"
          className="app-input"
          min={schema.minimum}
          max={schema.maximum}
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(event) =>
            onChange(event.target.value === '' ? undefined : Number(event.target.value))
          }
        />
      )

    case 'datetime':
    case 'date':
    case 'time':
      return (
        <input
          id={id}
          type={widget === 'datetime' ? 'datetime-local' : widget}
          className="app-input"
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value || undefined)}
        />
      )

    case 'array':
      return (
        <ArrayField schema={schema} value={value} onChange={onChange} />
      )

    case 'location-map':
      return <LocationField value={value} onChange={onChange} />

    default:
      return (
        <input
          id={id}
          type="text"
          className="app-input"
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value || undefined)}
        />
      )
  }
}

/** A {lat,lng} pair, entered as two numbers rather than picked off a
 * map. The value shape and the launch URL are the same either way.
 *
 * Both coordinates are held locally because the value is only committed
 * once the pair is complete: reading the partial value back from the
 * prop would discard the first coordinate before the second arrives. */
function LocationField({
  value,
  onChange,
}: {
  value: SettingValue
  onChange: (next: SettingValue) => void
}) {
  const point = (value ?? {}) as { lat?: unknown; lng?: unknown }

  const [lat, setLat] = useState(
    point.lat === undefined ? '' : String(point.lat),
  )
  const [lng, setLng] = useState(
    point.lng === undefined ? '' : String(point.lng),
  )

  const commit = (nextLat: string, nextLng: string) => {
    setLat(nextLat)
    setLng(nextLng)

    const parsedLat = Number(nextLat)
    const parsedLng = Number(nextLng)
    const complete =
      nextLat !== '' &&
      nextLng !== '' &&
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng)

    onChange(complete ? ({ lat: parsedLat, lng: parsedLng } as SettingValue) : undefined)
  }

  return (
    <div className="app-form-grid">
      <input
        type="number"
        className="app-input"
        step="any"
        placeholder="Latitude"
        aria-label="Latitude"
        value={lat}
        onChange={(event) => commit(event.target.value, lng)}
      />
      <input
        type="number"
        className="app-input"
        step="any"
        placeholder="Longitude"
        aria-label="Longitude"
        value={lng}
        onChange={(event) => commit(lat, event.target.value)}
      />
    </div>
  )
}

/** A select's options keep their schema type: a numeric enum must not
 * come back as a string, or the launch URL and the saved values would
 * disagree with the manifest's defaults. */
function coerce(schema: SettingSchema, raw: string): SettingValue {
  if (schema.type === 'number' || schema.type === 'integer') {
    return raw === '' ? undefined : Number(raw)
  }
  if (schema.type === 'boolean') return raw === 'true'
  return raw
}
