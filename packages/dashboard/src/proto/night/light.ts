/**
 * The light, drawn in one fragment shader. Everything is in CSS pixels, measured
 * from the centre of the glass: `u` along the incoming beam, `v` across it. On a
 * phone the beam comes from above, so the two axes swap.
 */
export const MAX_BEAMS = 24;

export type Beam = {
  /** Where the light lands, across the beam's axis. */
  v: number;
  /** Linear colour, already multiplied by how bright this beam is. */
  rgb: [number, number, number];
  /** Share of the light, 0 to 1. Sets the width. */
  share: number;
  /** Half the size of what it lands on. */
  reach: number;
  /** How far across the light bends on its way (a failed service's share). */
  bend: number;
  /** Where along the way it dies out, 0 to 1. At 3 it arrives whole. */
  dies: number;
  /** How much of a passing email it carries. */
  carries: number;
};

export type Frame = {
  width: number;
  height: number;
  glass: { x: number; y: number };
  half: { along: number; across: number };
  vertical: boolean;
  /** Distance from the glass to the logos. */
  distance: number;
  time: number;
  /** Position of the email in flight, along `u`. */
  email: number;
  /** 0 to 1, how recently an email landed. */
  landed: number;
  beams: Beam[];
};

/** Half the width of the incoming beam. The outgoing ones share it out. */
const SOURCE = 9;
const REFRACTION = 1.5;

/**
 * Where a ray has to leave the glass to reach `v`: the angle grows at the far
 * face by Snell's law, so the exit point is found by halving the interval.
 */
