import * as THREE from '/vendor/three/three.module.js';

function detectSoftwareGl() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch (_) {
    return true;
  }
}

function setAnisotropy(tex, renderer, max = 8) {
  try {
    if (renderer && renderer.capabilities) {
      tex.anisotropy = Math.min(max, renderer.capabilities.getMaxAnisotropy() || 1);
    }
  } catch (_) {}
}

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x233044);

  const skyGeo = new THREE.PlaneGeometry(14, 14);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xeef5ff, side: THREE.DoubleSide });
  const topPanel = new THREE.Mesh(skyGeo, skyMat);
  topPanel.position.set(0, 6, 0);
  topPanel.rotation.x = Math.PI / 2;
  envScene.add(topPanel);

  const warmGeo = new THREE.PlaneGeometry(8, 8);
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6, side: THREE.DoubleSide });
  const keyPanel = new THREE.Mesh(warmGeo, warmMat);
  keyPanel.position.set(5.5, 3, 4);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const coolGeo = new THREE.PlaneGeometry(8, 8);
  const coolMat = new THREE.MeshBasicMaterial({ color: 0xc5dfff, side: THREE.DoubleSide });
  const fillPanel = new THREE.Mesh(coolGeo, coolMat);
  fillPanel.position.set(-5.5, 2, -3);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const envRT = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose(); skyMat.dispose();
  warmGeo.dispose(); warmMat.dispose();
  coolGeo.dispose(); coolMat.dispose();
  pmrem.dispose();
  return envRT;
}

function createWoodTexture(renderer, baseHex = '#c9854a', grainHex = '#9c5f2f') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = grainHex;
  ctx.lineWidth = 3;
  for (let y = 32; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.24;
  for (let i = 0; i < 64; i += 1) {
    const x = (i * 29) % 256;
    const y = (i * 19) % 256;
    ctx.fillStyle = i % 2 === 0 ? grainHex : '#f5d0a9';
    ctx.fillRect(x, y, 42, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  setAnisotropy(tex, renderer, 8);
  return tex;
}

function createFurTexture(renderer, baseHex, shadeHex, highlightHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Soft tonal clouds for natural plush coat variation
  for (let i = 0; i < 28; i += 1) {
    const cx = (i * 73) % 256;
    const cy = (i * 119) % 256;
    const r = 24 + (i % 5) * 12;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, i % 2 === 0 ? highlightHex : shadeHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Fine directional fur strands
  ctx.lineCap = 'round';
  for (let i = 0; i < 720; i += 1) {
    const x = (i * 41 + (i % 7) * 13) % 256;
    const y = (i * 67 + (i % 11) * 5) % 256;
    const len = 7 + (i % 6) * 2;
    ctx.strokeStyle = i % 3 === 0 ? highlightHex : shadeHex;
    ctx.globalAlpha = i % 3 === 0 ? 0.18 : 0.22;
    ctx.lineWidth = i % 4 === 0 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + ((i % 5) - 2) * 0.9, y + len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  setAnisotropy(tex, renderer, 6);
  return tex;
}

function createTabbyTexture(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Silky smoky silver-blue base coat
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#69788f');
  bg.addColorStop(0.5, '#7c8ca3');
  bg.addColorStop(1, '#5e6c82');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Soft mackerel tabby stripes
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = '#364152';
  for (let y = 14; y < 256; y += 34) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) {
      const wave = Math.sin((x / 256) * Math.PI * 2 + y * 0.04) * 5;
      ctx.lineTo(x, y + wave);
    }
    for (let x = 256; x >= 0; x -= 32) {
      const wave = Math.sin((x / 256) * Math.PI * 2 + y * 0.04) * 5;
      ctx.lineTo(x, y + wave + 11);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Soft lighter fur grain over stripes so they look plush instead of painted
  ctx.lineCap = 'round';
  for (let i = 0; i < 650; i += 1) {
    const x = (i * 53 + (i % 5) * 11) % 256;
    const y = (i * 71 + (i % 9) * 7) % 256;
    ctx.strokeStyle = i % 3 === 0 ? '#cbd5e1' : '#334155';
    ctx.globalAlpha = i % 3 === 0 ? 0.16 : 0.14;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + ((i % 3) - 1) * 0.8, y + 8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  setAnisotropy(tex, renderer, 6);
  return tex;
}

function createIrisTexture(renderer, kind = 'dog') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const cx = 64;
  const cy = 64;
  const r = 60;

  if (kind === 'pin') {
    const grad = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, r);
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(0.55, '#090d16');
    grad.addColorStop(1, '#02040a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'cat') {
    // Luminous emerald-jade feline iris with golden inner glow + vertical slit
    const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.32, '#34d399');
    grad.addColorStop(0.72, '#059669');
    grad.addColorStop(0.92, '#064e3b');
    grad.addColorStop(1, '#022c22');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Fine iris radial fibers
    for (let i = 0; i < 48; i += 1) {
      const a = (i / 48) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(209,250,229,0.28)' : 'rgba(6,78,59,0.32)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54);
      ctx.stroke();
    }

    // Crisp vertical elliptical slit pupil
    ctx.fillStyle = '#05080f';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 13, 39, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Warm golden-amber puppy iris with dark limbal ring + large expressive pupil
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, r);
    grad.addColorStop(0, '#d97706');
    grad.addColorStop(0.45, '#92400e');
    grad.addColorStop(0.84, '#451a03');
    grad.addColorStop(1, '#1c0c04');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(253,230,138,0.24)' : 'rgba(28,12,4,0.3)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);
      ctx.lineTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54);
      ctx.stroke();
    }

    ctx.fillStyle = '#06080f';
    ctx.beginPath();
    ctx.arc(cx, cy, 31, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted soft inner glint + crisp specular handled by 3D catchlights
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  setAnisotropy(tex, renderer, 4);
  return tex;
}

function createContactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.17)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72
  });
  const geo = new THREE.PlaneGeometry(1.18, 1.65);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.008;
  return mesh;
}

function createEyePair(renderer, { scale = 1, kind = 'dog', eyeSpacing = 0.145, rimColor = 0x1f2937 } = {}) {
  const group = new THREE.Group();
  const irisTex = renderer ? createIrisTexture(renderer, kind) : null;
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xfefefe, roughness: 0.14, metalness: 0.02 });
  const irisMat = new THREE.MeshStandardMaterial({
    color: irisTex ? 0xffffff : (kind === 'cat' ? 0x10b981 : 0x451a03),
    map: irisTex,
    roughness: 0.08,
    metalness: 0.06
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.65 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 });

  const eyeGeo = new THREE.SphereGeometry(0.106 * scale, 20, 16);
  const irisGeo = new THREE.CircleGeometry(0.068 * scale, 24);
  const glintMainGeo = new THREE.SphereGeometry(0.02 * scale, 10, 10);
  const glintSubGeo = new THREE.SphereGeometry(0.01 * scale, 8, 8);
  const lidGeo = new THREE.SphereGeometry(0.114 * scale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const rimGeo = new THREE.TorusGeometry(0.101 * scale, 0.008 * scale, 8, 22);

  const makeEye = side => {
    const holder = new THREE.Group();
    holder.position.set(side * eyeSpacing * scale, 0, 0);

    const sclera = new THREE.Mesh(eyeGeo, scleraMat);
    sclera.scale.set(1.0, kind === 'pin' ? 1.12 : 1.04, 0.78);
    holder.add(sclera);

    if (kind !== 'pin') {
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.scale.set(1.02, 1.04, 0.8);
      rim.position.set(0, 0, 0.044 * scale);
      holder.add(rim);
    }

    // Pivot allows smooth independent pupil/iris gaze tracking
    const gazePivot = new THREE.Group();
    gazePivot.position.set(0, 0, 0.082 * scale);
    holder.add(gazePivot);

    const pupil = new THREE.Mesh(irisGeo, irisMat);
    gazePivot.add(pupil);

    const glintMain = new THREE.Mesh(glintMainGeo, glintMat);
    glintMain.position.set(0.022 * scale, 0.026 * scale, 0.012 * scale);
    const glintSub = new THREE.Mesh(glintSubGeo, glintMat);
    glintSub.position.set(-0.02 * scale, -0.022 * scale, 0.012 * scale);
    gazePivot.add(glintMain, glintSub);

    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.scale.set(1.05, 1.14, 0.86);
    lid.rotation.x = -Math.PI / 2;
    holder.add(lid);

    return { holder, gazePivot, pupil, lid, baseZ: 0.082 * scale };
  };

  const left = makeEye(-1);
  const right = makeEye(1);
  group.add(left.holder, right.holder);
  return { group, left, right, lidMat, scale };
}

