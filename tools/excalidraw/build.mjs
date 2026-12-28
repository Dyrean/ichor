// Puts Excalidraw into one page, plugins/excalidraw/panel.html, that needs no network: its frame has none.
// Run `npm ci --ignore-scripts && npm run build` after changing anything here.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "node_modules/@excalidraw/excalidraw/dist/prod");
const fonts = { // 13 MB of Chinese glyphs stay out; those letters use the system's font
  name: "fonts",
  setup(b) {
    b.onLoad({ filter: /excalidraw\/dist\/prod\/.*\.js$/ }, ({ path }) => ({
      loader: "js",
      contents: readFileSync(path, "utf8").replace(/(["'`])\.?\/?fonts\/((?!Xiaolai)[\w-]+\/[^"'`]+\.woff2)\1/g, (_, q, file) => `${q}data:font/woff2;base64,${readFileSync(join(dist, "fonts", file)).toString("base64")}${q}`)
        .replace(/(["'`])\.?\/?fonts\/Xiaolai\/[^"'`]+\.woff2\1/g, "$1local:$1"),
    }));
    // Turning Mermaid text into drawings would double the size, and translations aren't loaded.
    b.onResolve({ filter: /mermaid-to-excalidraw|locales\/.*\.js$|locales\// }, (a) => ({ path: a.path, namespace: "left-out" }));
    b.onLoad({ filter: /.*/, namespace: "left-out" }, () => ({ contents: "export default {};" }));
  },
};
const { outputFiles } = await build({
  entryPoints: [join(here, "panel.jsx")],
  outdir: join(here, "out"),
  write: false, bundle: true, minify: true, format: "iife", target: "es2022", jsx: "automatic",
  loader: { ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '"https://localhost/"' },
  conditions: ["production"], legalComments: "none", logLevel: "error",
  plugins: [fonts],
});
const text = (ending) => outputFiles.find((f) => f.path.endsWith(ending)).text;
const page = `<!-- Built by tools/excalidraw. Contains Excalidraw and React, MIT licensed: https://github.com/excalidraw/excalidraw -->
<style>${text(".css").replaceAll("</style", "<\\/style")}</style><div id="root"></div><script>${text(".js").replaceAll("</script", "<\\/script")}</script>`;
writeFileSync(join(here, "../../plugins/excalidraw/panel.html"), page);
console.log(`plugins/excalidraw/panel.html ${Math.round(page.length / 1024)} KB`);
