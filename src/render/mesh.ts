import { Buffer, BufferUsage, Geometry, Mesh, Shader, GlProgram, UniformGroup } from 'pixi.js';

export const VERT_ES = '#version 300 es\nprecision highp float;\n';
export const FRAG_ES = '#version 300 es\nprecision highp float;\nout vec4 finalColor;\n';
const VERT_HEAD = `
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
vec4 place(vec2 p){ return vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(p,1.0)).xy,0.0,1.0); }
`;

/** One dynamic draw call: a growable interleaved vertex buffer of quads with a custom shader. */
export class Batch {
  readonly data: Float32Array;
  readonly mesh: Mesh<Geometry, Shader>;
  readonly uniforms: UniformGroup;
  private readonly vbo: Buffer;
  private readonly ibo: Buffer;
  private readonly index: Uint32Array;
  verts = 0;
  indices = 0;

  constructor(readonly stride: number, maxVerts: number, attrs: Record<string, [number, number]>, vertex: string, fragment: string, extra: Record<string, { value: number; type: 'f32' }> = {}) {
    this.data = new Float32Array(maxVerts * stride);
    this.index = new Uint32Array(maxVerts * 3);
    this.vbo = new Buffer({ data: this.data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.ibo = new Buffer({ data: this.index, usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
    const attributes = Object.fromEntries(
      Object.entries(attrs).map(([k, [size, offset]]) => [k, {
        buffer: this.vbo, stride: stride * 4, offset: offset * 4,
        format: (size === 1 ? 'float32' : `float32x${size}`) as 'float32x2',
      }]),
    );
    this.uniforms = new UniformGroup({ uTime: { value: 0, type: 'f32' }, uPx: { value: 0.3, type: 'f32' }, ...extra });
    const geometry = new Geometry({ attributes, indexBuffer: this.ibo, topology: 'triangle-list' });
    const shader = new Shader({ glProgram: GlProgram.from({ vertex: VERT_ES + VERT_HEAD + vertex, fragment: FRAG_ES + fragment }), resources: { u: this.uniforms } });
    this.mesh = new Mesh({ geometry, shader });
    this.mesh.cullable = false;
  }

  begin(): void {
    this.verts = 0;
    this.indices = 0;
  }
  room(n: number): boolean {
    return (this.verts + n) * this.stride <= this.data.length;
  }
  quadIndex(a: number, b: number, c: number, d: number): void {
    const x = this.index;
    let i = this.indices;
    x[i++] = a; x[i++] = b; x[i++] = c;
    x[i++] = b; x[i++] = d; x[i++] = c;
    this.indices = i;
  }
  end(): void {
    // unused triangles collapse to a point
    this.index.fill(0, this.indices, Math.max(this.indices, this.lastIndices));
    this.lastIndices = this.indices;
    this.vbo.update();
    this.ibo.update();
    this.mesh.visible = this.indices > 0;
  }
  private lastIndices = 0;
}

/** Vessels as soft tubes with a shaded core; aFx.w = 1 makes the colour flat, for outlines and casings. */
export const ribbonBatch = (maxVerts: number): Batch =>
  new Batch(13, maxVerts, { aPosition: [2, 0], aSide: [2, 2], aCol: [4, 4], aFx: [4, 8], aCap: [1, 12] }, `
in vec2 aSide; in vec4 aCol; in vec4 aFx; in float aCap;
out vec2 vSide; out vec4 vCol; out vec4 vFx; out float vCap;
void main(){ gl_Position = place(aPosition); vSide=aSide; vCol=aCol; vFx=aFx; vCap=aCap; }`, `
in vec2 vSide; in vec4 vCol; in vec4 vFx; in float vCap;
uniform float uTime; uniform float uPx;
void main(){
  // vSide.x: signed distance from the axis in cm, vSide.y: distance along in cm
  // vFx: radius, glow, casing, flat
  float r = vFx.x; float d = length(vec2(vSide.x, vCap)); float aa = uPx;
  float core = 1.0 - smoothstep(r-aa, r+aa, d);
  float q = clamp(d/r,0.0,1.0);
  float shade = mix(0.42 + 0.58*sqrt(1.0-q*q*0.92), 1.0, vFx.w);
  float cas = (1.0 - smoothstep(r+vFx.z-aa, r+vFx.z+aa, d))*step(0.01,vFx.z);
  float out_ = max(0.0, d-r);
  float glow = exp(-out_*1.25)*vFx.y*(1.0-core);
  float a = core*vCol.a;
  float dark = max(a, cas*0.82*min(1.0,vCol.a*1.4));
  vec3 rgb = vCol.rgb*shade*a + vec3(0.02,0.03,0.06)*(dark-a) + vCol.rgb*glow*vCol.a;
  finalColor = vec4(rgb, dark);
}`);

/** Round things: particles, ports, junctions, rings and sparks. aK.x selects the shape. */
export const glyphBatch = (maxVerts: number): Batch =>
  new Batch(12, maxVerts, { aPosition: [2, 0], aUV: [2, 2], aCol: [4, 4], aK: [4, 8] }, `
in vec2 aUV; in vec4 aCol; in vec4 aK;
out vec2 vUV; out vec4 vCol; out vec4 vK;
void main(){ gl_Position = place(aPosition); vUV=aUV; vCol=aCol; vK=aK; }`, `
in vec2 vUV; in vec4 vCol; in vec4 vK;
uniform float uTime; uniform float uPx;
const float PI = 3.14159265;
void main(){
  float r = length(vUV); float k = vK.x; float a = 0.0; float lit = 0.0; float aa = vK.y;
  if (k < 0.5) {            // blood cell: bright centre, soft halo, pure light
    lit = exp(-r*r*7.0) + 0.55*exp(-r*r*30.0);
    finalColor = vec4(vCol.rgb*lit*vCol.a, lit*vCol.a*0.25); return;
  } else if (k > 8.5) {     // tank: vK.z how full with air, vK.w how full with sugar in its own half; -1 is only air, -2 only sugar
    float ball = 1.0 - smoothstep(0.80-aa,0.80+aa,r); float rim = (1.0 - smoothstep(0.98-aa,0.98+aa,r))*smoothstep(0.80-aa,0.80+aa,r);
    float two = step(-0.5, vK.w); float right = max(two*step(0.0, vUV.x), step(vK.w, -1.5));
    float full = mix(vK.z, vK.w, right*two);
    float top = 0.80 - 1.60*full + 0.035*sin(vUV.x*7.0 + uTime*3.0)*step(0.02,full)*step(full,0.98);
    float wet = smoothstep(top-aa, top+aa, vUV.y);
    vec3 dry = vec3(0.075,0.095,0.16);
    vec3 liquid = mix(vec3(1.0,0.40,0.29), vec3(1.0,0.80,0.36), right);
    vec3 c = mix(dry, liquid, wet);
    c = mix(c, vec3(0.03,0.04,0.08), two*(1.0-smoothstep(0.05,0.05+aa,abs(vUV.x))));
    finalColor = vec4(c*ball + vCol.rgb*rim, max(ball,rim))*vCol.a; return;
  } else if (k > 7.5) {     // a small solid square, the shape of sugar
    vec2 q = abs(vUV) - 0.52; float d = length(max(q,0.0)) + min(max(q.x,q.y),0.0) - 0.14;
    a = (1.0 - smoothstep(-aa,aa,d))*vCol.a; finalColor = vec4(vCol.rgb*a, a); return;
  } else if (k < 1.5 || k > 6.5) { // need ring: vK.z filled share, vK.w pulse; 7 leaves the middle open
    float t = atan(vUV.x, -vUV.y)/(2.0*PI); t = t < 0.0 ? t+1.0 : t;
    float w = 0.05 + 0.03*(1.0-vK.z) + 0.03*vK.w;
    float band = 1.0 - smoothstep(w-aa, w+aa, abs(r-0.86));
    float fill = 1.0 - smoothstep(vK.z-0.004, vK.z+0.004, t);
    float disc = (1.0 - smoothstep(0.86-aa,0.86+aa,r))*(k > 6.5 ? 0.0 : 0.8);
    float g = exp(-abs(r-0.86)*14.0)*(0.10+0.6*vK.w)*fill;
    float br = band*min(1.0, fill*0.8 + 0.18);
    a = max(disc, br);
    finalColor = vec4(vec3(0.02,0.03,0.055)*disc*(1.0-br) + vCol.rgb*br + vCol.rgb*g, a)*vCol.a; return;
  } else if (k < 2.5) {     // port: vK.z 0 = inlet (solid), 1 = outlet (open); vK.w = beckon
    float rim = 1.0 - smoothstep(0.10-aa,0.10+aa, abs(r-0.42));
    float dotc = 1.0 - smoothstep(0.2-aa,0.2+aa, r);
    float inner = 1.0 - smoothstep(0.42-aa,0.42+aa, r);
    float wave = fract(uTime*0.7); float hail = vK.w*(1.0-wave)*(1.0-smoothstep(0.05,0.1,abs(r-0.42-wave*0.55)));
    float body = max(rim, dotc*(1.0-vK.z));
    a = max(body, inner*0.85);
    finalColor = vec4(vec3(0.03,0.04,0.07)*(a-body)+vCol.rgb*(body+hail*0.9), max(a,hail*0.3))*vCol.a; return;
  } else if (k < 3.5) {     // soft light
    lit = exp(-r*r*4.5)*(1.0-smoothstep(0.8,1.0,r));
    finalColor = vec4(vCol.rgb*lit*vCol.a, 0.0); return;
  } else if (k < 4.5) {     // thin target circle
    float c = 1.0 - smoothstep(0.05-aa,0.05+aa,abs(r-0.9));
    finalColor = vec4(vCol.rgb*c, c)*vCol.a; return;
  }
  if (k > 5.5) {            // blood cell in a vessel: a small solid dot, no light around it
    a = (1.0 - smoothstep(0.75-aa,0.75+aa,r))*vCol.a;
    finalColor = vec4(vCol.rgb*a, a); return;
  }
  // junction: small solid knot
  float c = 1.0 - smoothstep(0.5-aa,0.5+aa,r); float e = 1.0 - smoothstep(0.75-aa,0.75+aa,r);
  finalColor = vec4(vCol.rgb*c + vec3(0.02,0.03,0.06)*(e-c), e)*vCol.a;
}`);

/** Organ shapes drawn as contour maps, the same language as the body scan. */
export const organBatch = (maxVerts: number): Batch =>
  new Batch(12, maxVerts, { aPosition: [2, 0], aUV: [2, 2], aCol: [4, 4], aK: [4, 8] }, `
in vec2 aUV; in vec4 aCol; in vec4 aK;
out vec2 vUV; out vec4 vCol; out vec4 vK;
void main(){ gl_Position = place(aPosition); vUV=aUV; vCol=aCol; vK=aK; }`, `
in vec2 vUV; in vec4 vCol; in vec4 vK;
uniform float uTime; uniform float uPx;
float line(float v, float n, float w){ float f = abs(fract(v*n)-0.5)*2.0; float g = fwidth(v*n)*2.0; return 1.0 - smoothstep(w, w+g+0.02, f); }
float ell(vec2 p, vec2 c, vec2 r){ vec2 q=(p-c)/r; return 1.0-dot(q,q); }
float smax(float a,float b,float k){ float h=clamp(0.5+0.5*(a-b)/k,0.0,1.0); return mix(b,a,h)+k*h*(1.0-h); }
void main(){
  vec2 p = vUV; float t = vK.x; float work = vK.y; float seed = vK.z; float phase = vK.w;
  float h = 0.0; float ln = 0.0; float edge = 0.0;
  if (t < 0.5) {                       // muscle: spindle with fibres
    float w = 0.78*pow(max(0.0,cos(p.y*1.5)),0.75);
    float x = w > 0.01 ? p.x/w : 9.0;
    h = min((1.0-x*x), 1.0)*(1.0-smoothstep(0.85,1.02,abs(p.y))) - 3.0*step(1.0,abs(p.y));
    float wob = sin(p.y*7.0 + uTime*(1.0+work*5.0) + seed)*0.03*work;
    ln = line(asin(clamp(x,-1.0,1.0))/3.1416 + wob, 6.0, 0.10)*0.8;
  } else if (t < 1.5) {                // brain: folded contours
    h = smax(ell(p,vec2(-0.3,0.0),vec2(0.62,0.8)), ell(p,vec2(0.3,0.0),vec2(0.62,0.8)),0.2);
    float f = sin(p.x*7.0+sin(p.y*6.0+seed)*1.4)*cos(p.y*6.5+sin(p.x*7.0)*1.2);
    ln = line(f*0.5+h*0.6,2.2,0.14)*0.9; ln = max(ln, 1.0-smoothstep(0.015,0.045,abs(p.x+sin(p.y*9.0)*0.02)));
  } else if (t < 2.5) {                // gut: coiled path
    float y = p.y*2.6; float s = sin(uTime*0.6+seed)*0.05;
    float d = abs(fract(y + 0.18*sin(p.x*3.1+s*8.0))-0.5);
    h = ell(p,vec2(0.0),vec2(0.88,0.82));
    ln = (1.0-smoothstep(0.10,0.16,abs(d-0.28)))*0.85;
  } else if (t < 3.5) {                // liver: wedge with strata
    h = smax(ell(p,vec2(-0.25,-0.05),vec2(0.7,0.72)), ell(p,vec2(0.4,-0.25),vec2(0.55,0.42)),0.3);
    ln = line(h*0.8 + p.x*0.25,4.0,0.10)*0.7;
  } else if (t < 4.5) {                // skin: pores that open and breathe out heat
    float r = length(p); h = 1.0-r*r;
    vec2 g = fract(p*3.6)-0.5; float o = length(g);
    ln = (1.0-smoothstep(0.10+0.16*work,0.16+0.18*work,o))*0.75;
    ln = max(ln, line(r - uTime*0.22*(0.2+work),2.6,0.05)*0.5*work);
  } else if (t < 5.5) {                // heart: two chambers, phase = beat
    float b = 1.0 + 0.09*phase; vec2 q = p/b; q = mat2(0.88,0.47,-0.47,0.88)*q;
    h = smax(smax(ell(q,vec2(-0.26,-0.28),vec2(0.46,0.42)), ell(q,vec2(0.26,-0.28),vec2(0.46,0.42)),0.25), ell(q,vec2(0.0,0.12),vec2(0.55,0.72)),0.35);
    ln = line(h*0.9,3.4,0.09)*0.9;
  } else {                             // lungs: phase = breath
    float b = 0.94 + 0.08*phase; vec2 q = vec2(abs(p.x),p.y)/b;
    h = smax(ell(q,vec2(0.6,0.12),vec2(0.33,0.72)), ell(q,vec2(0.52,-0.25),vec2(0.25,0.5)),0.2);
    float br = abs(sin((q.y-0.05)*15.0 - q.x*9.0)); ln = max(line(h*0.7,3.0,0.08)*0.8, (1.0-smoothstep(0.0,0.22,br))*0.35);
  }
  float in_ = smoothstep(0.0,0.06,h);
  edge = in_*(1.0-smoothstep(0.06,0.26,h));
  float light = in_*(0.09+0.20*work) + edge*(0.28+0.2*work) + ln*in_*(0.12+0.22*work);
  float halo = smoothstep(-0.9,0.1,h)*(1.0-in_)*0.04*work;
  finalColor = vec4(vCol.rgb*(light+halo)*vCol.a, in_*0.30*vCol.a);
}`);