function createRuledNoteTexture(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#f7f3ba');
  grad.addColorStop(0.65, '#eae38d');
  grad.addColorStop(1, '#d3cc72');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(71, 108, 158, 0.36)';
  ctx.lineWidth = 2;
  for (let y = 24; y < 256; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(220, 68, 68, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.lineTo(28, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  setAnisotropy(tex, renderer, 6);
  return tex;
}

// 1. OG Windows 98 Office Pin Assistant (Clippy on fluttering curled yellow ruled notepad)
function buildOfficePin(renderer) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.08;
  root.add(body);

  let noteGeo = null;
  let noteBaseZ = null;
  let noteMesh = null;
  if (renderer) {
    noteGeo = new THREE.PlaneGeometry(1.38, 1.1, 16, 12);
    const pos = noteGeo.attributes.position;
    noteBaseZ = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const curl = Math.pow((x + 0.69) / 1.38, 2) * 0.14 + Math.sin((y + 0.55) * 1.4) * 0.04;
      noteBaseZ[i] = curl;
      pos.setZ(i, curl);
    }
    noteGeo.computeVertexNormals();
    const noteMat = new THREE.MeshStandardMaterial({
      map: createRuledNoteTexture(renderer),
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    noteMesh = new THREE.Mesh(noteGeo, noteMat);
    noteMesh.rotation.x = -Math.PI / 2 + 0.18;
    noteMesh.rotation.z = -0.22;
    noteMesh.position.set(0.06, 0.04, -0.02);
    noteMesh.receiveShadow = true;
    root.add(noteMesh);
  }

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2c8e4,
    metalness: 0.88,
    roughness: 0.16,
    clearcoat: 0.78,
    clearcoatRoughness: 0.12
  });
  const endTipMat = new THREE.MeshStandardMaterial({
    color: 0x7c85a6,
    metalness: 0.85,
    roughness: 0.22
  });

  const points = [
    new THREE.Vector3(-0.14, 0.92, 0.03),
    new THREE.Vector3(-0.16, 0.52, 0.02),
    new THREE.Vector3(0.0, 0.34, 0.0),
    new THREE.Vector3(0.16, 0.52, -0.02),
    new THREE.Vector3(0.18, 1.08, -0.02),
    new THREE.Vector3(0.01, 1.42, 0.0),
    new THREE.Vector3(-0.22, 1.12, 0.01),
    new THREE.Vector3(-0.23, 0.48, 0.01),
    new THREE.Vector3(-0.2, 0.06, 0.01),
    new THREE.Vector3(0.02, -0.03, 0.0),
    new THREE.Vector3(0.24, 0.12, 0.0),
    new THREE.Vector3(0.27, 0.68, 0.01),
    new THREE.Vector3(0.25, 0.96, 0.02)
  ];
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.45);
  const wireMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 112, 0.052, 16, false), chromeMat);
  wireMesh.castShadow = true;
  body.add(wireMesh);

  const capGeo = new THREE.SphereGeometry(0.052, 10, 10);
  const startCap = new THREE.Mesh(capGeo, endTipMat);
  startCap.position.copy(points[0]);
  const endCap = new THREE.Mesh(capGeo, endTipMat);
  endCap.position.copy(points[points.length - 1]);
  body.add(startCap, endCap);

  const eyes = createEyePair(renderer, { scale: 1.52, kind: 'pin', eyeSpacing: 0.145 });
  eyes.lidMat.color.setHex(0xc8d0e4);
  eyes.group.position.set(0.01, 0.96, 0.155);
  eyes.left.pupil.scale.set(1.16, 1.16, 1.0);
  eyes.right.pupil.scale.set(1.16, 1.16, 1.0);
  body.add(eyes.group);

  const browMat = new THREE.MeshStandardMaterial({ color: 0x0b0f19, roughness: 0.28, metalness: 0.12 });
  const buildCurvedBrow = side => {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.125, -0.026, 0),
      new THREE.Vector3(0, 0.036, 0.012),
      new THREE.Vector3(0.125, -0.026, 0)
    ]);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 18, 0.027, 8, false), browMat);
    mesh.position.set(side * 0.22, 1.21, 0.215);
    mesh.rotation.z = side * -0.18;
    return mesh;
  };
  const leftBrow = buildCurvedBrow(-1);
  const rightBrow = buildCurvedBrow(1);
  body.add(leftBrow, rightBrow);

  return {
    root,
    body,
    noteMesh,
    noteGeo,
    noteBaseZ,
    eyes,
    leftBrow,
    rightBrow,
    type: 'pin'
  };
}

// Helper: seamless rounded two-joint quadruped leg using CapsuleGeometry + sculpted thigh/shoulder + 3-toe cute paw
function buildArticulatedLeg({
  x,
  hipY,
  z,
  isHind = false,
  upperRadiusTop,
  upperRadiusBottom,
  upperLen,
  lowerRadiusTop,
  lowerRadiusBottom,
  lowerLen,
  upperMat,
  lowerMat,
  pawMat,
  pawWidth = 0.048,
  pawHeight = 0.03,
  pawLength = 0.072,
  restHipAngle = 0,
  restKneeAngle = 0
}) {
  const hip = new THREE.Group();
  hip.position.set(x, hipY, z);

  // Rounded muscular shoulder / thigh blend (eliminates boxy seams)
  const capRadius = (upperRadiusTop + upperRadiusBottom) * 0.5;
  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(upperRadiusTop * 1.18, 14, 12), upperMat);
  shoulderCap.scale.set(0.95, 1.14, isHind ? 1.32 : 1.12);
  shoulderCap.position.set(0, -upperLen * 0.14, isHind ? -0.014 : 0.008);
  shoulderCap.castShadow = true;
  hip.add(shoulderCap);

  // Seamless rounded upper leg capsule
  const upperCapsule = new THREE.Mesh(
    new THREE.CapsuleGeometry(capRadius, Math.max(0.02, upperLen - capRadius * 1.1), 8, 14),
    upperMat
  );
  upperCapsule.position.y = -upperLen * 0.5;
  if (isHind) upperCapsule.scale.set(1.04, 1.0, 1.24);
  upperCapsule.castShadow = true;
  hip.add(upperCapsule);

  // Knee / hock pivot
  const knee = new THREE.Group();
  knee.position.set(0, -upperLen, 0);
  hip.add(knee);

  const lowerCapR = (lowerRadiusTop + lowerRadiusBottom) * 0.5;
  const jointKnob = new THREE.Mesh(new THREE.SphereGeometry(lowerRadiusTop * 1.12, 12, 10), isHind ? upperMat : lowerMat);
  jointKnob.scale.set(0.96, 1.05, 1.04);
  knee.add(jointKnob);

  // Seamless rounded lower shin / sock
  const lowerCapsule = new THREE.Mesh(
    new THREE.CapsuleGeometry(lowerCapR, Math.max(0.02, lowerLen - lowerCapR * 1.1), 8, 14),
    lowerMat
  );
  lowerCapsule.position.y = -lowerLen * 0.5;
  lowerCapsule.castShadow = true;
  knee.add(lowerCapsule);

  // Cute multi-toed sculpted paw resting flush on ground plane y = 0
  const paw = new THREE.Group();
  paw.position.set(0, -lowerLen, pawLength * 0.24);

  const pawMain = new THREE.Mesh(new THREE.SphereGeometry(pawWidth * 0.92, 12, 10), pawMat);
  pawMain.scale.set(0.98, pawHeight / pawWidth, pawLength / (pawWidth * 1.72));
  pawMain.position.set(0, pawHeight * 0.16, 0);
  pawMain.castShadow = true;
  paw.add(pawMain);

  const toeGeo = new THREE.SphereGeometry(pawWidth * 0.34, 8, 8);
  for (const dx of [-0.48, 0, 0.48]) {
    const toe = new THREE.Mesh(toeGeo, pawMat);
    toe.scale.set(0.95, 0.72, 1.16);
    toe.position.set(dx * pawWidth, pawHeight * 0.12, pawLength * 0.38 + (dx === 0 ? 0.008 : 0));
    paw.add(toe);
  }

  knee.add(paw);

  hip.rotation.x = restHipAngle;
  knee.rotation.x = restKneeAngle;

  return { hip, knee, paw, restHipAngle, restKneeAngle, isHind };
}

