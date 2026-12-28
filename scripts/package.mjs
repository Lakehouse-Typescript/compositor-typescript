import { strict as assert } from "node:assert"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync, copyFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"

const cwd = mkdtempSync(join(tmpdir(), "compositor-consumer-"))
const run = (cmd, args) => execFileSync(cmd, args, { cwd, encoding: "utf8" })
const write = (name, data) => writeFileSync(join(cwd, name), JSON.stringify(data))
try {
  const [tar] = JSON.parse(
    execFileSync("npm", ["pack", "--silent", "--json", "--pack-destination", cwd], { encoding: "utf8" }),
  )
  const names = new Set(tar.files.map((file) => file.path))
  for (const file of [
    "dist/index.js",
    "dist/index.d.ts",
    "examples/atlas.mjs",
    "examples/atlas.html",
    "README.md",
    "LICENSE",
  ])
    assert(names.has(file), file)
  for (const name of names)
    assert(!/^(test|src|node_modules|scripts|build)\/|\.(wasm|node)$/.test(name), name)
  write("package.json", { name: "consumer", private: true, type: "module" })
  run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", join(cwd, tar.filename)])
  const manifest = JSON.parse(readFileSync(join(cwd, "node_modules/compositor-typescript/package.json")))
  assert.equal(Object.keys(manifest.dependencies ?? {}).length, 0)
  copyFileSync("test/api.ts", join(cwd, "api.ts"))
  write("tsconfig.json", {
    compilerOptions: {
      module: "NodeNext",
      target: "ES2022",
      types: [],
      lib: ["ES2022", "DOM"],
      strict: true,
      noEmit: true,
    },
    files: ["api.ts"],
  })
  run(resolve("node_modules/.bin/tsc"), ["-p", "tsconfig.json"])
  const probe = run(process.execPath, [
    "--input-type=module",
    "-e",
    `
   import {Scene,resolveTransform} from 'compositor-typescript'
   const rect={x:0,y:0,width:20,height:10}
   const scene=new Scene([{id:'tile',rect,transform:resolveTransform({translate:'100% 0',rotate:'90deg'},rect)}])
   console.log(JSON.stringify([scene.bounds(),scene.hitTest(30,5).item.id]))
  `,
  ])
  assert.deepEqual(JSON.parse(probe), [{ x: 25, y: -5, width: 10, height: 20 }, "tile"])
  run(process.execPath, ["node_modules/compositor-typescript/examples/atlas.mjs"])
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 820 } })
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(pathToFileURL(join(cwd, "build/atlas.html")).href)
    const text = (id) => page.locator("#" + id).textContent()
    assert.equal(await text("coord"), "X 318  ·  Y 214")
    const box = await page.locator("canvas").boundingBox()
    await page.mouse.click(box.x + (box.width * 124) / 750, box.y + (box.height * 153) / 470)
    assert.equal(await text("site"), "Ferry hall")
    await page.locator("#angle").fill("18")
    assert.equal(await text("degrees"), "18°")
    await page.locator("#opacity").fill("25")
    assert.equal(await text("alpha"), "25%")
    await page.locator("#next").click()
    assert.equal(await text("site"), "Signal pier")
    assert.notEqual(await text("coord"), "X 318  ·  Y 214")
    await page.locator("#reset").click()
    assert.equal(await text("coord"), "X 318  ·  Y 214")
    await page.setViewportSize({ width: 380, height: 760 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log(
      tar.filename +
        " passed offline installation, strict declarations, Node and interactive Chromium demo checks.",
    )
  } finally {
    await browser.close()
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
