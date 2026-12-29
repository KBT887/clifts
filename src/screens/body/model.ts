// Gym Guide's packed mesh stores indexed triangles, positions, normals and region IDs.
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float region;
uniform vec4 view;
uniform float offsetY;
uniform float selected;
out vec3 lightNormal;
out vec3 uv;
out float highlight;
flat out float id;
void main() {
  mat2 turn = mat2(view.x,-view.y,view.y,view.x);
  vec3 p = position * 1.2;
  uv = vec3(p.x*960./966., .5-p.y*960./1850., normal.z);
  p.xz = turn*p.xz;
  gl_Position = vec4(p.x*view.z, (p.y+offsetY)*view.w, -p.z, 1.);
  lightNormal = normal;
  lightNormal.xz = turn*normal.xz;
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
  float shade = .34 + .45*art + .28*max(dot(n,normalize(vec3(-.4,.65,.8))),0.);
  vec3 base = mix(vec3(.65,.68,.72),vec3(1.,.32,.09),smoothstep(.15,.85,highlight));
  color = vec4(base*shade,1.);
}`

export function createModel(canvas: HTMLCanvasElement, data: ArrayBuffer, art: HTMLImageElement[]) {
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
  const state = { angle: 0, zoom: 1, y: 0, selected: 1 }
  const draw = (pick = false) => {
    const scale = Math.min(1, canvas.width / canvas.height * 2) * state.zoom
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform4f(uniform('view'), Math.cos(state.angle), Math.sin(state.angle), scale * canvas.height / canvas.width, scale)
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
