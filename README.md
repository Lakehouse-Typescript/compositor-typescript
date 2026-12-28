# Compositor TypeScript — Draw and select layers in 2D scenes

Compose an interactive 2D scene once, then use the same geometry for drawing, selection and bounds. The ES module runs in Node.js and browsers with zero runtime dependencies. Canvas 2D and Skia adapters draw the same command list.

Node.js 20+ · [Quick start](#quick-start) · [Features](https://github.com/Lakehouse-Typescript/compositor-typescript/blob/main/FEATURES.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

<a id="explore-the-harbor"></a>

## Quick start

Build the [interactive harbor map](examples/atlas.mjs) from the repository root.

```sh
npm ci
npm run demo
```

Open `build/atlas.html` in a browser. Select a numbered site, rotate the harbor and adjust the survey overlay. Two overlapping corridors share one translucent group, so the crossing stays at the selected opacity. The generated HTML contains the complete demo and runs offline.

To use a local build in another project, run `npm pack` here and install the resulting tarball there.

```sh
npm install /path/to/compositor-typescript-0.1.0.tgz
```

## Build a scene

```ts
import { Matrix, Scene, resolveTransform } from "compositor-typescript"

const tile = { x: 0, y: 0, width: 100, height: 40 }
const scene = new Scene([
  {
    id: "sheet",
    transform: Matrix.translate(40, 20),
    clip: { x: 0, y: 0, width: 180, height: 90 },
    children: [
      { id: "base", rect: tile, fill: "#bbded5" },
      {
        id: "marker",
        rect: tile,
        fill: "#b34426",
        transform: resolveTransform({ translate: "20% 50%", rotate: "8deg" }, tile),
        zIndex: 2,
        opacity: 0.75,
      },
    ],
  },
])

const hit = scene.hitTest(100, 60)
console.log(hit?.item.id, hit?.x, hit?.y)
console.log(scene.bounds("sheet"))
```

Each layer has a unique string `id`. Its `transform` maps local coordinates into its parent. The layer's `rect`, rectangular `clip` and children all use that local space. A layer containing just children acts as a group. A rectangle supplies geometry for an optional fill, custom drawing and picking. Its position is independent of the coordinate origin for children.

- A parent draws its own rectangle first. Siblings draw in ascending `zIndex` order with ties in input order. A subtree stays together in its parent's stack.
- An `opacity` from 0 to 1 applies to the whole group. Nested opacities multiply. Transparent, singular, empty and fully clipped geometry contributes zero visible area.
- `scene.world(id)` returns the composed matrix. `scene.bounds(id?)` returns the visible extent of a subtree or the scene, or `null` for an empty result. Clips intersect as convex polygons before bounds are computed.
- `scene.hitTest(x, y)` returns the top interactive item and its local point, or `null`. Iterate `scene.hits(x, y)` for all hits from front to back. Hit regions include the local top and left edges and extend up to the right and bottom edges. Set `interactive: false` to let events pass through a decorative rectangle.
- `scene.paintOrder` contains visible rectangles in draw order. A draw item's `bounds` covers its own clipped geometry and its `opacity` is the effective opacity for inspection.

A scene snapshots transforms, geometry, ordering and commands. The generic `data` field keeps a reference to your payload. Construct a new scene for each changed layout. Layer depth supports up to 512 levels.

## Draw and replay

Supply an existing Canvas 2D context and a factory for fresh transparent surfaces. Each active translucent group uses one same-size surface. The factory gives the caller control over pixel budgets. The adapter honors the incoming transform and restores drawing state on return. Start a fresh path after replay when drawing additional paths.

```ts
import { canvasTarget } from "compositor-typescript"

const context = document.querySelector("canvas")!.getContext("2d")!
scene.replay(
  canvasTarget(context, (width, height) => {
    const surface = document.createElement("canvas")
    surface.width = width
    surface.height = height
    return surface.getContext("2d")!
  }),
)
```

A third argument to `canvasTarget` receives the active drawing context and item after each fill. Keep custom ink within the declared rectangle so bounds and picking match the drawing.

With `skia-typescript` installed in the host application, pass its matrix constructor to the Skia adapter. The same adapter accepts a picture recorder. Its optional third argument receives the draw item for custom path or image commands.

```ts
import { Matrix as SkMatrix, Surface } from "skia-typescript"
import { skiaTarget } from "compositor-typescript"

const surface = new Surface(320, 180)
scene.replay(skiaTarget(surface.getCanvas(), SkMatrix))
const png = surface.encodeToBytes()
```

For other backends, implement `RenderTarget` and call `replay(scene.commands, target)`. Each `push(matrix, opacity, clip)` enters a local space, each `draw(item)` paints local content, and `pop()` composites the group and restores its parent. Replay closes open groups even when a draw raises an exception. You can reuse the command list across frames.

## CSS transforms

`resolveTransform(style, box, resolveLength?)` accepts resolved CSS property strings and an untransformed reference rectangle. The result maps points expressed in the same coordinate system as the rectangle. Supply a document-space border box for HTML geometry or a local rectangle for a layer.

The resolver follows [CSS transform composition](https://www.w3.org/TR/css-transforms-1/#transform-rendering) and the [individual transform order](https://www.w3.org/TR/css-transforms-2/#individual-transforms). It combines `translate`, `rotate`, `scale`, then `transform` around `transform-origin`, which defaults to the center. It accepts 2D matrix, translate, rotate, scale and skew functions, axis variants and planar forms of 3D functions. Percentages use the corresponding reference dimension. Angles accept deg, grad, rad and turn.

Absolute lengths, percentages and length expressions using `calc`, `min`, `max` and `clamp` work directly. A custom length resolver handles all lengths, including font-relative units and viewport measurements. Use `NaN` to signal an unresolved length. `resolveTransform` returns a matrix for a valid planar transform and `undefined` otherwise. An explicit zero transform produces an identity matrix.

`new Matrix(a, b, c, d, e, f)` uses Canvas coefficients. `Matrix.identity`, `translate`, `rotate`, `scale` and `skew` construct immutable transforms. Angles use degrees. `A.concat(B)` means A × B, so B acts first on a point. Use `around(x, y)` for a pivot, `mapPoint(x, y)` for one point and `mapRect(rect)` for a bounding rectangle. `inverse()` returns the finite inverse when one exists and `null` otherwise.

## Verification

| Command                | Coverage                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm test`             | Strict TypeScript, matrices, CSS parsing, clips, bounds, hit tests, replay and error handling          |
| `npm run test:parity`  | Native Chromium element geometry, transformed hit regions and Canvas pixels                            |
| `npm run test:package` | Offline installation into a clean consumer, public types, Node execution and interactive demo controls |
| `npm run test:skia`    | Skia surface and picture playback, plus canvas-typescript when built alongside this package            |

For the Chromium checks, run `npx playwright install chromium` once. The Skia check uses a neighboring built `skia-typescript` checkout or an installed copy.
