import {
  DEFAULT_CONFIG,
  readConfig,
  readDetectedUrl,
  writeConfig,
} from './shared.ts'

const form = document.querySelector('form')!
const status = document.querySelector('#status')!

const fields = {
  playerUrl: document.querySelector<HTMLInputElement>('#playerUrl')!,
  launchOnStartup: document.querySelector<HTMLInputElement>('#launchOnStartup')!,
  keepOpen: document.querySelector<HTMLInputElement>('#keepOpen')!,
  unblockFraming: document.querySelector<HTMLInputElement>('#unblockFraming')!,
  watchdog: document.querySelector<HTMLInputElement>('#watchdog')!,
}

const detected = document.querySelector('#detected')!

async function load(): Promise<void> {
  const config = await readConfig()
  const learned = await readDetectedUrl()

  detected.textContent = ''
  if (config.playerUrl) {
    detected.append(`Using the override below: ${config.playerUrl}`)
  } else if (learned) {
    detected.append(`Player found at ${learned}`)
  } else {
    detected.append(
      'Waiting for the player. Open it in a tab once and this fills in by itself.',
    )
  }

  fields.playerUrl.value = config.playerUrl
  fields.launchOnStartup.checked = config.launchOnStartup
  fields.keepOpen.checked = config.keepOpen
  fields.unblockFraming.checked = config.unblockFraming
  fields.watchdog.checked = config.watchdog
}

form.addEventListener('submit', (event) => {
  event.preventDefault()

  const playerUrl = fields.playerUrl.value.trim()
  if (playerUrl) {
    try {
      const parsed = new URL(playerUrl)
      if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
        status.textContent =
          'The player needs HTTPS (or localhost): its storage APIs are not available otherwise.'
        return
      }
    } catch {
      status.textContent = 'That is not a valid URL.'
      return
    }
  }

  void writeConfig({
    ...DEFAULT_CONFIG,
    playerUrl,
    launchOnStartup: fields.launchOnStartup.checked,
    keepOpen: fields.keepOpen.checked,
    unblockFraming: fields.unblockFraming.checked,
    watchdog: fields.watchdog.checked,
  }).then(() => {
    status.textContent = 'Saved.'
    void load()
  })
})

void load()
