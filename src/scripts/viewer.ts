import {
  Box3, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial,
  NeutralToneMapping, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Quaternion, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

interface Pose { position: Vector3; quaternion: Quaternion }
interface Piece {
  mesh: Mesh; kind: "part" | "missing" | "prop";
  /** The same for all copies of a part. */
  name: string;
  home: Pose; away: Vector3;
  /** Where the piece lies while the missing item does not hold it up; most pieces stay at home. */
  loose: Pose;
  /** 0 to 1: how far the piece is on its way to `away` and to `loose`. */
  at: number; fall: number;
}

export async function mount(host: HTMLElement) {
  const view = host.querySelector<HTMLElement>(".view")!, tools = host.querySelector<HTMLElement>(".tools")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wall = host.dataset["mount"] === "wall";
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const { scene: model } = await new GLTFLoader().loadAsync(host.dataset["src"]!);
  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  scene.add(model);
  model.updateMatrixWorld(true);

  const pieces = readPieces(model, host.dataset["base"]!, JSON.parse(host.dataset["without"]!));
  const whole = boundsOf(pieces), size = whole.getSize(new Vector3()), centre = whole.getCenter(new Vector3());
  const span = size.length();
  spread(pieces, whole, wall);

  // the same light as in the pictures: one large lamp from the upper left
  const key = new DirectionalLight(0xffffff, 2.7);
  key.position.copy(centre).add(new Vector3(-0.75, 0.95, 0.85).multiplyScalar(span));
  key.target.position.copy(centre);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 7;
  key.shadow.normalBias = span * 0.004;
  const reach = span * 1.1;
  Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: span * 0.1, far: span * 3.5 });
  scene.add(key, key.target, new HemisphereLight(0xffffff, new Color(host.dataset["base"]!), 0.7));

  // an invisible wall or table that only shows the shadow
  const ground = new Mesh(new PlaneGeometry(span * 8, span * 8), new ShadowMaterial({ color: host.dataset["deep"]!, opacity: 0.32 }));
  if (wall) ground.position.set(centre.x, centre.y, whole.min.z);
  else { ground.rotation.x = -Math.PI / 2; ground.position.set(centre.x, whole.min.y, centre.z); }
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new PerspectiveCamera(24, 1, span * 0.05, span * 40);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !still;
  controls.enablePan = false;
  controls.enableZoom = false; // the wheel scrolls the page; plus and minus zoom
  controls.target.copy(centre);
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = wall ? 2.3 : Math.PI / 2 - 0.02;
  if (wall) { controls.minAzimuthAngle = -1.35; controls.maxAzimuthAngle = 1.35; }

  let zoom = 1, apart = false, inserted = false, dirty = true, visible = true, last = 0;
  /** Share of the height above the buttons: the object is fitted and centred there. */
  let free = 1;
  const degrees = (name: string) => (Number(host.dataset[name]) * Math.PI) / 180;
  const start = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - Math.max(degrees("el"), 0.17), degrees("az"));
  const boxNow = new Box3();
  const fitDistance = () => {
    const s = boxNow.getSize(new Vector3()), t = Math.tan((camera.fov / 2) * (Math.PI / 180));
    const flat = Math.hypot(s.x, s.z);
    return (Math.max(s.y * 1.2 / (t * free), (flat * 1.18) / (t * camera.aspect)) / 2 + flat * 0.3) / zoom;
  };
  /** Eases the camera to whatever is visible now, keeping the visitor's angle. */
  let goal = { target: centre.clone(), distance: 1 };
  const aim = () => {
    const parts = boxNow.makeEmpty(), item = new Box3(), props = new Box3();
    for (const p of pieces) if (p.mesh.visible) {
      pose(p, apart ? 1 : 0, inserted ? 0 : 1);
      ({ part: parts, missing: item, prop: props })[p.kind].union(new Box3().setFromObject(p.mesh));
      pose(p, p.at, p.fall);
    }
    // a string or a table leg may run out of the picture; it must not make the object small
    const size = parts.getSize(new Vector3()).length();
    const long = item.getSize(new Vector3()).length() > 1.5 * size;
    const around = [long ? item.intersect(parts.clone().expandByScalar(size * (apart ? 1 : 0.35))) : item, props.intersect(parts.clone().expandByScalar(size * 0.15))];
    for (const b of around) if (!b.isEmpty()) parts.union(b);
    goal = { target: boxNow.getCenter(new Vector3()), distance: fitDistance() };
    dirty = true;
  };
  const jump = () => {
    aim();
    controls.target.copy(goal.target);
    camera.position.copy(goal.target).addScaledVector(start, goal.distance);
    controls.update();
  };

  const missing = tools.querySelector<HTMLButtonElement>(".missing")!, apartButton = tools.querySelector<HTMLButtonElement>(".apart");
  const show = () => {
    // taken apart, only what is printed and what is put in: the plant pot is neither
    for (const p of pieces) p.mesh.visible = { part: true, missing: inserted, prop: !apart }[p.kind];
    missing.setAttribute("aria-pressed", String(inserted));
    apartButton?.setAttribute("aria-pressed", String(apart));
    aim();
  };
  missing.addEventListener("click", () => {
    inserted = !inserted;
    if (inserted && !apart) for (const p of pieces) if (p.kind === "missing") p.at = still ? 0 : 1; // arrives from outside
    show();
  });
  apartButton?.addEventListener("click", () => { apart = !apart; show(); });
  tools.querySelector(".home")!.addEventListener("click", () => { zoom = 1; apart = false; show(); jump(); });

  view.addEventListener("keydown", (e) => {
    const offset = camera.position.clone().sub(controls.target);
    const turn = { ArrowLeft: -0.18, ArrowRight: 0.18 }[e.key], tilt = { ArrowUp: -0.14, ArrowDown: 0.14 }[e.key];
    if (e.key === "+" || e.key === "=") zoom = Math.min(3, zoom * 1.2);
    else if (e.key === "-") zoom = Math.max(0.6, zoom / 1.2);
    else if (turn !== undefined) offset.applyAxisAngle(new Vector3(0, 1, 0), turn);
    else if (tilt !== undefined) offset.applyAxisAngle(new Vector3().crossVectors(offset, new Vector3(0, 1, 0)).normalize(), -tilt);
    else return;
    e.preventDefault();
    camera.position.copy(controls.target).add(offset);
    aim();
  });

  controls.addEventListener("change", () => { dirty = true; });
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = view;
    renderer.setSize(w, h, false);
    const band = h - tools.offsetTop;
    free = 1 - band / h;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, band / 2, w, h); // also updates the projection
    jump();
  });
  view.append(renderer.domElement);
  for (const p of pieces) if (p.kind === "missing") p.mesh.visible = false;
  resize.observe(view);
  new IntersectionObserver(([e]) => { visible = e!.isIntersecting; dirty = true; }).observe(view);

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible) return;
    const k = still ? 1 : 1 - Math.exp(-dt * 7);
    let moving = false;
    for (const p of pieces) {
      const to = apart ? 1 : 0;
      if (Math.abs(p.at - to) > 0.0005) { p.at += (to - p.at) * k; moving = true; } else p.at = to;
      const down = inserted ? 0 : 1;
      if (Math.abs(p.fall - down) > 0.0005) { p.fall += (down - p.fall) * k; moving = true; } else p.fall = down;
      pose(p, p.at, p.fall);
    }
    const offset = camera.position.clone().sub(controls.target), d = offset.length();
    if (controls.target.distanceTo(goal.target) > span * 0.0005 || Math.abs(d - goal.distance) > span * 0.0005) {
      controls.target.lerp(goal.target, k);
      camera.position.copy(controls.target).add(offset.setLength(d + (goal.distance - d) * k));
      moving = true;
    }
    controls.update();
    if (dirty || moving) renderer.render(scene, camera);
    dirty = moving;
  });
  tools.hidden = false;
}

