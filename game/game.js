// Skyline Run — a pseudo-3D flight game. No libraries, no network, canvas 2D only.
// Fly from the runway, thread the golden rings, beat the 150 second clock.
// Controls: ArrowUp/Down pitch, ArrowLeft/Right roll + turn, W/S throttle,
// C camera (cockpit / chase), R restart, P pause.

'use strict';

var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');
var W = 1280;
var H = 720;
var FOCAL = (H / 2) / Math.tan((70 * Math.PI / 180) / 2);

var MAX_SPEED = 320;      // display knots at full throttle
var TIME_LIMIT = 150;     // seconds
var RING_RADIUS = 26;
var RING_POINTS = 100;

// --- fixed course data (no randomness: screenshots are deterministic) ---
var RING_SPOTS = [
  { x: 60, y: 130, z: 520 }, { x: -140, y: 180, z: 980 },
  { x: 220, y: 100, z: 1420 }, { x: -260, y: 220, z: 1900 },
  { x: 80, y: 260, z: 2400 }, { x: -80, y: 150, z: 2900 },
  { x: 300, y: 200, z: 3400 }, { x: 0, y: 120, z: 3900 }
];
var NEXT_RING_SPOTS = [
  { x: 180, y: 160 }, { x: -200, y: 240 }, { x: 40, y: 90 }, { x: -320, y: 180 },
  { x: 260, y: 280 }, { x: 0, y: 140 }, { x: 140, y: 200 }, { x: -120, y: 110 }
];
var CLOUDS = [
  { x: -500, y: 380, z: 400, s: 90 }, { x: 420, y: 420, z: 700, s: 120 },
  { x: -180, y: 340, z: 1050, s: 80 }, { x: 700, y: 400, z: 1300, s: 110 },
  { x: -760, y: 460, z: 1600, s: 130 }, { x: 120, y: 360, z: 1900, s: 85 },
  { x: -350, y: 430, z: 2200, s: 115 }, { x: 560, y: 350, z: 2500, s: 90 },
  { x: -620, y: 390, z: 2800, s: 100 }, { x: 300, y: 440, z: 3100, s: 125 },
  { x: -90, y: 330, z: 3400, s: 75 }, { x: 820, y: 410, z: 3600, s: 105 },
  { x: -480, y: 370, z: 3900, s: 95 }, { x: 60, y: 450, z: 4200, s: 120 }
];
var MOUNTAINS = [
  { x: -1400, z: 2400, h: 420, w: 560 }, { x: -700, z: 2600, h: 520, w: 640 },
  { x: 0, z: 2500, h: 380, w: 520 }, { x: 800, z: 2700, h: 560, w: 700 },
  { x: 1500, z: 2400, h: 440, w: 580 }, { x: -1900, z: 2100, h: 360, w: 480 },
  { x: 1900, z: 2100, h: 400, w: 520 }, { x: 1100, z: 3000, h: 480, w: 620 }
];

// --- state ---
var plane, rings, nextRingSlot, camera, score, ringsHit, timeLeft;
var started, paused, over, keys, msgTimer;

function resetState() {
  plane = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0 };
  rings = RING_SPOTS.map(function (s) { return { x: s.x, y: s.y, z: s.z, r: RING_RADIUS, hit: false }; });
  nextRingSlot = 0;
  camera = 'chase';
  score = 0;
  ringsHit = 0;
  timeLeft = TIME_LIMIT;
  started = false;
  paused = false;
  over = false;
  keys = {};
  msgTimer = 0;
}
resetState();

// --- helpers ---
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function forward() {
  return { x: Math.sin(plane.heading), y: 0, z: Math.cos(plane.heading) };
}
function flashMsg(text) {
  var el = document.getElementById('hud-msg');
  el.textContent = text;
  el.style.opacity = '1';
  msgTimer = 1.4;
}

