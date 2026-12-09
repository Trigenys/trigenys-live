// Fumée de fond, fixe sur toute la page : deux couches de bruit fractal à déformation de domaine
// (technique d'Inigo Quilez). La couche lointaine défile lentement, la proche plus vite : profondeur.
const canvas = document.querySelector<HTMLCanvasElement>(".smoke");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const gl = canvas?.getContext("webgl", { alpha: false, antialias: false }) ?? null;
if (canvas && gl) start(canvas, gl);

function start(canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
  const vs = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
  const fs = `precision mediump float;
uniform vec2 r;uniform float t;uniform float S;uniform float I;uniform vec3 c1;uniform vec3 c2;uniform vec4 P[10];uniform float L[10];
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 R=mat2(.8,.6,-.6,.8);for(int i=0;i<5;i++){v+=a*n(p);p=R*p*2.02;a*=.5;}return v;}
vec2 layer(vec2 p,float t){
  vec2 q=vec2(fbm(p+vec2(0.,t*.05)),fbm(p+vec2(5.2,1.3)-t*.04));
  vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+t*.07),fbm(p+3.*q+vec2(8.3,2.8)-t*.06));
  return vec2(fbm(p+3.2*w),length(q));
}
void main(){
  vec2 uv=gl_FragCoord.xy/r;vec2 a=gl_FragCoord.xy/r.y;
  vec2 disp=vec2(0.);float add=0.;
  for(int i=0;i<10;i++){
    vec2 d=a-P[i].xy;float k=L[i]*exp(-dot(d,d)*14.);
    disp+=k*(vec2(-d.y,d.x)*1.3+P[i].zw*.25);add+=k;
  }
  vec2 F=layer((a+disp*.05+vec2(0.,S*.3-t*.03))*1.1,t*.7);
  vec2 N=layer((a+disp*.16+vec2(3.7,S*.75-t*.045))*2.,t);
  float df=smoothstep(.4,.95,F.x)*.6;
  float dn=smoothstep(.5,.95,N.x)+min(add,1.)*smoothstep(.4,.85,N.x)*.3;
  float v=smoothstep(0.,.2,uv.x)*smoothstep(1.,.8,uv.x)*.5+.5;
  vec3 cf=mix(c1,c2,clamp(F.y*.9-.1,0.,1.))*.7;
  vec3 cn=mix(c1,c2,clamp(N.y*.9-.1+add*.1,0.,1.));
  gl_FragColor=vec4((cf*df+cn*dn*.7)*v*I*.6,1.);
}`;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const pr = gl.createProgram()!;
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (k: string) => gl.getUniformLocation(pr, k);
  const uR = U("r"), uT = U("t"), uS = U("S"), uI = U("I"), uC1 = U("c1"), uC2 = U("c2"), uP = U("P"), uL = U("L");
  document.documentElement.classList.add("smoke-on");

  // basse définition : la fumée est floue par nature, le GPU travaille peu
  const SCALE = 0.3;
  function size() {
    canvas.width = Math.max(64, Math.round(innerWidth * SCALE));
    canvas.height = Math.max(64, Math.round(innerHeight * SCALE));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uR, canvas.width, canvas.height);
    kick();
  }

  const orange = [1, 0.42, 0.17];
  let col = [0.5, 0.5, 0.55], tcol = col.slice();

  // couleur dominante du genre actif : l'image réduite à un pixel, saturée
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  const pc = probe.getContext("2d", { willReadFrequently: true })!;
  function genreColor(img: HTMLImageElement) {
    try {
      pc.drawImage(img, 0, 0, 1, 1);
      const [r, g, b] = pc.getImageData(0, 0, 1, 1).data;
      const v = [r / 255, g / 255, b / 255];
      const avg = (v[0] + v[1] + v[2]) / 3;
      tcol = v.map((c) => Math.min(1, Math.max(0, avg + (c - avg) * 2.2) * 1.5));
      if (reduce) col = tcol;
      kick();
    } catch {}
  }

  // sillage : 10 tourbillons (position, vitesse) qui s'éteignent en ~2 s
  const K = 10;
  const P = new Float32Array(K * 4), L = new Float32Array(K);
  let slot = 0;
  function stir(x: number, y: number, vx: number, vy: number, life: number) {
    P.set([x, y, vx, vy], slot * 4);
    L[slot] = life;
    slot = (slot + 1) % K;
    kick();
  }
  const toShader = (cx: number, cy: number) => [cx / innerHeight, 1 - cy / innerHeight] as const;

  const hero = document.querySelector<HTMLElement>(".hero");
  hero?.addEventListener("genre", (e) => {
    const img = (e as CustomEvent<HTMLImageElement>).detail;
    if (img.complete) genreColor(img);
    else img.addEventListener("load", () => genreColor(img), { once: true });
    if (reduce) return;
    const st = hero.querySelector(".stage")?.getBoundingClientRect();
    if (!st || st.bottom < 0) return;
    const [x, y] = toShader(st.left + st.width / 2, st.top + st.height * 0.55);
    stir(x - 0.12, y, -0.6, 0.3, 0.4);
    stir(x + 0.12, y, 0.6, 0.3, 0.4);
  });

  let lx = 0, ly = 0, lt = 0, has = false;
  if (!reduce) {
    addEventListener("pointermove", (e) => {
      const [x, y] = toShader(e.clientX, e.clientY);
      const now = performance.now();
      if (!has) {
        has = true;
        lx = x; ly = y; lt = now;
        return;
      }
      const dt = Math.max(16, now - lt) / 1000;
      if (Math.hypot(x - lx, y - ly) < 0.025 && now - lt < 90) return;
      let vx = (x - lx) / dt, vy = (y - ly) / dt;
      const sp = Math.hypot(vx, vy);
      if (sp > 3) { vx *= 3 / sp; vy *= 3 / sp; }
      stir(x, y, vx, vy, Math.min(0.6, 0.2 + sp * 0.2));
      lx = x; ly = y; lt = now;
    }, { passive: true });
    document.addEventListener("pointerleave", () => (has = false));
  }

  function draw(t: number) {
    const s = scrollY / innerHeight;
    gl.uniform1f(uT, t);
    gl.uniform1f(uS, s);
    gl.uniform1f(uI, 1 - 0.4 * Math.min(1, s)); // plus discrète sous le hero, pour la lecture
    gl.uniform3f(uC1, orange[0], orange[1], orange[2]);
    gl.uniform3f(uC2, col[0], col[1], col[2]);
    gl.uniform4fv(uP, P);
    gl.uniform1fv(uL, L);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let raf = 0, last = 0;
  const SPEED = 0.4; // dérive lente : la fumée flotte, elle ne défile pas
  const t0 = performance.now();
  function loop(now: number) {
    raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    for (let i = 0; i < 3; i++) col[i] += (tcol[i] - col[i]) * 0.03;
    const fade = Math.exp(-dt * 1.4);
    for (let i = 0; i < K; i++) L[i] *= fade;
    draw(reduce ? 0 : ((now - t0) / 1000) * SPEED);
    if (!reduce) raf = requestAnimationFrame(loop);
  }
  function kick() {
    if (!raf && !document.hidden) raf = requestAnimationFrame(loop);
  }
  addEventListener("resize", size);
  if (reduce) addEventListener("scroll", kick, { passive: true });
  document.addEventListener("visibilitychange", kick);
  size();
}
