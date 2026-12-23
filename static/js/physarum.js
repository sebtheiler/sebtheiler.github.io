// Physarum: a GPU slime mold, 1 CSS px per cell.
// Exposes window.Physarum.create(canvas, { colors }); hero.js drives it.
(function () {
  "use strict";

  const CELL_PX = 1;
  const DENSITY = 0.05;
  const AGENT_SIDE = 2048;
  const CAPACITY = AGENT_SIDE * AGENT_SIDE;
  const SPAWN_PER_MOVE = Math.round(3 * (4 / CELL_PX) ** 2);
  const SPEED = 0.8;
  const TURN_SPEED = 0.3;
  const SENSOR_ANGLE = (45 * Math.PI) / 180;
  const SENSOR_SAMPLES = 20;
  const BLUR_HALF = 2;
  const BLUR_ALPHA = 0.2;
  const EVAPORATION = (0.02).toFixed(6);
  const EDGE_FADE = 100;

  const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const HASH = `
uint hash(uint x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
float rand(uint a, uint b) {
  return float(hash(a ^ hash(b)) >> 8) / 16777216.0;
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uTrail;
uniform ivec2 uDims;
out float outTrail;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float sum = 0.0, count = 0.0;
  for (int dx = -${BLUR_HALF}; dx <= ${BLUR_HALF}; dx++) {
    for (int dy = -${BLUR_HALF}; dy <= ${BLUR_HALF}; dy++) {
      ivec2 q = c + ivec2(dx, dy);
      if (q.x >= 0 && q.x < uDims.x && q.y >= 0 && q.y < uDims.y) {
        sum += texelFetch(uTrail, q, 0).r;
        count += 1.0;
      }
    }
  }
  float v = texelFetch(uTrail, c, 0).r;
  v = mix(v, sum / count, ${BLUR_ALPHA});
  outTrail = max(v - ${EVAPORATION}, 0.0);
}`;

  const AGENT_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uAgents;
uniform highp sampler2D uTrail;
uniform vec2 uDims;
uniform uint uFrame;
out vec4 outAgent;
${HASH}

vec2 clampCell(vec2 p) {
  return min(uDims - 0.1, max(vec2(0.0), p));
}

float sense(vec2 p, float angle) {
  vec2 d = vec2(cos(angle), sin(angle));
  float sum = 0.0;
  for (int i = 0; i < ${SENSOR_SAMPLES}; i++) {
    sum += texelFetch(uTrail, ivec2(clampCell(p + d * float(i))), 0).r;
  }
  return sum;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uAgents, t, 0);
  vec2 p = min(a.xy, uDims - 0.1);
  float angle = a.z;
  uint id = uint(t.y * ${AGENT_SIDE} + t.x);

  float wF = sense(p, angle);
  float wL = sense(p, angle + ${SENSOR_ANGLE});
  float wR = sense(p, angle - ${SENSOR_ANGLE});
  float steer = rand(id, uFrame * 2u);

  if (wF < wL && wF < wR) angle += (steer - 0.5) * 2.0 * ${TURN_SPEED};
  else if (wR > wL && wR > wF) angle -= steer * ${TURN_SPEED};
  else if (wL > wR && wL > wF) angle += steer * ${TURN_SPEED};

  p += vec2(cos(angle), sin(angle)) * ${SPEED};

  if (p.x < 0.0 || p.x >= uDims.x || p.y < 0.0 || p.y >= uDims.y) {
    p = clampCell(p);
    angle = rand(id, uFrame * 2u + 1u) * 6.28318530718;
  }

  outAgent = vec4(p, angle, 0.0);
}`;

  const DEPOSIT_VS = `#version 300 es
uniform highp sampler2D uAgents;
uniform vec2 uDims;
void main() {
  ivec2 t = ivec2(gl_VertexID % ${AGENT_SIDE}, gl_VertexID / ${AGENT_SIDE});
  vec2 p = floor(texelFetch(uAgents, t, 0).xy) + 0.5;
  gl_Position = vec4(p / uDims * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

  const DEPOSIT_FS = `#version 300 es
precision highp float;
out float outTrail;
void main() { outTrail = 1.0; }`;

  const RENDER_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uTrail;
uniform float uCellPx;
uniform vec2 uViewPx;
uniform float uFadePx;
uniform vec3 uBg;
uniform vec3 uSlime;
out vec4 outColor;
void main() {
  vec2 px = gl_FragCoord.xy;
  float t = min(texelFetch(uTrail, ivec2(px / uCellPx), 0).r, 1.0);
  vec3 col = mix(uBg, uSlime, t);
  col = mix(col, uBg, clamp(1.0 - px.x / uFadePx, 0.0, 1.0));
  col = mix(col, uBg, clamp(1.0 - (uViewPx.x - px.x) / uFadePx, 0.0, 1.0));
  col = mix(col, uBg, clamp(1.0 - (uViewPx.y - px.y) / uFadePx, 0.0, 1.0));
  col = mix(col, uBg, clamp(1.0 - px.y / uFadePx, 0.0, 1.0));
  outColor = vec4(col, 1.0);
}`;

  // opts.colors() -> { bg, fg } as [r, g, b] in 0..1
  function create(canvas, opts) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("WebGL2 float targets unavailable");

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    function program(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    }
    function makeTexture(internal, format, w, h, data = null) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.FLOAT, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    }

    const blurProg = program(FULLSCREEN_VS, BLUR_FS);
    const agentProg = program(FULLSCREEN_VS, AGENT_FS);
    const depositProg = program(DEPOSIT_VS, DEPOSIT_FS);
    const renderProg = program(FULLSCREEN_VS, RENDER_FS);

    let m, n, dpr, isMobile;
    let trail = [];

    function resize() {
      isMobile = window.innerWidth < 1000;
      m = Math.ceil(window.innerWidth / CELL_PX);
      n = Math.ceil(window.innerHeight / CELL_PX);
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      for (const t of trail) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      const zeros = new Float32Array(m * n);
      trail = [0, 1].map(() => makeTexture(gl.R32F, gl.RED, m, n, zeros));
    }
    resize();

    const initial = new Float32Array(CAPACITY * 4);
    let count = Math.min(Math.round(DENSITY * m * n), CAPACITY);
    {
      const cx = isMobile ? m / 2 : (5 * m) / 8;
      const cy = isMobile ? (3 * n) / 4 : n / 2;
      for (let i = 0; i < count; i++) {
        const angle = (2 * Math.PI * i) / count;
        const r = (Math.random() * 400) / CELL_PX;
        initial[i * 4] = Math.min(Math.max(cx + Math.cos(angle) * r, 0), m - 0.1);
        initial[i * 4 + 1] = Math.min(Math.max(cy + Math.sin(angle) * r, 0), n - 0.1);
        initial[i * 4 + 2] = angle;
      }
    }
    const agents = [0, 1].map(() => makeTexture(gl.RGBA32F, gl.RGBA, AGENT_SIDE, AGENT_SIDE, initial));
    let cur = 0;

    function spawnAgents(x, y, num) {
      const px = new Float32Array(4);
      gl.bindTexture(gl.TEXTURE_2D, agents[cur].tex);
      for (let i = 0; i < num && count < CAPACITY; i++, count++) {
        px[0] = x;
        px[1] = y;
        px[2] = Math.random() * Math.PI * 2;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, count % AGENT_SIDE, Math.floor(count / AGENT_SIDE),
          1, 1, gl.RGBA, gl.FLOAT, px);
      }
    }

    let isDrawing = false;
    canvas.addEventListener("pointerdown", (e) => {
      isDrawing = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointerup", () => (isDrawing = false));
    canvas.addEventListener("pointercancel", () => (isDrawing = false));
    canvas.addEventListener("pointermove", (e) => {
      if (!isDrawing) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor((e.clientX - rect.left) / CELL_PX);
      const y = Math.floor((rect.height - (e.clientY - rect.top)) / CELL_PX);
      if (x < 0 || x >= m || y < 0 || y >= n) return;
      spawnAgents(x + 0.5, y + 0.5, SPAWN_PER_MOVE);
    });

    let frame = 0;

    function step() {
      gl.disable(gl.BLEND);

      gl.viewport(0, 0, m, n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, trail[1].fbo);
      gl.useProgram(blurProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, trail[0].tex);
      gl.uniform1i(blurProg.u.uTrail, 0);
      gl.uniform2i(blurProg.u.uDims, m, n);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      trail.reverse();

      const rows = Math.ceil(count / AGENT_SIDE);
      gl.viewport(0, 0, AGENT_SIDE, rows);
      gl.bindFramebuffer(gl.FRAMEBUFFER, agents[1 - cur].fbo);
      gl.useProgram(agentProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, agents[cur].tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, trail[0].tex);
      gl.uniform1i(agentProg.u.uAgents, 0);
      gl.uniform1i(agentProg.u.uTrail, 1);
      gl.uniform2f(agentProg.u.uDims, m, n);
      gl.uniform1ui(agentProg.u.uFrame, frame);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = 1 - cur;

      gl.viewport(0, 0, m, n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, trail[0].fbo);
      gl.useProgram(depositProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, agents[cur].tex);
      gl.uniform1i(depositProg.u.uAgents, 0);
      gl.uniform2f(depositProg.u.uDims, m, n);
      gl.drawArrays(gl.POINTS, 0, count);

      frame++;
    }

    function render() {
      const c = opts.colors();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(renderProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, trail[0].tex);
      gl.uniform1i(renderProg.u.uTrail, 0);
      gl.uniform1f(renderProg.u.uCellPx, CELL_PX * dpr);
      gl.uniform2f(renderProg.u.uViewPx, canvas.width, canvas.height);
      gl.uniform1f(renderProg.u.uFadePx, EDGE_FADE * dpr);
      gl.uniform3fv(renderProg.u.uBg, c.bg);
      gl.uniform3fv(renderProg.u.uSlime, c.fg);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function destroy() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }

    return { step, render, resize, destroy };
  }

  window.Physarum = { create };
})();