/** `at`: how far apart. `fall`: how far down. Pieces that are apart hang straight. */
function pose({ mesh, home, loose, away }: Piece, at: number, fall: number) {
  mesh.position.lerpVectors(home.position, loose.position, fall).lerp(away, at);
  mesh.quaternion.slerpQuaternions(home.quaternion, loose.quaternion, fall * (1 - at));
}

function readPieces(model: Object3D, base: string, without: Record<string, number[]>): Piece[] {
  const pieces: Piece[] = [];
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    // GLTFLoader strips ":" from node names but keeps the original here
    const name = String(node.userData["name"] ?? node.parent?.userData["name"] ?? node.name);
    const kind = /^missing/.test(name) ? "missing" : /^prop/.test(name) ? "prop" : "part";
    const source = node.material as MeshStandardMaterial;
    const material = new MeshStandardMaterial({ roughness: 0.66 });
    if (kind === "part") material.color.set(base);
    else {
      material.roughness = source.roughness;
      material.metalness = source.metalness;
      Object.assign(material, { transparent: source.transparent, opacity: source.opacity, depthWrite: !source.transparent });
      if (source.transparent) material.roughness = 0.12; // clear things are glossy
      // the exporter writes screen colours where glTF expects linear ones
      const { r, g, b } = source.color;
      material.color.setRGB(r, g, b, SRGBColorSpace);
    }
    let geometry = node.geometry as BufferGeometry;
    const colour = geometry.getAttribute("color");
    if (colour) {
      const c = new Color(), out = new Float32Array(colour.count * 3);
      for (let i = 0; i < colour.count; i++) c.setRGB(colour.getX(i), colour.getY(i), colour.getZ(i), SRGBColorSpace).toArray(out, i * 3);
      geometry.setAttribute("color", new Float32BufferAttribute(out, 3));
      material.vertexColors = true;
      material.color.set(0xffffff);
      material.metalness = 0;
      material.roughness = 0.9;
    }
    geometry.deleteAttribute("normal");
    geometry = toCreasedNormals(geometry, 0.8);
    node.geometry = geometry;
    node.material = material;
    node.castShadow = node.receiveShadow = !material.transparent; // a clear bottle throws no hard shadow
    const home = { position: node.position.clone(), quaternion: node.quaternion.clone() };
    let loose = home;
    if (without[name]) {
      loose = { position: new Vector3(), quaternion: new Quaternion() };
      new Matrix4().fromArray(without[name]).decompose(loose.position, loose.quaternion, new Vector3());
    }
    pieces.push({ mesh: node, kind, name: name.split("#")[0]!, home, loose, away: node.position.clone(), at: 0, fall: 1 });
  });
  return pieces;
}

