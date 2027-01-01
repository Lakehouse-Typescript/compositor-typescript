// Run `npm run demo` from the repository root.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

// Bundle the distributed ES modules into one local HTML file with an import map.
const imports = {}
function add(name) {
  const key = "compositor-typescript/" + name
  if (imports[key]) return key
  const source = readFileSync(new URL("../dist/" + name, import.meta.url), "utf8").replace(
    /from ["']\.\/([\w-]+\.js)["']/g,
    (_, file) => 'from "' + add(file) + '"',
  )
  imports[key] = "data:text/javascript;base64," + Buffer.from(source).toString("base64")
  return key
}
imports["compositor-typescript"] = imports[add("index.js")]
const html = readFileSync(new URL("atlas.html", import.meta.url), "utf8")
mkdirSync("build", { recursive: true })
const path = resolve("build/atlas.html")
writeFileSync(
  path,
  html.replace("<!-- modules -->", '<script type="importmap">' + JSON.stringify({ imports }) + "</script>"),
)
console.log("Open " + path)