// 2. Expressive Plush 3D Puppy (warm golden coat, amber iris eyes, folded floppy ears, panting tongue, 3-toe paws, fluffy wagging tail)
function buildDog(renderer) {
  const root = new THREE.Group();
  const baseBodyY = 0.50;
  const body = new THREE.Group();
  body.position.y = baseBodyY;
  root.add(body);

  const furTex = renderer ? createFurTexture(renderer, '#cf8840', '#9f5e24', '#efc17c') : null;
  const coatMat = new THREE.MeshStandardMaterial({
    color: furTex ? 0xffffff : 0xcf8840,
    map: furTex,
    roughness: 0.86,
    metalness: 0.02
  });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfdf2de, roughness: 0.9, metalness: 0.0 });
  const earMat = new THREE.MeshStandardMaterial({ color: 0x9c5720, roughness: 0.84, metalness: 0.02 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.1 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.16, metalness: 0.92 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.18 });
  const tongueMat = new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.36 });
  const smileMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.6 });

  // Seamless sculpted torso (ribcage mesh exposed for gentle breathing expansion!)
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.188, 20, 18), coatMat);
  chest.scale.set(0.88, 1.0, 1.24);
  chest.position.set(0, 0.015, 0.21);
  chest.castShadow = true;
  body.add(chest);

  const chestFur = new THREE.Mesh(new THREE.SphereGeometry(0.146, 16, 14), creamMat);
  chestFur.scale.set(0.86, 1.04, 0.78);
  chestFur.position.set(0, -0.02, 0.335);
  body.add(chestFur);

  const waist = new THREE.Mesh(new THREE.CapsuleGeometry(0.148, 0.30, 12, 18), coatMat);
  waist.rotation.x = Math.PI / 2 - 0.04;
  waist.position.set(0, 0.032, -0.01);
  waist.castShadow = true;
  body.add(waist);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), creamMat);
  belly.scale.set(0.86, 0.66, 1.88);
  belly.position.set(0, -0.088, 0.05);
  body.add(belly);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.172, 18, 16), coatMat);
  rump.scale.set(0.9, 0.96, 1.12);
  rump.position.set(0, 0.032, -0.25);
  rump.castShadow = true;
  body.add(rump);

  // Tapered plush neck + Red Collar + dangling Gold Tag
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.11, 0.305);
  neckPivot.rotation.x = 0.42;
  body.add(neckPivot);

  const neckMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.106, 0.15, 10, 16), coatMat);
  neckMesh.scale.set(1.0, 1.0, 1.08);
  neckMesh.position.y = 0.1;
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.025, 10, 24), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.045, 0.012);
  neckPivot.add(collar);

  const tagPivot = new THREE.Group();
  tagPivot.position.set(0, 0.02, 0.145);
  const tag = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.016, 16), goldMat);
  tag.rotation.x = Math.PI / 2;
  tag.position.y = -0.034;
  tagPivot.add(tag);
  neckPivot.add(tagPivot);

  // Cute sculpted puppy head
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.23, 0.025);
  headPivot.rotation.x = -0.42;
  neckPivot.add(headPivot);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.176, 22, 18), coatMat);
  skull.scale.set(0.95, 0.92, 1.02);
  skull.castShadow = true;
  headPivot.add(skull);

  // Fluffy cheek puffs for extra warmth & realism
  const cheekGeo = new THREE.SphereGeometry(0.072, 12, 10);
  const cheekL = new THREE.Mesh(cheekGeo, creamMat);
  cheekL.scale.set(1.05, 0.86, 0.88);
  cheekL.position.set(-0.105, -0.038, 0.098);
  const cheekR = cheekL.clone();
  cheekR.position.x = 0.105;
  headPivot.add(cheekL, cheekR);

  const muzzleTop = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.115, 8, 14), creamMat);
  muzzleTop.rotation.x = Math.PI / 2;
  muzzleTop.scale.set(1.08, 1.0, 0.86);
  muzzleTop.position.set(0, -0.025, 0.178);
  muzzleTop.castShadow = true;
  headPivot.add(muzzleTop);

  const muzzleJaw = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.088, 6, 10), creamMat);
  muzzleJaw.rotation.x = Math.PI / 2;
  muzzleJaw.scale.set(1.0, 1.0, 0.62);
  muzzleJaw.position.set(0, -0.082, 0.16);
  headPivot.add(muzzleJaw);

  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.056, -0.048, 0.215),
    new THREE.Vector3(-0.024, -0.068, 0.236),
    new THREE.Vector3(0.0, -0.054, 0.242),
    new THREE.Vector3(0.024, -0.068, 0.236),
    new THREE.Vector3(0.056, -0.048, 0.215)
  ]);
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 18, 0.007, 6, false), smileMat);
  headPivot.add(mouth);

  const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.055, 6, 10), tongueMat);
  tongue.position.set(0, -0.094, 0.228);
  tongue.rotation.x = 0.72;
  headPivot.add(tongue);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.039, 14, 12), noseMat);
  nose.scale.set(1.24, 0.82, 0.94);
  nose.position.set(0, -0.001, 0.286);
  headPivot.add(nose);

  const eyes = createEyePair(renderer, { scale: 0.58, kind: 'dog', eyeSpacing: 0.145, rimColor: 0x3b200d });
  eyes.lidMat.color.setHex(0xcf8840);
  eyes.group.position.set(0, 0.052, 0.156);
  headPivot.add(eyes.group);

  // Expressive eyebrows + rosy cheeks
  const browMat = new THREE.MeshStandardMaterial({ color: 0x5c3416, roughness: 0.7 });
  const browGeo = new THREE.CapsuleGeometry(0.013, 0.056, 6, 8);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.rotation.z = Math.PI / 2 - 0.14;
  leftBrow.position.set(-0.082, 0.128, 0.148);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.rotation.z = Math.PI / 2 + 0.14;
  rightBrow.position.set(0.082, 0.128, 0.148);
  headPivot.add(leftBrow, rightBrow);

  const blushMat = new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.0 });
  const blushGeo = new THREE.SphereGeometry(0.032, 10, 8);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.25, 0.62, 0.45);
  blushL.position.set(-0.12, -0.012, 0.136);
  const blushR = blushL.clone();
  blushR.position.set(0.12, -0.012, 0.136);
  headPivot.add(blushL, blushR);

  // Folded organic floppy puppy ears (two-part soft curve!)
  const makeEar = side => {
    const p = new THREE.Group();
    p.position.set(side * 0.132, 0.095, 0.0);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), earMat);
    crown.scale.set(0.85, 0.72, 1.0);
    crown.position.set(side * 0.02, 0.01, 0.0);
    const flap = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.14, 8, 12), earMat);
    flap.scale.set(0.54, 1.0, 1.08);
    flap.position.set(side * 0.038, -0.095, 0.02);
    flap.rotation.z = side * 0.24;
    flap.rotation.x = 0.14;
    flap.castShadow = true;
    p.add(crown, flap);
    headPivot.add(p);
    return p;
  };
  const leftEarPivot = makeEar(-1);
  const rightEarPivot = makeEar(1);

  // 4 Seamless Articulated Legs with 3-toe cream paws
  const legs = {
    fl: buildArticulatedLeg({
      x: -0.118, hipY: -0.06, z: 0.24, isHind: false,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.044, upperLen: 0.21,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.035, lowerLen: 0.205,
      upperMat: coatMat, lowerMat: creamMat, pawMat: creamMat,
      pawWidth: 0.048, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.05, restKneeAngle: -0.05
    }),
    fr: buildArticulatedLeg({
      x: 0.118, hipY: -0.06, z: 0.24, isHind: false,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.044, upperLen: 0.21,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.035, lowerLen: 0.205,
      upperMat: coatMat, lowerMat: creamMat, pawMat: creamMat,
      pawWidth: 0.048, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.05, restKneeAngle: -0.05
    }),
    bl: buildArticulatedLeg({
      x: -0.122, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.068, upperRadiusBottom: 0.046, upperLen: 0.225,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.034, lowerLen: 0.215,
      upperMat: coatMat, lowerMat: coatMat, pawMat: creamMat,
      pawWidth: 0.046, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.24, restKneeAngle: -0.42
    }),
    br: buildArticulatedLeg({
      x: 0.122, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.068, upperRadiusBottom: 0.046, upperLen: 0.225,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.034, lowerLen: 0.215,
      upperMat: coatMat, lowerMat: coatMat, pawMat: creamMat,
      pawWidth: 0.046, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.24, restKneeAngle: -0.42
    })
  };
  body.add(legs.fl.hip, legs.fr.hip, legs.bl.hip, legs.br.hip);

  // 4-Segment Fluffy Tapered Wagging Tail with creamy plume tip
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.10, -0.37);
  tailPivot.rotation.x = -0.58;
  body.add(tailPivot);

  const tailSegs = [];
  const tSpecs = [
    { len: 0.12, r: 0.048, mat: coatMat, rotX: -0.16 },
    { len: 0.12, r: 0.046, mat: coatMat, rotX: -0.2 },
    { len: 0.11, r: 0.042, mat: coatMat, rotX: -0.18 },
    { len: 0.10, r: 0.032, mat: creamMat, rotX: -0.12 }
  ];
  let parentTail = tailPivot;
  let prevLen = 0;
  for (const sp of tSpecs) {
    const segPivot = new THREE.Group();
    segPivot.rotation.x = sp.rotX;
    if (prevLen > 0) segPivot.position.y = prevLen - 0.025;
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(sp.r, sp.len * 0.52, 8, 12), sp.mat);
    mesh.position.y = sp.len * 0.5;
    segPivot.add(mesh);
    parentTail.add(segPivot);
    tailSegs.push(segPivot);
    parentTail = segPivot;
    prevLen = sp.len;
  }

  return {
    root,
    body,
    chest,
    baseBodyY,
    neckPivot,
    baseNeckRotX: 0.42,
    tagPivot,
    headPivot,
    baseHeadRotX: -0.42,
    mouth,
    tongue,
    leftBrow,
    rightBrow,
    baseBrowY: 0.128,
    blushMat,
    leftEarPivot,
    rightEarPivot,
    tailPivot,
    tailSegs,
    legs,
    eyes,
    type: 'dog'
  };
}

