'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS_DARK = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - azul pálido
  '#ffb74d', // L - orange
];

const COLORS_LIGHT = [
  null,
  '#00acc1', // I
  '#f9a825', // O
  '#8e24aa', // T
  '#43a047', // S
  '#e53935', // Z
  '#1e88e5', // J
  '#fb8c00', // L
];

let COLORS = COLORS_DARK;
let gridColor = '#22222e';
let highlightColor = 'rgba(255,255,255,0.12)';

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const themeToggle = document.getElementById('theme-toggle');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
  trackCombo(cleared);
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  if (gameOver) return;
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = highlightColor;
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
  showGameOverRecords();
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  if (gameOver || paused) return;
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  if (gameOver) return; // endGame() ocurrió dentro de este frame: no reprogramar
  animId = requestAnimationFrame(loop);
}

function init() {
  resetRecordsState();
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  // Sin partida (pantalla de inicio) o escribiendo el nombre: no hay controles
  if (!current || e.target === recordNameInput) return;
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

function applyTheme(theme, save) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  COLORS = light ? COLORS_LIGHT : COLORS_DARK;
  highlightColor = light ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.12)';
  gridColor = getComputedStyle(document.documentElement).getPropertyValue('--grid').trim() || gridColor;
  themeToggle.textContent = light ? '☀️' : '🌙';
  themeToggle.setAttribute('aria-pressed', String(light));
  themeToggle.setAttribute('aria-label', light ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
  if (save) {
    try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch (e) {}
  }
  // Redibujar (el bucle no corre en pausa / game over)
  if (current && next) { draw(); drawNext(); }
}

themeToggle.addEventListener('click', () => {
  const isLight = document.documentElement.dataset.theme === 'light';
  applyTheme(isLight ? 'dark' : 'light', true);
  themeToggle.blur(); // evita que Space (caída) active el botón
});

// ---- Records ----
const RECORDS_KEY = 'tetrisRecords';
const LAST_NAME_KEY = 'tetrisLastName';
const MAX_RECORDS = 5;
const MAX_NAME_LENGTH = 12;
const DEFAULT_NAME = 'Jugador';

const startScreen = document.getElementById('start-screen');
const startRecords = document.getElementById('start-records');
const playBtn = document.getElementById('play-btn');
const clearRecordsBtn = document.getElementById('clear-records-btn');
const gameOverSection = document.getElementById('gameover-records');
const gameOverRecords = document.getElementById('gameover-table');
const recordMessage = document.getElementById('record-message');
const recordForm = document.getElementById('record-form');
const recordNameInput = document.getElementById('record-name');

let combo = 0;
let pendingRecord = null; // record de la partida al que aún se le puede cambiar el nombre
let recordsCache = emptyRecords(); // respaldo si localStorage no está disponible
let storageWritable = true;
let lastName = DEFAULT_NAME;
let nameGuardUntil = 0; // margen tras el game over para teclas que venían del juego

function emptyRecords() {
  return { scores: [], bestCombo: 0, maxLines: 0 };
}

