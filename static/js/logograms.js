// Logograms: a GPU agent swarm writes an Arrival-style logogram around a
// ring, invisible hunters raid its blots, and every so often it is rewritten
// out of the old one. Exposes window.Logograms; hero.js and the video recorder use it.
//
// Agents: RGBA32F texture, one texel per agent = (x, y, heading, timer+fraction).
// Trail:  RGBA16F texture. R = ink scent, G = hunter scent, B = visible ink.
// Step:   diffuse/decay trail -> agents deposit (additive points) -> agents move.

(function () {
  "use strict";

  const HIST = 128; // anchor points along a stroke
  const MANUAL_EVERY = 2; // frames between samples of a hand-drawn stroke
  const SIDE = 256;
  const N = SIDE * SIDE;
  const BASE_SCALE = 1.5; // CSS px per sim cell
  const MAX_R = 150; // ring radius cap in sim cells; bigger screens draw larger
  const MAX_CELLS = 1.0e6;
  const STEPS = 3;
  const RENDER = { inkLo: 0.3, inkHi: 2.0, halo: 0.12, haloLod: 3.0 };
  const DIFFUSE = [0.4, 0.4, 0.0, 0.0];

  const P = {
    penTime: 4.5, stalls: 3, dab: 0.08, live: 14, hunters: 0.1, speed: 1.6,
    leash: 30, spiky: 3, snap: 0.5, aim: 0.15, wiggle: 0.05, sensorDist: 8,
    sensorAngle: 0.5, turn: 0.3, fear: 2.0, panicAt: 0.2, panic: 0.1, calm: 3,
    pressure: 6, repel: 0, pool: 12, spatter: 0.03, burstLen: 90,
    burstSpeed: 1.3, burstSpread: 0.5, outward: 1.2, inkRange: 40, hSpeed: 1.9,
    hSense: 25, hSpread: 0.5, deposit: 0.1, hDeposit: 0.1, ink: 0.008,
    boltInk: 2.0, inkFade: 0.985,
  };
  const DECAY = [0.9, 0.9, P.inkFade, 1.0];

  // ------------------------------------------------------------------ GLSL
  const VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const HEADER = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
const int HIST = ${HIST};
uniform sampler2D u_trail; uniform sampler2D u_agents;
uniform vec2 u_res; uniform vec2 u_center; uniform float u_R; uniform float u_seed;
uniform uint u_frame; uniform int u_W;
uniform vec4 u_anch[HIST]; uniform float u_head; uniform float u_oldInk;
${Object.keys(P).map((k) => `uniform float p_${k};`).join("\n")}

const float PI = 3.14159265359;
const float TAU = 6.28318530718;
uint _s;
uint pcg(uint v) {
  uint st = v * 747796405u + 2891336453u;
  uint w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u;
  return (w >> 22u) ^ w;
}
void seedRand(uint a, uint b) { _s = pcg(a ^ pcg(b + 0x9e3779b9u)); }
float rand() { _s = pcg(_s); return float(_s) * (1.0 / 4294967296.0); }
float randn() { float u = max(rand(), 1e-7); return sqrt(-2.0 * log(u)) * cos(TAU * rand()); }
float hashi(int i) { return float(pcg(uint(i) * 1664525u + 1013904223u)) * (1.0 / 4294967296.0); }
vec4 T(vec2 p) { return textureLod(u_trail, p / u_res, 0.0); }
vec4 TL(vec2 p, float lod) { return textureLod(u_trail, p / u_res, lod); }
vec2 dir(float a) { return vec2(cos(a), sin(a)); }
float ang(vec2 v) { return atan(v.y, v.x); }
float wrapAngle(float a) { return mod(a + PI, TAU) - PI; }
float steerTo(float h, float target, float rate) {
  return h + clamp(wrapAngle(target - h), -rate, rate);
}
float physarum(vec2 p, float h, vec4 w, float sd, float sa, float turn) {
  float F = dot(T(p + dir(h) * sd), w);
  float L = dot(T(p + dir(h + sa) * sd), w);
  float R = dot(T(p + dir(h - sa) * sd), w);
  float r = rand();
  if (F > L && F > R) return h;
  if (F < L && F < R) return h + (r - 0.5) * 2.0 * turn;
  if (L > R) return h + r * turn;
  if (R > L) return h - r * turn;
  return h;
}
vec4 keepIn(vec2 p, float h, float w) {
  if (p.x < 1.0 || p.y < 1.0 || p.x > u_res.x - 1.0 || p.y > u_res.y - 1.0) {
    p = clamp(p, vec2(1.0), u_res - 1.0);
    h = rand() * TAU;
  }
  return vec4(p, h, w);
}

// a.w packs: floor = steps left in a bolt (panic/spatter), fract = position along the stroke
bool isHunter(int idx) { return hashi(idx) < p_hunters; }
float leashOf(int idx) { return p_leash * (0.08 + 0.92 * pow(hashi(idx * 7 + 3), p_spiky)); }
vec2 anchorOf(vec4 a, out bool isNew) {
  float x = fract(a.w) * float(HIST - 1);
  int i0 = int(x);
  int i1 = min(i0 + 1, HIST - 1);
  float t = fract(x);
  isNew = x < u_head;
  vec4 A = u_anch[i0], B = u_anch[i1];
  return isNew ? mix(A.xy, B.xy, t) : mix(A.zw, B.zw, t);
}
vec2 gradL(vec2 p, float lod, vec4 w) {
  float e = 4.0;
  return vec2(dot(TL(p + vec2(e, 0), lod) - TL(p - vec2(e, 0), lod), w),
              dot(TL(p + vec2(0, e), lod) - TL(p - vec2(0, e), lod), w));
}
bool inking(vec4 a) {
  bool isNew;
  vec2 anc = anchorOf(a, isNew);
  if (!isNew && u_oldInk < 0.5) return false;
  return floor(a.w) > 0.0 || length(anc - a.xy) < p_inkRange;
}
`;

  const INIT_FS = `${HEADER}
uniform float u_onStroke;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); int idx = c.y * u_W + c.x;
  seedRand(uint(idx), uint(u_seed * 1e6) + 17u);
  o = vec4(u_center + dir(rand() * TAU) * u_R * (0.2 + rand()), rand() * TAU, rand());
  if (u_onStroke > 0.5 && !isHunter(idx)) {
    bool isNew;
    o.xy = anchorOf(o, isNew) + vec2(randn(), randn()) * 0.3 * leashOf(idx);
  }
}`;

  const UPDATE_FS = `${HEADER}
