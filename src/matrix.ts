export interface Point {
  readonly x: number
  readonly y: number
}

export interface Rect extends Point {
  readonly width: number
  readonly height: number
}

export function finite(...values: number[]) {
  if (!values.every(Number.isFinite)) throw new RangeError("Expected finite coordinates")
}

export function checkRect(rect: Rect) {
  finite(rect.x, rect.y, rect.width, rect.height, rect.x + rect.width, rect.y + rect.height)
  if (rect.width < 0 || rect.height < 0) throw new RangeError("Expected nonnegative dimensions")
}

/** CSS and Canvas column-vector coefficients. Angles in the matrix API are degrees. */
export class Matrix {
  constructor(
    readonly a = 1,
    readonly b = 0,
    readonly c = 0,
    readonly d = 1,
    readonly e = 0,
    readonly f = 0,
  ) {
    finite(a, b, c, d, e, f)
    Object.freeze(this)
  }
  static readonly identity = new Matrix()
  static translate(x: number, y = 0) {
    return new Matrix(1, 0, 0, 1, x, y)
  }
  static scale(x: number, y = x) {
    return new Matrix(x, 0, 0, y)
  }
  static rotate(degrees: number) {
    const angle = degrees % 360
    if (angle % 90 === 0) {
      switch ((angle + 360) % 360) {
        case 90:
          return new Matrix(0, 1, -1, 0)
        case 180:
          return new Matrix(-1, 0, 0, -1)
        case 270:
          return new Matrix(0, -1, 1, 0)
        default:
          return Matrix.identity
      }
    }
    const rad = (angle * Math.PI) / 180
    const s = Math.sin(rad),
      c = Math.cos(rad)
    return new Matrix(c, s, -s, c)
  }
  static skew(xDegrees: number, yDegrees = 0) {
    return new Matrix(
      1,
      Math.tan(((yDegrees % 180) * Math.PI) / 180),
      Math.tan(((xDegrees % 180) * Math.PI) / 180),
      1,
    )
  }
  /** this × other, so the other transform acts first on a point. */
  concat(other: Matrix): Matrix {
    if (other === Matrix.identity) return this
    if (this === Matrix.identity) return other
    const { a, b, c, d, e, f } = this
    return new Matrix(
      a * other.a + c * other.b,
      b * other.a + d * other.b,
      a * other.c + c * other.d,
      b * other.c + d * other.d,
      a * other.e + c * other.f + e,
      b * other.e + d * other.f + f,
    )
  }
  /** Change the origin while keeping the existing translation in parent space. */
  around(x: number, y: number): Matrix {
    finite(x, y)
    const { a, b, c, d, e, f } = this
    return new Matrix(a, b, c, d, e + (1 - a) * x - c * y, f - b * x + (1 - d) * y)
  }
  inverse(): Matrix | null {
    const { a, b, c, d, e, f } = this
    // Normalize columns independently when the determinant would overflow or underflow.
    let den = a * d - b * c
    let p = d / den,
      q = -b / den,
      r = -c / den,
      s = a / den
    if (!den || !Number.isFinite(den)) {
      const u = Math.max(Math.abs(a), Math.abs(b)),
        v = Math.max(Math.abs(c), Math.abs(d))
      if (!u || !v) return null
      den = (a / u) * (d / v) - (b / u) * (c / v)
      if (!den) return null
      p = d / v / den / u
      q = -(b / u) / den / v
      r = -(c / v) / den / u
      s = a / u / den / v
    }
    const x = -(p * e + r * f),
      y = -(q * e + s * f)
    if (![p, q, r, s, x, y].every(Number.isFinite)) return null
    return new Matrix(p || 0, q || 0, r || 0, s || 0, x || 0, y || 0)
  }
  mapPoint(x: number, y: number): Point {
    const point = { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f }
    finite(point.x, point.y)
    return point
  }
  /** Axis-aligned extent of all four transformed corners. */
  mapRect(rect: Rect): Rect {
    checkRect(rect)
    const { x, y } = this.mapPoint(rect.x, rect.y)
    const ax = this.a * rect.width,
      bx = this.b * rect.width,
      cy = this.c * rect.height,
      dy = this.d * rect.height
    const result = {
      x: x + Math.min(0, ax) + Math.min(0, cy),
      y: y + Math.min(0, bx) + Math.min(0, dy),
      width: Math.abs(ax) + Math.abs(cy),
      height: Math.abs(bx) + Math.abs(dy),
    }
    checkRect(result)
    return result
  }
  toArray(): [number, number, number, number, number, number] {
    return [this.a, this.b, this.c, this.d, this.e, this.f]
  }
}
