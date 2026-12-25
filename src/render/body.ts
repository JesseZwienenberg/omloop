import { Geometry, GlProgram, Mesh, MeshGeometry, RenderTexture, Shader, Texture, UniformGroup, type Renderer } from 'pixi.js';
import { anatomy } from '../content/anatomy';
import type { Sport } from '../sim/types';
import { FRAG_ES, VERT_ES } from './mesh';
import type { Warp } from './pose';

/** The part of the world the scan covers, in cm. */
export const REGION = { x: -64, y: -32, w: 128, h: 222 };
const MAX_BONES = 32;
const COLS = 16;
const ROWS = 28;

const FRAG = `
in vec2 vPos;
uniform vec4 uBoneA[${MAX_BONES}];
uniform vec4 uBoneB[${MAX_BONES}];
uniform float uCount;
float smax(float a,float b,float k){ float h=max(k-abs(a-b),0.0)/k; return max(a,b)+h*h*k*0.25; }
float height(vec2 p){
  float m = -40.0;
  for (int i=0;i<${MAX_BONES};i++){
    if (float(i) >= uCount) break;
    vec4 A=uBoneA[i]; vec4 B=uBoneB[i];
    vec2 ab=B.xy-A.xy; float t=clamp(dot(p-A.xy,ab)/max(dot(ab,ab),0.001),0.0,1.0);
    float r=mix(A.z,B.z,t); float d=length(p-A.xy-ab*t);
    m = smax(m, (r*r-d*d)/r, 4.2);
  }
  return m;
}
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  float h = height(vPos);
  vec2 g = vec2(height(vPos+vec2(0.25,0.0))-h, height(vPos+vec2(0.0,0.25))-h)*4.0;
  float in_ = smoothstep(-0.05,0.35,h);
  float z = sqrt(max(h,0.0));
  float slope = length(g);
  // contour lines every 1.15 cm of depth, thinner where the body is flat
  float v = z*2.7; float fw = max(fwidth(v),0.001);
  float f = abs(fract(v)-0.5);
  float lines = (1.0-smoothstep(0.0,fw*1.15,0.5-f));
  float major = (1.0-smoothstep(0.0,fw*1.7,0.5-abs(fract(v/3.0)-0.5)*1.0));
  float rim = smoothstep(3.2,0.0,h)*in_;
  vec3 n = normalize(vec3(-g, 1.6));
  float key = max(0.0,dot(n,normalize(vec3(-0.45,-0.7,0.55))));
  float back = max(0.0,dot(n,normalize(vec3(0.8,0.25,0.2))));
  vec3 fill = mix(vec3(0.030,0.045,0.085), vec3(0.075,0.115,0.19), key);
  vec3 col = fill*in_;
  col += vec3(0.40,0.52,0.72)*lines*in_*(0.10+0.16*key);
  col += vec3(0.45,0.58,0.80)*major*in_*0.09;
  col += vec3(0.42,0.60,0.86)*rim*(0.16+0.55*key);
  col += vec3(0.30,0.26,0.55)*rim*back*0.45;
  col += (hash(vPos*31.0)-0.5)*0.012*in_;
  float halo = exp(min(h,0.0)*0.16)*(1.0-in_)*0.085;
  finalColor = vec4(col + vec3(0.25,0.38,0.62)*halo, in_*0.92);
}`;

/**
 * The athlete: a depth map of soft capsules, drawn once per pose as a contour scan into a texture.
 * A coarse grid then bends that texture every frame, which costs almost nothing on a phone.
 */
export class BodyView {
  readonly mesh: Mesh;
  private readonly geo: MeshGeometry;
  private tex: RenderTexture | null = null;
  private sport: Sport | null = null;
  private scale = 0;
  private readonly rest: Float32Array;

  constructor(private readonly renderer: Renderer) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= ROWS; r++)
      for (let c = 0; c <= COLS; c++) {
        pos.push(REGION.x + (REGION.w * c) / COLS, REGION.y + (REGION.h * r) / ROWS);
        uv.push(c / COLS, r / ROWS);
        if (r < ROWS && c < COLS) {
          const a = r * (COLS + 1) + c;
          idx.push(a, a + 1, a + COLS + 1, a + 1, a + COLS + 2, a + COLS + 1);
        }
      }
    this.rest = Float32Array.from(pos);
    this.geo = new MeshGeometry({ positions: Float32Array.from(pos), uvs: Float32Array.from(uv), indices: Uint32Array.from(idx) });
    this.mesh = new Mesh({ geometry: this.geo, texture: Texture.EMPTY });
  }

  /** Redraw the scan when the pose or the sharpness changes. */
  show(sport: Sport, pxPerCm: number): void {
    const scale = Math.min(9, Math.max(3, Math.ceil(pxPerCm)));
    if (sport === this.sport && scale === this.scale) return;
    this.sport = sport;
    this.scale = scale;
    const bones = anatomy(sport).bones.slice(0, MAX_BONES);
    const A = new Float32Array(MAX_BONES * 4);
    const B = new Float32Array(MAX_BONES * 4);
    bones.forEach((b, i) => {
      A.set([b[0], b[1], b[2], 0], i * 4);
      B.set([b[3], b[4], b[5], 0], i * 4);
    });
    const { x, y, w, h } = REGION;
    const geometry = new Geometry({
      attributes: { aPosition: new Float32Array([0, 0, w * scale, 0, 0, h * scale, w * scale, h * scale]), aAt: new Float32Array([x, y, x + w, y, x, y + h, x + w, y + h]) },
      indexBuffer: new Uint32Array([0, 1, 2, 1, 3, 2]),
    });
    const shader = new Shader({
      glProgram: GlProgram.from({
        vertex: VERT_ES + `in vec2 aPosition; in vec2 aAt; out vec2 vPos;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ vPos=aAt; gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.0)).xy,0.0,1.0); }`,
        fragment: FRAG_ES + FRAG,
      }),
      resources: {
        u: new UniformGroup({
          uBoneA: { value: A, type: 'vec4<f32>', size: MAX_BONES }, uBoneB: { value: B, type: 'vec4<f32>', size: MAX_BONES },
          uCount: { value: bones.length, type: 'f32' },
        }),
      },
    });
    const m = new Mesh({ geometry, shader });
    const old = this.tex;
    this.tex = RenderTexture.create({ width: w * scale, height: h * scale, resolution: 1, antialias: false });
    this.renderer.render({ container: m, target: this.tex, clear: true });
    this.mesh.texture = this.tex;
    m.destroy();
    // the mesh lets go of the old texture on the next frame
    if (old) requestAnimationFrame(() => requestAnimationFrame(() => old.destroy(true)));
  }

  bend(warp: Warp): void {
    const p = this.geo.positions;
    const r = this.rest;
    for (let i = 0; i < r.length; i += 2) {
      warp.at(r[i]!, r[i + 1]!);
      p[i] = warp.x;
      p[i + 1] = warp.y;
    }
    this.geo.getBuffer('aPosition').update();
  }
}