export function exitPoint(v: number, along: number, distance: number): number {
  let near = 0;
  let far = Math.abs(v);
  for (let i = 0; i < 24; i++) {
    const y = (near + far) / 2;
    const inside = REFRACTION * Math.sin(Math.atan(y / (2 * along)));
    const outside = Math.sin(
      Math.atan((Math.abs(v) - y) / Math.max(1, distance - along)),
    );
    if (inside > outside) far = y;
    else near = y;
  }
  return Math.sign(v) * near;
}

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const FRAGMENT = `precision highp float;
uniform vec2 size, glass, body;
uniform float scale, vertical, dist, time, email, landed;
uniform int count;
uniform vec4 path[${MAX_BEAMS}], light[${MAX_BEAMS}], end[${MAX_BEAMS}];
const vec3 WHITE = vec3(1., .955, .885);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// A beam seen from the side: brightest in the middle, soft where it ends.
float band(float x, float h, float soft) {
  float r = x / (h + soft * .5);
  return smoothstep(h + soft, h - min(soft, h), abs(x)) * (.6 * exp(-1.3 * r * r) + .7 * exp(-9. * r * r));
}
float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}

void main() {
  vec2 px = gl_FragCoord.xy / scale;
  px.y = size.y - px.y;
  vec2 d = px - glass;
  if (vertical > .5) d = d.yx;
  float u = d.x, v = d.y;
  float sd = box(d, body, 6.);
  bool inside = sd < 0.;

  // Air is never perfectly even. This is what makes a beam visible at all.
  float air = .8 + .4 * noise(vec2(u - time * 9., v * 1.6 + time * 4.) / 70.)
            * (.6 + .8 * noise(vec2(u - time * 14., v * 2. - time * 5.) / 23.));
  float passing = exp(-pow((u - email) / 74., 2.));

  vec3 c = vec3(0.);
  // Polished glass scatters little, so the beam is cleaner inside it.
  float gate = 1. - smoothstep(-body.x, body.x, u);
  float core = band(v, ${SOURCE}., 1.8) * (2.3 + 3.2 * passing) * mix(air, 1., .4);
  float halo = (.12 * exp(-abs(v) / 17.) + .011 * exp(-abs(v) / 90.)) * (1. + 1.6 * passing);
  c += WHITE * (core * gate + halo * mix(1., .0, smoothstep(-90., 60., u)));
  if (u > -body.x) {
    float t = max(0., (u - body.x) / (dist - body.x));
    float grow = inside || u < body.x ? smoothstep(-body.x, body.x, u) : 1.;
    // Beams run on under the logo, to fill its rounded corners.
    float tuck = vertical > .5 ? 2. : 8.;
    for (int i = 0; i < ${MAX_BEAMS}; i++) {
      if (i >= count) break;
      vec4 p = path[i], l = light[i], e = end[i];
      float mid = u < body.x
        ? p.x * (u + body.x) / (2. * body.x)
        : p.x + p.y * (u - body.x) + l.w * smoothstep(.22, 1., t);
      float h = mix(p.z, p.w, t);
      float slope = p.y + (u > body.x ? l.w * 1.3 / dist * smoothstep(.22, .5, t) : 0.);
      float x = (v - mid) / sqrt(1. + slope * slope);
      // The same light over a wider beam is dimmer.
      float spread = pow((p.z + 5.) / (h + 5.), .42);
      float alive = 1. - smoothstep(e.x * .45, e.x, t);
      float stop = smoothstep(dist + tuck + 1., dist + tuck - 1., u);
      float mail = 1. + 2.2 * passing * e.y;
      float core = band(x, h, 1. + t * 5. + h * .22) * spread * air * stop * 2.5;
      float halo = (.13 * exp(-abs(x) / (h * .8 + 9.)) + .016 * exp(-abs(x) / (h + 60.)))
                 * smoothstep(-body.x, body.x + 90., u)
                 * (u > dist ? exp(-(u - dist) / 60.) : 1.);
      c += l.rgb * (core + halo) * mail * alive * grow;
      // Where it lands, it spills.
      vec2 hit = vec2(u - dist - e.z, v - p.x - p.y * (dist - body.x) - l.w);
      float r = e.z * 1.9;
      c += l.rgb * step(1., e.x) * (.2 + .5 * landed * e.y) * exp(-dot(hit, hit) / (r * r));
    }
  }

  // The glass: clear, so only its edges and what passes through give it away.
  float mask = smoothstep(.6, -.6, sd);
  float across = clamp(v / body.y, -1.05, 1.05);
  vec3 edge = WHITE * (exp(-abs(v) / 26.) * .95 + .16 * exp(-abs(v) / 90.)) * (1. - smoothstep(-body.x, body.x, u));
  vec3 out_ = vec3(0.);
  vec3 all = vec3(0.);
  for (int i = 0; i < ${MAX_BEAMS}; i++) {
    if (i >= count) break;
    float a = abs(v - path[i].x);
    all += light[i].rgb;
    out_ += light[i].rgb * (exp(-a / 22.) * .8 + .16 * exp(-a / 80.));
  }
  edge += out_ * smoothstep(-body.x, body.x, u);
  // Light caught in the slab runs along it and leaves at the ends.
  vec3 caught = (WHITE * .5 + all * .28) * (.02 + .3 * pow(abs(across), 9.) + .05 * exp(-abs(v) / 60.));
  float rim = exp(-abs(sd) / .7);
  // Ground edges: a soft inner glow that follows the outline, not a second line.
  float ground = exp(min(sd, 0.) / 3.2);
  float side = u / body.x;
  float sheen = exp(-pow((side + .46) * 3.4, 2.)) + .35 * exp(-pow((side - .62) * 6., 2.));
  c += mask * (vec3(.0062, .0066, .0074) * (.7 + 1.5 * sheen) + caught * (.12 + .3 * sheen) + edge * .07);
  c += rim * (vec3(.022, .023, .026) + edge * 1.5 + caught * 1.7) + mask * ground * (vec3(.006) + edge * .4 + caught * .5);

  // A room, not a void: warm black, a little lighter around the light.
  vec2 far = d / vec2(size.x, size.y);
  c += vec3(.0034, .0031, .0030) + vec3(.0046, .0041, .0037) * exp(-dot(far, far) * 5.);

  // Film-like shoulder: bright light goes pale before it clips.
  float peak = max(c.r, max(c.g, c.b));
  c += max(0., peak - .75) * .22;
  c = 1. - exp(-c * 1.18);
  c = mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  // Half a step of noise, or slow gradients would show bands.
  float n = hash(gl_FragCoord.xy + fract(time) * 61.) + hash(gl_FragCoord.yx + 17.) - 1.;
  gl_FragColor = vec4(c + n / 255., 1.);
}`;

