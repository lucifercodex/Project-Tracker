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

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1f2937);

  const skyGeo = new THREE.PlaneGeometry(14, 14);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xe6f0ff, side: THREE.DoubleSide });
  const topPanel = new THREE.Mesh(skyGeo, skyMat);
  topPanel.position.set(0, 6, 0);
  topPanel.rotation.x = Math.PI / 2;
  envScene.add(topPanel);

  const warmGeo = new THREE.PlaneGeometry(8, 8);
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xfff3db, side: THREE.DoubleSide });
  const keyPanel = new THREE.Mesh(warmGeo, warmMat);
  keyPanel.position.set(5.5, 3, 4);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const coolGeo = new THREE.PlaneGeometry(8, 8);
  const coolMat = new THREE.MeshBasicMaterial({ color: 0xcfe2ff, side: THREE.DoubleSide });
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
  for (let i = 0; i < 48; i += 1) {
    const x = (i * 29) % 256;
    const y = (i * 19) % 256;
    ctx.fillStyle = i % 2 === 0 ? grainHex : '#f5d0a9';
    ctx.fillRect(x, y, 42, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  try {
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  } catch (_) {}
  return tex;
}

function createFurTexture(renderer, baseHex, shadeHex, speckleHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 240; i += 1) {
    const x = (i * 37) % 128;
    const y = (i * 53) % 128;
    ctx.fillStyle = i % 3 === 0 ? speckleHex : shadeHex;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(x, y, 2, 7);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  try {
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1);
  } catch (_) {}
  return tex;
}

function createContactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.44)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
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

function createEyePair(scale = 1, irisColor = 0x111827, verticalPupil = false, eyeSpacing = 0.145) {
  const group = new THREE.Group();
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.02 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: irisColor, roughness: 0.12, metalness: 0.06 });
  const corePupilMat = new THREE.MeshStandardMaterial({ color: 0x05080f, roughness: 0.08 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 });

  const eyeGeo = new THREE.SphereGeometry(0.105 * scale, 16, 14);
  const pupilGeo = verticalPupil
    ? new THREE.BoxGeometry(0.036 * scale, 0.086 * scale, 0.034 * scale)
    : new THREE.SphereGeometry(0.064 * scale, 12, 12);
  const glintGeo = new THREE.SphereGeometry(0.022 * scale, 8, 8);
  const lidGeo = new THREE.SphereGeometry(0.112 * scale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);

  const makeEye = side => {
    const holder = new THREE.Group();
    holder.position.set(side * eyeSpacing * scale, 0, 0);
    const sclera = new THREE.Mesh(eyeGeo, scleraMat);
    sclera.scale.set(1, 1.08, 0.78);
    holder.add(sclera);

    const pupil = new THREE.Mesh(pupilGeo, irisColor === 0x111827 ? corePupilMat : pupilMat);
    pupil.position.set(0, 0, 0.058 * scale);
    holder.add(pupil);

    if (verticalPupil) {
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.018 * scale, 0.072 * scale, 0.025 * scale), corePupilMat);
      slit.position.set(0, 0, 0.072 * scale);
      holder.add(slit);
    }

    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(0.024 * scale, 0.028 * scale, 0.092 * scale);
    holder.add(glint);

    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.scale.set(1.04, 1.12, 0.84);
    lid.rotation.x = -Math.PI / 2;
    holder.add(lid);

    return { holder, pupil, lid };
  };

  const left = makeEye(-1);
  const right = makeEye(1);
  group.add(left.holder, right.holder);
  return { group, left, right, lidMat };
}

function createRuledNoteTexture(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#f4f0b2');
  grad.addColorStop(0.65, '#e7e18f');
  grad.addColorStop(1, '#d1ca72');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(71, 108, 158, 0.35)';
  ctx.lineWidth = 2;
  for (let y = 24; y < 256; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  try {
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1);
  } catch (_) {}
  return tex;
}

// 1. OG Windows 98 Office Pin Assistant (Clippy on curled yellow ruled notepad)
function buildOfficePin(renderer) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.08;
  root.add(body);

  if (renderer) {
    const noteGeo = new THREE.PlaneGeometry(1.36, 1.08, 16, 12);
    const pos = noteGeo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const curl = Math.pow((x + 0.68) / 1.36, 2) * 0.14 + Math.sin((y + 0.54) * 1.4) * 0.04;
      pos.setZ(i, curl);
    }
    noteGeo.computeVertexNormals();
    const noteMat = new THREE.MeshStandardMaterial({
      map: createRuledNoteTexture(renderer),
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    const noteMesh = new THREE.Mesh(noteGeo, noteMat);
    noteMesh.rotation.x = -Math.PI / 2 + 0.18;
    noteMesh.rotation.z = -0.22;
    noteMesh.position.set(0.06, 0.04, -0.02);
    noteMesh.receiveShadow = true;
    root.add(noteMesh);
  }

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xb8c0dc,
    metalness: 0.86,
    roughness: 0.2,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16
  });
  const endTipMat = new THREE.MeshStandardMaterial({
    color: 0x7c85a6,
    metalness: 0.84,
    roughness: 0.24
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
  const wireMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 110, 0.052, 16, false), chromeMat);
  wireMesh.castShadow = true;
  body.add(wireMesh);

  const capGeo = new THREE.SphereGeometry(0.052, 10, 10);
  const startCap = new THREE.Mesh(capGeo, endTipMat);
  startCap.position.copy(points[0]);
  const endCap = new THREE.Mesh(capGeo, endTipMat);
  endCap.position.copy(points[points.length - 1]);
  body.add(startCap, endCap);

  const eyes = createEyePair(1.5, 0x05080f, false, 0.145);
  eyes.lidMat.color.setHex(0xc4cce0);
  eyes.group.position.set(0.01, 0.96, 0.155);
  eyes.left.pupil.scale.set(1.22, 1.22, 1.0);
  eyes.right.pupil.scale.set(1.22, 1.22, 1.0);
  body.add(eyes.group);

  const browMat = new THREE.MeshStandardMaterial({ color: 0x0b0f19, roughness: 0.3, metalness: 0.1 });
  const buildCurvedBrow = side => {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.12, -0.025, 0),
      new THREE.Vector3(0, 0.032, 0.01),
      new THREE.Vector3(0.12, -0.025, 0)
    ]);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 16, 0.026, 8, false), browMat);
    mesh.position.set(side * 0.22, 1.2, 0.21);
    mesh.rotation.z = side * -0.18;
    return mesh;
  };
  const leftBrow = buildCurvedBrow(-1);
  const rightBrow = buildCurvedBrow(1);
  body.add(leftBrow, rightBrow);

  return {
    root,
    body,
    eyes,
    leftBrow,
    rightBrow,
    type: 'pin'
  };
}

