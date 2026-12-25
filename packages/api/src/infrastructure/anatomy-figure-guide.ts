/**
 * Working figure fragment shown in the authoring contract. Also rendered by
 * the figure stage test so the example in the prompt cannot drift from the
 * fragment format the frame actually runs.
 */
export const GUIDED_FIGURE_EXAMPLE = `<div id="figure-root"></div>
<script>
  var W = 640, H = 400;
  var P = fitProjection([[-100, -70, -18], [100, 70, 70]], W, H, { pad: 28, azimuth: 42 });
  var parts = [];
  function add(at, svg) { parts.push({ at: at, svg: svg }); }
  function solid(plan, z, height, tone) {
    return solidSvg(slabOf(plan, z, height, P, 8, 0.8), { tone: tone || "mid", crease: "lo" });
  }
  function fastener(x, y, z, radius) {
    return solidSvg(cylinder(x, y, radius || 1.8, z, 2, P, 12, 0.35), { tone: "hi", crease: "faint" });
  }
  var basePlan = { x: -88, y: -52, w: 176, d: 104, r: 9 };
  [[-70, -37], [70, -37], [-70, 37], [70, 37]].forEach(function (at) {
    add([at[0], at[1], -14], solidSvg(cylinder(at[0], at[1], 7, -18, 8, P, 20, 0.8), { tone: "lo", crease: "faint" }));
  });
  add([0, 0, -6], solid(basePlan, -10, 8, "mid"));
  [[-78, -43], [0, -43], [78, -43], [-78, 0], [78, 0], [-78, 43], [0, 43], [78, 43]].forEach(function (at) {
    add([at[0], at[1], 1], fastener(at[0], at[1], 0));
  });
  add([-73, 0, 15], solidSvg(cylinder(-73, 0, 11, 0, 28, P, 28, 1), { tone: "lo", crease: "faint" }));
  add([-73, 0, 30], solidSvg(cylinder(-73, 0, 13, 28, 4, P, 28, 0.7), { tone: "hi", crease: "lo" }));
  add([0, -20, 3], solid({ x: -66, y: -24, w: 132, d: 9, r: 3 }, 0, 6, "hi"));
  add([0, 20, 3], solid({ x: -66, y: 15, w: 132, d: 9, r: 3 }, 0, 6, "hi"));
  [-52, -18, 18, 52].forEach(function (x) {
    [-20, 20].forEach(function (y) { add([x, y, 8], fastener(x, y, 6, 1.3)); });
  });
  [-1, 1].forEach(function (side) {
    var x = side * 62;
    add([x, 0, 12], solid({ x: x - 4, y: -28, w: 8, d: 56, r: 2 }, 6, 12, "lo"));
    [-17, 17].forEach(function (y) { add([x, y, 19], fastener(x, y, 18, 1.4)); });
  });
  add([0, 0, 9], lineSvg(lineOnTop([-62, 0], [58, 0], 9, P), { tone: "mid" }));
  var carriageParts = [
    solid({ x: -26, y: -27, w: 52, d: 54, r: 4 }, 6, 8, "hi"),
    solid({ x: -18, y: -19, w: 36, d: 38, r: 4 }, 14, 32, "hi"),
    solid({ x: -21, y: -22, w: 42, d: 44, r: 4 }, 46, 4, "mid")
  ];
  [-18, 18].forEach(function (x) {
    [-23, 23].forEach(function (y) {
      carriageParts.push(solid({ x: x - 4, y: y - 5, w: 8, d: 10, r: 2 }, 6, 10, "lo"));
      carriageParts.push(fastener(x * 0.72, y * 0.72, 50, 1.5));
    });
  });
  carriageParts.push(lineSvg(lineOnTop([-13, 0], [13, 0], 51, P), { tone: "blue" }));
  var carriage = '<g data-part="block">' + carriageParts.join("") + "</g>";
  parts.sort(function (a, b) { return depthOf(a.at, P) - depthOf(b.at, P); });
  var root = document.getElementById("figure-root");
  root.innerHTML = figureSvg({
    width: W,
    height: H,
    label: "A detailed linear actuator carriage moving along twin guide rails",
    body: parts.map(function (part) { return part.svg; }).concat(carriage)
  });
  var part = root.querySelector('[data-part="block"]');
  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var x = -40, target = x, raf = 0, last = 0;
  function draw() { part.setAttribute("transform", translateAlong(P, [x, 0, 0])); }
  function tick(now) {
    var dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
    last = now;
    x = still ? target : x + (target - x) * (1 - Math.exp(-dt / 0.28));
    if (Math.abs(target - x) < 0.05) x = target;
    draw();
    raf = x === target ? 0 : requestAnimationFrame(tick);
  }
  function setPose(pose) {
    var next = pose === "right" ? 40 : pose === "left" ? -40 : pose === "centre" ? 0 : null;
    if (next === null) return;
    target = next;
    if (still) { x = target; draw(); return; }
    if (!raf) { last = 0; raf = requestAnimationFrame(tick); }
  }
  window.curioFigure = { setPose: setPose };
  draw();
</script>`;

