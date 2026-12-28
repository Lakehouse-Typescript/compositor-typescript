import { checkRect, type Matrix, type Point, type Rect } from "./matrix.js"

export function snapshot(box: Rect) {
  checkRect(box)
  return Object.freeze({ x: box.x, y: box.y, width: box.width, height: box.height })
}

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return snapshot({
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  })
}

export function contains(box: Rect, { x, y }: Point) {
  return x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height
}

type Polygon = Point[]

function cross(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}

// Keep convex clip intersections in world space. Intersecting translated
// bounding boxes alone leaves false positives in the corners of a rotation.
export function clippedPolygon(m: Matrix, { x, y, width: w, height: h }: Rect, clip?: Polygon): Polygon {
  if (!w || !h) return []
  let output = [m.mapPoint(x, y), m.mapPoint(x + w, y), m.mapPoint(x + w, y + h), m.mapPoint(x, y + h)]
  if (cross(output[0], output[1], output[2]) < 0) output.reverse()
  if (!clip) return output
  if (!clip.length) return []
  let a = clip.at(-1)!
  for (const b of clip) {
    const input = output
    if (!input.length) break
    output = []
    let previous = input.at(-1)!,
      side = cross(a, b, previous)
    for (const point of input) {
      const next = cross(a, b, point)
      if (side < 0 !== next < 0) {
        const t = side / (side - next)
        output.push({
          x: previous.x + t * (point.x - previous.x),
          y: previous.y + t * (point.y - previous.y),
        })
      }
      if (next >= 0) output.push(point)
      previous = point
      side = next
    }
    a = b
  }
  if (output.length < 3) return []
  const first = output[0]
  for (let i = 1; i + 1 < output.length; i++) if (cross(first, output[i], output[i + 1]) !== 0) return output
  return []
}

export function extent(points: Polygon): Rect | null {
  if (!points.length) return null
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const p of points) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  return snapshot({ x, y, width: right - x, height: bottom - y })
}