// 3. Silky 3D Tabby Kitty (silver-blue mackerel tabby + ivory socks + curved whiskers + emerald slit eyes + archable spine + 5-seg S-tail)
function buildCat(renderer) {
  const root = new THREE.Group();
  const baseBodyY = 0.48;
  const body = new THREE.Group();
  body.position.y = baseBodyY;
  root.add(body);

  const tabbyTex = renderer ? createTabbyTexture(renderer) : null;
  const slateMat = new THREE.MeshStandardMaterial({
    color: tabbyTex ? 0xffffff : 0x64748b,
    map: tabbyTex,
    roughness: 0.8,
    metalness: 0.03
  });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf9fafb, roughness: 0.88, metalness: 0.0 });
  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.5 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.36 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.15, metalness: 0.94 });
  const whiskerMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.25 });

  // Sleek chest (exposed for breathing expansion!)
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.148, 20, 18), slateMat);
  chest.scale.set(0.86, 0.98, 1.2);
  chest.position.set(0, 0.01, 0.22);
  chest.castShadow = true;
  body.add(chest);

  const bib = new THREE.Mesh(new THREE.SphereGeometry(0.116, 16, 14), whiteMat);
  bib.scale.set(0.86, 1.04, 0.78);
  bib.position.set(0, -0.02, 0.315);
  body.add(bib);

  // Archable feline mid-back pivot (lets Kitty authentically arch her back during stretch!)
  const spineArch = new THREE.Group();
  spineArch.position.set(0, 0.026, -0.01);
  body.add(spineArch);

  const waist = new THREE.Mesh(new THREE.CapsuleGeometry(0.122, 0.32, 12, 18), slateMat);
  waist.rotation.x = Math.PI / 2;
  waist.castShadow = true;
  spineArch.add(waist);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10), whiteMat);
  belly.scale.set(0.86, 0.62, 1.98);
  belly.position.set(0, -0.092, 0.05);
  spineArch.add(belly);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.154, 18, 16), slateMat);
  rump.scale.set(0.88, 0.96, 1.12);
  rump.position.set(0, 0.028, -0.25);
  rump.castShadow = true;
  body.add(rump);

  // Slender upright feline neck + teal collar + jingling golden bell
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.095, 0.295);
  neckPivot.rotation.x = 0.28;
  body.add(neckPivot);

  const neckMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.084, 0.14, 10, 16), slateMat);
  neckMesh.position.y = 0.10;
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.02, 10, 24), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.042, 0.008);
  neckPivot.add(collar);

  const tagPivot = new THREE.Group();
  tagPivot.position.set(0, 0.032, 0.114);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.031, 14, 12), goldMat);
  bell.position.y = -0.024;
  tagPivot.add(bell);
  neckPivot.add(tagPivot);

  // Refined feline head
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.225, 0.015);
  headPivot.rotation.x = -0.28;
  neckPivot.add(headPivot);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 18), slateMat);
  skull.scale.set(1.08, 0.92, 0.98);
  skull.castShadow = true;
  headPivot.add(skull);

  const cheekMuzzle = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), whiteMat);
  cheekMuzzle.scale.set(1.3, 0.72, 0.86);
  cheekMuzzle.position.set(0, -0.044, 0.132);
  headPivot.add(cheekMuzzle);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.026, 3), pinkMat);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.z = Math.PI;
  nose.position.set(0, -0.022, 0.192);
  headPivot.add(nose);

  // Graceful CURVED tapered whiskers (CatmullRomCurve3 + TubeGeometry)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const dy = -0.028 - i * 0.016;
      const spread = (i - 1) * 0.024;
      const wCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.056, dy, 0.168),
        new THREE.Vector3(side * 0.14, dy + spread * 0.45 + 0.008, 0.16),
        new THREE.Vector3(side * 0.225, dy + spread - 0.012, 0.138)
      ]);
      const whisker = new THREE.Mesh(new THREE.TubeGeometry(wCurve, 10, 0.0028, 5, false), whiskerMat);
      headPivot.add(whisker);
    }
  }

  const eyes = createEyePair(renderer, { scale: 0.58, kind: 'cat', eyeSpacing: 0.138, rimColor: 0x1e293b });
  eyes.lidMat.color.setHex(0x64748b);
  eyes.group.position.set(0, 0.032, 0.138);
  headPivot.add(eyes.group);

  // Expressive feline eyebrows + cute ':3' smiling mouth + blush cheeks
  const browMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
  const browGeo = new THREE.CapsuleGeometry(0.01, 0.048, 5, 8);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.rotation.z = Math.PI / 2 - 0.16;
  leftBrow.position.set(-0.075, 0.102, 0.136);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.rotation.z = Math.PI / 2 + 0.16;
  rightBrow.position.set(0.075, 0.102, 0.136);
  headPivot.add(leftBrow, rightBrow);

  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.038, -0.055, 0.174),
    new THREE.Vector3(-0.015, -0.068, 0.179),
    new THREE.Vector3(0.0, -0.054, 0.181),
    new THREE.Vector3(0.015, -0.068, 0.179),
    new THREE.Vector3(0.038, -0.055, 0.174)
  ]);
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 16, 0.006, 6, false), browMat);
  headPivot.add(mouth);

  const blushMat = new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.0 });
  const blushGeo = new THREE.SphereGeometry(0.028, 10, 8);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.25, 0.58, 0.44);
  blushL.position.set(-0.108, -0.024, 0.128);
  const blushR = blushL.clone();
  blushR.position.set(0.108, -0.024, 0.128);
  headPivot.add(blushL, blushR);

  // Pointed upright triangular ears with pink inner faces
  const outerEarGeo = new THREE.ConeGeometry(0.072, 0.18, 4);
  const innerEarGeo = new THREE.ConeGeometry(0.04, 0.115, 4);
  const makeEar = side => {
    const p = new THREE.Group();
    p.position.set(side * 0.106, 0.15, 0.01);
    p.rotation.z = -side * 0.24;
    p.rotation.y = side * 0.22;
    const outer = new THREE.Mesh(outerEarGeo, slateMat);
    const inner = new THREE.Mesh(innerEarGeo, pinkMat);
    inner.position.set(0, -0.01, 0.025);
    p.add(outer, inner);
    headPivot.add(p);
    return p;
  };
  const leftEarPivot = makeEar(-1);
  const rightEarPivot = makeEar(1);

  // 4 Seamless Slender Feline Legs with crisp White Socks & dainty 3-toe paws
  const legs = {
    fl: buildArticulatedLeg({
      x: -0.098, hipY: -0.055, z: 0.24, isHind: false,
      upperRadiusTop: 0.044, upperRadiusBottom: 0.034, upperLen: 0.20,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.027, lowerLen: 0.205,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.066,
      restHipAngle: 0.03, restKneeAngle: -0.03
    }),
    fr: buildArticulatedLeg({
      x: 0.098, hipY: -0.055, z: 0.24, isHind: false,
      upperRadiusTop: 0.044, upperRadiusBottom: 0.034, upperLen: 0.20,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.027, lowerLen: 0.205,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.066,
      restHipAngle: 0.03, restKneeAngle: -0.03
    }),
    bl: buildArticulatedLeg({
      x: -0.104, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.038, upperLen: 0.215,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.026, lowerLen: 0.215,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.068,
      restHipAngle: 0.28, restKneeAngle: -0.46
    }),
    br: buildArticulatedLeg({
      x: 0.104, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.038, upperLen: 0.215,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.026, lowerLen: 0.215,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.068,
      restHipAngle: 0.28, restKneeAngle: -0.46
    })
  };
  body.add(legs.fl.hip, legs.fr.hip, legs.bl.hip, legs.br.hip);

  // 5-Segment Silky Tapered S-Curve Feline Tail (with soft tabby ring contrast & white tip)
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.092, -0.35);
  tailPivot.rotation.x = -0.32;
  body.add(tailPivot);

  const tailSegs = [];
  const tSpecs = [
    { len: 0.145, r: 0.034, mat: slateMat, rotX: -0.18 },
    { len: 0.14, r: 0.031, mat: ringMat, rotX: -0.08 },
    { len: 0.135, r: 0.028, mat: slateMat, rotX: 0.14 },
    { len: 0.125, r: 0.025, mat: ringMat, rotX: 0.18 },
    { len: 0.115, r: 0.022, mat: whiteMat, rotX: 0.22 }
  ];
  let parentTail = tailPivot;
  let prevLen = 0;
  for (const sp of tSpecs) {
    const segPivot = new THREE.Group();
    segPivot.rotation.x = sp.rotX;
    if (prevLen > 0) segPivot.position.y = prevLen - 0.022;
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(sp.r, sp.len * 0.54, 8, 12), sp.mat);
    mesh.position.y = sp.len * 0.5;
    segPivot.add(mesh);
    parentTail.add(segPivot);
    tailSegs.push(segPivot);
    parentTail = segPivot;
    prevLen = sp.len;
  }

  return {
    root,
    body,
    chest,
    spineArch,
    baseBodyY,
    neckPivot,
    baseNeckRotX: 0.28,
    tagPivot,
    headPivot,
    baseHeadRotX: -0.28,
    leftBrow,
    rightBrow,
    baseBrowY: 0.102,
    blushMat,
    mouth,
    leftEarPivot,
    rightEarPivot,
    tailPivot,
    tailSegs,
    legs,
    eyes,
    type: 'cat'
  };
}

// 4. 3D Doghouse
function buildDogHouse(renderer) {
  const root = new THREE.Group();
  const woodTex = createWoodTexture(renderer, '#c98247', '#965728');
  const wallMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.78, metalness: 0.02 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.55, metalness: 0.06 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x090f1d });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 1.4), trimMat);
  base.position.y = 0.04;
  root.add(base);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.88, 1.24), wallMat);
  cabin.position.y = 0.52;
  cabin.castShadow = true;
  root.add(cabin);

  const doorway = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.62, 0.06), darkMat);
  doorway.position.set(0, 0.36, 0.61);
  const doorArch = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 20), darkMat);
  doorArch.rotation.x = Math.PI / 2;
  doorArch.position.set(0, 0.67, 0.61);
  root.add(doorway, doorArch);

  const doorTrim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 8, 20, Math.PI), trimMat);
  doorTrim.position.set(0, 0.67, 0.635);
  root.add(doorTrim);

  const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 1.48), roofMat);
  roofLeft.position.set(-0.36, 1.15, 0);
  roofLeft.rotation.z = 0.62;
  const roofRight = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 1.48), roofMat);
  roofRight.position.set(0.36, 1.15, 0);
  roofRight.rotation.z = -0.62;
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.5, 12), trimMat);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.set(0, 1.42, 0);
  root.add(roofLeft, roofRight, ridge);

  const gable = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.48, 4), wallMat);
  gable.rotation.y = Math.PI / 4;
  gable.scale.set(1.25, 1, 1.25);
  gable.position.set(0, 1.15, 0);
  root.add(gable);

  const boneBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.05), trimMat);
  boneBar.position.set(0, 1.08, 0.63);
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), trimMat);
  b1.position.set(-0.15, 1.12, 0.63);
  const b2 = b1.clone(); b2.position.set(-0.15, 1.04, 0.63);
  const b3 = b1.clone(); b3.position.set(0.15, 1.12, 0.63);
  const b4 = b1.clone(); b4.position.set(0.15, 1.04, 0.63);
  root.add(boneBar, b1, b2, b3, b4);

  return { root, woodTex };
}

// 5. 3D Cathouse
function buildCatHouse(renderer) {
  const root = new THREE.Group();
  const woodTex = createWoodTexture(renderer, '#e4d5c3', '#bca58b');
  const wallMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.72, metalness: 0.02 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.48, metalness: 0.08 });
  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.55 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.18, metalness: 0.9 });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x090f1d });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.88, 0.09, 24), roofMat);
  base.position.y = 0.045;
  root.add(base);

  const cabin = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.74, 0.86, 24), wallMat);
  cabin.position.y = 0.5;
  cabin.castShadow = true;
  root.add(cabin);

  const doorway = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 22), darkMat);
  doorway.rotation.x = Math.PI / 2;
  doorway.position.set(0, 0.44, 0.68);
  const doorRing = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.036, 10, 24), roofMat);
  doorRing.position.set(0, 0.44, 0.72);
  root.add(doorway, doorRing);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.58, 24), roofMat);
  roof.position.y = 1.18;
  root.add(roof);

  for (const side of [-1, 1]) {
    const earOuter = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.36, 4), roofMat);
    earOuter.position.set(side * 0.4, 1.24, 0.18);
    earOuter.rotation.z = -side * 0.34;
    const earInner = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 4), pinkMat);
    earInner.position.set(side * 0.4, 1.23, 0.24);
    earInner.rotation.z = -side * 0.34;
    root.add(earOuter, earInner);
  }

  const fishBody = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), goldMat);
  fishBody.scale.set(1.4, 0.85, 0.4);
  fishBody.position.set(-0.02, 0.86, 0.72);
  const fishTail = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.1, 3), goldMat);
  fishTail.rotation.z = Math.PI / 2;
  fishTail.position.set(0.12, 0.86, 0.72);
  root.add(fishBody, fishTail);

  return { root, woodTex };
}

