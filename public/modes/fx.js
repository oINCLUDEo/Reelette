'use strict';
// Материалы: из чего сделан вылет. Постер горит как плёнка, бьётся как стекло, уходит в пыль, гибнет от разряда или его забирает лампа.
// Один холст WebGL2 поверх сцены, грузится по требованию (mode('fx') в room.js), стили — modes/fx.css. Нет эффектов — холст спрятан и кадров нет.
// Каждый эффект — функция времени, без накопленного состояния: его можно замедлить, остановить и отмотать назад (clock).
//   Fx.play(kind, spots, opt) → { stop() }
//     kind   burn, glass, dust, volt, pull (забирает лампа); arc — разряд между двумя постерами; grind — искры из щели стола; face — портрет в луче лампы;
//            tape — перемотка плёнки поверх всей сцены
//     spots  [{ rect | q, src, lit, seed, far }]   где постер в окне (прямоугольник или функция времени, либо четыре угла), картинка, её яркость, случайность,
//            во сколько раз дальше своего размера летит пыль (у мелких постеров в глубине кольца)
//     opt    speed; to {x, y} — лампа; color; clock(t) — прожитые секунды → время эффекта, null — конец; done()
//   Fx.LEN[kind]   сколько секунд длится эффект
//   Fx.ok()        умеет ли браузер; Fx.warm() — собрать всё заранее, чтобы первый вылет не ждал; Fx.stop() — убрать всё сразу
const Fx = (() => {
  const LEN = { burn: 1.75, glass: 1.55, dust: 1.7, volt: 1.05, pull: 1.05, arc: 2.4, grind: 2, face: 3.4, tape: 9 };
  const RATE = { burn: 0.95, dust: 0.95 }; // с какой скоростью фронт проходит постер, полей в секунду

  // ---------- шейдеры ----------
  // Место на постере u: 0…1 слева направо и сверху вниз. uField — когда туда дойдёт фронт огня или пыли, одно поле на картинку, искры и крупинки
  const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec2 uRes, uSize, uTo, uHit; uniform vec4 uA, uB, uPad; uniform float uT, uSeed, uPx, uRate, uLit, uFar; uniform vec3 uTone;
uniform sampler2D uImg, uField;
const float TAU = 6.2831853;
float h1(float n) { return fract(sin(n * 91.3458 + uSeed * 7.13) * 47453.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
float fbm(vec2 p) { return soft(p) * .55 + soft(p * 2.03 + 7.) * .28 + soft(p * 4.1 + 3.) * .17; }
vec2 at(vec2 u) { return mix(mix(uA.xy, uA.zw, u.x), mix(uB.xy, uB.zw, u.x), u.y); }
vec4 put(vec2 p) { return vec4((p / uRes * 2. - 1.) * vec2(1., -1.), 0., 1.); }
float when(vec2 u) { return textureLod(uField, u, 0.).r; }
float rect(vec2 u) { vec2 e = abs(u - .5) * uSize - uSize * .5 + uSize.x * .045; return length(max(e, 0.)) + min(max(e.x, e.y), 0.) - uSize.x * .045; } // до края постера, px
vec3 pic(vec2 u) { return texture(uImg, u).rgb * uLit; }
float mask(vec2 u) { return clamp(.5 - rect(u) * uPx, 0., 1.) * textureLod(uImg, clamp(u, 0., 1.), 0.).a; } // у сектора плоского колеса картинка — клин
vec3 heat(float x) { return vec3(1., .22, .03) * smoothstep(0., .4, x) + vec3(0., .42, .06) * smoothstep(.2, .7, x) + vec3(0., .30, .55) * smoothstep(.62, 1., x); }
float win(vec2 u, vec4 pad) { vec2 a = clamp((u + pad.xy) / pad.xy, 0., 1.), b = clamp((1. + pad.zw - u) / pad.zw, 0., 1.); a = a * a * (3. - 2. * a); b = b * b * (3. - 2. * b); return a.x * a.y * b.x * b.y; } // у края листа сияние сходит на нет
float speck(vec2 p, float r) { vec2 i = floor(p), c = vec2(h2(i), h2(i + 19.)) * .6 + .2; float d = length(fract(p) - c); return exp(-d * d / (r * r)) * step(.72, h2(i + 47.)); }
// молния из a в b: рваная линия и сияние вокруг неё
float bolt(vec2 p, vec2 a, vec2 b, float s, float amp) {
  vec2 d = b - a; float L = max(length(d), 1.); d /= L; float x = dot(p - a, d) / L, y = dot(p - a, vec2(-d.y, d.x)), e = sin(3.14159 * clamp(x, 0., 1.));
  float off = ((fbm(vec2(x * 4. + s, s * 1.7)) - .5) * 2.2 + (soft(vec2(x * 26., s * 3.1)) - .5) * .5) * amp * pow(e, .6);
  float r = abs(y - off) + max(max(-x, x - 1.), 0.) * L; return 1.1 / (r + .7) + .10 * exp(-r * .055);
}
`;
  // прямоугольник вокруг постера; uPad — сколько захватить слева, сверху, справа и снизу
  const VS_SHEET = HEAD + `
out vec2 u, p;
void main() { u = mix(-uPad.xy, 1. + uPad.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1)); p = at(u); gl_Position = put(p); }`;
  const FS = HEAD + `
in vec2 u, p; out vec4 o;
`;

  // Плёнка в проекторе: перед огнём пузырится и желтеет, чернеет, по кромке бежит жар, над ней язычки пламени
  const FS_BURN = FS + `
void main() {
  float fine = (soft(u * uSize / 2.6) - .5) * .022 + (soft(u * uSize / 9.) - .5) * .03, t = uT * uRate - .10, in0 = mask(u);
  float k = t - when(u) - fine; // больше нуля — уже сгорело
  float hot = smoothstep(-.34, -.03, k); vec2 w = vec2(soft(u * 13. + uT * 2.4), soft(u * 13. + 9. - uT * 2.1)) - .5;
  vec3 c = pic(u + w * .05 * hot * in0); float y = dot(c, vec3(.32, .55, .13));
  c = mix(c, vec3(1.12, .66, .27) * (y * 1.25 + .05), smoothstep(-.30, -.10, k) * .9);
  float bub = smoothstep(.60, .78, soft(u * uSize / 11. + uT * .5)) * smoothstep(-.24, -.12, k) * smoothstep(-.04, -.10, k); c += vec3(1., .62, .25) * bub * .38; // пузыри на просвет
  c = mix(c, vec3(.055, .022, .012), smoothstep(-.135, -.028, k));
  float flick = .75 + .5 * soft(vec2(uT * 17., u.x * 5.)), line = exp(-pow((k + .008) / .011, 2.));
  c += heat(.45 + .6 * soft(u * uSize / 7. + uT * 6.)) * line * 1.35 * flick + vec3(1., .30, .05) * exp(-max(-k, 0.) * 22.) * .42 * flick;
  float a = in0 * (1. - smoothstep(-.001, .005, k));
  // пламя поднимается от кромки: ищем её под этой точкой
  float fl = 0., dj = h2(gl_FragCoord.xy + floor(uT * 60.)); for (int i = 0; i < 14; i++) {
    float h = (float(i) + dj) * .021; vec2 q = u + vec2((soft(vec2(u.x * 7., u.y * 6. + uT * 5.)) - .5) * h * .9, h); if (q.y > 1.02) break;
    float e = t - when(clamp(q, 0., 1.)), b = smoothstep(-.075, -.012, e) * smoothstep(.05, .005, e) * smoothstep(-.012, .012, q.x) * smoothstep(1.012, .988, q.x) * step(0., q.y);
    fl = max(fl, b * (1. - h * 3.3));
  }
  float n = fbm(vec2(u.x * 12. + uT, u.y * 5. + uT * 5.5)), n2 = fbm(vec2(u.x * 26., u.y * 11. + uT * 9.)); fl = smoothstep(.30, 1.05, fl * (n * 1.35 + n2 * .55));
  vec3 fire = heat(fl * .92) * fl;
  // сияние огня в воздухе и на столе
  vec2 g = (u - vec2(.5, .62)) * vec2(.8, .72); float act = smoothstep(0., .3, t + .1) * (1. - smoothstep(.85, 1.25, t));
  fire += vec3(1., .36, .08) * exp(-dot(g, g) * 5.) * .15 * act * flick * win(u, uPad);
  vec2 s = (u - vec2(.5, 1.02)) * vec2(.85, 5.5); fire += vec3(1., .42, .12) * exp(-dot(s, s) * 2.6) * .26 * act * flick * win(u, uPad);
  float sm = fbm(vec2(u.x * 3.2 + uT * .3, u.y * 2.1 + uT * 1.5)); sm = smoothstep(.42, .85, sm) * smoothstep(.9, .2, u.y) * smoothstep(-.75, -.1, u.y) * exp(-pow((u.x - .5) * 1.7, 2.)) * smoothstep(.15, .7, t) * (1. - smoothstep(1.05, 1.5, t)) * .30;
  o = vec4(mix(c * a, vec3(.16, .13, .12) * sm, 1. - a) * 1. + fire, max(a, sm));
}`;
  // искры и хлопья пепла: рождаются там и тогда, где прошёл огонь
  const VS_EMBER = HEAD + `
out vec3 c; out float a, kind;
void main() {
  float i = float(gl_VertexID); vec2 u = vec2(h1(i + .13), h1(i * 1.7 + 5.)); float b = (when(u) + .10) / uRate, t = uT - b, life = .35 + .9 * h1(i + 31.); kind = step(.72, h1(i + 77.)); if (kind > .5) life *= 1.35;
  if (t < 0. || t > life) { gl_Position = vec4(3.); gl_PointSize = 1.; return; }
  float v = .25 + .75 * h1(i + 11.), z = h1(i + 3.); vec2 q = at(u);
  q.y -= uSize.y * (v * .62 * t + .10 * t * t) * (kind > .5 ? .55 : 1.); q.x += uSize.x * ((soft(vec2(i, t * 2.6)) - .5) * .75 * t + (u.x - .5) * .35 * t);
  float k = t / life; a = (1. - smoothstep(.55, 1., k)) * (.6 + .4 * sin(t * 40. + i)); c = heat(1.05 - k * .95);
  if (kind > .5) { c = mix(vec3(1., .3, .05), vec3(.10, .085, .08), smoothstep(0., .3, k)); a = (1. - smoothstep(.6, 1., k)) * .85; }
  gl_PointSize = uPx * uSize.y * (kind > .5 ? .008 + .010 * z : .0045 + .0065 * z * z) * 2.; gl_Position = put(q);
}`;
  const FS_EMBER = `#version 300 es
precision highp float; in vec3 c; in float a, kind; out vec4 o;
void main() { vec2 e = gl_PointCoord * 2. - 1.; float r = length(e); if (kind > .5) { float m = 1. - smoothstep(.45, .6, abs(e.x) * .8 + abs(e.y)); o = vec4(c * m * a, m * a); } else { float m = exp(-r * r * 9.) + .22 * max(0., 1. - r); o = vec4(c * m * a, 0.); } }`;

  // Пыль: ветер снимает постер крупинками. Картинка держится, пока до неё не дошёл фронт, дальше летят крупинки её же цвета
  const FS_DUST = FS + `
void main() {
  float k = uT * uRate - .06 - when(clamp(u, 0., 1.)) - (h2(floor(u * uSize / 1.6)) - .5) * .05, a = mask(u) * step(k, 0.);
  vec3 c = pic(u); c += c * .45 * smoothstep(-.05, 0., k); o = vec4(c * a, a);
}`;
  const VS_GRAIN = HEAD + `
uniform vec2 uGrid; out vec3 c; out float a;
void main() {
  float i = float(gl_VertexID); vec2 g = vec2(mod(i, uGrid.x), floor(i / uGrid.x)), u = (g + .5 + (vec2(h1(i), h1(i + .5)) - .5) * .8) / uGrid; float life = (.55 + .75 * h1(i + 9.)) * mix(1., 1.25, step(1.01, uFar)), t = uT - (when(u) + .06) / uRate - .03 * h1(i + 2.);
  if (t < 0. || t > life || mask(u) < .5) { gl_Position = vec4(3.); gl_PointSize = 1.; return; }
  float k = t / life, z = h1(i + 21.), e = t * t; vec2 q = at(u), s = u * vec2(2.2, 3.) + uSeed;
  // сперва крупинка отлипает, потом её подхватывает поток: завитки у соседей общие, поэтому пыль идёт прядями
  float an = (fbm(s + vec2(t * .9, -t * .5)) - .5) * 9.;
  q += uSize.y * uFar * (vec2(.34 * t + .55 * e, -.05 * t - .26 * e) * (.55 + .9 * z) + vec2(cos(an) * .10, sin(an) * .24) * t * smoothstep(0., .3, t));
  c = textureLod(uImg, u, 1.).rgb * uLit; c = c * (1. + .35 * (1. - k)) + vec3(.05) * (1. - k); a = 1. - smoothstep(.25, 1., k);
  gl_PointSize = max(1., uPx * uSize.x / uGrid.x * (1.5 - 1.05 * k) * (.6 + .7 * z)); gl_Position = put(q);
}`;
  const FS_GRAIN = `#version 300 es
precision highp float; in vec3 c; in float a; out vec4 o;
void main() { vec2 e = gl_PointCoord * 2. - 1.; float m = (1. - smoothstep(.55, 1., length(e))) * a; o = vec4(c * m, m); }`;

  // Стекло: удар, трещины бегут от него, миг тишины, взрыв. Осколки крутятся в пространстве и ловят свет лампы
  const VS_SHARD = HEAD + `
layout(location=0) in vec4 aU; layout(location=1) in vec4 aR; layout(location=2) in float aE; // место и середина осколка, случайность, до кромки
out vec2 u; out float e, crack, fade; flat out vec3 n; flat out float glint;
vec3 spin(vec3 v, vec3 a, float x) { float c = cos(x), s = sin(x); return v * c + cross(a, v) * s + a * dot(a, v) * (1. - c); }
void main() {
  u = aU.xy; e = aE; glint = .25 + .75 * aR.y * aR.y; vec2 m = aU.zw, d = (m - uHit) * uSize; float far = length(d) / uSize.y, t = max(0., uT - .30 - far * .07);
  crack = smoothstep(0., .035, uT - length((u - uHit) * uSize) / uSize.y * .16); float held = smoothstep(0., .05, uT - far * .16);
  vec3 ax = normalize(aR.xyz - .5 + 1e-3); float an = held * (aR.w - .5) * .09 + t * (2.2 + 7.5 * aR.w) * exp(-t * .35), z = 1. - exp(-3.4 * t);
  vec2 dir = normalize(d + (aR.xy - .5) * uSize.x * .25 + 1e-3); vec3 q = spin(vec3((u - m) * uSize, 0.), ax, an); n = spin(vec3(0., 0., 1.), ax, an);
  vec3 off = vec3(dir * (.16 + .50 * aR.z) * z + dir * held * .0035, (.15 + 1.25 * aR.w * aR.w) * z) * uSize.y; off.y += uSize.y * (.95 * t * t - .22 * z * aR.x);
  vec2 C = at(vec2(.5)), b = at(m); vec3 w = vec3(b - C, 0.) + q + off; float F = uSize.y * 2.4; w.xy *= F / (F - min(w.z, F * .72));
  fade = 1. - smoothstep(.62 + .3 * aR.y, 1.0 + .22 * aR.y, t); gl_Position = put(C + w.xy);
}`;
  const FS_SHARD = HEAD + `
in vec2 u; in float e, crack, fade; flat in vec3 n; flat in float glint; out vec4 o;
void main() {
  vec3 L = normalize(vec3(.25, -.55, .8)); float face = abs(n.z), sp = pow(max(dot(normalize(L + vec3(0., 0., 1.)), n * sign(n.z)), 0.), 60.), m = mask(u);
  vec3 c = pic(u) * (n.z > 0. ? mix(.30, 1.02, face) : .22) + vec3(.02, .025, .03) * (1. - face);
  float w = fwidth(e), line = (1. - smoothstep(w * .3, w * 1.5, e)) * crack * glint, sky = smoothstep(.22, .0, abs(fract(dot(n.xy, vec2(1.9, -1.4)) + u.y * .30 + u.x * .12) - .5)); // кромка скола и отражение, которое бежит по осколку
  c += vec3(.75, .86, 1.) * sky * .16 * smoothstep(.0, .12, 1. - face);
  c += mix(uTone, vec3(.82, .93, 1.), .6) * (line * (.55 + .6 * (1. - face)) + sp * .55 * smoothstep(.02, .2, 1. - face)); o = vec4(c, 1.) * m * fade;
}`;
  // вспышка в точке удара и осколочная пыль в воздухе
  const FS_FLASH = FS + `
void main() {
  vec2 d = p - at(uHit); float r = length(d) / uSize.y, a = atan(d.y, d.x), hit = exp(-uT * 16.), pop = uT > .30 ? exp(-(uT - .30) * 9.) : 0.;
  float ray = pow(.5 + .5 * sin(a * 7. + uSeed) * sin(a * 11. - uSeed), 3.); vec3 w = mix(uTone, vec3(.85, .94, 1.), .5);
  o = vec4(w * (hit * (.9 * exp(-r * r * 220.) + .5 * ray * exp(-r * 13.)) + pop * (.42 * exp(-r * r * 9.) + .22 * ray * exp(-r * 4.)) * (1. - smoothstep(.5, .85, r))) * win(u, uPad), 0.);
}`;

  // Разряд: молнии обегают постер, вспышка, картинка схлопывается в светящуюся нить, как на старом кинескопе
  const FS_VOLT = FS + `
void main() {
  float t = uT, f = floor(t * 26.), on = smoothstep(0., .05, t) * (1. - smoothstep(.36, .42, t)), sh = smoothstep(.36, .50, t), thin = smoothstep(.48, .66, t);
  float sy = mix(1., .006, pow(sh, .55)), sx = mix(1., 0., thin * thin); vec2 v = vec2((u.x - .5) / max(sx, 1e-3), (u.y - .5) / sy) + .5; vec4 c = vec4(0.);
  float jx = (h2(vec2(floor(v.y * 34.), f)) - .5) * .10 * on * step(.55, h2(vec2(f, 3.))), m = mask(vec2(v.x + jx, v.y));
  if (m > 0.) { vec2 q = clamp(vec2(v.x + jx, v.y), 0., 1.); vec3 i = vec3(pic(q + vec2(.012 * on, 0.)).r, pic(q).g, pic(q - vec2(.012 * on, 0.)).b);
    float neg = step(.80, h2(vec2(f, 8.))) * on; i = mix(i, 1. - i, neg * .85); i *= 1. + on * (h2(vec2(f, 1.)) - .35) * 1.3; i = mix(i, vec3(.86, .94, 1.), smoothstep(.33, .42, t)); c = vec4(i, 1.) * m * (1. - step(.985, thin)); }
  vec3 E = mix(vec3(.45, .68, 1.), uTone, .25), l = vec3(0.);
  if (on > 0.) { // по краю бежит рваная линия, иногда молния бьёт через весь постер
    vec2 z = (u - .5) * uSize; float d = rect(u), s = atan(z.y, z.x) / TAU; vec2 ring = normalize(z); float w = (fbm(ring * 3.4 + vec2(f * 3.7, f)) - .5) * uSize.x * .22 + (soft(ring * 13. + f * 2.) - .5) * uSize.x * .06, r = abs(d - w);
    float gate = smoothstep(.38, .62, soft(ring * 1.3 + vec2(f * .9, f * .37))); l += E * (1.5 / (r + .8) + .16 * exp(-r * .05)) * gate;
    vec2 a = at(vec2(h1(f), step(.5, h1(f + .3)))), b = at(vec2(step(.5, h1(f + .6)), h1(f + .8))); l += E * bolt(p, a, b, f, uSize.x * .13) * step(.42, h1(f + .9)); l += E * exp(-max(d, 0.) * .028) * .13;
  }
  l *= on; float y = abs(u.y - .5) * uSize.y, x = abs(u.x - .5) * uSize.x; // нить и точка
  float th = sh * (1. - smoothstep(.62, .82, t)); float xw = max(x - uSize.x * .5 * max(sx, .02), 0.); l += E * th * (2.2 / (y + 1.) * exp(-xw * .35 - y * .05) + .24 * exp(-length(vec2(xw, y * 1.3)) * .03));
  float pop = smoothstep(.58, .66, t) * exp(-max(t - .66, 0.) * 9.), r = length(vec2(x, y)) / uSize.y; l += mix(E, vec3(1.), .5) * pop * (1.1 * exp(-r * r * 420.) + .30 * exp(-r * r * 22.) + .5 * exp(-r * 9.) * exp(-y * .30));
  l += E * exp(-pow((t - .385) / .035, 2.)) * exp(-max(rect(u), 0.) / uSize.x * 4.) * .5;
  o = c + vec4(min(l, vec3(1.6)), 0.) * win(u, uPad);
}`;
  // искры, разлетевшиеся из точки
  const VS_SPARK = HEAD + `
uniform vec2 uFrom; uniform float uAt; out vec3 c; out float a, kind;
void main() {
  float i = float(gl_VertexID), life = .25 + .55 * h1(i + 4.), t = uT - uAt; kind = 0.; if (t < 0. || t > life) { gl_Position = vec4(3.); gl_PointSize = 1.; return; }
  float d = h1(i) * TAU, v = .15 + .95 * h1(i + 8.) * h1(i + 15.), k = t / life, tr = float(gl_InstanceID) * .010, z = max(t - tr, 0.); vec2 q = uFrom + uSize.y * (vec2(cos(d), sin(d) * .7) * v * (1. - exp(-4. * z)) * .42 + vec2(0., .55 * z * z));
  c = mix(vec3(1.), mix(vec3(.45, .68, 1.), uTone, .3), smoothstep(0., .4, k)); a = (1. - k) * (1. - float(gl_InstanceID) * .11); gl_PointSize = uPx * uSize.y * .013 * (1. - .5 * k) * (1. - float(gl_InstanceID) * .06); gl_Position = put(q);
}`;

  // Заклинило: из щели стола бьют искры, подскакивают и гаснут на столешнице. uTo — середина щели, uHit — половина ширины и сила
  const VS_GRIND = HEAD + `
out vec3 c; out float a, kind;
void main() {
  float i = float(gl_VertexID), T = .32 + .30 * h1(i + 2.), n = floor(uT / T + h1(i)), t = (uT / T + h1(i) - n) * T, b = uT - t, tr = float(gl_InstanceID) * .009, z = max(t - tr, 0.); kind = 0.;
  float on = b < 0. ? 0. : smoothstep(0., .03, b) * exp(-b * 2.6) + smoothstep(.40, .43, b) * exp(-max(b - .43, 0.) * 4.2) + .8 * smoothstep(.92, .94, b) * exp(-max(b - .94, 0.) * 9.);
  if (h1(i * 1.3 + n * 7.) > on * 1.15) { gl_Position = vec4(3.); gl_PointSize = 1.; return; }
  float side = h1(i + n * 3.) < .5 ? -1. : 1., v = .25 + .75 * h1(i + n * 5.); vec2 q = uTo + vec2(side * uHit.x * (.55 + .5 * h1(i + n)), 0.) + uSize.y * vec2(side * v * z * (.45 + .9 * h1(i + n * 9.)), -v * 1.5 * z + 2.6 * z * z);
  if (q.y > uTo.y) q.y = uTo.y - (q.y - uTo.y) * .22; float k = t / T; c = heat(1.05 - k * .7); a = (1. - k * k) * (1. - float(gl_InstanceID) * .12); gl_PointSize = uPx * uSize.y * .015 * (1. - float(gl_InstanceID) * .08) * (.6 + .6 * h1(i + 20.)); gl_Position = put(q);
}`;
  const FS_SLOT = FS + `
void main() { vec2 d = (p - uTo) / vec2(uHit.x * 1.5, uSize.y * .11); float b = uT, on = exp(-b * 2.6) + step(.41, b) * exp(-(b - .41) * 4.2) + .8 * step(.93, b) * exp(-(b - .93) * 9.); o = vec4(vec3(1., .55, .2) * exp(-dot(d, d) * 1.6) * on * (.35 + .35 * h1(floor(uT * 40.))) * win(u, uPad), 0.); }`;

  // Лампа забирает: постер вытягивает в неё, как в воронку, и он раскаляется добела
  const VS_GENIE = HEAD + `
uniform vec2 uGrid; out vec2 u; out float k;
void main() {
  int q = gl_VertexID / 6, v = gl_VertexID % 6; vec2 g = vec2(float(q % int(uGrid.x)), float(q / int(uGrid.x))); g += vec2((v == 1 || v == 2 || v == 4) ? 1. : 0., (v == 2 || v == 4 || v == 5) ? 1. : 0.); u = g / uGrid;
  vec2 b = at(u), d = uTo - b, C = at(vec2(.5)); float far = length((b - uTo) / uSize.y), t = clamp((uT - .10 - far * .34) / .42, 0., 1.); k = t * t * (3. - 2. * t); k = pow(k, 1.6);
  float pre = smoothstep(0., .12, uT) * (1. - smoothstep(.12, .3, uT)); vec2 p = b + (b - C) * pre * .035; // вдох
  float an = k * (1. - k) * 2.6 * sign(b.x - uTo.x + .01); vec2 r = p - uTo; r = vec2(r.x * cos(an * .35) - r.y * sin(an * .35), r.x * sin(an * .35) + r.y * cos(an * .35));
  p = uTo + r * vec2(pow(1. - k, 1.35), 1. - k); p.x += sin(u.y * 9. - uT * 16.) * uSize.x * .035 * sin(3.1416 * k); gl_Position = put(p);
}`;
  const FS_GENIE = HEAD + `
in vec2 u; in float k; out vec4 o;
void main() { float m = mask(u); vec3 c = pic(u); c = mix(c, c * 1.5 + uTone * .35, smoothstep(.05, .6, k)); c = mix(c, mix(uTone, vec3(1.), .6), smoothstep(.35, .95, k)); o = vec4(c, 1.) * m * (1. - smoothstep(.985, 1., k)); }`;
  const FS_SUCK = FS + `
void main() {
  vec2 d = (p - uTo) / uSize.y; float r = length(d * vec2(1., 1.7)), on = smoothstep(.12, .62, uT) * (1. - smoothstep(.68, 1.05, uT)), a = atan(d.y, d.x), hit = exp(-pow((uT - .70) / .07, 2.));
  float ray = pow(soft(vec2(a * 5. + uSeed, uT * 2.)), 3.) * exp(-r * 3.2); o = vec4(mix(uTone, vec3(1.), .4) * (on * (.42 * exp(-r * r * 26.) + .55 * ray * smoothstep(0., .06, r)) + hit * (.75 * exp(-r * r * 9.) + .25 * exp(-r * 3.))) * win(u, uPad), 0.);
}`;

  // Разряд между двумя постерами: uHit и uTo — их края, uRate — сила
  const FS_ARC = FS + `
void main() {
  float f = floor(uT * 24.), g = .4 + .6 * h1(f), s = 0.; vec3 E = mix(vec3(.45, .68, 1.), uTone, .25); float H = uSize.y;
  for (int i = 0; i < 4; i++) { float j = float(i), y0 = (h1(f * 1.3 + j) - .5) * H * .75, y1 = y0 + (h1(f + j * 3.1) - .5) * H * .35; if (h1(f * 2.1 + j * 1.9) < uRate * .95) s += bolt(p, uHit + vec2(0., y0), uTo + vec2(0., y1), f + j * 4.3, abs(uTo.x - uHit.x) * .22 + 8.); }
  vec2 c = (p - (uHit + uTo) * .5) / H; o = vec4(min(E * (s * g + .28 * uRate * g * exp(-dot(c, c) * 7.)), vec3(1.5)) * min(uRate * 2., 1.) * win(u, uPad), 0.);
}`;

  // Портрет в луче: лампа, как проектор, показывает лицо человека, луч мигает, лицо осыпается обратно в неё. uTo — лампа, uHit — середина лица, uRate — радиус
  const FACE = `
float life(float t) { float on = smoothstep(.0, .5, t); float bad = smoothstep(1.55, 1.7, t) * (1. - smoothstep(2.35, 2.5, t)); float f = floor(t * 19.); float b = step(.46, h1(f)) * .8 + .2; return on * mix(1., b, bad); }
float lit(float t) { return max(life(t), 1. - smoothstep(.1, .5, t)); } // само лицо светилось ещё над постером
float gone(float t) { return smoothstep(2.35, 3.05, t); }
`;
  const FS_FACE = FS + FACE + `
void main() {
  float R = uRate, L = life(uT) * (1. - gone(uT)), D = max(uTo.y - uHit.y, 1.), k = clamp((uTo.y - p.y) / D, 0., 1.4), grow = smoothstep(.0, .42, uT); vec2 d = p - uHit;
  float w = mix(R * .30, R * 1.02, pow(k, .9)), x = (p.x - mix(uTo.x, uHit.x, k)) / w, cone = exp(-x * x * x * x * 1.6) * step(p.y, uTo.y + 2.) * smoothstep(grow * 1.4 + .02, grow * 1.4 - .25, k) * (1. - smoothstep(.92, 1.25, k));
  float mote = speck(p / R * 3.2 + vec2(sin(uT) * .3, uT * .9), .07) + .7 * speck(p / R * 6.1 + vec2(uT * .4, uT * 1.7), .09), haze = .65 + .7 * fbm(vec2(x * 2.2, k * 3. + uT * .55));
  vec3 T = mix(uTone, vec3(1.), .25); vec3 l = T * cone * L * (.34 * haze + .8 * mote) * mix(1.3, .7, k);
  float g = gone(uT), a = atan(d.x, -d.y) / TAU + .5, r = length(d), aa = 1. / uPx, open = 1.;
  vec2 q = d / R; float roll = (h1(floor(uT * 12.)) - .5) * .014; q.y += roll * smoothstep(.3, .6, uT);
  float ash = soft(q * 9. + 4.) * .5 + soft(q * 24.) * .3 + .2 * (1. - (q.y * .5 + .5)), left = 1. - smoothstep(g * 1.35 - .10, g * 1.35 + .0, ash) ; left = 1. - left; // снизу вверх рассыпается
  float disc = clamp(.5 - (r - R * open) * uPx, 0., 1.) * left, die = smoothstep(1.55, 2.45, uT); vec3 f = texture(uImg, clamp(q * .5 + .5, 0., 1.)).rgb; float y = dot(f, vec3(.3, .58, .12));
  f = mix(f, vec3(y) * mix(vec3(1.), T, .3), die * .95) * (.35 + .75 * lit(uT) * (1. - gone(uT))) * (1. + .06 * smoothstep(.3, .7, uT) * sin(p.y * 2.2)) * mix(1.08, .82, r / R); f += T * exp(-pow((ash - g * 1.35 + .02) / .035, 2.)) * step(.01, g) * step(g, .99) * .9;
  float fuse = 1. - smoothstep(.75, 2.35, uT), ring = clamp(1.3 + aa - abs(r - R * open - 5.) * uPx * .55, 0., 1.) * step(a, fuse) * open * (1. - step(2.36, uT)); vec2 tip = uHit + vec2(sin((fuse - .5) * TAU), -cos((fuse - .5) * TAU)) * (R + 5.);
  l += T * (.10 * exp(-pow(max(r - R, 0.) / R, 2.) * 5.) * L * open) + T * ring * (.35 + .65 * lit(uT)); float tr = length(p - tip); l += (T * .9 * exp(-tr * tr * .02) + vec3(1.) * exp(-tr * tr * .25)) * step(.76, uT) * step(uT, 2.36) * (.7 + .3 * h1(floor(uT * 30.)));
  vec2 b = (p - uTo) / vec2(R * 1.3, R * .34); l += T * exp(-dot(b, b)) * .5 * L * grow; o = vec4(f * disc + l * (1. - disc * .8), disc);
}`;
  // лицо осыпалось: искры его цвета стягиваются в лампу
  const VS_FACE = HEAD + FACE + `
uniform vec2 uGrid; out vec3 c; out float a;
void main() {
  float i = float(gl_VertexID), r = sqrt(h1(i)) , d = h1(i + .4) * TAU; vec2 q = vec2(cos(d), sin(d)) * r, p = uHit + q * uRate; float t = uT - 2.38 - .42 * (1. - (q.y * .5 + .5)) - .14 * h1(i + 6.), life = .5 + .3 * h1(i + 3.); if (t < 0. || t > life) { gl_Position = vec4(3.); gl_PointSize = 1.; return; }
  float k = t / life, e = k * k * k; vec2 s = vec2(soft(q * 3. + t * 2.) - .5, soft(q * 3. + 7. - t * 2.) - .5); p = mix(p + s * uRate * .9 * k, uTo, e); p.x += sin(k * 5. + i) * uRate * .10 * (1. - k);
  vec3 f = textureLod(uImg, q * .5 + .5, 2.).rgb; c = mix(vec3(dot(f, vec3(.33))) + .1, mix(uTone, vec3(1.), .3), .25 + .75 * k); a = (.9 - .5 * k) * smoothstep(0., .08, k); gl_PointSize = uPx * (1.2 + 2.6 * h1(i + 12.)) * (1. - .3 * k); gl_Position = put(p);
}`;

  // Перемотка: вся сцена — кадр видеокассеты. uImg — сцена, uField — то, что уже нарисовано поверх, uRate — сила, uHit.x — ход ленты
  const FS_TAPE = FS + `
vec3 scene(vec2 q) { q = clamp(q, 0., 1.); vec4 f = texture(uField, vec2(q.x, 1. - q.y)); return texture(uImg, q).rgb * (1. - f.a) + f.rgb; }
void main() {
  float K = uRate, f = floor(uT * 30.), y = u.y, H = uRes.y; vec2 q = u;
  float line = floor(y * 240.), j = (h2(vec2(line, f)) - .5) * .0022, wave = sin(y * 7. + uT * 5.) * .0012, b0 = fract(uHit.x * .9), tear = 0.;
  for (int i = 0; i < 3; i++) { float c = fract(b0 + float(i) * .37), d = abs(y - c); tear += smoothstep(.055 + .03 * float(i == 0), 0., d); } tear = min(tear, 1.);
  q.x += (j + wave + tear * ((h2(vec2(line, f + 3.)) - .5) * .05 + .018)) * K; q.y += (h1(f) - .5) * .0016 * K; float foot = smoothstep(.965, 1., y); q.x += foot * (.05 + .03 * h2(vec2(line, f))) * K;
  float s = .0030 * K; vec3 m = scene(q), c = vec3(scene(q + vec2(s, 0.)).r, m.g, scene(q - vec2(s * 1.3, 0.)).b); c = mix(c, (c + scene(q + vec2(s * 2.4, 0.)) * vec3(1., .25, .6)) / vec3(2., 1.25, 1.6), .45 * K); // цвет на ленте отстаёт от яркости
  float Y = dot(c, vec3(.3, .59, .11)); c = mix(c, mix(vec3(Y), c, .72) * vec3(1.03, 1., 1.06) + .018, K);
  float grain = h2(u * uRes * .5 + f); c += (grain - .5) * .075 * K; c *= 1. - .16 * K * (.5 + .5 * sin(y * H * 1.6)); // строки
  float streak = step(.90, soft(vec2(u.x * 26. + f * 9., line * .9 + f))) * tear + step(.55, soft(vec2(u.x * 70. + f, line))) * foot; c += vec3(.75, .8, .85) * streak * .55 * K; c *= 1. - tear * .18 * K;
  // «назад» в углу, как на экране магнитофона: два треугольника
  vec2 g = (p - vec2(uTo.x, uTo.y)) / 26.; float tri = 0.; for (int i = 0; i < 2; i++) { vec2 z = g - vec2(float(i) * 1.02, 0.); tri = max(tri, step(0., z.x) * step(z.x, .92) * step(abs(z.y), z.x * .62)); } c = mix(c, vec3(.93, .96, 1.), tri * K * (.72 + .28 * step(.5, fract(uT * 1.6))) * step(.12, uT));
  o = vec4(c, 1.) * smoothstep(0., .25, K); if (K < .25) { vec4 z = texture(uField, vec2(u.x, 1. - u.y)); o = mix(z, vec4(c, 1.), smoothstep(0., .25, K)); }
}`;

  // ---------- видеокарта ----------
  let cv = null, gl = null, P = {}, jobs = [], raf = 0, low = false, scale = 1, dead = false;
  const U = {};
  // то же для процессора: огонь с редкими язычками и без дыма, перемотка с одной цветной каймой
  const cheap = f => f.replace(/vec3 m = scene[^\n]*/, 'vec3 m = scene(q), c = vec3(scene(q + vec2(s * 1.8, 0.)).r, m.gb);').replace('i < 14;', 'i < 5;').replace('* .021;', '* .058;').replace('n2 = fbm(vec2(u.x * 26., u.y * 11. + uT * 9.))', 'n2 = n').replace(/float sm = fbm[^\n]*/, 'float sm = 0.;');
  function build() {
    const link = (v, f) => { if (low) f = cheap(f); const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.linkProgram(p); return { p }; };
    P = { burn: link(VS_SHEET, FS_BURN), ember: link(VS_EMBER, FS_EMBER), dust: link(VS_SHEET, FS_DUST), grain: link(VS_GRAIN, FS_GRAIN), shard: link(VS_SHARD, FS_SHARD), flash: link(VS_SHEET, FS_FLASH), volt: link(VS_SHEET, FS_VOLT), spark: link(VS_SPARK, FS_EMBER), grind: link(VS_GRIND, FS_EMBER), slot: link(VS_SHEET, FS_SLOT),
      genie: link(VS_GENIE, FS_GENIE), suck: link(VS_SHEET, FS_SUCK), arc: link(VS_SHEET, FS_ARC), face: link(VS_SHEET, FS_FACE), motes: link(VS_FACE, FS_GRAIN), tape: link(VS_SHEET, FS_TAPE) };
    U.none = gl.createVertexArray();
  }
  // программы собираются заранее и в фоне: спрашиваем об ошибках только при первом рисовании
  function use(name) {
    const q = P[name];
    if (!q.u) {
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getAttachedShaders(q.p).map(h => gl.getShaderInfoLog(h)).join('\n') || gl.getProgramInfoLog(q.p)}`);
      q.u = {}; for (let i = 0, n = gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(q.p, i).name; q.u[a] = gl.getUniformLocation(q.p, a); }
    }
    gl.useProgram(q.p); return q.u;
  }
  function open() {
    if (cv || dead) return Boolean(gl);
    cv = Object.assign(document.createElement('canvas'), { className: 'fx-layer', ariaHidden: 'true' }); cv.hidden = true;
    gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) { dead = true; return false; }
    low = typeof Lantern !== 'undefined' && Lantern.kind() === 'cpu'; // рисует процессор: мельче картинка и меньше частиц
    (document.querySelector('#room') || document.body).append(cv); build(); size();
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); Fx.stop(); });
    cv.addEventListener('webglcontextrestored', () => { build(); size(); });
    return true;
  }
  function size() {
    if (!cv) return;
    const lite = document.documentElement.classList.contains('fx-lite');
    scale = low ? Math.min(0.6, Math.sqrt(4.4e5 / (innerWidth * innerHeight))) : lite ? 1 : Math.min(devicePixelRatio || 1, 2, Math.sqrt(5e6 / (innerWidth * innerHeight)));
    cv.width = Math.round(innerWidth * scale); cv.height = Math.round(innerHeight * scale);
  }
  addEventListener('resize', size);

  // ---------- заготовки ----------
  const rand = seed => { let s = Math.floor(seed * 1e6) % 2147483646 + 1; return () => (s = s * 48271 % 2147483647) / 2147483647; };
  function texture(src, mip) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (src) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); if (mip) gl.generateMipmap(gl.TEXTURE_2D); }
    return t;
  }
  // когда фронт дойдёт до каждой точки: 0 — сразу, 1 — в конце
  function field(kind, R) {
    const W = 96, H = 144, d = new Float32Array(W * H), G = 64, g = Float32Array.from({ length: G * G }, R), sm = x => x * x * (3 - 2 * x);
    const n = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = sm(x - i), b = sm(y - j), q = (p, r) => g[((r % G + G) % G) * G + (p % G + G) % G]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
    const side = R() < 0.5, hits = kind === 'burn' ? [[0.18 + 0.64 * R(), 0.62 + 0.3 * R(), 0], [side ? 0.02 : 0.98, 0.25 + 0.4 * R(), 0.22 + 0.12 * R()]] : [];
    let lo = 9, hi = -9;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, v = (y + 0.5) / H, m = n(u * 4 + 9, v * 6) * 0.55 + n(u * 9, v * 13.5 + 5) * 0.28 + n(u * 21 + 3, v * 31) * 0.17;
      const f = kind === 'burn' ? Math.min(...hits.map(([a, b, late]) => late + Math.hypot((u - a) * 0.75, v - b))) + (m - 0.5) * 0.55 : (1 - u) * 0.66 + v * 0.16 + (m - 0.5) * 0.7;
      d[y * W + x] = f; lo = Math.min(lo, f); hi = Math.max(hi, f);
    }
    for (let i = 0; i < d.length; i++) d[i] = (d[i] - lo) / (hi - lo);
    const t = texture(null); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, W, H, 0, gl.RED, gl.FLOAT, d); return t;
  }
  // осколки: от удара расходятся лучи, их пересекают кольца, как на настоящем стекле. Углы общие у соседей, поэтому щелей нет
  function shards(R, hit, aspect) {
    const out = [], rays = low ? 9 : 14, rings = [0, 0.05, 0.12, 0.22, 0.36, 0.55, 0.85, 1.6], A = Array.from({ length: rays }, (_, i) => (i + 0.75 * (R() - 0.5)) / rays * Math.PI * 2);
    const V = rings.map((r, j) => A.map((a, i) => { const q = !j ? 0 : r * (0.72 + 0.56 * R()), b = a + (j > 1 ? (R() - 0.5) * 0.22 : 0); return [hit[0] + Math.cos(b) * q / aspect, hit[1] + Math.sin(b) * q]; }));
    const cut = (c, ax, k, up) => c.flatMap((a, i) => { const b = c[(i + 1) % c.length], sa = (a[ax] - k) * up, sb = (b[ax] - k) * up, t = sa / (sa - sb), m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; return [...(sa <= 0 ? [a] : []), ...(sa <= 0 !== sb <= 0 ? [m] : [])]; });
    const add = c => {
      for (const [ax, k, up] of [[0, 1, 1], [0, 0, -1], [1, 1, 1], [1, 0, -1]]) if (c.length) c = cut(c, ax, k, up);
      if (c.length < 3) return;
      const m = c.reduce((a, v) => [a[0] + v[0] / c.length, a[1] + v[1] / c.length], [0, 0]), r = [R(), R(), R(), R()];
      c.forEach((a, i) => { for (const [v, e] of [[m, 1], [a, 0], [c[(i + 1) % c.length], 0]]) out.push(...v, ...m, ...r, e); });
    };
    for (let j = 0; j + 1 < V.length; j++) for (let i = 0; i < rays; i++) {
      const k = (i + 1) % rays, [a, b, c, d] = [V[j][i], V[j + 1][i], V[j + 1][k], V[j][k]];
      if (!j) add([a, b, c]); else if (j > 2 && R() < 0.55) { if (R() < 0.5) { add([a, b, c]); add([a, c, d]); } else { add([a, b, d]); add([b, c, d]); } } else add([a, b, c, d]);
    }
    const vao = gl.createVertexArray(), vbo = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.STATIC_DRAW);
    [[4, 0], [4, 16], [1, 32]].forEach(([s, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, 36, o); });
    return { vao, vbo, n: out.length / 9 };
  }

  // ---------- кадр ----------
  const PAD = { burn: [0.9, 0.7, 0.9, 0.4], flash: [1.4, 0.8, 1.4, 0.8], volt: [1.2, 0.6, 1.2, 0.6], suck: [1.6, 1, 1.6, 1] };
  const angles = s => { if (s.q) return s.q; const r = typeof s.rect === 'function' ? s.rect(s.now || 0) : s.rect, x = r.left + r.width, y = r.top + r.height; return [r.left, r.top, x, r.top, r.left, y, x, y]; };
  function common(u, s, t, job) {
    const q = angles(s), w = Math.hypot(q[2] - q[0], q[3] - q[1]), h = Math.hypot(q[4] - q[0], q[5] - q[1]);
    gl.uniform2f(u.uRes, innerWidth, innerHeight); gl.uniform4f(u.uA, q[0], q[1], q[2], q[3]); gl.uniform4f(u.uB, q[4], q[5], q[6], q[7]); gl.uniform2f(u.uSize, w, h);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uSeed, s.seed * 97); gl.uniform1f(u.uPx, scale); gl.uniform1f(u.uRate, RATE[job.kind] || 0); gl.uniform1f(u.uLit, s.lit ?? 1); gl.uniform1f(u.uFar, s.far ?? 1); gl.uniform3fv(u.uTone, job.tone); gl.uniform2fv(u.uHit, s.hit || [0.5, 0.5]);
    const to = job.to || { x: (q[0] + q[6]) / 2, y: (q[1] + q[7]) / 2 }; gl.uniform2f(u.uTo, to.x, to.y);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.field || null); gl.uniform1i(u.uField, 1); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex || null); gl.uniform1i(u.uImg, 0);
    return { w, h };
  }
  function sheet(name, s, t, job, pad = PAD[name] || [0, 0, 0, 0], more) { const u = use(name); gl.bindVertexArray(U.none); common(u, s, t, job); gl.uniform4fv(u.uPad, pad); more?.(u); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  function dots(name, s, t, job, n, more, copies = 1) { const u = use(name); gl.bindVertexArray(U.none); const z = common(u, s, t, job); more?.(u, z); gl.drawArraysInstanced(gl.POINTS, 0, n, copies); }
  const few = n => Math.round(low ? n * 0.3 : n);
  const DRAW = {
    burn(s, t, j) { sheet('burn', s, t, j); dots('ember', s, t, j, few(260)); },
    dust(s, t, j) {
      sheet('dust', s, t, j);
      const q = angles(s), w = Math.hypot(q[2] - q[0], q[3] - q[1]), gx = Math.round(Math.min(low ? 46 : 160, w * scale / 1.8)), gy = Math.round(gx * 1.5);
      dots('grain', s, t, j, gx * gy, u => gl.uniform2f(u.uGrid, gx, gy));
    },
    glass(s, t, j) {
      const u = use('shard'); common(u, s, t, j); gl.bindVertexArray(s.mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, s.mesh.n); if (t < 1) sheet('flash', s, t, j);
    },
    volt(s, t, j) { sheet('volt', s, t, j); const q = angles(s); dots('spark', s, t, j, few(90), u => { gl.uniform2f(u.uFrom, (q[0] + q[6]) / 2, (q[1] + q[7]) / 2); gl.uniform1f(u.uAt, 0.62); }, 6); },
    pull(s, t, j) { const u = use('genie'), g = low ? [10, 15] : [22, 33]; gl.bindVertexArray(U.none); common(u, s, t, j); gl.uniform2fv(u.uGrid, g); gl.drawArrays(gl.TRIANGLES, 0, g[0] * g[1] * 6); sheet('suck', s, t, j); },
    arc(s, t, j) { sheet('arc', s, t, j, [1.4, 0.5, 1.4, 0.5], u => { gl.uniform2f(u.uHit, s.a[0], s.a[1]); gl.uniform2f(u.uTo, s.b[0], s.b[1]); gl.uniform1f(u.uRate, s.power(t)); }); },
    grind(s, t, j) { const f = u => gl.uniform2f(u.uHit, s.half, 1); sheet('slot', s, t, j, [1, 0.5, 1, 0.5], f); dots('grind', s, t, j, few(300), f, 7); },
    face(s, t, j) { const f = u => { const [x, y, r] = s.face(t); gl.uniform2f(u.uHit, x, y); gl.uniform1f(u.uRate, r); }; sheet('face', s, t, j, [0, 0, 0, 0], f); if (t > 2.3) dots('motes', s, t, j, few(1500), f); },
    tape(s, t, j) {
      // сцена и всё, что нарисовано поверх неё, — картинками: плёнка портит их вместе
      const src = s.from(j.frame); if (!src) return; gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.bindTexture(gl.TEXTURE_2D, s.field); gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 0, 0, cv.width, cv.height, 0);
      sheet('tape', s, t, j, [0, 0, 0, 0], u => { gl.uniform1f(u.uRate, s.power(t)); gl.uniform2f(u.uHit, s.run(t), 0); gl.uniform2f(u.uTo, s.x, s.y); });
    },
  };
  function draw(now) {
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const j of [...jobs].sort((a, b) => (a.kind === 'tape') - (b.kind === 'tape'))) {
      const real = (now - j.start) / 1000 * j.speed, t = j.clock ? j.clock(real) : real > j.len ? null : real;
      if (t === null) { drop(j); continue; }
      j.frame = now;
      for (const s of j.spots) { s.now = real; DRAW[j.kind](s, t, j); }
    }
  }
  let drawn = 0;
  function frame(now) {
    raf = 0; if (!jobs.length || gl.isContextLost()) return hide();
    if (low && now - drawn < 30 && jobs.some(j => j.kind === 'tape')) { raf = requestAnimationFrame(frame); return; } // плёнке хватает 30 кадров, а процессору легче
    drawn = now; draw(now); if (jobs.length) raf = requestAnimationFrame(frame); else hide();
  }
  function hide() { if (cv) cv.hidden = true; }
  function drop(j) {
    if (!jobs.includes(j)) return; jobs = jobs.filter(x => x !== j);
    for (const s of j.spots) { for (const t of [s.tex, s.field]) if (t) gl.deleteTexture(t); if (s.mesh) { gl.deleteBuffer(s.mesh.vbo); gl.deleteVertexArray(s.mesh.vao); } }
    j.done?.();
  }
  const lampTone = () => { const c = getComputedStyle(document.documentElement).getPropertyValue('--lamp').trim(); return /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : [1, 1, 1]; };

  function play(kind, spots, opt = {}) {
    if (!open() || gl.isContextLost()) return null;
    const j = { kind, speed: 1, len: LEN[kind], tone: lampTone(), ...opt, start: performance.now() };
    j.spots = spots.map(s => {
      const seed = s.seed ?? Math.random(), R = rand(seed + 0.01), k = { ...s, seed, tex: s.src ? texture(s.src, true) : null };
      if (kind === 'burn' || kind === 'dust') k.field = field(kind, R);
      if (kind === 'glass') { k.hit = [0.3 + 0.4 * R(), 0.3 + 0.35 * R()]; const q = angles(k); k.mesh = shards(R, k.hit, Math.hypot(q[2] - q[0], q[3] - q[1]) / Math.hypot(q[4] - q[0], q[5] - q[1])); }
      if (kind === 'tape') { k.tex = texture(null); k.field = texture(null); }
      return k;
    });
    j.stop = () => { drop(j); if (!jobs.length) { hide(); cancelAnimationFrame(raf); raf = 0; } };
    jobs.push(j); cv.hidden = false; draw(performance.now()); // первый кадр сразу: постер на сцене сейчас спрячут, и место не должно мигнуть
    if (!raf) raf = requestAnimationFrame(frame);
    return j;
  }
  // по программе за раз и не на прокруте: сборка всех сразу задержала бы кадр
  function warm(quiet = () => true) {
    if (!open()) return; const names = Object.keys(P).filter(n => !P[n].u); if (!names.length) return;
    const par = gl.getExtension('KHR_parallel_shader_compile'), n = names.find(x => !par || gl.getProgramParameter(P[x].p, par.COMPLETION_STATUS_KHR));
    if (n && quiet() && !gl.isContextLost()) try { use(n); } catch (e) { console.error(e); dead = true; return; }
    setTimeout(warm, 60, quiet);
  }
  return { LEN, play, warm, ok: () => !dead && open(), stop() { for (const j of [...jobs]) j.stop(); }, busy: () => jobs.length > 0 };
})();
window.Fx = Fx;