function toCount(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function cleanName(value) {
  if (typeof value !== 'string') return '';
  return Array.from(value.trim()).slice(0, MAX_NAME_LENGTH).join('').trim();
}

// Descarta cualquier dato corrupto o con formato inesperado
function sanitizeRecords(data) {
  const scores = Array.isArray(data?.scores) ? data.scores : [];
  return {
    scores: scores
      .filter(e => e && toCount(e.score))
      .map(e => ({
        name: cleanName(e.name) || DEFAULT_NAME,
        score: e.score,
        lines: toCount(e.lines),
        level: toCount(e.level) || 1,
        date: typeof e.date === 'string' ? e.date : '',
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RECORDS),
    bestCombo: toCount(data?.bestCombo),
    maxLines: toCount(data?.maxLines),
  };
}

function loadRecords() {
  // Si no se puede escribir, lo guardado está desfasado: manda la copia en memoria
  if (storageWritable) {
    try {
      recordsCache = sanitizeRecords(JSON.parse(localStorage.getItem(RECORDS_KEY)));
    } catch (e) {}
  }
  return recordsCache;
}

function saveRecords(records) {
  recordsCache = records;
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    storageWritable = true;
  } catch (e) {
    storageWritable = false;
  }
}

function loadLastName() {
  if (storageWritable) {
    try { lastName = cleanName(localStorage.getItem(LAST_NAME_KEY)) || lastName; } catch (e) {}
  }
  return lastName;
}

function saveLastName(name) {
  lastName = name;
  try { localStorage.setItem(LAST_NAME_KEY, name); } catch (e) {}
}

// Combo: piezas consecutivas que eliminan líneas
function trackCombo(cleared) {
  combo = cleared ? combo + 1 : 0;
  if (!cleared) return;
  // Se guardan al momento, así no se pierden si la partida se abandona
  const records = loadRecords();
  if (combo > records.bestCombo || lines > records.maxLines) {
    records.bestCombo = Math.max(records.bestCombo, combo);
    records.maxLines = Math.max(records.maxLines, lines);
    saveRecords(records);
  }
}

function createCell(tag, text) {
  const cell = document.createElement(tag);
  cell.textContent = text;
  return cell;
}

function renderRecords(container, highlight) {
  const records = loadRecords();
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const title of ['#', 'Nombre', 'Puntos', 'Líneas', 'Nivel'])
    head.appendChild(createCell('th', title));

  const body = table.createTBody();
  records.scores.forEach((entry, i) => {
    const row = body.insertRow();
    if (i === highlight) row.className = 'record-current';
    for (const text of [i + 1, entry.name, entry.score.toLocaleString(), entry.lines, entry.level])
      row.appendChild(createCell('td', text));
  });
  if (!records.scores.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 5;
    cell.className = 'records-empty';
    cell.textContent = 'Aún no hay records';
  }

  const stats = document.createElement('p');
  stats.className = 'records-stats';
  stats.append(
    createCell('span', `Mejor combo: ${records.bestCombo}`),
    createCell('span', `Líneas máx.: ${records.maxLines}`),
  );
  container.replaceChildren(table, stats);
}

// El record se guarda nada más terminar (con el último nombre usado), así no se
// pierde al reiniciar o cerrar la pestaña; el formulario solo cambia el nombre.
function showGameOverRecords() {
  document.activeElement?.blur(); // que Space no active ningún botón
  const entry = { name: loadLastName(), score, lines, level, date: new Date().toISOString() };
  const records = loadRecords();
  const scores = [...records.scores, entry]
    .sort((a, b) => b.score - a.score) // estable: en empate va delante el más antiguo
    .slice(0, MAX_RECORDS);
  const index = score > 0 ? scores.indexOf(entry) : -1;
  const qualifies = index !== -1;

  pendingRecord = qualifies ? entry : null;
  nameGuardUntil = performance.now() + 500;
  if (qualifies) saveRecords({ ...records, scores });
  recordMessage.textContent = qualifies ? `¡Entras en el top ${MAX_RECORDS}!` : '';
  recordForm.hidden = !qualifies;
  recordNameInput.value = entry.name;
  renderRecords(gameOverRecords, index);
  gameOverSection.hidden = false;

  // Diferido: la tecla que provocó el game over no debe afectar al campo
  if (qualifies) setTimeout(() => {
    if (pendingRecord === entry) recordNameInput.select();
  }, 0);
}

// Aplica el nombre escrito y devuelve la posición del record (-1 si ya no está)
function commitRecordName() {
  if (!pendingRecord) return -1;
  const name = cleanName(recordNameInput.value) || pendingRecord.name;
  const records = loadRecords();
  const index = records.scores.findIndex(
    e => e.date === pendingRecord.date && e.score === pendingRecord.score);
  if (index !== -1) {
    records.scores[index].name = name;
    saveRecords(records);
    saveLastName(name);
  }
  pendingRecord = null;
  return index;
}

// Llamada desde init(): cubre tanto "Jugar" como "Reiniciar"
function resetRecordsState() {
  commitRecordName();
  combo = 0;
  recordNameInput.blur();
  gameOverSection.hidden = true;
  startScreen.classList.add('hidden');
}

recordForm.addEventListener('submit', e => {
  e.preventDefault();
  const index = commitRecordName();
  recordNameInput.blur();
  recordForm.hidden = true;
  recordMessage.textContent = index !== -1 ? 'Record guardado' : '';
  renderRecords(gameOverRecords, index);
});

recordNameInput.addEventListener('keydown', e => {
  // Teclas que venían del juego (recién pulsadas o aún mantenidas): no deben
  // alterar el nombre propuesto. Además, un nombre no empieza por espacio.
  const { selectionStart, selectionEnd, value } = recordNameInput;
  const untouched = selectionStart === 0 && selectionEnd === value.length;
  if (performance.now() < nameGuardUntil ||
      (e.repeat && untouched) ||
      (e.code === 'Space' && selectionStart === 0)) e.preventDefault();
});

playBtn.addEventListener('click', () => {
  playBtn.blur();
  init();
});

clearRecordsBtn.addEventListener('click', () => {
  clearRecordsBtn.blur();
  if (!confirm('¿Borrar todos los records? Esta acción no se puede deshacer.')) return;
  saveRecords(emptyRecords());
  renderRecords(startRecords, -1);
});

let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch (e) {}
applyTheme(savedTheme, false);
renderRecords(startRecords, -1); // la partida empieza al pulsar "Jugar"
