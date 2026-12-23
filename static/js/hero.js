// Homepage hero with two modes, picked from the floating dropdown:
//   logograms: a prerendered loop until the first press, then the live
//              sim, started on the logogram the video was showing.
//   physarum:  the GPU slime mold.
// Live sims freeze after IDLE_MS without pointer activity. Picking a mode
// counts as asking for interactivity, so it starts live straight away.
(function () {
  "use strict";

  const IDLE_MS = 20000;
  const WARM_TICKS = 40;
  const STILL_STEPS = 400;

  const video = document.getElementById("hero-video");
  const picker = document.getElementById("hero-mode");
  const crop = +video.dataset.crop;
  const ext = video.canPlayType('video/webm; codecs="vp9"') ? "webm" : "mp4";
  const stillOnly = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live = !!window.Logograms && Logograms.supported();
  let canvas = document.getElementById("hero-canvas");

  // Ring sits right of the info card on desktop, in the upper area on mobile.
  // cfrac is measured from the bottom-left; R is the ring radius in CSS px.
  function geometry() {
    const w = window.innerWidth, h = window.innerHeight;
    const wide = w >= 1000;
    return {
      w, h,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      cfrac: wide ? [0.625, 0.5] : [0.5, 0.72],
      R: wide ? Math.min(0.3 * h, 0.2 * w) : Math.min(0.2 * h, 0.36 * w),
    };
  }

  function layout() {
    const g = geometry();
    const scale = Math.max(Logograms.BASE_SCALE, g.R / Logograms.MAX_R, Math.sqrt((g.w * g.h) / Logograms.MAX_CELLS));
    const sw = Math.ceil(g.w / scale), sh = Math.ceil(g.h / scale);
    return {
      canvasW: Math.round(g.w * g.dpr),
      canvasH: Math.round(g.h * g.dpr),
      res: [sw, sh],
      center: [g.cfrac[0] * sw, g.cfrac[1] * sh],
      R: g.R / scale,
      view: [0, 0, sw, sh],
      edge: 100 * g.dpr,
    };
  }

  let theme;
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const rgb = (name) => {
      const n = parseInt(cs.getPropertyValue(name).trim().replace("#", ""), 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    };
    theme = { bg: rgb("--bg"), fg: rgb("--slime"), dither: true };
  }

  // Calls frame(dt) every animation frame until IDLE_MS after the last wake().
  function animator(frame) {
    let raf = 0, last = 0, idleAt = 0;
    const loop = (now) => {
      if (now > idleAt) { raf = 0; return; }
      frame(Math.min((now - last) / 1000, 1 / 20));
      last = now;
      raf = requestAnimationFrame(loop);
    };
    return {
      wake() {
        idleAt = performance.now() + IDLE_MS;
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
      },
      stop() {
        cancelAnimationFrame(raf);
        raf = 0;
      },
    };
  }

  // ------------------------------------------------------------ video
  function placeVideo() {
    const g = geometry(), size = crop * g.R;
    Object.assign(video.style, {
      width: `${size}px`,
      height: `${size}px`,
      left: `${g.cfrac[0] * g.w - size / 2}px`,
      top: `${(1 - g.cfrac[1]) * g.h - size / 2}px`,
    });
  }

  function loadVideo() {
    const name = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    video.poster = `/hero/logograms-${name}.jpg`;
    if (stillOnly) return;
    const t = video.currentTime;
    video.src = `/hero/logograms-${name}.${ext}`;
    video.addEventListener("loadedmetadata", () => { video.currentTime = t; }, { once: true });
    video.play().catch(() => {});
  }

  function unloadVideo() {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }

  // ------------------------------------------------------------ logograms
  let anchorData = null;
  function fetchAnchors() {
    anchorData ??= fetch("/hero/logograms.json").then((r) => r.json());
    return anchorData;
  }

  // Anchors are in ring radii relative to the ring's centre, sampled every
  // `anchorEvery` frames of the loop.
  function anchorsAt(data, seconds) {
    const frame = Math.round(seconds * data.fps) % data.frames;
    const i = Math.min(data.anchors.length - 1, Math.round((frame + data.anchorOffset) / data.anchorEvery));
    return data.anchors[i];
  }

  function startLogograms(consented) {
    const c = canvas;
    let sim = null, anim = null, starting = null, pending = null, stopped = false;

    function startSim(anchors) {
      sim = Logograms.create(c, {
        layout,
        colors: () => theme,
        initialStroke: anchors && ((lay) => anchors.map(([x, y]) => [lay.center[0] + x * lay.R, lay.center[1] + y * lay.R])),
      });
      if (anchors) for (let i = 0; i < WARM_TICKS; i++) sim.tick(1 / 60);
      sim.display();
      anim = animator((dt) => { sim.tick(dt); sim.display(); });
      anim.wake();
    }

    async function handoff() {
      const data = await fetchAnchors();
      if (stopped) return;
      startSim(anchorsAt(data, video.currentTime));
      video.classList.add("is-hidden");
      video.addEventListener("transitionend", unloadVideo, { once: true });
    }

    if (consented && live) {
      startSim(null);
    } else {
      video.hidden = false;
      video.classList.remove("is-hidden");
      placeVideo();
      loadVideo();
    }

    if (live) {
      c.addEventListener("pointerenter", fetchAnchors, { once: true });
      c.addEventListener("pointerdown", async (e) => {
        c.setPointerCapture(e.pointerId);
        if (sim) return sim.pointerDown(e);
        pending = e;
        try {
          await (starting ??= handoff());
        } catch (err) {
          console.error(err);
          return;
        }
        if (pending && sim) sim.pointerDown(pending);
      });
      c.addEventListener("pointermove", (e) => {
        if (sim) sim.pointerMove(e);
        else if (pending) pending = e;
      });
      const up = () => {
        if (sim) sim.pointerUp();
        pending = null;
      };
      c.addEventListener("pointerup", up);
      c.addEventListener("pointercancel", up);
    }

    return {
      wake: () => anim?.wake(),
      redraw: () => (sim ? sim.display() : loadVideo()),
      resize() {
        placeVideo();
        if (sim) {
          sim.build();
          anim.wake();
        }
      },
      stop() {
        stopped = true;
        anim?.stop();
        sim?.destroy();
        video.hidden = true;
        unloadVideo();
      },
    };
  }

  // ------------------------------------------------------------ physarum
  function startPhysarum(consented) {
    const slime = Physarum.create(canvas, { colors: () => theme });
    const anim = animator(() => { slime.step(); slime.render(); });
    let still = stillOnly && !consented;
    if (still) {
      for (let i = 0; i < STILL_STEPS; i++) slime.step();
      slime.render();
    } else {
      anim.wake();
    }
    return {
      wake(explicit) {
        if (still && !explicit) return;
        still = false;
        anim.wake();
      },
      redraw: () => slime.render(),
      resize() {
        slime.resize();
        slime.render();
        if (!still) anim.wake();
      },
      stop() {
        anim.stop();
        slime.destroy();
      },
    };
  }

  // ------------------------------------------------------------ modes
  const modes = { logograms: startLogograms, physarum: startPhysarum };
  let current = null;

  function run(name, consented) {
    if (current) {
      current.stop();
      const fresh = canvas.cloneNode(false);
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    try {
      current = modes[name](consented);
    } catch (err) {
      console.error(err);
      if (name !== "logograms") run("logograms", false);
    }
  }

  readTheme();

  if (live) {
    const saved = localStorage.getItem("hero");
    picker.value = saved in modes ? saved : "logograms";
    picker.addEventListener("change", () => {
      localStorage.setItem("hero", picker.value);
      run(picker.value, true);
    });
    run(picker.value, false);
  } else {
    picker.closest(".hero-mode").remove();
    document.querySelector(".click-and-drag")?.remove();
    run("logograms", false);
  }

  document.addEventListener("pointermove", () => current?.wake(false));
  document.addEventListener("pointerdown", (e) => current?.wake(e.target === canvas));

  new MutationObserver(() => {
    readTheme();
    current?.redraw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // Mobile URL bars resize the viewport on scroll; only rebuild on real changes.
  let lastW = window.innerWidth, lastH = window.innerHeight, resizeTimer = 0;
  window.addEventListener("resize", () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (w === lastW && Math.abs(h - lastH) < 150) return;
    lastW = w; lastH = h;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => current?.resize(), 150);
  });
})();