// --- 3D projection ---
// Camera: position + yaw (heading) + pitch. Returns {x, y, s} screen coords + scale, or null behind camera.
function project(px, py, pz, cam) {
  var dx = px - cam.x;
  var dy = py - cam.y;
  var dz = pz - cam.z;
  // yaw: rotate so camera forward (+z rotated by heading) becomes +z
  var cosY = Math.cos(-cam.yaw);
  var sinY = Math.sin(-cam.yaw);
  var rx = dx * cosY - dz * sinY;
  var rz = dx * sinY + dz * cosY;
  // pitch: rotate around x axis
  var cosP = Math.cos(-cam.pitch);
  var sinP = Math.sin(-cam.pitch);
  var ry = dy * cosP - rz * sinP;
  rz = dy * sinP + rz * cosP;
  if (rz < 2) return null;
  var s = FOCAL / rz;
  return { x: W / 2 + rx * s, y: H / 2 - ry * s, s: s };
}

function cameraFor() {
  var f = forward();
  if (camera === 'cockpit') {
    return {
      x: plane.x + f.x * 1.5, y: plane.y + 1.6, z: plane.z + f.z * 1.5,
      yaw: plane.heading, pitch: plane.pitch, roll: plane.roll
    };
  }
  return {
    x: plane.x - f.x * 16, y: plane.y + 5, z: plane.z - f.z * 16,
    yaw: plane.heading, pitch: plane.pitch * 0.7, roll: plane.roll
  };
}

