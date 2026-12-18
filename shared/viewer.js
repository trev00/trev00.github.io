import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

// Direction the camera looks from; distance is derived per model below.
const VIEW_DIR = new THREE.Vector3(0.2, 0.55, 0.85).normalize();

// Mounts an orbitable .glb into `el`. Sizes itself from the container, and only
// renders while the camera is actually moving (see wake/tick below).
// `lock` restricts interaction to rotation, holding the model at a fixed size.
// `zoom` starts the camera that many times closer than the fit-everything
// distance, for a flat, wide model that the fit leaves small in its figure;
// past 1, some orientations can run off the edge.
export function createViewer(el, url, { lock = false, zoom = 1 } = {}) {
  // preserveDrawingBuffer keeps the last frame readable after rendering stops,
  // which is what lets the canvases appear when the page is printed to PDF.
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // outputColorSpace is left at r155's sRGB default — the colour management
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.03;
  controls.enableZoom = !lock;
  controls.enablePan = !lock;
  controls.zoomToCursor = !lock;   // wheel zooms toward the pointer
  // OrbitControls takes every touch on its canvas (touch-action: none). The
  // sidebar model gives the up-and-down ones back: a finger moving up or down
  // over it scrolls the page, and a sideways drag spins it. Body models keep
  // every gesture, since they need the pinch to zoom.
  if (lock) renderer.domElement.style.touchAction = 'pan-y';

  // The x PI carries the scaling three applied internally up to r154, which
  // keeps the base numbers legible. Raised from the original 18 / 2 because
  // r155's colour management reads these colours as sRGB and converts them to
  // linear, which dropped 0x404040 to about a fifth of its old contribution.
  // The key is neutral white. It was 0xFAD6A5 (an apricot, only 65% blue),
  // inherited from main.js, and metalness .94 leaves almost no diffuse to
  // balance it, so the models reflected that tint back as gold.
  scene.add(new THREE.AmbientLight(0x404040, 32 * Math.PI));
  const key = new THREE.DirectionalLight(0xffffff, 4 * Math.PI);
  scene.add(key, key.target);

  let looping = false;

  // Callouts: a .glb node whose extras carry `label` gets its text beside the
  // model and a leader line to the node.
  // Filled in once the model loads; placeLabels() follows the camera.
  const labels = [];
  const ray = new THREE.Raycaster();
  const point = new THREE.Vector3();
  let model = null;

  const toScreen = (world, w, h) => {
    point.copy(world).project(camera);
    return [(point.x + 1) / 2 * w, (1 - point.y) / 2 * h];
  };

  const placeLabels = () => {
    const { clientWidth: w, clientHeight: h } = el;
    for (const label of labels) {
      const [ax, ay] = toScreen(label.at, w, h);
      let [tx, ty] = toScreen(label.to, w, h);
      // Keep the text inside the figure when its end of the line swings out.
      const hw = label.tag.offsetWidth / 2 + 4, hh = label.tag.offsetHeight / 2 + 4;
      tx = Math.min(Math.max(tx, hw), Math.max(hw, w - hw));
      ty = Math.min(Math.max(ty, hh), Math.max(hh, h - hh));
      label.tag.style.transform = `translate(${tx}px, ${ty}px) translate(-50%, -50%)`;
      label.line.setAttribute('x1', ax); label.line.setAttribute('y1', ay);
      label.line.setAttribute('x2', tx); label.line.setAttribute('y2', ty);
      label.dot.setAttribute('cx', ax); label.dot.setAttribute('cy', ay);

      // Fade a callout whose feature is on the far side of the model.
      // See-through parts don't count as cover.
      const reach = camera.position.distanceTo(label.at);
      ray.set(camera.position, point.copy(label.at).sub(camera.position).normalize());
      ray.far = reach - label.slack;
      const hidden = ray.intersectObject(model, true).some((hit) => !hit.object.material.transparent);
      for (const part of [label.tag, label.line, label.dot]) part.classList.toggle('behind', hidden);
    }
  };

  const tick = () => {
    const moving = controls.update();
    key.position.copy(camera.position);
    renderer.render(scene, camera);
    if (labels.length) placeLabels();

    if (!moving) {                      // that was the last frame — go to sleep
      renderer.setAnimationLoop(null);
      looping = false;
    }
  };

  const wake = () => {
    if (looping) return;
    looping = true;
    renderer.setAnimationLoop(tick);
  };

  controls.addEventListener('change', wake);

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = el;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    wake();
  };

  new ResizeObserver(resize).observe(el);
  resize();

  loader.load(url, (glb) => {
    model = glb.scene;
    model.traverse((child) => {
      if (child.isMesh) child.material.metalness = .94;
    });

    // Frame the camera off the model's own size, so no per-model constants.
    // Centre on the bounding sphere: its radius is the same at every
    // orientation, so fitting it means no rotation can clip the model.
    const box = new THREE.Box3().setFromObject(model);
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    model.position.sub(box.getCenter(new THREE.Vector3()));
    scene.add(model);

    // Fit on whichever axis is tighter. 1.0 is an exact fit at every
    // orientation, so 1.05 is 5% of breathing room and nothing clips.
    const vFov = camera.fov * Math.PI / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const dist = 1.05 * radius / Math.sin(Math.min(vFov, hFov) / 2) / zoom;

    camera.position.copy(VIEW_DIR).multiplyScalar(dist);
    camera.near = dist / 100;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    controls.minDistance = dist * 0.4;
    controls.maxDistance = dist * 3;
    controls.update();
    controls.saveState();   // this framing is what the reset button returns to

    if (!lock) {
      const button = document.createElement('button');
      button.className = 'reset';
      button.type = 'button';
      button.textContent = 'Reset View';
      button.addEventListener('click', () => { controls.reset(); wake(); });
      el.appendChild(button);

      // The sidebar model (lock) is too small for callouts, so only here.
      const SVG = 'http://www.w3.org/2000/svg';
      const leaders = document.createElementNS(SVG, 'svg');
      leaders.classList.add('leaders');
      model.updateMatrixWorld(true);
      model.traverse((node) => {
        const { label: text, offset } = node.userData;
        if (!text) return;
        const at = node.getWorldPosition(new THREE.Vector3());
        const to = node.localToWorld(new THREE.Vector3().fromArray(offset ?? [0, 0, 0]));
        const line = leaders.appendChild(document.createElementNS(SVG, 'line'));
        const dot = leaders.appendChild(document.createElementNS(SVG, 'circle'));
        dot.setAttribute('r', 3);
        const tag = document.createElement('div');
        tag.className = 'callout';
        tag.textContent = text;
        // slack: how far in front of the node a surface must be to count as cover
        labels.push({ at, to, line, dot, tag, slack: radius * 0.04 });
      });
      if (labels.length) {
        el.append(leaders, ...labels.map((label) => label.tag));
        const toggle = document.createElement('button');
        toggle.className = 'reset labels-toggle';
        toggle.type = 'button';
        // A figure with class="model labels-off" starts with its labels hidden.
        toggle.textContent = el.classList.contains('labels-off') ? 'Show Labels' : 'Hide Labels';
        toggle.addEventListener('click', () => {
          const off = el.classList.toggle('labels-off');
          toggle.textContent = off ? 'Show Labels' : 'Hide Labels';
        });
        el.appendChild(toggle);
      }
    }

    el.classList.add('loaded');
    wake();
  }, undefined, (error) => {
    console.error(`failed to load ${url}`, error);
    el.classList.add('failed');
  });
}
