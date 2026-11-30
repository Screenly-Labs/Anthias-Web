// The device settings, minus the ones that only mean
// something on a Linux box (audio output device, SSL, resolution) and
// with the basic-auth section replaced by a PIN on the management
// route, since there is no server to authenticate against.

import { useEffect, useRef, useState } from 'react'

import type { Settings as SettingsShape } from '../../data/types.ts'
import { backupFileName } from '../../data/backup.ts'
import { ConfirmModal } from '../components/Modal.tsx'
import { DATE_FORMATS } from '../format.ts'
import { useLibrary, useSettings } from '../state.tsx'
import { usePageTitle } from '../useTitle.ts'
import { useAction } from '../toasts.tsx'

export function Settings() {
  const saved = useSettings()
  const library = useLibrary()
  const run = useAction()

  const [draft, setDraft] = useState<SettingsShape>(saved)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const syncedRef = useRef<SettingsShape>(saved)

  usePageTitle('Settings')

  // Another tab, or a restore, can move the saved settings under an
  // open form. Resyncing on object identity would be wrong: every write
  // clones the document, so an unrelated write would produce a new
  // settings object and wipe whatever was half-typed. Compare values,
  // and never clobber edits in progress.
  useEffect(() => {
    const previous = syncedRef.current
    syncedRef.current = saved
    if (dirty) return
    if (JSON.stringify(previous) === JSON.stringify(saved)) return
    setDraft(saved)
  }, [saved, dirty])

  const set = <K extends keyof SettingsShape>(
    key: K,
    value: SettingsShape[K],
  ) => {
    setDirty(true)
    setDraft((current) => ({ ...current, [key]: value }))
  }

  const save = async () => {
    setBusy(true)
    const ok = await run(() => library.saveSettings(draft), 'Settings saved')
    if (ok) setDirty(false)
    setBusy(false)
  }

  return (
    <div className="app-container">
      <div className="page-header-bar">
        <div className="page-header-bar__title">
          <h1 className="page-header">Settings</h1>
          <p className="page-header-bar__lede">
            Configure how this player behaves and what it should display.
          </p>
        </div>
      </div>

      <form
        className="settings-stack"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <section className="settings-section">
          <div className="settings-section__header">
            <div>
              <h2>Player identity</h2>
              <p className="settings-section__lede">
                A friendly name shown in this UI and in the page title.
              </p>
            </div>
          </div>
          <div className="app-floating">
            <input
              type="text"
              className="app-input"
              id="player_name"
              placeholder=" "
              value={draft.player_name}
              onChange={(event) => set('player_name', event.target.value)}
            />
            <label htmlFor="player_name">Player name</label>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section__header">
            <div>
              <h2>Display &amp; playback</h2>
              <p className="settings-section__lede">
                Default durations, rotation, and date format.
              </p>
            </div>
          </div>

          <div className="app-form-grid mb-4">
            <div className="app-floating">
              <input
                type="number"
                className="app-input"
                id="default_duration"
                min={1}
                placeholder=" "
                required
                value={draft.default_duration}
                onChange={(event) =>
                  set('default_duration', Number(event.target.value))
                }
              />
              <label htmlFor="default_duration">
                Default duration (seconds)
              </label>
            </div>
            <div className="app-floating">
              <input
                type="number"
                className="app-input"
                id="default_streaming_duration"
                min={1}
                placeholder=" "
                required
                value={draft.default_streaming_duration}
                onChange={(event) =>
                  set('default_streaming_duration', Number(event.target.value))
                }
              />
              <label htmlFor="default_streaming_duration">
                Default streaming duration (seconds)
              </label>
            </div>
          </div>

          <div className="app-form-grid mb-4">
            <div className="app-floating">
              <select
                className="app-select"
                id="screen_rotation"
                value={draft.screen_rotation}
                onChange={(event) =>
                  set('screen_rotation', Number(event.target.value))
                }
              >
                <option value={0}>Landscape (0°)</option>
                <option value={90}>Portrait (90°)</option>
                <option value={180}>Landscape, inverted (180°)</option>
                <option value={270}>Portrait, inverted (270°)</option>
              </select>
              <label htmlFor="screen_rotation">Screen rotation</label>
            </div>

            <div className="app-floating">
              <select
                className="app-select"
                id="date_format"
                value={draft.date_format}
                onChange={(event) => set('date_format', event.target.value)}
              >
                {DATE_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {format}
                  </option>
                ))}
              </select>
              <label htmlFor="date_format">Date format</label>
              <p className="text-xs text-black/60 mt-1 mb-0">
                Used where this app writes a date itself. The date pickers
                on the asset form are the browser&apos;s own, so they follow
                the device locale instead.
              </p>
            </div>
          </div>

          <div className="settings-toggles">
            <Toggle
              name="show_splash"
              label="Show splash screen"
              hint="Show the Anthias splash when nothing is scheduled."
              checked={draft.show_splash}
              onChange={(value) => set('show_splash', value)}
            />
            <Toggle
              name="shuffle_playlist"
              label="Shuffle playlist"
              hint="Randomise the play order on every loop."
              checked={draft.shuffle_playlist}
              onChange={(value) => set('shuffle_playlist', value)}
            />
            <Toggle
              name="use_24_hour_clock"
              label="Use 24-hour clock"
              hint="Display times in 24-hour format across the UI."
              checked={draft.use_24_hour_clock}
              onChange={(value) => set('use_24_hour_clock', value)}
            />
            <Toggle
              name="audio_muted"
              label="Mute audio"
              hint="Browsers block autoplay with sound unless a policy allows it. See docs/autoplay.md."
              checked={draft.audio_muted}
              onChange={(value) => set('audio_muted', value)}
            />
            <Toggle
              name="debug_logging"
              label="Debug logging"
              hint="Records what the player is doing to a Debug log on the System info page, to debug.log in this device's storage, and to the browser console. Turning it off deletes the file."
              checked={draft.debug_logging}
              onChange={(value) => set('debug_logging', value)}
            />
            <Toggle
              name="analytics_opt_out"
              label="Opt out of analytics"
              hint="Stops the anonymous daily usage report: version, browser OS, screen size and asset counts by type. Never asset names or URLs."
              checked={draft.analytics_opt_out}
              onChange={(value) => set('analytics_opt_out', value)}
            />
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section__header">
            <div>
              <h2>Management access</h2>
              <p className="settings-section__lede">
                A PIN asked for before this UI opens. It keeps a passer-by
                out of the playlist; it is not a login.
              </p>
            </div>
          </div>
          <div className="app-floating">
            <input
              type="text"
              inputMode="numeric"
              className="app-input"
              id="manage_pin"
              placeholder=" "
              value={draft.manage_pin ?? ''}
              onChange={(event) =>
                set('manage_pin', event.target.value.trim() || null)
              }
            />
            <label htmlFor="manage_pin">PIN (leave blank to disable)</label>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            className="app-btn app-btn-primary"
            disabled={busy}
          >
            <i className="ti ti-check" />
            <span>Save settings</span>
          </button>
        </div>
      </form>

      <BackupSection />
    </div>
  )
}

