// Homepage hero: a synthetic NIRCam-like field that a grism spreads into spectra.
// Nothing here is real data. The page works without this script; the field is then simply dark.
(() => {
  const host = document.querySelector("[data-field]");
  if (!host) return;
  const canvas = host.querySelector("canvas"),
    ctx = canvas.getContext("2d"),
    button = host.querySelector("[data-field-toggle]"),
    word = document.querySelector("[data-disperse]"),
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const PIXEL = 4, // CSS pixels per detector pixel
    GROUND = [7, 11, 22],
    RED = [1, 0.3, 0.15],
    TINTS = [
      [0.6, 0.77, 1],
      [0.95, 0.93, 0.88],
      [1, 0.82, 0.62],
    ],
    // Little red dots, as fractions of the field; kept clear of the headline.
    DOTS = [
      [0.72, 0.42],
      [0.87, 0.66],
      [0.56, 0.24],
      [0.94, 0.3],
      [0.38, 0.33],
      [0.13, 0.27],
      [0.79, 0.84],
    ];

  let width, height, reach, noise, sources, image, light;

  // Seeded, so every visit shows the same field.
  const seeded = (a) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function stamp(radius, profile) {
    const size = 2 * radius + 1,
      data = new Float32Array(size * size);
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) data[(y + radius) * size + x + radius] = profile(x, y);
    return { radius, size, data };
  }
  const point = (x, y) => Math.exp(-(x * x + y * y) / 2.1) + 0.035 * Math.exp(-Math.hypot(x, y) / 2.4);
  // JWST spikes: three strong pairs from the mirror edges and a faint horizontal pair from a strut.
  const spikes = [
    [90, 1],
    [30, 1],
    [150, 1],
    [0, 0.4],
  ].map(([angle, strength]) => [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180), strength]);
  const star = (x, y) => {
    let v = 2.4 * Math.exp(-(x * x + y * y) / 3.4);
    for (const [cx, cy, strength] of spikes) {
      const along = Math.abs(x * cx + y * cy),
        across = x * cy - y * cx;
      v += 0.75 * strength * Math.exp(-along / 5.5) * Math.exp((-across * across) / 0.5);
    }
    return v;
  };

  function build() {
    const box = host.getBoundingClientRect();
    width = Math.max(40, Math.ceil(box.width / PIXEL));
    height = Math.max(40, Math.ceil(box.height / PIXEL));
    reach = Math.min(74, Math.round(width * 0.3)); // trace length at full dispersion
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * PIXEL}px`;
    canvas.style.height = `${height * PIXEL}px`;
    image = ctx.createImageData(width, height);
    light = new Float32Array(width * height * 3);

    const random = seeded(2024),
      normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    noise = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      const row = 0.011 * normal(); // 1/f noise shows as faint horizontal banding
      for (let x = 0; x < width; x++) noise[y * width + x] = row + 0.021 * normal();
    }

    sources = [];
    const add = (x, y, tint, flux, sprite, slope, line) => sources.push({ x: Math.round(x), y: Math.round(y), tint, flux, sprite, slope, line });
    const count = Math.round((width * height) / 380);
    for (let i = 0; i < count; i++) {
      const u = random(),
        v = random(),
        scale = 0.55 + 1.5 * random() ** 3,
        axis = 0.35 + 0.65 * random(),
        turn = Math.PI * random(),
        tint = TINTS[Math.floor(3 * random())],
        lined = random() < 0.45,
        where = 0.12 + 0.76 * random(),
        flux = Math.min(1.3, 0.1 * (0.02 + random()) ** -0.62);
      const behindText = u < 0.64 && v > 0.42;
      const profile = (x, y) => {
        const a = x * Math.cos(turn) + y * Math.sin(turn),
          b = (-x * Math.sin(turn) + y * Math.cos(turn)) / axis;
        return Math.exp(-Math.hypot(a, b) / scale);
      };
      add(
        u * width,
        v * height,
        tint,
        flux * (behindText ? 0.35 : 1),
        stamp(Math.ceil(3.4 * scale) + 1, profile),
        0.3 * (random() - 0.5),
        lined && [where, 0.009, 9]
      );
    }
    add(0.47 * width, 0.27 * height, TINTS[0], 0.9, stamp(17, star), -0.5, null);
    add(0.965 * width, 0.86 * height, TINTS[2], 0.6, stamp(17, star), 0.2, null);
    // Red continuum with one broad line.
    DOTS.forEach(([u, v], i) => add(u * width, v * height, RED, 1.55, stamp(5, point), 1.5, [0.3 + 0.07 * ((i * 3) % 7), 0.03, 6]));
  }

  // spread = 0 is the direct image; spread = 1 is the full trace. Flux is shared along the trace.
  function draw(spread) {
    light.fill(0);
    const steps = Math.max(1, Math.round(spread * reach)),
      weights = new Float32Array(steps),
      gain = 1 + 8.5 * spread; // display stretch, so faint traces stay visible
    for (const { x, y, tint, flux, sprite, slope, line } of sources) {
      let total = 0;
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        let w = 1 + slope * (t - 0.5);
        if (line) w += line[2] * Math.exp(-((t - line[0]) ** 2) / (2 * Math.max(line[1], 0.5 / steps) ** 2));
        total += weights[k] = w;
      }
      const { radius, size, data } = sprite,
        start = x - radius - Math.round(0.35 * steps),
        scale = (flux * gain) / total;
      for (let j = 0; j < size; j++) {
        const row = y - radius + j;
        if (row < 0 || row >= height) continue;
        for (let i = 0; i < size; i++) {
          const value = data[j * size + i] * scale;
          if (value < 1e-4) continue;
          for (let k = 0; k < steps; k++) {
            const column = start + i + k;
            if (column < 0 || column >= width) continue;
            const at = 3 * (row * width + column),
              v = value * weights[k];
            light[at] += v * tint[0];
            light[at + 1] += v * tint[1];
            light[at + 2] += v * tint[2];
          }
        }
      }
    }
    const out = image.data;
    for (let p = 0, at = 0, to = 0; p < noise.length; p++, at += 3, to += 4) {
      for (let c = 0; c < 3; c++) out[to + c] = GROUND[c] + 245 * (1 - Math.exp(-1.7 * light[at + c])) + 255 * noise[p];
      out[to + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }

  // The last words of the headline stretch with the field: narrow at one end, wide at the other.
  let letters = [];
  if (word) {
    const text = word.textContent;
    const spoken = document.createElement("span"),
      shown = document.createElement("span");
    spoken.className = "sr-only";
    spoken.textContent = text;
    shown.setAttribute("aria-hidden", "true");
    letters = [...text].map((character) => {
      const span = document.createElement("span");
      span.textContent = character;
      shown.append(span);
      return span;
    });
    word.replaceChildren(spoken, shown);
  }
  const stretch = (spread) =>
    letters.forEach((letter, i) => {
      const end = 62 + (63 * i) / Math.max(1, letters.length - 1);
      letter.style.fontStretch = `${(94 + (end - 94) * spread).toFixed(1)}%`;
    });

  let shown = reduced.matches ? 0 : 1, // opens dispersed, then the light gathers into sources
    held = false,
    pace = 0.5,
    frame = 0,
    last = 0;
  const scrolled = () => (reduced.matches ? 0 : Math.min(1, Math.max(0, window.scrollY / (0.75 * host.offsetHeight))));
  const goal = () => (held ? 1 : scrolled());
  const render = () => {
    draw(shown);
    stretch(shown);
  };
  function step(now) {
    const delta = Math.min(0.05, (now - last) / 1000 || 0.016),
      target = goal();
    last = now;
    shown += (target - shown) * (1 - Math.exp(-delta / pace));
    if (Math.abs(target - shown) < 0.004) {
      shown = target;
      pace = 0.16;
      frame = 0;
    } else frame = requestAnimationFrame(step);
    render();
  }
  function wake() {
    if (reduced.matches) {
      shown = goal();
      render();
    } else if (!frame && Math.abs(goal() - shown) > 0.001) {
      last = 0;
      frame = requestAnimationFrame(step);
    }
  }

  build();
  render();
  wake();
  button.hidden = false;
  button.addEventListener("click", () => {
    held = !held;
    pace = 0.4;
    button.textContent = held ? "Back to the image" : "Look through the grism";
    wake();
  });
  window.addEventListener("scroll", () => window.scrollY < 1.2 * host.offsetHeight && wake(), { passive: true });
  reduced.addEventListener("change", wake);
  let size = `${host.offsetWidth}x${host.offsetHeight}`;
  new ResizeObserver(() => {
    const next = `${host.offsetWidth}x${host.offsetHeight}`;
    if (next === size) return;
    size = next;
    build();
    render();
  }).observe(host);
})();
