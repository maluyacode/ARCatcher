import { FilesetResolver, FaceDetector } from "./lib/vision_bundle.mjs";

// --- Canvas setup ---
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const video = document.getElementById("camera");
const startOverlay = document.getElementById("start-overlay");
const startButton = document.getElementById("start-button");
const mouseButton = document.getElementById("mouse-button");
const statusEl = document.getElementById("status");

let W = 0, H = 0, u = 1; // u scales the original 1080x1920 design units to this screen
function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
  u = H / 1920;
}
window.addEventListener("resize", resize);
resize();

// --- Gameplay settings (design units: px per frame at 60fps in 1920-high design space) ---
// Adjust BALL_SPEED to make coins fall faster or slower.
// The speed stays constant for the whole game — it never ramps up.
const BALL_SPEED = 25.0;
const BALL_COUNT_LIMIT = 60;

const PLAYER_WIDTH = 300;
const PLAYER_HEIGHT = 340;
const PLAYER_Y_OFFSET = -140;
const COIN_SIZE = 170;
const LOGO_COIN_SIZE = 220;
const FOOTER_HEIGHT = 150;

let playerX = 0, playerY = 0; // canvas px, top-left of target
let score = 0;
let dropCount = 0;
let gameOver = false;
let mouseMode = false;

// --- Assets ---
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`Could not load ${src}`);
      resolve(null);
    };
    img.src = src;
  });
}

const images = {};
const assetsReady = Promise.all([
  loadImage("assets/coin_x1.png").then((i) => (images.coin1 = i)),
  loadImage("assets/coin_x2.png").then((i) => (images.coin2 = i)),
  loadImage("assets/coin_x5.png").then((i) => (images.coin5 = i)),
  loadImage("assets/coin_x10.png").then((i) => (images.coin10 = i)),
  loadImage("assets/legion_ewc_lockup.png").then((i) => (images.lockup = i)),
  loadImage("assets/ewc_emblem.png").then((i) => (images.emblem = i)),
  loadImage("assets/Target.png").then((i) => (images.target = i)),
  document.fonts.load("800 48px Montserrat").catch(() => {}),
]);

const FONT = "Montserrat, Arial, sans-serif";
const LEGION_RED = "#e2231a";

function coinImage(multiplier) {
  return { 1: images.coin1, 2: images.coin2, 5: images.coin5, 10: images.coin10 }[multiplier] || null;
}

function coinSize(multiplier) {
  return (multiplier === 10 ? LOGO_COIN_SIZE : COIN_SIZE) * u;
}

// --- Weighted multiplier pick (same weights as Python) ---
function pickMultiplier() {
  const r = Math.random();
  if (r < 0.5) return 1;
  if (r < 0.8) return 2;
  if (r < 0.95) return 5;
  return 10;
}

// --- Ball ---
class Ball {
  constructor(speed) {
    const margin = 100 * u;
    this.x = margin + Math.random() * (W - 2 * margin);
    this.y = -100 * u;
    this.speed = speed; // design px/frame
    this.multiplier = pickMultiplier();
  }
  update(dt) {
    // speed is defined per 1/60s frame in design units; convert to real time
    this.y += this.speed * 60 * u * dt;
  }
}

let balls = [];

function resetGame() {
  balls = Array.from({ length: 5 }, () => new Ball(BALL_SPEED));
  dropCount = 0;
  score = 0;
  gameOver = false;
}

// --- Face tracking ---
let faceDetector = null;
let lastVideoTime = -1;
const smoothX = [];
const smoothY = [];

async function initFaceDetector() {
  const fileset = await FilesetResolver.forVisionTasks("lib");
  faceDetector = await FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "models/blaze_face_short_range.tflite" },
    runningMode: "VIDEO",
  });
}

async function initCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
    audio: false,
  });
  video.srcObject = stream;
  await new Promise((resolve) => {
    video.onloadedmetadata = () => resolve();
  });
  await video.play();
}

// Video is drawn with "cover" fit; this transform maps video px -> canvas px
function videoTransform() {
  const scale = Math.max(W / video.videoWidth, H / video.videoHeight);
  return {
    scale,
    dx: (W - video.videoWidth * scale) / 2,
    dy: (H - video.videoHeight * scale) / 2,
  };
}

