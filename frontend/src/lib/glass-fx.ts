/**
 * "Glass strips — parallax" hover for SlicedImage, on one shared WebGL2
 * canvas (prototyped in lab/fx.html, card 14).
 *
 * On hover (desktop only) the canvas is moved over the hovered image and
 * draws the strips itself: each strip becomes a pane of glass that slides by
 * the brand offset, tilts a little, has its own shade and RGB split, bends
 * the picture near its borders and has lit edges. Each pane sits at its own
 * depth, so the picture inside slides with the cursor by a different amount
 * (parallax). It swells in, stays alive while the pointer is there, and on
 * leave settles back; at rest it is exactly the CSS whole picture, so the
 * canvas fades out, hides and the loop stops (no GPU work at rest).
 * One canvas for the whole page: browsers cap WebGL contexts at ~16, and
 * only one image is hovered at a time.
 *
 * The image must be CORS-readable (Strapi's default cors middleware allows
 * any origin). Anything that fails (no WebGL2, tainted image, lost context)
 * leaves the canvas hidden and the CSS transition visible.
 */

const IN = 600 // ms, rest → active
const OUT = 550 // ms, active → rest; ≥ the CSS transition (500ms) so the
// strips under the canvas have realigned when it hides
const SUSTAIN = 0.55 // effect strength while hovered…
const BURST = 0.45 // …plus this, peaking mid-transition
const FADE = 180 // ms, canvas cross-fade with the CSS at rest
const MOUSE_EASE = 160 // ms, cursor smoothing
const ZOOM = 1.3 // keep in sync with --zoom in SlicedImage.module.css
const MAX_SLICES = 8

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;      // canvas size in px
uniform vec2 uTexSize;  // image size in px
uniform float uN;       // strip count
uniform float uOff[${MAX_SLICES}]; // per-strip vertical offset, fraction of height
uniform float uK;       // slice amount: 1 = out of line, 0 = whole
uniform float uPhase;   // effect strength, 0 at rest
uniform float uTime;    // seconds
uniform float uZoom;
uniform float uDpr;
uniform vec2 uMouse;    // cursor, 0..1 over the image, y down
out vec4 outColor;

vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// Screen-space uv (0..1, y down) -> texture uv, object-fit: cover.
vec3 img(vec2 u) {
  u = clamp(u, 0.0, 1.0);
  float a = uRes.x / uRes.y, b = uTexSize.x / uTexSize.y;
  if (a > b) u.y = (u.y - 0.5) * (b / a) + 0.5;
  else u.x = (u.x - 0.5) * (a / b) + 0.5;
  return texture(uTex, u).rgb;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);
  vec2 A = vec2(uRes.x / uRes.y, 1.0);
  float N = uN;
  float fi = min(floor(p.x * N), N - 1.0);
  float s = p.x * N - fi;                  // 0..1 across the strip
  vec2 h = hash2(vec2(fi, 4.2));           // per-pane randomness
  vec2 home = vec2((fi + 0.5) / N, 0.5);

  // Pane: brand offset, small tilt, own depth for the parallax. Everything
  // scales with uK, so at rest this is the plain picture (= the CSS).
  float depth = 0.25 + h.y;
  vec2 q = p - (uMouse - 0.5) * vec2(0.09, 0.06) * depth * uK;
  float ang = (h.x - 0.5) * 0.07 * uK;
  q = home + (rot(ang) * ((q - home) * A)) / A - vec2(0.0, uOff[int(fi)] * uK);
  q = 0.5 + (q - 0.5) / mix(1.0, uZoom, uK);
  // Thick-glass refraction: the picture bends inward near the pane's borders.
  q.x -= sign(s - 0.5) * pow(smoothstep(0.6, 1.0, abs(s * 2.0 - 1.0)), 2.0) * 0.012 * uK;

  // RGB split per pane, drifting with the parallax.
  vec2 ca = vec2((h.x - 0.5) * 0.03 + 0.006, (h.y - 0.5) * 0.01) * uPhase
          + (uMouse - 0.5) * 0.012 * depth * uK;
  vec3 col = vec3(img(q + ca).r, img(q).g, img(q - ca).b);
  col *= 1.0 - 0.22 * uK * h.y;

  // Lit glass edges on the inner borders, with a pink / blue fringe.
  float px = min(s, 1.0 - s) * uRes.x / N;
  float inner = (s < 0.5 ? fi > 0.0 : fi < N - 1.0) ? 1.0 : 0.0;
  col += (1.0 - smoothstep(0.0, 2.5 * uDpr, px)) * inner * uK * 0.75 * vec3(0.96, 0.98, 1.0);
  col += (1.0 - smoothstep(0.0, 14.0 * uDpr, px)) * inner * uK * 0.12
       * (s < 0.5 ? vec3(1.0, 0.35, 0.6) : vec3(0.35, 0.6, 1.0));

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

export interface GlassTarget {
  slot: HTMLElement
  url: string
  offsets: number[] // fractions of height
}

const images = new Map<string, Promise<HTMLImageElement | null>>()

/** Load (once) a CORS-readable, decoded copy of the image. */
export function preloadGlass(url: string) {
  let p = images.get(url)
  if (!p) {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    p = img.decode().then(
      () => img,
      () => null,
    )
    images.set(url, p)
  }
  return p
}

/** Desktop pointer, motion allowed, WebGL2 available. */
export function glassSupported() {
  if (typeof window === 'undefined') return false
  if (!window.matchMedia('(hover: hover)').matches) return false
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  return getFx() !== null
}

