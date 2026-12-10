import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS3DRenderer, CSS3DObject } from "three/addons/renderers/CSS3DRenderer.js";

const config = window.KASATRIA_CONFIG || {};
const sceneElement = document.getElementById("scene");
const loadingElement = document.getElementById("loading");
const toastElement = document.getElementById("toast");
const loginButton = document.getElementById("loginButton");
const loginLabel = document.getElementById("loginLabel");
const statusDot = document.getElementById("statusDot");
const statusTitle = document.getElementById("statusTitle");
const statusText = document.getElementById("statusText");
const viewSummary = document.getElementById("viewSummary");

let people = [];
let accessToken = null;
let tokenClient = null;
let activeView = "table";
const objects = [];

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 30000);
camera.position.set(0, 0, 3000);

const renderer = new CSS3DRenderer();
renderer.setSize(window.innerWidth, window.innerHeight);
sceneElement.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 600;
controls.maxDistance = 15000;
controls.target.set(0, 0, 0);

function parseMoney(value) {
  if (typeof value === "number") return value;
  return Number(String(value || "").replace(/[^0-9.-]/g, "")) || 0;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') {
      value += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(value);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  row.push(value);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);

  if (!rows.length) return [];
  const headers = rows.shift().map((header) => header.trim());
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, (cells[index] || "").trim()])));
}

function normalizeRows(rows) {
  return rows.map((row) => {
    const normalized = Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key.trim().toLowerCase(), String(value ?? "").trim()])
    );
    return {
      name: normalized.name || "",
      photo: normalized.photo || "",
      age: normalized.age || "",
      country: normalized.country || "",
      interest: normalized.interest || "",
      netWorth: parseMoney(normalized["net worth"] || "")
    };
  }).filter((row) => row.name);
}

async function loadCsv() {
  const response = await fetch(config.csvUrl || "./Data Template.csv");
  if (!response.ok) throw new Error(`Could not load CSV (${response.status})`);
  return normalizeRows(parseCsv(await response.arrayBuffer().then((buffer) => new TextDecoder("windows-1252").decode(buffer))));
}

async function loadSheet() {
  if (!config.googleSheetId) throw new Error("Google Sheet ID is not configured.");
  const range = encodeURIComponent(`${config.sheetName || "Sheet1"}!${config.sheetRange || "A1:F201"}`);
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.googleSheetId)}/values/${range}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error?.message || `Sheet request failed (${response.status})`);
  }
  const data = await response.json();
  const values = data.values || [];
  if (values.length < 2) throw new Error("The Google Sheet contains no data rows.");
  const headers = values.shift();
  return normalizeRows(values.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] || ""]))));
}

function moneyColor(netWorth) {
  if (netWorth < 100000) return "red";
  if (netWorth <= 200000) return "orange";
  return "green";
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

function createTiles() {
  objects.splice(0);
  scene.children.filter((child) => child.isCSS3DObject).forEach((child) => scene.remove(child));

  people.forEach((person, index) => {
    const tile = document.createElement("div");
    tile.className = `person-card ${moneyColor(person.netWorth)}`;
    tile.title = `${person.name} - ${formatMoney(person.netWorth)}`;

    const meta = document.createElement("div");
    meta.className = "meta";
    const country = document.createElement("span");
    country.textContent = person.country;
    const age = document.createElement("span");
    age.textContent = person.age;
    meta.append(country, age);

    const photo = document.createElement("img");
    photo.className = "photo";
    photo.src = person.photo;
    photo.alt = person.name;
    photo.loading = "lazy";
    photo.onerror = () => {
      photo.removeAttribute("src");
      photo.style.background = "linear-gradient(145deg, rgba(255,255,255,.12), rgba(255,255,255,.03))";
    };

    const identity = document.createElement("div");
    identity.className = "identity";
    identity.innerHTML = `
      <p class="name">${escapeHtml(person.name)}</p>
      <div class="interest">${escapeHtml(person.interest)}</div>
      <div class="worth">${formatMoney(person.netWorth)}</div>
    `;

    tile.append(meta, photo, identity);
    const object = new CSS3DObject(tile);
    object.userData.target = new THREE.Vector3();
    object.userData.targetQuaternion = new THREE.Quaternion();
    object.position.set(
      (index % 20 - 9.5) * 165,
      -(Math.floor(index / 20) - 4.5) * 195,
      0
    );
    scene.add(object);
    objects.push(object);
  });
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

function tablePositions() {
  const rows = [
    [1, 18],
    [1, 2, 13, 14, 15, 16, 17, 18],
    [1, 2, 13, 14, 15, 16, 17, 18],
    Array.from({ length: 18 }, (_, index) => index + 1),
    Array.from({ length: 18 }, (_, index) => index + 1),
    [1, 2, ...Array.from({ length: 15 }, (_, index) => index + 4)],
    [1, 2, ...Array.from({ length: 15 }, (_, index) => index + 4)],
    [],
    Array.from({ length: 15 }, (_, index) => index + 4),
    Array.from({ length: 15 }, (_, index) => index + 4)
  ];
  return rows.flatMap((columns, row) => columns.map((column) => new THREE.Vector3(
    (column - 9.5) * 165,
    -(row - 4.5) * 195,
    0
  )));
}

function spherePositions(count) {
  const radius = 1050;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, index) => {
    const y = count === 1 ? 0 : 1 - ((index / (count - 1)) * 2);
    const ringRadius = Math.sqrt(1 - y * y);
    const theta = goldenAngle * index;
    return new THREE.Vector3(
      Math.cos(theta) * ringRadius * radius,
      y * radius,
      Math.sin(theta) * ringRadius * radius
    );
  });
}

