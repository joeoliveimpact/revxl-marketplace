# Vendored graph libraries

`fz-graph-lib.min.js` is ONE minified bundle of:

- **three r162** (npm `three@0.162.0`, MIT, `LICENSE-three.txt`), with its `UnrealBloomPass` and `CSS2DRenderer` examples;
- **3d-force-graph 1.73.3** (npm `3d-force-graph@1.73.3`, MIT, `LICENSE-3d-force-graph.txt`);
- what 3d-force-graph needs: three-forcegraph 1.41.13 and three-render-objects 1.29.3 (the versions current when 1.73.3 shipped) and their dependencies, all MIT, ISC or BSD-3-Clause (`THIRD-PARTY-LICENSES.txt`).

There is one copy of three: 3d-force-graph and the examples use the same one. The bundle sets one global, `FZLIB` (`THREE`, `ForceGraph3D`, `UnrealBloomPass`, `CSS2DRenderer`, `CSS2DObject`, and d3-force-3d's `forceSimulation`, `forceLink`, `forceManyBody`, `forceCenter` for the 2D map). `viewer/view.mjs` inlines it into every graph page. Nothing is fetched at run time.

| File | sha256 |
|---|---|
| `fz-graph-lib.min.js` (915,255 bytes) | `c314cd94146fa29133e46f621df3d73f1fb11e31c1e79845ce54897ce37398b7` |
| npm `three-0.162.0.tgz` (the source) | `f810fd7615dad5e6a25ae962a2dcfb520a9ddce2ca24f59b10cf68f278cae13f` |
| npm `3d-force-graph-1.73.3.tgz` (the source) | `520998cc26902fa8c74496adcc314b19a50cfb267174ab313407642958e7ecef` |

Line endings: the bundle is kept as esbuild wrote it (LF, no CR). A Windows checkout with `core.autocrlf` turns its LFs into CRLF and so changes its sha256 on disk; `view.mjs` turns CRLF back into LF before inlining, so every checkout makes the same page. Check the sha on the LF bytes.

`new Function` appears in the bundle only inside ngraph.forcelayout, which runs only when a graph asks for the `ngraph` engine. The page never does, so it runs under a CSP with no `'unsafe-eval'`.

## How it was built

Node 24, esbuild 0.24.0, in an empty folder (dependency versions resolved 12.04.26):

`package.json`

```json
{
  "private": true,
  "dependencies": { "three": "0.162.0", "3d-force-graph": "1.73.3", "three-forcegraph": "1.41.13", "three-render-objects": "1.29.3" },
  "devDependencies": { "esbuild": "0.24.0" },
  "overrides": { "three": "0.162.0", "three-forcegraph": "1.41.13", "three-render-objects": "1.29.3" }
}
```

`entry.mjs`

```js
import * as THREE from 'three';
import ForceGraph3D from '3d-force-graph';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { forceSimulation, forceLink, forceManyBody, forceCenter } from 'd3-force-3d';
globalThis.FZLIB = { THREE, ForceGraph3D, UnrealBloomPass, CSS2DRenderer, CSS2DObject, forceSimulation, forceLink, forceManyBody, forceCenter };
```

```
npm install --no-audit --no-fund
npx esbuild entry.mjs --bundle --minify --format=iife --legal-comments=none --target=es2020 --outfile=fz-graph-lib.min.js
```

`--legal-comments=none` drops the license comments from the bundle; the license files here carry them. Bundled packages and versions: three 0.162.0, 3d-force-graph 1.73.3, three-forcegraph 1.41.13, three-render-objects 1.29.3, kapsule 1.16.3, accessor-fn 1.5.3, data-joint 1.3.3, index-array-by 1.4.2, lodash-es 4.18.1, d3-force-3d 3.0.8, d3-binarytree 1.0.2, d3-octree 1.1.0, d3-quadtree 3.0.2, d3-dispatch 3.0.2, d3-timer 3.0.2, d3-array 3.2.5, d3-color 3.1.1, d3-interpolate 3.0.2, d3-format 3.1.3, d3-time 3.1.1, d3-time-format 4.1.1, d3-scale 4.0.3, d3-scale-chromatic 3.1.1, ngraph.events 1.4.0, ngraph.graph 20.1.2, ngraph.forcelayout 3.3.1, ngraph.merge 1.0.0, ngraph.random 1.2.0, tinycolor2 1.6.0, polished 4.3.1, @babel/runtime 7.29.17, @tweenjs/tween.js 23.1.3.
