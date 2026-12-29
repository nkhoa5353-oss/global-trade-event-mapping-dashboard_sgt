'use strict';

const globeRadians = Math.PI / 180;

function globePoint(lon, lat) {
  const x = lon * globeRadians;
  const y = lat * globeRadians;
  return [Math.cos(y) * Math.sin(x), Math.sin(y), Math.cos(y) * Math.cos(x)];
}

function globeRotation({ lon, lat }) {
  const yaw = lon * globeRadians;
  const pitch = lat * globeRadians;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [
    cy, -sp * sy, cp * sy,
    0, cp, sp,
    -sy, -sp * cy, cp * cy
  ];
}

function globeProject([x, y, z], m) {
  return [
    m[0] * x + m[3] * y + m[6] * z,
    m[1] * x + m[4] * y + m[7] * z,
    m[2] * x + m[5] * y + m[8] * z
  ];
}

function globeBorders(topology) {
  const { scale, translate } = topology.transform;
  return topology.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return globePoint(x * scale[0] + translate[0], y * scale[1] + translate[1]);
    });
  });
}

function globeWebGL(canvas, image) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, `
      attribute vec2 position;
      void main() { gl_Position = vec4(position, 0.0, 1.0); }
    `],
    [gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform vec2 center;
      uniform float radius;
      uniform mat3 rotation;
      uniform sampler2D earth;
      const float pi = 3.14159265;

      void main() {
        vec2 p = (gl_FragCoord.xy - center) / radius;
        float r = length(p);
        if (r > 1.0) discard;
        vec3 sphere = vec3(p, sqrt(max(0.0, 1.0 - dot(p,p))));
        vec3 geo = vec3(dot(rotation[0], sphere), dot(rotation[1], sphere), dot(rotation[2], sphere));
        float lon = atan(geo.x, geo.z);
        float lat = asin(clamp(geo.y, -1.0, 1.0));
        vec3 color = texture2D(earth, vec2(lon / (2.0 * pi) + .5, .5 - lat / pi)).rgb;
        float light = .64 + .36 * max(0.0, dot(sphere, normalize(vec3(-.28,.36,.9))));
        gl_FragColor = vec4(color * light, clamp((1.0-r)*radius, 0.0, 1.0));
      }
    `]
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  const center = gl.getUniformLocation(program, 'center');
  const radius = gl.getUniformLocation(program, 'radius');
  const rotation = gl.getUniformLocation(program, 'rotation');

  return (frame, matrix) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(center, canvas.width / 2, canvas.height / 2);
    gl.uniform1f(radius, frame.radius * frame.dpi);
    gl.uniformMatrix3fv(rotation, false, matrix);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

function globeCanvasFallback(image) {
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const sourceCtx = source.getContext('2d');
  sourceCtx.drawImage(image, 0, 0);
  const pixels = sourceCtx.getImageData(0, 0, source.width, source.height).data;
  const buffer = document.createElement('canvas');
  const ctx = buffer.getContext('2d');

  return (frame, matrix, output) => {
    const ratio = Math.min(1, 360 / Math.max(frame.width, frame.height));
    const w = Math.max(1, Math.round(frame.width * ratio));
    const h = Math.max(1, Math.round(frame.height * ratio));
    if (buffer.width !== w || buffer.height !== h) {
      buffer.width = w;
      buffer.height = h;
    }
    const data = ctx.createImageData(w, h);
    const r = frame.radius * ratio;
    for (let y = 0; y < h; y++) {
      const ny = (h / 2 - y - .5) / r;
      for (let x = 0; x < w; x++) {
        const nx = (x + .5 - w / 2) / r;
        const depth = 1 - nx * nx - ny * ny;
        if (depth <= 0) continue;
        const nz = Math.sqrt(depth);
        const gx = matrix[0] * nx + matrix[1] * ny + matrix[2] * nz;
        const gy = matrix[3] * nx + matrix[4] * ny + matrix[5] * nz;
        const gz = matrix[6] * nx + matrix[7] * ny + matrix[8] * nz;
        const u = Math.floor((Math.atan2(gx, gz) / (2 * Math.PI) + .5) * source.width) % source.width;
        const v = Math.min(source.height - 1, Math.floor((.5 - Math.asin(Math.max(-1, Math.min(1, gy))) / Math.PI) * source.height));
        const src = (v * source.width + u) * 4;
        const dst = (y * w + x) * 4;
        const light = .67 + .33 * nz;
        for (let channel = 0; channel < 3; channel++) data.data[dst + channel] = pixels[src + channel] * light;
        data.data[dst + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    output.drawImage(buffer, 0, 0, frame.width, frame.height);
  };
}

async function createGlobe(earth, lines) {
  const image = new Image();
  image.src = '/assets/earth.jpg';
  const [response] = await Promise.all([fetch('/assets/world.json'), image.decode()]);
  if (!response.ok) throw new Error('Không tải được bản đồ.');
  const borders = globeBorders(await response.json());
  const ctx = lines.getContext('2d');
  const drawTexture = globeWebGL(earth, image);
  const fallback = drawTexture ? null : globeCanvasFallback(image);

  return (frame, matrix) => {
    const w = Math.round(frame.width * frame.dpi);
    const h = Math.round(frame.height * frame.dpi);
    for (const canvas of [earth, lines]) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }
    ctx.setTransform(frame.dpi, 0, 0, frame.dpi, 0, 0);
    ctx.clearRect(0, 0, frame.width, frame.height);
    if (drawTexture) drawTexture(frame, matrix);
    else fallback(frame, matrix, ctx);

    const { width, height, radius } = frame;
    ctx.beginPath();
    for (const border of borders) {
      let previous = globeProject(border[0], matrix);
      for (let i = 1; i < border.length; i++) {
        const next = globeProject(border[i], matrix);
        if (previous[2] >= 0 || next[2] >= 0) {
          let a = previous, b = next;
          if (a[2] * b[2] < 0) {
            const t = a[2] / (a[2] - b[2]);
            const edge = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), 0];
            if (a[2] < 0) a = edge;
            else b = edge;
          }
          if (a[2] >= 0 && b[2] >= 0) {
            ctx.moveTo(width / 2 + a[0] * radius, height / 2 - a[1] * radius);
            ctx.lineTo(width / 2 + b[0] * radius, height / 2 - b[1] * radius);
          }
        }
        previous = next;
      }
    }
    ctx.strokeStyle = 'rgba(247, 251, 255, .57)';
    ctx.lineWidth = .7;
    ctx.stroke();
  };
}