function trackFace() {
  if (!faceDetector || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  const result = faceDetector.detectForVideo(video, performance.now());
  if (!result.detections.length) return;

  // Largest face, like the Python version
  let best = null, bestArea = 0;
  for (const d of result.detections) {
    const b = d.boundingBox;
    if (b.width * b.height > bestArea) {
      bestArea = b.width * b.height;
      best = b;
    }
  }

  const { scale, dx, dy } = videoTransform();
  // Mirror horizontally (video is drawn mirrored)
  const faceCenterX = video.videoWidth - (best.originX + best.width / 2);
  const headTop = best.originY;

  pushSmoothed(faceCenterX * scale + dx, headTop * scale + dy);
}

function pushSmoothed(x, y) {
  smoothX.push(x);
  smoothY.push(y);
  if (smoothX.length > 2) smoothX.shift();
  if (smoothY.length > 2) smoothY.shift();

  const avgX = smoothX.reduce((a, b) => a + b, 0) / smoothX.length;
  const avgY = smoothY.reduce((a, b) => a + b, 0) / smoothY.length;

  const pw = PLAYER_WIDTH * u, ph = PLAYER_HEIGHT * u;
  playerX = Math.max(0, Math.min(avgX - pw / 2, W - pw));
  playerY = Math.max(0, Math.min(avgY - ph - PLAYER_Y_OFFSET * u, H - ph));
}

// --- Input ---
const mouse = { x: 0, y: 0 };
canvas.addEventListener("mousemove", (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  if (mouseMode && !gameOver) pushSmoothed(e.clientX, e.clientY);
});
canvas.addEventListener("touchmove", (e) => {
  if (mouseMode && !gameOver && e.touches.length) {
    pushSmoothed(e.touches[0].clientX, e.touches[0].clientY);
  }
}, { passive: true });

canvas.addEventListener("click", (e) => {
  if (restartButtonRect().contains(e.clientX, e.clientY)) resetGame();
});

window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.key.toLowerCase() === "r") {
    resetGame();
  } else if (e.key.toLowerCase() === "f") {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
});

// --- Restart button (canvas-drawn, like the pygame footer button) ---
function restartButtonRect() {
  const fh = footerHeight();
  const w = 240 * u, h = 80 * u;
  const x = W - w - 20 * u;
  const y = H - fh + (fh - h) / 2;
  return {
    x, y, w, h,
    contains(px, py) {
      return px >= x && px <= x + w && py >= y && py <= y + h;
    },
  };
}

function footerHeight() {
  return Math.max(FOOTER_HEIGHT * u, 60); // keep footer usable on small screens
}

// --- Game logic ---
function updateBalls(dt) {
  const pw = PLAYER_WIDTH * u, ph = PLAYER_HEIGHT * u;
  for (const ball of [...balls]) {
    ball.update(dt);
    let consumed = false;
    if (ball.y > H) {
      consumed = true;
    } else if (
      playerY - 100 * u < ball.y && ball.y < playerY + ph &&
      playerX < ball.x && ball.x < playerX + pw
    ) {
      score += ball.multiplier;
      consumed = true;
    }
    if (consumed) {
      dropCount += 1;
      balls.splice(balls.indexOf(ball), 1);
      if (dropCount < BALL_COUNT_LIMIT) balls.push(new Ball(BALL_SPEED));
      else gameOver = true;
    }
  }
}

// --- Drawing ---
function drawVideo() {
  if (mouseMode || video.readyState < 2) {
    ctx.fillStyle = "#1a1a2a";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const { scale, dx, dy } = videoTransform();
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1); // mirror, like the Python version
  ctx.drawImage(
    video,
    W - dx - video.videoWidth * scale, dy,
    video.videoWidth * scale, video.videoHeight * scale
  );
  ctx.restore();
}