const boundsOf = (pieces: Piece[]) => pieces.reduce((b, p) => b.union(new Box3().setFromObject(p.mesh)), new Box3());

/** An exploded view: the largest part stays, everything else leaves it by the shortest way out. Props are hidden then. */
function spread(pieces: Piece[], whole: Box3, wall: boolean) {
  const axes = ["x", "y", "z"] as const;
  const missing = pieces.filter((p) => p.kind === "missing");
  // the missing item may be several meshes, but it is one thing
  const units = [...pieces.filter((p) => p.kind === "part").map((p) => [p]), ...(missing.length ? [missing] : [])]
    .map((group) => ({ group, box: boundsOf(group), move: new Vector3() }));
  const volume = (b: Box3) => { const s = b.getSize(new Vector3()); return s.x * s.y * s.z; };
  const body = units.filter((u) => u.group !== missing).reduce((a, b) => (volume(b.box) > volume(a.box) ? b : a));
  const gap = whole.getSize(new Vector3()).length() * 0.07;

  const others = units.filter((u) => u !== body).map((unit) => {
    const size = unit.box.getSize(new Vector3());
    const [first, second] = [...axes].sort((a, b) => size[b] - size[a]);
    // a rod slides along itself, unless it is so long that it would end up far away
    const rod = size[first!] > 3 * size[second!] && size[first!] < 2 * (body.box.max[first!] - body.box.min[first!]);
    const ways = axes
      .filter((axis) => !rod || axis === first)
      .flatMap((axis) => [
        { axis, sign: 1, travel: body.box.max[axis] - unit.box.min[axis] + gap },
        { axis, sign: -1, travel: unit.box.max[axis] - body.box.min[axis] + gap },
      ]);
    return { unit, ways, name: unit.group[0]!.name };
  }).map(({ unit, ways, name }, _, all) => {
    // copies of one part all leave the same way
    const copies = all.filter((u) => u.name === name);
    const total = (i: number) => copies.reduce((sum, u) => sum + u.ways[i]!.travel, 0);
    return { unit, way: ways[ways.reduce((best, _, i) => (total(i) < total(best) ? i : best), 0)]! };
  }).sort((a, b) => a.way.travel - b.way.travel);

  const placed: { box: Box3; axis: string; sign: number }[] = [];
  for (const { unit, way: { axis, sign, travel } } of others) {
    let far = Math.max(travel, gap);
    // queue behind whatever already left the same way and stands in line with it
    for (const q of placed) if (q.axis === axis && q.sign === sign) {
      const inLine = axes.every((c) => c === axis || Math.min(q.box.max[c], unit.box.max[c]) - Math.max(q.box.min[c], unit.box.min[c])
        > 0.3 * Math.min(q.box.max[c] - q.box.min[c], unit.box.max[c] - unit.box.min[c]));
      if (inLine) far = Math.max(far, gap + (sign > 0 ? q.box.max[axis] - unit.box.min[axis] : unit.box.max[axis] - q.box.min[axis]));
    }
    unit.move[axis] = far * sign;
    placed.push({ box: unit.box.clone().translate(unit.move), axis, sign });
  }

  // nothing goes through the wall or the table
  const up = wall ? "z" : "y";
  const lift = Math.max(0, whole.min[up] - Math.min(...units.map((u) => u.box.min[up] + u.move[up])));
  for (const { group, move } of units) {
    move[up] += lift;
    // a mesh may hang below a transformed parent, so move in the parent's own directions
    for (const { mesh, home, away } of group) {
      const parent = mesh.parent!;
      away.copy(home.position).add(parent.worldToLocal(move.clone().add(parent.getWorldPosition(new Vector3()))));
    }
  }
}
