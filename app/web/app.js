import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { STLLoader } from "./vendor/STLLoader.js";

const $ = s => document.querySelector(s);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const fmt = (x, d = 1) => Number(x).toLocaleString("fr-FR", { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ago = iso => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};
const fileUrl = (name, ext, rec) => `files/${name}.${ext}?t=${encodeURIComponent(rec?.time || "")}`;

let STATE = null;
const loader = new STLLoader();

async function load() {
  STATE = await (await fetch("api/state")).json();
  const p = STATE.printer;
  $("#printer").textContent = `${p.name} · ${p.build_volume.join(" × ")} mm · buse ${p.nozzle}`;
  route();
}

/* ---------- 3D ---------- */

function partMesh(geom) {
  geom.rotateX(-Math.PI / 2); // CAD is Z-up, three.js is Y-up
  geom.computeBoundingBox();
  const b = geom.boundingBox;
  geom.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); // centred on the bed
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: css("--filament"), roughness: 0.55, metalness: 0.05 }));
}

function scene(bed) {
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(150, 300, 200);
  sc.add(sun);
  if (bed) {
    const grid = new THREE.GridHelper(bed, bed / 16, css("--edge") || 0x888888, css("--grid") || 0x444444);
    sc.add(grid);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(bed, bed),
      new THREE.MeshBasicMaterial({ color: css("--wash") ? css("--surface-1") : 0x222222, transparent: true, opacity: 0.6 }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = -0.05;
    sc.add(plate);
  }
  return sc;
}

function frame(camera, mesh, controls) {
  const box = new THREE.Box3().setFromObject(mesh);
  const size = box.getSize(new THREE.Vector3()).length() || 50;
  const c = box.getCenter(new THREE.Vector3());
  camera.position.set(c.x + size * 0.9, c.y + size * 0.8, c.z + size * 1.1);
  camera.near = size / 100; camera.far = size * 100; camera.updateProjectionMatrix();
  camera.lookAt(c);
  if (controls) { controls.target.copy(c); controls.update(); }
}

// One offscreen renderer makes every card thumbnail.
let thumbR = null;
const thumbCache = new Map();
async function thumbnail(name, rec) {
  const key = name + rec.time;
  if (thumbCache.has(key)) return thumbCache.get(key);
  thumbR ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  thumbR.setSize(400, 300, false);
  const geom = await loader.loadAsync(fileUrl(name, "stl", rec));
  const sc = scene(0), cam = new THREE.PerspectiveCamera(35, 4 / 3), mesh = partMesh(geom);
  sc.add(mesh); frame(cam, mesh);
  thumbR.render(sc, cam);
  const url = thumbR.domElement.toDataURL("image/png");
  geom.dispose();
  thumbCache.set(key, url);
  return url;
}

// The workshop viewer: created once, reused between parts.
const V = {};
function viewer() {
  if (V.r) return V;
  const el = $("#viewer");
  V.r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  V.r.setPixelRatio(Math.min(devicePixelRatio, 2));
  el.append(V.r.domElement);
  V.cam = new THREE.PerspectiveCamera(35, 1);
  V.ctl = new OrbitControls(V.cam, V.r.domElement);
  V.ctl.enableDamping = true;
  V.sc = scene(STATE.printer.build_volume[0]);
  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    V.r.setSize(w, h); V.cam.aspect = w / h; V.cam.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(el);
  resize();
  const tick = () => { V.ctl.update(); V.r.render(V.sc, V.cam); requestAnimationFrame(tick); };
  tick();
  return V;
}

async function show(name, rec) {
  const v = viewer();
  $("#viewer-msg").textContent = rec ? "Chargement…" : "Pas encore générée : règle les paramètres puis « Générer ».";
  if (v.mesh) { v.sc.remove(v.mesh); v.mesh.geometry.dispose(); v.mesh = null; }
  if (!rec) return;
  v.mesh = partMesh(await loader.loadAsync(fileUrl(name, "stl", rec)));
  v.sc.add(v.mesh);
  frame(v.cam, v.mesh, v.ctl);
  $("#viewer-msg").textContent = "Glisser pour tourner · pincer pour zoomer";
}

/* ---------- dashboard ---------- */

function renderHome() {
  const { parts, history, printer } = STATE;
  const built = parts.filter(p => p.last_build);
  const last = history[0];
  const pla = built.reduce((s, p) => s + p.last_build.grams_max.PLA, 0);
  const cl = printer.clearance;
  $("#tiles").innerHTML = `
    <div class="tile"><div class="label">Pièces</div><div class="value">${parts.length}</div>
      <div class="sub">${built.length} générée${built.length > 1 ? "s" : ""}</div></div>
    <div class="tile"><div class="label">Dernier build</div><div class="value">${last ? esc(ago(last.time)) : "—"}</div>
      <div class="sub">${last ? esc(last.name) + " · " + fmt(last.seconds) + " s" : "aucun"}</div></div>
    <div class="tile"><div class="label">Filament (toutes pièces)</div><div class="value">${fmt(pla, 0)} g</div>
      <div class="sub">PLA, plein à 100 % : un maximum</div></div>
    <div class="tile"><div class="label">Volume d'impression</div><div class="value">${printer.build_volume[0]}³</div>
      <div class="sub">mm · couche ${printer.layer} · paroi min ${fmt(printer.min_wall)}</div></div>
    <div class="tile"><div class="label">Jeux d'ajustement <span class="badge">à calibrer</span></div>
      <div class="clear"><span><b>${cl.press}</b>serré</span><span><b>${cl.snug}</b>ajusté</span><span><b>${cl.slide}</b>glissant</span></div>
      <div class="sub">mm au rayon · imprimer tolerance_test</div></div>`;

  $("#cards").innerHTML = parts.map(p => {
    const b = p.last_build;
    const meta = p.error ? `<span style="color:var(--critical-text)">erreur dans le fichier</span>`
      : b ? `${b.size_mm.map(x => fmt(x, 0)).join(" × ")} mm · ≤ ${fmt(b.grams_max.PLA, 0)} g` : "pas encore générée";
    return `<a class="card" href="#/part/${encodeURIComponent(p.name)}">
      <div class="thumb" data-name="${esc(p.name)}">${b ? "" : "—"}</div>
      <div class="body"><b>${esc(p.title)}</b><small>${esc(p.name)} · ${meta}</small></div></a>`;
  }).join("") || `<p class="muted">Aucune pièce dans parts/.</p>`;
  for (const p of built) {
    thumbnail(p.name, p.last_build).then(url => {
      const t = document.querySelector(`.thumb[data-name="${CSS.escape(p.name)}"]`);
      if (t) t.innerHTML = `<img alt="" src="${url}">`;
    }).catch(() => {});
  }

  $("#history tbody").innerHTML = history.map(h => `<tr>
    <td title="${esc(h.time)}">${esc(ago(h.time))}</td>
    <td><a href="#/part/${encodeURIComponent(h.name)}">${esc(h.name)}</a></td>
    <td>${h.size_mm.map(x => fmt(x)).join(" × ")}</td>
    <td class="num">${fmt(h.volume_cm3)} cm³</td>
    <td class="num">${fmt(h.grams_max.PLA)} g</td>
    <td class="num">${fmt(h.seconds)} s</td></tr>`).join("")
    || `<tr><td colspan="6" class="empty">Aucun build pour l'instant.</td></tr>`;
}

/* ---------- workshop ---------- */

const show_val = v => Array.isArray(v) ? v.join(", ") : String(v);

function renderPart(name) {
  const p = STATE.parts.find(x => x.name === name);
  if (!p) { location.hash = ""; return; }
  $("#p-title").textContent = p.title;
  $("#p-doc").textContent = p.doc;
  const cur = p.last_build?.params || {};
  $("#params").innerHTML = Object.entries(p.params).map(([k, d]) => {
    const list = Array.isArray(d);
    const v = cur[k] ?? d;
    return `<label>${esc(k)}${list ? " (liste)" : ""}
      <input name="${esc(k)}" value="${esc(show_val(v))}" data-default="${esc(show_val(d))}"
        ${list ? 'data-list="1"' : 'inputmode="decimal"'}></label>`;
  }).join("") + `<div class="row"><button type="button" class="ghost" id="reset">Défauts</button>
      <button type="submit" id="go">Générer</button></div>`;
  $("#reset").onclick = () => $("#params").querySelectorAll("input").forEach(i => i.value = i.dataset.default);
  $("#params").onsubmit = async e => {
    e.preventDefault();
    const params = {};
    for (const i of $("#params").querySelectorAll("input")) {
      const raw = i.value.trim().replace(/(\d),(\d)/g, i.dataset.list ? "$1,$2" : "$1.$2"); // accept 7,5
      params[i.name] = i.dataset.list ? `(${raw},)` : raw;
    }
    const go = $("#go");
    go.disabled = true; go.textContent = "Génération…";
    $("#p-error").hidden = true;
    try {
      const r = await fetch("api/build", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, params }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.statusText);
      await load();  // refresh state, then this view
    } catch (err) {
      $("#p-error").textContent = err.message;
      $("#p-error").hidden = false;
    } finally {
      go.disabled = false; go.textContent = "Générer";
    }
  };
  renderStats(p);
  show(name, p.last_build).catch(err => { $("#viewer-msg").textContent = "Aperçu impossible : " + err.message; });
}

