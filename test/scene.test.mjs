import { test } from "node:test"
import { strict as assert } from "node:assert"
import { Scene, Matrix, replay, canvasTarget } from "compositor-typescript"
const rect = (x, y, width, height) => ({ x, y, width, height })
const area = rect(0, 0, 20, 20)
const shape = (id, opts = {}) => ({ id, rect: area, fill: "black", ...opts })
const ids = (scene) => scene.paintOrder.map((item) => item.id)
const hit = (scene, x, y) => scene.hitTest(x, y)?.item.id
const close = (a, b) => assert(Math.abs(a - b) < 1e-9, a + " vs " + b)

test("stable stacking keeps each nested subtree together and hit testing walks it in reverse", () => {
  const children = [
    shape("top", { zIndex: 2 }),
    shape("first"),
    shape("base", { zIndex: -1 }),
    shape("last", { children: [shape("nested", { zIndex: 100 })] }),
  ]
  const scene = new Scene([shape("parent", { children }), shape("overlay", { interactive: false })])
  assert.deepEqual(ids(scene), ["parent", "base", "first", "last", "nested", "top", "overlay"])
  assert.deepEqual(
    [...scene.hits(5, 5)].map((h) => h.item.id),
    ["top", "nested", "last", "first", "base", "parent"],
  )
  assert.equal(children[0].id, "top")
  assert.equal(hit(scene, 0, 0), "top")
  assert.equal(scene.hitTest(20, 0), null)
  assert.equal(scene.hitTest(0, 20), null)
})
test("nested transforms, inverse coordinates and overflow descendants all use local geometry", () => {
  const scene = new Scene([
    {
      id: "root",
      transform: Matrix.translate(30, 80),
      children: [
        shape("inner", {
          transform: Matrix.rotate(-90),
          children: [
            shape("detail", { transform: Matrix.translate(0, 30).concat(Matrix.scale(2)), data: 42 }),
          ],
        }),
      ],
    },
  ])
  assert.deepEqual(scene.bounds("inner"), rect(30, 40, 70, 40))
  assert.deepEqual(scene.bounds(), scene.bounds("root"))
  const point = scene.world("detail").mapPoint(4, 7)
  const result = scene.hitTest(point.x, point.y)
  assert.equal(result.item.id, "detail")
  assert.equal(result.item.data, 42)
  assert.deepEqual([result.x, result.y], [4, 7])
  assert.equal(hit(scene, 32, 78), "inner")
  assert.equal(hit(scene, 35, 18), undefined)
  assert.equal(hit(scene, 70, 80), "detail")
})
test("intersecting rotated clips keep a tight polygon instead of intersecting axis-aligned bounds", () => {
  const scene = new Scene([
    {
      id: "diamond",
      clip: rect(-10, -10, 20, 20),
      transform: Matrix.rotate(45),
      children: [
        {
          id: "slice",
          transform: Matrix.rotate(-45),
          clip: rect(-20, 10, 40, 10),
          children: [
            shape("tile", { rect: rect(-20, -20, 40, 40) }),
            shape("excluded", { rect: rect(8, 10, 5, 10) }),
          ],
        },
      ],
    },
  ])
  const limit = 10 * Math.SQRT2 - 10
  const box = scene.bounds()
  close(box.x, -limit)
  close(box.width, limit * 2)
  close(box.height, limit)
  assert.equal(scene.bounds("excluded"), null)
  assert.deepEqual(ids(scene), ["tile"])
  assert.equal(hit(scene, 2, 11), "tile")
  assert.equal(hit(scene, 4, 13), undefined)
  assert.equal(hit(scene, 0, 9), undefined)
})
test("negative scale preserves clip orientation and half-open edges", () => {
  const scene = new Scene([
    { id: "mirror", transform: Matrix.scale(-1, 1), clip: rect(0, 0, 10, 10), children: [shape("child")] },
  ])
  assert.deepEqual(scene.bounds(), rect(-10, 0, 10, 10))
  assert.equal(hit(scene, 0, 5), "child")
  assert.equal(hit(scene, -10, 5), undefined)
  assert.equal(hit(scene, -9, 5), "child")
})
test("transparent, collapsed, fully clipped and zero-area branches keep their ids with empty bounds", () => {
  const scene = new Scene([
    shape("alpha", { opacity: 0, children: [shape("descendant")] }),
    shape("zero", { transform: Matrix.scale(0, 1) }),
    shape("empty", { rect: rect(0, 0, 1, 0) }),
    shape("outside", { clip: rect(20, 20, 20, 20) }),
    shape("parent", { clip: rect(0, 0, 0, 30), children: [shape("grandchild")] }),
  ])
  for (const id of ["zero", "empty", "outside", "alpha", "parent", "grandchild", "descendant"])
    assert.equal(scene.bounds(id), null)
  assert.equal(scene.bounds(), null)
  assert.equal(scene.hitTest(5, 5), null)
  assert.deepEqual(scene.commands, [])
})
test("editing input geometry and arrays leaves the recorded snapshot intact", () => {
  const node = shape("fresh", { rect: { ...area }, clip: { ...area }, children: [shape("nested")] })
  const scene = new Scene([node])
  node.rect.x = 500
  node.clip.y = 600
  node.children.length = 0
  assert.deepEqual(scene.bounds(), area)
  assert.equal(hit(scene, 1, 1), "nested")
  assert.throws(() => {
    scene.commands[0].clip.x = 3
  }, TypeError)
  assert.throws(() => scene.paintOrder.push(shape("x")), TypeError)
  assert.throws(() => {
    scene.bounds().width = 10
  }, TypeError)
})
test("replay emits isolated groups, gives inspection effective opacity and restores state after errors", () => {
  const scene = new Scene([shape("root", { opacity: 0.5, children: [shape("tile", { opacity: 0.4 })] })])
  const log = []
  const target = {
    push(m, alpha) {
      log.push(alpha)
    },
    draw(item) {
      log.push(item.id, item.opacity)
    },
    pop() {
      log.push("end")
    },
  }
  scene.replay(target)
  assert.deepEqual(log, [0.5, "root", 0.5, 0.4, "tile", 0.2, "end", "end"])
  log.length = 0
  assert.throws(
    () =>
      replay(scene.commands, {
        ...target,
        draw(item) {
          if (item.id === "tile") throw Error("abort")
        },
      }),
    /abort/,
  )
  assert.deepEqual(log, [0.5, 0.4, "end", "end"])
  assert.throws(() => replay([{ op: "pop" }], target), /Unmatched/)
  assert.throws(() => replay([scene.commands[0]], target), /Unclosed/)
})
test("canvas replay restores state when a new translucent surface is missing or reused", () => {
  let depth = 0
  const context = {
    canvas: { width: 100, height: 30 },
    save() {
      depth++
    },
    restore() {
      depth--
    },
  }
  const scene = new Scene([shape("layer", { opacity: 0.5 })])
  assert.throws(() => scene.replay(canvasTarget(context)), /factory/)
  assert.equal(depth, 0)
  assert.throws(() => scene.replay(canvasTarget(context, () => context)), /fresh/)
  assert.equal(depth, 0)
})
test("invalid layer inputs produce precise failures", () => {
  assert.throws(() => new Scene([shape("bad", { zIndex: NaN })]), RangeError)
  assert.throws(() => new Scene([shape("bad", { opacity: 2 })]), /Opacity/)
  assert.throws(() => new Scene([shape("bad", { clip: rect(0, 0, -1, 1) })]), RangeError)
  assert.throws(() => new Scene([shape("bad", { transform: {} })]), /Matrix/)
  assert.throws(() => new Scene([shape("")]), /ids/)
  const cycle = shape("cycle")
  cycle.children = [cycle]
  assert.throws(() => new Scene([cycle]), /unique/)
  const empty = new Scene([])
  assert.throws(() => empty.world("missing"), /Unknown/)
  assert.throws(() => empty.bounds("missing"), /Unknown/)
  assert.throws(() => empty.hitTest(1, NaN), RangeError)
})