let fx: Fx | null | undefined

function getFx() {
  if (fx === undefined) {
    try {
      fx = new Fx()
    } catch {
      fx = null
    }
  }
  return fx
}

/**
 * `active` = hovered: animate `target` to sliced + effect and keep the
 * effect alive; otherwise back to rest (whole, no effect), then hide.
 * A reversal mid-way continues from where it is.
 */
export function glassMouse(x: number, y: number) {
  fx?.setMouse(x, y)
}

export function playGlass(target: GlassTarget, active: boolean) {
  const f = getFx()
  if (!f) return
  void preloadGlass(target.url).then((img) => {
    if (img) f.play(target, img, active)
  })
}

class Fx {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  u: Record<string, WebGLUniformLocation | null> = {}
  tex: WebGLTexture
  texImg: HTMLImageElement | null = null
  target: GlassTarget | null = null
  goal = 0 // 1 = active (hovered)
  t = 0 // linear progress, 0 = rest (whole), 1 = active (sliced + effect)
  hideTimer = 0
  mouse = [0.5, 0.5]
  mouseGoal = [0.5, 0.5]
  start = performance.now()
  last = 0
  raf = 0
  lost = false

  constructor() {
    this.canvas = document.createElement('canvas')
    Object.assign(this.canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      display: 'none',
      opacity: '0',
      transition: `opacity ${FADE}ms ease`,
      pointerEvents: 'none',
    })
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
    })
    if (!gl) throw new Error('no webgl2')
    this.gl = gl

    const prog = gl.createProgram()
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(sh) ?? 'shader')
      gl.attachShader(prog, sh)
    }
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
    gl.useProgram(prog)

    for (const name of ['uTex', 'uRes', 'uTexSize', 'uN', 'uOff', 'uK', 'uPhase', 'uTime', 'uZoom', 'uDpr', 'uMouse'])
      this.u[name] = gl.getUniformLocation(prog, name)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    // Mipmaps: large photos drawn small would alias (shimmer) otherwise and
    // look crisper/noisier than the browser's own <img> downscaling.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1i(this.u.uTex, 0)
    gl.uniform1f(this.u.uZoom, ZOOM)

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.lost = true
      this.stop()
    })
  }

  play(target: GlassTarget, img: HTMLImageElement, active: boolean) {
    if (this.lost) return
    const gl = this.gl
    if (this.target?.slot !== target.slot) {
      if (!active) return // leaving an image the canvas isn't on: CSS handles it
      this.target = target
      this.t = 0
      this.mouse = [...this.mouseGoal]
      target.slot.appendChild(this.canvas)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = target.slot.getBoundingClientRect()
      this.canvas.width = Math.max(1, Math.round(rect.width * dpr))
      this.canvas.height = Math.max(1, Math.round(rect.height * dpr))
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.uniform2f(this.u.uRes, this.canvas.width, this.canvas.height)
      gl.uniform1f(this.u.uDpr, dpr)
      const offs = new Float32Array(8)
      target.offsets.slice(0, 8).forEach((o, k) => (offs[k] = o))
      gl.uniform1fv(this.u.uOff, offs)
      gl.uniform1f(this.u.uN, Math.min(target.offsets.length, 8))
    }
    if (this.texImg !== img) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      } catch {
        return // tainted (no CORS): keep the CSS transition
      }
      this.texImg = img
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.uniform2f(this.u.uTexSize, img.naturalWidth, img.naturalHeight)
    }
    this.goal = active ? 1 : 0
    if (active) this.show()
    if (!this.raf) {
      this.last = performance.now()
      this.frame(this.last)
      this.raf = requestAnimationFrame(this.tick)
    }
  }

  setMouse(x: number, y: number) {
    this.mouseGoal = [x, y]
    if (this.t === 0) this.mouse = [x, y] // entering: start where the cursor is
  }

  tick = (now: number) => {
    const dt = now - this.last
    this.last = now
    const ease = 1 - Math.exp(-dt / MOUSE_EASE)
    this.mouse[0] += (this.mouseGoal[0] - this.mouse[0]) * ease
    this.mouse[1] += (this.mouseGoal[1] - this.mouse[1]) * ease
    this.t =
      this.goal > this.t
        ? Math.min(1, this.t + dt / IN)
        : Math.max(this.goal, this.t - dt / OUT)
    this.frame(now)
    // Active: keep animating (the effect lives while hovered). Back at rest:
    // the frame is the CSS whole picture, so fade the canvas out and stop.
    if (this.goal === 0 && this.t === 0) this.stop()
    else this.raf = requestAnimationFrame(this.tick)
  }

  frame(now: number) {
    const gl = this.gl
    // Functions of t only, flat at both ends: a reversal doesn't jump and
    // rest/active are reached smoothly.
    const t = this.t
    const k = t * t * (3 - 2 * t)
    const burst = Math.sin(Math.PI * t) ** 2
    gl.uniform1f(this.u.uK, k)
    gl.uniform1f(this.u.uPhase, SUSTAIN * k + BURST * burst)
    gl.uniform1f(this.u.uTime, (now - this.start) / 1000)
    gl.uniform2f(this.u.uMouse, this.mouse[0], this.mouse[1])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  show() {
    clearTimeout(this.hideTimer)
    this.canvas.style.display = 'block'
    this.canvas.style.opacity = '1'
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.canvas.style.opacity = '0'
    clearTimeout(this.hideTimer)
    this.hideTimer = window.setTimeout(() => (this.canvas.style.display = 'none'), FADE)
  }
}