out vec4 o;
vec4 updateAgent(vec4 a, int idx) {
  vec2 p = a.xy;
  float h = a.z;

  if (isHunter(idx)) {
    h = physarum(p, h, vec4(1, -p_hSpread, 0, 0), p_hSense, 0.5, 0.5);
    vec2 rel = p - u_center;
    float r = length(rel);
    if (abs(r - u_R) > 0.35 * u_R) h = steerTo(h, ang(r > u_R ? -rel : rel), 0.05);
    p += dir(h) * p_hSpeed;
    return keepIn(p, h, a.w);
  }

  float timer = floor(a.w), f = fract(a.w);
  bool isNew;
  vec2 d = anchorOf(a, isNew) - p;
  float dist = length(d);
  vec4 w = vec4(1, -p_fear, 0, 0);
  float sp = p_speed;

  if (timer > 0.0) {
    h = physarum(p, h, w, p_sensorDist, p_sensorAngle, 0.15);
    timer -= 1.0;
    sp *= p_burstSpeed;
  } else {
    float crowd = TL(p, 2.0).r;
    float press = smoothstep(p_calm, p_pool, crowd);
    float leash = leashOf(idx) * (1.0 + p_pressure * press);
    vec4 wr = vec4(mix(1.0, -p_repel, press), -p_fear, 0, 0);
    if (dist > leash) h = steerTo(h, ang(d) + randn() * p_aim, p_snap);
    else h = physarum(p, h, wr, p_sensorDist, p_sensorAngle, p_turn);
    if (dist > p_inkRange) {
      sp *= 2.0;
    } else if (crowd > p_calm && T(p).g > p_panicAt && rand() < p_panic) {
      vec2 g = gradL(p, 3.0, vec4(0, 1, 0, 0));
      h = ang(-g) + randn() * 0.3;
      timer = floor(p_burstLen * (0.2 + 1.6 * rand() * rand()));
    } else if (crowd > p_pool && rand() < p_spatter) {
      vec2 g = gradL(p, 3.0, vec4(1, 0, 0, 0));
      vec2 rad = normalize(p - u_center);
      h = ang(-g / (length(g) + 1e-4) + p_outward * rad) + randn() * p_burstSpread;
      timer = floor(p_burstLen * (0.2 + 1.6 * rand() * rand()));
    }
  }
  h += randn() * p_wiggle;
  p += dir(h) * sp;
  vec4 o = keepIn(p, h, 0.0);
  o.w = timer + f;
  return o;
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); int idx = c.y * u_W + c.x;
  seedRand(uint(idx), u_frame * 2654435761u + uint(u_seed * 1e6));
  o = updateAgent(texelFetch(u_agents, c, 0), idx);
}`;

  const DEPOSIT_VS = `${HEADER}
