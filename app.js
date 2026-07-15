import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js';

const loader = window.sceneLoader;
loader.progress(12, 'Starting the rendering engine…');

const app = document.getElementById('app');
const statusText = document.getElementById('status-text');
const cameraLabel = document.getElementById('camera-label');
const soundLabel = document.getElementById('sound-label');
const qualityLabel = document.getElementById('quality-label');
const altitudeReadout = document.getElementById('altitude-readout');
const touchHint = document.getElementById('touch-hint');

const isPortraitPhone = matchMedia('(orientation: portrait) and (max-width: 720px)').matches;
const memory = navigator.deviceMemory || 4;
const cores = navigator.hardwareConcurrency || 4;
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = (t) => t * t * (3 - 2 * t);

function mulberry32(seed) {
  return function random() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(1968);

function riverCenter(z) {
  return 25 + Math.sin(z * 0.034) * 17 + Math.sin(z * 0.092) * 3.2;
}

function terrainHeight(x, z) {
  const broad = Math.sin(x * 0.032) * 2.8 + Math.cos(z * 0.037) * 2.4;
  const ridges = Math.sin((x + z) * 0.071) * 1.3 + Math.cos((x - z) * 0.052) * 1.1;
  const distantHill = Math.cos(Math.hypot(x + 36, z - 18) * 0.055) * 2.7;
  const riverDistance = Math.abs(x - riverCenter(z));
  const riverCut = Math.max(0, 1 - riverDistance / 15) * 4.8;
  return broad + ridges + distantHill - riverCut - 7.2;
}

let qualityMode = 'auto';
let actualQuality = chooseAutoQuality();

function chooseAutoQuality() {
  if (memory <= 3 || cores <= 4 || isPortraitPhone) return 'balanced';
  return 'ultra';
}

function qualitySettings(mode) {
  const resolved = mode === 'auto' ? chooseAutoQuality() : mode;
  if (resolved === 'battery') return { dpr: 1, trees: 340, shadows: false, mist: 8, particles: 90 };
  if (resolved === 'balanced') return { dpr: 1.35, trees: 520, shadows: false, mist: 12, particles: 130 };
  return { dpr: 1.8, trees: 820, shadows: true, mist: 18, particles: 200 };
}

let settings = qualitySettings(actualQuality);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x657566);
scene.fog = new THREE.FogExp2(0x657466, isPortraitPhone ? 0.0125 : 0.0105);

const camera = new THREE.PerspectiveCamera(isPortraitPhone ? 58 : 50, innerWidth / innerHeight, 0.12, 520);
camera.position.set(18, 15, 25);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
} catch (error) {
  throw new Error(`WebGL could not start on this browser: ${error.message}`);
}

renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, settings.dpr));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.shadowMap.enabled = settings.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.setAttribute('aria-label', 'Interactive 3D jungle helicopter scene');
app.appendChild(renderer.domElement);

loader.progress(22, 'Building atmosphere and sunlight…');

