# FlowBalance

A browser-based flowchart editor and solver for material-balance problems. It handles reactive and non-reactive systems with the extent-of-reaction, molecular-species and atomic-species methods.

Draw a process from 39 unit types, define components and reactions, type in the values the problem gives you, and the solver finds every unknown it can. It also shows the degree-of-freedom count for each unit and suggests an order for solving by hand.

## Run it

It is a static site. There is no build step and no server code.

- **Locally:** open `index.html` in a browser.
- **GitHub Pages:** push this folder to a repository, then go to Settings → Pages → Deploy from branch → `main` / root.
- **Netlify / Vercel / Cloudflare Pages:** drag the folder onto the dashboard, or connect the repo with no build command and `/` as the publish directory.

Recycle, bypass and purge streams are drawn automatically around the units they pass; **Tidy** rearranges the whole flowchart left to right.

Problems are saved in the browser's localStorage. Use **Problems → Export** to save a `.json` file, and **Import** to load one on another machine.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page layout |
| `css/styles.css` | All styling, including the mobile layout |
| `js/data.js` | Atomic weights, component library, unit types, specification types |
| `js/chem.js` | Formula parser, molar mass, reaction parser, auto-balancing, combustion reactions |
| `js/expr.js` | Expression parser for custom equations |
| `js/solver.js` | Builds the balance equations, runs the degree-of-freedom analysis and the solver |
| `js/examples.js` | Six worked examples |
| `js/canvas.js` | SVG flowchart editor (drag, connect, pan, zoom, touch) |
| `js/app.js` | State, saving, undo/redo |
| `js/ui.js` | Panels and pages |

## How the solver works

Each stream gets one unknown molar flow per component present in it. Reactors in extent or molecular mode add one extent ξ per reaction. Splitters add one split fraction per outlet.

Equations come from three places:

- **Species balances** for every unit (element balances for reactors in atomic mode), plus the equal-composition relations of splitters.
- **Your known values**: flows, fractions, mass values, ratios, conversion, yield, selectivity, % excess air or reactant, split fractions, recoveries and equilibrium constants.
- **Custom equations** typed on the Equations page.

The degree-of-freedom count is the number of unknowns minus the rank of the Jacobian, evaluated at a generic point. Redundant equations are therefore not counted twice. The system is solved with Levenberg–Marquardt, using QR least squares. Linear problems converge in one or two steps; bilinear splitter relations and equilibrium constraints converge in a few more.

A variable counts as determined only if it is fixed by the equations. In an under-specified problem, the values that can be found are still shown, and the rest are marked `?`.

## Custom equation syntax

```
S1.N            total molar flow of stream S1
S1.M            total mass flow
S1.CH4          molar flow of CH4 in S1      (also S1.n.CH4)
S1.m.CH4        mass flow of CH4
S1.x.CH4        mole fraction                (S1.w.CH4 for mass fraction)
U3.xi.R1        extent of reaction R1 in unit U3
U5.alpha.S6     fraction of splitter U5's feed sent to S6
```

Operators: `+ - * / ^ ( )`. Functions: `ln exp sqrt abs min max`. `5%` means 0.05.

Example: `Burner.xi.R2 = 0.25 * (Burner.xi.R1 + Burner.xi.R2)`.

## Limits

- Material balances only. There are no energy balances or enthalpy data.
- Equilibrium uses ideal-gas Kp in atm.
- Flow units are labels. Mass values use molar masses in g/mol, which equal kg/kmol and lb/lb-mol, so any consistent pair works.
