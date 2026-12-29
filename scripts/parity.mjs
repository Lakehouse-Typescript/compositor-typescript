import { chromium } from "playwright"
import { readFileSync } from "node:fs"
import { strict as assert } from "node:assert"
import { resolveTransform } from "compositor-typescript"
const box = { x: 113, y: 57, width: 217, height: 84 }
const cases = [
  { transform: "translate(-12px, 12.5%) scale(2, .7) rotate(33deg)" },
  { transform: "translate(22%, calc(50% - 6px))", "transform-origin": "top left" },
  { transform: "matrix(-1, .2, .7, .4, 12, -6) scale(25%, 75%)", "transform-origin": "bottom center" },
  { transform: "skew(-7deg, 20grad) rotate(1.7rad)", "transform-origin": "20% -15px" },
  { transform: "translateX(min(25%, 22px)) translateY(clamp(2px, 4%, 7px))" },
  { transform: "scaleX(1.8)rotateZ(.25turn)translateZ(0px)", "transform-origin": "top" },
  { transform: "translate3d(40%, .75in, 0px) scale3d(0.5, 1, 1) rotate3d(0,0,-1,4deg)" },
  { transform: "matrix3d(1,2,0,0,.5,1,0,0,0,0,1,0,16,20,0,1)" },
  {
    translate: "20% 10% 0px",
    rotate: "z 35deg",
    scale: "1.2 .5",
    transform: "skewY(5deg)",
    "transform-origin": "bottom right 7px",
  },
  {
    translate: "-8px 20%",
    rotate: "0 0 1 -0.175turn",
    scale: "110% 50%",
    transform: "translate(8px) skewX(-10deg)",
  },
  { rotate: "90deg", scale: "0 1", "transform-origin": "80% 10px" },
  { rotate: "-.1turn", "transform-origin": "right" },
  { transform: "translateX(40px) rotate(calc(3 * 30deg))", "transform-origin": "left top" },
  { rotate: "calc(.25turn + 20grad) 0 0 -1", scale: "calc(1 / 4) max(20%, 70%)" },
  { transform: "rotate3d(0, 0, calc(1 - 2), calc(180deg / 2)) skewY(min(15deg, 10grad))" },
  { transform: "scale(calc(3 / 4), clamp(10%, calc(25% * 2), 95%))" },
  { transform: "matrix(1, 0, 0, 1, calc(3 * 4), min(13, 7))" },
  { transform: "scale(calc(90deg / 1turn), calc(10px / 1in))" },
]
for (let i = 0; i < 100; i++) {
  cases.push({
    translate: (i % 23) - 11 + "% " + ((i % 31) - 13) + "px",
    rotate: i * 17 - 720 + "deg",
    scale: (i % 2 ? -1 : 1) * (1 + (i % 9) * 0.05) + " " + (0.9 + (i % 5) / 10),
    transform:
      "translateX(" +
      ((i % 7) + 2) +
      "px) rotate(" +
      (i % 47) +
      "grad) skew(" +
      (-i % 21) +
      "deg," +
      (i % 17) +
      "deg)",
    "transform-origin": ((i * 7) % 113) + "% " + ((i * 13) % 100) + "%",
  })
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 780, height: 520 } })
  await page.route("https://compositor.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><style>body{margin:0}</style>" })
    if (!/^\/[a-z]+\.js$/.test(path)) return route.abort()
    return route.fulfill({
      contentType: "text/javascript",
      body: readFileSync(new URL("../dist" + path, import.meta.url)),
    })
  })
  await page.goto("https://compositor.test/")
  const references = await page.evaluate(
    ({ cases, box: b }) => {
      const rect = (el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      }
      const refs = []
      for (const css of cases) {
        const node = document.createElement("section")
        node.style.cssText =
          "position:absolute;left:" +
          b.x +
          "px;top:" +
          b.y +
          "px;width:" +
          b.width +
          "px;height:" +
          b.height +
          "px;"
        for (const [k, v] of Object.entries(css)) {
          if (!CSS.supports(k, v)) throw new Error("Invalid oracle input " + k + " " + v)
          node.style.setProperty(k, v)
        }
        document.body.replaceChildren(node)
        const points = [
          [0, 0],
          [b.width, 0],
          [0, b.height],
          [b.width, b.height],
          [20, 51],
        ].map(([u, v]) => {
          const child = document.createElement("div")
          child.style.cssText = "position:absolute;left:" + u + "px;top:" + v + "px;width:0;height:0"
          node.append(child)
          const { x, y } = rect(child)
          return { u, v, x, y }
        })
        refs.push({ rect: rect(node), points })
      }
      return refs
    },
    { cases, box },
  )
  let maximum = 0
  for (const [i, css] of cases.entries()) {
    const oracle = references[i]
    const m = resolveTransform(css, box)
    assert(m, JSON.stringify(css))
    function close(value, expected) {
      for (const key of Object.keys(value)) {
        const delta = Math.abs(value[key] - expected[key])
        maximum = Math.max(maximum, delta)
        assert(delta < 0.035, JSON.stringify({ i, css, key, value, expected, delta }))
      }
    }
    close(m.mapRect(box), oracle.rect)
    for (const point of oracle.points) close(m.mapPoint(box.x + point.u, box.y + point.v), point)
  }
  const result = await page.evaluate(async () => {
    const { Scene, Matrix, canvasTarget } = await import("/index.js")
    const rect = (x, y, width, height) => ({ x, y, width, height })
    const scene = new Scene([
      { id: "white", rect: rect(0, 0, 780, 520), fill: "#fff", interactive: false },
      {
        id: "container",
        transform: Matrix.translate(250, 170).concat(Matrix.rotate(23)),
        opacity: 0.5,
        clip: rect(0, 0, 160, 110),
        children: [
          {
            id: "top",
            rect: rect(45, 10, 155, 80),
            transform: Matrix.rotate(-11).around(45, 10),
            fill: "#0000ff",
            zIndex: 2,
          },
          { id: "base", rect: rect(-20, -20, 220, 130), fill: "#ff0000", zIndex: -1 },
        ],
      },
    ])
    document.body.innerHTML =
      '<div style="position:absolute;left:250px;top:170px;transform-origin:0 0;transform:rotate(23deg);width:160px;height:110px;overflow:hidden;opacity:.5"><div id="top" style="position:absolute;left:45px;top:10px;width:155px;height:80px;transform-origin:0 0;transform:rotate(-11deg);background:blue;z-index:2"></div><div id="base" style="position:absolute;left:-20px;top:-20px;width:220px;height:130px;background:red;z-index:-1"></div></div>'
    const make = (w, h) => {
      const c = document.createElement("canvas")
      c.width = w
      c.height = h
      return c.getContext("2d")
    }
    const ctx = make(780, 520)
    scene.replay(canvasTarget(ctx, make))
    let checked = 0,
      pixels = 0
    for (let y = 127; y < 362; y += 5)
      for (let x = 168; x < 451; x += 5) {
        const hit = (a, b) => scene.hitTest(a, b)?.item.id ?? ""
        const id = hit(x + 0.5, y + 0.5)
        if (
          [
            [-1, -1],
            [-1, 1],
            [1, -1],
            [1, 1],
          ].some(([a, b]) => hit(x + 0.5 + a, y + 0.5 + b) !== id)
        )
          continue
        const dom = document.elementFromPoint(x + 0.5, y + 0.5)?.id ?? ""
        if (dom !== id) throw new Error(JSON.stringify({ x, y, id, dom }))
        checked++
        const rgba = ctx.getImageData(x, y, 1, 1).data
        const expected =
          id === "top" ? [127, 127, 255, 255] : id === "base" ? [255, 127, 127, 255] : [255, 255, 255, 255]
        if (rgba.some((v, i) => Math.abs(v - expected[i]) > 1))
          throw new Error(JSON.stringify({ x, y, id, expected, rgba: [...rgba] }))
        pixels++
      }
    return { checked, pixels }
  })
  console.log(
    cases.length +
      " reference rectangles, " +
      5 * cases.length +
      " points, maximum error " +
      maximum.toFixed(5) +
      " CSS px",
  )
  console.log(
    result.checked +
      " transformed hit tests and " +
      result.pixels +
      " interior RGBA checks passed in Chromium",
  )
} finally {
  await browser.close()
}
