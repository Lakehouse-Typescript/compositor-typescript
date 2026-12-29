const units = new Map([
  ["px", 1],
  ["pt", 96 / 72],
  ["pc", 16],
  ["in", 96],
  ["cm", 96 / 2.54],
  ["mm", 96 / 25.4],
  ["q", 96 / 101.6],
])

export const number = /^[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?$/
const dimension = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)([a-z]+|%)?$/
export function invalid(): never {
  throw new SyntaxError("Invalid transform")
}

type Value = { value: number; kind: "number" | "length" | "angle" | "percentage" }

function literal(source: string, basis?: number): Value {
  const m = dimension.exec(source)
  if (!m) invalid()
  const unit = m[2]
  const n = Number(m[1])
  if (!Number.isFinite(n)) invalid()
  if (!unit) return { value: n, kind: "number" }
  if (unit === "deg" || unit === "grad" || unit === "turn" || unit === "rad") {
    const value =
      unit === "turn" ? n * 360 : unit === "grad" ? n * 0.9 : unit === "rad" ? (n * 180) / Math.PI : n
    return { value, kind: "angle" }
  }
  if (unit === "%") {
    // Only translation and origin percentages resolve against the reference box.
    if (basis === undefined) return { value: n, kind: "percentage" }
    return { value: n * (basis / 100), kind: "length" }
  }
  const factor = units.get(unit)
  if (factor === undefined) invalid()
  return { value: n * factor, kind: "length" }
}

/** Resolve a CSS expression while retaining its dimension for the caller. */
export function quantity(source: string, basis?: number): Value {
  if (!source.includes("(")) return literal(source, basis)
  const token = /\s*(\d*\.?\d+(?:e[+-]?\d+)?(?:[a-z]+|%)?|[a-z]+|.)/y
  let index = 0
  function next() {
    token.lastIndex = index
    const m = token.exec(source)
    if (!m) return ""
    index = token.lastIndex
    return m[1]
  }
  let current = next()
  function take(value: string) {
    if (current !== value) return false
    current = next()
    return true
  }
  function primary(depth: number): Value {
    if (depth > 48) invalid()
    const negative = take("-")
    if (!negative) take("+")
    const head = current
    current = next()
    let result: Value
    if (head === "(" || take("(")) {
      const values = [sum(depth + 1)]
      while (take(",")) values.push(sum(depth + 1))
      if (!take(")")) invalid()
      result = values[0]
      if (values.some((v) => v.kind !== result.kind)) invalid()
      if (head === "min" || head === "max") {
        for (const item of values) result.value = Math[head](result.value, item.value)
      } else if (head === "clamp" && values.length === 3)
        result.value = Math.max(result.value, Math.min(values[1].value, values[2].value))
      else if ((head !== "calc" && head !== "(") || values.length !== 1) invalid()
    } else result = literal(head, basis)
    if (negative) result.value = -result.value
    return result
  }
  function product(depth: number) {
    const left = primary(depth)
    while (current === "*" || current === "/") {
      const divide = take("/")
      if (!divide) take("*")
      const right = primary(depth)
      if (divide) {
        if (!right.value) invalid()
        if (right.kind === left.kind) left.kind = "number"
        else if (right.kind !== "number") invalid()
      } else if (left.kind === "number") left.kind = right.kind
      else if (right.kind !== "number") invalid()
      left.value = divide ? left.value / right.value : left.value * right.value
    }
    return left
  }
  function sum(depth: number) {
    const left = product(depth)
    while (current === "+" || current === "-") {
      if (!/\s/.test(source[index - 2]) || !/\s/.test(source[index])) invalid()
      const add = take("+")
      if (!add) take("-")
      const right = product(depth)
      if (right.kind !== left.kind) invalid()
      left.value += add ? right.value : -right.value
    }
    return left
  }
  if (!/^(calc|min|max|clamp)\(/.test(source)) invalid()
  const result = primary(0)
  if (!Number.isFinite(result.value) || current !== "" || index < source.length) invalid()
  return result
}

/** A bare zero is valid in a length position, a computed number has its own type. */
export function length(source: string, basis: number): number {
  const { value, kind } = quantity(source, basis)
  if (kind !== "length" && !(kind === "number" && value === 0 && number.test(source))) invalid()
  return value
}
