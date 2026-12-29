import { test } from "node:test"
import { strict as assert } from "node:assert"
import { Matrix, resolveTransform } from "compositor-typescript"

const box = { x: 100, y: 30, width: 200, height: 80 }
const close = (a, b) => assert(Math.abs(a - b) < 1e-9, a + " vs " + b)
const get = (transform, extra = {}) => resolveTransform({ transform, ...extra }, box)

test("affine composition multiplies on the right and preserves inputs", () => {
  const m = Matrix.translate(23, 16),
    s = Matrix.scale(4, -2)
  assert.deepEqual(m.concat(s).mapPoint(2, 1), { x: 31, y: 14 })
  assert.deepEqual(s.concat(m).mapPoint(2, 1), { x: 100, y: -34 })
  assert.deepEqual(m.toArray(), [1, 0, 0, 1, 23, 16])
  assert.throws(() => {
    m.a = 7
  }, TypeError)
  assert.deepEqual(Matrix.identity.inverse(), Matrix.identity)
  assert.deepEqual(Matrix.rotate(90).around(30, 20).mapPoint(33, 20), { x: 30, y: 23 })
  assert.deepEqual(Matrix.rotate(-90).mapRect(box), { x: 30, y: -300, width: 80, height: 200 })
  assert.deepEqual(Matrix.scale(-2, 3).mapRect(box), { x: -600, y: 90, width: 400, height: 240 })
})