// Sky dome with a warm, hazy horizon.
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(390, 32, 18),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x40594e) },
      horizonColor: { value: new THREE.Color(0xb7a77e) },
      bottomColor: { value: new THREE.Color(0x203126) },
      sunDirection: { value: new THREE.Vector3(-0.55, 0.48, -0.68).normalize() }
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = normalize(world.xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDirection;
      varying vec3 vWorld;
      void main() {
        float h = clamp(vWorld.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 color = mix(bottomColor, horizonColor, smoothstep(0.10, 0.53, h));
        color = mix(color, topColor, smoothstep(0.50, 0.96, h));
        float sunGlow = pow(max(dot(vWorld, sunDirection), 0.0), 54.0);
        color += vec3(1.0, 0.68, 0.34) * sunGlow * 1.45;
        gl_FragColor = vec4(color, 1.0);
      }
    `
  })
);
scene.add(sky);

const hemisphere = new THREE.HemisphereLight(0xd8dfcc, 0x172319, 1.9);
scene.add(hemisphere);

const sun = new THREE.DirectionalLight(0xffd8a6, 3.7);
sun.position.set(-55, 65, -42);
sun.castShadow = settings.shadows;
sun.shadow.mapSize.set(settings.shadows ? 2048 : 512, settings.shadows ? 2048 : 512);
sun.shadow.camera.left = -60;
sun.shadow.camera.right = 60;
sun.shadow.camera.top = 60;
sun.shadow.camera.bottom = -60;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 180;
scene.add(sun);

const fill = new THREE.DirectionalLight(0x71927b, 1.25);
fill.position.set(42, 18, 30);
scene.add(fill);

function radialTexture(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.36, inner);
  gradient.addColorStop(1, outer);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: radialTexture('rgba(255,216,156,0.82)', 'rgba(255,216,156,0)'),
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending
}));
sunGlow.position.set(-92, 72, -120);
sunGlow.scale.set(58, 58, 1);
scene.add(sunGlow);

loader.progress(33, 'Sculpting mountains, valley, and river…');

// Terrain with procedural hills and vertex colors.
const terrainSegments = actualQuality === 'ultra' ? 150 : 100;
const terrainGeometry = new THREE.PlaneGeometry(240, 240, terrainSegments, terrainSegments);
terrainGeometry.rotateX(-Math.PI / 2);
const positions = terrainGeometry.attributes.position;
const terrainColors = [];
const lowColor = new THREE.Color(0x1a2c20);
const highColor = new THREE.Color(0x3e5635);
const dryColor = new THREE.Color(0x6e6746);
for (let index = 0; index < positions.count; index++) {
  const x = positions.getX(index);
  const z = positions.getZ(index);
  const height = terrainHeight(x, z);
  positions.setY(index, height);
  const elevation = clamp((height + 11) / 15, 0, 1);
  const color = lowColor.clone().lerp(highColor, elevation);
  if (height > 1.8) color.lerp(dryColor, clamp((height - 1.8) / 5, 0, 0.42));
  color.offsetHSL((random() - 0.5) * 0.018, 0, (random() - 0.5) * 0.06);
  terrainColors.push(color.r, color.g, color.b);
}
terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(terrainColors, 3));
terrainGeometry.computeVertexNormals();
const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.98,
  metalness: 0
}));
terrain.receiveShadow = true;
scene.add(terrain);

// Curving river strip.
const riverSegments = 150;
const riverVertices = [];
const riverIndices = [];
const riverUV = [];
for (let i = 0; i <= riverSegments; i++) {
  const z = -114 + (228 * i / riverSegments);
  const center = riverCenter(z);
  const width = 5.8 + Math.sin(z * 0.05) * 1.3;
  for (const side of [-1, 1]) {
    const x = center + side * width;
    riverVertices.push(x, terrainHeight(center, z) + 0.28, z);
    riverUV.push(side < 0 ? 0 : 1, i / riverSegments * 12);
  }
  if (i < riverSegments) {
    const a = i * 2;
    riverIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}
const riverGeometry = new THREE.BufferGeometry();
riverGeometry.setAttribute('position', new THREE.Float32BufferAttribute(riverVertices, 3));
riverGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(riverUV, 2));
riverGeometry.setIndex(riverIndices);
riverGeometry.computeVertexNormals();
const riverMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x294849,
  roughness: 0.24,
  metalness: 0.16,
  transparent: true,
  opacity: 0.78,
  clearcoat: 0.35,
  clearcoatRoughness: 0.25,
  side: THREE.DoubleSide
});
const river = new THREE.Mesh(riverGeometry, riverMaterial);
river.receiveShadow = true;
scene.add(river);

loader.progress(45, 'Growing the jungle canopy…');

function buildForest(treeCount) {
  const trunkGeometry = new THREE.CylinderGeometry(0.12, 0.25, 3.8, 6);
  const crownGeometry = new THREE.ConeGeometry(1.25, 4.6, 7);
  const palmGeometry = new THREE.SphereGeometry(1.08, 7, 5);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x4d3927, roughness: 1 });
  const crownMaterial = new THREE.MeshStandardMaterial({ color: 0x173c21, roughness: 1 });
  const palmMaterial = new THREE.MeshStandardMaterial({ color: 0x28532c, roughness: 1 });

  const normalTrees = Math.floor(treeCount * 0.78);
  const palms = treeCount - normalTrees;
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, treeCount);
  const crowns = new THREE.InstancedMesh(crownGeometry, crownMaterial, normalTrees);
  const palmTops = new THREE.InstancedMesh(palmGeometry, palmMaterial, palms);
  trunks.castShadow = settings.shadows;
  trunks.receiveShadow = true;
  crowns.castShadow = settings.shadows;
  palmTops.castShadow = settings.shadows;

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  let normalIndex = 0;
  let palmIndex = 0;

  for (let i = 0; i < treeCount; i++) {
    let x, z;
    for (let attempts = 0; attempts < 20; attempts++) {
      x = (random() - 0.5) * 225;
      z = (random() - 0.5) * 225;
      const riverGap = Math.abs(x - riverCenter(z));
      const routeGap = Math.abs(x - Math.sin(z * 0.026) * 30);
      if (riverGap > 9 && routeGap > 6) break;
    }
    const ground = terrainHeight(x, z);
    const palm = i >= normalTrees;
    const treeScale = palm ? 0.72 + random() * 0.72 : 0.58 + random() * 1.05;
    const trunkHeightScale = palm ? 1.45 + random() * 0.8 : 0.75 + random() * 0.85;

    quaternion.setFromEuler(new THREE.Euler(0, random() * Math.PI * 2, (random() - 0.5) * 0.04));
    position.set(x, ground + 1.9 * trunkHeightScale * treeScale, z);
    scale.set(treeScale * 0.82, trunkHeightScale * treeScale, treeScale * 0.82);
    matrix.compose(position, quaternion, scale);
    trunks.setMatrixAt(i, matrix);

    const crownY = ground + (palm ? 4.4 : 3.7) * trunkHeightScale * treeScale;
    position.set(x, crownY, z);
    if (palm) {
      scale.set(treeScale * 1.6, treeScale * 0.72, treeScale * 1.6);
      matrix.compose(position, quaternion, scale);
      palmTops.setMatrixAt(palmIndex++, matrix);
    } else {
      scale.set(treeScale, treeScale * (0.82 + random() * 0.35), treeScale);
      matrix.compose(position, quaternion, scale);
      crowns.setMatrixAt(normalIndex++, matrix);
    }
  }

  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  palmTops.instanceMatrix.needsUpdate = true;
  scene.add(trunks, crowns, palmTops);
  return { trunks, crowns, palmTops };
}

const forest = buildForest(settings.trees);

// Distant ridge silhouettes add depth without expensive geometry.
for (let i = 0; i < 3; i++) {
  const ridge = new THREE.Mesh(
    new THREE.CylinderGeometry(82 + i * 28, 112 + i * 28, 26 + i * 8, 28, 1, true),
    new THREE.MeshBasicMaterial({
      color: [0x294233, 0x314c3c, 0x3d5647][i],
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.72 - i * 0.12,
      depthWrite: false
    })
  );
  ridge.position.y = -7 - i * 3;
  scene.add(ridge);
}

loader.progress(57, 'Assembling the aircraft…');

function createLabelTexture(text, foreground = '#d9d6b8') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = foreground;
  context.font = '800 74px Arial, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 256, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

function cylinderBetween(radius, length, material, axis = 'z', radialSegments = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, radialSegments), material);
  if (axis === 'z') mesh.rotation.x = Math.PI / 2;
  if (axis === 'x') mesh.rotation.z = Math.PI / 2;
  return mesh;
}

function createHelicopter(scaleFactor = 1, detailed = true) {
  const root = new THREE.Group();
  root.scale.setScalar(scaleFactor);

  const olive = new THREE.MeshStandardMaterial({ color: 0x46513a, roughness: 0.72, metalness: 0.24 });
  const oliveDark = new THREE.MeshStandardMaterial({ color: 0x283127, roughness: 0.83, metalness: 0.18 });
  const oliveLight = new THREE.MeshStandardMaterial({ color: 0x667052, roughness: 0.78, metalness: 0.12 });
  const black = new THREE.MeshStandardMaterial({ color: 0x080b09, roughness: 0.46, metalness: 0.58 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111412, roughness: 0.92 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x777a6e, roughness: 0.35, metalness: 0.78 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x375c62,
    roughness: 0.09,
    metalness: 0.02,
    transparent: true,
    opacity: 0.46,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.8, detailed ? 24 : 14, detailed ? 16 : 10), olive);
  body.scale.set(1.03, 0.92, 1.65);
  body.position.z = 0.15;
  body.castShadow = settings.shadows;
  root.add(body);

  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.55, 3.4), oliveDark);
  cabinFloor.position.set(0, -1.25, 0.15);
  cabinFloor.castShadow = settings.shadows;
  root.add(cabinFloor);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1.62, detailed ? 24 : 14, detailed ? 14 : 9), glass);
  cockpit.scale.set(0.98, 0.78, 0.88);
  cockpit.position.set(0, 0.12, 2.05);
  cockpit.castShadow = settings.shadows;
  root.add(cockpit);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.42, 2.6), oliveDark);
  roof.position.set(0, 1.42, 0.18);
  roof.castShadow = settings.shadows;
  root.add(roof);

  const engineHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 2.5, 14), oliveLight);
  engineHousing.rotation.x = Math.PI / 2;
  engineHousing.position.set(0, 1.58, -1.14);
  root.add(engineHousing);

  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.72, 7.8, 12), olive);
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 0.48, -5.0);
  tailBoom.castShadow = settings.shadows;
  root.add(tailBoom);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.9, 1.55), oliveDark);
  tailFin.position.set(0, 1.35, -8.55);
  tailFin.rotation.x = -0.18;
  root.add(tailFin);

  const horizontalFin = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.12, 0.72), oliveLight);
  horizontalFin.position.set(0, 0.22, -7.25);
  root.add(horizontalFin);

  // Main rotor assembly.
  const mast = cylinderBetween(0.12, 1.1, metal, 'y', 10);
  mast.position.y = 2.18;
  root.add(mast);

  const mainRotor = new THREE.Group();
  mainRotor.name = 'mainRotor';
  mainRotor.position.y = 2.72;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.22, 12), metal);
  mainRotor.add(hub);
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 13.4), black);
    blade.rotation.y = i * Math.PI / 2;
    blade.position.y = i * 0.015;
    mainRotor.add(blade);
  }
  root.add(mainRotor);

  // Tail rotor.
  const tailRotor = new THREE.Group();
  tailRotor.name = 'tailRotor';
  tailRotor.position.set(0.24, 1.34, -8.76);
  const tailHub = cylinderBetween(0.09, 0.46, metal, 'x', 8);
  tailRotor.add(tailHub);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.25, 0.16), black);
    blade.rotation.z = i * Math.PI / 3;
    tailRotor.add(blade);
  }
  root.add(tailRotor);

  // Landing skids and supports.
  for (const side of [-1, 1]) {
    const skid = cylinderBetween(0.09, 5.8, rubber, 'z', 8);
    skid.position.set(side * 1.25, -1.95, -0.3);
    root.add(skid);
    for (const z of [-1.35, 1.15]) {
      const support = cylinderBetween(0.065, 1.55, metal, 'y', 8);
      support.position.set(side * 1.05, -1.35, z);
      support.rotation.z = side * 0.42;
      root.add(support);
    }
  }

  if (detailed) {
    // Sliding doors and side windows.
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.18, 2.25), oliveDark);
      door.position.set(side * 1.72, -0.12, -0.25);
      root.add(door);

      const sideWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.9), glass);
      sideWindow.rotation.y = side * Math.PI / 2;
      sideWindow.position.set(side * 1.79, 0.45, 0.56);
      root.add(sideWindow);

      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(1.85, 0.46),
        new THREE.MeshBasicMaterial({ map: createLabelTexture('ARMY'), transparent: true, depthWrite: false })
      );
      decal.rotation.y = side * Math.PI / 2;
      decal.rotation.z = side < 0 ? Math.PI : 0;
      decal.position.set(side * 1.795, -0.52, -0.7);
      root.add(decal);
    }

    // Exhaust pipes.
    for (const side of [-1, 1]) {
      const exhaust = cylinderBetween(0.19, 1.25, black, 'z', 10);
      exhaust.position.set(side * 0.78, 1.56, -2.24);
      exhaust.rotation.x = Math.PI / 2 + 0.18;
      root.add(exhaust);
    }

    // External equipment pods.
    for (const side of [-1, 1]) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.22), metal);
      rack.position.set(side * 2.05, -0.22, -0.4);
      root.add(rack);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.7, 10), oliveDark);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 2.55, -0.24, -0.4);
      root.add(pod);
    }

    // Seats visible through the cockpit.
    const seatMaterial = new THREE.MeshStandardMaterial({ color: 0x2e392c, roughness: 1 });
    for (const side of [-0.58, 0.58]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.9, 0.48), seatMaterial);
      seat.position.set(side, -0.22, 1.75);
      seat.rotation.x = -0.14;
      root.add(seat);
    }

    // Navigation lights.
    const redMaterial = new THREE.MeshStandardMaterial({ color: 0x5c0504, emissive: 0xff1208, emissiveIntensity: 4 });
    const greenMaterial = new THREE.MeshStandardMaterial({ color: 0x064c20, emissive: 0x20ff76, emissiveIntensity: 3 });
    const redLight = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), redMaterial);
    const greenLight = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), greenMaterial);
    redLight.position.set(-1.78, 0.28, -0.1);
    greenLight.position.set(1.78, 0.28, -0.1);
    redLight.name = 'redNav';
    greenLight.name = 'greenNav';
    root.add(redLight, greenLight);
  }

  return { root, mainRotor, tailRotor };
}

const helicopter = createHelicopter(1, true);
scene.add(helicopter.root);

const wingman = createHelicopter(0.46, false);
scene.add(wingman.root);

loader.progress(70, 'Adding rotor wash, mist, and distant smoke…');

function createMist(count) {
  const texture = radialTexture('rgba(210,222,207,0.25)', 'rgba(210,222,207,0)');
  const sprites = [];
  for (let i = 0; i < count; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0.12 + random() * 0.14,
      depthWrite: false
    }));
    sprite.position.set((random() - 0.5) * 190, -1 + random() * 11, (random() - 0.5) * 190);
    const width = 24 + random() * 42;
    sprite.scale.set(width, width * (0.18 + random() * 0.2), 1);
    sprite.userData.speed = 0.22 + random() * 0.34;
    scene.add(sprite);
    sprites.push(sprite);
  }
  return sprites;
}

const mistSprites = createMist(settings.mist);

function createSmokeColumn(x, z, height = 24) {
  const group = new THREE.Group();
  const texture = radialTexture('rgba(70,72,65,0.34)', 'rgba(45,50,44,0)');
  for (let i = 0; i < 9; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.12 }));
    const size = 4 + i * 1.35;
    sprite.position.set((random() - 0.5) * 2.5, i * (height / 9), (random() - 0.5) * 2.5);
    sprite.scale.set(size, size, 1);
    sprite.userData.phase = random() * Math.PI * 2;
    group.add(sprite);
  }
  group.position.set(x, terrainHeight(x, z) + 0.5, z);
  scene.add(group);
  return group;
}

const smokeColumns = [createSmokeColumn(-73, -50, 22), createSmokeColumn(68, 56, 30)];

function createRotorWash(count) {
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const radii = new Float32Array(count);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = random();
    radii[i] = 1.8 + random() * 8.5;
    speeds[i] = 0.45 + random() * 0.9;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xb8b076,
    size: isPortraitPhone ? 0.18 : 0.14,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    sizeAttenuation: true
  });
  const points = new THREE.Points(geometry, material);
  scene.add(points);
  return { points, geometry, phases, radii, speeds, count };
}

const rotorWash = createRotorWash(settings.particles);

// A soft shadow disc under the aircraft is cheaper and more consistent on phones.
const shadowBlob = new THREE.Mesh(
  new THREE.CircleGeometry(5.6, 32),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.19, depthWrite: false })
);
shadowBlob.rotation.x = -Math.PI / 2;
scene.add(shadowBlob);

loader.progress(82, 'Calibrating mobile camera and touch controls…');

const clock = new THREE.Clock();
const cameraModes = ['cinematic', 'chase', 'orbit', 'cockpit'];
let cameraModeIndex = 0;
let cameraMode = cameraModes[cameraModeIndex];
let orbitYaw = 0.58;
let orbitPitch = 0.25;
let orbitDistance = isPortraitPhone ? 22 : 27;
const desiredCamera = new THREE.Vector3();
const cameraTarget = new THREE.Vector3();
const desiredTarget = new THREE.Vector3();
const localOffset = new THREE.Vector3();
const forward = new THREE.Vector3(0, 0, 1);
const tempVector = new THREE.Vector3();
const tempVector2 = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();

function flightPosition(time, phase = 0) {
  const angle = time * 0.071 + phase;
  const x = Math.sin(angle) * 38 + Math.sin(angle * 0.47) * 8;
  const z = Math.cos(angle) * 50 + Math.sin(angle * 0.73) * 9;
  const ground = terrainHeight(x, z);
  const y = ground + 14.5 + Math.sin(angle * 2.2) * 1.25;
  return new THREE.Vector3(x, y, z);
}

function updateAircraft(time, dt) {
  const current = flightPosition(time);
  const ahead = flightPosition(time + 0.06);
  helicopter.root.position.copy(current);

  const direction = ahead.clone().sub(current).normalize();
  const yaw = Math.atan2(direction.x, direction.z);
  const bank = clamp((ahead.x - current.x) * -0.14, -0.22, 0.22);
  const pitch = clamp((ahead.y - current.y) * -0.06, -0.08, 0.08);
  helicopter.root.rotation.set(pitch + Math.sin(time * 2.4) * 0.012, yaw, bank);
  helicopter.mainRotor.rotation.y += dt * (prefersReducedMotion ? 10 : 37);
  helicopter.tailRotor.rotation.x += dt * (prefersReducedMotion ? 17 : 62);

  const wingPosition = flightPosition(time, -0.62);
  const wingAhead = flightPosition(time + 0.06, -0.62);
  wingman.root.position.copy(wingPosition).add(new THREE.Vector3(-9, 5.5, -12));
  const wingDirection = wingAhead.sub(wingPosition).normalize();
  wingman.root.rotation.y = Math.atan2(wingDirection.x, wingDirection.z);
  wingman.mainRotor.rotation.y += dt * 42;
  wingman.tailRotor.rotation.x += dt * 68;

  const navPulse = 1.8 + Math.max(0, Math.sin(time * 7.5)) * 5;
  const redNav = helicopter.root.getObjectByName('redNav');
  const greenNav = helicopter.root.getObjectByName('greenNav');
  if (redNav) redNav.material.emissiveIntensity = navPulse;
  if (greenNav) greenNav.material.emissiveIntensity = navPulse * 0.75;

  const groundHeight = terrainHeight(current.x, current.z);
  shadowBlob.position.set(current.x, groundHeight + 0.18, current.z);
  const heightAboveGround = current.y - groundHeight;
  const shadowScale = clamp(1.5 - heightAboveGround / 25, 0.55, 1.05);
  shadowBlob.scale.setScalar(shadowScale);
  shadowBlob.material.opacity = clamp(0.34 - heightAboveGround / 80, 0.08, 0.23);

  altitudeReadout.textContent = String(Math.round(heightAboveGround * 3.28084)).padStart(3, '0');
}

function localToWorldOffset(vector) {
  tempQuaternion.setFromEuler(helicopter.root.rotation);
  return vector.clone().applyQuaternion(tempQuaternion).add(helicopter.root.position);
}

function updateCamera(time) {
  const portraitScale = isPortraitPhone ? 0.82 : 1;
  if (cameraMode === 'cinematic') {
    const shotLength = 10;
    const shot = Math.floor(time / shotLength) % 4;
    const progress = smoothstep((time % shotLength) / shotLength);
    const offsets = [
      new THREE.Vector3(24, 8, -10),
      new THREE.Vector3(-4, 2.5, 25),
      new THREE.Vector3(0, 8, -24),
      new THREE.Vector3(-18, -1.4, -13)
    ];
    const next = offsets[(shot + 1) % offsets.length];
    localOffset.copy(offsets[shot]).lerp(next, progress).multiplyScalar(portraitScale);
    if (isPortraitPhone) localOffset.y += 3.4;
    desiredCamera.copy(localToWorldOffset(localOffset));
    desiredTarget.copy(helicopter.root.position).add(new THREE.Vector3(0, 0.4, 0));
  } else if (cameraMode === 'chase') {
    localOffset.set(0, isPortraitPhone ? 8.5 : 6.3, isPortraitPhone ? -20 : -23);
    desiredCamera.copy(localToWorldOffset(localOffset));
    desiredTarget.copy(localToWorldOffset(new THREE.Vector3(0, 0.4, 10)));
  } else if (cameraMode === 'cockpit') {
    desiredCamera.copy(localToWorldOffset(new THREE.Vector3(0, 1.15, 2.85)));
    desiredTarget.copy(localToWorldOffset(new THREE.Vector3(0, 0.9, 40)));
  } else {
    const cosPitch = Math.cos(orbitPitch);
    desiredCamera.set(
      Math.sin(orbitYaw) * cosPitch * orbitDistance,
      Math.sin(orbitPitch) * orbitDistance + (isPortraitPhone ? 3 : 0),
      Math.cos(orbitYaw) * cosPitch * orbitDistance
    ).add(helicopter.root.position);
    desiredTarget.copy(helicopter.root.position).add(new THREE.Vector3(0, 0.4, 0));
  }

  const smoothing = cameraMode === 'cockpit' ? 0.14 : 0.055;
  camera.position.lerp(desiredCamera, smoothing);
  cameraTarget.lerp(desiredTarget, smoothing * 1.25);
  camera.lookAt(cameraTarget);
}

function updateRotorWash(time) {
  const array = rotorWash.geometry.attributes.position.array;
  const helicopterPosition = helicopter.root.position;
  const ground = terrainHeight(helicopterPosition.x, helicopterPosition.z);
  const altitudeFactor = clamp((helicopterPosition.y - ground) / 18, 0.2, 1);
  for (let i = 0; i < rotorWash.count; i++) {
    const phase = (rotorWash.phases[i] + time * rotorWash.speeds[i] * 0.19) % 1;
    const angle = phase * Math.PI * 2 * (2.2 + rotorWash.speeds[i]);
    const radius = rotorWash.radii[i] * (0.35 + phase * 0.8);
    const index = i * 3;
    array[index] = helicopterPosition.x + Math.cos(angle) * radius;
    array[index + 1] = lerp(helicopterPosition.y - 2.5, ground + 0.45, phase) + Math.sin(angle * 2) * 0.24;
    array[index + 2] = helicopterPosition.z + Math.sin(angle) * radius;
  }
  rotorWash.geometry.attributes.position.needsUpdate = true;
  rotorWash.points.material.opacity = 0.22 + altitudeFactor * 0.36;
}

function updateAtmosphere(time, dt) {
  mistSprites.forEach((sprite, index) => {
    sprite.position.x += sprite.userData.speed * dt;
    sprite.position.z += Math.sin(time * 0.08 + index) * dt * 0.08;
    if (sprite.position.x > 110) sprite.position.x = -110;
  });

  smokeColumns.forEach((column, columnIndex) => {
    column.children.forEach((sprite, index) => {
      sprite.position.x = Math.sin(time * 0.14 + sprite.userData.phase) * (0.5 + index * 0.13);
      sprite.position.z = Math.cos(time * 0.11 + sprite.userData.phase) * (0.4 + index * 0.11);
      sprite.material.opacity = 0.08 + Math.sin(time * 0.23 + index + columnIndex) * 0.018;
    });
  });

  riverMaterial.opacity = 0.74 + Math.sin(time * 0.8) * 0.035;
}

// Touch/mouse orbit and pinch zoom.
const activePointers = new Map();
let previousPinchDistance = 0;
renderer.domElement.addEventListener('pointerdown', (event) => {
  renderer.domElement.setPointerCapture(event.pointerId);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size === 2) {
    const points = [...activePointers.values()];
    previousPinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }
  touchHint.classList.add('is-hidden');
});

renderer.domElement.addEventListener('pointermove', (event) => {
  const previous = activePointers.get(event.pointerId);
  if (!previous) return;
  const dx = event.clientX - previous.x;
  const dy = event.clientY - previous.y;
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (activePointers.size === 1) {
    cameraMode = 'orbit';
    cameraModeIndex = cameraModes.indexOf('orbit');
    orbitYaw -= dx * 0.006;
    orbitPitch = clamp(orbitPitch + dy * 0.0045, -0.1, 1.05);
    updateCameraUI();
  } else if (activePointers.size === 2) {
    const points = [...activePointers.values()];
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    if (previousPinchDistance > 0) orbitDistance = clamp(orbitDistance - (distance - previousPinchDistance) * 0.035, 10, 48);
    previousPinchDistance = distance;
  }
});

function releasePointer(event) {
  activePointers.delete(event.pointerId);
  if (activePointers.size < 2) previousPinchDistance = 0;
}
renderer.domElement.addEventListener('pointerup', releasePointer);
renderer.domElement.addEventListener('pointercancel', releasePointer);
renderer.domElement.addEventListener('wheel', (event) => {
  event.preventDefault();
  cameraMode = 'orbit';
  cameraModeIndex = cameraModes.indexOf('orbit');
  orbitDistance = clamp(orbitDistance + event.deltaY * 0.015, 10, 48);
  updateCameraUI();
}, { passive: false });

function updateCameraUI() {
  const labels = { cinematic: 'CINEMATIC', chase: 'CHASE', orbit: 'ORBIT', cockpit: 'COCKPIT' };
  cameraLabel.textContent = labels[cameraMode];
  statusText.textContent = labels[cameraMode];
}

document.getElementById('camera-button').addEventListener('click', () => {
  cameraModeIndex = (cameraModeIndex + 1) % cameraModes.length;
  cameraMode = cameraModes[cameraModeIndex];
  updateCameraUI();
  touchHint.classList.add('is-hidden');
});

class RotorAudio {
  constructor() {
    this.context = null;
    this.nodes = [];
    this.enabled = false;
  }

  async start() {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error('Web Audio is not supported by this browser.');
      this.context = new AudioContextClass();

      const master = this.context.createGain();
      master.gain.value = 0.075;
      master.connect(this.context.destination);

      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      filter.Q.value = 0.7;
      filter.connect(master);

      const pulse = this.context.createOscillator();
      pulse.type = 'sawtooth';
      pulse.frequency.value = 27.5;
      const pulseGain = this.context.createGain();
      pulseGain.gain.value = 0.58;
      pulse.connect(pulseGain).connect(filter);
      pulse.start();

      const harmonic = this.context.createOscillator();
      harmonic.type = 'square';
      harmonic.frequency.value = 55;
      const harmonicGain = this.context.createGain();
      harmonicGain.gain.value = 0.11;
      harmonic.connect(harmonicGain).connect(filter);
      harmonic.start();

      const lfo = this.context.createOscillator();
      lfo.frequency.value = 4.6;
      const lfoGain = this.context.createGain();
      lfoGain.gain.value = 0.018;
      lfo.connect(lfoGain).connect(master.gain);
      lfo.start();

      const buffer = this.context.createBuffer(1, this.context.sampleRate * 2, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.32;
      const noise = this.context.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const noiseFilter = this.context.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 410;
      noiseFilter.Q.value = 0.55;
      const noiseGain = this.context.createGain();
      noiseGain.gain.value = 0.065;
      noise.connect(noiseFilter).connect(noiseGain).connect(master);
      noise.start();

      this.nodes = [master, pulse, harmonic, lfo, noise];
      this.master = master;
    }
    await this.context.resume();
    this.master.gain.setTargetAtTime(0.075, this.context.currentTime, 0.08);
    this.enabled = true;
  }

  stop() {
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(0.0001, this.context.currentTime, 0.08);
    this.enabled = false;
  }
}

const rotorAudio = new RotorAudio();
document.getElementById('sound-button').addEventListener('click', async () => {
  try {
    if (rotorAudio.enabled) rotorAudio.stop();
    else await rotorAudio.start();
    soundLabel.textContent = rotorAudio.enabled ? 'SOUND ON' : 'SOUND OFF';
  } catch (error) {
    soundLabel.textContent = 'UNAVAILABLE';
    console.warn(error);
  }
});

function applyQuality(mode) {
  qualityMode = mode;
  actualQuality = mode === 'auto' ? chooseAutoQuality() : mode;
  settings = qualitySettings(actualQuality);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, settings.dpr));
  renderer.shadowMap.enabled = settings.shadows;
  sun.castShadow = settings.shadows;
  helicopter.root.traverse((object) => {
    if (object.isMesh) object.castShadow = settings.shadows;
  });
  const labelMap = { auto: 'AUTO', battery: 'BATTERY', ultra: 'ULTRA' };
  qualityLabel.textContent = labelMap[mode];
}

const qualityCycle = ['auto', 'battery', 'ultra'];
document.getElementById('quality-button').addEventListener('click', () => {
  const next = qualityCycle[(qualityCycle.indexOf(qualityMode) + 1) % qualityCycle.length];
  applyQuality(next);
});

function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 58 : 50;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, settings.dpr));
}
window.addEventListener('resize', onResize, { passive: true });
window.addEventListener('orientationchange', () => setTimeout(onResize, 160), { passive: true });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) clock.stop();
  else clock.start();
});

loader.progress(94, 'Final flight checks…');
updateCameraUI();
applyQuality('auto');
updateAircraft(0, 0.016);
updateCamera(0);
renderer.render(scene, camera);
loader.ready();

let animationFrame;
function animate() {
  animationFrame = requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  updateAircraft(time, dt);
  updateCamera(time);
  updateRotorWash(time);
  updateAtmosphere(time, dt);

  renderer.render(scene, camera);
}
animate();

window.addEventListener('beforeunload', () => cancelAnimationFrame(animationFrame));