out vec4 v_amt;
vec4 deposit(vec4 a, int idx) {
  if (isHunter(idx)) return vec4(0, p_hDeposit, 0, 0);
  if (!inking(a)) return vec4(0.0);
  return vec4(p_deposit, 0, floor(a.w) > 0.0 ? p_ink * p_boltInk : p_ink, 0);
}
void main() {
  int idx = gl_VertexID;
  vec4 a = texelFetch(u_agents, ivec2(idx % u_W, idx / u_W), 0);
  v_amt = deposit(a, idx);
  gl_Position = vec4((floor(a.xy) + 0.5) / u_res * 2.0 - 1.0, 0.0, 1.0);
  if (v_amt == vec4(0.0)) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
  gl_PointSize = 1.0;
}`;

  const DEPOSIT_FS = `#version 300 es
precision highp float;
in vec4 v_amt; out vec4 o;
void main() { o = v_amt; }`;

  const DIFFUSE_FS = `${HEADER}
uniform vec4 u_decay; uniform vec4 u_diffuse;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); ivec2 hi = ivec2(u_res) - 1;
  vec4 sum = vec4(0.0);
  for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
    sum += texelFetch(u_trail, clamp(c + ivec2(dx, dy), ivec2(0), hi), 0);
  vec4 v = texelFetch(u_trail, c, 0);
  o = clamp(mix(v, sum / 9.0, u_diffuse) * u_decay, 0.0, 6e4);
}`;

  const DISPLAY_FS = `${HEADER}
