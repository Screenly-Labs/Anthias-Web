import type { Asset } from '../../data/types.ts'
import { ImageRenderer } from './image.ts'
import { VideoRenderer, isStream } from './video.ts'
import { WebRenderer } from './web.ts'
import type { Renderer, RendererContext } from './types.ts'

export type RendererKind = 'image' | 'video' | 'web'

/** Dispatch on the mimetype: anything that isn't recognised
 * as image or video is treated as a web page, which is what makes a
 * bare URL asset work without the operator picking a type. */
export function rendererKind(asset: Asset): RendererKind {
  const mimetype = (asset.mimetype ?? '').toLowerCase()
  if (mimetype.startsWith('image/')) return 'image'
  if (mimetype.startsWith('video/') || isStream(asset)) return 'video'
  return 'web'
}

export function createRenderer(
  asset: Asset,
  context: RendererContext,
): Renderer {
  switch (rendererKind(asset)) {
    case 'image':
      return new ImageRenderer(asset, context)
    case 'video':
      return new VideoRenderer(asset, context)
    default:
      return new WebRenderer(asset, context)
  }
}

export type { Renderer, RendererContext } from './types.ts'
export { assetDurationMs, streamingDurationMs, wait } from './types.ts'