function helixPositions(count) {
  const positions = [];
  for (let index = 0; index < count; index += 1) {
    const strand = index % 2;
    const step = Math.floor(index / 2);
    const theta = step * 0.32 + strand * Math.PI;
    positions.push(new THREE.Vector3(
      Math.cos(theta) * 760,
      (step - (Math.ceil(count / 2) - 1) / 2) * 38,
      Math.sin(theta) * 760
    ));
  }
  return positions;
}

function gridPositions(count) {
  const positions = [];
  for (let index = 0; index < count; index += 1) {
    const x = (index % 5) - 2;
    const z = (Math.floor(index / 5) % 4) - 1.5;
    const y = (Math.floor(index / 20) - 4.5);
    positions.push(new THREE.Vector3(x * 260, z * 230, y * 450));
  }
  return positions;
}

function pyramidTargets(count) {
  const edge = 3800;
  const height = edge * Math.sqrt(2 / 3);
  const apex = new THREE.Vector3(0, height * 3 / 4, 0);
  const baseY = -height / 4;
  const base = [
    new THREE.Vector3(0, baseY, -edge / Math.sqrt(3)),
    new THREE.Vector3(-edge / 2, baseY, edge / (2 * Math.sqrt(3))),
    new THREE.Vector3(edge / 2, baseY, edge / (2 * Math.sqrt(3)))
  ];
  const faces = [
    [apex, base[0], base[1]],
    [apex, base[1], base[2]],
    [apex, base[2], base[0]],
    [base[0], base[2], base[1]]
  ];
  const targets = [];

  faces.forEach(([a, b, c], faceIndex) => {
    const faceCount = Math.floor(count / 4) + (faceIndex < count % 4 ? 1 : 0);
    if (faceCount === 0) return;

    const normal = new THREE.Vector3().crossVectors(
      new THREE.Vector3().subVectors(b, a),
      new THREE.Vector3().subVectors(c, a)
    ).normalize();
    const center = new THREE.Vector3().addVectors(a, b).add(c).divideScalar(3);
    if (normal.dot(center) < 0) normal.negate();

    const rows = Math.ceil((Math.sqrt(8 * faceCount + 1) - 1) / 2);
    const points = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column <= row; column += 1) {
        // Centers of triangular subdivisions keep tiles inside the face edges.
        points.push(a.clone().multiplyScalar((rows - row - 2 / 3) / rows)
          .addScaledVector(b, (column + 1 / 3) / rows)
          .addScaledVector(c, (row - column + 1 / 3) / rows));
      }
    }

    const orientation = new THREE.Object3D();
    if (faceIndex === 3) orientation.up.set(0, 0, -1);
    orientation.lookAt(normal);
    for (let index = 0; index < faceCount; index += 1) {
      const pointIndex = Math.floor((index + 0.5) * points.length / faceCount);
      targets.push({ position: points[pointIndex], quaternion: orientation.quaternion.clone() });
    }
  });
  return targets;
}

