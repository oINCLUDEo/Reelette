/* Фонарь: то же колесо, но объёмное. Постеры стоят кольцом на подносе, в середине лампа. WebGL2, без библиотек.
   Прокрут, угол, порядок и доли считает Wheel (wheel.js подключить раньше), здесь только картинка — поэтому у всех на экране одно и то же.

   const wheel = new (Lantern.ok() ? Lantern : Wheel)(canvas, { onTick, onCurrent, onSlow, onPick });
     Холст любого размера, обычно во весь экран (position: fixed; width: 100%; height: 100%). Пока ничего не движется, кадры не рисуются.
     Мышь и палец холст слушает сам: тянуть — крутить кольцо с инерцией, нажать — onPick(item, front); front — тот, что под меткой.
     Без onPick нажатый постер сам подъезжает к метке. Остальное — как у Wheel: setItems, setAngle, spin, land, curId, speed, currentIndex().
     До первого setItems холст тёмный, как зал. С первым набором (и пустым тоже) кольцо проявляется целиком, фильмы стоят цветными карточками,
     постеры проступают поверх них, когда загрузятся.
     ready — обещание: первый набор уже на экране. У плоского Wheel его нет, await wheel.ready там проходит сразу. Во вкладке в фоне кадров нет,
     обещание исполнится, когда её откроют.

   Место. Координаты холста в CSS-пикселях; каждый вызов — новая цель, сцена доезжает пружиной.
     layout({ cx, bottom, width, frontHeight, top })
       cx, width    середина и ширина кольца. Открылась панель — передайте середину и ширину свободного места
       bottom       низ метки: всё важное в сцене выше, название ставьте сразу под ним
       frontHeight  желаемая высота постера под меткой; если он закрыл бы лампу, будет меньше
       top          выше этой линии дальние постеры не поднимаются
     Что не передано, остаётся прежним. При смене размера окна вызовите снова. Без layout() сцена встаёт сама.

   Свет. light(mode, spot)
     'rest'    дежурный: всё видно, лампа тлеет
     'spin'    темнеет от краёв к лампе, лампа горит. При прокруте включается сам
     'focus'   горит только фильм под меткой. Включается сам, когда кольцо встало, и ждёт следующего вызова
     'winner'  кольцо ушло в темноту, на полу мягкий свет. spot { x, bottom, width } — где стоит постер, если его показывает страница:
                 тогда спрячьте его здесь, hide(id), и в темноте не останется ни одного постера
     'dim'     кольцо отступило и притихло: открыта карточка фильма
     'ember'   темнота, лампа еле тлеет: заставки выбывания
     'dusk'    полумрак, видно всех: тишина перед «Щелчком»
     spark(x, y)  искра с экрана (середина кнопки «Крутить») летит в лампу 300 мс; кольцо ждёт её (wait в wheel.js spin)
     tone('#FFB02E')  цвет лампы, метки и шкалы. readColors() сам берёт его из --lamp

   Фильмы.
     turnTo(id)        подвести фильм к метке, только на этом экране; сбросит новый угол с сервера. После прокрута доли меняются, и под
                       метку может встать сосед победителя: чтобы остался он — turnTo(победитель)
     spotlight(ids)    эти фильмы горят, остальные тише; null — как обычно
     hide(id)          не рисовать постер (или список), пока вместо него летит элемент страницы; hide(null) вернуть
     rect(id)          где постер сейчас: { left, top, width, height } в координатах окна; под меткой он ровный, 2:3, скругление 4,5 % ширины
     rect(id, true)    где он встанет под меткой, когда сцена успокоится
     hit(x, y)         фильм в этой точке окна
     shot(id)          постер под меткой картинкой, ровно таким, каким он сейчас на экране; corners(id) — четыре его угла в окне (modes/fx.js)
     pin(on, id)       держать кольцо на фильме id: его место не закрывается, даже когда он выбыл; kept — выбывшие, которые ещё стоят (ждут своей пыли)
     setPair({id: 1})  «Двойной вылет»: эти двое стоят крупно по обе стороны метки; число — яркость; null — отпустить
     blink(ms)         вспышка в темноте
     front(id)         какой фильм стоит под меткой, пока колесо не крутится; без него — тот, на который приходится угол сервера
     hold(angle)       вести кольцо вручную (прокрутка главной), hold(null) — отпустить
     lite(on)          лёгкий режим: обычная чёткость, без отражений и цвета на полу. html.fx-lite включает его сразу
     settle()          поставить всё на места без движения

   Отделка. У фильма поле finish: 'gold' золотой кант, 'foil' голографическая фольга, 'neon' светящийся контур цвета color, 'frost' иней.
     Блики зависят от поворота постера, поэтому бегут, когда кольцо крутится. Для постеров страницей то же самое — .fin-* в nicks.css.
   Зима. snow(true): на верхних краях постеров лежит снег. С прокрутом он слетает (хлопья рисует season.js), после — нападает снова */