// Helper: build a realistic two-joint quadruped leg with upper thigh, knee/hock joint, lower shin, and sculpted paw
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
  pawHeight = 0.032,
  pawLength = 0.072,
  restHipAngle = 0,
  restKneeAngle = 0
}) {
  const hip = new THREE.Group();
  hip.position.set(x, hipY, z);

  // Joint cap for clean shoulder/hip silhouette
  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(upperRadiusTop * 1.06, 12, 10), upperMat);
  hip.add(shoulderCap);

  // Upper segment extending downward from hip
  const upperGeo = new THREE.CylinderGeometry(upperRadiusTop, upperRadiusBottom, upperLen, 12);
  const upperMesh = new THREE.Mesh(upperGeo, upperMat);
  upperMesh.position.y = -upperLen * 0.5;
  if (isHind) upperMesh.scale.set(1.06, 1.0, 1.22);
  upperMesh.castShadow = true;
  hip.add(upperMesh);

  // Knee / hock pivot at bottom of upper segment
  const knee = new THREE.Group();
  knee.position.set(0, -upperLen, 0);
  hip.add(knee);

  const jointKnob = new THREE.Mesh(new THREE.SphereGeometry(lowerRadiusTop * 1.05, 10, 8), isHind ? upperMat : lowerMat);
  knee.add(jointKnob);

  const lowerGeo = new THREE.CylinderGeometry(lowerRadiusTop, lowerRadiusBottom, lowerLen, 12);
  const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
  lowerMesh.position.y = -lowerLen * 0.5;
  lowerMesh.castShadow = true;
  knee.add(lowerMesh);

  // Sculpted paw with toe bump resting flush on y = 0 at rest
  const paw = new THREE.Group();
  paw.position.set(0, -lowerLen, pawLength * 0.22);
  const pawMain = new THREE.Mesh(new THREE.SphereGeometry(pawWidth, 12, 10), pawMat);
  pawMain.scale.set(0.95, pawHeight / pawWidth, pawLength / (pawWidth * 1.65));
  pawMain.position.set(0, pawHeight * 0.15, 0);
  pawMain.castShadow = true;
  paw.add(pawMain);
  knee.add(paw);

  hip.rotation.x = restHipAngle;
  knee.rotation.x = restKneeAngle;

  return { hip, knee, paw, restHipAngle, restKneeAngle, isHind };
}

