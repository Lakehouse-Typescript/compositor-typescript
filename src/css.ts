import { Matrix, checkRect, type Rect } from "./matrix.js"
import { invalid, length, number } from "./length.js"

export type LengthResolver = (value: string, basis: number) => number

// Function arguments and individual properties have different separators.
// Nested CSS math must reach the length resolver as one token.
function split(input: string, comma = false) {
  const parts: string[] = []
  let start = 0,
    depth = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === "(") depth++
    else if (ch === ")") depth--
    else if (!depth && (comma ? ch === "," : /\s/.test(ch))) {
      const part = input.slice(start, i).trim()
      if (part || comma) parts.push(part)
      start = i + 1
    }
    if (depth < 0 || depth > 64) invalid()
  }
  if (depth !== 0) invalid()
  parts.push(input.slice(start).trim())
  if (parts.some((part) => !part)) invalid()
  return parts
}

function scalar(value: string) {
  if (!number.test(value)) invalid()
  return Number(value)
}
function factor(value: string) {
  return value.endsWith("%") ? scalar(value.slice(0, -1)) / 100 : scalar(value)
}
function angle(value: string) {
  const m = /(deg|grad|rad|turn)$/.exec(value)
  if (!m) {
    if (scalar(value) !== 0) invalid()
    return 0
  }
  const n = scalar(value.slice(0, m.index))
  return m[1] === "turn" ? n * 360 : m[1] === "grad" ? n * 0.9 : m[1] === "rad" ? (n * 180) / Math.PI : n
}
function rotation(parts: string[]) {
  if (parts.length === 1) return Matrix.rotate(angle(parts[0]))
  const firstAngle = /(deg|grad|rad|turn)$/.test(parts[0])
  const degrees = angle(firstAngle ? parts[0] : parts.at(-1)!)
  const axes = firstAngle ? parts.slice(1) : parts.slice(0, -1)
  if (axes.length === 1 && axes[0] === "z") return Matrix.rotate(degrees)
  if (axes.length === 3 && scalar(axes[0]) === 0 && scalar(axes[1]) === 0) {
    const z = scalar(axes[2])
    if (z) return Matrix.rotate(z < 0 ? -degrees : degrees)
  }
  return invalid()
}

function origin(source: string, box: Rect, resolve: LengthResolver) {
  const parts = split(source)
  if (parts.length > 3) invalid()
  if (parts[2] && (parts[2].includes("%") || !Number.isFinite(resolve(parts[2], 0)))) invalid()
  let [left, top = "center"] = parts
  const horizontal = (v: string) => v === "left" || v === "right"
  const vertical = (v: string) => v === "top" || v === "bottom"
  if (vertical(left) || horizontal(top)) {
    if ((!vertical(left) && left !== "center") || (!horizontal(top) && top !== "center")) invalid()
    ;[left, top] = [top, left]
  }
  const x =
    left === "center"
      ? box.width / 2
      : left === "left"
        ? 0
        : left === "right"
          ? box.width
          : resolve(left, box.width)
  const y =
    top === "center"
      ? box.height / 2
      : top === "top"
        ? 0
        : top === "bottom"
          ? box.height
          : resolve(top, box.height)
  return { x: box.x + x, y: box.y + y }
}