function transformTo(view) {
  activeView = view;
  sceneElement.classList.toggle("scene-pyramid", view === "pyramid");
  let targets;
  let pyramid;
  if (view === "sphere") targets = spherePositions(objects.length);
  else if (view === "helix") targets = helixPositions(objects.length);
  else if (view === "grid") targets = gridPositions(objects.length);
  else if (view === "pyramid") {
    pyramid = pyramidTargets(objects.length);
    targets = pyramid.map((target) => target.position);
  }
  else targets = tablePositions();

  objects.forEach((object, index) => {
    object.visible = view !== "table" || index < targets.length;
    const target = targets[index] || object.position;
    object.userData.target.copy(target);
    const orientation = new THREE.Object3D();
    if (view === "pyramid") {
      orientation.quaternion.copy(pyramid[index].quaternion);
    } else if (view === "sphere") {
      orientation.position.copy(target);
      orientation.lookAt(target.clone().multiplyScalar(2));
    } else if (view === "helix") {
      orientation.position.copy(target);
      orientation.lookAt(target.x * 2, target.y, target.z * 2);
    }
    object.userData.targetQuaternion.copy(orientation.quaternion);
  });

  const visibleCount = view === "table" ? Math.min(objects.length, targets.length) : objects.length;
  viewSummary.textContent = `Showing ${visibleCount} of ${objects.length} records`;

  if (view === "table") {
    const verticalDistance = 1950 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const horizontalDistance = 2970 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    camera.position.set(0, 0, Math.max(verticalDistance, horizontalDistance) * 1.15);
  } else if (view === "sphere") {
    camera.position.set(0, 0, 3300);
  } else if (view === "helix") {
    camera.position.set(0, 0, 5500);
  } else if (view === "pyramid") {
    const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect);
    const distance = Math.min(14000, 2400 / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov)) * 1.15);
    camera.position.set(1, 0.35, 0.6).normalize().multiplyScalar(distance);
  } else {
    camera.position.set(2200, 1100, 6500);
  }
  controls.target.set(0, 0, 0);
}

function showToast(message) {
  toastElement.textContent = message;
  toastElement.classList.add("visible");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toastElement.classList.remove("visible"), 3500);
}

function setStatus(mode, title, text) {
  statusDot.className = `status-dot ${mode === "live" ? "live" : "demo"}`;
  statusTitle.textContent = title;
  statusText.textContent = text;
}

async function useSheet() {
  if (!config.googleSheetId) {
    showToast("Add your Google Sheet ID and OAuth client ID to config.js.");
    return;
  }
  if (!accessToken) {
    signIn();
    return;
  }

  loadingElement.classList.remove("hidden");
  try {
    people = await loadSheet();
    createTiles();
    transformTo(activeView);
    setStatus("live", "Google Sheet", `${people.length} records loaded`);
    showToast("Google Sheet data loaded.");
  } catch (error) {
    showToast(error.message);
  } finally {
    loadingElement.classList.add("hidden");
  }
}

function initializeGoogle() {
  if (!window.google || !config.googleClientId) return;
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: config.googleClientId,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    callback: async (response) => {
      if (response.error) {
        showToast(response.error_description || "Google sign-in failed.");
        return;
      }
      accessToken = response.access_token;
      loginLabel.textContent = "Connected";
      await useSheet();
    }
  });
}

function signIn() {
  if (!config.googleClientId) {
    showToast("Configure googleClientId in config.js to enable Google sign-in.");
    return;
  }
  if (!tokenClient) initializeGoogle();
  if (tokenClient) tokenClient.requestAccessToken({ prompt: "select_account" });
}

loginButton.addEventListener("click", () => {
  if (accessToken) {
    accessToken = null;
    loginLabel.textContent = "Sign in with Google";
    setStatus("demo", "Demo data", `${people.length} records loaded from CSV`);
  } else {
    signIn();
  }
});

document.querySelectorAll(".view-button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".view-button").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    transformTo(button.dataset.view);
  });
});

function animate() {
  requestAnimationFrame(animate);
  objects.forEach((object) => {
    object.position.lerp(object.userData.target, 0.09);
    object.quaternion.slerp(object.userData.targetQuaternion, 0.09);
  });
  controls.update();
  renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

async function init() {
  try {
    people = await loadCsv();
    createTiles();
    transformTo("table");
    setStatus("demo", "Demo data", `${people.length} records loaded from CSV`);
  } catch (error) {
    people = [];
    showToast(error.message);
  } finally {
    loadingElement.classList.add("hidden");
    animate();
  }
  window.setTimeout(initializeGoogle, 1000);
}

init();