uniform vec3 u_bg; uniform vec3 u_fg;
uniform float u_inkLo; uniform float u_inkHi; uniform float u_halo; uniform float u_haloLod;
uniform vec2 u_canvas; uniform vec4 u_view; uniform float u_edge; uniform float u_dither;
out vec4 o;
void main() {
  vec2 uv = (u_view.xy + gl_FragCoord.xy / u_canvas * u_view.zw) / u_res;
  float a = smoothstep(u_inkLo, u_inkHi, textureLod(u_trail, uv, 0.0).b);
  float lod = u_haloLod - 1.0;
  vec2 o2 = exp2(lod) / u_res;
  float hz = 0.25 * (textureLod(u_trail, uv + o2 * vec2(0.7, 0.3), lod).b
                   + textureLod(u_trail, uv + o2 * vec2(-0.3, 0.7), lod).b
                   + textureLod(u_trail, uv + o2 * vec2(-0.7, -0.3), lod).b
                   + textureLod(u_trail, uv + o2 * vec2(0.3, -0.7), lod).b);
  a = max(a, u_halo * smoothstep(0.0, u_inkHi, hz));
  vec2 c = gl_FragCoord.xy;
  float e = min(min(c.x, c.y), min(u_canvas.x - c.x, u_canvas.y - c.y));
  a *= smoothstep(0.0, u_edge, e);
  float n = fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  o = vec4(mix(u_bg, u_fg, a) + u_dither * n / 255.0, 1.0);
}`;

  // ------------------------------------------------------------------ factory
  function supported() {
    const gl = document.createElement("canvas").getContext("webgl2");
    return !!gl && !!gl.getExtension("EXT_color_buffer_float");
  }

  // opts.layout(canvas) -> { canvasW, canvasH, res, center, R, view: [x, y, w, h], edge }
  //   res/center/R/view are in trail cells; edge (fade width) in canvas pixels.
  // opts.colors() -> { bg, fg, dither }
  // opts.nextStroke(make) -> { S, T }; defaults to a fresh random stroke.
  // opts.initialStroke(layout) -> HIST points to start on (already written), or null.
  function create(canvas, opts) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("WebGL2 float targets unavailable");

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      p.locs = new Map();
      return p;
    }
    function loc(p, name) {
      if (!p.locs.has(name)) p.locs.set(name, gl.getUniformLocation(p, name));
      return p.locs.get(name);
    }

    const progs = {
      init: program(VS, INIT_FS),
      update: program(VS, UPDATE_FS),
      deposit: program(DEPOSIT_VS, DEPOSIT_FS),
      diffuse: program(VS, DIFFUSE_FS),
      display: program(VS, DISPLAY_FS),
    };
    gl.bindVertexArray(gl.createVertexArray());

    const dummy = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, dummy);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    function makeTex(w, h, fmt, levels, minF, magF) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, levels, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minF);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magF);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    function makeFBO(t) {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return f;
    }
    function bind(unit, tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    function fullscreen() { gl.drawArrays(gl.TRIANGLES, 0, 3); }

    const sim = {
      seed: opts.seed ?? Math.random(),
      anch: new Float32Array(HIST * 4),
      head: 0,
      oldInk: 0,
      pointer: { down: false, sx: 0, sy: 0 },
    };
    let agents = [], agentFBO = [], trail = [], trailFBO = [];
    let ac = 0, tc = 0, frame = 0, lay;

    function setCommon(p) {
      gl.useProgram(p);
      gl.uniform1i(loc(p, "u_trail"), 0);
      gl.uniform1i(loc(p, "u_agents"), 1);
      gl.uniform2f(loc(p, "u_res"), lay.res[0], lay.res[1]);
      gl.uniform2f(loc(p, "u_center"), lay.center[0], lay.center[1]);
      gl.uniform1f(loc(p, "u_R"), lay.R);
      gl.uniform1f(loc(p, "u_seed"), sim.seed);
      gl.uniform1ui(loc(p, "u_frame"), frame >>> 0);
      gl.uniform1i(loc(p, "u_W"), SIDE);
      gl.uniform4fv(loc(p, "u_anch"), sim.anch);
      gl.uniform1f(loc(p, "u_head"), sim.head);
      gl.uniform1f(loc(p, "u_oldInk"), sim.oldInk);
      for (const k in P) gl.uniform1f(loc(p, "p_" + k), P[k]);
    }

    function build() {
      [...agents, ...trail].forEach((t) => gl.deleteTexture(t));
      [...agentFBO, ...trailFBO].forEach((f) => gl.deleteFramebuffer(f));
      lay = opts.layout(canvas);
      canvas.width = lay.canvasW;
      canvas.height = lay.canvasH;
      const [tw, th] = lay.res;
      const levels = Math.floor(Math.log2(Math.max(tw, th))) + 1;
      agents = [0, 1].map(() => makeTex(SIDE, SIDE, gl.RGBA32F, 1, gl.NEAREST, gl.NEAREST));
      agentFBO = agents.map(makeFBO);
      trail = [0, 1].map(() => makeTex(tw, th, gl.RGBA16F, levels, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR));
      trailFBO = trail.map(makeFBO);
      ac = 0; tc = 0; frame = 0;

      bind(0, dummy); bind(1, dummy);
      for (const f of trailFBO) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.viewport(0, 0, tw, th);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      resetPen();
      gl.bindFramebuffer(gl.FRAMEBUFFER, agentFBO[ac]);
      gl.viewport(0, 0, SIDE, SIDE);
      setCommon(progs.init);
      gl.uniform1f(loc(progs.init, "u_onStroke"), L.mode === "live" ? 1 : 0);
      fullscreen();
    }

    function step() {
      const [tw, th] = lay.res;

      gl.bindFramebuffer(gl.FRAMEBUFFER, trailFBO[1 - tc]);
      gl.viewport(0, 0, tw, th);
      bind(0, trail[tc]); bind(1, agents[ac]);
      setCommon(progs.diffuse);
      gl.uniform4fv(loc(progs.diffuse, "u_decay"), DECAY);
      gl.uniform4fv(loc(progs.diffuse, "u_diffuse"), DIFFUSE);
      fullscreen();
      tc = 1 - tc;

      bind(0, dummy);
      setCommon(progs.deposit);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, N);
      gl.disable(gl.BLEND);
      bind(0, trail[tc]);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.bindFramebuffer(gl.FRAMEBUFFER, agentFBO[1 - ac]);
      gl.viewport(0, 0, SIDE, SIDE);
      bind(1, agents[ac]);
      setCommon(progs.update);
      fullscreen();
      ac = 1 - ac;
      frame++;
    }

    function display() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, lay.canvasW, lay.canvasH);
      bind(0, trail[tc]);
      const p = progs.display;
      setCommon(p);
      const c = opts.colors();
      gl.uniform3fv(loc(p, "u_bg"), c.bg);
      gl.uniform3fv(loc(p, "u_fg"), c.fg);
      gl.uniform1f(loc(p, "u_dither"), c.dither ? 1 : 0);
      gl.uniform1f(loc(p, "u_inkLo"), RENDER.inkLo);
      gl.uniform1f(loc(p, "u_inkHi"), RENDER.inkHi);
      gl.uniform1f(loc(p, "u_halo"), RENDER.halo);
      gl.uniform1f(loc(p, "u_haloLod"), RENDER.haloLod);
      gl.uniform2f(loc(p, "u_canvas"), lay.canvasW, lay.canvasH);
      gl.uniform4fv(loc(p, "u_view"), lay.view);
      gl.uniform1f(loc(p, "u_edge"), lay.edge);
      fullscreen();
    }

    // ---------------------------------------------------------------- the pen
    // The stroke is HIST anchors spaced evenly in time, so a pause puts many
    // anchors on one spot. Each ink agent is leashed to the anchor at its fixed
    // fraction along the stroke: the new stroke's behind the pen head, the old
    // stroke's ahead of it.
    let L, rng, strokes = 0;

    function effective() {
      return L.newS.map((q, k) => (k < L.head ? q : L.oldS[k]));
    }
    function pushAnchors() {
      const A = sim.anch;
      for (let k = 0; k < HIST; k++) {
        A[4 * k] = L.newS[k][0]; A[4 * k + 1] = L.newS[k][1];
        A[4 * k + 2] = L.oldS[k][0]; A[4 * k + 3] = L.oldS[k][1];
      }
      sim.head = L.head;
    }
    // Simulate the pen frame by frame (so pauses take up time), then sample it
    // evenly in time.
    function makeStroke() {
      const R = rng, TAU = 2 * Math.PI;
      const phi0 = R() * TAU, dirn = R() < 0.5 ? 1 : -1;
      const sweep = TAU * (0.72 + 0.3 * R()), wob = R() * TAU;
      const rad = lay.R * (0.95 + 0.1 * R());
      const k = Math.round(P.stalls * (0.4 + 0.6 * R()));
      const stalls = Array.from({ length: k }, () => ({ u: 0.03 + 0.94 * R(), left: 0.5 + 1.0 * R() }))
        .sort((a, b) => a.u - b.u);
      const at = (u) => {
        const phi = phi0 + dirn * sweep * u;
        const r = rad * (1 + 0.025 * Math.sin(3 * TAU * u + wob));
        return [lay.center[0] + Math.cos(phi) * r, lay.center[1] + Math.sin(phi) * r];
      };
      const dt = 1 / 60, frames = [];
      let u = 0, ox = 0, oy = 0, vx = 0, vy = 0;
      const dab = P.dab * lay.R;
      while (u < 1 && frames.length < 60 * 60) {
        let slow = 1;
        for (const s of stalls) slow -= 0.7 * Math.exp(-(((u - s.u) / 0.02) ** 2));
        const s = stalls.find((s) => s.left > 0 && u >= s.u);
        if (s) {
          s.left -= dt;
          vx = 0.9 * vx + (R() - 0.5) * dab * 0.08;
          vy = 0.9 * vy + (R() - 0.5) * dab * 0.08;
          ox += vx; oy += vy;
          const m = Math.hypot(ox, oy);
          if (m > dab) { ox *= dab / m; oy *= dab / m; }
        } else {
          u = Math.min(1, u + (dt / P.penTime) * slow);
          ox *= 0.93; oy *= 0.93;
        }
        const q = at(u);
        frames.push([q[0] + ox, q[1] + oy]);
      }
      return { S: resample(frames, HIST), T: frames.length * dt };
    }
    function nextStroke() {
      strokes++;
      return opts.nextStroke ? opts.nextStroke(makeStroke) : makeStroke();
    }

    function resetPen() {
      rng = mulberry32(Math.floor(sim.seed * 4294967296));
      strokes = 0;
      const start = opts.initialStroke && opts.initialStroke(lay);
      if (start) {
        L = { mode: "live", t: 0, T: 1, newS: start, oldS: start, head: HIST, liveFor: P.live };
        sim.oldInk = 1;
      } else {
        const s = nextStroke();
        L = { mode: "write", t: 0, T: s.T, newS: s.S, oldS: s.S.map(() => s.S[0]), head: 0, liveFor: 0 };
        sim.oldInk = 0;
      }
      pushAnchors();
    }

    function penFrame(dt) {
      L.t += dt;
      if (L.mode === "write") {
        L.head = Math.min(HIST, (L.t / L.T) * HIST);
        if (L.t >= L.T) {
          L.mode = "live"; L.t = 0; L.liveFor = P.live; L.head = HIST;
          sim.oldInk = 1;
        }
      } else if (L.mode === "manual") {
        if (L.frame++ % MANUAL_EVERY === 0 && L.samples.length < HIST) {
          L.samples.push([sim.pointer.sx, sim.pointer.sy]);
          const n = L.samples.length;
          for (let k = 0; k < HIST; k++) L.newS[k] = k < n ? L.samples[k] : L.oldS[k];
          L.head = n;
        }
        sim.oldInk = 1;
      } else if (L.mode === "live" && L.t > L.liveFor) {
        const s = nextStroke();
        L.oldS = effective();
        L.newS = s.S; L.T = s.T; L.head = 0; L.t = 0; L.mode = "write";
      }
      pushAnchors();
    }

    function tick(dt) {
      penFrame(dt);
      for (let s = 0; s < STEPS; s++) step();
    }

    function setPointer(e) {
      const r = canvas.getBoundingClientRect(), v = lay.view;
      sim.pointer.sx = v[0] + ((e.clientX - r.left) / r.width) * v[2];
      sim.pointer.sy = v[1] + (1 - (e.clientY - r.top) / r.height) * v[3];
    }
    function pointerDown(e) {
      setPointer(e);
      sim.pointer.down = true;
      L.oldS = effective();
      L.mode = "manual";
      L.samples = [];
      L.frame = 0;
      L.head = 0;
      L.newS = L.oldS.slice();
    }
    function pointerUp() {
      if (!sim.pointer.down) return;
      sim.pointer.down = false;
      L.newS = L.samples.length >= 2 ? resample(L.samples, HIST) : L.oldS;
      L.head = HIST;
      L.mode = "live"; L.t = 0; L.liveFor = 1.5 * P.live;
    }

    build();
    return {
      gl, build, tick, display,
      pointerDown, pointerMove: setPointer, pointerUp,
      destroy: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
      anchors: effective,
      get strokes() { return strokes; },
    };
  }

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function resample(pts, n) {
    const out = [];
    for (let k = 0; k < n; k++) {
      const x = (k / (n - 1)) * (pts.length - 1);
      const i = Math.floor(x), t = x - i, j = Math.min(i + 1, pts.length - 1);
      out.push([pts[i][0] + (pts[j][0] - pts[i][0]) * t, pts[i][1] + (pts[j][1] - pts[i][1]) * t]);
    }
    return out;
  }

  window.Logograms = { supported, create, MAX_R, MAX_CELLS, BASE_SCALE };
})();