function operation(name: string, args: string[], box: Rect, resolve: LengthResolver): Matrix {
  const [x, y, z] = args
  const n = args.length
  const dx = (v: string) => resolve(v, box.width)
  const dy = (v: string) => resolve(v, box.height)
  const zeroZ = (v: string) => !v.includes("%") && resolve(v, 0) === 0
  switch (name) {
    case "matrix":
      if (n === 6) return new Matrix(...args.map(scalar))
      break
    case "matrix3d": {
      const m = args.map(scalar)
      if (n === 16 && [2, 3, 6, 7, 8, 9, 11, 14].every((i) => m[i] === 0) && m[10] === 1 && m[15] === 1)
        return new Matrix(m[0], m[1], m[4], m[5], m[12], m[13])
      break
    }
    case "translate":
      if (n <= 2) return Matrix.translate(dx(x), y ? dy(y) : 0)
      break
    case "translate3d":
      if (n === 3 && zeroZ(z)) return Matrix.translate(dx(x), dy(y))
      break
    case "translatex":
      if (n === 1) return Matrix.translate(dx(x))
      break
    case "translatey":
      if (n === 1) return Matrix.translate(0, dy(x))
      break
    case "translatez":
      if (n === 1 && zeroZ(x)) return Matrix.identity
      break
    case "scale":
      if (n <= 2) return Matrix.scale(factor(x), factor(y ?? x))
      break
    case "scalex":
      if (n === 1) return Matrix.scale(factor(x), 1)
      break
    case "scaley":
      if (n === 1) return Matrix.scale(1, factor(x))
      break
    case "scalez":
      if (n === 1 && factor(x) === 1) return Matrix.identity
      break
    case "scale3d":
      if (n === 3 && factor(z) === 1) return Matrix.scale(factor(x), factor(y))
      break
    case "rotate":
    case "rotatez":
      if (n === 1) return Matrix.rotate(angle(x))
      break
    case "rotate3d":
      if (n === 4) return rotation(args)
      break
    case "skew":
      if (n <= 2) return Matrix.skew(angle(x), angle(y ?? "0"))
      break
    case "skewx":
      if (n === 1) return Matrix.skew(angle(x))
      break
    case "skewy":
      if (n === 1) return Matrix.skew(0, angle(x))
      break
  }
  return invalid()
}

function functions(input: string, box: Rect, resolve: LengthResolver) {
  let result = Matrix.identity
  const head = /\s*([a-z][a-z0-9]*)\(/y
  let i = 0
  while (i < input.length) {
    head.lastIndex = i
    const match = head.exec(input)
    if (!match) invalid()
    const start = head.lastIndex
    i = start
    let depth = 1
    while (i < input.length && depth) {
      const ch = input[i++]
      if (ch === "(") depth++
      if (ch === ")") depth--
    }
    if (depth) invalid()
    const args = split(input.slice(start, i - 1), true)
    result = result.concat(operation(match[1], args, box, resolve))
  }
  return result
}

/**
 * Resolve used CSS transforms in the coordinate system of the supplied reference box.
 * An explicitly declared identity still establishes a transform. Absent and invalid
 * transforms return undefined. A custom length resolver should return NaN on failure.
 */
export function resolveTransform(
  style: Readonly<Record<string, string>>,
  box: Rect,
  resolveLength: LengthResolver = length,
): Matrix | undefined {
  const value = (name: string) => style[name]?.trim().toLowerCase()
  const active = (name: string) => {
    const s = value(name)
    return s !== "none" ? s : undefined
  }
  const translate = active("translate"),
    rotate = active("rotate"),
    scale = active("scale"),
    transform = active("transform")
  if (!translate && !rotate && !scale && !transform) return
  try {
    checkRect(box)
    const resolve: LengthResolver = (input, basis) => {
      if (number.test(input) && Number(input) !== 0) invalid()
      const result = resolveLength(input, basis)
      if (!Number.isFinite(result)) invalid()
      return result
    }
    let m = Matrix.identity
    if (translate) {
      const args = split(translate)
      m = operation(args.length === 3 ? "translate3d" : "translate", args, box, resolve)
    }
    if (rotate) m = m.concat(rotation(split(rotate)))
    if (scale) {
      const args = split(scale)
      m = m.concat(operation(args.length === 3 ? "scale3d" : "scale", args, box, resolve))
    }
    if (transform) m = m.concat(functions(transform, box, resolve))
    const pivot = origin(value("transform-origin") || "center", box, resolve)
    return m.around(pivot.x, pivot.y)
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return undefined
    throw error
  }
}
