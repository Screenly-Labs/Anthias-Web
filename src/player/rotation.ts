// Screen rotation as a CSS transform.
//
// The rotated stage is positioned from its own centre and given swapped
// dimensions, so a 90 degree rotation fills a portrait screen exactly.
// With the extension present a real chrome.system.display rotation is
// preferable (it rotates the compositor, not just our content), but the
// CSS path has to work on its own.

export type Rotation = 0 | 90 | 180 | 270

/** Coerce whatever is in settings to a cardinal angle. */
export function clampRotation(value: unknown): Rotation {
  const degrees = Number(value)
  if (!Number.isFinite(degrees)) return 0
  const normalised = ((Math.trunc(degrees) % 360) + 360) % 360
  switch (normalised) {
    case 90:
      return 90
    case 180:
      return 180
    case 270:
      return 270
    default:
      return 0
  }
}

export function applyRotation(element: HTMLElement, value: unknown): Rotation {
  const rotation = clampRotation(value)
  const quarterTurn = rotation === 90 || rotation === 270

  element.style.position = 'absolute'
  element.style.top = '50%'
  element.style.left = '50%'
  element.style.width = quarterTurn ? '100vh' : '100vw'
  element.style.height = quarterTurn ? '100vw' : '100vh'
  element.style.transformOrigin = 'center center'
  element.style.transform = `translate(-50%, -50%) rotate(${rotation}deg)`

  return rotation
}
