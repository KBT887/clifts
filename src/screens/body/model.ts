import { frame } from './guidePose'

// Gym Guide's packed mesh stores indexed triangles, positions, normals and region IDs.
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float region;
uniform vec4 view;
uniform float offsetY;
uniform float selected;
uniform mat4 bones[8];
uniform vec4 offset;
out vec3 lightNormal;
out vec3 uv;
out float highlight;
flat out float id;
void main() {
  mat2 turn = mat2(view.x,-view.y,view.y,view.x);
  vec3 p = position * 1.2;
  uv = vec3(p.x*960./966., .5-p.y*960./1850., normal.z);
  // Blend adjacent joints in bind space. Keep the artwork attached to the resting mesh.
  float side = sign(p.x);
  float x = abs(p.x), y = p.y;
  mat4 skin = bones[0];
  if (y > .60) {
    side = 1.; // Head turns as a unit, unlike the paired limbs.
    skin += (bones[7]-skin)*smoothstep(.60,.72,y);
  } else if (x > .125 && y > -.2 && (x > .21 || y > .28)) {
    mat4 arm = bones[1];
    arm += (bones[2]-arm)*(1.-smoothstep(.245,.355,y));
    arm += (bones[3]-arm)*(1.-smoothstep(.01,.085,y));
    float edge = .18 + .028*smoothstep(.02,.095,p.z);
    float shoulder = smoothstep(edge-.04,edge+.043,x) * (1.-smoothstep(.54,.62,y));
    skin += (arm-skin)*mix(smoothstep(.18,.21,x),shoulder,smoothstep(.29,.43,y));
  } else if (y < .13) {
    mat4 leg = bones[4];
    leg += (bones[5]-leg)*(1.-smoothstep(-.47,-.35,y));
    leg += (bones[6]-leg)*(1.-smoothstep(-.84,-.76,y));
    if (selected == 12. && side < 0.) leg = mat4(1.);
    skin += (leg-skin)*(1.-smoothstep(-.09,.12,y));
  }
  vec3 mirror = vec3(side,1.,1.);
  p = (skin*vec4(p*mirror,1.)).xyz*mirror;
  p.xy += offset.xw*clamp(p.y*2.,0.,1.);
  p.yz += offset.yz;
  p.xz = turn*p.xz;
  gl_Position = vec4(p.x*view.z, (p.y+offsetY)*view.w, -p.z, 1.);
  lightNormal = mat3(skin)*(normal*mirror)*mirror;
  lightNormal.xz = turn*lightNormal.xz;
  highlight = region == selected ? 1. : 0.;
  id = region;
}`

const fragment = `#version 300 es
precision highp float;
in vec3 lightNormal;
in vec3 uv;
in float highlight;
flat in float id;
uniform bool picking;
uniform sampler2D frontArt;
uniform sampler2D backArt;
out vec4 color;
void main() {
  if (picking) { color = vec4(id/255.,0.,0.,1.); return; }
  float art = mix(texture(backArt,vec2(.5-uv.x,uv.y)).r,
                  texture(frontArt,vec2(.5+uv.x,uv.y)).r, smoothstep(-.15,.15,uv.z));
  vec3 n = normalize(lightNormal);
  float key = max(dot(n,normalize(vec3(-.4,.65,.8))),0.);
  float rim = pow(1.-abs(n.z),3.);
  // Chest fibres fan toward the shoulder. Arm and leg fibres follow the limb.
  float x = abs(uv.x);
  float across = id == 1. ? uv.y + x*(uv.y-.24)*2. :
    (id >= 2. && id <= 5. ? x - .69*uv.y : x);
  float phase = across*680. + 3.*sin(uv.y*37.+x*22.);
  float fibre = id == 0. ? 0. : sin(phase)*(1.-smoothstep(1.8,4.,fwidth(phase)));
  float shade = .17 + .61*art + .32*key + .052*fibre*smoothstep(.2,.8,art);
  vec3 base = mix(vec3(.74,.76,.79),vec3(1.,.36,.12),smoothstep(.15,.85,highlight));
  color = vec4(base*shade + .14*rim,1.);
}`

export function createModel(canvas: HTMLCanvasElement, data: ArrayBuffer, art: HTMLImageElement[], label: HTMLElement) {
  const gl = canvas.getContext('webgl2', { antialias: false })
  if (!gl) throw Error('WebGL unavailable')
  const program = gl.createProgram()!
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? '')
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.disable(gl.DITHER)
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const [vertices, triangles] = new Uint32Array(data, 0, 2)
  const buffers: WebGLBuffer[] = []
  const upload = (target: number, bytes: ArrayBufferView<ArrayBuffer>) => {
    const buffer = gl.createBuffer()!
    buffers.push(buffer)
    gl.bindBuffer(target, buffer)
    gl.bufferData(target, bytes, gl.STATIC_DRAW)
  }
  upload(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(data, 8, triangles * 3))
  let offset = 8 + triangles * 12
  const attribute = (index: number, bytes: ArrayBufferView<ArrayBuffer>, type: number, size: number) => {
    upload(gl.ARRAY_BUFFER, bytes)
    gl.enableVertexAttribArray(index)
    gl.vertexAttribPointer(index, size, type, size === 3, 0, 0)
    offset += Math.ceil(bytes.byteLength / 4) * 4
  }
  attribute(0, new Int16Array(data, offset, vertices * 3), gl.SHORT, 3)
  attribute(1, new Int8Array(data, offset, vertices * 3), gl.BYTE, 3)
  attribute(2, new Uint8Array(data, offset, vertices), gl.UNSIGNED_BYTE, 1)
  const textures = art.map((image, i) => {
    const texture = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform1i(uniform(i ? 'backArt' : 'frontArt'), i)
    return texture
  })
  const state = { angle: 0, zoom: 1, y: 0, selected: 1, rep: null as number | null, idle: 0 }
  const draw = (pick = false) => {
    if (!canvas.height || !canvas.width) return
    const { matrices, offset, anchor } = frame(state.selected, state.rep,
      .006 * Math.sin(state.idle * 1.5), .012 * Math.sin(state.idle * .85))
    const reach = state.rep !== null && [1, 2, 12].includes(state.selected) ? .9 : .5
    const scale = Math.min(state.selected === 16 && state.rep !== null ? .95 : 1, canvas.width / canvas.height / reach) * state.zoom
    const c = Math.cos(state.angle), s = Math.sin(state.angle)
    const width = scale * canvas.height / canvas.width
    const [x, y, z] = anchor
    const side = s > .001 && state.selected !== 12 && state.selected !== 17 ? -1 : 1
    const px = ((side*x + offset[0]*Math.min(1, Math.max(0, y*2)))*c + z*s)*width
    const py = (y+state.y)*scale
    label.hidden = Math.abs(px) > .97 || Math.abs(py) > .95 || (state.rep === null && z*c-side*x*s < -.035)
    label.style.left = (1+px)*50+'%'
    label.style.top = (1-py)*50+'%'
    const left = px < 0 ? px > -.32 : px > .32
    label.style.transform = left ? 'translate(-100%,-50%)' : 'translateY(-50%)'
    label.style.flexDirection = left ? 'row-reverse' : 'row'
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniformMatrix4fv(uniform('bones[0]'), false, matrices)
    gl.uniform4fv(uniform('offset'), offset)
    gl.uniform4f(uniform('view'), c, s, width, scale)
    gl.uniform1f(uniform('offsetY'), state.y)
    gl.uniform1f(uniform('selected'), state.selected)
    gl.uniform1i(uniform('picking'), Number(pick))
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.drawElements(gl.TRIANGLES, triangles * 3, gl.UNSIGNED_INT, 0)
  }
  const resize = new ResizeObserver(() => {
    const ratio = 2
    canvas.width = Math.round(canvas.clientWidth * ratio)
    canvas.height = Math.round(canvas.clientHeight * ratio)
    draw()
  })
  resize.observe(canvas)
  return {
    state, draw,
    pick(x: number, y: number) {
      const rect = canvas.getBoundingClientRect()
      const pixel = new Uint8Array(4)
      draw(true)
      gl.readPixels(Math.floor((x-rect.left)*canvas.width/rect.width), Math.floor((rect.bottom-y)*canvas.height/rect.height), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      draw()
      return pixel[0]
    },
    dispose() {
      resize.disconnect()
      buffers.forEach(b => gl.deleteBuffer(b))
      textures.forEach(t => gl.deleteTexture(t))
      gl.deleteProgram(program)
    },
  }
}