/**
 * Authoring contract for guided-explanation figure visuals. Shared by the
 * structured lesson generator and the Director's chat instructions so both
 * authoring paths describe the same Anatomy figure fragment format the player
 * actually renders. Exported so the prompt contract is unit-testable.
 */
export const GUIDED_FIGURE_GUIDE = `Figure visuals (Anatomy isometric kit):
Use figure steps when a mechanism, structure or data flow is clearer as a diagram than as code or prose. The physical object is the explanation: first map each important concept to a specific part and motion, then build a recognisable instrument or machine that performs that mechanism. Do not substitute generic boxes, floating slabs, wireframes, or a few labelled shapes for the real object.

A lesson has at most ONE shared content.figure = { title, html }; every figure step sets visual.kind = "figure" and visual.pose (no visual.source or visual.focus). Keep figure steps consecutive: the player mounts the shared figure once in a sandboxed frame and sends each step's visual.pose to window.curioFigure.setPose(pose), so consecutive figure steps move the same machine instead of remounting. Plan a short visual storyboard that follows the narration: each pose must visibly change the relevant parts, and each movement must demonstrate the physical meaning being explained. Avoid duplicate adjacent poses unless the narration deliberately holds on a result.

content.figure.html is an HTML fragment (no <!doctype>, <html>, <head> or <body>) with optional scoped <style>, a mount element and ONE inline <script>. Curio's frame already loads the Anatomy kit (https://github.com/wheresryan22/anatomy) as globals plus its stylesheet, with body.iso and dark/light theme tokens. Never re-inline the kit or its CSS, and never load external scripts, fonts, images or network resources. Keep the fragment under ~15000 characters.

Build the SVG synchronously in the fragment script from the kit globals, render it with figureSvg({ width, height, label, body }) and define window.curioFigure = { setPose } synchronously. Wrap independently moving assemblies in named <g data-part="..."> groups and move only the parts that should move with translateAlong(P, [dx, dy, dz]); redraw a changing needle, piston, or fluid path with lineOnTop(...) when translation is not the right motion. Poses arrive as the exact visual.pose strings you authored: accept plain tokens or parse compact JSON with JSON.parse(pose) when a pose carries several values. Make setPose idempotent, ignore unknown values, animate from the current state toward the newest target with one time-based requestAnimationFrame loop (~0.25-0.5s), and stop the loop once settled. Under prefers-reduced-motion, snap straight to the target. Do not autoplay, loop, or tour: narration drives every pose. Do not rebuild the whole SVG or update React per frame.

Build a crafted, dimensional machine, not a toy box: give it a stable base, supports, a coherent mechanism, and the subject being explained. Use at least ~40 purposeful shaded parts for a main figure (fasteners, collars, rails, bearings, shafts, levers, housings, ports, wires, seams, ticks and labels where they belong); detail should clarify how the machine works, never add visual noise. Use solid filled geometry, visible thickness and bevels, four-tone kit shading, and a soft ground halo. Sort all overlapping parts back-to-front with depthOf([x, y, z], P). Keep one clear visual focal point; use "hi" | "mid" | "lo" tones with crease "lo" or "faint", and reserve "red" | "green" | "blue" accents for the mechanism currently being explained. Avoid floating labels, leader lines and unnecessary text. Centre the figure, let it fill most of the viewBox, and keep it legible at phone width.

The frame currently injects the isometric SVG kit globals only. Do not use upstream Anatomy APIs that are not injected (including WebGL, turn/3D runtime, lathe or tube modules), external dependencies, or invented kit functions. Create depth with solid shaded SVG parts and correct isometric painter's order; animate the mechanism itself, not a decorative camera spin. Before returning the fragment, check that every pose has a distinct, meaningful visual result, moving parts stay attached and inside the viewBox, the first pose is composed, and the final pose clearly resolves the narrated mechanism.

Kit globals: fitProjection(points, width, height, { pad, headroom, azimuth, elevation }) -> P; iso([x, y, z], P); depthOf([x, y, z], P); roundedPlan({ x, y, w, d, r }); insetPlan(plan, by); slabOf(plan, z, height, P, steps, bevel); cylinder(cx, cy, radius, z, height, P, steps, bevel); solidSvg(paths, { tone, crease, halo, lit, flat, inner }); lineSvg(d, { tone, dotted, dashed, flow }); dotsSvg(points, { size, tone }); wireSvg(from, to, { via, tone, flow, dashed }); faceTextSvg(topMatrix([x, y], z, P), text, { size, tone, anchor }); ring(cx, cy, radius, z, P, steps); ringOf(plan); planOutline(plan, z, P); lineOnTop(from, to, z, P); sideArc; knurl; topTicks; radialTicks; coil; sideRing; haloOf(plan, z, height, P); translateAlong(P, [dx, dy, dz]); boxCorners(plan, z0, z1); corners(plan, inset); figureSvg({ width, height, label, body }).

Minimal API smoke-test fragment only; it is not a visual quality target. Generated figures must meet the machine-detail and animation requirements above:
${GUIDED_FIGURE_EXAMPLE}`;