const Lantern = (() => {
  const TAU = Math.PI * 2;
  const RB = 1.07, RF = 1.02;    // край подноса (кольцо постеров — радиус 1) и место постера под меткой
  const LR = 0.17, LH = 0.03;     // лампа: радиус и высота купола
  const FLOATS = 20, LEVELS = 6;
  const SHOW = 30;               // столько постеров стоит на подносе разом. Фильмов больше — остальные подаются сзади из-под стола
  const GLIDE = 0.75;            // пружина, которой соседи занимают место выбитого, а кольцо подводит следующего к метке
  const FINISH = { gold: 1, foil: 2, neon: 3, frost: 4 };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const near = x => x - Math.round(x); // короткий путь по кругу, в оборотах

  class Spring { // точное решение, поэтому цель меняется на лету: место и скорость продолжаются
    constructor(x, r = 0.6, eps = 1e-4) { this.x = this.t = x; this.v = 0; this.r = r; this.b = 0; this.eps = eps; }
    to(t, r) { this.t = t; if (r) this.r = r; }
    snap(x = this.t) { this.x = this.t = x; this.v = 0; }
    step(dt) {
      const y = this.x - this.t, v = this.v;
      if (Math.abs(y) < this.eps && Math.abs(v) < this.eps * 8) { this.x = this.t; this.v = 0; return false; }
      const w = TAU / this.r, z = 1 - this.b;
      if (z >= 1) { const a = v + w * y, e = Math.exp(-w * dt); this.x = this.t + (y + a * dt) * e; this.v = (v - w * a * dt) * e; }
      else {
        const d = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(d * dt), s = Math.sin(d * dt), B = (v + z * w * y) / d;
        this.x = this.t + e * (y * c + B * s); this.v = e * ((B * d - z * w * y) * c - (y * d + z * w * B) * s);
      }
      return true;
    }
  }

  // ---- шейдеры ----
  // мир: кольцо радиуса 1 на плоскости y = 0. Камера приподнята, но смотрит горизонтально, а кадр сдвинут вниз, как у объектива
  // для съёмки зданий: вертикали остаются вертикалями, постер под меткой — ровный прямоугольник. Свет линейный, в sRGB переводим в конце
  const COMMON = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform vec4 uCam;   // середина кольца на экране, фокус, расстояние
uniform vec2 uEye;   // высота камеры, толщина подноса
uniform vec3 uRes;   // ширина, высота, точек на пиксель
uniform vec4 uLight; // дежурный свет, его яркость, лампа, внимание к фильму под меткой
uniform vec3 uTone;
uniform vec3 uHall;  // цвет зала из --hall: 1 — яркость #141414, оттенок свой у каждой темы
const float TAU = 6.2831853, RB = ${RB}, LR = ${LR}, LH = ${LH};
vec2 pixel() { return vec2(gl_FragCoord.x, uRes.y * uRes.z - gl_FragCoord.y) / uRes.z; }
vec3 ray(vec2 p) { return vec3(p.x - uCam.x, uCam.y - p.y - uCam.z * uEye.x / uCam.w, -uCam.z); }
vec3 eye() { return vec3(0., uEye.x, uCam.w); }
// дежурный свет гаснет от краёв экрана к лампе и от неё же разгорается
float hall(vec2 p) { float d = length((p - uCam.xy) / (uRes.xy * vec2(.72, .9))); return smoothstep(0., 1., (uLight.x * 1.9 - d) / .9) * uLight.y; }
vec3 enc(vec3 c) { c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;
  const VS_ROOM = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
  const FS_ROOM = COMMON + `
uniform sampler2D uRing; uniform vec4 uSpot; uniform vec4 uWords; uniform float uSeen, uSmear, uSoft, uShow, uFloor, uPart; out vec4 o;
vec3 film(float u, float v, float lod) { vec4 t = textureLod(uRing, vec2(u, v), lod); return t.rgb + (1. - t.a) * uTone * .05; }
// свет лампы проходит сквозь постеры, как сквозь слайды, и ложится на пол их цветами
vec3 thrown(vec3 q) {
  float r = max(length(q.xz), 1.), a = atan(q.x, q.z);
  float z = a / TAU * uPart, h = .06 + .9 * (1. - 1. / r), l = uSoft + 3. * smoothstep(1., 2., r) + uSmear;
  // фильмов больше, чем мест: сзади встречаются разные, и цвет сторон к стыку сводится, иначе на полу виден шов
  vec3 c = mix(film(z - uSeen, h, l), film(-z - uSeen, h, l), .5 * step(uPart, .999) * smoothstep(2.3, 3.1416, abs(a)));
  float y = dot(c, vec3(.3, .5, .2)); c = max(mix(vec3(y), c, 1.5), 0.); c = mix(c, uTone * y * 1.6, uSmear * .2);
  return c * (1. - uLight.w) / (1. + uSmear * .3) * smoothstep(3., 1.05, r) / (1. + 16. * (r - 1.) * (r - 1.) + 3. * (r - 1.));
}
void main() {
  float TH = uEye.y; vec2 p = pixel(); vec3 cam = eye(), d = ray(p), V = normalize(d);
  float down = max(-d.y, 1e-3), px = 1. / uRes.z, H = hall(p), lamp = uLight.z;
  vec3 T = uTone * min(1., .5 / max(dot(uTone, vec3(.3, .6, .1)), .01)); // белая лампа вдвое ярче цветных: стол она освещает не сильнее их
  vec3 P = cam + d * (cam.y / down), G = cam + d * ((cam.y + TH) / down);
  float r = length(P.xz), rg = length(G.xz), ar = fwidth(r) + 1e-5;
  vec2 far = (p - vec2(uCam.x, uCam.y)) / max(uRes.x, uRes.y);

  // пол: у краёв ровно цвет зала, под подносом чуть светлее, у самого борта — тень
  vec3 col = uHall * (mix(.0037, .0070, H) + .0125 * H * exp(-dot(far, far) * 16.));
  col *= 1. - .72 * exp(-max(rg - RB, 0.) * 11.) * uShow;
  if (d.y < 0. && uFloor > 0. && lamp > .2 && uLight.w < .99 && rg > RB - .02) {
    vec2 w = (p - uWords.xy) / uWords.zw;
    col += thrown(G) * lamp * lamp * smoothstep(.2, .9, lamp) * uShow * uFloor * .62 * (1. - .86 * exp(-dot(w, w))) * smoothstep(RB - .01, RB + .05, rg);
  }

  // борт: прямой цилиндр, виден только спереди
  float A = dot(d.xz, d.xz), B = cam.z * d.z, D = B * B - A * (cam.z * cam.z - RB * RB);
  if (D > 0.) {
    float t = (-B - sqrt(D)) / A, y = cam.y + t * d.y, py = t * px; vec2 n = (cam.xz + t * d.xz) / RB;
    float m = smoothstep(-TH - py, -TH, y) * smoothstep(py, 0., y), k = -y / TH;
    vec3 w = uHall * .0155 * H * (.55 + .45 * n.y) * mix(1., .35, k) + uTone * lamp * .006 * (1. - k);
    col = mix(col, w, m * uShow);
  }

  // столешница: матовая, с мягким отсветом потолка; лампа освещает её изнутри кольца
  float top = 1. - smoothstep(RB - ar, RB, r);
  if (d.y < 0. && top > 0.) {
    vec3 R = vec3(V.x, -V.y, V.z), box = R - normalize(vec3(-.25, .42, -.87));
    vec3 c = uHall * .0165 * H * (.8 + 1.5 * exp(-dot(box, box) * 5.));
    float q = r / LR;
    c += mix(T, vec3(.6), .18) * lamp * (.30 / (1. + .62 * q * q * q) + .010) * smoothstep(1.35, .4, r);
    if (r > 1. && uFloor > 0. && lamp > .1) c += thrown(P) * lamp * smoothstep(.1, .9, lamp) * .32 * smoothstep(1., 1.02, r);
    // паз, в котором стоят постеры, и тонкая фаска по краю
    float g = abs(r - 1.) - .0022; c *= 1. - .5 * (1. - smoothstep(0., ar * 1.2, g));
    c += (uHall * .05 * H + uTone * lamp * .05) * smoothstep(ar * 2.6, ar * .6, abs(r - RB + ar * 1.4)) * (.35 + .65 * smoothstep(-1., 1., P.z / RB));
    float gap = abs(r - LR - .004) - .0025; c *= 1. - .85 * (1. - smoothstep(0., ar * 1.2, gap)) * (1. - .85 * smoothstep(.3, 1., lamp)); // щель: стекло утоплено в поднос
    col = mix(col, c, top * uShow);
  }

  // купол из матового стекла: в покое тлеет, в прокруте горит
  vec3 e = vec3(LR, LH, LR), co = cam / e, dd = d / e;
  float a2 = dot(dd, dd), b2 = dot(co, dd), cc = dot(co, co) - 1., h2 = b2 * b2 - a2 * cc;
  vec2 gr = 2. * vec2(b2 * co.x - cc * dd.x, b2 * co.y - cc * dd.y) / e.xy; float edge = clamp(h2 / (length(gr) * px), 0., 1.);
  if (h2 > 0.) {
    vec3 h = cam + d * ((-b2 - sqrt(h2)) / a2);
    if (h.y > 0.) {
      vec3 n = normalize(h / (e * e)); float f = max(dot(n, -V), 0.), L = clamp(lamp, 0., 1.6);
      // матовое стекло светится почти ровно, к краю чуть гуще
      float e0 = length(h.xz) / LR, glass = (1. - .5 * e0 * e0 * e0) * mix(.45 + .7 * exp(-e0 * e0 * 2.4), 1., smoothstep(.3, .9, L));
      vec3 rim = pow(uTone, vec3(1.35)), hot = mix(mix(rim, mix(uTone, vec3(1.), .22), exp(-e0 * e0 * 5.)), mix(uTone, vec3(1.), .78), smoothstep(.3, 1., L));
      vec3 c = mix(rim, hot, glass) * glass * pow(L, .62) * 1.15 + uHall * H * (.007 + .024 * pow(1. - f, 2.));
      if (P.z > 0.) edge = min(edge, 1. - smoothstep(LR - ar, LR, r)); // спереди купол кончается у столешницы
      col = mix(col, c, edge * uShow);
    }
  }

  // победитель: пятно света на полу по оси постера и слабое сияние за ним
  if (uSpot.w > .002) {
    float z = uSpot.z; vec2 q = (p - uSpot.xy - vec2(0., z * .05)) / vec2(z * 1.02, z * .17), b = (p - uSpot.xy + vec2(0., z * .7)) / (z * 1.25);
    vec3 t = film(-uSeen, .4, 8.); t = mix(t / max(max(t.r, max(t.g, t.b)), .06), mix(uTone, vec3(1.), .35), .55);
    col += t * (.085 * exp(-dot(q, q) * 1.25) + .020 * exp(-dot(b, b) * 1.6)) * uSpot.w;
  }
  o = vec4(enc(col) + (noise(gl_FragCoord.xy) + noise(gl_FragCoord.yx + 7.) - 1.) / 255., 1.);
}`;
  // всё остальное — прямоугольники в пространстве одним вызовом: основание C, половина ширины U, высота V
  const VS_CARD = COMMON.replace(/vec2 pixel[^]*/, '') + `
layout(location=0) in vec3 C; layout(location=1) in vec3 U; layout(location=2) in vec3 V; layout(location=3) in vec4 M; layout(location=4) in vec4 L; layout(location=5) in vec3 K;
uniform float uFlat; out vec2 q; flat out vec4 vM; flat out vec4 vL; flat out vec3 vK; flat out float vA; // vA — куда повёрнут: от −1 до 1
void main() {
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1); vM = M; vL = L; vK = K; vA = U.z / max(length(U.xz), 1e-4);
  vec3 p = C + U * (q.x * 2. - 1.) + V * q.y;
  if (uFlat > .5) { gl_Position = vec4(p.xy * 2. - 1., 0., 1.); return; }
  bool flatOn = K.z > 5.5 && K.z < 7.5; float w = flatOn ? 1. : uCam.w - p.z;
  vec2 s = flatOn ? p.xy : uCam.xy + uCam.z * vec2(p.x / w, (uEye.x - p.y) / w - uEye.x / uCam.w);
  gl_Position = vec4((s / uRes.xy * 2. - 1.) * vec2(w, -w), 0., w);
}`;
  const FS_CARD = COMMON + `
in vec2 q; flat in vec4 vM; flat in vec4 vL; flat in vec3 vK; flat in float vA;
uniform sampler2DArray uFilms; uniform sampler2D uRing, uBig; uniform float uBlur; uniform vec2 uCrop; out vec4 o;
float box(vec2 p, vec2 b, float r) { vec2 e = abs(p) - b + r; return length(max(e, 0.)) + min(max(e.x, e.y), 0.) - r; }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(noise(i), noise(i + vec2(1., 0.)), f.x), mix(noise(i + vec2(0., 1.)), noise(i + 1.), f.x), f.y); }
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0., 2., 1.) / 3.) * 6. - 3.) - 1., 0., 1.); }
// отделка: kind — какая и оттенок неона в дробной части; d — до края в долях ширины (внутри < 0)
vec3 finish(vec3 c, float kind, vec2 p, float d, float day, float lamp) {
  float light = day * .9 + lamp;
  if (kind < 2.) {
    float s = p.x * .55 + p.y * .35 + vA * 1.3, g = pow(.5 + .5 * sin(s * 7.), 3.), a = fwidth(d);
    return mix(c, mix(vec3(.30, .15, .025), vec3(1., .80, .38), .28 + .72 * g) * light * 1.05, smoothstep(-.034 - a, -.034, d));
  }
  if (kind < 3.) {
    float s = p.x * .8 - p.y * .45 + vA * 1.6, band = pow(.5 + .5 * sin(s * 6.2832), 2.), y = dot(c, vec3(.3, .5, .2));
    vec2 cell = fract(p * 110.) - .5; float dust = step(.985, noise(floor(p * 110.))) * smoothstep(.5, .1, length(cell)) * pow(.5 + .5 * sin(s * 25. + noise(floor(p * 110.) + 3.) * 6.28), 6.);
    vec3 h = .5 + .5 * cos(6.2832 * (s * 1.4 + p.y * .6 + vec3(0., .33, .67)));
    return c + (h * h * band * (.10 + .30 * sqrt(y)) + dust * .5) * light + h * smoothstep(-.02, -.006, d) * .25 * light;
  }
  if (kind < 4.) {
    float f = fract(kind); vec3 n = f > .99 ? mix(uTone, vec3(1.), .1) : mix(hue(f / .98), vec3(1.), .06); n *= n;
    float e = d + .018, on = max(vL.z, 0.) * (.35 + .65 * clamp(day + lamp, 0., 1.));
    return c * (1. - .55 * smoothstep(-.10, .0, d)) + (n * (1.25 * exp(-e * e * 9000.) + .35 * exp(-abs(e) * 34.)) + vec3(.55) * exp(-e * e * 26000.)) * on;
  }
  float n = soft(p * 9.) * .5 + soft(p * 21.) * .32 + soft(p * 47.) * .18, m = smoothstep(.0, .34, n * .34 + d * 1.15 + .02), ice = pow(soft(p * vec2(60., 34.) + n * 8.), 3.);
  return mix(c, vec3(.60, .76, .95) * (.55 + .75 * ice) * light, m * .82);
}
void main() {
  float k = vK.z; vec2 S = vK.xy;
  if (k < -.5) { // снег на верхнем крае. vM.x — чей (форма у каждого своя), vM.y — сколько намело
    float x = q.x, s = vM.x * 7.31, wide = smoothstep(0., .2, x) * smoothstep(1., .8, x);
    float low = .20 - .13 * soft(vec2(x * 9. + s, 9.)) * vM.y * wide, top = low + (.16 + .40 * soft(vec2(x * 5. + s, 1.)) + .16 * soft(vec2(x * 17. + s, 4.))) * sqrt(wide) * vM.y, a = fwidth(q.y);
    float m = smoothstep(top + a, top - a, q.y) * smoothstep(low - a, low + a, q.y) * vL.z * smoothstep(0., .15, vM.y); if (m <= 0.) discard;
    float h = clamp((q.y - low) / max(top - low, .05), 0., 1.);
    vec3 c = mix(vec3(.34, .42, .56), vec3(.93, .96, 1.), smoothstep(.0, .75, h)) * (vL.x * hall(pixel()) * 1.05 + vL.y * mix(vec3(1.), uTone, .3));
    o = vec4(enc(c), 1.) * m;
  } else if (k < .5) { // постер. vM: слой, сколько ушло в пол, доля крупной картинки; vL: дежурный свет, лампа, видимость, подсветка
    float v = mix(vM.y, 1., q.y); vec2 e = vec2(q.x - .5, v - .5) * S;
    float d = box(e, S * .5, S.x * .045), a = fwidth(d), m = 1. - smoothstep(-a * 1.25, 0., d);
    if (m <= 0.) discard;
    vec3 t = texture(uFilms, vec3(q.x, 1. - v, vM.x)).rgb;
    if (vM.z > 0.) t = mix(t, texture(uBig, (vec2(q.x, 1. - v) - .5) * uCrop + .5).rgb, vM.z);
    vec3 warm = mix(vec3(1.), uTone / max(uTone.r, max(uTone.g, uTone.b)), .22);
    vec3 c = t * (vL.x * hall(pixel()) + vL.y * warm * (1.12 - .24 * v));
    c += smoothstep(-a * 2.4, -a * .9, d) * (.035 * vL.x * uLight.y + .10 * vL.y) * vL.w;
    if (vM.w > .5) c = finish(c, vM.w, e / S.x, d / S.x, vL.x * hall(pixel()), vL.y);
    o = vec4(enc(c), 1.) * m * vL.z;
  } else if (k < 1.5) { // отражение в столешнице: чем дальше от края постера, тем мягче
    vec2 p = pixel(); vec3 d = ray(p), P = eye() + d * (uEye.x / max(-d.y, 1e-3)); float r = length(P.xz), v = q.y * vM.z + vM.y;
    float m = smoothstep(RB - .004, RB - .012, r) * smoothstep(.0, .04, q.x) * smoothstep(1., .96, q.x) * pow(1. - q.y, 2.2) * vL.z;
    vec3 c = texture(uFilms, vec3(q.x, 1. - v, vM.x), .6 + 4.5 * q.y).rgb * (vL.x * hall(p) + vL.y);
    o = vec4(enc(c * vL.w) * m, m * .55);
  } else if (k < 2.5) { // тень у основания
    vec2 e = q * 2. - 1.; o = vec4(0., 0., 0., exp(-dot(e, e) * 2.4) * (1. - smoothstep(.75, 1., max(abs(e.x), abs(e.y)))) * vL.x);
  } else if (k < 3.5) { // дуга шкалы на борту. vM: где этот кусок внутри дуги, половина дуги; vL: горит, видна, яркость в покое
    vec2 e = vec2(vM.x + (q.x - .5) * S.x, (q.y - .5) * S.y); float d = box(e, vec2(vM.y, S.y * .5), S.y * .5), a = fwidth(e.y);
    float m = (1. - smoothstep(-a * 1.1, a * .2, d)) * vL.y; if (m <= 0.) discard;
    vec3 c = mix(mix(uTone, vec3(1.), .85) * vL.z, mix(uTone, vec3(1.), .08) * 1.02, vL.x);
    o = vec4(enc(c) * m, m);
  } else if (k < 4.5) { // лента на быстром ходу: смаз ровно на путь за кадр
    vec4 t = vec4(0.); float j = noise(gl_FragCoord.xy);
    // сзади каждый постер уходит в стол целиком, поэтому считаем от его середины. S: сколько фильмов в круге и с какой стороны кусок
    float dip = mix(vM.z, vM.w, q.x), a = fwidth(q.y) * 1.3;
    for (int i = 0; i < 16; i++) {
      float u = vM.x + q.x * vM.y + ((float(i) + .25 + .5 * j) / 16. - .5) * uBlur, s = smoothstep(0., 1., dip + S.y * (.5 - fract(u * S.x)) / 1.15);
      t += textureLod(uRing, vec2(u, q.y + s), max(.5, log2(uBlur * 256.))) * (s > 0. ? smoothstep(0., a, 1. - q.y - s) : 1.);
    }
    t /= 16.; vec3 warm = mix(vec3(1.), uTone / max(uTone.r, max(uTone.g, uTone.b)), .22 + min(uBlur * 6., .2));
    vec3 c = t.rgb / max(t.a, .01); c = max(mix(vec3(dot(c, vec3(.3, .5, .2))), c, 1.45 + min(uBlur * 14., .5)), 0.) * (vL.x * hall(pixel()) + vL.y * warm * (1.12 - .24 * q.y));
    // t.a — какую часть кадра здесь был постер. Уже с половины лента плотная: иначе сквозь неё видны овал лампы и край стола
    o = vec4(enc(c), 1.) * smoothstep(0., .45, t.a) * vL.z * smoothstep(0., a, q.y) * smoothstep(0., a, 1. - q.y);
  } else if (k < 5.5) { // клетка полосы: все постеры в ряд, из неё берутся лента и цвет на полу
    o = vec4(texture(uFilms, vec3(q.x, 1. - mix(vM.y, 1., q.y), vM.x)).rgb, 1.) * vL.z;
  } else if (k > 7.5) { // лицо над последним фильмом человека. vM: слой и цвет ободка; vL: дежурный свет, лампа, видимость
    vec2 e = q * 2. - 1.; float r = length(e), a = fwidth(r), n = 1. - smoothstep(.80 - a, .80 + a, r), m = (1. - smoothstep(.97 - a * 1.5, .97, r)) * vL.z; if (m <= 0.) discard;
    vec2 z = e / .80 * .5 + .5; vec3 c = texture(uFilms, vec3(z.x, (1. - z.y) / 1.5, vM.x)).rgb * (vL.x * hall(pixel()) + vL.y); float gap = smoothstep(.80 - a, .80 + a, r) * (1. - smoothstep(.86 - a, .86 + a, r));
    c = mix(c, vM.yzw * (.35 + .65 * (vL.x * hall(pixel()) + vL.y)), 1. - n) * (1. - gap); o = vec4(enc(c), 1.) * m;
  } else if (k < 6.5) { // сияние
    float g = pow(max(0., 1. - length(q * 2. - 1.)), vM.x); o = vec4(enc(mix(uTone, vec3(1.), vM.y) * g * vL.x), 0.);
  } else { // метка: треугольник со скруглёнными углами
    vec2 e = vec2(abs(q.x - .5) * S.x, (1. - q.y) * S.y - 3.), h = vec2(S.x * .5 - 3., S.y - 6.), a = e - h * clamp(dot(e, h) / dot(h, h), 0., 1.), b = e - h * vec2(clamp(e.x / h.x, 0., 1.), 1.);
    vec2 c = min(vec2(dot(a, a), e.y * h.x - e.x * h.y), vec2(dot(b, b), h.y - e.y)); float d = -sqrt(c.x) * sign(c.y) - 2.;
    float m = 1. - smoothstep(-.6, .6, d * uRes.z); o = vec4(enc(mix(uTone, vec3(1.), .06)), 1.) * m * vL.z;
  }
}`;

  // те же шейдеры, но подешевле, когда рисует процессор: степень заменяют три корня, смаз берёт 4 пробы вместо 16
  const cheap = s => s.replace(/vec3 enc\(vec3 c\) \{.*\}/, 'vec3 enc(vec3 c) { c = clamp(c, 0., 1.); vec3 a = sqrt(c), b = sqrt(a), d = sqrt(b); return clamp(.662002687 * a + .68412206 * b - .323583601 * d - .022541147 * c, 0., 1.); }')
    .replace('i < 16;', 'i < 4;').replace('/ 16. - .5', '/ 4. - .5').replace('t /= 16.;', 't /= 4.;');

  // положение света для каждого режима; остальное (внимание к фильму под меткой) ведёт скорость
  const LIGHT = {
    rest: { day: 1, dim: 1, lamp: 0.34, focus: 0, show: 1, spot: 0 },
    spin: { day: 0, dim: 1, lamp: 1, focus: 0, show: 1, spot: 0 },
    focus: { day: 0, dim: 1, lamp: 0.85, focus: 1, show: 1, spot: 0 },
    winner: { day: 0, dim: 1, lamp: 0, focus: 1, show: 0, spot: 1 },
    dim: { day: 1, dim: 0.3, lamp: 0.16, focus: 0, show: 1, spot: 0 },
    ember: { day: 0, dim: 1, lamp: 0.3, focus: 0, show: 1, spot: 0 },
    dark: { day: 0, dim: 1, lamp: 0, focus: 0, show: 0, spot: 0 },
    dusk: { day: 1, dim: 0.42, lamp: 0.1, focus: 0, show: 1, spot: 0 },
  };
  const CARDS = ['#9C3F2C', '#1F5A78', '#2C6A50', '#5A4696', '#8B3560', '#35509A', '#7A2F3A', '#1F6468'];
  const shade = title => { let n = 0; for (const ch of title) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return n % CARDS.length; };

  let able; // ответ один на всю страницу: проба создаёт настоящий контекст
  return class Lantern extends Wheel {
    // чем рисует браузер: 'gpu', 'cpu' (аппаратное ускорение выключено) или '' — WebGL2 нет совсем
    static kind() {
      if (able === undefined) {
        const probe = strict => document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: strict });
        let gl = probe(true), kind = 'gpu'; if (!gl) { gl = probe(false); kind = 'cpu'; }
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        able = !gl ? '' : info && /swiftshader|llvmpipe|basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) ? 'cpu' : kind; gl?.getExtension('WEBGL_lose_context')?.loseContext();
      }
      return able;
    }
    // объёмная сцена — только с видеокартой. Без неё сцена, даже облегчённая (soft), забирает весь процессор:
    // звук вкладки рвётся в шум, а плеер YouTube не запускается
    static ok() { return this.kind() === 'gpu'; }

    constructor(cv, opt = {}) {
      // до super(): Wheel попросит у холста '2d', а холст отдаёт только тот контекст, что взяли первым
      const gl = cv.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
      super(cv, opt);
      this.onPick = opt.onPick || ((it, front) => { if (!front) this.turnTo(it.id); });
      this.looks = new Map(); // id → как фильм выглядит сейчас: ушёл ли в пол, где стоит
      this.off = new Spring(0, 0.6, 1e-6); // отставание картинки от угла: сглаживает старт, остановку и любые скачки
      this.c = { cx: new Spring(0, 0.6, 0.05), bottom: new Spring(0, 0.6, 0.05), width: new Spring(800, 0.6, 0.05), E: new Spring(0.6), D: new Spring(2, 0.6), front: new Spring(300, 0.6, 0.05), th: new Spring(0.02, 0.6) };
      this.l = {}; for (const k in LIGHT.rest) this.l[k] = new Spring(k === 'dim' ? 1 : 0, 0.9, 1e-3); // темно, пока не пришли фильмы
      this.amp = new Spring(1, 0.35); this.high = new Spring(0.2, 0.6, 1e-5); this.pulse = new Spring(0, 0.5); this.kick = new Spring(0, 0.28); this.kick.b = 0.45; this.sharp = new Spring(0, 0.25);
      this.tip = new Spring(0, 0.4, 1e-3); this.cap = new Spring(0, 5, 1e-3); // видна ли метка; сколько снега намело (snow)
      this.springs = [...Object.values(this.c), ...Object.values(this.l), this.amp, this.high, this.pulse, this.kick, this.sharp, this.tip, this.cap];
      this.ready = new Promise(ok => { this.stands = ok; });
      this.thin = 1; this.mode = 'rest'; this.z = 0; this.vel = 0; this.seen = null; this.cells = new Map(); this.zoom = 1; this.count = 0; this.tie = null;
      this.soft = Lantern.kind() === 'cpu'; this.crisp = false; this.hallAt = 0; // рисует процессор: зал в низкой чёткости, начисто — когда всё встало
      this.small = this.soft || document.documentElement.classList.contains('fx-lite');
      this.data = new Float32Array(FLOATS * 512);
      this.pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      this.gl = gl; this.build();
      // видеокарту отобрали: вместо пустого холста виден фон страницы, вернули — сначала рисуем кадр, потом показываем
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); cv.style.visibility = 'hidden'; });
      cv.addEventListener('webglcontextrestored', () => { this.build(); this.wake(); requestAnimationFrame(() => { cv.style.visibility = ''; }); });
      // карточки с названиями рисуются шрифтом страницы, ждём его
      const typed = () => { this.typed = true; this.wake(); }; document.fonts ? document.fonts.load('800 20px "Wix Madefor Display"', 'Аа').then(typed, typed) : typed();
      addEventListener('resize', () => this.resize());
      this.hands(); this.readColors(); this.resize();
      for (const s of Object.values(this.c)) s.snap();
    }

    // ---- видеокарта ----
    build() {
      const gl = this.gl;
      const link = (v, f) => {
        const p = gl.createProgram(), u = {};
        for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, this.soft ? cheap(s) : s); gl.compileShader(h); gl.attachShader(p, h); }
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getAttachedShaders(p).map(h => gl.getShaderInfoLog(h)).join('\n') || gl.getProgramInfoLog(p));
        for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); }
        return { p, u };
      };
      this.room = link(VS_ROOM, FS_ROOM); this.card = link(VS_CARD, FS_CARD);
      this.none = gl.createVertexArray(); this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
      this.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      let at = 0; [3, 3, 3, 4, 4, 3].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, at); gl.vertexAttribDivisor(i, 1); at += n * 4; });
      this.strips = this.soft ? 1024 : Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048; this.ring = this.texture(gl.TEXTURE_2D, true); gl.texStorage2D(gl.TEXTURE_2D, this.soft ? 6 : 8, gl.SRGB8_ALPHA8, this.strips, this.strips / 16);
      this.big = this.texture(gl.TEXTURE_2D); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.bigOf = null;
      this.fbo = gl.createFramebuffer(); this.fbo2 = gl.createFramebuffer();
      this.films = null; this.layers = 0; this.cells.clear(); this.stripOld = true; this.hallAt = 0; this.hallFbo = this.hallTex = null;
      for (const s of this.looks.values()) s.key = null;
    }
    texture(kind, wrap) {
      const gl = this.gl, t = gl.createTexture(), an = gl.getExtension('EXT_texture_filter_anisotropic');
      gl.bindTexture(kind, t);
      gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, this.soft ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(kind, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (an && !wrap && !this.soft) gl.texParameterf(kind, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); // постеры сбоку стоят под углом
      return t;
    }
    // место под n картинок. Не хватило — новый массив побольше, старые переезжают внутри видеокарты
    store(n) {
      const gl = this.gl, old = this.films, was = this.layers;
      this.layers = Math.min(256, Math.ceil((n + 12) / 32) * 32);
      if (!old) this.cw = this.layers > 128 ? 192 : this.dpr > 1.25 && this.layers <= 64 ? 320 : 256;
      this.films = this.texture(gl.TEXTURE_2D_ARRAY); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LEVELS, gl.SRGB8_ALPHA8, this.cw, this.cw * 1.5, this.layers);
      if (!old) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo2);
      for (let i = 0; i < was; i++) for (let l = 0, w = this.cw, h = w * 1.5; l < LEVELS; l++, w >>= 1, h >>= 1) {
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, old, l, i); gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.films, l, i);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteTexture(old);
    }
    // картинка в свободный слой; уменьшенные копии готовим сами, чтобы не пересчитывать их у всего массива на каждый постер
    paint(key, img, title, bare) {
      const gl = this.gl, busy = new Set(this.items.flatMap(i => [this.looks.get(i.id)?.key, i.face && 'face ' + i.face])), used = new Set([...this.cells.values()]);
      let at = 0; while (used.has(at)) at++;
      if (at >= this.layers) { // свободных нет: занимаем слой фильма, которого на колесе уже нет
        const spare = [...this.cells.keys()].find(k => !busy.has(k));
        if (spare !== undefined) { at = this.cells.get(spare); this.cells.delete(spare); } else if (this.layers < 256) this.store(this.items.length + 12); else return false;
      }
      const c = this.pen, w0 = this.cw, h0 = w0 * 1.5;
      if (c.canvas.width !== w0) { c.canvas.width = w0; c.canvas.height = h0; }
      c.imageSmoothingQuality = 'high';
      if (key.startsWith('face ')) c.drawImage(img, 0, 0, w0, w0);
      else if (img) { const k = Math.max(w0 / img.naturalWidth, h0 / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k; c.drawImage(img, (w0 - w) / 2, (h0 - h) / 2, w, h); } else this.titled(c, title, w0, h0, bare);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.films);
      for (let l = 0, w = w0, h = h0; l < LEVELS; l++, w >>= 1, h >>= 1) {
        if (l) c.drawImage(c.canvas, 0, 0, w * 2, h * 2, 0, 0, w, h);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, at, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas);
      }
      this.cells.set(key, at); return true;
    }
    // фильм без постера: цвет и крупное название. bare — только цвет, пока постер загружается
    titled(c, title, w, h, bare) {
      c.fillStyle = CARDS[shade(title)]; c.fillRect(0, 0, w, h);
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(1, 'rgba(0,0,0,.28)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      if (bare) return;
      const words = title.trim().split(/\s+/), m = w * 0.1; let fs = w * 0.2, lines;
      for (; ; fs *= 0.92) {
        c.font = `800 ${fs}px "Wix Madefor Display", Manrope, sans-serif`; lines = [];
        for (const x of words) { const t = lines.length ? `${lines.at(-1)} ${x}` : x; if (lines.length && c.measureText(t).width <= w - m * 2) lines[lines.length - 1] = t; else lines.push(x); }
        if ((lines.length <= 5 && lines.every(x => c.measureText(x).width <= w - m * 2)) || fs < w * 0.07) break;
      }
      c.fillStyle = '#F5F2EC'; c.textBaseline = 'alphabetic'; lines.slice(0, 7).forEach((x, i) => c.fillText(x, m, m + fs * (0.8 + i * 1.04)));
    }

    // ---- размеры и место ----
    // перерисовать надо и когда Wheel просит пересобрать свой кэш: догрузился постер, сменились цвета
    get dirty() { return false; }
    set dirty(v) { if (v) this.wake(); }

    resize() {
      if (!this.gl) return; // Wheel зовёт из своего конструктора, сцены ещё нет
      const W = this.cv.clientWidth, H = this.cv.clientHeight; if (!W || !H) return;
      // чётче двух точек на пиксель глаз не видит, а больше 6 Мп встроенная видеокарта не успевает
      this.dpr = Math.min(this.small ? 1 : 2, devicePixelRatio || 1, Math.max(1, Math.sqrt(6e6 / (W * H)))) * (this.was ? this.thin : 1); this.dprWas = devicePixelRatio;
      if (this.soft) this.dpr = this.crisp ? 1 : Math.min(1, Math.sqrt(4.4e5 / (W * H))) * this.thin;
      const w = Math.round(W * this.dpr), h = Math.round(H * this.dpr);
      const same = this.cv.width === w && this.cv.height === h; if (!same) { this.cv.width = w; this.cv.height = h; }
      if (W !== this.W || H !== this.H) { this.W = W; this.H = H; if (!this.given) this.place(); }
      if (!same && this.v && !this.gl.isContextLost()) this.draw(); // смена размера стирает холст: рисуем сразу, иначе мигнёт
      this.wake();
    }
    // видеокарта не успевает — прокрут рисуем грубее, в покое всегда полная чёткость. Не помогло (экран на 30 Гц, занят процессор) — возвращаем
    pace(ms) {
      if (this.paced++ < 0) return; // первые кадры после смены не показательны
      this.lag += ms; if (this.lag < 450 || this.stuck) return;
      const mean = this.lag / this.paced; this.lag = 0; this.paced = -2;
      if (this.soft) { // процессор не успевает и на грубой картинке — запомним, в следующий раз будет плоское колесо
        if (mean < 36) return;
        if (this.thin > 0.65) { this.thin *= 0.8; this.resize(); } else if (mean > 60) try { localStorage.setItem('kk_softSlow', '1'); } catch {}
        return;
      }
      if (mean < 21) return;
      if (this.before && mean > this.before * 0.92) { this.thin = 1; this.stuck = true; } else if (this.thin > 0.5) { this.before = mean; this.thin *= 0.75; } else return;
      this.resize();
    }
    place() {
      const { W, H } = this, slim = W < 768;
      this.box = { cx: W / 2, bottom: H * (slim ? 0.7 : 0.75), width: slim ? W * 1.9 : Math.min(W * 0.92, H * 1.75), frontHeight: slim ? Math.min(H * 0.36, W * 0.8) : clamp(H * 0.36, 180, 460), top: H * 0.1 };
      this.fitN = null;
    }
    layout(p) {
      const first = !this.given; this.given = true; if (!this.box) this.place();
      Object.assign(this.box, p); this.fitN = null; this.wake();
      if (first) { this.pose(null); for (const s of Object.values(this.c)) s.snap(); } // первая расстановка — сразу на месте
    }
    get unit() { return clamp((this.H || 900) / 900, 0.85, 1.5); }

    // поза покоя: кольцо во всю ширину, метка на своём месте, дальние постеры не выше top, лампа видна над передним постером.
    // Высоту камеры считаем по высоте места; тесно — камера подходит ближе (широкий угол): передняя половина кольца растёт, дальняя уходит вглубь
    fit(n) {
      if (this.fitN === n) return this.home0; this.fitN = n; n = clamp(n, 12, SHOW); // пустой стол и несколько фильмов — вид как на двенадцать: добавили второй, и стол не съёжился
      const U = this.unit, b = this.box, size = this.size(n), width = b.width * mix(0.58, 1, smooth(1, 20, n)) * mix(1, 1.3, smooth(70, 200, n)), rows = Math.max(80, b.bottom - b.top - 46 * U);
      for (let D = 2.3; ; D -= 0.05) {
        const f = width / 2 * Math.sqrt(D * D - RB * RB) / RB, q = 1 / (D - RB) - 1 / (D + 1);
        let h = Math.min(size, 0.8 * b.frontHeight * (D - Math.cos(TAU / Math.max(n, 6))) / f), E = Math.min(0.38 * D, (rows / f - (n > 1 ? h / (D + 1) : 0)) / q);
        if (h > E * 0.92) { E = Math.min(0.38 * D, rows / f / (q + 0.92 / (D + 1))); h = E * 0.92; }
        const room = f * E * (1 / (D - RF) - 1 / (D - LR)) - 16 * U;
        if (room >= b.frontHeight || D < 1.5) return this.home0 = { width, E, D, h, front: Math.max(Math.min(b.frontHeight, room), b.frontHeight * 0.6), th: 24 * U * (D - RB) / f };
      }
    }
    // высота постеров в кольце: у всех одна, стоят почти вплотную
    size(n) { return Math.min(TAU / n * 0.88 * 1.5, 0.8); }
    // куда ехать камере: в покое ближе к столу, на ходу общий план, на последних фильмах — наезд
    pose(run, now) {
      const n = this.alive, p = this.fit(n), b = this.box, c = this.c, rest = !run && (this.mode === 'rest' || this.mode === 'dim');
      let t = p, r = 0.6;
      if (this.calm) t = p;
      else if (rest) { this.z = 0; if (this.mode === 'dim') t = { ...p, width: p.width * 0.9, front: p.front * 0.85 }; r = 0.9; } else {
        if (run && !run.nudge) this.z = now < run.start + run.wind ? 0 : (1 - smooth(1.4, 9, this.rush)) * smooth(3500, 6500, run.dur);
        const wide = { width: b.width * mix(0.7, 1, smooth(1, 12, n)), E: p.E * 0.74, D: p.D + 0.1, front: p.front }, z = this.z;
        t = { width: mix(wide.width, p.width * 1.5, z), E: mix(wide.E, p.E * 0.5, z), D: mix(wide.D, p.D + 0.1, z), th: p.th, front: mix(wide.front, Math.min(b.frontHeight * 1.4, (b.bottom - b.top) * 0.8), z) };
        r = 1.5;
      }
      const go = (s, x, q) => (this.calm ? s.snap(x) : s.to(x, q));
      go(c.cx, b.cx, 0.6); go(c.bottom, b.bottom, 0.6); go(c.width, t.width, r); go(c.E, t.E, r); go(c.D, t.D, r); go(c.front, t.front, r); go(c.th, t.th, r);
      // камера опустилась или подъехала — постеры кольца не выше глаз и не крупнее переднего, иначе при малом числе фильмов уходят за верх экрана
      this.high.to(t === p ? p.h : Math.min(p.h, t.E, 0.86 * t.front * (t.D - 1) * 2 * RB / (t.width * Math.sqrt(t.D * t.D - RB * RB))), r);
    }
    // камера по месту на экране; final — какой она станет, когда всё доедет
    view(final) {
      const k = final ? 't' : 'x', c = this.c, D = c.D[k], E = c.E[k], f = c.width[k] / 2 * Math.sqrt(D * D - RB * RB) / RB, rim = c.bottom[k] - 22 * this.unit;
      return { D, E, f, cx: c.cx[k], rim, cy: rim - f * ((E + c.th[k]) / (D - RB) - E / D) };
    }

    // ---- управление ----
    light(mode, spot) {
      this.mode = mode; this.spotAt = spot || null; if (mode === 'spin') this.z = 0; // общий план: без наезда, оставшегося от прошлой остановки
      if (mode === 'winner') this.solo = !this.hidden;
      if (!this.known) return; // свет ждёт первых фильмов: пустой стол не показываем
      const slow = mode === 'dark' ? 0.1 : performance.now() - this.dawn < 500 ? 0.5 : mode === 'rest' ? 1.3 : mode === 'spin' ? 0.95 : 0.8;
      for (const k in LIGHT[mode]) this.l[k].to(LIGHT[mode][k], k === 'lamp' || k === 'show' ? Math.min(0.7, slow) : slow);
      this.wake();
    }
    tone(c) { const v = Array.isArray(c) ? c : [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); this.lampC = v.map(x => (x / 255) ** 2.2); this.wake(); }
    readColors() {
      const css = getComputedStyle(document.documentElement), hex = (n, d) => { const c = css.getPropertyValue(n).trim(); return /^#[0-9a-f]{6}$/i.test(c) ? c : d; };
      this.hallC = [1, 3, 5].map(i => (parseInt(hex('--hall', '#0A0A0C').slice(i, i + 2), 16) / 255 / 12.92) / 0.0061); this.tone(hex('--lamp', '#FFFFFF'));
    }
    lite(on) { this.small = on || this.soft; this.resize(); }
    snow(on) { this.snowy = on; if (on && !this.known) this.cap.snap(1); this.wake(); }
    // отделка числом для шейдера: у неона в дробной части оттенок, .995 — цвет лампы
    finish(it) {
      const id = FINISH[it.finish] || 0; if (id !== 3) return id;
      const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(it.color || ''); if (!m) return 3.995;
      const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b); if (d < 0.08) return 3.995;
      return 3 + ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6 % 1) * 0.98;
    }
    spark(x, y) { if (!this.calm) { const r = this.cv.getBoundingClientRect(); this.fly = { x: x - r.left, y: y - r.top, t: 0 }; } this.wake(); }
    spotlight(ids) { this.marked = ids && new Set(ids); this.wake(); }
    // победителя показывает страница (спрятан здесь) — в темноте не остаётся ни одного постера. Иначе (главная) передний и есть победитель, он горит
    hide(id) { this.hidden = id == null ? null : new Set([id].flat()); if (this.hidden && this.mode === 'winner') this.solo = false; this.stripOld = true; this.wake(); }
    land() { super.land(); this.pulse.v = 9; this.wake(); }
    pin(on, id = this.curId) { this.pinned = on; this.pinId = id; if (!on && !this.anim) this.stopAt = -1e4; this.wake(); }
    setPair(p) { this.pair = p; this.wake(); }
    blink(ms) { this.l.show.snap(1); this.l.lamp.snap(1); this.wake(); clearTimeout(this.blinkT); this.blinkT = setTimeout(() => { if (this.mode !== 'dark') return; this.l.show.snap(0); this.l.lamp.snap(0); this.wake(); }, ms); }
    lampAt() { const v = this.v || this.view(), o = this.cv.getBoundingClientRect(), p = this.point(0, LH * 0.6, 0); return { x: p.x + o.left, y: p.y + o.top }; }
    corners(id) { const k = this.looks.get(id), o = this.cv.getBoundingClientRect(); return k?.it && this.v ? [[-1, 1], [1, 1], [-1, 0], [1, 0]].flatMap(([a, b]) => { const p = this.point(k.x + k.ux * a, k.y + k.vy * b, k.zz + k.uz * a); return [p.x + o.left, p.y + o.top]; }) : null; }
    // холст отдаёт картинку только в том же кадре, в котором нарисован: рисуем и сразу забираем
    shot(id) {
      const r = this.rect(id); if (!r || this.gl.isContextLost()) return null; this.draw();
      const o = this.cv.getBoundingClientRect(), k = this.dpr, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r.width * k)); c.height = Math.max(1, Math.round(r.height * k));
      c.getContext('2d').drawImage(this.cv, (r.left - o.left) * k, (r.top - o.top) * k, r.width * k, r.height * k, 0, 0, c.width, c.height); return { rect: r, src: c };
    }
    faceAt(id) { const k = this.looks.get(id), f = k?.disc; if (!f || !this.v) return null; const o = this.cv.getBoundingClientRect(), a = this.point(f.x - f.r, f.y, f.z), b = this.point(f.x + f.r, f.y, f.z); return { x: (a.x + b.x) / 2 + o.left, y: a.y + o.top, r: (b.x - a.x) / 2 * 0.8 }; } // где сейчас кружок с лицом
    settle() { for (const s of [...this.springs, this.off]) s.snap(); for (const i of this.items) { i.w = i.target; const k = this.look(i); k.sink.snap(0); k.glow.snap(); k.here.snap(); } this.wake(); }

    setItems(list, opt) {
      const id = this.tie ?? this.curId, was = this.seen != null && id != null ? this.centre(id) : null;
      super.setItems(list, opt);
      const keep = new Set(this.items.map(i => i.id)); for (const id of this.looks.keys()) if (!keep.has(id)) this.looks.delete(id);
      this.sum = this.items.reduce((a, i) => a + i.target, 0) || this.sum;
      this.fitN = null; this.stripOld = true;
      if (!this.known) { // фильмы пришли впервые: камера и угол уже на месте, кольцо стоит, свет разгорается сразу
        this.known = this.fresh = true; this.seen = null; this.off.snap(0); this.dawn = performance.now(); this.light(this.mode, this.spotAt);
        if (this.box) { this.pose(null); this.high.snap(); for (const s of Object.values(this.c)) s.snap(); }
      }
      if (opt?.snap) for (const i of this.items) this.look(i).here.snap(1);
      this.spread();
      // список сменился разом — фильм у метки остаётся, где был
      const now = was == null ? null : this.centre(id); if (now != null) { this.turned += was - now; this.aim += was - now; }
      clearTimeout(this.late); this.late = setTimeout(() => this.wake(), 1700); // постер так и не пришёл — встанет карточка с названием
      this.wake();
    }
    front(id) { this.ahead = id; this.wake(); }
    setAngle(a) {
      if (this.anim) return;
      const same = this.home != null && Math.abs(near(a - this.home)) < 1e-6; this.home = a;
      if (this.mode === 'spin') this.light('rest'); // прокрут отменили
      if (same && (this.pick != null || this.held)) return; // тот же угол пришёл с новым состоянием комнаты: повёрнутое рукой не сбрасываем
      this.pick = null; this.rot = a; this.wake();
    }
    spin(spin, from, elapsed, done) {
      this.pick = null; this.held = this.pinned = false; this.pair = null; this.home = Wheel.endAngle(spin);
      super.spin(spin, from, elapsed, done);
      const w = this.anim && this.items.find(i => i.id === spin.filmId); if (w?.poster) this.fetchBig(w.poster); // победителя грузим заранее: остановится уже чётким
      this.wake();
    }
    turnTo(id) { if (this.anim || !this.items.some(i => i.id === id && !i.dying)) return; this.held = false; this.pick = id; this.off.b = 0; this.off.r = 0.8; this.wake(); }
    hold(a) {
      if (this.anim) return;
      if (a != null) { if (!this.held) { this.held = true; this.pick = null; this.off.snap(0); } this.rot = a; } else if (this.held) { // отпустили: кольцо докатывается до ближайшего фильма
        this.held = false; const z = this.zoom, v = clamp(this.vel, -1.6 / z, 1.6 / z), id = this.items[this.placeAt(-this.turned - clamp(v * 0.3, -0.4 / z, 0.4 / z))]?.id;
        this.off.v = v; if (id != null) this.turnTo(id);
      }
      this.wake();
    }

    // мышь и палец: тянуть кольцо, нажимать на постеры. Во время прокрута рука ничего не двигает
    hands() {
      const cv = this.cv; let d = null, tap = false; cv.style.touchAction = 'pan-y';
      cv.addEventListener('pointerdown', e => { tap = false; if (e.button || this.anim) return; d = { x: e.clientX, moved: false }; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener('pointermove', e => {
        if (!d) { const it = e.pointerType === 'mouse' && !this.anim && this.hit(e.clientX, e.clientY), id = it ? it.id : null; if (id !== this.over) { this.over = id; cv.style.cursor = id ? 'pointer' : ''; this.wake(); } return; }
        const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 6) return;
        if (!d.moved) { d.moved = true; d.x = e.clientX; d.rot = this.turned; this.over = null; cv.style.cursor = 'grabbing'; return; }
        this.hold(-this.slide(-d.rot - dx * (this.v.D - 1) / this.v.f / TAU / this.zoom, true)); // палец держит ту точку кольца, которую взял
      });
      const up = e => { if (!d) return; const moved = d.moved; d = null; cv.style.cursor = ''; if (moved) this.hold(null); else tap = e.type === 'pointerup'; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      // выбор — на click, последнем событии касания: откройся карточка раньше, на отпускании, этот же click попал бы уже в неё
      cv.addEventListener('click', e => { const it = tap && !this.anim && this.hit(e.clientX, e.clientY); tap = false; if (it) this.onPick(it, it.id === this.curId); });
      cv.addEventListener('pointerleave', () => { if (this.over != null) { this.over = null; this.wake(); } });
    }

    // ---- угол ----
    get alive() { let n = 0; for (const i of this.items) if (!i.dying && i.target > 0) n++; return n; }
    // середина места фильма и чьё место в этой точке, доли круга
    centre(id) { let a = 0; for (const i of this.items) { if (i.id === id) return a + i.d / 2; a += i.d; } return null; }
    placeAt(p) { p -= Math.floor(p); let a = 0; for (let j = 0; j < this.items.length; j++) { a += this.items[j].d; if (p < a) return j; } return this.items.length - 1; }
    // под меткой, пока колесо стоит: кого подвели рукой, кого назвала страница (front), иначе — на кого приходится угол сервера.
    // Считаем по долям, к которым всё идёт, а не по нынешним: иначе, пока они перетекают, фильм сменился бы несколько раз
    restId() {
      const on = this.items.filter(i => !i.dying && i.target > 0), has = id => id != null && on.some(i => i.id === id);
      if (has(this.pick)) return this.pick; if (has(this.ahead)) return this.ahead;
      let p = (((-this.rot) % 1) + 1) % 1 * on.reduce((a, i) => a + i.target, 0); return (on.find(i => (p -= i.target) < 0) || on.at(-1))?.id ?? null;
    }
    // на ходу и под рукой фильм определяет картинка
    currentIndex() {
      if (this.seen == null) return super.currentIndex();
      const i = this.tie == null || this.pick != null ? -1 : this.items.findIndex(x => x.id === this.tie); return i < 0 ? (this.items.length ? this.placeAt(-this.turned) : -1) : i;
    }

    // У всех фильмов место одинаковое (d, доля круга фильмов): без пробелов, шанс написан под названием. Новый и выбывший занимают место
    // постепенно (here). zoom — во сколько раз круг фильмов длиннее подноса
    spread() {
      let n = 0; for (const i of this.items) n += this.look(i).here.x;
      this.count = n; this.zoom = Math.max(1, n / SHOW); for (const i of this.items) i.d = n ? this.look(i).here.x / n : 1 / this.items.length;
    }
    // точка круга долей, по которым считает сервер, → та же точка между постерами (back — обратно): под меткой всегда тот фильм, чья доля
    slide(p, back) {
      const T = this.total || 1, n = Math.floor(p), x = p - n; let a = 0, b = 0;
      for (const i of this.items) { const A = back ? i.d : i.w / T, B = back ? i.w / T : i.d; if (x < a + A) return n + b + (x - a) / A * B; a += A; b += B; }
      return p;
    }

    // угол сервера → угол самого кольца с постерами
    ringAt(seen) { return -this.slide(-seen); }

    // Ход считается по самому кольцу (turned): оно едет ровно, как один тяжёлый диск, и встаёт в любой точке, а под меткой тот фильм, чей постер
    // под ней. На стоянке кольцо привязано к своему фильму (tie): места вокруг меняются, а он не дрогнет. off — сколько ему ещё ехать до метки
    follow(run, real, dt) {
      const off = this.off, first = this.seen == null;
      const go = (aim, live) => {
        const now = aim + off.x; this.vel = first ? 0 : near(now - this.turned) / real; this.aim = aim; this.turned = now; this.seen = -this.slide(-now, true);
        if (run) this.speed = Math.abs(this.vel); return live || Math.abs(this.vel) > 1e-5;
      };
      if (this.still && !first) return go(this.aim, off.step(dt)); // искра ещё летит: кольцо стоит, где стояло
      this.rush = Math.abs(this.vel) * this.count;
      if (this.was && !this.anim && this.mode === 'spin') this.light('focus');
      const turned = this.was !== run, ended = turned && !run; this.was = run;
      if (turned) { this.lag = this.before = 0; this.paced = -3; if (this.thin < 1 && !this.soft) this.resize(); }
      if (run) {
        // фильмов больше, чем видно, — лишние полные круги пропускаем: по подносу их пройдёт столько же, сколько в обычной комнате
        const z = this.ringAt(run.to), Z = this.zoom; let way = z - this.ringAt(run.from); const sg = way < 0 ? -1 : 1; way *= sg;
        if (Z > 1) { const whole = Math.floor(way + 1e-9), part = way - whole; let n = clamp(Math.round((way - part * Z) / Z), 0, whole); if ((part + n) * Z < 1.2) n = Math.min(whole, n + 1); way = part + n; } way *= sg;
        const aim = z - way * (run.to - this.rot) / (run.to - run.from); this.togo = Math.abs(z - aim) * this.count; this.tie = null;
        if (first) { off.snap(0); this.turned = aim; } else if (turned) { off.x = near(this.turned - aim); off.r = clamp(run.dur / 6000, 0.3, 1); off.b = 0; this.aimV = 0; if (this.mode === 'rest' || this.mode === 'dim') this.light('spin'); }
        const v = turned ? 0 : (aim - this.aim) / real, dv = v - this.aimV; // рывок скорости (прокрут трогается сразу на полном ходу) превращаем в разгон
        if (!turned && Math.abs(dv) > Math.max(0.3, Math.abs(this.aimV) * 0.25)) { off.x -= dv * real; off.v -= dv; }
        this.aimV = v;
        return go(aim, off.step(dt));
      }
      if (ended) this.stopAt = performance.now();
      if (this.held) { this.tie = null; const aim = this.ringAt(this.rot); if (first) this.turned = aim; return go(aim, off.step(dt)); }
      const fixed = this.pinned && !this.pair; // место держим, но сам фильм доезжает до середины метки
      if (!first && (ended || this.paused && !fixed)) return go(this.aim, off.step(dt)) || true; // миг стоит там, где остановилось
      const id = fixed && this.items.some(i => i.id === this.pinId) ? this.pinId : this.restId(), c = id == null ? null : this.centre(id);
      if (c == null) return go(first ? 0 : this.aim, off.step(dt));
      if (first) { off.snap(0); this.turned = -c; } else if (id !== this.tie) { off.x = near(this.turned + c); if (this.pick == null) { off.r = fixed ? 0.5 : GLIDE; off.b = 0; } }
      this.tie = id; return go(-c, off.step(dt));
    }

    // ---- кадр ----
    wake() { if (this.gl && !this.raf) this.raf = requestAnimationFrame(t => this.frame(t)); }
    look(it) {
      let k = this.looks.get(it.id);
      if (!k) this.looks.set(it.id, k = { here: new Spring(this.fresh ? 1 : 0, GLIDE, 1e-3), sink: new Spring(this.fresh ? 0 : 1, 0.7, 1e-3), glow: new Spring(1, 0.4, 1e-3), lift: new Spring(0, 0.3, 1e-3), duo: new Spring(0, 0.45, 1e-3), swap: new Spring(1, 0.6, 1e-3), lit: 0, key: null, born: performance.now() });
      return k;
    }
    frame(now) {
      cancelAnimationFrame(this.raf); this.raf = 0; if (!this.gl) return; // первый кадр просит и Wheel: без отмены шли бы два цикла сразу
      if (this.dprWas !== devicePixelRatio) this.resize();
      const real = this.last ? Math.max(1e-3, (now - this.last) / 1000) : 1 / 60, dt = Math.min(0.05, real); this.last = now;
      let live = false; const T = this.sum || 1; // мелочь меряем от полной суммы долей: когда уходят все сразу, общая тоже тает
      for (const it of this.items) { // доли перетекают, как у Wheel
        const d = it.target - it.w; if (!d) continue;
        it.w = Math.abs(d) < T * 1e-5 ? it.target : it.w + d * (1 - Math.exp(-dt * (it.dying ? 3.2 : 5))); live = this.stripOld = true;
      }
      // места — раньше хода и тем же шагом времени: иначе на задержавшемся кадре кольцо уезжало вперёд своих постеров и дёргалось обратно.
      // Выбитый держит место, пока кольцо стоит у метки (paused), потом соседи сходятся
      this.paused = this.pinned || !this.anim && !this.was && this.pick == null && (this.stopAt || -450) + 450 > performance.now();
      for (const it of this.items) { const h = this.look(it).here; h.to(it.dying && !this.paused ? 0 : 1); if (h.step(dt)) live = this.stripOld = true; }
      this.turn(now, dt); this.spread();
      const go = this.anim ? this.anim.start + this.anim.wait : 0, run = this.anim && now >= go ? this.anim : null; // go — когда кольцо тронется
      this.still = Boolean(this.anim && !run && now >= this.anim.start);
      live = this.follow(run, real, dt) || live;
      this.drawnAt = now;
      if (run) this.pace(real * 1000);
      const was = this.curId; this.notice(); if (was !== this.curId && was != null) this.kick.v += clamp(this.vel * 60, -7, 7);
      if (this.box) this.pose(run, now);
      // ход — какую часть своей ширины постер проезжает за кадр: от него и размер переднего постера, и переход к ленте
      this.move = Math.abs(this.vel) * this.zoom * TAU / 60 / Math.max(0.05, this.high.x / 1.5); this.amp.to(run ? 1 - smooth(0.2, 0.7, this.togo) : this.held || this.pick != null ? 1 - smooth(0.03, 0.1, this.move) : 1, 0.6);
      if (run && !run.nudge) this.l.focus.to(this.z * 0.8, 1);
      this.tip.to(this.alive ? 1 : 0);
      this.cap.to(this.snowy && !this.anim && Math.abs(this.vel) < 0.4 ? 1 : 0, this.anim || !this.snowy ? 0.5 : 5);
      live = this.feed(now, run) || live;
      for (const s of this.springs) live = s.step(dt) || live;
      if (Math.abs(this.high.x / this.stripH - 1) > 0.04) this.stripOld = true;
      for (const it of this.items) {
        const k = this.look(it), mark = this.pair ? this.pair[it.id] ?? 0.1 : this.marked ? (this.marked.has(it.id) ? 1.1 : 0.14) : 1;
        k.glow.to(mark, this.pair ? 0.16 : 0.4); k.duo.to(this.pair && it.id in this.pair ? 1 : 0); k.lift.to(this.over === it.id && it.id !== this.curId ? 1 : 0); k.sink.to(it.dying && !this.kept?.has(it.id) || !k.key ? 1 : 0);
        const lit = it.id === this.curId ? 1 : 0, d = lit - k.lit; if (Math.abs(d) > 0.004) { k.lit += d * (1 - Math.exp(-dt * 16)); live = true; } else k.lit = lit;
        if (k.sink.step(dt)) live = this.stripOld = true; for (const s of [k.glow, k.lift, k.swap, k.duo]) live = s.step(dt) || live;
      }
      const gone = i => i.target <= 0 && i.w <= T * 2e-4 && this.look(i).here.x < 0.004 && (this.look(i).sink.x >= 0.98 || this.hidden?.has(i.id));
      if (this.items.some(gone)) { for (const i of this.items) if (gone(i)) this.hidden?.delete(i.id); this.items = this.items.filter(i => !gone(i)); this.stripOld = true; }
      if (this.fly && (live = true, (this.fly.t += dt / 0.3) >= 1)) { this.fly = null; this.pulse.v = 14; }
      if (this.crisp && (live || run)) { this.crisp = false; this.resize(); }
      if (this.box && !this.gl.isContextLost()) this.draw(); // холст ещё не на экране — прокрут всё равно идёт и закончится вовремя
      if (this.known) { this.fresh = false; this.stands(); }
      // треть кадров прокрута дольше 36 мс — подсказать лёгкий режим (экран на 30 Гц сюда не попадает)
      if (run) { this.framesN = (this.framesN || 0) + 1; if (real > 0.036) this.slowN = (this.slowN || 0) + 1; } else if (this.framesN) { if (this.framesN > 60 && this.slowN > this.framesN / 3) this.saySlow(); this.framesN = this.slowN = 0; }
      const wait = go - now;
      if (live || run) return this.wake();
      if (this.soft && !this.crisp) { clearTimeout(this.neat); this.neat = setTimeout(() => { if (!this.raf) { this.crisp = true; this.resize(); } }, 200); }
      this.last = 0; if (wait > 0) { clearTimeout(this.alarm); this.alarm = setTimeout(() => this.wake(), wait - 20); } // отсчёт до прокрута: ждём без кадров
    }

    // догрузившиеся картинки — в видеокарту, не больше одной за кадр прокрута и трёх в покое
    feed(now, run) {
      if (this.gl.isContextLost()) return false;
      let left = run ? 1 : 3, live = false;
      if (!this.films) this.store(this.items.length);
      for (const it of this.items) {
        const k = this.look(it), img = it.poster && this.images.get(it.poster), title = it.title || '';
        let key = img?.ok ? it.poster : (this.typed && !it.poster) || now - k.born > 1500 ? '#' + title : null;
        if (key && !this.cells.has(key)) {
          if (!left) live = true; // очередь дойдёт в следующих кадрах
          if (left && this.paint(key, img?.ok && img, title)) left--; else key = null;
        }
        if (!key) { // показать ещё нечего: карточка того же цвета, но без слов
          if (k.key) continue;
          key = '~' + shade(title); if (!this.cells.has(key) && !this.paint(key, null, title, true)) continue;
        }
        if (key === k.key) continue;
        if (k.key) { k.old = k.key; k.swap.x = 0; k.swap.to(1); } // постер проявляется поверх карточки
        k.key = key; this.stripOld = live = true;
      }
      if (left) this.sharpen(run);
      return live;
    }
    // постер под меткой крупнее своей клетки: берём ту же картинку большего размера, только для него и только в покое
    fetchBig(url) {
      const big = url.replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780'), need = this.c.front.t / 1.5 * this.dpr > 370;
      if (this.next?.of === url) return this.next;
      const im = new Image(), n = this.next = { of: url, im, ok: false };
      im.onload = () => im.decode().catch(() => {}).then(() => { n.ok = true; this.wake(); }); im.onerror = () => { if (im.src !== new URL(url, location).href) im.src = url; };
      im.src = need ? big : url; return n;
    }
    sharpen(run) {
      const gl = this.gl, it = !this.anim && Math.abs(this.vel) < 0.02 && this.items.find(i => i.id === this.curId), url = run ? this.move > 0.2 && this.next?.of : it && this.images.get(it.poster)?.ok && it.poster;
      if (url && url !== this.bigOf) {
        const n = this.fetchBig(url); this.sharp.snap(0);
        if (n.ok) {
          const { naturalWidth: w, naturalHeight: h } = n.im, k = Math.min(w, h / 1.5); this.crop = [k / w, k * 1.5 / h];
          gl.bindTexture(gl.TEXTURE_2D, this.big); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, n.im); gl.generateMipmap(gl.TEXTURE_2D); this.bigOf = url;
        }
      }
      this.sharp.to(!run && url && url === this.bigOf ? 1 : 0);
    }

    put(kind, cx, cy, cz, ux, uy, uz, vx, vy, vz, w, h, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, i = 0) {
      if ((this.n + 1) * FLOATS > this.data.length) { const old = this.data; this.data = new Float32Array(old.length * 2); this.data.set(old); }
      const o = this.data; let p = this.n++ * FLOATS;
      o[p++] = cx; o[p++] = cy; o[p++] = cz; o[p++] = ux; o[p++] = uy; o[p++] = uz; o[p++] = vx; o[p++] = vy; o[p++] = vz;
      o[p++] = a; o[p++] = b; o[p++] = c; o[p++] = d; o[p++] = e; o[p++] = f; o[p++] = g; o[p++] = i; o[p++] = w; o[p++] = h; o[p] = kind;
    }
    glow(x, y, rx, ry, power, pow = 2, white = 0) { this.put(6, x, y - ry, 0, rx, 0, 0, 0, ry * 2, 0, 1, 1, pow, white, 0, 0, power); }

    // где стоит каждый постер
    stand(v) {
      const Z = this.zoom, slot = TAU * Z / Math.max(1, this.count), amp = this.amp.x, h0 = this.high.x, hf = this.c.front.x * (v.D - RF) / v.f, gap = 18 * this.unit, list = this.order = [];
      const open = (this.c.front.x / 3 + gap) * (v.D - 1) / v.f; // половина места под крупный постер, рад
      const duoH = Math.min(mix(h0, hf, 0.8), this.W * 0.44 * 1.5 * (v.D - RF) / v.f), duoUp = clamp((duoH - h0) / (hf - h0 || 1), 0, 0.8), duoAt = duoH / 3 + gap * (v.D - 1) / v.f; // двое у метки: на узком экране мельче, чтобы влезли оба
      const turn = 0.4 * smooth(0.27, 0.44, slot) + 1e-3; // сбоку постер стоял бы к нам ребром: в редком кольце он доворачивается лицом, в плотном загородил бы соседей
      const more = clamp((Z - 1) * 30, 0, 1); // фильмов больше, чем мест: сзади крайние уходят в стол и выходят из него
      this.dip = a => more * (Math.abs(a) - Math.PI + 1.5 * slot) / (1.15 * slot); // насколько ушли: 0 — ещё стоят, 1 — уже под столом
      let b = 0; const push = [];
      for (const it of this.items) {
        const k = this.look(it), u = (k.at = near(b + it.d / 2 + this.turned) * TAU * Z, Math.abs(k.at) / slot); b += it.d;
        k.it = it; k.th = k.at; k.room = k.span = it.d * TAU * Z; k.out = Math.abs(k.at) > Math.PI; list.push(k);
        k.up = u < 1 ? Math.cos(Math.PI / 2 * u) ** 2 * amp * Math.min(1, k.here.x) : 0; if (k.duo.x > 0.002) k.up = mix(k.up, duoUp, k.duo.x); if (k.up > 0.001) push.push(k);
      }
      for (const k of list) {
        // соседи расступаются перед крупным постером, к дальней стороне кольца сдвиг сходит на нет
        const far = Math.min(1, Math.abs(k.at) / Math.PI);
        let s = 0; for (const p of push) if (p !== k) s += p.up * Math.max(0, open + h0 / 3 - (p.room + k.room) / 2) * clamp((k.at - p.at) / slot * 2, -1, 1);
        const th = mix(clamp(k.at, -Math.PI, Math.PI) + s * (1 - far), Math.sign(k.at) * duoAt, k.duo.x), up = k.up, sn = Math.sin(th), cs = Math.cos(th), r = mix(1, RF, up);
        const sink = k.low = Math.max(clamp(k.sink.x, 0, 1), smooth(0, 1, this.dip(k.at))), h = mix(h0, hf, up), w = h / 1.5;
        // face — угол к зрителю: ближние стоят лицом наружу, дальние (больше прямого) — внутрь кольца, картинку не зеркалим
        const face = th + Math.atan2(sn * r, v.D - cs * r), tf = (th - Math.PI * Math.sign(face) * smooth(-turn, turn, Math.abs(face) - Math.PI / 2)) * (1 - up);
        k.a = th; k.w = w; k.h = h; k.x = sn * r; k.y = k.lift.x * 0.018; k.zz = cs * r;
        k.ux = Math.cos(tf) * w / 2; k.uz = -Math.sin(tf) * w / 2;
        k.vy = h * (1 - sink); k.far = v.D - k.zz;
      }
      list.sort((p, q) => q.far - p.far);
    }

    // полоса: все постеры подряд, как они идут по кругу. Из неё лента на быстром ходу и цвет на полу
    strip() {
      const gl = this.gl; let a = 0; this.n = 0; this.stripH = this.high.x;
      for (const it of this.items) { const k = this.look(it), w = it.d, half = Math.min(w * 0.49, this.high.x / 3 / TAU / this.zoom); if (k.key && !this.hidden?.has(it.id)) this.put(5, a + w / 2, 0, 0, half, 0, 0, 0, 1 - clamp(k.sink.x, 0, 1), 0, 1, 1, this.cells.get(k.key) ?? 0, clamp(k.sink.x, 0, 1), 0, 0, 0, 0, 1); a += w; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.ring, 0);
      gl.viewport(0, 0, this.strips, this.strips / 16); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      this.flush(1, this.big);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ring); gl.generateMipmap(gl.TEXTURE_2D); gl.activeTexture(gl.TEXTURE0);
      this.stripOld = false;
    }
    flush(flat, ring) {
      const gl = this.gl, { p, u } = this.card; if (!this.n) return;
      gl.useProgram(p); gl.bindVertexArray(this.vao); this.common(u);
      gl.uniform1f(u.uFlat, flat); gl.uniform1f(u.uBlur, Math.min(Math.abs(this.vel) / 60, 0.07 / this.zoom)); gl.uniform2fv(u.uCrop, this.crop || [1, 1]);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.big); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ring); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.films);
      gl.uniform1i(u.uFilms, 0); gl.uniform1i(u.uRing, 1); gl.uniform1i(u.uBig, 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.n * FLOATS), gl.STREAM_DRAW);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    }
    common(u) {
      const gl = this.gl, v = this.v, l = this.l;
      gl.uniform4f(u.uCam, v.cx, v.cy, v.f, v.D); gl.uniform2f(u.uEye, v.E, this.c.th.x); gl.uniform3f(u.uRes, this.W, this.H, this.dpr);
      gl.uniform4f(u.uLight, l.day.x, l.dim.x, this.glare, l.focus.x); gl.uniform3fv(u.uTone, this.lampC); gl.uniform3fv(u.uHall, this.hallC);
    }

    // картинка для зала поменьше экрана
    lowHall() {
      const gl = this.gl, k = this.crisp ? 0.6 : 0.26, w = Math.round(this.W * k), h = Math.round(this.H * k);
      if (this.hallAt !== w * 1e5 + h) {
        this.hallAt = w * 1e5 + h; this.hallFbo ||= gl.createFramebuffer(); if (this.hallTex) gl.deleteTexture(this.hallTex);
        this.hallTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.hallTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.hallFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hallTex, 0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hallFbo); return [w, h];
    }
    draw() {
      const gl = this.gl, l = this.l, v = this.v = this.view(), U = this.unit, show = l.show.x, foc = l.focus.x;
      const lamp = this.glare = Math.max(0, l.lamp.x + this.pulse.x * 0.5), day = clamp(l.day.x, 0, 1);
      this.stand(v); if (this.stripOld && (!this.soft || this.anim || this.hallAt === 0)) this.strip(); // без видеокарты полоса нужна только смазу
      // зал, поднос, лампа
      const low = this.soft && this.lowHall(); // зал — плавные переходы, треть чёткости ему хватает
      gl.viewport(0, 0, low ? low[0] : this.cv.width, low ? low[1] : this.cv.height); gl.disable(gl.BLEND);
      const { p, u } = this.room; gl.useProgram(p); gl.bindVertexArray(this.none); this.common(u);
      if (low) gl.uniform3f(u.uRes, this.W, this.H, low[0] / this.W);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ring); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.uRing, 1);
      const cur = this.looks.get(this.curId), s = this.spotAt || { x: v.cx, bottom: v.cy + v.f * v.E * (1 / (v.D - RF) - 1 / v.D), width: this.c.front.x / 1.5 };
      gl.uniform4f(u.uSpot, s.x, s.bottom, s.width, Math.max(l.spot.x, foc * 0.7)); gl.uniform4f(u.uWords, v.cx, this.c.bottom.x + 54 * U, 420 * U, 92 * U);
      gl.uniform1f(u.uSeen, near(this.turned || 0)); gl.uniform1f(u.uSmear, Math.min(3, Math.abs(this.vel) * 3)); gl.uniform1f(u.uSoft, Math.log2(Math.max(8, this.high.x / 1.5 / TAU * this.strips * 0.2 / this.zoom))); gl.uniform1f(u.uShow, show); gl.uniform1f(u.uFloor, this.small ? 0 : 1); gl.uniform1f(u.uPart, 1 / this.zoom);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (low) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hallFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.blitFramebuffer(0, 0, low[0], low[1], 0, 0, this.cv.width, this.cv.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.cv.width, this.cv.height);
      }

      this.n = 0;
      const warm = lamp * (1 - day * 0.94), fast = smooth(0.105, 0.16, this.move), quick = 1 - smooth(0.05, 0.3, this.move), list = this.order;
      for (const k of list) { // свет каждого постера
        // кольцо уходит в темноту и выходит из неё светом, а не прозрачностью: сквозь постеры не видно лампу
        const f = k.a, front = Math.cos(f) * 0.5 + 0.5, up = k.up, out = up > 0.5 && this.solo ? mix(show, 1, up) : show;
        k.day = out ** 1.5 * mix(mix(0.6, 0.93, front ** 0.7), 1, up) * mix(k.glow.x, 1, up * (this.marked || this.pair ? 0 : 1));
        k.warm = out ** 1.5 * mix(warm, Math.max(warm, l.spot.x), up) * mix(0.6 + 0.32 * front, 1.08, up) * mix(1, up > 0.5 || this.pair ? 1 : 0.025 + up, foc) * k.glow.x;
        k.vis = k.key && !k.out && !this.hidden?.has(k.it.id) ? Math.min(1, out * 5) : 0;
      }
      if (!this.small && fast < 1) for (const k of list) if (k.vis) { // отражения
        const part = 0.62, z = k.low;
        this.put(1, k.x, 0, k.zz, k.ux, 0, k.uz, 0, -k.vy * part, 0, 1, 1, this.cells.get(k.key), z, part * (1 - z), 0, k.day, k.warm, k.vis * (1 - fast), 0.2);
      }
      for (const k of list) if (k.vis) { const e = 0.03 + 0.02 * k.up, sn = Math.sin(k.a), cs = Math.cos(k.a); this.put(2, k.x - sn * e, 0, k.zz - cs * e, k.ux * 1.12, 0, k.uz * 1.12, sn * e * 2, 0, cs * e * 2, 1, 1, 0, 0, 0, 0, (0.55 + 0.2 * k.up) * k.vis * (1 - k.low)); }

      // шкала долей на борту и метка
      const TH = this.c.th.x, y0 = -TH * 0.66, y1 = -TH * 0.36, arc = clamp(show * 1.2 - 0.2, 0, 1), gapA = Math.min(3 * U * (v.D - RB) / v.f / RB, 0.02), steady = 0.5 + 0.5 * quick;
      const litW = Math.min((cur ? cur.span / 2 : 0.1) * RB * v.f / (v.D - RB), 150 * U);
      if (cur && show > 0.01) this.glow(v.cx, v.rim - 12 * U, litW + 46 * U, 34 * U, (0.10 + 0.10 * lamp) * quick * arc, 2.2);
      for (const k of list) {
        const g = Math.min(gapA, k.span * 0.25), len = k.span - g; if (k.out || len <= 0 || Math.cos(Math.max(0, Math.abs(k.th) - k.span / 2)) * v.D < RB) continue; // эта сторона борта не видна
        const n = Math.ceil(len / 0.035), bright = (0.10 * Math.max(day * l.dim.x, 0.35) + 0.07 * lamp) * (this.marked ? (this.marked.has(k.it.id) ? 5 : 0.7) : 1) * (1 - 0.5 * foc);
        for (let i = 0, a = k.th - len / 2, x0 = Math.sin(a) * RB, z0 = Math.cos(a) * RB, x1, z1; i < n; i++, x0 = x1, z0 = z1) {
          const m = a + len / n / 2; a += len / n; x1 = Math.sin(a) * RB; z1 = Math.cos(a) * RB; if ((z0 + z1) / 2 * v.D < RB * RB) continue;
          this.put(3, (x0 + x1) / 2, y0, (z0 + z1) / 2, (x1 - x0) / 2, 0, (z1 - z0) / 2, 0, y1 - y0, 0, len / n * RB, y1 - y0, (m - k.th) * RB, len / 2 * RB, 0, 0, k.lit * steady, arc, bright);
        }
      }
      const my = v.rim + 5 * U, mw = 22 * U, mh = 15 * U, turn = this.kick.x * 0.16, ms = Math.sin(turn), mc = Math.cos(turn);
      this.put(7, v.cx + ms * mh, my + mh * mc, 0, mw / 2 * mc, mw / 2 * ms, 0, ms * mh, -mh * mc, 0, mw, mh, 0, 0, 0, 0, 0, 0, arc * this.tip.x);

      // постеры от дальних к ближним; между половинами — сияние лампы
      // на быстром ходу вместо отдельных постеров — смазанная лента: куски от дальней стороны к ближней, слева и справа поровну
      const band = (from, to) => {
        const d = Math.PI / 32; if (fast > 0) for (let j = from; j < to; j++) for (let side = -1; side < 2; side += 2) {
          const a0 = side < 0 ? j * d - Math.PI : Math.PI - (j + 1) * d, a1 = a0 + d, x0 = Math.sin(a0), z0 = Math.cos(a0), x1 = Math.sin(a1), z1 = Math.cos(a1), front = (z0 + z1) / 4 + 0.5;
          this.put(4, (x0 + x1) / 2, 0, (z0 + z1) / 2, (x1 - x0) / 2, 0, (z1 - z0) / 2, 0, this.high.x, 0, this.count, side, a0 / TAU / this.zoom - near(this.turned), 1 / 64 / this.zoom, this.dip(a0), this.dip(a1), mix(0.6, 0.93, front), warm * (0.6 + 0.32 * front), smooth(0, 0.5, fast) * show);
        }
      };
      const at = this.point(0, LH * 0.6, 0), k0 = v.f / v.D, halo = () => { this.glow(at.x, at.y, k0 * 0.95, k0 * 0.62, 0.15 * lamp * lamp * (1 - 0.5 * foc) * show, 3); this.glow(at.x, at.y, k0 * LR * 2.1, k0 * LR * 1.3, 0.30 * lamp ** 3 * show, 2.2, 0.4); };
      let lit = false; band(0, 16);
      for (const k of list) {
        if (!lit && k.far < v.D) { halo(); band(16, 32); lit = true; }
        const z = k.low; if (k.it.face && !k.vis && !k.out && fast < 1 && this.hidden?.has(k.it.id)) this.disc(k, Math.min(1, show * 5)); // постер уже сгорел, а лицо ещё здесь
        if (!k.vis || z > 0.995 || fast >= 1) continue;
        const seen = k.vis * (1 - smooth(0.5, 1, fast)), old = k.swap.x < 1 ? this.cells.get(k.old) : null;
        if (old != null) this.put(0, k.x, k.y, k.zz, k.ux, 0, k.uz, 0, k.vy, 0, k.w, k.h, old, z, 0, 0, k.day, k.warm, seen, 0);
        this.put(0, k.x, k.y, k.zz, k.ux, 0, k.uz, 0, k.vy, 0, k.w, k.h, this.cells.get(k.key), z, k.it.id === this.curId && k.key === this.bigOf ? this.sharp.x * smooth(0.6, 1, k.up) : 0, this.finish(k.it), k.day * (1 + this.pulse.x * 0.1), k.warm, old != null ? seen * clamp(k.swap.x, 0, 1) : seen, 1 - 0.7 * k.up);
        if (k.it.face) this.disc(k, seen);
        if (this.cap.x > 0.01 && z < 0.05) { const ch = k.w * 0.15; this.put(-1, k.x, k.y + k.vy - ch * 0.2, k.zz, k.ux * 1.01, 0, k.uz * 1.01, 0, ch, 0, k.w, ch, shade(String(k.it.id)) + (k.it.d * 97) % 1, this.cap.x, 0, 0, k.day, k.warm, seen); }
      }
      if (!lit) { halo(); band(16, 32); }
      if (this.fly) { // искра: из кнопки по дуге в лампу
        for (let i = 0; i < 18; i++) {
          const t = clamp(this.fly.t - i * 0.009, 0, 1), e = t * t * (3 - 2 * t), x = mix(this.fly.x, at.x, e) + Math.sin(e * Math.PI) * 26 * U, y = mix(this.fly.y, at.y, e), r = (13 - i * 0.55) * U, a = Math.min(1, t * 9) * (1 - i / 18) ** 1.5;
          if (!i) { this.glow(x, y, r * 9, r * 9, 0.4 * a, 3); this.glow(x, y, r, r, 1.4 * a, 0.9, 1); } else this.glow(x, y, r, r, 0.42 * a, 1.4, 0.55);
        }
      }
      this.flush(0, this.ring);
    }

    // лицо человека над его последним фильмом: кружок, повёрнутый к зрителю
    disc(k, seen) {
      const key = 'face ' + k.it.face, img = this.faces.get(k.it.face); k.disc = null; if (!img || k.it.id === this.noFace) return;
      if (!this.cells.has(key) && !this.paint(key, img, '')) return;
      const r = k.h / 1.5 * mix(0.30, 0.13, k.up), e1 = smooth(0.25, 0.9, k.up), y = k.y + k.vy + r * mix(1.35, -1.3, e1), x = k.x + (k.w / 2 - r * 1.3) * e1, c = /^#[0-9a-f]{6}$/i.test(k.it.color || '') ? [1, 3, 5].map(i => (parseInt(k.it.color.slice(i, i + 2), 16) / 255) ** 2.2) : this.lampC;
      k.disc = { x, y, z: k.zz, r }; const e = Math.max(k.warm, 0.5 * seen);
      this.put(8, x, y - r, k.zz, r, 0, 0, 0, r * 2, 0, 1, 1, this.cells.get(key), c[0], c[1], c[2], k.day, e, seen);
    }

    // ---- экран ----
    point(x, y, z) { const v = this.v, w = v.D - z; return { x: v.cx + v.f * x / w, y: v.cy + v.f * ((v.E - y) / w - v.E / v.D) }; }
    frame4(k) { const p = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([a, b]) => this.point(k.x + k.ux * a, k.y + k.vy * b, k.zz + k.uz * a)), xs = p.map(q => q.x), ys = p.map(q => q.y); return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }; }
    rect(id, final) {
      const o = this.cv.getBoundingClientRect(); let q;
      if (final) { // низ постера под меткой — по целевой позе камеры
        if (!this.anim) this.pose(null); // layout() мог прийти только что
        const v = this.view(true), y = v.cy + v.f * v.E * (1 / (v.D - RF) - 1 / v.D), h = this.c.front.t, w = h / 1.5;
        q = { left: v.cx - w / 2, top: y - h, right: v.cx + w / 2, bottom: y };
      } else { const k = this.looks.get(id); if (!k?.it || !this.v) return null; q = this.frame4(k); }
      return { left: q.left + o.left, top: q.top + o.top, width: q.right - q.left, height: q.bottom - q.top };
    }
    hit(x, y) {
      const o = this.cv.getBoundingClientRect(); let best = null; x -= o.left; y -= o.top;
      for (const k of this.order || []) if (k.it && k.vis && !k.it.dying && k.far < (best?.far ?? 99)) { const q = this.frame4(k); if (x > q.left && x < q.right && y > q.top && y < q.bottom) best = k; }
      return best?.it || null;
    }
  };
})();
