import type { Rect } from "./matrix.js"
import { invalid } from "./length.js"

export type LengthResolver = (value: string, basis: number) => number

// Function arguments and individual properties have different separators.
// Nested CSS math must reach the length resolver as one token.
export function split(input: string, comma = false) {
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

export function origin(source: string, box: Rect, resolve: LengthResolver) {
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