// --- drawing ---
function drawSky(cam) {
  var g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1d6fb8');
  g.addColorStop(0.55, '#7ec3e8');
  g.addColorStop(0.72, '#cfeefb');
  g.addColorStop(0.73, '#8a9a6a');
  g.addColorStop(1, '#5d7d4a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // sun (screen space)
  ctx.fillStyle = 'rgba(255, 244, 200, 0.95)';
  ctx.beginPath();
  ctx.arc(W - 150, 90, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 244, 200, 0.25)';
  ctx.beginPath();
  ctx.arc(W - 150, 90, 64, 0, Math.PI * 2);
  ctx.fill();
}

function drawMountains(cam) {
  ctx.fillStyle = '#5b7a94';
  for (var i = 0; i < MOUNTAINS.length; i++) {
    var m = MOUNTAINS[i];
    var baseL = project(m.x - m.w / 2, 0, m.z, cam);
    var baseR = project(m.x + m.w / 2, 0, m.z, cam);
    var peak = project(m.x, m.h, m.z, cam);
    if (!baseL || !baseR || !peak) continue;
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(peak.x, peak.y);
    ctx.lineTo(baseR.x, baseR.y);
    ctx.closePath();
    ctx.fill();
    // snow cap
    ctx.fillStyle = '#e8f2f8';
    ctx.beginPath();
    ctx.moveTo(peak.x - 14 * peak.s / 10, peak.y + 26 * peak.s / 10);
    ctx.lineTo(peak.x, peak.y);
    ctx.lineTo(peak.x + 14 * peak.s / 10, peak.y + 26 * peak.s / 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5b7a94';
  }
}

function drawClouds(cam) {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (var i = 0; i < CLOUDS.length; i++) {
    var c = CLOUDS[i];
    var p = project(c.x, c.y, c.z, cam);
    if (!p) continue;
    var r = c.s * p.s / 10;
    if (r < 2) continue;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.38, 0, 0, Math.PI * 2);
    ctx.ellipse(p.x - r * 0.5, p.y + r * 0.08, r * 0.6, r * 0.3, 0, 0, Math.PI * 2);
    ctx.ellipse(p.x + r * 0.5, p.y + r * 0.06, r * 0.65, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGround(cam) {
  // grid lines on y=0, scrolling with the plane
  var z0 = Math.max(0, Math.floor((plane.z - 300) / 100) * 100);
  var z1 = plane.z + 2600;
  var x0 = Math.floor((plane.x - 700) / 100) * 100;
  var x1 = plane.x + 700;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  var x, z, a, b, i;
  for (x = x0; x <= x1; x += 100) {
    ctx.beginPath();
    var pen = false;
    for (z = z0; z <= z1; z += 100) {
      var p = project(x, 0, z, cam);
      if (!p) { pen = false; continue; }
      if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  for (z = z0; z <= z1; z += 100) {
    ctx.beginPath();
    pen = false;
    for (x = x0; x <= x1; x += 100) {
      p = project(x, 0, z, cam);
      if (!p) { pen = false; continue; }
      if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  // runway: strip along z at x=0, z from -40 to 300
  var corners = [
    project(-7, 0.1, -40, cam), project(7, 0.1, -40, cam),
    project(7, 0.1, 300, cam), project(-7, 0.1, 300, cam)
  ];
  if (corners[0] && corners[1] && corners[2] && corners[3]) {
    ctx.fillStyle = '#3a3f45';
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.fill();
    // centerline dashes
    ctx.fillStyle = '#f5f5f5';
    for (z = -20; z <= 280; z += 40) {
      a = project(-0.8, 0.15, z, cam);
      b = project(0.8, 0.15, z + 20, cam);
      if (!a || !b) continue;
      ctx.fillRect(a.x, a.y, Math.max(1, b.x - a.x), Math.max(1, b.y - a.y));
    }
    // threshold bars
    ctx.fillStyle = '#f5f5f5';
    for (i = -1; i <= 1; i++) {
      a = project(i * 4 - 1.2, 0.15, 282, cam);
      b = project(i * 4 + 1.2, 0.15, 296, cam);
      if (!a || !b) continue;
      ctx.fillRect(a.x, a.y, Math.max(1, b.x - a.x), Math.max(1, b.y - a.y));
    }
  }
}

function drawRings(cam) {
  for (var i = 0; i < rings.length; i++) {
    var ring = rings[i];
    var pts = [];
    var ok = true;
    for (var a = 0; a < 24; a++) {
      var ang = (a / 24) * Math.PI * 2;
      var p = project(ring.x + Math.cos(ang) * ring.r, ring.y + Math.sin(ang) * ring.r, ring.z, cam);
      if (!p) { ok = false; break; }
      pts.push(p);
    }
    if (!ok || pts.length < 3) continue;
    var avgS = pts.reduce(function (n, p) { return n + p.s; }, 0) / pts.length;
    ctx.lineWidth = Math.max(2, avgS * 1.6);
    ctx.strokeStyle = ring.hit ? '#37d67a' : '#ffd75e';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
    ctx.closePath();
    ctx.stroke();
    // inner glow ring
    ctx.lineWidth = Math.max(1, avgS * 0.5);
    ctx.strokeStyle = ring.hit ? 'rgba(55, 214, 122, 0.5)' : 'rgba(255, 215, 94, 0.4)';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
    ctx.closePath();
    ctx.stroke();
  }
}

function drawPlaneChase() {
  var cx = W / 2;
  var cy = H * 0.62;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll * 0.9);
  ctx.scale(1.15, 1.15);
  // wings
  ctx.fillStyle = '#274b73';
  ctx.beginPath();
  ctx.moveTo(-95, 6); ctx.lineTo(-18, -6); ctx.lineTo(18, -6); ctx.lineTo(95, 6);
  ctx.lineTo(88, 16); ctx.lineTo(0, 10); ctx.lineTo(-88, 16);
  ctx.closePath(); ctx.fill();
  // tail
  ctx.fillStyle = '#1d3a5c';
  ctx.beginPath();
  ctx.moveTo(-26, 52); ctx.lineTo(-8, 34); ctx.lineTo(8, 34); ctx.lineTo(26, 52);
  ctx.lineTo(20, 58); ctx.lineTo(-20, 58);
  ctx.closePath(); ctx.fill();
  // fuselage
  ctx.fillStyle = '#c8d6e2';
  ctx.beginPath();
  ctx.ellipse(0, 0, 12, 62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd75e';
  ctx.fillRect(-12, -8, 24, 7);
  // cockpit window
  ctx.fillStyle = '#16324a';
  ctx.beginPath();
  ctx.ellipse(0, -34, 8, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCockpitFrame() {
  // dashboard
  ctx.fillStyle = '#101c28';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H * 0.78);
  ctx.lineTo(W * 0.32, H * 0.7);
  ctx.lineTo(W * 0.68, H * 0.7);
  ctx.lineTo(W, H * 0.78);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#2c4a63';
  ctx.lineWidth = 2;
  ctx.stroke();
  // instrument dials
  var dials = [
    { x: W * 0.42, y: H * 0.85, label: 'ALT', get: function () { return Math.round(plane.y * 10); } },
    { x: W * 0.5, y: H * 0.85, label: 'SPD', get: function () { return Math.round(plane.speed); } },
    { x: W * 0.58, y: H * 0.85, label: 'HDG', get: function () { return headingDeg(); } }
  ];
  ctx.font = 'bold 15px Arial';
  ctx.textAlign = 'center';
  for (var i = 0; i < dials.length; i++) {
    var d = dials[i];
    ctx.fillStyle = '#0a141f';
    ctx.beginPath(); ctx.arc(d.x, d.y, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8fd8ff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#8fd8ff';
    ctx.fillText(d.label, d.x, d.y - 34);
    ctx.fillStyle = '#eaf6ff';
    ctx.fillText(String(d.get()), d.x, d.y + 5);
  }
  // canopy struts
  ctx.strokeStyle = '#101c28';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W * 0.22, H * 0.3);
  ctx.moveTo(W, 0); ctx.lineTo(W * 0.78, H * 0.3);
  ctx.stroke();
  // nose tip
  ctx.fillStyle = '#c8d6e2';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 10, H * 0.72);
  ctx.lineTo(W / 2, H * 0.66);
  ctx.lineTo(W / 2 + 10, H * 0.72);
  ctx.closePath();
  ctx.fill();
}

function headingDeg() {
  var d = Math.round(plane.heading * 180 / Math.PI) % 360;
  return (d + 360) % 360;
}

function draw(dt) {
  var cam = cameraFor();
  ctx.save();
  // bank the whole world view with the roll
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-plane.roll * 0.35);
  ctx.translate(-W / 2, -H / 2);
  drawSky(cam);
  drawMountains(cam);
  drawClouds(cam);
  drawGround(cam);
  drawRings(cam);
  ctx.restore();
  if (camera === 'chase') drawPlaneChase();
  else drawCockpitFrame();
  updateHud();
}

function updateHud() {
  document.getElementById('hud-alt').textContent = Math.round(plane.y * 10);
  document.getElementById('hud-spd').textContent = Math.round(plane.speed);
  document.getElementById('hud-hdg').textContent = String(headingDeg()).padStart(3, '0');
  document.getElementById('hud-score').textContent = score;
  document.getElementById('hud-rings').textContent = ringsHit + '/' + rings.length;
  document.getElementById('hud-time').textContent = Math.max(0, Math.ceil(timeLeft));
  document.getElementById('hud-view').textContent = camera === 'chase' ? 'CHASE VIEW' : 'COCKPIT VIEW';
  if (msgTimer > 0) {
    msgTimer -= 1 / 60;
    if (msgTimer <= 0) document.getElementById('hud-msg').style.opacity = '0';
  }
}

// --- update ---
function update(dt) {
  if (!started || paused || over) return;
  timeLeft -= dt;
  if (timeLeft <= 0) {
    timeLeft = 0;
    endGame('TIME UP');
    return;
  }
  // throttle
  if (keys['w'] || keys['W']) plane.throttle = clamp(plane.throttle + dt * 0.5, 0, 1);
  if (keys['s'] || keys['S']) plane.throttle = clamp(plane.throttle - dt * 0.5, 0, 1);
  // pitch / roll
  var pitchIn = 0;
  if (keys['ArrowUp']) pitchIn += 1;
  if (keys['ArrowDown']) pitchIn -= 1;
  var rollIn = 0;
  if (keys['ArrowLeft']) rollIn -= 1;
  if (keys['ArrowRight']) rollIn += 1;
  plane.pitch = clamp(plane.pitch + pitchIn * dt * 0.45, -0.6, 0.6);
  plane.roll = clamp(plane.roll + rollIn * dt * 0.9, -1.1, 1.1);
  if (pitchIn === 0) plane.pitch = lerp(plane.pitch, 0, dt * 1.2);
  if (rollIn === 0) plane.roll = lerp(plane.roll, 0, dt * 1.5);
  // speed chases throttle
  var target = plane.throttle * MAX_SPEED;
  plane.speed += clamp(target - plane.speed, -60 * dt, 45 * dt);
  // turn with bank
  plane.heading += plane.roll * 0.55 * dt * (0.4 + plane.speed / MAX_SPEED);
  // climb / descend: need airspeed to leave the ground
  var airborne = plane.y > 0.5 || plane.speed >= 90;
  if (airborne) {
    plane.y += Math.sin(plane.pitch) * plane.speed * dt * 0.55;
    if (plane.y < 0) plane.y = 0;
  }
  var f = forward();
  plane.x += f.x * plane.speed * dt * 0.9;
  plane.z += f.z * plane.speed * dt * 0.9;
  // rings
  for (var i = 0; i < rings.length; i++) {
    var r = rings[i];
    if (r.hit) continue;
    var dx = plane.x - r.x;
    var dy = plane.y - r.y;
    var dz = plane.z - r.z;
    var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < r.r) {
      r.hit = true;
      ringsHit++;
      score += RING_POINTS;
      flashMsg('RING +100');
      // spawn a replacement ring further down the course
      var spot = NEXT_RING_SPOTS[nextRingSlot % NEXT_RING_SPOTS.length];
      nextRingSlot++;
      var farZ = 0;
      for (var j = 0; j < rings.length; j++) farZ = Math.max(farZ, rings[j].z);
      rings.push({ x: spot.x, y: spot.y, z: farZ + 480, r: RING_RADIUS, hit: false });
      if (ringsHit >= 8) flashMsg('ALL 8 RINGS!');
    }
  }
}

function endGame(title) {
  over = true;
  document.getElementById('go-title').textContent = title;
  document.getElementById('go-score').textContent = 'Score: ' + score;
  document.getElementById('go-rings').textContent = 'Rings: ' + ringsHit + ' / 8';
  document.getElementById('gameover').classList.remove('hidden');
}

function startGame() {
  resetState();
  started = true;
  document.getElementById('overlay').classList.add('hidden');
  document.getElementById('gameover').classList.add('hidden');
  flashMsg('TAKE OFF! (W = throttle)');
}

// --- input ---
window.addEventListener('keydown', function (e) {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(e.key) >= 0) e.preventDefault();
  keys[e.key] = true;
  if (!started && (e.key === 'Enter' || e.key === ' ')) { startGame(); return; }
  if (e.key === 'c' || e.key === 'C') {
    camera = camera === 'chase' ? 'cockpit' : 'chase';
    flashMsg(camera === 'chase' ? 'CHASE VIEW' : 'COCKPIT VIEW');
  }
  if (e.key === 'r' || e.key === 'R') startGame();
  if (e.key === 'p' || e.key === 'P') {
    paused = !paused;
    flashMsg(paused ? 'PAUSED' : 'FLYING');
  }
});
window.addEventListener('keyup', function (e) { keys[e.key] = false; });
document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('again-btn').addEventListener('click', startGame);
canvas.addEventListener('click', function () { if (!started) startGame(); });

// --- screenshot scenes (?shot=chase|cockpit|ring|runway): one fixed frame, no overlay ---
function applyShotMode() {
  var q = new URLSearchParams(window.location.search);
  var shot = q.get('shot');
  if (!shot) return false;
  document.getElementById('overlay').classList.add('hidden');
  document.getElementById('gameover').classList.add('hidden');
  started = true;
  if (shot === 'cockpit') {
    camera = 'cockpit';
    plane.x = 0; plane.y = 140; plane.z = 900; plane.speed = 200; plane.throttle = 0.65;
  } else if (shot === 'ring') {
    camera = 'chase';
    plane.x = 30; plane.y = 125; plane.z = 380; plane.speed = 210; plane.throttle = 0.68;
    plane.heading = 0.06;
  } else if (shot === 'runway') {
    camera = 'chase';
    plane.x = 0; plane.y = 0; plane.z = -60; plane.speed = 60; plane.throttle = 0.85;
  } else { // chase
    camera = 'chase';
    plane.x = 0; plane.y = 140; plane.z = 900; plane.speed = 200; plane.throttle = 0.65;
  }
  draw(0);
  return true;
}

// --- main loop ---
var last = performance.now();
function frame(now) {
  var dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw(dt);
  requestAnimationFrame(frame);
}

if (!applyShotMode()) {
  draw(0);
  requestAnimationFrame(frame);
}
