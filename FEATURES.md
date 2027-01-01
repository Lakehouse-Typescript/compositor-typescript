# Compositor TypeScript features

[Project overview](README.md) · [Quick start](README.md#quick-start)

[Build the harbor map](README.md#quick-start) with `npm run demo` and open `build/atlas.html`. Rotate the chart, select a site and adjust the survey overlay. Watch the intersection of the two corridors as you change the opacity.

## Work with layers

- [Build a scene](README.md#build-a-scene) from nested rectangles, clips and transforms. Group opacity applies once across the combined drawing, including the overlap between children.
- Call `scene.hitTest(x, y)` to get the frontmost interactive item and the point in its local coordinates. Use `scene.hits(x, y)` to inspect every item at that point.
- Map points with `scene.world(id)` and measure the visible extent after clipping with `scene.bounds(id)`. [CSS transforms](README.md#css-transforms) can use percentages relative to the layer’s own box.
- Position chart markers with expressions such as `rotate(calc(3 * 30deg))` and `scaleX(clamp(10%, 75%, 90%))`. The transform resolver evaluates `calc`, `min`, `max` and `clamp` for angles, lengths, percentages and numbers.

## Reuse the drawing

[Replay the commands](README.md#draw-and-replay) through Canvas 2D, Skia or your own drawing target. The [map source](examples/atlas.html) shows how to keep drawing and pointer selection in sync as the scene changes.