function drawBalls() {
  for (const ball of balls) {
    const size = coinSize(ball.multiplier);
    const img = coinImage(ball.multiplier);
    if (img) {
      ctx.drawImage(img, ball.x - size / 2, ball.y - size / 2, size, size);
    } else {
      ctx.fillStyle = "red";
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 30 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#fff";
    ctx.font = `800 ${Math.round(44 * u)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 8 * u;
    ctx.fillText(`${ball.multiplier}x`, ball.x, ball.y);
    ctx.shadowBlur = 0;
    ctx.textBaseline = "alphabetic";
  }
}

function drawPlayer() {
  const pw = PLAYER_WIDTH * u, ph = PLAYER_HEIGHT * u;
  if (images.target) {
    ctx.drawImage(images.target, playerX, playerY - 60 * u, pw, ph);
  } else {
    ctx.fillStyle = "#0096ff";
    ctx.fillRect(playerX, playerY, pw, 30 * u);
  }
}

function drawFooter() {
  const fh = footerHeight();
  ctx.fillStyle = "#1a1a1e";
  ctx.fillRect(0, H - fh, W, fh);
  // thin Legion-red edge on top of the footer
  ctx.fillStyle = LEGION_RED;
  ctx.fillRect(0, H - fh, W, Math.max(2, 4 * u));

  // Legion x EWC lockup, lower-left (wide, so scale by footer height with a cap)
  if (images.lockup) {
    const lh = Math.min(fh * 0.38, 56 * u);
    const lw = images.lockup.width * (lh / images.lockup.height);
    ctx.drawImage(images.lockup, 20 * u, H - fh / 2 - lh / 2, lw, lh);
  }

  // Score, centered
  ctx.fillStyle = "#fff";
  ctx.font = `800 ${Math.round(48 * u)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(`SCORE: ${score}`, W / 2, H - fh / 2 + 16 * u);

  // Restart button, lower-right
  const btn = restartButtonRect();
  const hover = btn.contains(mouse.x, mouse.y);
  ctx.fillStyle = hover ? "#ff2b20" : LEGION_RED;
  roundRect(btn.x, btn.y, btn.w, btn.h, 8 * u);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `800 ${Math.round(32 * u)}px ${FONT}`;
  ctx.fillText("RESTART", btn.x + btn.w / 2, btn.y + btn.h / 2 + 11 * u);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawGameOver(time) {
  ctx.fillStyle = "rgba(10, 10, 22, 0.82)";
  ctx.fillRect(0, 0, W, H);

  if (images.emblem) {
    const lh = H * 0.28;
    const lw = images.emblem.width * (lh / images.emblem.height);
    const alpha = (100 + 50 * (1 + Math.sin(time / 1000 * 1.5)) / 2) / 255;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(images.emblem, (W - lw) / 2, (H - lh) / 2 - 200 * u, lw, lh);
    ctx.restore();
  }

  ctx.textAlign = "center";
  const cy = H / 2;
  ctx.fillStyle = LEGION_RED;
  ctx.font = `italic 800 ${Math.round(76 * u)}px ${FONT}`;
  ctx.shadowColor = "rgba(226, 35, 26, 0.8)";
  ctx.shadowBlur = 30 * u;
  ctx.fillText("GAME OVER", W / 2, cy);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff";
  ctx.font = `800 ${Math.round(48 * u)}px ${FONT}`;
  ctx.fillText(`FINAL SCORE: ${score}`, W / 2, cy + 70 * u);
  ctx.fillStyle = "#d5d7e0";
  ctx.font = `700 ${Math.round(30 * u)}px ${FONT}`;
  ctx.fillText("Press SPACE or R to Play Again", W / 2, cy + 130 * u);
}

// --- Main loop ---
let lastTime = 0;
function frame(time) {
  const dt = Math.min((time - lastTime) / 1000, 0.1); // clamp big pauses
  lastTime = time;

  if (!gameOver) {
    if (!mouseMode) trackFace();
    updateBalls(dt);
  }

  drawVideo();
  if (!gameOver) {
    drawBalls();
    drawPlayer();
  }
  drawFooter();
  if (gameOver) drawGameOver(time);

  requestAnimationFrame(frame);
}

// --- Startup ---
async function start(useMouse) {
  mouseMode = useMouse;
  startButton.disabled = true;
  mouseButton.disabled = true;

  try {
    statusEl.textContent = "Loading...";
    await assetsReady;

    if (!mouseMode) {
      statusEl.textContent = "Loading face detector...";
      await initFaceDetector();
      statusEl.textContent = "Starting camera...";
      await initCamera();
    }

    startOverlay.classList.add("hidden");
    resetGame();
    lastTime = performance.now();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    statusEl.textContent =
      "Could not start the camera. Check that a webcam is connected and allowed, " +
      "or use “Play with Mouse” instead. (" + (err.message || err) + ")";
    startButton.disabled = false;
    mouseButton.disabled = false;
  }
}

// Debug/test hook: inspect state and step frames manually (e.g. when rAF is throttled)
window.__game = {
  reset: resetGame,
  get state() {
    return {
      score, dropCount, gameOver, ballSpeed: BALL_SPEED, balls: balls.length, playerX, playerY, mouseMode,
      ballList: balls.map((b) => ({ x: Math.round(b.x), y: Math.round(b.y), m: b.multiplier })),
    };
  },
  step(dt = 1 / 60) {
    if (!gameOver) updateBalls(dt);
    drawVideo();
    if (!gameOver) {
      drawBalls();
      drawPlayer();
    }
    drawFooter();
    if (gameOver) drawGameOver(performance.now());
  },
};

startButton.addEventListener("click", () => start(false));
mouseButton.addEventListener("click", () => start(true));

// ?debug=mouse skips the camera entirely
if (new URLSearchParams(location.search).get("debug") === "mouse") {
  start(true);
}