export type Light = { draw: (frame: Frame) => void };

/** Null where the browser has no WebGL: the page still works, just unlit. */
export function createLight(canvas: HTMLCanvasElement): Light | null {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
  });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const corner = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const where = {
    size: at("size"),
    glass: at("glass"),
    body: at("body"),
    scale: at("scale"),
    vertical: at("vertical"),
    dist: at("dist"),
    time: at("time"),
    email: at("email"),
    landed: at("landed"),
    count: at("count"),
    path: at("path"),
    light: at("light"),
    end: at("end"),
  };
  const path = new Float32Array(MAX_BEAMS * 4);
  const light = new Float32Array(MAX_BEAMS * 4);
  const end = new Float32Array(MAX_BEAMS * 4);
  // Sharpness follows what the machine can draw in time.
  // ponytail: a 30Hz screen also counts as slow and gets a softer picture; time
  // the GPU itself if that matters.
  let quality = 1;
  let slow = 0;
  let before = 0;

  return {
    draw(frame) {
      const now = performance.now();
      const took = now - before;
      before = now;
      if (took < 200) slow = took > 21 ? slow + 1 : Math.max(0, slow - 0.25);
      if (slow > 20 && quality > 0.4) {
        quality *= 0.75;
        slow = 0;
      }
      const scale = Math.min(devicePixelRatio, 2) * quality;
      const width = Math.round(frame.width * scale);
      const height = Math.round(frame.height * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      const beams = frame.beams.slice(0, MAX_BEAMS);
      const { along, across } = frame.half;
      beams.forEach((beam, i) => {
        const straight = beam.v - beam.bend;
        const exit = exitPoint(straight, along, frame.distance);
        // A slanted beam covers more of what it hits, so it is kept narrower.
        const lean = Math.cos(Math.atan(beam.v / frame.distance));
        path.set(
          [
            exit,
            (straight - exit) / (frame.distance - along),
            Math.max(0.6, SOURCE * beam.share),
            Math.min(beam.reach * 0.74, 2 + 74 * beam.share) * lean,
          ],
          i * 4,
        );
        light.set([...beam.rgb, beam.bend], i * 4);
        end.set([beam.dies, beam.carries, beam.reach, 0], i * 4);
      });
      gl.uniform2f(where.size, frame.width, frame.height);
      gl.uniform2f(where.glass, frame.glass.x, frame.glass.y);
      gl.uniform2f(where.body, along, across);
      gl.uniform1f(where.scale, scale);
      gl.uniform1f(where.vertical, frame.vertical ? 1 : 0);
      gl.uniform1f(where.dist, frame.distance);
      gl.uniform1f(where.time, frame.time);
      gl.uniform1f(where.email, frame.email);
      gl.uniform1f(where.landed, frame.landed);
      gl.uniform1i(where.count, beams.length);
      gl.uniform4fv(where.path, path);
      gl.uniform4fv(where.light, light);
      gl.uniform4fv(where.end, end);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** A brand colour as light: full strength in its hue, and white when it has none. */
export function lightOf(hex: string): [number, number, number] {
  const rgb = [1, 3, 5].map((at) => {
    const s = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const top = Math.max(...rgb);
  const low = Math.min(...rgb);
  if (top < 0.03 || (top - low) / top < 0.25) return [1, 0.955, 0.885];
  const full = rgb.map((c) => c / top) as [number, number, number];
  // Blue and red look darker than yellow at the same strength.
  const seen = 0.2126 * full[0] + 0.7152 * full[1] + 0.0722 * full[2];
  const lift = Math.min(1.7, (0.6 / seen) ** 0.4);
  return full.map((c) => c * lift + 0.012) as [number, number, number];
}