function disposeObjectTree(obj) {
  if (!obj) return;
  obj.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
}

function createActorStage(containerEl, initialType = 'pin') {
  const isSoftwareGl = detectSoftwareGl();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch (_) {
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const width = containerEl.clientWidth || 124;
  const height = containerEl.clientHeight || 104;
  renderer.setSize(width, height);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.pointerEvents = 'none';
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const envRT = createStudioEnvironment(renderer);
  scene.environment = envRT.texture;

  const camera = new THREE.PerspectiveCamera(32, width / Math.max(1, height), 0.1, 30);
  camera.position.set(0.0, 0.72, 3.6);
  camera.lookAt(0, 0.44, 0);

  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.08));
  const key = new THREE.DirectionalLight(0xfff5e6, 1.95);
  key.position.set(2.6, 4.0, 3.6);
  if (!isSoftwareGl) {
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
  }
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x93c5fd, 0.95);
  rim.position.set(-2.5, 2.2, -2.6);
  scene.add(rim);

  const shadowDisc = createContactShadow();
  scene.add(shadowDisc);

  let actor = null;
  let camGoalY = 0.72;
  let camGoalZ = 3.55;
  let lookGoalY = 0.42;

  const setType = type => {
    if (actor && actor.type === type) return;
    if (actor) {
      scene.remove(actor.root);
      disposeObjectTree(actor.root);
      actor = null;
    }
    if (type === 'dog') {
      actor = buildDog(renderer);
      camGoalY = 0.72;
      camGoalZ = 3.45;
      lookGoalY = 0.43;
      shadowDisc.scale.set(1.02, 1.02, 1);
    } else if (type === 'cat') {
      actor = buildCat(renderer);
      camGoalY = 0.70;
      camGoalZ = 3.35;
      lookGoalY = 0.44;
      shadowDisc.scale.set(0.94, 0.96, 1);
    } else {
      actor = buildOfficePin(renderer);
      camGoalY = 1.06;
      camGoalZ = 3.65;
      lookGoalY = 0.68;
      shadowDisc.scale.set(1.0, 0.85, 1);
    }
    camera.position.set(0, camGoalY, camGoalZ);
    camera.lookAt(0, lookGoalY, 0);
    scene.add(actor.root);
    if (!isSoftwareGl) {
      try { renderer.compile(scene, camera); } catch (_) {}
    }
  };
  setType(initialType);

  let currentPose = 'idle';
  let currentExpression = 'idle';
  let targetFacingYaw = actor && actor.type === 'pin' ? 0.22 : 1.1;
  let facingYaw = targetFacingYaw;
  let speedRatio = 0;
  let prevSpeedRatio = 0;
  let targetHeadYaw = 0;
  let targetHeadPitch = 0;
  let targetLookX = 0; // -1..1 independent eye gaze
  let targetLookY = 0; // -1..1 independent eye gaze
  let saccadeX = 0;
  let saccadeY = 0;
  let nextSaccadeAt = performance.now() + 1800;
  let attentionLevel = 0;
  let gaitPhase = 0;
  let celebrateUntil = 0;
  let jumpStartAt = 0;
  let blinkUntil = 0;
  let doubleBlinkDue = 0;
  let slowBlinkUntil = 0;
  let earFlickUntil = 0;
  let nextBlinkAt = performance.now() + 2100;
  let nextEarFlickAt = performance.now() + 3400;

  // Second-order spring states for squash-and-stretch, pitch recoil, ear bounce & collar tag swing
  let squash = 0;
  let squashVel = 0;
  let pitchSpring = 0;
  let pitchVel = 0;
  let earSpring = 0;
  let earVel = 0;
  let tagSwing = 0;
  let tagVel = 0;
  let wasAirborne = false;

  let disposed = false;
  let frameId = 0;
  const clock = new THREE.Clock();

  function springStep(value, velocity, target, stiffness, damping, dt) {
    const accel = (target - value) * stiffness - velocity * damping;
    const nextVel = velocity + accel * dt;
    const nextVal = value + nextVel * dt;
    return [nextVal, nextVel];
  }

  function afterDraw(cb) {
    try {
      const gl = renderer.getContext();
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } catch (_) {
      frameId = window.setTimeout(cb, 80);
    }
  }

  function dampAngle(cur, target, lambda, dt) {
    let diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return cur + diff * (1 - Math.exp(-lambda * dt));
  }

  function tick() {
    if (disposed) return;
    const dt = Math.min(0.05, clock.getDelta() || 0.016);
    const now = performance.now();
    const t = clock.elapsedTime;

    if (actor) {
      const celebrating = now < celebrateUntil;
      const jumping = currentPose === 'jump' || (now - jumpStartAt < 540);
      const isZoomies = currentPose === 'zoomies' || speedRatio > 1.45;
      const isProwl = currentPose === 'prowl' && actor.type === 'cat';
      const isMoving = speedRatio > 0.08 && !celebrating;
      const walking = isMoving || currentPose === 'walk' || currentPose === 'run-to-door' || isProwl || isZoomies;
      const sitting = currentPose === 'sit' && !walking && !celebrating && !jumping;
      const sniffing = currentPose === 'sniff' && !walking && !celebrating && !jumping;
      const grooming = currentPose === 'groom' && !walking && !celebrating && !jumping;
      const headTilt = currentPose === 'head_tilt' && !walking && !celebrating && !jumping;
      const happyWig = currentPose === 'happy_wig' && !walking && !celebrating && !jumping;
      const stretching = (currentPose === 'stretch' || currentPose === 'play_bow') && !walking && !celebrating && !jumping;
      const yawning = currentPose === 'yawn' && !walking && !celebrating && !jumping;
      const sleeping = currentPose === 'sleep' && !walking && !celebrating && !jumping;
      const waving = currentPose === 'wave';
      const thinking = currentPose === 'think';
      const lookingAround = currentPose === 'look_around';

      // Braking/acceleration recoil impulse for lively momentum!
      const speedDelta = speedRatio - prevSpeedRatio;
      prevSpeedRatio = speedRatio;
      if (Math.abs(speedDelta) > 0.04) {
        pitchVel += THREE.MathUtils.clamp(speedDelta * 2.2, -2.5, 2.5);
        tagVel += THREE.MathUtils.clamp(-speedDelta * 4.0, -5.0, 5.0);
        earVel += THREE.MathUtils.clamp(Math.abs(speedDelta) * 2.8, 0, 3.2);
      }

      // Advance gait cycle proportionally to ACTUAL ground speed
      const activeSpeed = walking ? Math.max(isProwl ? 0.28 : 0.34, speedRatio) : 0;
      if (walking) {
        gaitPhase += dt * (isProwl ? 3.2 + activeSpeed * 4.2 : (isZoomies ? 8.2 + activeSpeed * 5.2 : 4.2 + activeSpeed * 6.8));
      }

      // Squash & stretch impulse on takeoff / landing
      const airborne = jumping || (celebrating && Math.sin(t * 10) > 0.25);
      if (airborne && !wasAirborne) squashVel += 2.6;
      if (!airborne && wasAirborne) squashVel -= 3.2;
      wasAirborne = airborne;
      [squash, squashVel] = springStep(squash, squashVel, 0, 140, 14, dt);
      const clampedSquash = THREE.MathUtils.clamp(squash, -0.22, 0.24);
      actor.root.scale.set(
        1 - clampedSquash * 0.45,
        1 + clampedSquash,
        1 - clampedSquash * 0.45
      );

      // Update secondary springs
      [pitchSpring, pitchVel] = springStep(pitchSpring, pitchVel, 0, 75, 10, dt);
      [earSpring, earVel] = springStep(earSpring, earVel, 0, 95, 9, dt);
      [tagSwing, tagVel] = springStep(tagSwing, tagVel, walking ? Math.sin(gaitPhase) * 0.28 : 0, 85, 7, dt);

      // Smooth facing yaw
      if (celebrating) {
        facingYaw = dampAngle(facingYaw, Math.sin(t * 9) * 0.9, 10, dt);
      } else {
        facingYaw = dampAngle(facingYaw, targetFacingYaw, walking ? 8.0 : 4.5, dt);
      }
      actor.root.rotation.y = facingYaw;

      // Natural blinking: double-blinks & affectionate slow cat trust-blink!
      const expr = celebrating ? 'excited' : (sleeping ? 'sleepy' : (yawning ? 'sleepy' : currentExpression));
      if (now >= nextBlinkAt && !sleeping && !yawning) {
        blinkUntil = now + 130;
        if (actor.type === 'cat' && (sitting || attentionLevel > 0.5) && Math.random() < 0.35) {
          slowBlinkUntil = now + 620;
        } else if (Math.random() < 0.22) {
          doubleBlinkDue = now + 220;
        }
        nextBlinkAt = now + 2200 + Math.random() * 3400;
      }
      if (doubleBlinkDue && now >= doubleBlinkDue) {
        blinkUntil = now + 110;
        doubleBlinkDue = 0;
      }
      const isSlowBlink = now < slowBlinkUntil;
      const exprLid = expr === 'sleepy' ? 1.85 : (expr === 'happy' || expr === 'excited' ? 0.38 : (expr === 'curious' ? 0.0 : 0.04));
      const targetLidScaleY = sleeping || yawning ? 1.85 : (now < blinkUntil || isSlowBlink ? 1.85 : exprLid);
      if (actor.eyes) {
        const lidRate = isSlowBlink ? 7 : 24;
        const nextY = THREE.MathUtils.damp(actor.eyes.left.lid.scale.y, targetLidScaleY, lidRate, dt);
        actor.eyes.left.lid.scale.y = nextY;
        actor.eyes.right.lid.scale.y = nextY;

        // Subtle organic eye saccades when idle so companions feel alive
        if (now >= nextSaccadeAt && !sleeping) {
          saccadeX = (Math.random() - 0.5) * 0.45;
          saccadeY = (Math.random() - 0.5) * 0.24;
          nextSaccadeAt = now + 1400 + Math.random() * 2600;
        }
        let gx = targetLookX + saccadeX * (1 - attentionLevel * 0.7);
        let gy = targetLookY + saccadeY * (1 - attentionLevel * 0.7);
        if (lookingAround) {
          gx = Math.sin(t * 2.1) * 0.95;
          gy = Math.sin(t * 1.1) * 0.18;
        } else if (thinking) {
          gx = 0.6;
          gy = 0.42;
        } else if (sleeping) {
          gx = 0;
          gy = -0.15;
        }
        const gazeAmpX = 0.022 * actor.eyes.scale;
        const gazeAmpY = 0.016 * actor.eyes.scale;
        const tx = THREE.MathUtils.clamp(gx, -1, 1) * gazeAmpX;
        const ty = THREE.MathUtils.clamp(gy, -1, 1) * gazeAmpY;
        actor.eyes.left.gazePivot.position.x = THREE.MathUtils.damp(actor.eyes.left.gazePivot.position.x, tx, 14, dt);
        actor.eyes.left.gazePivot.position.y = THREE.MathUtils.damp(actor.eyes.left.gazePivot.position.y, ty, 14, dt);
        actor.eyes.right.gazePivot.position.x = THREE.MathUtils.damp(actor.eyes.right.gazePivot.position.x, tx, 14, dt);
        actor.eyes.right.gazePivot.position.y = THREE.MathUtils.damp(actor.eyes.right.gazePivot.position.y, ty, 14, dt);
      }

      // Occasional subtle ear flick
      if (now >= nextEarFlickAt && !sleeping) {
        earFlickUntil = now + 220;
        nextEarFlickAt = now + 3200 + Math.random() * 4400;
      }
      const flicking = now < earFlickUntil;

      if (actor.type === 'pin') {
        let yOff = Math.sin(t * 2.2) * 0.03;
        if (celebrating) yOff = Math.abs(Math.sin(t * 10)) * 0.36;
        else if (jumping) {
          const p = Math.min(1, (now - jumpStartAt) / 540);
          yOff = Math.sin(p * Math.PI) * 0.42;
        } else if (walking) yOff = Math.abs(Math.sin(gaitPhase)) * 0.075;
        else if (sleeping) yOff = -0.10 + Math.sin(t * 1.4) * 0.015;

        actor.root.position.y = THREE.MathUtils.damp(actor.root.position.y, yOff, 14, dt);
        const tiltZ = sleeping
          ? -0.42
          : (waving
            ? Math.sin(t * 8.5) * 0.22
            : (thinking
              ? 0.14 + Math.sin(t * 1.8) * 0.03
              : (walking ? Math.sin(gaitPhase) * 0.11 : Math.sin(t * 1.4) * 0.035 + targetLookX * -0.06)));
        const tiltX = sleeping ? 0.3 : (walking ? 0.09 : (thinking ? -0.06 : targetLookY * -0.07)) + pitchSpring * 0.25;
        actor.body.rotation.z = THREE.MathUtils.damp(actor.body.rotation.z, tiltZ, 10, dt);
        actor.body.rotation.x = THREE.MathUtils.damp(actor.body.rotation.x, tiltX, 10, dt);

        // Animate Clippy's curled yellow ruled notepad flutter
        if (actor.noteGeo && actor.noteBaseZ) {
          const pos = actor.noteGeo.attributes.position;
          const flutterAmp = walking || jumping || celebrating ? 0.065 : 0.016;
          const flutterSpeed = walking || celebrating ? 8.5 : 2.1;
          for (let i = 0; i < pos.count; i += 1) {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const edgeFactor = Math.max(0, (x + 0.69) / 1.38);
            const ripple = Math.sin(t * flutterSpeed + x * 2.8 + y * 1.7) * flutterAmp * edgeFactor;
            pos.setZ(i, actor.noteBaseZ[i] + ripple);
          }
          pos.needsUpdate = true;
        }

        // Classic asymmetric Win98 eyebrows
        const browL = sleeping ? -0.05 : (expr === 'excited' || celebrating || jumping ? 0.105 : (thinking ? 0.1 : (expr === 'curious' ? 0.07 : (expr === 'happy' ? 0.055 : Math.sin(t * 2.6) * 0.02))));
        const browR = sleeping ? -0.05 : (expr === 'excited' || celebrating || jumping ? 0.105 : (thinking ? -0.01 : (expr === 'curious' ? 0.02 : (expr === 'happy' ? 0.055 : Math.sin(t * 2.6) * 0.02))));
        const browTiltL = thinking ? 0.34 : (expr === 'curious' ? 0.32 : (expr === 'happy' || expr === 'excited' ? 0.26 : 0.18));
        const browTiltR = thinking ? -0.04 : (expr === 'curious' ? -0.08 : (expr === 'happy' || expr === 'excited' ? -0.26 : -0.18));
        actor.leftBrow.position.y = THREE.MathUtils.damp(actor.leftBrow.position.y, 1.21 + browL, 12, dt);
        actor.rightBrow.position.y = THREE.MathUtils.damp(actor.rightBrow.position.y, 1.21 + browR, 12, dt);
        actor.leftBrow.rotation.z = THREE.MathUtils.damp(actor.leftBrow.rotation.z, browTiltL, 12, dt);
        actor.rightBrow.rotation.z = THREE.MathUtils.damp(actor.rightBrow.rotation.z, browTiltR, 12, dt);
        shadowDisc.material.opacity = Math.max(0.2, 0.7 - Math.max(0, yOff) * 0.7);
      } else {
        // Quadruped breathing ribcage expansion
        if (actor.chest) {
          const bRate = sleeping ? 1.5 : (isZoomies ? 5.2 : 2.5);
          const bAmp = sleeping ? 0.042 : 0.024;
          const bVal = 1 + Math.sin(t * bRate) * bAmp;
          const baseSx = actor.type === 'cat' ? 0.86 : 0.88;
          const baseSz = actor.type === 'cat' ? 1.2 : 1.24;
          actor.chest.scale.set(baseSx * bVal, bVal * 0.99, baseSz);
        }

        // Collar tag / bell jingle
        if (actor.tagPivot) {
          actor.tagPivot.rotation.x = THREE.MathUtils.clamp(tagSwing, -0.5, 0.5);
          actor.tagPivot.rotation.z = Math.sin(t * (walking ? 12 : 2.4)) * (walking ? 0.2 : 0.04);
        }

        let jumpY = 0;
        if (celebrating) jumpY = Math.abs(Math.sin(t * 9.5)) * 0.19;
        else if (jumping) {
          const p = Math.min(1, (now - jumpStartAt) / 540);
          jumpY = Math.sin(p * Math.PI) * 0.27;
        }
        const breath = Math.sin(t * (sleeping ? 1.5 : 2.5)) * (sleeping ? 0.014 : 0.009);
        const walkBob = walking
          ? Math.abs(Math.sin(gaitPhase)) * (isProwl ? 0.016 : (isZoomies ? 0.056 : 0.032)) * Math.min(1.25, activeSpeed)
          : 0;

        let bodyY = actor.baseBodyY + breath + walkBob + jumpY;
        let bodyPitch = pitchSpring * 0.22;
        let archY = 0.026;
        let archScaleY = 1.0;

        if (sleeping) {
          bodyY = 0.23 + breath;
          bodyPitch = 0.07;
        } else if (sitting || grooming) {
          bodyY = actor.baseBodyY - 0.11 + breath;
          bodyPitch = actor.type === 'cat' ? -0.46 : -0.42;
        } else if (stretching) {
          if (actor.type === 'cat') {
            // Iconic feline arched-back stretch!
            bodyY = actor.baseBodyY + 0.02;
            bodyPitch = -0.04;
            archY = 0.115;
            archScaleY = 1.32;
          } else {
            // Joyful puppy play-bow (front chest low, rump high wagging!)
            bodyY = actor.baseBodyY - 0.11;
            bodyPitch = 0.34;
          }
        } else if (isProwl) {
          bodyY = actor.baseBodyY - 0.095 + walkBob;
          bodyPitch = 0.06;
        } else if (sniffing) {
          bodyY = actor.baseBodyY - 0.035;
          bodyPitch = 0.14;
        } else if (yawning) {
          bodyY = actor.baseBodyY - 0.06 + breath;
          bodyPitch = -0.08;
        } else if (happyWig) {
          bodyY = actor.baseBodyY - 0.02 + Math.abs(Math.sin(t * 14)) * 0.03;
          bodyPitch = Math.sin(t * 10) * 0.05;
        } else if (walking) {
          bodyPitch += Math.sin(gaitPhase * 2) * (isZoomies ? 0.065 : 0.032);
        } else if (celebrating) {
          bodyPitch += Math.sin(t * 14) * 0.09;
        }

        actor.body.position.y = THREE.MathUtils.damp(actor.body.position.y, bodyY, 11, dt);
        actor.body.rotation.x = THREE.MathUtils.damp(actor.body.rotation.x, bodyPitch, 10, dt);

        if (actor.spineArch) {
          actor.spineArch.position.y = THREE.MathUtils.damp(actor.spineArch.position.y, archY, 8, dt);
          actor.spineArch.scale.y = THREE.MathUtils.damp(actor.spineArch.scale.y, archScaleY, 8, dt);
        }

        const swayZ = happyWig
          ? Math.sin(t * 16) * 0.14
          : (walking ? Math.cos(gaitPhase) * (isProwl ? 0.025 : 0.038) : (celebrating ? Math.sin(t * 15) * 0.08 : 0));
        actor.body.rotation.z = THREE.MathUtils.damp(actor.body.rotation.z, swayZ, 11, dt);

        // Ground shadow tracks body & jumps
        const sScale = Math.max(0.5, 1.0 - Math.max(0, jumpY) * 1.1);
        shadowDisc.scale.set(
          actor.type === 'cat' ? sScale * 0.94 : sScale * 1.02,
          actor.type === 'cat' ? sScale * 0.96 : sScale * 1.02,
          1
        );
        shadowDisc.material.opacity = Math.max(0.24, 0.72 - Math.max(0, jumpY) * 0.9);

        // Articulated two-joint legs (including Kitty paw-to-face GROOM pose!)
        const setLegTarget = (leg, phaseOffset, isFront, sideKey) => {
          let hipA = leg.restHipAngle;
          let kneeA = leg.restKneeAngle;
          if (sleeping) {
            if (isFront) { hipA = -1.18; kneeA = 0.28; }
            else { hipA = -1.25; kneeA = 1.45; }
          } else if (grooming) {
            if (sideKey === 'fr') {
              // Kitty lifts right front white paw toward her face & licks rhythmically!
              const lick = Math.sin(t * 8.2);
              hipA = -1.42 + lick * 0.18;
              kneeA = -1.18 + lick * 0.24;
            } else if (isFront) {
              hipA = 0.36; kneeA = -0.02;
            } else {
              hipA = -1.06; kneeA = 1.54;
            }
          } else if (sitting) {
            if (isFront) { hipA = 0.36; kneeA = -0.02; }
            else { hipA = -1.05; kneeA = 1.55; }
          } else if (stretching) {
            if (actor.type === 'cat') {
              if (isFront) { hipA = -0.58; kneeA = 0.08; }
              else { hipA = 0.32; kneeA = -0.22; }
            } else {
              if (isFront) { hipA = -0.96; kneeA = 0.18; }
              else { hipA = 0.24; kneeA = -0.34; }
            }
          } else if (celebrating) {
            const p = Math.sin(t * 14 + phaseOffset);
            hipA = leg.restHipAngle + p * 0.34;
            kneeA = leg.restKneeAngle - Math.max(0, p) * 0.45;
          } else if (walking) {
            const amp = isProwl
              ? 0.42
              : (isZoomies ? 0.68 : Math.min(0.62, 0.28 + activeSpeed * 0.28));
            const swing = Math.sin(gaitPhase + phaseOffset);
            const lift = Math.max(0, Math.cos(gaitPhase + phaseOffset));
            if (isFront) {
              hipA = leg.restHipAngle - swing * amp;
              kneeA = leg.restKneeAngle + lift * (isProwl ? 0.36 : 0.42 + activeSpeed * 0.24);
            } else {
              hipA = leg.restHipAngle - swing * amp * 0.92;
              kneeA = leg.restKneeAngle - lift * (isProwl ? 0.32 : 0.38 + activeSpeed * 0.22);
            }
          }
          leg.hip.rotation.x = THREE.MathUtils.damp(leg.hip.rotation.x, hipA, 13, dt);
          leg.knee.rotation.x = THREE.MathUtils.damp(leg.knee.rotation.x, kneeA, 15, dt);
        };

        setLegTarget(actor.legs.fl, 0, true, 'fl');
        setLegTarget(actor.legs.br, 0.2, false, 'br');
        setLegTarget(actor.legs.fr, Math.PI, true, 'fr');
        setLegTarget(actor.legs.bl, Math.PI + 0.2, false, 'bl');

        // Neck & Head with expressive tilt, grooming nod, yawn, sniff, and live cursor tracking
        let neckX = actor.baseNeckRotX;
        let headX = actor.baseHeadRotX + targetHeadPitch;
        let headY = targetHeadYaw;
        let headZ = 0;

        if (sleeping) {
          neckX = 0.85;
          headX = -0.35;
          headZ = 0.38;
          headY = 0.28;
        } else if (grooming) {
          const lick = Math.sin(t * 8.2);
          neckX = actor.baseNeckRotX + 0.42 + lick * 0.08;
          headX = actor.baseHeadRotX + 0.28 + lick * 0.14;
          headY = -0.26;
          headZ = 0.18 + lick * 0.08;
        } else if (headTilt) {
          neckX = actor.baseNeckRotX + 0.12;
          headX = actor.baseHeadRotX - 0.06;
          headZ = 0.44 + Math.sin(t * 2.2) * 0.04;
          headY = targetHeadYaw * 0.7;
        } else if (yawning) {
          neckX = actor.baseNeckRotX - 0.08;
          headX = actor.baseHeadRotX - 0.28;
          headZ = Math.sin(t * 1.6) * 0.08;
        } else if (sniffing) {
          neckX = actor.baseNeckRotX + 0.58;
          headX = actor.baseHeadRotX + 0.36 + Math.sin(t * 10) * 0.06;
          headY = Math.sin(t * 4.4) * 0.34;
        } else if (sitting) {
          neckX = actor.baseNeckRotX + 0.26;
          headX = actor.baseHeadRotX + 0.12 + targetHeadPitch * 0.65;
          headZ = Math.sin(t * 1.1) * 0.08 + attentionLevel * 0.14;
        } else if (stretching) {
          neckX = actor.baseNeckRotX - 0.18;
          headX = actor.baseHeadRotX - 0.22;
        } else if (isProwl) {
          neckX = actor.baseNeckRotX + 0.34;
          headX = actor.baseHeadRotX - 0.26;
        } else if (walking) {
          neckX = actor.baseNeckRotX + 0.08 + Math.sin(gaitPhase * 2) * 0.045;
          headX = actor.baseHeadRotX - 0.08 + Math.sin(gaitPhase * 2 + 0.5) * 0.035;
        } else if (happyWig) {
          headZ = Math.sin(t * 8) * 0.16;
          headX = actor.baseHeadRotX - 0.08;
        } else {
          headY += Math.sin(t * 0.9) * 0.09;
          headZ = attentionLevel * 0.13 * Math.sin(t * 1.8);
        }

        actor.neckPivot.rotation.x = THREE.MathUtils.damp(actor.neckPivot.rotation.x, neckX, 8, dt);
        actor.headPivot.rotation.x = THREE.MathUtils.damp(actor.headPivot.rotation.x, headX, 9, dt);
        actor.headPivot.rotation.y = THREE.MathUtils.damp(actor.headPivot.rotation.y, headY, 8, dt);
        actor.headPivot.rotation.z = THREE.MathUtils.damp(actor.headPivot.rotation.z, headZ, 8, dt);

        // Expressive Eyebrows, Blush Cheeks & Smile/Tongue
        if (actor.leftBrow && actor.rightBrow) {
          const browLift = expr === 'excited' ? 0.028 : (expr === 'happy' ? 0.018 : (expr === 'curious' || headTilt ? 0.024 : (expr === 'sleepy' ? -0.016 : 0)));
          const leftTilt = expr === 'curious' || headTilt ? 0.3 : (expr === 'happy' || expr === 'excited' ? -0.26 : (expr === 'sleepy' ? 0.22 : -0.14));
          const rightTilt = expr === 'curious' || headTilt ? -0.06 : (expr === 'happy' || expr === 'excited' ? 0.26 : (expr === 'sleepy' ? -0.22 : 0.14));
          actor.leftBrow.position.y = THREE.MathUtils.damp(actor.leftBrow.position.y, actor.baseBrowY + browLift, 12, dt);
          actor.rightBrow.position.y = THREE.MathUtils.damp(actor.rightBrow.position.y, actor.baseBrowY + (expr === 'curious' || headTilt ? -0.008 : browLift), 12, dt);
          actor.leftBrow.rotation.z = THREE.MathUtils.damp(actor.leftBrow.rotation.z, Math.PI / 2 + leftTilt, 12, dt);
          actor.rightBrow.rotation.z = THREE.MathUtils.damp(actor.rightBrow.rotation.z, Math.PI / 2 + rightTilt, 12, dt);
        }
        if (actor.blushMat) {
          const targetBlush = (expr === 'happy' || expr === 'excited' || happyWig || attentionLevel > 0.5) ? 0.56 : 0.0;
          actor.blushMat.opacity = THREE.MathUtils.damp(actor.blushMat.opacity, targetBlush, 8, dt);
        }
        if (actor.mouth) {
          const smileScaleX = yawning ? 1.32 : ((expr === 'happy' || expr === 'excited' || happyWig) ? 1.18 : 1.0);
          const smileScaleY = yawning ? 2.4 : 1.0;
          actor.mouth.scale.x = THREE.MathUtils.damp(actor.mouth.scale.x, smileScaleX, 10, dt);
          actor.mouth.scale.y = THREE.MathUtils.damp(actor.mouth.scale.y, smileScaleY, 10, dt);
        }

        // Dog panting / yawning tongue
        if (actor.tongue) {
          const pant = yawning
            ? 1.75
            : ((!sleeping && (celebrating || happyWig || isZoomies || expr === 'happy' || expr === 'excited' || attentionLevel > 0.3 || walking)) ? 1.14 : 0.32);
          const pantOsc = yawning ? 0.05 : Math.sin(t * (isZoomies ? 15 : 11)) * 0.14 * pant;
          actor.tongue.scale.y = THREE.MathUtils.damp(actor.tongue.scale.y, pant + pantOsc, 11, dt);
        }

        // Ears motion with spring bounce & attentive perk
        if (actor.type === 'dog') {
          const earFlop = walking
            ? Math.abs(Math.sin(gaitPhase)) * (isZoomies ? 0.34 : 0.22)
            : (celebrating || happyWig ? 0.34 : (flicking ? 0.18 : (headTilt ? 0.14 : 0.03)));
          actor.leftEarPivot.rotation.z = THREE.MathUtils.damp(actor.leftEarPivot.rotation.z, -earFlop - earSpring * 0.28, 14, dt);
          actor.rightEarPivot.rotation.z = THREE.MathUtils.damp(actor.rightEarPivot.rotation.z, earFlop + (headTilt ? 0.22 : earSpring * 0.28), 14, dt);
        } else {
          const twitch = flicking ? 0.28 : Math.sin(t * 1.3) * 0.03;
          const perk = attentionLevel * 0.12;
          actor.leftEarPivot.rotation.z = THREE.MathUtils.damp(actor.leftEarPivot.rotation.z, 0.24 - perk + twitch * 0.5, 16, dt);
          actor.rightEarPivot.rotation.z = THREE.MathUtils.damp(actor.rightEarPivot.rotation.z, -0.24 + perk - twitch, 16, dt);
          actor.leftEarPivot.rotation.x = THREE.MathUtils.damp(actor.leftEarPivot.rotation.x, attentionLevel > 0.3 ? 0.18 : 0.0, 12, dt);
          actor.rightEarPivot.rotation.x = THREE.MathUtils.damp(actor.rightEarPivot.rotation.x, attentionLevel > 0.3 ? 0.18 : 0.0, 12, dt);
        }

        // Multi-segment tail animation (energetic dog wag vs graceful travelling cat S-wave)
        const tailSpeed = celebrating || happyWig || isZoomies
          ? 17
          : (walking ? (isProwl ? 3.2 : 7.5 + activeSpeed * 4) : (sleeping ? 1.1 : (actor.type === 'dog' ? 5.2 + attentionLevel * 7 : 2.5 + attentionLevel * 1.2)));
        const baseTailAmp = sleeping
          ? 0.04
          : (actor.type === 'dog'
            ? (celebrating || happyWig || isZoomies ? 0.48 : 0.24 + attentionLevel * 0.2)
            : (0.15 + attentionLevel * 0.08));
        const curlSleep = sleeping ? 0.62 : (sitting && actor.type === 'cat' ? 0.32 : 0);

        actor.tailPivot.rotation.z = Math.sin(t * tailSpeed) * baseTailAmp;
        actor.tailPivot.rotation.y = THREE.MathUtils.damp(actor.tailPivot.rotation.y, curlSleep, 6, dt);
        actor.tailSegs.forEach((seg, idx) => {
          const wave = Math.sin(t * tailSpeed - (idx + 1) * (actor.type === 'cat' ? 0.78 : 0.42)) * (baseTailAmp * (0.68 + idx * 0.26));
          seg.rotation.z = wave;
          const wrapY = sleeping ? 0.42 : (sitting && actor.type === 'cat' ? 0.24 : 0);
          seg.rotation.y = THREE.MathUtils.damp(seg.rotation.y, wrapY, 7, dt);
        });
      }
    }

    renderer.render(scene, camera);
    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  }

  tick();

  return {
    setType,
    setKinematics(opts = {}) {
      if (opts.mode) currentPose = opts.mode;
      if (opts.expression) currentExpression = opts.expression;
      if (typeof opts.vxRatio === 'number') speedRatio = opts.vxRatio;
      if (typeof opts.facingYaw === 'number') targetFacingYaw = opts.facingYaw;
      if (typeof opts.headYaw === 'number') targetHeadYaw = opts.headYaw;
      if (typeof opts.headPitch === 'number') targetHeadPitch = opts.headPitch;
      if (typeof opts.lookX === 'number') targetLookX = opts.lookX;
      if (typeof opts.lookY === 'number') targetLookY = opts.lookY;
      if (typeof opts.attention === 'number') attentionLevel = Math.max(0, Math.min(1, opts.attention));
    },
    setPose(pose, opts = {}) {
      currentPose = pose || 'idle';
      if (opts.expression) currentExpression = opts.expression;
      if (typeof opts.facingX === 'number') targetFacingYaw = opts.facingX;
      if (pose === 'idle' || pose === 'sleep' || pose === 'sit' || pose === 'sniff' || pose === 'stretch' || pose === 'groom' || pose === 'head_tilt' || pose === 'yawn' || pose === 'happy_wig' || pose === 'think' || pose === 'look_around') {
        speedRatio = 0;
      } else if (pose === 'walk' || pose === 'run-to-door' || pose === 'prowl' || pose === 'zoomies') {
        speedRatio = Math.max(0.5, speedRatio || 0.8);
      }
      if (pose === 'jump') { jumpStartAt = performance.now(); squashVel += 2.2; }
      if (pose === 'celebrate') { celebrateUntil = performance.now() + (opts.durationMs || 1500); squashVel += 2.0; }
    },
    triggerCelebrate(durationMs = 1700) {
      celebrateUntil = performance.now() + durationMs;
      squashVel += 2.2;
      earVel += 2.8;
    },
    triggerJump() {
      jumpStartAt = performance.now();
      squashVel += 2.4;
    },
    triggerNudge() {
      earVel += 2.4;
      tagVel += 3.2;
      squashVel += 1.2;
      nextBlinkAt = performance.now() + 80;
    },
    resize(newW, newH) {
      if (disposed || !newW) return;
      const h = newH || newW;
      camera.aspect = newW / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(newW, h);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (actor) disposeObjectTree(actor.root);
      disposeObjectTree(shadowDisc);
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    }
  };
}

