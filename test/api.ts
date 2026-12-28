import {
  Matrix,
  resolveTransform,
  type Layer,
  Scene,
  canvasTarget,
  skiaTarget,
  type SkiaDrawing,
  replay,
} from "compositor-typescript"
declare const ctx: CanvasRenderingContext2D
declare const skia: SkiaDrawing<Matrix>
const rect = { x: 0, y: 0, width: 400, height: 80 }
const layers: Layer<{ title: string }>[] = [
  {
    id: "panel",
    rect,
    data: { title: "Welcome" },
    transform: resolveTransform({ translate: "0 20%" }, rect),
  },
]
const scene = new Scene(layers)
scene.replay(
  canvasTarget(
    ctx,
    (width, height) => {
      const surface = document.createElement("canvas")
      surface.width = width
      surface.height = height
      return surface.getContext("2d")!
    },
    (context, item) => context.fillText(item.data?.title ?? "", 0, 0),
  ),
)
replay(scene.commands, skiaTarget(skia, Matrix))
scene.hitTest(3, 4)?.item.data?.title.toUpperCase()
