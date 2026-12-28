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

type Value = { value: number; scalar: boolean }

function literal(source: string, basis: number): Value {
  const m = dimension.exec(source)
  if (!m) invalid()
  const unit = m[2]
  const factor = unit === "%" ? basis / 100 : unit ? units.get(unit) : 1
  if (factor === undefined) invalid()
  return { value: Number(m[1]) * factor, scalar: !unit }
}

/** Evaluate absolute lengths, percentages and dimensionally valid CSS math. */
export function length(source: string, basis: number): number {
  if (!source.includes("(")) {
    const { value, scalar } = literal(source, basis)
    if (scalar && value !== 0) invalid()
    return value
  }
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
      if (values.some((v) => v.scalar !== result.scalar)) invalid()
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
      if ((divide || !left.scalar) && !right.scalar) invalid()
      left.value = divide ? left.value / right.value : left.value * right.value
      left.scalar = left.scalar && right.scalar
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
      if (right.scalar !== left.scalar) invalid()
      left.value += add ? right.value : -right.value
    }
    return left
  }
  if (!/^(calc|min|max|clamp)\(/.test(source)) invalid()
  const result = primary(0)
  if (result.scalar || current !== "" || index < source.length) invalid()
  return result.value
}