function BackupSection() {
  const library = useLibrary()
  const settings = useSettings()
  const run = useAction()

  const [busy, setBusy] = useState<'export' | 'restore' | null>(null)
  const [pending, setPending] = useState<File | null>(null)

  const exportBackup = async () => {
    setBusy('export')
    await run(async () => {
      const archive = await library.exportBackup()
      const url = URL.createObjectURL(archive)
      const link = document.createElement('a')
      link.href = url
      link.download = backupFileName(settings.player_name, new Date())
      link.click()
      // Revoked on the next tick: the click has already handed the blob
      // to the download manager, but revoking synchronously can race it.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }, 'Backup downloaded')
    setBusy(null)
  }

  const restore = async (archive: File) => {
    setBusy('restore')
    await run(async () => {
      const result = await library.restoreBackup(archive)
      if (result.skipped.length) {
        throw new Error(
          `Restored, but ignored ${result.skipped.length} unexpected entr${
            result.skipped.length === 1 ? 'y' : 'ies'
          } in the archive.`,
        )
      }
    }, 'Library restored')
    setBusy(null)
  }

  return (
    <section className="settings-section mt-4">
      <div className="settings-section__header">
        <div>
          <h2>Backup &amp; restore</h2>
          <p className="settings-section__lede">
            A zip of the playlist, the settings and every uploaded file.
            Storage is per origin, so this is also how a library moves to a
            different address.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="app-btn app-btn-primary"
          disabled={busy !== null}
          onClick={() => void exportBackup()}
        >
          <i className="ti ti-download" />
          <span>{busy === 'export' ? 'Preparing…' : 'Download backup'}</span>
        </button>

        <label
          className="app-btn app-btn-outline-dark"
          style={{ margin: 0, cursor: busy ? 'default' : 'pointer' }}
        >
          <i className="ti ti-upload" />
          <span>{busy === 'restore' ? 'Restoring…' : 'Restore from file'}</span>
          <input
            type="file"
            accept=".zip,application/zip"
            style={{ display: 'none' }}
            disabled={busy !== null}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) setPending(file)
            }}
          />
        </label>
      </div>

      {pending && (
        <ConfirmModal
          title="Restore from backup?"
          confirmLabel="Restore"
          danger
          body={
            <p className="m-0">
              This replaces the current playlist, settings and media with the
              contents of <strong>{pending.name}</strong>. Anything on this
              device that isn&apos;t in the archive is deleted.
            </p>
          }
          onConfirm={() => {
            const archive = pending
            setPending(null)
            void restore(archive)
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  )
}

function Toggle({
  name,
  label,
  hint,
  checked,
  onChange,
}: {
  name: string
  label: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex justify-between items-center gap-4 py-2 border-t border-black/5 first:border-t-0">
      <div className="min-w-0">
        <label className="block font-semibold text-sm" htmlFor={name}>
          {label}
        </label>
        <p className="text-xs text-black/60 mt-1 mb-0">{hint}</p>
      </div>
      <div className="app-check app-switch m-0 flex-none">
        <input
          type="checkbox"
          className="app-check-input"
          id={name}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
      </div>
    </div>
  )
}