// 2. Realistic 3D Puppy (contoured body + neck + elongated snout + floppy ears + 4 two-joint legs + 3-seg wagging tail)
function buildDog(renderer) {
  const root = new THREE.Group();
  const baseBodyY = 0.50;
  const body = new THREE.Group();
  body.position.y = baseBodyY;
  root.add(body);

  const furTex = renderer ? createFurTexture(renderer, '#c9823c', '#9c5c24', '#e8b36b') : null;
  const coatMat = new THREE.MeshStandardMaterial({
    color: furTex ? 0xffffff : 0xc9823c,
    map: furTex,
    roughness: 0.84,
    metalness: 0.02
  });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfbf0db, roughness: 0.88, metalness: 0.0 });
  const earMat = new THREE.MeshStandardMaterial({ color: 0xa45e25, roughness: 0.82, metalness: 0.02 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.08 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.18, metalness: 0.92 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.14, metalness: 0.12 });
  const tongueMat = new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.42 });

  // Contoured Dog Torso: deep chest + tapered waist + rounded rump
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.185, 18, 16), coatMat);
  chest.scale.set(0.86, 1.0, 1.18);
  chest.position.set(0, 0.015, 0.22);
  chest.castShadow = true;
  body.add(chest);

  const chestFur = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), creamMat);
  chestFur.scale.set(0.84, 0.98, 0.72);
  chestFur.position.set(0, -0.02, 0.34);
  body.add(chestFur);

  const waist = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.28, 10, 16), coatMat);
  waist.rotation.x = Math.PI / 2 - 0.04;
  waist.position.set(0, 0.035, 0.0);
  waist.castShadow = true;
  body.add(waist);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), creamMat);
  belly.scale.set(0.85, 0.65, 1.85);
  belly.position.set(0, -0.085, 0.06);
  body.add(belly);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.168, 16, 14), coatMat);
  rump.scale.set(0.88, 0.94, 1.08);
  rump.position.set(0, 0.03, -0.25);
  rump.castShadow = true;
  body.add(rump);

  // Articulated Neck + Red Collar + Gold Tag
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.11, 0.31);
  neckPivot.rotation.x = 0.44;
  body.add(neckPivot);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.132, 0.25, 14), coatMat);
  neckMesh.position.y = 0.1;
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.024, 10, 22), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.04, 0.01);
  neckPivot.add(collar);

  const tag = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.016, 14), goldMat);
  tag.rotation.x = Math.PI / 2;
  tag.position.set(0, -0.01, 0.145);
  neckPivot.add(tag);

  // Head with realistic dog stop, elongated muzzle, jaw, nose, tongue & floppy ears
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.23, 0.03);
  headPivot.rotation.x = -0.44;
  neckPivot.add(headPivot);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 16), coatMat);
  skull.scale.set(0.92, 0.9, 1.04);
  skull.castShadow = true;
  headPivot.add(skull);

  const muzzleTop = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.12, 8, 12), creamMat);
  muzzleTop.rotation.x = Math.PI / 2;
  muzzleTop.scale.set(1.06, 1.0, 0.86);
  muzzleTop.position.set(0, -0.025, 0.18);
  muzzleTop.castShadow = true;
  headPivot.add(muzzleTop);

  const muzzleJaw = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.09, 6, 10), creamMat);
  muzzleJaw.rotation.x = Math.PI / 2;
  muzzleJaw.scale.set(1.0, 1.0, 0.65);
  muzzleJaw.position.set(0, -0.08, 0.16);
  headPivot.add(muzzleJaw);

  const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.055, 6, 8), tongueMat);
  tongue.position.set(0, -0.095, 0.23);
  tongue.rotation.x = 0.72;
  headPivot.add(tongue);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), noseMat);
  nose.scale.set(1.22, 0.82, 0.92);
  nose.position.set(0, -0.002, 0.285);
  headPivot.add(nose);

  const eyes = createEyePair(0.56, 0x3b2110, false, 0.142);
  eyes.lidMat.color.setHex(0xc9823c);
  eyes.group.position.set(0, 0.052, 0.155);
  headPivot.add(eyes.group);

  // Expressive eyebrows + rosy cheeks for happy/curious/excited/sleepy expressions
  const browMat = new THREE.MeshStandardMaterial({ color: 0x5c3416, roughness: 0.72 });
  const browGeo = new THREE.CapsuleGeometry(0.013, 0.055, 5, 8);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.rotation.z = Math.PI / 2 - 0.14;
  leftBrow.position.set(-0.08, 0.125, 0.148);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.rotation.z = Math.PI / 2 + 0.14;
  rightBrow.position.set(0.08, 0.125, 0.148);
  headPivot.add(leftBrow, rightBrow);

  const blushMat = new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.0 });
  const blushGeo = new THREE.SphereGeometry(0.032, 10, 8);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.2, 0.65, 0.5);
  blushL.position.set(-0.115, -0.015, 0.132);
  const blushR = blushL.clone();
  blushR.position.set(0.115, -0.015, 0.132);
  headPivot.add(blushL, blushR);

  // Floppy hinged ears along sides of skull
  const makeEar = side => {
    const p = new THREE.Group();
    p.position.set(side * 0.135, 0.075, -0.01);
    const flap = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), earMat);
    flap.scale.set(0.52, 1.65, 0.92);
    flap.position.set(side * 0.025, -0.095, 0.01);
    flap.rotation.z = side * 0.18;
    flap.rotation.x = 0.12;
    flap.castShadow = true;
    p.add(flap);
    headPivot.add(p);
    return p;
  };
  const leftEarPivot = makeEar(-1);
  const rightEarPivot = makeEar(1);

  // 4 Tall Two-Joint Articulated Legs reaching down cleanly to y = 0.0
  // bodyPivot y = 0.50; hip y = -0.06 (world 0.44); upperLen 0.21 + lowerLen 0.20 + paw bottom ~0.03 = 0.44
  const legs = {
    fl: buildArticulatedLeg({
      x: -0.118, hipY: -0.06, z: 0.24, isHind: false,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.044, upperLen: 0.21,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.034, lowerLen: 0.205,
      upperMat: coatMat, lowerMat: creamMat, pawMat: creamMat,
      pawWidth: 0.048, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.05, restKneeAngle: -0.05
    }),
    fr: buildArticulatedLeg({
      x: 0.118, hipY: -0.06, z: 0.24, isHind: false,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.044, upperLen: 0.21,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.034, lowerLen: 0.205,
      upperMat: coatMat, lowerMat: creamMat, pawMat: creamMat,
      pawWidth: 0.048, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.05, restKneeAngle: -0.05
    }),
    bl: buildArticulatedLeg({
      x: -0.122, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.068, upperRadiusBottom: 0.046, upperLen: 0.225,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.033, lowerLen: 0.215,
      upperMat: coatMat, lowerMat: coatMat, pawMat: creamMat,
      pawWidth: 0.046, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.24, restKneeAngle: -0.42
    }),
    br: buildArticulatedLeg({
      x: 0.122, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.068, upperRadiusBottom: 0.046, upperLen: 0.225,
      lowerRadiusTop: 0.041, lowerRadiusBottom: 0.033, lowerLen: 0.215,
      upperMat: coatMat, lowerMat: coatMat, pawMat: creamMat,
      pawWidth: 0.046, pawHeight: 0.03, pawLength: 0.078,
      restHipAngle: 0.24, restKneeAngle: -0.42
    })
  };
  body.add(legs.fl.hip, legs.fr.hip, legs.bl.hip, legs.br.hip);

  // 3-Segment Chained Bushy Tail with cream tip
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.10, -0.37);
  tailPivot.rotation.x = -0.58;
  body.add(tailPivot);

  const tailSegs = [];
  const tSpecs = [
    { len: 0.15, r1: 0.044, r2: 0.052, mat: coatMat, rotX: -0.18 },
    { len: 0.14, r1: 0.036, r2: 0.044, mat: coatMat, rotX: -0.22 },
    { len: 0.13, r1: 0.018, r2: 0.036, mat: creamMat, rotX: -0.18 }
  ];
  let parentTail = tailPivot;
  for (const sp of tSpecs) {
    const segPivot = new THREE.Group();
    segPivot.rotation.x = sp.rotX;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(sp.r1, sp.r2, sp.len, 10), sp.mat);
    mesh.position.y = sp.len * 0.5;
    segPivot.add(mesh);
    if (parentTail !== tailPivot) segPivot.position.y = 0.135;
    parentTail.add(segPivot);
    tailSegs.push(segPivot);
    parentTail = segPivot;
  }

  return {
    root,
    body,
    baseBodyY,
    neckPivot,
    baseNeckRotX: 0.44,
    headPivot,
    baseHeadRotX: -0.44,
    tongue,
    leftBrow,
    rightBrow,
    baseBrowY: 0.125,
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

// 3. Realistic 3D Cat (sleek bicolor coat + high-contrast white legs/paws + pointed ears + 4-seg S-tail)
function buildCat(renderer) {
  const root = new THREE.Group();
  const baseBodyY = 0.48;
  const body = new THREE.Group();
  body.position.y = baseBodyY;
  root.add(body);

  const furTex = renderer ? createFurTexture(renderer, '#4a5568', '#334155', '#64748b') : null;
  const slateMat = new THREE.MeshStandardMaterial({
    color: furTex ? 0xffffff : 0x4a5568,
    map: furTex,
    roughness: 0.78,
    metalness: 0.03
  });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.86, metalness: 0.0 });
  const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.52 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.38 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.15, metalness: 0.94 });
  const whiskerMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 });

  // Sleek Feline Torso
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 16), slateMat);
  chest.scale.set(0.84, 0.96, 1.18);
  chest.position.set(0, 0.01, 0.22);
  chest.castShadow = true;
  body.add(chest);

  const bib = new THREE.Mesh(new THREE.SphereGeometry(0.112, 14, 12), whiteMat);
  bib.scale.set(0.86, 1.0, 0.76);
  bib.position.set(0, -0.02, 0.31);
  body.add(bib);

  const waist = new THREE.Mesh(new THREE.CapsuleGeometry(0.118, 0.33, 10, 16), slateMat);
  waist.rotation.x = Math.PI / 2;
  waist.position.set(0, 0.025, -0.01);
  waist.castShadow = true;
  body.add(waist);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), whiteMat);
  belly.scale.set(0.84, 0.6, 2.0);
  belly.position.set(0, -0.075, 0.05);
  body.add(belly);

  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 14), slateMat);
  rump.scale.set(0.86, 0.94, 1.1);
  rump.position.set(0, 0.028, -0.25);
  rump.castShadow = true;
  body.add(rump);

  // Slender Upright Feline Neck + Teal Collar + Gold Bell
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.095, 0.30);
  neckPivot.rotation.x = 0.28;
  body.add(neckPivot);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.104, 0.24, 14), slateMat);
  neckMesh.position.y = 0.10;
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.02, 10, 22), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.04, 0.008);
  neckPivot.add(collar);

  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), goldMat);
  bell.position.set(0, 0.01, 0.115);
  neckPivot.add(bell);

  // Refined Feline Head
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.225, 0.015);
  headPivot.rotation.x = -0.28;
  neckPivot.add(headPivot);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.152, 18, 16), slateMat);
  skull.scale.set(1.06, 0.92, 0.98);
  skull.castShadow = true;
  headPivot.add(skull);

  const cheekMuzzle = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 12), whiteMat);
  cheekMuzzle.scale.set(1.26, 0.72, 0.85);
  cheekMuzzle.position.set(0, -0.042, 0.132);
  headPivot.add(cheekMuzzle);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.028, 3), pinkMat);
  nose.rotation.x = Math.PI / 2;
  nose.rotation.z = Math.PI;
  nose.position.set(0, -0.022, 0.19);
  headPivot.add(nose);

  const whiskGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.17, 5);
  for (const side of [-1, 1]) {
    for (const dy of [-0.025, -0.044, -0.062]) {
      const w = new THREE.Mesh(whiskGeo, whiskerMat);
      w.position.set(side * 0.125, dy, 0.145);
      w.rotation.z = Math.PI / 2 + side * (dy + 0.044) * 2.2;
      w.rotation.y = side * -0.25;
      headPivot.add(w);
    }
  }

  const eyes = createEyePair(0.56, 0x10b981, true, 0.138);
  eyes.lidMat.color.setHex(0x4a5568);
  eyes.group.position.set(0, 0.032, 0.138);
  headPivot.add(eyes.group);

  // Expressive feline eyebrows + cute smiling mouth + rosy cheek blush
  const browMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
  const browGeo = new THREE.CapsuleGeometry(0.01, 0.048, 5, 8);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.rotation.z = Math.PI / 2 - 0.16;
  leftBrow.position.set(-0.075, 0.098, 0.136);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.rotation.z = Math.PI / 2 + 0.16;
  rightBrow.position.set(0.075, 0.098, 0.136);
  headPivot.add(leftBrow, rightBrow);

  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.036, -0.056, 0.172),
    new THREE.Vector3(-0.014, -0.068, 0.176),
    new THREE.Vector3(0.0, -0.056, 0.178),
    new THREE.Vector3(0.014, -0.068, 0.176),
    new THREE.Vector3(0.036, -0.056, 0.172)
  ]);
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 16, 0.006, 6, false), browMat);
  headPivot.add(mouth);

  const blushMat = new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.0 });
  const blushGeo = new THREE.SphereGeometry(0.028, 10, 8);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.2, 0.6, 0.48);
  blushL.position.set(-0.105, -0.024, 0.125);
  const blushR = blushL.clone();
  blushR.position.set(0.105, -0.024, 0.125);
  headPivot.add(blushL, blushR);

  // Pointed Upright Triangular Ears with pink inner faces
  const outerEarGeo = new THREE.ConeGeometry(0.068, 0.175, 4);
  const innerEarGeo = new THREE.ConeGeometry(0.038, 0.11, 4);
  const makeEar = side => {
    const p = new THREE.Group();
    p.position.set(side * 0.105, 0.15, 0.01);
    p.rotation.z = -side * 0.24;
    p.rotation.y = side * 0.22;
    const outer = new THREE.Mesh(outerEarGeo, slateMat);
    const inner = new THREE.Mesh(innerEarGeo, pinkMat);
    inner.position.set(0, -0.01, 0.024);
    p.add(outer, inner);
    headPivot.add(p);
    return p;
  };
  const leftEarPivot = makeEar(-1);
  const rightEarPivot = makeEar(1);

  // 4 Slender Long Two-Joint Feline Legs with crisp White Socks/Paws
  const legs = {
    fl: buildArticulatedLeg({
      x: -0.098, hipY: -0.055, z: 0.24, isHind: false,
      upperRadiusTop: 0.044, upperRadiusBottom: 0.034, upperLen: 0.20,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.026, lowerLen: 0.205,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.066,
      restHipAngle: 0.03, restKneeAngle: -0.03
    }),
    fr: buildArticulatedLeg({
      x: 0.098, hipY: -0.055, z: 0.24, isHind: false,
      upperRadiusTop: 0.044, upperRadiusBottom: 0.034, upperLen: 0.20,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.026, lowerLen: 0.205,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.066,
      restHipAngle: 0.03, restKneeAngle: -0.03
    }),
    bl: buildArticulatedLeg({
      x: -0.104, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.038, upperLen: 0.215,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.025, lowerLen: 0.215,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.068,
      restHipAngle: 0.28, restKneeAngle: -0.46
    }),
    br: buildArticulatedLeg({
      x: 0.104, hipY: -0.04, z: -0.25, isHind: true,
      upperRadiusTop: 0.056, upperRadiusBottom: 0.038, upperLen: 0.215,
      lowerRadiusTop: 0.032, lowerRadiusBottom: 0.025, lowerLen: 0.215,
      upperMat: slateMat, lowerMat: whiteMat, pawMat: whiteMat,
      pawWidth: 0.038, pawHeight: 0.026, pawLength: 0.068,
      restHipAngle: 0.28, restKneeAngle: -0.46
    })
  };
  body.add(legs.fl.hip, legs.fr.hip, legs.bl.hip, legs.br.hip);

  // 4-Segment Fluid S-Curve Feline Tail (with white tip!)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.09, -0.35);
  tailPivot.rotation.x = -0.32;
  body.add(tailPivot);

  const tailSegs = [];
  const tSpecs = [
    { len: 0.17, r1: 0.028, r2: 0.033, mat: slateMat, rotX: -0.18 },
    { len: 0.17, r1: 0.026, r2: 0.028, mat: slateMat, rotX: -0.08 },
    { len: 0.16, r1: 0.024, r2: 0.026, mat: slateMat, rotX: 0.16 },
    { len: 0.13, r1: 0.016, r2: 0.024, mat: whiteMat, rotX: 0.24 }
  ];
  let parentTail = tailPivot;
  let prevLen = 0;
  for (const sp of tSpecs) {
    const segPivot = new THREE.Group();
    segPivot.rotation.x = sp.rotX;
    if (prevLen > 0) segPivot.position.y = prevLen - 0.01;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(sp.r1, sp.r2, sp.len, 10), sp.mat);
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
    baseBodyY,
    neckPivot,
    baseNeckRotX: 0.28,
    headPivot,
    baseHeadRotX: -0.28,
    leftBrow,
    rightBrow,
    baseBrowY: 0.098,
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
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const width = containerEl.clientWidth || 110;
  const height = containerEl.clientHeight || 100;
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

  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.05));
  const key = new THREE.DirectionalLight(0xfff5e6, 1.9);
  key.position.set(2.6, 4.0, 3.6);
  if (!isSoftwareGl) {
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
  }
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x93c5fd, 0.9);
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
      shadowDisc.scale.set(1.0, 1.0, 1);
    } else if (type === 'cat') {
      actor = buildCat(renderer);
      camGoalY = 0.70;
      camGoalZ = 3.35;
      lookGoalY = 0.44;
      shadowDisc.scale.set(0.92, 0.95, 1);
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
  let targetFacingYaw = actor && actor.type === 'pin' ? 0.22 : 1.15;
  let facingYaw = targetFacingYaw;
  let speedRatio = 0; // 0 = stationary, 1 = normal walk speed, >1 = brisk trot
  let targetHeadYaw = 0;
  let targetHeadPitch = 0;
  let attentionLevel = 0; // 0..1 (higher when cursor/user hovers or clicks)
  let gaitPhase = 0;
  let celebrateUntil = 0;
  let jumpStartAt = 0;
  let blinkUntil = 0;
  let earFlickUntil = 0;
  let nextBlinkAt = performance.now() + 2100;
  let nextEarFlickAt = performance.now() + 3400;
  let disposed = false;
  let frameId = 0;
  const clock = new THREE.Clock();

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
      const jumping = currentPose === 'jump' || (now - jumpStartAt < 520);
      const isMoving = speedRatio > 0.08 && !celebrating;
      const walking = isMoving || currentPose === 'walk' || currentPose === 'run-to-door';
      const sitting = currentPose === 'sit' && !walking && !celebrating && !jumping;
      const sniffing = currentPose === 'sniff' && !walking && !celebrating && !jumping;
      const stretching = currentPose === 'stretch' && !walking && !celebrating && !jumping;
      const sleeping = currentPose === 'sleep' && !walking && !celebrating && !jumping;
      const waving = currentPose === 'wave';

      // Advance gait cycle proportionally to ACTUAL ground speed (zero moonwalking!)
      const activeSpeed = walking ? Math.max(0.32, speedRatio) : 0;
      if (walking) {
        gaitPhase += dt * (4.2 + activeSpeed * 6.8);
      }

      // Smoothly turn toward target facing yaw (shortest angular path)
      if (celebrating) {
        facingYaw = dampAngle(facingYaw, Math.sin(t * 9) * 0.9, 10, dt);
      } else {
        facingYaw = dampAngle(facingYaw, targetFacingYaw, walking ? 7.5 : 4.2, dt);
      }
      actor.root.rotation.y = facingYaw;

      // Natural blinking + expressive eyelid squints (happy / excited / sleepy)
      const expr = celebrating ? 'excited' : (sleeping ? 'sleepy' : currentExpression);
      if (now >= nextBlinkAt && !sleeping) {
        blinkUntil = now + 135;
        nextBlinkAt = now + 2300 + Math.random() * 3400;
      }
      const exprLid = expr === 'sleepy' ? 1.85 : (expr === 'happy' || expr === 'excited' ? 0.42 : (expr === 'curious' ? 0.0 : 0.04));
      const targetLidScaleY = sleeping ? 1.85 : (now < blinkUntil ? 1.85 : exprLid);
      if (actor.eyes) {
        const nextY = THREE.MathUtils.damp(actor.eyes.left.lid.scale.y, targetLidScaleY, 22, dt);
        actor.eyes.left.lid.scale.y = nextY;
        actor.eyes.right.lid.scale.y = nextY;
      }

      // Occasional subtle ear flick
      if (now >= nextEarFlickAt && !sleeping) {
        earFlickUntil = now + 210;
        nextEarFlickAt = now + 3500 + Math.random() * 4500;
      }
      const flicking = now < earFlickUntil;

      if (actor.type === 'pin') {
        let yOff = Math.sin(t * 2.2) * 0.025;
        if (celebrating) yOff = Math.abs(Math.sin(t * 10)) * 0.36;
        else if (jumping) {
          const p = Math.min(1, (now - jumpStartAt) / 520);
          yOff = Math.sin(p * Math.PI) * 0.42;
        } else if (walking) yOff = Math.abs(Math.sin(gaitPhase)) * 0.07;
        else if (sleeping) yOff = -0.10 + Math.sin(t * 1.4) * 0.015;

        actor.root.position.y = THREE.MathUtils.damp(actor.root.position.y, yOff, 14, dt);
        const tiltZ = sleeping ? -0.42 : (waving ? Math.sin(t * 8.5) * 0.2 : (walking ? Math.sin(gaitPhase) * 0.1 : Math.sin(t * 1.4) * 0.03));
        actor.body.rotation.z = THREE.MathUtils.damp(actor.body.rotation.z, tiltZ, 10, dt);
        actor.body.rotation.x = THREE.MathUtils.damp(actor.body.rotation.x, sleeping ? 0.3 : (walking ? 0.08 : 0), 10, dt);
        const browRaise = sleeping ? -0.05 : (expr === 'excited' || celebrating || jumping ? 0.095 : (expr === 'curious' ? 0.065 : (expr === 'happy' ? 0.045 : Math.sin(t * 2.6) * 0.02)));
        const browTiltL = expr === 'curious' ? 0.32 : (expr === 'happy' || expr === 'excited' ? 0.25 : 0.18);
        const browTiltR = expr === 'curious' ? -0.08 : (expr === 'happy' || expr === 'excited' ? -0.25 : -0.18);
        actor.leftBrow.position.y = THREE.MathUtils.damp(actor.leftBrow.position.y, 1.2 + browRaise, 12, dt);
        actor.rightBrow.position.y = THREE.MathUtils.damp(actor.rightBrow.position.y, 1.2 + browRaise, 12, dt);
        actor.leftBrow.rotation.z = THREE.MathUtils.damp(actor.leftBrow.rotation.z, browTiltL, 12, dt);
        actor.rightBrow.rotation.z = THREE.MathUtils.damp(actor.rightBrow.rotation.z, browTiltR, 12, dt);
        shadowDisc.material.opacity = Math.max(0.2, 0.7 - Math.max(0, yOff) * 0.7);
      } else {
        // Quadruped body height & pitch
        let jumpY = 0;
        if (celebrating) jumpY = Math.abs(Math.sin(t * 9)) * 0.18;
        else if (jumping) {
          const p = Math.min(1, (now - jumpStartAt) / 520);
          jumpY = Math.sin(p * Math.PI) * 0.26;
        }
        const breath = Math.sin(t * (sleeping ? 1.5 : 2.6)) * (sleeping ? 0.014 : 0.01);
        const walkBob = walking ? Math.abs(Math.sin(gaitPhase)) * 0.032 * Math.min(1.2, activeSpeed) : 0;

        let bodyY = actor.baseBodyY + breath + walkBob + jumpY;
        let bodyPitch = 0;
        if (sleeping) {
          bodyY = 0.23 + breath;
          bodyPitch = 0.08;
        } else if (sitting) {
          bodyY = actor.baseBodyY - 0.11 + breath;
          bodyPitch = -0.44;
        } else if (stretching) {
          bodyY = actor.baseBodyY - 0.09;
          bodyPitch = 0.28;
        } else if (sniffing) {
          bodyY = actor.baseBodyY - 0.02;
          bodyPitch = 0.10;
        } else if (walking) {
          bodyPitch = Math.sin(gaitPhase * 2) * 0.035;
        } else if (celebrating) {
          bodyPitch = Math.sin(t * 14) * 0.08;
        }

        actor.body.position.y = THREE.MathUtils.damp(actor.body.position.y, bodyY, 10, dt);
        actor.body.rotation.x = THREE.MathUtils.damp(actor.body.rotation.x, bodyPitch, 9, dt);
        const swayZ = walking ? Math.cos(gaitPhase) * 0.035 : (celebrating ? Math.sin(t * 15) * 0.07 : 0);
        actor.body.rotation.z = THREE.MathUtils.damp(actor.body.rotation.z, swayZ, 10, dt);

        // Ground shadow follows body & jumps
        const sScale = Math.max(0.5, 1.0 - Math.max(0, jumpY) * 1.1);
        shadowDisc.scale.set(
          actor.type === 'cat' ? sScale * 0.92 : sScale,
          actor.type === 'cat' ? sScale * 0.96 : sScale,
          1
        );
        shadowDisc.material.opacity = Math.max(0.24, 0.72 - Math.max(0, jumpY) * 0.9);

        // Realistic two-joint diagonal trot gait with knee flexion during swing phase!
        const setLegTarget = (leg, phaseOffset, isFront) => {
          let hipA = leg.restHipAngle;
          let kneeA = leg.restKneeAngle;
          if (sleeping) {
            if (isFront) { hipA = -1.18; kneeA = 0.28; }
            else { hipA = -1.25; kneeA = 1.45; }
          } else if (sitting) {
            if (isFront) { hipA = 0.36; kneeA = -0.02; }
            else { hipA = -1.05; kneeA = 1.55; }
          } else if (stretching) {
            if (isFront) { hipA = -0.88; kneeA = 0.14; }
            else { hipA = 0.22; kneeA = -0.32; }
          } else if (celebrating) {
            const p = Math.sin(t * 14 + phaseOffset);
            hipA = leg.restHipAngle + p * 0.34;
            kneeA = leg.restKneeAngle - Math.max(0, p) * 0.45;
          } else if (walking) {
            const amp = Math.min(0.62, 0.28 + activeSpeed * 0.28);
            const swing = Math.sin(gaitPhase + phaseOffset);
            const lift = Math.max(0, Math.cos(gaitPhase + phaseOffset));
            if (isFront) {
              hipA = leg.restHipAngle - swing * amp;
              kneeA = leg.restKneeAngle + lift * (0.42 + activeSpeed * 0.25);
            } else {
              hipA = leg.restHipAngle - swing * amp * 0.92;
              kneeA = leg.restKneeAngle - lift * (0.38 + activeSpeed * 0.22);
            }
          }
          leg.hip.rotation.x = THREE.MathUtils.damp(leg.hip.rotation.x, hipA, 13, dt);
          leg.knee.rotation.x = THREE.MathUtils.damp(leg.knee.rotation.x, kneeA, 15, dt);
        };

        // True diagonal gait: FL + BR together, FR + BL opposite
        setLegTarget(actor.legs.fl, 0, true);
        setLegTarget(actor.legs.br, 0.2, false);
        setLegTarget(actor.legs.fr, Math.PI, true);
        setLegTarget(actor.legs.bl, Math.PI + 0.2, false);

        // Articulated Neck & Head (sniff, sleep rest, attentive look, subtle stride nod)
        let neckX = actor.baseNeckRotX;
        let headX = actor.baseHeadRotX + targetHeadPitch;
        let headY = targetHeadYaw;
        let headZ = 0;

        if (sleeping) {
          neckX = 0.85;
          headX = -0.35;
          headZ = 0.38;
          headY = 0.28;
        } else if (sniffing) {
          neckX = actor.baseNeckRotX + 0.56;
          headX = actor.baseHeadRotX + 0.34 + Math.sin(t * 9) * 0.05;
          headY = Math.sin(t * 4.2) * 0.32;
        } else if (sitting) {
          neckX = actor.baseNeckRotX + 0.28;
          headX = actor.baseHeadRotX + 0.14 + targetHeadPitch * 0.6;
          headZ = Math.sin(t * 1.1) * 0.08 + attentionLevel * 0.12;
        } else if (stretching) {
          neckX = actor.baseNeckRotX - 0.18;
          headX = actor.baseHeadRotX - 0.2;
        } else if (walking) {
          neckX = actor.baseNeckRotX + 0.08 + Math.sin(gaitPhase * 2) * 0.04;
          headX = actor.baseHeadRotX - 0.08 + Math.sin(gaitPhase * 2 + 0.5) * 0.03;
        } else {
          headY += Math.sin(t * 0.9) * 0.08;
          headZ = attentionLevel * 0.12 * Math.sin(t * 1.8);
        }

        actor.neckPivot.rotation.x = THREE.MathUtils.damp(actor.neckPivot.rotation.x, neckX, 8, dt);
        actor.headPivot.rotation.x = THREE.MathUtils.damp(actor.headPivot.rotation.x, headX, 9, dt);
        actor.headPivot.rotation.y = THREE.MathUtils.damp(actor.headPivot.rotation.y, headY, 8, dt);
        actor.headPivot.rotation.z = THREE.MathUtils.damp(actor.headPivot.rotation.z, headZ, 8, dt);

        // Expressive Eyebrows & Blush Cheeks & Smile/Tongue
        if (actor.leftBrow && actor.rightBrow) {
          const browLift = expr === 'excited' ? 0.028 : (expr === 'happy' ? 0.018 : (expr === 'curious' ? 0.022 : (expr === 'sleepy' ? -0.016 : 0)));
          const leftTilt = expr === 'curious' ? 0.28 : (expr === 'happy' || expr === 'excited' ? -0.26 : (expr === 'sleepy' ? 0.22 : -0.14));
          const rightTilt = expr === 'curious' ? -0.05 : (expr === 'happy' || expr === 'excited' ? 0.26 : (expr === 'sleepy' ? -0.22 : 0.14));
          actor.leftBrow.position.y = THREE.MathUtils.damp(actor.leftBrow.position.y, actor.baseBrowY + browLift, 12, dt);
          actor.rightBrow.position.y = THREE.MathUtils.damp(actor.rightBrow.position.y, actor.baseBrowY + (expr === 'curious' ? -0.008 : browLift), 12, dt);
          actor.leftBrow.rotation.z = THREE.MathUtils.damp(actor.leftBrow.rotation.z, Math.PI / 2 + leftTilt, 12, dt);
          actor.rightBrow.rotation.z = THREE.MathUtils.damp(actor.rightBrow.rotation.z, Math.PI / 2 + rightTilt, 12, dt);
        }
        if (actor.blushMat) {
          const targetBlush = (expr === 'happy' || expr === 'excited' || attentionLevel > 0.5) ? 0.55 : 0.0;
          actor.blushMat.opacity = THREE.MathUtils.damp(actor.blushMat.opacity, targetBlush, 8, dt);
        }
        if (actor.mouth) {
          const smileScale = (expr === 'happy' || expr === 'excited') ? 1.18 : 1.0;
          actor.mouth.scale.x = THREE.MathUtils.damp(actor.mouth.scale.x, smileScale, 10, dt);
        }

        // Dog panting tongue
        if (actor.tongue) {
          const pant = (!sleeping && (celebrating || expr === 'happy' || expr === 'excited' || attentionLevel > 0.3 || walking)) ? 1.12 : 0.35;
          actor.tongue.scale.y = THREE.MathUtils.damp(actor.tongue.scale.y, pant + Math.sin(t * 11) * 0.14 * pant, 10, dt);
        }

        // Ears motion
        if (actor.type === 'dog') {
          const earFlop = walking ? Math.abs(Math.sin(gaitPhase)) * 0.22 : (celebrating ? 0.34 : (flicking ? 0.18 : 0.03));
          actor.leftEarPivot.rotation.z = THREE.MathUtils.damp(actor.leftEarPivot.rotation.z, -earFlop, 14, dt);
          actor.rightEarPivot.rotation.z = THREE.MathUtils.damp(actor.rightEarPivot.rotation.z, earFlop, 14, dt);
        } else {
          const twitch = flicking ? 0.26 : Math.sin(t * 1.3) * 0.03;
          actor.leftEarPivot.rotation.z = THREE.MathUtils.damp(actor.leftEarPivot.rotation.z, 0.24 + twitch * 0.5, 16, dt);
          actor.rightEarPivot.rotation.z = THREE.MathUtils.damp(actor.rightEarPivot.rotation.z, -0.24 - twitch, 16, dt);
        }

        // Multi-segment tail animation (energetic dog wag vs graceful travelling cat wave)
        const tailSpeed = celebrating ? 16 : (walking ? 7.5 + activeSpeed * 4 : (sleeping ? 1.2 : (actor.type === 'dog' ? 5.2 + attentionLevel * 6 : 2.6)));
        const baseTailAmp = sleeping ? 0.04 : (actor.type === 'dog' ? (celebrating ? 0.42 : 0.24 + attentionLevel * 0.18) : (0.14 + attentionLevel * 0.08));
        const curlSleep = sleeping ? 0.58 : 0;

        actor.tailPivot.rotation.z = Math.sin(t * tailSpeed) * baseTailAmp;
        actor.tailPivot.rotation.y = curlSleep;
        actor.tailSegs.forEach((seg, idx) => {
          const wave = Math.sin(t * tailSpeed - (idx + 1) * (actor.type === 'cat' ? 0.85 : 0.45)) * (baseTailAmp * (0.7 + idx * 0.28));
          seg.rotation.z = wave;
          if (sleeping) seg.rotation.y = 0.42;
          else seg.rotation.y = THREE.MathUtils.damp(seg.rotation.y, 0, 8, dt);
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
      if (typeof opts.attention === 'number') attentionLevel = Math.max(0, Math.min(1, opts.attention));
    },
    setPose(pose, opts = {}) {
      currentPose = pose || 'idle';
      if (opts.expression) currentExpression = opts.expression;
      if (typeof opts.facingX === 'number') targetFacingYaw = opts.facingX;
      if (pose === 'idle' || pose === 'sleep' || pose === 'sit' || pose === 'sniff' || pose === 'stretch') {
        speedRatio = 0;
      } else if (pose === 'walk' || pose === 'run-to-door') {
        speedRatio = Math.max(0.5, speedRatio || 0.8);
      }
      if (pose === 'jump') jumpStartAt = performance.now();
      if (pose === 'celebrate') celebrateUntil = performance.now() + (opts.durationMs || 1500);
    },
    triggerCelebrate(durationMs = 1700) {
      celebrateUntil = performance.now() + durationMs;
    },
    triggerJump() {
      jumpStartAt = performance.now();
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
  renderer.toneMappingExposure = 1.12;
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

  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.0));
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
      const squash = 1 + Math.sin(dp * Math.PI * 2) * 0.035;
      house.root.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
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