function renderStats(p) {
  const b = p.last_build;
  const vol = STATE.printer.build_volume;
  if (!b) { $("#p-stats").innerHTML = ""; $("#p-fit").innerHTML = ""; $("#p-dl").innerHTML = ""; return; }
  $("#p-stats").innerHTML = `
    <dt>Dimensions</dt><dd>${b.size_mm.map(x => fmt(x)).join(" × ")} mm</dd>
    <dt>Volume</dt><dd>${fmt(b.volume_cm3, 2)} cm³</dd>
    ${Object.entries(b.grams_max).map(([m, g]) => `<dt>${m} (plein)</dt><dd>≤ ${fmt(g)} g</dd>`).join("")}
    <dt>Généré</dt><dd>${esc(ago(b.time))} · ${fmt(b.seconds)} s</dd>`;
  $("#p-fit").innerHTML = `<div class="muted">Place sur le plateau de l'A1</div>` + ["X", "Y", "Z"].map((a, i) => {
    const pct = Math.min(100, b.size_mm[i] / vol[i] * 100);
    return `<div class="bar"><span>${a}</span><span class="track"><i style="width:${pct}%"></i></span><span>${fmt(pct, 0)} %</span></div>`;
  }).join("");
  $("#p-dl").innerHTML = `<a href="${fileUrl(p.name, "3mf", b)}" download>3MF</a><a href="${fileUrl(p.name, "stl", b)}" download>STL</a>`;
}

/* ---------- routing ---------- */

function route() {
  const m = location.hash.match(/^#\/part\/(.+)$/);
  $("#home").hidden = !!m;
  $("#part").hidden = !m;
  if (m) renderPart(decodeURIComponent(m[1])); else renderHome();
  scrollTo(0, 0);
}
addEventListener("hashchange", () => STATE && route());

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
load().catch(e => { document.querySelector("main").innerHTML = `<p class="error">Serveur injoignable : ${esc(e.message)}</p>`; });
