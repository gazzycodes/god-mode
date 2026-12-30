// Draws the lifted page with WebGL. The real page is never touched: this works on a
// picture of it, cut up along the edges the scanner found.
//
// The trick that makes it look like an engine and not a stack of photos: an "owner
// map" the size of the page stores which part each pixel belongs to. Every panel
// draws only its own pixels, and where a child was lifted out it shows frosted glass.
(() => {
  const GM = globalThis.GM;

  const INK = [0.018, 0.028, 0.043];
  const ICE = [0.66, 0.9, 1.0];
  const EMBER = [1.0, 0.62, 0.26];
  const PAD = 46;
  const NONE = [0, 0, 0, 0];
  const DEPTH = 1500;

  const COMMON = `#version 300 es
  precision highp float;
  precision highp int;
  const vec3 INK=vec3(${INK}), ICE=vec3(${ICE}), EMBER=vec3(${EMBER.map((n) => n.toFixed(3))});
  float rbox(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return min(max(q.x,q.y),0.)+length(max(q,0.))-r; }
  `;

  // Shared by whole panels and by their shards: what colour is this spot of the part?
  const SURFACE = `
  uniform sampler2D uTex, uOwn;
  uniform sampler2D uMap;
  uniform vec2 uHalf, uSrc, uView;
  uniform vec4 uRegion;
  uniform float uK, uId, uLift, uDim, uReal;
  uniform vec4 uKey, uVeil;
  uniform float uLight;
  uniform int uMode;
  float mine(vec2 q){
    vec2 s = vec2(textureSize(uMap,0));
    ivec2 i = ivec2(clamp(q/uView*s, vec2(0.), s-1.));
    return abs(texelFetch(uMap,i,0).r*255.-uId)<.5 ? 1. : 0.;
  }
  vec4 surface(vec2 p){
    vec2 local = p+uHalf;
    if(uMode==1) return texture(uOwn, local/(2.*uHalf))*vec4(vec3(uDim),1.);
    if(uMode==3) return vec4(uRegion.rgb*uDim, uRegion.a);
    vec2 q = uSrc + local/uK;
    vec2 uv = q/uView;
    vec2 g = fwidth(q)*.5;
    float own = (mine(q)+mine(q+vec2(g.x,0.))+mine(q-vec2(g.x,0.))+mine(q+vec2(0.,g.y))+mine(q-vec2(0.,g.y)))*.2;
    vec2 in2 = step(vec2(0.),uv)*step(uv,vec2(1.));
    float seen = in2.x*in2.y;
    own *= seen;
    vec3 c = texture(uTex, uv).rgb;
    // Once a pop-up is gone, take its dimming sheet off the picture too.
    vec3 bare = clamp((c-uVeil.rgb*uVeil.a)/(1.-uVeil.a),0.,1.);
    c = mix(c, bare, uLight);
    vec3 key = mix(uKey.rgb, clamp((uKey.rgb-uVeil.rgb*uVeil.a)/(1.-uVeil.a),0.,1.), uLight);
    float picture = 0.;
    if(uMode==2){
      vec2 v=(local-uRegion.xy)/uRegion.zw;
      if(v.x>=0.&&v.y>=0.&&v.x<=1.&&v.y<=1.) { c = texture(uOwn, v).rgb; picture = 1.; }
    }
    vec3 frost = textureLod(uTex, clamp(uv,0.,1.), 6.5).rgb;
    float l = smoothstep(0.,.35,uLift);
    vec3 pane = INK*1.6+ICE*.055;
    vec4 hole = mix(vec4(c,1.), vec4(mix(pane, frost, .10), .42), max(l, 1.-seen));
    vec4 real = vec4(c,1.);
    // As it lifts, a part turns into light on glass: its background becomes the pane,
    // its words and lines glow, and anything with a colour of its own keeps it.
    float holo = uKey.a*(1.-picture)*(1.-uReal)*smoothstep(.12,.85,uLift);
    if(holo>0.){
      vec3 e = abs(c-key);
      float d = clamp(max(e.r,max(e.g,e.b))*1.4/(1.-uVeil.a*(1.-uLight)*.7),0.,1.);
      float sat = max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
      vec3 light = mix(vec3(.84,.955,1.), c*1.05, smoothstep(.09,.3,sat));
      real = mix(real, vec4(mix(pane, light, d), mix(.6,1.,d)), holo);
    }
    vec4 r = mix(hole, real, own);
    r.rgb *= uDim;
    return r;
  }`;

  const PANEL_VS = `${COMMON}
  in vec2 aQ; uniform mat4 uM; uniform vec2 uHalf; uniform float uPad; out vec2 vP;
  void main(){ vP = aQ*(uHalf+uPad); gl_Position = uM*vec4(vP,0.,1.); }`;

  const PANEL_FS = `${COMMON}${SURFACE}
  in vec2 vP; out vec4 o;
  uniform float uRad, uHot, uNear, uAlpha, uGrab, uSheen, uShade;
  void main(){
    float sd = rbox(vP,uHalf,uRad);
    float aa = max(fwidth(sd),.0001);
    float inside = 1.-smoothstep(-.5*aa,.5*aa,sd);
    vec3 glow = mix(ICE,EMBER,uGrab);
    vec4 c = vec4(0.);
    if(inside>0.){
      c = surface(vP);
      c.rgb *= c.a;
      float band = dot(vP/(uHalf+1.), vec2(.55,-.45)) + uSheen;
      c.rgb += ICE*exp(-band*band*7.)*.055*uLift;
      c.rgb += glow*exp(sd*.045)*(.05+.10*uNear+.15*uHot)*uLift;
      float e = 1.-smoothstep(.4*aa,1.7*aa,abs(sd+.8*aa));
      float k = e*uLift*(.5+.3*uNear+.5*uHot);
      c.rgb = mix(c.rgb, glow, min(1.,k)); c.a = max(c.a, k);
      c *= inside;
    }
    if(inside<1.){
      float d = max(sd,0.);
      float sh = exp(-d/15.)*.5*uLift*uShade*step(.5,uId);
      float hl = exp(-d/9.)*(.62*uHot+.12*uNear)*uLift;
      float edge = 1.-smoothstep(${(PAD - 14).toFixed(1)},${PAD.toFixed(1)},d);
      c += vec4(glow*hl, max(sh,hl*.35))*(1.-inside)*edge;
    }
    o = c*uAlpha;
  }`;

  const RIM_VS = `${COMMON}
  in vec4 aR; uniform mat4 uM; uniform vec2 uHalf; uniform float uRad, uThick; out float vN; out float vS;
  void main(){
    vec2 n = vec2(cos(aR.z),sin(aR.z));
    float r = max(uRad,1.5);
    vec2 p = aR.xy*(uHalf-r)+n*r;
    vN = n.x*.35-n.y*.8; vS = aR.w;
    gl_Position = uM*vec4(p,-uThick*aR.w,1.);
  }`;
  const RIM_FS = `${COMMON}
  in float vN; in float vS; out vec4 o; uniform float uLift,uHot,uNear,uAlpha,uGrab;
  void main(){
    vec3 glow = mix(ICE,EMBER,uGrab);
    float lit = .26+.5*max(vN,0.)+.12*max(-vN,0.);
    float a = uLift*mix(.78,.3,vS)*uAlpha;
    vec3 c = mix(INK*4., glow, lit*(.55+.35*uNear+.8*uHot)*mix(1.,.35,vS));
    o = vec4(c*a,a);
  }`;

  const FLAT_VS = `${COMMON} in vec2 aQ; uniform vec4 uRect; uniform vec2 uView; out vec2 vP; uniform vec2 uHalf;
  void main(){ vP=aQ*uHalf; vec2 q=uRect.xy+(aQ*.5+.5)*uRect.zw; gl_Position=vec4(q/uView*2.-1.,0.,1.); }`;
  const MAP_FS = `${COMMON} in vec2 vP; out vec4 o; uniform vec2 uHalf; uniform float uRad,uId;
  void main(){ if(rbox(vP,uHalf,uRad)>0.) discard; o=vec4(uId/255.,0.,0.,1.); }`;

  const ROOM_FS = `${COMMON} in vec2 vP; out vec4 o;
  void main(){ float d=length(vP*vec2(.8,1.)); vec3 c=mix(vec3(.05,.085,.125),INK*.6,smoothstep(.1,1.25,d)); o=vec4(c,1.); }`;

  const FLOOR_VS = `${COMMON} in vec2 aQ; uniform mat4 uM; uniform vec2 uHalf; out vec2 vP; void main(){ vP=aQ*uHalf; gl_Position=uM*vec4(vP,0.,1.); }`;
  const FLOOR_FS = `${COMMON} in vec2 vP; out vec4 o; uniform float uLift, uCell; uniform vec2 uView;
  float grid(float step_, float w){ vec2 g=abs(fract(vP/step_-.5)-.5)*step_/fwidth(vP); return 1.-min(min(g.x,g.y)/w,1.); }
  void main(){
    float f = exp(-max(rbox(vP,uView*.5,0.),0.)/420.);
    float a = (grid(48.*uCell,1.)*.07+grid(240.*uCell,1.2)*.16)*f*uLift;
    o=vec4(ICE*a,a*.6);
  }`;

  const LINE_VS = `${COMMON} in vec4 aL; uniform mat4 uM; out float vA; void main(){ vA=aL.w; gl_Position=uM*vec4(aL.xyz,1.); }`;
  const LINE_FS = `${COMMON} in float vA; out vec4 o; void main(){ o=vec4(ICE*vA,vA); }`;

  const SHARD_VS = `${COMMON}
  in vec4 aA; in vec4 aB;
  uniform mat4 uM; uniform float uT, uBurst; uniform vec2 uHit; uniform vec3 uVel;
  out vec2 vP; out float vE; out float vF;
  mat3 spin(vec3 a,float t){ float c=cos(t),s=sin(t),k=1.-c; return mat3(c+a.x*a.x*k,a.y*a.x*k+a.z*s,a.z*a.x*k-a.y*s,a.x*a.y*k-a.z*s,c+a.y*a.y*k,a.z*a.y*k+a.x*s,a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,c+a.z*a.z*k); }
  void main(){
    vec2 c = aA.zw; vec2 d = c-uHit; float dist = length(d);
    float t = max(0., uT-dist/3600.);
    vec3 axis = normalize(aB.xyz*2.-1.+vec3(.001));
    vec3 p = spin(axis, t*(2.5+7.*aB.x))*vec3(aA.xy-c,0.);
    vec2 dir = dist>.5 ? d/dist : vec2(0.);
    float push = (1.-exp(-3.2*t))*uBurst*(.35+.9*aB.y)*(1.3-min(dist/900.,.8));
    p += vec3(c + dir*push, (aB.z-.25)*push*1.5);
    p += uVel*t*(.55+.6*aB.x);
    p.y += 900.*t*t*(.6+.6*aB.y);
    vP = aA.xy; vE = aB.w; vF = 1.-smoothstep(.32,.95,uT+aB.z*.16);
    gl_Position = uM*vec4(p,1.);
  }`;
  const SHARD_FS = `${COMMON}${SURFACE}
  in vec2 vP; in float vE; in float vF; out vec4 o; uniform float uFlash;
  void main(){
    vec4 c = surface(vP); c.rgb*=c.a;
    float w = fwidth(vE);
    float e = smoothstep(1.-2.2*w,1.-.6*w,vE);
    c.rgb = mix(c.rgb, mix(ICE,vec3(1.),uFlash), e*.85); c.a=max(c.a,e*.85);
    c.rgb += ICE*uFlash*.35;
    o = c*vF;
  }`;

  // ---------------------------------------------------------------- matrices

  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const turn = (rx, ry, rz) => {
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
    // Rx * Ry * Rz, column major 3x3
    return [cy * cz, sx * sy * cz + cx * sz, -cx * sy * cz + sx * sz, -cy * sz, -sx * sy * sz + cx * cz, cx * sy * sz + sx * cz, sy, -sx * cy, cx * cy];
  };

  class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
      if (!gl) throw new Error('no-webgl');
      this.cam = { rx: 0, ry: 0, s: 1, x: 0, y: 0, px: 0, py: 0 };
      this.quality = 1;
      this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      this.p = {};
      for (const [k, v, f] of [['panel', PANEL_VS, PANEL_FS], ['rim', RIM_VS, RIM_FS], ['map', FLAT_VS, MAP_FS], ['room', FLAT_VS, ROOM_FS], ['floor', FLOOR_VS, FLOOR_FS], ['line', LINE_VS, LINE_FS], ['shard', SHARD_VS, SHARD_FS]]) this.p[k] = this.program(v, f);
      this.quad = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
      this.ring = this.buffer(this.ringData());
      this.lines = gl.createBuffer();
      this.lineData = new Float32Array(420 * 32);
      this.shards = new Set();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    program(vs, fs) {
      const gl = this.gl;
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
        p.log = p.log || (() => gl.getShaderInfoLog(s));
      }
      for (const [i, n] of [[0, 'aQ'], [0, 'aR'], [0, 'aL'], [0, 'aA'], [1, 'aB']]) gl.bindAttribLocation(p, i, n);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getProgramInfoLog(p)} ${gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    }
    buffer(data) { const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
    ringData() {
      const v = [];
      const corner = [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]];
      for (let i = 0; i <= 4; i++) {
        const [x, y, a] = corner[i % 4];
        for (let k = 0; k <= (i === 4 ? 0 : 5); k++) { const t = (a + k * 18) * Math.PI / 180; v.push(x, y, t, 0, x, y, t, 1); }
      }
      this.ringCount = v.length / 4;
      return new Float32Array(v);
    }
    texture(source, { mip = false, nearest = false, w, h } = {}) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : nearest ? gl.NEAREST : gl.LINEAR);
      if (mip) { gl.generateMipmap(gl.TEXTURE_2D); if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 6); }
      return t;
    }
    refresh(tex, source) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); }

    // vw, vh: the page area we cover. full: the width the picture spans, scroll bar included.
    load(bitmap, panels, vw, vh, fullW, fullH) {
      const gl = this.gl;
      this.unload();
      this.floor = { x: 0, y: 0, w: vw, h: vh };
      Object.assign(this, { vw, vh, fullW, fullH, scale: bitmap.width / fullW });
      this.tex = this.texture(bitmap, { mip: true });
      this.map = this.texture(null, { nearest: true, w: bitmap.width, h: bitmap.height });
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.map, 0);
      gl.viewport(0, 0, bitmap.width, bitmap.height);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      const { p, u } = this.p.map;
      gl.useProgram(p);
      this.bind(this.quad, 2);
      gl.uniform2f(u.uView, fullW, fullH);
      for (const n of panels) {
        if (n.id > 250) break;
        const r = n.part.rect;
        gl.uniform4f(u.uRect, r.x, r.y, r.w, r.h);
        gl.uniform2f(u.uHalf, r.w / 2, r.h / 2);
        gl.uniform1f(u.uRad, n.radius);
        gl.uniform1f(u.uId, n.id);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.enable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      this.resize();
    }
    unload() {
      const gl = this.gl;
      if (this.tex) { gl.deleteTexture(this.tex); gl.deleteTexture(this.map); this.tex = this.map = null; }
      for (const s of this.shards) gl.deleteBuffer(s.buf);
      this.shards.clear();
    }
    // Applied right before the next frame: resizing wipes the canvas, and a wiped
    // canvas would show as a black flash.
    resize() {
      const cap = Math.min(1, Math.sqrt(8.4e6 / (this.vw * this.vh * this.scale ** 2)));
      const k = this.scale * this.quality * cap;
      const w = Math.round(this.vw * k), h = Math.round(this.vh * k);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    }
    bind(buf, size, second) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0);
      if (second) {
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      } else { gl.disableVertexAttribArray(1); gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0); }
    }

    // ------------------------------------------------------------- the camera

    // cam: { rx, ry } tilt, { s } scale, { px, py } the page point it turns around,
    // { x, y } where that point sits, measured from the middle of the window.
    static look(cam, vw, vh) {
      const r = turn(cam.rx, cam.ry, 0), s = cam.s, D = DEPTH;
      const back = (vx, vy, vz) => { vx -= cam.x; vy -= cam.y; return [(r[0] * vx + r[1] * vy + r[2] * vz) / s + cam.px, (r[3] * vx + r[4] * vy + r[5] * vz) / s + cam.py, (r[6] * vx + r[7] * vy + r[8] * vz) / s]; };
      const eye = back(0, 0, D);
      return {
        r, s, eye,
        project(x, y, z) {
          x = (x - cam.px) * s; y = (y - cam.py) * s; z *= s;
          const w = 1 - (r[2] * x + r[5] * y + r[8] * z) / D;
          return { x: (r[0] * x + r[3] * y + r[6] * z + cam.x) / w + vw / 2, y: (r[1] * x + r[4] * y + r[7] * z + cam.y) / w + vh / 2, w };
        },
        // Where a point on screen meets the plane at height z, in page pixels.
        pick(sx, sy, z) {
          const q = back(sx - vw / 2, sy - vh / 2, 0);
          const t = (z - eye[2]) / (q[2] - eye[2]);
          return { x: eye[0] + (q[0] - eye[0]) * t, y: eye[1] + (q[1] - eye[1]) * t };
        },
      };
    }
    aim() {
      const { cam, vw, vh } = this;
      const v = this.view = Scene.look(cam, vw, vh);
      const r = v.r, s = cam.s, D = DEPTH;
      const m = new Float32Array([r[0] * s, r[1] * s, r[2] * s, 0, r[3] * s, r[4] * s, r[5] * s, 0, r[6] * s, r[7] * s, r[8] * s, 0, 0, 0, 0, 1]);
      for (let i = 0; i < 3; i++) m[12 + i] = -m[i] * cam.px - m[4 + i] * cam.py;
      m[12] += cam.x; m[13] += cam.y;
      // perspective where z = 0 is exactly the screen, pixel for pixel
      const persp = new Float32Array([2 / vw, 0, 0, 0, 0, -2 / vh, 0, 0, 0, 0, -1 / 9000, -1 / D, 0, 0, 0, 1]);
      this.V = mul(persp, m);
    }
    project(x, y, z) { return this.view.project(x, y, z); }
    pick(sx, sy, z) { return this.view.pick(sx, sy, z); }
    model(n) {
      const r = turn(n.rx, n.ry, n.rz), s = n.scale;
      return mul(this.V, new Float32Array([r[0] * s, r[1] * s, r[2] * s, 0, r[3] * s, r[4] * s, r[5] * s, 0, r[6] * s, r[7] * s, r[8] * s, 0, n.x + n.w / 2 + n.dx, n.y + n.h / 2 + n.dy, n.z, 1]));
    }

    // ---------------------------------------------------------------- shatter

    // Cracks run out from the point of impact: rings and spokes, clipped to the part.
    shatter(n, hit, vel) {
      const gl = this.gl, hw = n.w / 2, hh = n.h / 2;
      const reach = Math.hypot(hw + Math.abs(hit.x), hh + Math.abs(hit.y));
      const rings = Math.max(2, Math.min(6, Math.round(reach / 90) + 1));
      const spokes = Math.max(9, Math.min(20, Math.round(8 + reach / 70)));
      const rnd = (a) => (Math.random() - 0.5) * a;
      const pts = [];
      for (let i = 0; i <= rings; i++) {
        const row = [];
        for (let j = 0; j < spokes; j++) {
          const a = ((j + (i % 2) * 0.5) / spokes) * Math.PI * 2 + rnd(0.75 * Math.PI / spokes) * (i ? 1 : 0);
          const rad = i === 0 ? 0 : reach * 1.1 * ((i / rings) ** 1.55) * (1 + (i < rings ? rnd(0.24) : 0.1));
          row.push([hit.x + Math.cos(a) * rad, hit.y + Math.sin(a) * rad]);
        }
        pts.push(row);
      }
      const data = [];
      const clip = (poly, axis, lim, sign) => {
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const ina = (a[axis] - lim) * sign <= 0, inb = (b[axis] - lim) * sign <= 0;
          if (ina) out.push(a);
          if (ina !== inb) { const t = (lim - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
        }
        return out;
      };
      const cell = (poly) => {
        poly = clip(clip(clip(clip(poly, 0, hw, 1), 0, -hw, -1), 1, hh, 1), 1, -hh, -1);
        if (poly.length < 3) return;
        const c = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
        const seed = [Math.random(), Math.random(), Math.random()];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          data.push(...c, ...c, ...seed, 0, ...a, ...c, ...seed, 1, ...b, ...c, ...seed, 1);
        }
      };
      for (let i = 0; i < rings; i++) for (let j = 0; j < spokes; j++) {
        const k = (j + 1) % spokes;
        cell(i === 0 ? [[hit.x, hit.y], pts[1][j], pts[1][k]] : [pts[i][j], pts[i + 1][j], pts[i + 1][k], pts[i][k]]);
      }
      const buf = this.buffer(new Float32Array(data));
      const s = { n, buf, count: data.length / 8, t: 0, dir: 1, hit: [hit.x, hit.y], vel, burst: 190 + Math.min(260, reach * 0.3), M: null, pose: { rx: n.rx, ry: n.ry, rz: n.rz, scale: n.scale, x: n.x, y: n.y, w: n.w, h: n.h, dx: n.dx, dy: n.dy, z: n.z } };
      this.shards.add(s);
      return s;
    }

    // ---------------------------------------------------------------- drawing

    face(u, n) {
      const gl = this.gl;
      gl.uniform2f(u.uHalf, n.w / 2, n.h / 2);
      gl.uniform2f(u.uSrc, n.srcX, n.srcY);
      gl.uniform1f(u.uK, n.k);
      gl.uniform1f(u.uId, n.id);
      gl.uniform1f(u.uLift, n.lift);
      gl.uniform1f(u.uDim, n.dim);
      gl.uniform1i(u.uMode, n.mode);
      gl.uniform4f(u.uKey, ...n.key);
      gl.uniform4f(u.uVeil, ...(n.veil || NONE));
      gl.uniform1f(u.uLight, this.light || 0);
      gl.uniform1f(u.uReal, Math.max(n.hot, n.grab) * 0.94);
      if (n.mode === 3) gl.uniform4f(u.uRegion, ...n.region);
      else if (n.mode) {
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, n.own); gl.activeTexture(gl.TEXTURE0);
        if (n.mode === 2) gl.uniform4f(u.uRegion, ...n.region);
      }
    }
    surfaceSetup(u) {
      const gl = this.gl;
      gl.uniform1i(u.uTex, 0); gl.uniform1i(u.uMap, 1); gl.uniform1i(u.uOwn, 2);
      gl.uniform2f(u.uView, this.fullW, this.fullH);
    }

    draw(panels, lift, fancy) {
      const gl = this.gl;
      if (gl.isContextLost() || !this.tex) return;
      this.resize();
      this.aim();
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.map);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);

      // the room
      let P = this.p.room;
      gl.useProgram(P.p); this.bind(this.quad, 2);
      gl.uniform4f(P.u.uRect, 0, 0, 1, 1); gl.uniform2f(P.u.uView, 1, 1); gl.uniform2f(P.u.uHalf, 1, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (lift > 0.02) {
        P = this.p.floor;
        gl.useProgram(P.p);
        gl.uniformMatrix4fv(P.u.uM, false, mul(this.V, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, this.floor.x + this.floor.w / 2, this.floor.y + this.floor.h / 2, -46, 1])));
        gl.uniform2f(P.u.uHalf, this.floor.w / 2 + 900 / this.cam.s, this.floor.h / 2 + 900 / this.cam.s); gl.uniform2f(P.u.uView, this.floor.w, this.floor.h); gl.uniform1f(P.u.uCell, this.cam.s < 0.34 ? 4 : 1); gl.uniform1f(P.u.uLift, lift);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      const order = panels.filter((n) => !n.gone && n.alpha > 0.004 && n.w > 0.5 && n.h > 0.5 && this.onScreen(n)).sort((a, b) => a.z - b.z || a.id - b.id);
      if (fancy && lift > 0.05) this.drawLines(order, lift);

      const { panel, rim } = this.p;
      gl.useProgram(panel.p);
      this.surfaceSetup(panel.u);
      gl.uniform1f(panel.u.uShade, fancy ? 1 : 0.6);
      gl.uniform1f(panel.u.uSheen, -this.cam.ry * 2.6 + this.cam.rx * 2.2);
      gl.useProgram(rim.p);
      let current = null;
      const use = (P2, buf, size) => { if (current !== P2) { gl.useProgram(P2.p); this.bind(buf, size); current = P2; } };
      for (const n of order) {
        const M = this.model(n);
        if (n.photo) n.matrix = M;
        if (n.lift > 0.02) {
          use(rim, this.ring, 4);
          const u = rim.u;
          gl.uniformMatrix4fv(u.uM, false, M);
          gl.uniform2f(u.uHalf, n.w / 2, n.h / 2); gl.uniform1f(u.uRad, n.radius);
          gl.uniform1f(u.uThick, (n.id ? 7 : 12) * n.lift); gl.uniform1f(u.uLift, n.lift); gl.uniform1f(u.uHot, n.hot); gl.uniform1f(u.uNear, n.near); gl.uniform1f(u.uAlpha, n.alpha); gl.uniform1f(u.uGrab, n.grab);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.ringCount);
        }
        use(panel, this.quad, 2);
        const u = panel.u;
        gl.uniformMatrix4fv(u.uM, false, M);
        this.face(u, n);
        gl.uniform1f(u.uPad, n.lift > 0.01 ? PAD : 0);
        gl.uniform1f(u.uRad, n.radius); gl.uniform1f(u.uHot, n.hot); gl.uniform1f(u.uNear, n.near); gl.uniform1f(u.uAlpha, n.alpha); gl.uniform1f(u.uGrab, n.grab);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      if (this.shards.size) {
        P = this.p.shard;
        gl.useProgram(P.p); this.surfaceSetup(P.u);
        for (const s of this.shards) {
          this.bind(s.buf, 4, true);
          const u = P.u;
          gl.uniformMatrix4fv(u.uM, false, this.model({ ...s.n, ...s.pose }));
          this.face(u, { ...s.n, w: s.pose.w, h: s.pose.h });
          gl.uniform1f(u.uT, s.t); gl.uniform1f(u.uBurst, s.burst); gl.uniform2f(u.uHit, ...s.hit); gl.uniform3f(u.uVel, ...s.vel);
          gl.uniform1f(u.uFlash, Math.max(0, 1 - s.t * 7));
          gl.drawArrays(gl.TRIANGLES, 0, s.count);
        }
        gl.disableVertexAttribArray(1);
      }
    }

    // A rough check that keeps far-away parts of a long page from costing anything.
    onScreen(n) {
      if (n.w * n.h * this.cam.s ** 2 < 2) return false;
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const q = this.view.project(n.x + n.dx + cx * n.w, n.y + n.dy + cy * n.h, n.z);
        if (q.w < 0.05) return true;
        l = Math.min(l, q.x); r = Math.max(r, q.x); t = Math.min(t, q.y); b = Math.max(b, q.y);
      }
      return r > -90 && l < this.vw + 90 && b > -90 && t < this.vh + 90;
    }

    // Thin struts from each lifted part back to where it came from.
    drawLines(order, lift) {
      const gl = this.gl, d = this.lineData;
      let i = 0;
      for (const n of order) {
        if (!n.id || i + 32 > d.length) continue;
        const base = n.up ? n.up.z : 0, bx = n.up ? n.up.ax : 0, by = n.up ? n.up.ay : 0;
        const a = (0.07 + 0.12 * n.near + 0.55 * n.hot) * n.lift * n.alpha;
        const ins = Math.min(5, n.radius * 0.3 + 1);
        for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const lx = cx ? n.w - ins : ins, ly = cy ? n.h - ins : ins;
          d.set([n.x - n.ax + bx + lx, n.y - n.ay + by + ly, base, a * 0.35, n.x + n.dx + lx, n.y + n.dy + ly, n.z, a], i);
          i += 8;
        }
      }
      if (!i) return;
      const { p, u } = this.p.line;
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lines);
      gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, i), gl.DYNAMIC_DRAW);
      this.bind(this.lines, 4);
      gl.uniformMatrix4fv(u.uM, false, this.V);
      gl.drawArrays(gl.LINES, 0, i / 4);
    }

    destroy() { this.unload(); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  }

  GM.Scene = Scene;
})();
