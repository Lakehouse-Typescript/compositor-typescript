import type { DrawItem, RenderTarget } from "./scene.js"
import type { Rect } from "./matrix.js"

export type Edges = { left: number; top: number; right: number; bottom: number }
const edges = ({ x, y, width, height }: Rect): Edges => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
})

export interface SkiaDrawing<M> {
  save(): unknown
  restore(): unknown
  saveLayerAlpha(alpha: number): unknown
  concat(matrix: M): unknown
  clipRect(rect: Edges, op: "intersect", antiAlias: boolean): unknown
  drawRect(rect: Edges, paint: { color: string; antiAlias: boolean }): unknown
}

/** Supply the Matrix constructor from skia-typescript, alongside its canvas or picture recorder. */
export function skiaTarget<M, T = unknown>(
  context: SkiaDrawing<M>,
  MatrixType: new (a: number, b: number, c: number, d: number, e: number, f: number) => M,
  draw?: (item: DrawItem<T>) => void,
): RenderTarget<T> {
  return {
    push(transform, opacity, clip) {
      if (opacity < 1) context.saveLayerAlpha(Math.round(opacity * 255))
      else context.save()
      try {
        context.concat(new MatrixType(...transform.toArray()))
        if (clip) context.clipRect(edges(clip), "intersect", true)
      } catch (error) {
        context.restore()
        throw error
      }
    },
    draw(item) {
      if (item.fill) context.drawRect(edges(item.rect), { color: item.fill, antiAlias: true })
      if (draw) {
        context.save()
        try {
          draw(item)
        } finally {
          context.restore()
        }
      }
    },
    pop() {
      context.restore()
    },
  }
}

export interface Bitmap {
  readonly width: number
  readonly height: number
}
export type Affine = { a: number; b: number; c: number; d: number; e: number; f: number }

export interface CanvasDrawing<S extends Bitmap> {
  readonly canvas: S
  globalAlpha: number
  fillStyle: unknown
  save(): void
  restore(): void
  getTransform(): Affine
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void
  beginPath(): void
  rect(x: number, y: number, width: number, height: number): void
  clip(): void
  fillRect(x: number, y: number, width: number, height: number): void
  drawImage(source: S, x: number, y: number): void
}

/** Supply a fresh transparent context for each translucent group. */
export function canvasTarget<S extends Bitmap, C extends CanvasDrawing<S> & { canvas: S }, T = unknown>(
  context: C & { canvas: S },
  layer?: (width: number, height: number) => C,
  draw?: (context: C, item: DrawItem<T>) => void,
): RenderTarget<T> {
  const stack: { parent: C; opacity: number }[] = []
  let current: C = context
  return {
    push(transform, opacity, clip) {
      const parent = current
      parent.save()
      try {
        if (opacity < 1) {
          if (!layer) throw new TypeError("Provide a layer factory for group opacity")
          const { width, height } = parent.canvas
          current = layer(width, height)
          if (
            current.canvas === parent.canvas ||
            stack.some((frame) => frame.parent.canvas === current.canvas) ||
            current.canvas.width !== width ||
            current.canvas.height !== height
          )
            throw new RangeError("Expected a fresh layer matching the target dimensions")
          const m = parent.getTransform()
          current.setTransform(m.a, m.b, m.c, m.d, m.e, m.f)
        }
        current.transform(...transform.toArray())
        if (clip) {
          current.beginPath()
          current.rect(clip.x, clip.y, clip.width, clip.height)
          current.clip()
          current.beginPath()
        }
        stack.push({ parent, opacity })
      } catch (error) {
        current = parent
        parent.restore()
        throw error
      }
    },
    draw(item) {
      const { rect, fill } = item
      if (fill) {
        current.fillStyle = fill
        current.fillRect(rect.x, rect.y, rect.width, rect.height)
      }
      if (draw) {
        current.save()
        try {
          draw(current, item)
        } finally {
          current.restore()
        }
      }
    },
    pop() {
      const { parent, opacity } = stack.pop()!
      const group = current
      current = parent
      try {
        if (opacity < 1) {
          parent.setTransform(1, 0, 0, 1, 0, 0)
          parent.globalAlpha *= opacity
          parent.drawImage(group.canvas, 0, 0)
        }
      } finally {
        parent.restore()
      }
    },
  }
}
