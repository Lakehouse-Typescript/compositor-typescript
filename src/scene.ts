import { Matrix, finite, type Point, type Rect } from "./matrix.js"
import { clippedPolygon, contains, extent, snapshot, union } from "./geometry.js"

/** A node in parent coordinates. The local transform applies to its own rect, clip and children. */
export interface Layer<T = unknown> {
  readonly id: string
  readonly rect?: Rect
  readonly fill?: string
  readonly data?: T
  readonly transform?: Matrix
  readonly clip?: Rect
  readonly zIndex?: number
  readonly opacity?: number
  readonly interactive?: boolean
  readonly children?: readonly Layer<T>[]
}

export interface DrawItem<T = unknown> {
  readonly id: string
  readonly rect: Rect
  readonly fill?: string
  readonly data?: T
  /** Product of the local and all enclosing transforms. */
  readonly world: Matrix
  /** Visible world-space bounds after all enclosing clips. */
  readonly bounds: Rect
  /** Product of group opacities, for inspection. Targets composite groups during pop. */
  readonly opacity: number
}

export interface Hit<T = unknown> extends Point {
  readonly item: DrawItem<T>
}

export type Command<T = unknown> =
  | { readonly op: "push"; readonly transform: Matrix; readonly opacity: number; readonly clip?: Rect }
  | { readonly op: "draw"; readonly item: DrawItem<T> }
  | { readonly op: "pop" }

export interface RenderTarget<T = unknown> {
  /** Begin a local coordinate system. Composite opacities below 1 as isolated groups. */
  push(transform: Matrix, opacity: number, clip?: Rect): void
  draw(item: DrawItem<T>): void
  pop(): void
}

/** Replay a display list, unwinding the target stack even when a draw throws. */
export function replay<T>(commands: readonly Command<T>[], target: RenderTarget<T>): void {
  let depth = 0
  try {
    for (const command of commands) {
      switch (command.op) {
        case "push":
          target.push(command.transform, command.opacity, command.clip)
          depth++
          break
        case "draw":
          target.draw(command.item)
          break
        case "pop":
          if (!depth) throw new RangeError("Unmatched pop")
          depth--
          target.pop()
          break
        default:
          throw new TypeError("Unknown drawing command")
      }
    }
    if (depth) throw new RangeError("Unclosed layer")
  } finally {
    while (depth-- > 0) target.pop()
  }
}

interface Mask {
  readonly rect: Rect
  readonly inverse: Matrix
  readonly polygon: Point[]
  readonly parent?: Mask
}

interface Candidate<T> {
  item: DrawItem<T>
  inverse: Matrix
  mask?: Mask
}

function sorted<T>(layers: readonly Layer<T>[]) {
  return layers.length < 2 ? layers : [...layers].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
}

/** A reusable snapshot of a layer tree. User data is shared by reference. */
export class Scene<T = unknown> {
  readonly commands: readonly Command<T>[]
  readonly paintOrder: readonly DrawItem<T>[]
  readonly #hits: Candidate<T>[] = []
  readonly #world = new Map<string, Matrix>()
  readonly #bounds = new Map<string, Rect | null>()
  readonly #area: Rect | null

  constructor(layers: readonly Layer<T>[]) {
    const commands: Command<T>[] = [],
      items: DrawItem<T>[] = []
    const visit = (
      layer: Layer<T>,
      parent: Matrix,
      alpha: number,
      mask: Mask | undefined,
      depth: number,
    ): Rect | null => {
      if (depth > 512) throw new RangeError("Maximum layer depth is 512")
      const { id, transform = Matrix.identity, opacity = 1, zIndex = 0 } = layer
      if (typeof id !== "string" || !id || this.#world.has(id))
        throw new TypeError("Expected unique, nonempty layer ids")
      finite(opacity, zIndex)
      if (opacity < 0 || opacity > 1) throw new RangeError("Opacity must be between 0 and 1")
      if (!(transform instanceof Matrix)) throw new TypeError("Expected a Matrix for layer " + id)
      const world = parent.concat(transform)
      this.#world.set(id, world)
      const inverse = world.inverse()
      const rect = layer.rect && snapshot(layer.rect)
      const clip = layer.clip && snapshot(layer.clip)
      if (clip && inverse)
        mask = { rect: clip, inverse, parent: mask, polygon: clippedPolygon(world, clip, mask?.polygon) }
      const effective = inverse && (!mask || mask.polygon.length) ? alpha * opacity : 0
      const mark = commands.length
      commands.push(Object.freeze({ op: "push" as const, transform, opacity, clip }))
      let area: Rect | null = null
      if (rect && inverse && effective > 0) {
        area = extent(clippedPolygon(world, rect, mask?.polygon))
        if (area) {
          const item: DrawItem<T> = Object.freeze({
            id,
            rect,
            world,
            fill: layer.fill,
            data: layer.data,
            bounds: area,
            opacity: effective,
          })
          items.push(item)
          commands.push(Object.freeze({ op: "draw" as const, item }))
          if (layer.interactive !== false) this.#hits.push({ item, inverse, mask })
        }
      }
      if (layer.children)
        for (const child of sorted(layer.children))
          area = union(area, visit(child, world, effective, mask, depth + 1))
      if (area) commands.push(Object.freeze({ op: "pop" as const }))
      else commands.length = mark
      this.#bounds.set(id, area)
      return area
    }
    let area: Rect | null = null
    for (const layer of sorted(layers)) area = union(area, visit(layer, Matrix.identity, 1, undefined, 1))
    this.#area = area
    this.commands = Object.freeze(commands)
    this.paintOrder = Object.freeze(items)
    Object.freeze(this)
  }

  /** Visible scene or subtree bounds. A fully clipped or empty subtree has null bounds. */
  bounds(id?: string): Rect | null {
    if (id === undefined) return this.#area
    if (!this.#bounds.has(id)) throw new RangeError("Unknown layer " + id)
    return this.#bounds.get(id)!
  }

  world(id: string): Matrix {
    const matrix = this.#world.get(id)
    if (!matrix) throw new RangeError("Unknown layer " + id)
    return matrix
  }

  /** Visit interactive layers front to back. Returned coordinates are local to each item. */
  *hits(x: number, y: number): IterableIterator<Hit<T>> {
    finite(x, y)
    for (let i = this.#hits.length - 1; i >= 0; i--) {
      const { item, inverse, mask } = this.#hits[i]
      const box = item.bounds
      if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue
      const point = inverse.mapPoint(x, y)
      if (!contains(item.rect, point)) continue
      let clip = mask
      while (clip && contains(clip.rect, clip.inverse.mapPoint(x, y))) clip = clip.parent
      if (!clip) yield { item, ...point }
    }
  }

  hitTest(x: number, y: number): Hit<T> | null {
    return this.hits(x, y).next().value ?? null
  }

  replay(target: RenderTarget<T>): void {
    replay(this.commands, target)
  }
}