test("every transformed corner lies in the mapped rectangle and inverse round-trips", () => {
  for (let i = 0; i < 500; i++) {
    const m = Matrix.rotate(i * 7.6)
      .concat(Matrix.skew(15, -20))
      .concat(Matrix.scale(i % 2 ? -1.2 : 0.2, 3))
      .around(40, 70)
    const inverse = m.inverse(),
      r = m.mapRect(box),
      points = []
    for (const x of [100, 300])
      for (const y of [30, 110]) {
        const p = m.mapPoint(x, y)
        points.push(p)
        const back = inverse.mapPoint(p.x, p.y)
        close(back.x, x)
        close(back.y, y)
      }
    close(Math.min(...points.map((p) => p.x)), r.x)
    close(Math.max(...points.map((p) => p.y)), r.y + r.height)
  }
})
test("singular matrices and extreme finite scales have defined inverse behavior", () => {
  assert.equal(Matrix.scale(0, 2).inverse(), null)
  assert.equal(new Matrix(2, 1, 4, 2, 7, 8).inverse(), null)
  for (const n of [1e-177, 1e177]) {
    const m = Matrix.scale(n, n * 2)
    close(m.concat(m.inverse()).d, 1)
  }
  assert.throws(() => new Matrix(Infinity), RangeError)
  assert.throws(() => Matrix.identity.mapRect({ ...box, width: -1 }), RangeError)
  assert.throws(() => Matrix.identity.mapPoint(NaN, 5), RangeError)
})
test("absence differs from an explicit zero transform or a singular transform", () => {
  assert.equal(resolveTransform({}, box), undefined)
  assert.equal(get("none", { translate: "none", rotate: "none", scale: "none" }), undefined)
  for (const t of ["rotate(0)", "translateZ(0px)", "scale(1)", "translateX(0%)", "matrix(1,0,0,1,0,0)"])
    assert.deepEqual(get(t), Matrix.identity, t)
  assert.deepEqual(resolveTransform({ translate: "0" }, box), Matrix.identity)
  assert.equal(get("scale(0)").inverse(), null)
})
test("CSS center, single-axis keywords, reversed origins, absolute lengths and percentages", () => {
  assert.deepEqual(get("rotate(180deg)").mapPoint(100, 30), { x: 300, y: 110 })
  for (const [origin, [x, y]] of [
    ["top", [200, 30]],
    ["left", [100, 70]],
    ["bottom right", [300, 110]],
    ["center left", [100, 70]],
    ["center bottom 8px", [200, 110]],
    ["-10px 125%", [90, 130]],
    ["100% 0", [300, 30]],
  ]) {
    assert.deepEqual(get("scale(0)", { "transform-origin": origin }).mapPoint(1, 2), { x, y }, origin)
  }
  assert.deepEqual(get("translate(25%, -20%)").toArray(), [1, 0, 0, 1, 50, -16])
  assert.deepEqual(get("translate(12pt, 2pc)").toArray(), [1, 0, 0, 1, 16, 32])
  assert.deepEqual(get("translateY(2.54cm) translateX(1in)").toArray(), [1, 0, 0, 1, 96, 96])
})
test("independent translate, rotate and scale precede the transform list", () => {
  const m = resolveTransform(
    {
      translate: "10% -25%",
      rotate: "z 100grad",
      scale: "200% .5",
      transform: "translateX(5px) scaleY(3)",
      "transform-origin": "left top",
    },
    box,
  )
  assert.deepEqual(m.mapPoint(100, 30), { x: 120, y: 20 })
  assert.deepEqual(m.mapPoint(102, 32), { x: 117, y: 24 })
  assert.deepEqual(get("rotateZ(.25turn)"), get("rotate3d(0,0,1,90deg)"))
  assert.deepEqual(get("rotate(-90deg)"), resolveTransform({ rotate: "90deg 0 0 -1" }, box))
  assert.deepEqual(get("ScAlE3D(2,3,1)translate3d(5px,10px,0px)"), get("matrix(2,0,0,3,10,30)"))
  assert.deepEqual(get("matrix3d(1,2,0,0,3,4,0,0,0,0,1,0,5,6,0,1)").toArray(), [1, 2, 3, 4, -205, -604])
  close(get("rotate(1.5707963267948966rad)").b, 1)
  close(get("skew(45deg,-45deg)").b, -1)
  close(get("skewX(45deg) skewY(45deg)").a, 2)
})
test("nested math and environment-specific length resolution retain axis bases", () => {
  const t = get("translate(calc(50% - 4px * 2), max(3px, clamp(0px, 20%, 32px)))")
  assert.deepEqual(t.toArray(), [1, 0, 0, 1, 92, 16])
  assert.deepEqual(get("translate(calc(-1 * (25% + 4px)), calc(2px / 4))").toArray(), [1, 0, 0, 1, -54, 0.5])
  const args = []
  const custom = resolveTransform(
    { transform: "translate(1em, calc(10vh + 5%))", "transform-origin": "2em 1vh" },
    box,
    (value, basis) => {
      args.push([value, basis])
      return value.includes("em") ? 16 : 40
    },
  )
  assert.deepEqual(args, [
    ["1em", 200],
    ["calc(10vh + 5%)", 80],
    ["2em", 200],
    ["1vh", 80],
  ])
  assert.deepEqual(custom, Matrix.translate(16, 40))
})
test("invalid values and unsupported three-dimensional operations reject the entire transform", () => {
  for (const t of [
    "scale(2) nonsense(4)",
    "translate(1 2)",
    "translate(10)",
    "rotate(90)",
    "rotateX(5deg)",
    "perspective(1px)",
    "scale(3,4,5)",
    "matrix(1,2,3)",
    "translateX(1px,2px)",
    "translate3d(0,0,12px)",
    "scale3d(1,1,0)",
    "matrix3d(1,0,0,0,0,1,0,0,0,0,1,.1,0,0,0,1)",
    "translateX(1em)",
    "translateY()",
    "translate(,10px)",
    "skew(2px)",
    "rotate(10deg))",
    "transform",
    "scale(NaN)",
    "scale(1e500)",
    "translateX(calc(5px + 1))",
    "translateX(calc(1px * 3px))",
    "translateX(calc(10px / 0))",
    "translateX(calc(5px+3px))",
    "translateX(calc(4px)) extra",
    "translateX(" + "calc(".repeat(100) + "2px" + ")".repeat(101),
  ])
    assert.equal(get(t), undefined, t)
  for (const v of [
    "top top",
    "left right",
    "4px left",
    "none",
    "bottom 20%",
    "center center 30%",
    "10px 20px 30px 40px",
  ])
    assert.equal(get("rotate(1turn)", { "transform-origin": v }), undefined, v)
  assert.equal(
    resolveTransform({ translate: "auto" }, box, () => NaN),
    undefined,
  )
  assert.equal(resolveTransform({ rotate: "x 30deg" }, box), undefined)
  assert.equal(resolveTransform({ scale: "1 2 3 4" }, box), undefined)
})

