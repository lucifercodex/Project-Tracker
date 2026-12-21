import * as THREE from '/vendor/three/three.module.js';

const STORAGE_SCENE_KEY = 'fiberops_login_3d_scene';
const STORAGE_DOCK_KEY = 'fiberops_login_3d_dock_hidden';

const SCENES = [
  { id: 'network', label: 'Fiber Network' },
  { id: 'core', label: 'Data Core' },
  { id: 'orbital', label: 'Orbital Hubs' }
];

const HUBS = [
  { id: 'delhi', name: 'Delhi', subtitle: 'North Hub', pos: new THREE.Vector3(-4.6, 0.35, -2.5), color: 0x38bdf8 },
  { id: 'balasore', name: 'Balasore', subtitle: 'East Corridor', pos: new THREE.Vector3(2.9, 0.15, -1.6), color: 0x2563eb },
  { id: 'bhubaneshwar', name: 'Bhubaneshwar', subtitle: 'Core Exchange', pos: new THREE.Vector3(1.5, 0.25, 0.9), color: 0x10b981 },
  { id: 'berhampur', name: 'Berhampur', subtitle: 'Coastal Node', pos: new THREE.Vector3(3.6, 0.1, 2.7), color: 0x06b6d4 }
];

const LINKS = [
  [0, 2],
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 3]
];

// Reusable module-scope math helpers (zero GC inside frame loop).
const _vec3 = new THREE.Vector3();
const _vec3b = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

function detectSoftwareGl() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch (_) {
    return true;
  }
}

function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c1b33);

  const panelGeo = new THREE.PlaneGeometry(18, 12);
  const topMat = new THREE.MeshBasicMaterial({ color: 0xcbe8ff, side: THREE.DoubleSide });
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffe4c4, side: THREE.DoubleSide });
  const coolMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, side: THREE.DoubleSide });

  const top = new THREE.Mesh(panelGeo, topMat);
  top.position.set(0, 10, 0);
  top.rotation.x = Math.PI / 2;
  envScene.add(top);

  const key = new THREE.Mesh(panelGeo, warmMat);
  key.position.set(12, 4, 8);
  key.lookAt(0, 0, 0);
  envScene.add(key);

  const fill = new THREE.Mesh(panelGeo, coolMat);
  fill.position.set(-12, 3, -6);
  fill.lookAt(0, 0, 0);
  envScene.add(fill);

  const envRT = pmrem.fromScene(envScene, 0.04);
  panelGeo.dispose();
  topMat.dispose();
  warmMat.dispose();
  coolMat.dispose();
  pmrem.dispose();
  return envRT;
}

function buildCompositeBeacon(hub, disposables, isDark) {
  const group = new THREE.Group();
  group.position.set(hub.pos.x, 0, hub.pos.z);

  const baseMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x1e293b : 0x334155,
    metalness: 0.72,
    roughness: 0.32
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: hub.color,
    metalness: 0.5,
    roughness: 0.25,
    emissive: hub.color,
    emissiveIntensity: 0.32
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x94a3b8 : 0x475569,
    metalness: 0.85,
    roughness: 0.18
  });
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: hub.color,
    metalness: 0.05,
    roughness: 0.12,
    clearcoat: 1.0,
    emissive: hub.color,
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.9
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: hub.color,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const baseGeo = new THREE.CylinderGeometry(0.42, 0.54, 0.22, 24);
  const collarGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.14, 24);
  const mastGeo = new THREE.CylinderGeometry(0.06, 0.09, 1.05, 16);
  const domeGeo = new THREE.OctahedronGeometry(0.24, 1);
  const ringGeo = new THREE.RingGeometry(0.56, 0.68, 32);

  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.y = 0.11;
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = 0.27;
  const mast = new THREE.Mesh(mastGeo, mastMat);
  mast.position.y = 0.84;
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.y = 1.48;
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;

  group.add(base, collar, mast, dome, ring);
  group.userData = { hubId: hub.id, dome, ring, baseMat, mastMat, collarMat, domeMat, ringMat };

  disposables.geometries.push(baseGeo, collarGeo, mastGeo, domeGeo, ringGeo);
  disposables.materials.push(baseMat, collarMat, mastMat, domeMat, ringMat);
  return group;
}

