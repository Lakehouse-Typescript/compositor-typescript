import { test } from "node:test"
import { strict as assert } from "node:assert"
import { Scene, Matrix, skiaTarget, canvasTarget } from "compositor-typescript"
import { existsSync } from "node:fs"
const sibling = (name) => new URL("../../" + name + "/dist/index.js", import.meta.url)
const skia = await import(
  existsSync(sibling("skia-typescript")) ? sibling("skia-typescript") : "skia-typescript"
)
const rect = (x, y, width, height) => ({ x, y, width, height })
const scene = new Scene([
  { id: "paper", rect: rect(0, 0, 100, 70), fill: "#ffffff" },
  {
    id: "group",
    opacity: 0.5,
    clip: rect(0, 0, 50, 30),
    transform: Matrix.translate(60, 10).concat(Matrix.rotate(90)),
    children: [
      { id: "bottom", rect: rect(-10, -10, 70, 50), fill: "#ff0000" },
      { id: "top", rect: rect(15, 10, 25, 15), fill: "#0000ff" },
      { id: "inner", opacity: 0.5, rect: rect(18, 14, 15, 6), fill: "#00ff00" },
    ],
  },
])
function check(read) {
  for (const [x, y, want] of [
    [50, 8, [255, 255, 255, 255]],
    [50, 62, [255, 255, 255, 255]],
    [28, 27, [255, 255, 255, 255]],
    [40, 13, [255, 127, 127, 255]],
    [39, 27, [127, 127, 255, 255]],
    [43, 31, [127, 191, 191, 255]],
  ]) {
    const got = read(x, y)
    assert(
      want.every((n, i) => Math.abs(got[i] - n) <= 1),
      JSON.stringify({ x, y, got, want }),
    )
  }
}
test("the Skia canvas, picture recorder and replay agree on clip, transform and isolated alpha", () => {
  const surface = new skia.Surface(100, 70)
  const context = surface.getCanvas()
  scene.replay(skiaTarget(context, skia.Matrix))
  const pixels = surface.readPixels()
  check((x, y) => pixels.subarray(4 * (100 * y + x), 4 * (100 * y + x + 1)))
  assert.equal(context.getSaveCount(), 1)
  const picture = skia.Picture.record(skia.rect(0, 0, 100, 70), (recorder) =>
    scene.replay(skiaTarget(recorder, skia.Matrix)),
  )
  context.clear()
  picture.playback(context)
  assert.deepEqual(surface.readPixels(), pixels)
})
test("custom painting preserves caller matrix and restores its save count on failure", () => {
  const canvas = new skia.Canvas(100, 70)
  canvas.translate(7, 6)
  const original = canvas.getTotalMatrix()
  assert.throws(
    () =>
      scene.replay(
        skiaTarget(canvas, skia.Matrix, (item) => {
          canvas.translate(50, 50)
          if (item.id === "inner") throw new Error("stop")
        }),
      ),
    /stop/,
  )
  assert.equal(canvas.getSaveCount(), 1)
  assert.deepEqual(canvas.getTotalMatrix(), original)
})
test(
  "the Canvas 2D adapter also composites into canvas-typescript",
  { skip: !existsSync(sibling("canvas-typescript")) },
  async () => {
    const { createCanvas } = await import(sibling("canvas-typescript"))
    const make = (width, height) => createCanvas(width, height).getContext("2d")
    const ctx = make(100, 70)
    scene.replay(canvasTarget(ctx, make))
    check((x, y) => ctx.getImageData(x, y, 1, 1).data)
  },
)