test("computed angles keep translated chart markers aligned with their hit coordinates", () => {
  const marker = { x: 20, y: 30, width: 100, height: 20 }
  const matrix = resolveTransform(
    { transform: "translateX(40px) rotate(calc(3 * 30deg))", "transform-origin": "left top" },
    marker,
  )
  assert.deepEqual(matrix?.mapRect(marker), { x: 40, y: 30, width: 20, height: 100 })
  assert.deepEqual(matrix.inverse().mapPoint(50, 100), { x: 90, y: 40 })
  assert.deepEqual(get("rotate(calc(1turn / 4))"), get("rotate(90deg)"))
  assert.deepEqual(get("rotate(calc(.25turn + 20grad))"), get("rotate(108deg)"))
  assert.deepEqual(get("rotate(calc(0deg))"), Matrix.identity)
  assert.deepEqual(get("rotate3d(0, 0, calc(1 - 2), calc(180deg / 2))"), get("rotate(-90deg)"))
  assert.deepEqual(resolveTransform({ rotate: "calc(1turn / 4) 0 0 -1" }, box), get("rotate(-90deg)"))
  assert.deepEqual(resolveTransform({ rotate: "z max(10deg, .25turn)" }, box), get("rotate(90deg)"))
  assert.deepEqual(get("skew(calc(45deg / 2), min(10grad, 11deg))"), get("skew(22.5deg, 9deg)"))
})

test("scale and matrix math preserve number, percentage and ratio semantics", () => {
  assert.deepEqual(get("scale(calc(3 / 4), clamp(10%, calc(25% * 2), 95%))"), get("scale(.75, .5)"))
  assert.deepEqual(resolveTransform({ scale: "calc(1 / 4) max(20%, 70%)" }, box), get("scale(.25,.7)"))
  assert.deepEqual(get("matrix(1,0,0,1,calc(3 * 4),min(13, 7))"), Matrix.translate(12, 7))
  assert.deepEqual(get("scale(calc(90deg / 1turn), calc(10px / 1in))"), get("scale(.25, " + 10 / 96 + ")"))
  assert.deepEqual(get("scale(calc(20% / 80%))"), get("scale(.25)"))
  for (const invalid of [
    "scaleX(calc(20% + 1))",
    "scaleX(min(50%, .5))",
    "scaleX(calc(1 / 0))",
    "scaleX(calc(10deg / 2px))",
    "rotate(calc(0))",
    "rotate(calc(1deg + 2))",
    "rotate(calc(3deg * 10deg))",
    "rotate(calc(1turn / 0))",
    "rotate3d(90deg, 0, 0, 1)",
    "skewY(calc(90%))",
    "translateX(calc(2deg))",
    "matrix(1,0,0,1,calc(10px),0)",
  ])
    assert.equal(get(invalid), undefined, invalid)
})

test("repeated transform lists retain per-element origins, percentages and custom lengths", () => {
  const transform = "rotate(calc(1turn / 4)) scaleX(calc(1 / 2))"
  for (const width of [100, 300, 800, 100]) {
    const reference = { ...box, width }
    const m = resolveTransform({ transform }, reference)
    const center = { x: box.x + width / 2, y: box.y + box.height / 2 }
    assert.deepEqual(m.mapPoint(center.x, center.y), center)
    assert.deepEqual(
      resolveTransform({ transform: "translateX(50%)" }, reference),
      Matrix.translate(width / 2),
    )
    const resolve = () => width / 10
    assert.deepEqual(
      resolveTransform({ transform: "translateX(1em)" }, reference, resolve),
      Matrix.translate(width / 10),
    )
    const pivot = resolveTransform({ transform, "transform-origin": "1em 1em" }, reference, resolve)
    const x = box.x + width / 10,
      y = box.y + width / 10
    assert.deepEqual(pivot.mapPoint(x, y), { x, y })
  }
})