// Temporary 3D Doghouse / Cathouse drop animation sized proportionally to the compact companion
function playHouseDropSequence({ houseType = 'dog', startX, startY, targetX, targetY, mode = 'enter', onHouseLanded, onCompanionInDoor, onComplete }) {
  const isSoftwareGl = detectSoftwareGl();
  const host = document.createElement('div');
  host.className = 'fiber-companion-house-host';
  const size = window.innerWidth <= 640 ? 108 : 128;
  host.style.cssText = `position:fixed;left:0;top:0;width:${size}px;height:${size}px;pointer-events:none;z-index:940;transform:translate3d(${Math.round(startX - size / 2)}px,${Math.round(startY - size / 2)}px,0);`;
  document.body.appendChild(host);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, alpha: true });
  } catch (_) {
    host.remove();
    onHouseLanded?.();
    setTimeout(() => { onCompanionInDoor?.(); onComplete?.(); }, 450);
    return () => {};
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(size, size);
  renderer.setClearColor(0x000000, 0);
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const envRT = createStudioEnvironment(renderer);
  scene.environment = envRT.texture;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20);
  camera.position.set(0.35, 1.45, 3.85);
  camera.lookAt(0, 0.62, 0);

  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.02));
  const key = new THREE.DirectionalLight(0xfff7ed, 1.85);
  key.position.set(3, 5, 3.5);
  scene.add(key);

  const house = houseType === 'cat' ? buildCatHouse(renderer) : buildDogHouse(renderer);
  scene.add(house.root);

  let stopped = false;
  let rafId = 0;
  let landedFired = false;
  let inDoorFired = false;
  const startedAt = performance.now();

  const DROP_MS = 560;
  const DOOR_MS = 640;
  const VANISH_MS = 380;
  const TOTAL_MS = DROP_MS + DOOR_MS + VANISH_MS;

  const easeOutBounce = x => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (x < 1 / d1) return n1 * x * x;
    if (x < 2 / d1) { const t = x - 1.5 / d1; return n1 * t * t + 0.75; }
    if (x < 2.5 / d1) { const t = x - 2.25 / d1; return n1 * t * t + 0.9375; }
    const t = x - 2.625 / d1;
    return n1 * t * t + 0.984375;
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    clearTimeout(rafId);
    disposeObjectTree(house.root);
    envRT.dispose();
    renderer.dispose();
    host.remove();
  };

  function loop() {
    if (stopped) return;
    const elapsed = performance.now() - startedAt;

    if (elapsed <= DROP_MS) {
      const p = Math.min(1, elapsed / DROP_MS);
      const dropEase = easeOutBounce(p);
      const xEase = 1 - Math.pow(1 - p, 2);
      const curX = startX + (targetX - startX) * xEase;
      const curY = startY + (targetY - startY) * dropEase;
      host.style.transform = `translate3d(${Math.round(curX - size / 2)}px,${Math.round(curY - size / 2)}px,0)`;
      const s = 0.24 + 0.76 * Math.min(1, p * 1.45);
      house.root.scale.set(s, s, s);
      house.root.rotation.y = (1 - p) * 0.45 - 0.18;
      house.root.rotation.z = Math.sin(p * Math.PI * 2) * 0.08 * (1 - p);
    } else if (elapsed <= DROP_MS + DOOR_MS) {
      if (!landedFired) {
        landedFired = true;
        onHouseLanded?.();
      }
      host.style.transform = `translate3d(${Math.round(targetX - size / 2)}px,${Math.round(targetY - size / 2)}px,0)`;
      const dp = (elapsed - DROP_MS) / DOOR_MS;
      house.root.rotation.y = -0.18 + Math.sin(dp * Math.PI) * 0.06;
      const squashH = 1 + Math.sin(dp * Math.PI * 2) * 0.035;
      house.root.scale.set(1 / Math.sqrt(squashH), squashH, 1 / Math.sqrt(squashH));
      if (mode === 'exit' && !inDoorFired && dp >= 0.72) {
        inDoorFired = true;
        onCompanionInDoor?.();
      }
    } else if (elapsed <= TOTAL_MS) {
      if (mode === 'exit' && !inDoorFired) {
        inDoorFired = true;
        onCompanionInDoor?.();
      }
      const vp = Math.min(1, (elapsed - DROP_MS - DOOR_MS) / VANISH_MS);
      const s = Math.max(0.01, 1 - vp * vp);
      house.root.scale.set(s, s, s);
      house.root.rotation.y += 0.14;
      host.style.opacity = String(Math.max(0, 1 - vp));
    } else {
      cleanup();
      onComplete?.();
      return;
    }

    renderer.render(scene, camera);
    if (isSoftwareGl) rafId = window.setTimeout(loop, 45);
    else rafId = requestAnimationFrame(loop);
  }

  loop();
  return cleanup;
}

window.FiberCompanion3D = {
  createActorStage,
  playHouseDropSequence
};
