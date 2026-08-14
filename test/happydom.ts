// Registers a DOM for `bun test`.
//
// The player's stage, renderers and splash all touch document, and the
// stage's layer swapping is where the one serious playback bug lived,
// so it needs real coverage rather than a manual checklist.
import { GlobalRegistrator } from '@happy-dom/global-registrator'

GlobalRegistrator.register()