export function mountLogin3D(container, initialOptions = {}) {
  if (!container) return null;

  const isSoftwareGl = detectSoftwareGl();
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let currentTheme = initialOptions.theme === 'dark' ? 'dark' : 'light';
  let activeSceneId = 'network';
  let dockHidden = false;

  try {
    const savedScene = localStorage.getItem(STORAGE_SCENE_KEY);
    if (SCENES.some(s => s.id === savedScene)) activeSceneId = savedScene;
    dockHidden = localStorage.getItem(STORAGE_DOCK_KEY) === '1';
  } catch (_) {}

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance'
    });
  } catch (_) {
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = false;

  const host = document.createElement('div');
  host.className = 'fiber-login-3d-host';
  host.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);
  container.prepend(host);

  const pinLayer = document.createElement('div');
  pinLayer.className = 'fiber-login-3d-pins';
  container.appendChild(pinLayer);

  const dockWrap = document.createElement('div');
  dockWrap.className = `fiber-login-3d-dock-wrap${dockHidden ? ' is-collapsed' : ''}`;
  dockWrap.innerHTML = `
    <button type="button" class="fiber-login-3d-dock-toggle" aria-expanded="${String(!dockHidden)}">
      ${dockHidden ? '▴ Scene Controls' : '▾ Hide Controls'}
    </button>
    <div class="fiber-login-3d-dock" role="toolbar" aria-label="3D background scene selector">
      ${SCENES.map(s => `<button type="button" data-scene-id="${s.id}" class="fiber-login-3d-scene-btn${s.id === activeSceneId ? ' is-active' : ''}">${s.label}</button>`).join('')}
    </div>
  `;
  container.appendChild(dockWrap);

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x091529, 0.042);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  camera.position.set(0.5, 5.2, 12.2);

  const envRT = buildStudioEnvironment(renderer);
  scene.environment = envRT.texture;

  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
  const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.55);
  keyLight.position.set(8, 12, 9);
  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
  rimLight.position.set(-9, 6, -8);
  scene.add(hemiLight, keyLight, rimLight);

  const disposables = { geometries: [], materials: [] };

  // Scene 1: Fiber Network (4 hub cities + optical arcs + background instanced lattice)
  const networkGroup = new THREE.Group();
  const gridHelper = new THREE.GridHelper(34, 34, 0x2563eb, 0x1e3a5f);
  gridHelper.position.y = -0.02;
  if (Array.isArray(gridHelper.material)) {
    gridHelper.material.forEach(m => { m.transparent = true; m.opacity = 0.24; disposables.materials.push(m); });
  } else {
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.24;
    disposables.materials.push(gridHelper.material);
  }
  disposables.geometries.push(gridHelper.geometry);
  networkGroup.add(gridHelper);

  const beaconGroups = HUBS.map(hub => {
    const g = buildCompositeBeacon(hub, disposables, currentTheme === 'dark');
    networkGroup.add(g);
    return g;
  });

  const arcCurves = [];
  const arcMeshes = [];
  const pulseBeads = [];
  const pulseGeo = new THREE.SphereGeometry(0.11, 12, 12);
  disposables.geometries.push(pulseGeo);

  LINKS.forEach(([aIdx, bIdx], idx) => {
    const start = new THREE.Vector3(HUBS[aIdx].pos.x, 1.48, HUBS[aIdx].pos.z);
    const end = new THREE.Vector3(HUBS[bIdx].pos.x, 1.48, HUBS[bIdx].pos.z);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 1.2 + start.distanceTo(end) * 0.18;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    arcCurves.push(curve);

    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.035, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: HUBS[aIdx].color,
      emissive: HUBS[aIdx].color,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.4,
      transparent: true,
      opacity: 0.85
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    networkGroup.add(tube);
    arcMeshes.push(tube);
    disposables.geometries.push(tubeGeo);
    disposables.materials.push(tubeMat);

    const beadMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const bead = new THREE.Mesh(pulseGeo, beadMat);
    networkGroup.add(bead);
    pulseBeads.push({ mesh: bead, curve, t: (idx * 0.21) % 1, speed: 0.22 + (idx % 3) * 0.05, boost: 0 });
    disposables.materials.push(beadMat);
  });

  // Instanced background nodes (> 20 identical items -> InstancedMesh).
  const latticeCount = 72;
  const nodeGeo = new THREE.SphereGeometry(0.06, 8, 8);
  const nodeMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.55 });
  const lattice = new THREE.InstancedMesh(nodeGeo, nodeMat, latticeCount);
  for (let i = 0; i < latticeCount; i++) {
    const angle = (i / latticeCount) * Math.PI * 2;
    const radius = 5.5 + (i % 6) * 1.9;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius * 0.72;
    const y = 0.08 + ((i * 37) % 10) * 0.26;
    _vec3.set(x, y, z);
    _quat.identity();
    const s = 0.85 + ((i * 17) % 30) / 100;
    _vec3b.set(s, s, s);
    _mat4.compose(_vec3, _quat, _vec3b);
    lattice.setMatrixAt(i, _mat4);
    _color.setHex(i % 3 === 0 ? 0x38bdf8 : i % 3 === 1 ? 0x60a5fa : 0x34d399);
    lattice.setColorAt(i, _color);
  }
  lattice.instanceMatrix.needsUpdate = true;
  if (lattice.instanceColor) lattice.instanceColor.needsUpdate = true;
  lattice.computeBoundingSphere();
  networkGroup.add(lattice);
  disposables.geometries.push(nodeGeo);
  disposables.materials.push(nodeMat);

  scene.add(networkGroup);

  // Scene 2: Data Core
  const coreGroup = new THREE.Group();
  const innerGeo = new THREE.IcosahedronGeometry(1.35, 1);
  const innerMat = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    metalness: 0.65,
    roughness: 0.16,
    clearcoat: 1.0
  });
  const innerCore = new THREE.Mesh(innerGeo, innerMat);
  coreGroup.add(innerCore);
  disposables.geometries.push(innerGeo);
  disposables.materials.push(innerMat);

  const rings = [];
  for (let i = 0; i < 3; i++) {
    const tGeo = new THREE.TorusGeometry(2.15 + i * 0.68, 0.055, 14, 72);
    const tMat = new THREE.MeshStandardMaterial({
      color: i === 0 ? 0x38bdf8 : i === 1 ? 0x10b981 : 0x6366f1,
      emissive: i === 0 ? 0x0284c7 : i === 1 ? 0x059669 : 0x4f46e5,
      emissiveIntensity: 0.35,
      metalness: 0.78,
      roughness: 0.22
    });
    const ring = new THREE.Mesh(tGeo, tMat);
    ring.rotation.x = 0.6 + i * 0.55;
    ring.rotation.y = i * 0.7;
    coreGroup.add(ring);
    rings.push(ring);
    disposables.geometries.push(tGeo);
    disposables.materials.push(tMat);
  }
  const corePacketsGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const corePacketsMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.4 });
  const corePackets = new THREE.InstancedMesh(corePacketsGeo, corePacketsMat, 36);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = 3.9 + (i % 3) * 0.55;
    _vec3.set(Math.cos(a) * r, ((i % 5) - 2) * 0.48, Math.sin(a) * r);
    _quat.identity();
    const s = 0.8 + (i % 4) * 0.1;
    _vec3b.set(s, s, s);
    _mat4.compose(_vec3, _quat, _vec3b);
    corePackets.setMatrixAt(i, _mat4);
  }
  corePackets.instanceMatrix.needsUpdate = true;
  corePackets.computeBoundingSphere();
  coreGroup.add(corePackets);
  disposables.geometries.push(corePacketsGeo);
  disposables.materials.push(corePacketsMat);
  coreGroup.position.set(0, 1.35, 0);
  scene.add(coreGroup);

  // Scene 3: Orbital Hubs
  const orbitalGroup = new THREE.Group();
  const globeGeo = new THREE.IcosahedronGeometry(2.6, 2);
  const globeMat = new THREE.MeshPhysicalMaterial({
    color: 0x16325c,
    metalness: 0.35,
    roughness: 0.42,
    wireframe: false
  });
  const globeWireGeo = new THREE.WireframeGeometry(globeGeo);
  const globeWireMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.36 });
  const globeMesh = new THREE.Mesh(globeGeo, globeMat);
  const globeWire = new THREE.LineSegments(globeWireGeo, globeWireMat);
  orbitalGroup.add(globeMesh, globeWire);
  disposables.geometries.push(globeGeo, globeWireGeo);
  disposables.materials.push(globeMat, globeWireMat);

  const orbitalArcs = [];
  for (let i = 0; i < 4; i++) {
    const oGeo = new THREE.TorusGeometry(3.35 + i * 0.25, 0.025, 8, 64);
    const oMat = new THREE.MeshBasicMaterial({ color: HUBS[i].color, transparent: true, opacity: 0.55 });
    const oMesh = new THREE.Mesh(oGeo, oMat);
    oMesh.rotation.set(0.45 + i * 0.38, i * 0.9, 0.2);
    orbitalGroup.add(oMesh);
    orbitalArcs.push(oMesh);
    disposables.geometries.push(oGeo);
    disposables.materials.push(oMat);
  }
  orbitalGroup.position.set(0, 1.3, 0);
  scene.add(orbitalGroup);

  // Hub pin buttons projected over Scene 1
  const pinElements = HUBS.map((hub, idx) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'fiber-login-3d-pin';
    el.innerHTML = `<span class="fiber-login-3d-pin-label">${hub.name}</span><span class="fiber-login-3d-pin-sub">${hub.subtitle}</span>`;
    el.addEventListener('click', () => {
      targetYaw = Math.atan2(hub.pos.x, hub.pos.z) * 0.32;
      targetPitch = 0.24;
      focusX = hub.pos.x * 0.35;
      focusZ = hub.pos.z * 0.35;
      triggerLightPulse(idx);
    });
    pinLayer.appendChild(el);
    return { el, hub };
  });

  function syncSceneVisibility() {
    networkGroup.visible = activeSceneId === 'network';
    coreGroup.visible = activeSceneId === 'core';
    orbitalGroup.visible = activeSceneId === 'orbital';
    pinLayer.style.display = activeSceneId === 'network' ? '' : 'none';
    dockWrap.querySelectorAll('[data-scene-id]').forEach(btn => {
      btn.classList.toggle('is-active', btn.getAttribute('data-scene-id') === activeSceneId);
    });
  }

  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    const isDark = currentTheme === 'dark';
    const bgHex = isDark ? 0x071122 : 0xdde9f8;
    scene.background = new THREE.Color(bgHex);
    fog.color.setHex(bgHex);
    fog.density = isDark ? 0.04 : 0.028;

    hemiLight.color.setHex(isDark ? 0x7dd3fc : 0xffffff);
    hemiLight.groundColor.setHex(isDark ? 0x0b1220 : 0xbfdbfe);
    hemiLight.intensity = isDark ? 0.9 : 1.15;
    keyLight.intensity = isDark ? 1.55 : 1.35;
    rimLight.intensity = isDark ? 0.9 : 0.55;

    nodeMat.color.setHex(isDark ? 0x60a5fa : 0x2563eb);
    nodeMat.opacity = isDark ? 0.58 : 0.42;
    globeMat.color.setHex(isDark ? 0x16325c : 0x93c5fd);
    globeWireMat.color.setHex(isDark ? 0x38bdf8 : 0x1d4ed8);
    globeWireMat.opacity = isDark ? 0.36 : 0.28;

    beaconGroups.forEach(g => {
      g.userData.baseMat.color.setHex(isDark ? 0x1e293b : 0x475569);
      g.userData.mastMat.color.setHex(isDark ? 0x94a3b8 : 0x334155);
    });
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach(m => { m.opacity = isDark ? 0.26 : 0.16; });
    }
    container.dataset.login3dTheme = currentTheme;
  }

  function triggerLightPulse(hubIndex = -1) {
    pulseBeads.forEach((bead, idx) => {
      if (hubIndex < 0 || LINKS[idx][0] === hubIndex || LINKS[idx][1] === hubIndex) {
        bead.boost = 1.0;
      }
    });
  }

  // Camera orbit + parallax state
  let dragging = false;
  let pointerX = 0;
  let pointerY = 0;
  let lastX = 0;
  let lastY = 0;
  let yaw = 0.08;
  let targetYaw = 0.08;
  let pitch = 0.32;
  let targetPitch = 0.32;
  let focusX = 0;
  let focusZ = 0;
  let curFocusX = 0;
  let curFocusZ = 0;

  const onPointerDown = e => {
    if (e.target.closest('.fiber-orbis-card, .fiber-login-3d-dock-wrap, .fiber-aurora-theme-toggle, .fiber-login-3d-pin')) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    triggerLightPulse(-1);
  };
  const onPointerMove = e => {
    const rect = container.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    targetYaw -= dx * 0.0055;
    targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.004, 0.14, 0.92);
  };
  const onPointerUp = () => { dragging = false; };

  const onResize = () => {
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  container.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('resize', onResize);

  dockWrap.querySelectorAll('[data-scene-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeSceneId = btn.getAttribute('data-scene-id');
      try { localStorage.setItem(STORAGE_SCENE_KEY, activeSceneId); } catch (_) {}
      syncSceneVisibility();
      triggerLightPulse(-1);
    });
  });
  const dockToggle = dockWrap.querySelector('.fiber-login-3d-dock-toggle');
  dockToggle?.addEventListener('click', () => {
    dockHidden = !dockHidden;
    dockWrap.classList.toggle('is-collapsed', dockHidden);
    dockToggle.setAttribute('aria-expanded', String(!dockHidden));
    dockToggle.textContent = dockHidden ? '▴ Scene Controls' : '▾ Hide Controls';
    try { localStorage.setItem(STORAGE_DOCK_KEY, dockHidden ? '1' : '0'); } catch (_) {}
  });

  applyTheme(currentTheme);
  syncSceneVisibility();
  onResize();

  let disposed = false;
  let frameId = 0;
  let timeoutId = 0;
  const clock = new THREE.Clock();

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (!gl || typeof gl.fenceSync !== 'function') {
      timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        timeoutId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        timeoutId = window.setTimeout(cb, 80);
      }
    };
    timeoutId = window.setTimeout(poll, 6);
  }

  function updateHubPins(w, h) {
    if (activeSceneId !== 'network') return;
    pinElements.forEach(({ el, hub }) => {
      _vec3.set(hub.pos.x, 2.02, hub.pos.z).project(camera);
      const visible = _vec3.z >= -1 && _vec3.z <= 1;
      el.style.opacity = visible ? '1' : '0';
      el.style.pointerEvents = visible ? 'auto' : 'none';
      if (visible) {
        const x = ((_vec3.x + 1) * 0.5) * w;
        const y = ((-_vec3.y + 1) * 0.5) * h;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }
    });
  }

  function tick() {
    if (disposed) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    const motionScale = reducedMotion ? 0.12 : 1.0;

    if (!dragging && !reducedMotion) {
      targetYaw += dt * 0.028;
    }
    const parallaxYaw = pointerX * 0.08;
    const parallaxPitch = -pointerY * 0.04;
    yaw = THREE.MathUtils.damp(yaw, targetYaw + parallaxYaw, 4.5, dt);
    pitch = THREE.MathUtils.damp(pitch, targetPitch + parallaxPitch, 4.5, dt);
    curFocusX = THREE.MathUtils.damp(curFocusX, focusX, 4.0, dt);
    curFocusZ = THREE.MathUtils.damp(curFocusZ, focusZ, 4.0, dt);

    const dist = 12.6;
    camera.position.set(
      curFocusX + Math.sin(yaw) * Math.cos(pitch) * dist,
      Math.max(1.8, Math.sin(pitch) * dist + 0.6),
      curFocusZ + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    camera.lookAt(curFocusX, 0.9, curFocusZ);

    // Animate Scene 1: beacons + light beads
    if (networkGroup.visible) {
      beaconGroups.forEach((g, idx) => {
        g.userData.dome.rotation.y += dt * 0.9 * motionScale;
        g.userData.dome.position.y = 1.48 + Math.sin(elapsed * 2 + idx) * 0.06 * motionScale;
        const ringPulse = 1 + Math.sin(elapsed * 1.8 + idx * 1.3) * 0.14 * motionScale;
        g.userData.ring.scale.set(ringPulse, ringPulse, 1);
      });
      pulseBeads.forEach(bead => {
        bead.boost = Math.max(0, bead.boost - dt * 0.9);
        bead.t = (bead.t + dt * (bead.speed + bead.boost * 0.55) * motionScale) % 1;
        bead.curve.getPoint(bead.t, _vec3);
        bead.mesh.position.copy(_vec3);
        const s = 1 + bead.boost * 0.9;
        bead.mesh.scale.set(s, s, s);
      });
    }

    // Animate Scene 2: Data Core
    if (coreGroup.visible) {
      innerCore.rotation.y += dt * 0.35 * motionScale;
      innerCore.rotation.x += dt * 0.2 * motionScale;
      rings.forEach((ring, idx) => {
        ring.rotation.z += dt * (0.28 + idx * 0.12) * (idx % 2 === 0 ? 1 : -1) * motionScale;
      });
      corePackets.rotation.y -= dt * 0.12 * motionScale;
    }

    // Animate Scene 3: Orbital Hubs
    if (orbitalGroup.visible) {
      globeMesh.rotation.y += dt * 0.16 * motionScale;
      globeWire.rotation.y += dt * 0.16 * motionScale;
      orbitalArcs.forEach((arc, idx) => {
        arc.rotation.z += dt * (0.2 + idx * 0.06) * motionScale;
      });
    }

    renderer.render(scene, camera);
    updateHubPins(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    if (isSoftwareGl) afterDraw(tick);
    else frameId = window.requestAnimationFrame(tick);
  }

  tick();

  return {
    setTheme: applyTheme,
    destroy() {
      disposed = true;
      if (frameId) window.cancelAnimationFrame(frameId);
      if (timeoutId) window.clearTimeout(timeoutId);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      disposables.geometries.forEach(g => { try { g.dispose(); } catch (_) {} });
      disposables.materials.forEach(m => { try { m.dispose(); } catch (_) {} });
      try { envRT.dispose(); } catch (_) {}
      try { renderer.dispose(); } catch (_) {}
      host.remove();
      pinLayer.remove();
      dockWrap.remove();
    }
  };
}
