/**
 * headMaterial.js — 頭部的著色器：照片投影、示意頭髮、掉髮標示、筆刷游標
 * 顏色全程以 sRGB 數值處理，照片顏色不會被改變。
 */
import { ShaderMaterial, Vector3 } from '../vendor/three/three.bundle.js';
import { VIEW_KEYS, VIEWS } from '../core/views.js';

const each = (fn) => VIEW_KEYS.map(fn).join('\n');
const glVec = (v) => `vec3(${v.map((n) => n.toFixed(1)).join(', ')})`;

const vertexShader = /* glsl */ `
attribute vec3 base;
attribute vec3 blend;
attribute float hair;
attribute float loss;
${each((k) => `attribute vec2 uv_${k}; varying vec2 v_${k};`)}
varying vec3 vBase;
varying vec3 vBlend;
varying vec3 vNormal;
varying vec3 vPos;
varying float vHair;
varying float vLoss;
void main() {
  vBase = base;
  vBlend = blend;
  vNormal = normalMatrix * normal;
  vPos = position;
  vHair = hair;
  vLoss = loss;
  ${each((k) => `v_${k} = uv_${k};`)}
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = /* glsl */ `
uniform float photoMode;
uniform float overlay;
uniform float demo;
uniform vec3 brush;
uniform float brushRadius;
${each((k) => `uniform sampler2D map_${k}; uniform float on_${k}; uniform vec3 gain_${k}; varying vec2 v_${k};`)}
varying vec3 vBase;
varying vec3 vBlend;
varying vec3 vNormal;
varying vec3 vPos;
varying float vHair;
varying float vLoss;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float blob(vec3 p, vec3 c, vec3 r) {
  vec3 d = (vec3(abs(p.x), p.yz) - c) / r;
  return 1.0 - smoothstep(0.75, 1.1, length(d));
}
/* 示意用的皮膚與頭髮 */
vec3 sketch(float light) {
  vec3 p = vBase;
  vec3 skin = vec3(0.86, 0.68, 0.57);
  skin = mix(skin, vec3(0.73, 0.42, 0.40), 0.6 * blob(p, vec3(0.0, -7.0, 9.0), vec3(2.3, 0.85, 1.3)));
  skin = mix(skin, vec3(0.24, 0.17, 0.14), 0.75 * blob(p, vec3(3.2, 1.75 - 0.05 * abs(abs(p.x) - 3.2), 8.0), vec3(1.7, 0.36, 2.2)));
  if (demo > 0.5) {
    skin = mix(skin, vec3(0.95), blob(p, vec3(3.1, -0.15, 8.1), vec3(1.05, 0.42, 1.0)));
    skin = mix(skin, vec3(0.15, 0.09, 0.07), blob(p, vec3(3.1, -0.15, 8.1), vec3(0.42, 0.42, 1.0)));
  }
  float strand = 0.55 * noise(vec3(p.x * 7.0, p.y * 2.6, p.z * 2.6)) + 0.45 * noise(vec3(p.x * 13.0, p.y * 6.0, p.z * 6.0) + 7.0);
  float density = clamp(vHair * (1.0 - vLoss), 0.0, 1.0);
  float cover = smoothstep(-0.2, 0.2, density * 1.25 - 0.1 - strand) * smoothstep(0.0, 0.12, density);
  vec3 hairColor = mix(vec3(0.10, 0.08, 0.075), vec3(0.27, 0.21, 0.18), strand);
  return mix(skin * light, hairColor * mix(0.75, light, 0.7), cover);
}
void addPhoto(sampler2D map, vec2 uv, float on, vec3 gain, vec3 dir, vec3 n, inout vec4 acc) {
  float c = dot(n, dir);
  if (on < 0.5 || c <= 0.2) return;
  vec2 e = smoothstep(vec2(0.0), vec2(0.01), uv) * smoothstep(vec2(0.0), vec2(0.01), 1.0 - uv);
  float w = smoothstep(0.2, 0.55, c) * c * c * c * c * e.x * e.y;
  acc += vec4(texture2D(map, uv).rgb * gain, 1.0) * w;
}
vec3 lossColor(float v) {
  vec3 a = vec3(1.0, 0.80, 0.25), b = vec3(0.96, 0.45, 0.13), c = vec3(0.80, 0.09, 0.20);
  return v < 0.5 ? mix(a, b, v * 2.0) : mix(b, c, v * 2.0 - 1.0);
}
float line(float v, float at, float width) {
  float w = max(fwidth(v), 1e-5) * width;
  return 1.0 - smoothstep(0.5 * w, w, abs(v - at));
}
void main() {
  vec3 n = normalize(vNormal);
  float key = max(dot(n, normalize(vec3(0.35, 0.55, 0.8))), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.7, 0.1, 0.5))), 0.0);
  float light = 0.42 + 0.56 * key + 0.16 * fill;
  vec3 color;
  if (photoMode > 0.5) {
    vec3 clay = vec3(0.74, 0.745, 0.76) * light;
    vec3 bn = normalize(vBlend);
    vec4 acc = vec4(0.0);
    ${each((k) => `addPhoto(map_${k}, v_${k}, on_${k}, gain_${k}, ${glVec(VIEWS[k].dir)}, bn, acc);`)}
    acc *= smoothstep(-13.6, -12.2, vBase.y); // 頸部不在標記範圍內，容易投影到背景，因此不顯示照片
    vec3 photo = acc.rgb / max(acc.a, 1e-4) * mix(1.0, light, 0.28);
    color = mix(clay, photo, smoothstep(0.0, 0.05, acc.a));
  } else {
    color = sketch(light);
  }
  if (overlay > 0.0) {
    float amount = vHair * vLoss;
    float shown = smoothstep(0.06, 0.2, amount);
    color = mix(color, lossColor(amount) * mix(1.0, light, 0.5), overlay * shown * (0.55 + 0.45 * amount));
    color = mix(color, vec3(0.45, 0.04, 0.12), 0.9 * line(amount, 0.2, 1.6));
    float dash = step(0.42, fract((abs(vBase.x) + vBase.y * 0.7) * 1.1));
    color = mix(color, vec3(0.10, 0.42, 0.62), 0.85 * dash * line(vHair, 0.5, 1.4));
  }
  if (brushRadius > 0.0) {
    float d = distance(vPos, brush);
    float w = max(fwidth(d), 1e-4);
    color = mix(color, vec3(1.0), 0.95 * (1.0 - smoothstep(w, 2.0 * w, abs(d - brushRadius))));
    color = mix(color, vec3(0.1), 0.6 * (1.0 - smoothstep(w, 2.0 * w, abs(d - brushRadius - 2.5 * w))));
  }
  gl_FragColor = vec4(color, 1.0);
}`;

export function createHeadMaterial() {
  const uniforms = {
    photoMode: { value: 0 }, overlay: { value: 0.7 }, demo: { value: 0 },
    brush: { value: new Vector3() }, brushRadius: { value: 0 },
  };
  for (const k of VIEW_KEYS) {
    uniforms[`map_${k}`] = { value: null };
    uniforms[`on_${k}`] = { value: 0 };
    uniforms[`gain_${k}`] = { value: new Vector3(1, 1, 1) };
  }
  return new ShaderMaterial({ uniforms, vertexShader, fragmentShader });
}
