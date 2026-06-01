// AR-IA
// Módulo principal
// Sistema híbrido: detección YOLO primaria + fallback QR cuando confianza < 70%

import './styles.css'
import { CameraModule }     from './modules/camera.js'
import { FPSMonitor }       from './modules/fps.js'
import { DatabaseModule }   from './modules/database.js'
import { initialComponents, initialProcedures } from './modules/database-seed.js'
import { DetectorModule }   from './modules/detector.js'
import { QRFallbackModule } from './modules/qr-fallback.js'
import './modules/perfMonitor.js'  // side-effect: registra panel ?perf
import { RendererModule }   from './modules/renderer.js'


console.log('AR-IA System iniciado')

const camera     = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database   = new DatabaseModule()
const detector   = new DetectorModule()
const qrFallback = new QRFallbackModule()
const renderer   = new RendererModule()

let dbComponents   = []
let lastDetections = []   // últimas detecciones activas (YOLO o QR)
let videoElement   = null

// ── Estado del sistema ────────────────────────────────────────────────────────
const DetectionMode = { SEARCHING: 'searching', AI: 'ai', QR: 'qr' }
let currentMode     = DetectionMode.SEARCHING
let lockedDetection = null

// ── Modo QR forzado ───────────────────────────────────────────────────────────
// Cuando está activo, YOLO se ignora y los QR detectados muestran marcadores
// visuales. El usuario toca el marcador que quiere leer
let forceQRMode = false

// ── Base de datos ─────────────────────────────────────────────────────────────
async function seedDatabase() {
  const existing = await database.getAllComponents()
  if (existing.length === 0) {
    for (const c of initialComponents) await database.addComponent(c)
    for (const p of initialProcedures)  await database.addProcedure(p)
    console.log(`BD poblada: ${initialComponents.length} componentes`)
  } else {
    console.log(`BD: ${existing.length} componentes cargados`)
  }
}

// ── Normalización ─────────────────────────────────────────────────────────────
function normalizeId(str) {
  return (str || '').toLowerCase().replace(/-/g, '_')
}

function findComponentData(label) {
  const n = normalizeId(label)
  return dbComponents.find(c => normalizeId(c.yoloClass) === n)
}

// ── Capturar frame ────────────────────────────────────────────────────────────
function captureVideoFrame() {
  if (!videoElement) return null
  const c = document.createElement('canvas')
  c.width  = videoElement.videoWidth
  c.height = videoElement.videoHeight
  c.getContext('2d').drawImage(videoElement, 0, 0)
  return c.toDataURL('image/jpeg', 0.85)
}

// ── Toggle modo QR forzado ────────────────────────────────────────────────────
function toggleQRMode() {
  forceQRMode = !forceQRMode
  const btn  = document.getElementById('qr-btn')
  const info = document.getElementById('detection-info')
  btn.classList.toggle('active', forceQRMode)

  if (forceQRMode) {
    renderer.clear()
      lastDetections   = []
    currentMode      = DetectionMode.QR
    info.textContent = 'Modo QR — apunta al código...'
    console.log('AR-IA: modo QR forzado ON')
  } else {
    currentMode      = DetectionMode.SEARCHING
    info.textContent = 'Buscando componentes...'
    renderer.clear()
      console.log('AR-IA: modo QR forzado OFF')
  }
}

// ── Renderizar procedimientos ─────────────────────────────────────────────────
function renderProcedures(procedures) {
  if (!procedures || procedures.length === 0)
    return '<p class="no-proc">Sin procedimientos registrados</p>'

  return procedures.map(proc => {
    const riskClass = `risk-${proc.riskLevel || 'verde'}`
    const steps     = (proc.steps || []).map((s, i) => `<li>${i + 1}. ${s}</li>`).join('')
    const tools     = proc.tools?.length
      ? `<div class="proc-tools">🔧 ${proc.tools.join(' · ')}</div>` : ''
    const time      = proc.estimatedTime
      ? `<span class="proc-time">⏱ ${proc.estimatedTime} min</span>` : ''
    return `
      <div class="proc-block">
        <div class="proc-header">
          <span class="${riskClass}">● ${proc.operationType || 'Procedimiento'}</span>
          ${time}
        </div>
        <ol class="proc-steps">${steps}</ol>
        ${tools}
      </div>`
  }).join('')
}

// ── Panel de información ──────────────────────────────────────────────────────
function showInfoPanel(detection, componentData, procedures, frameDataUrl) {
  const panel  = document.getElementById('info-panel')
  const card   = document.getElementById('info-panel-card')

  // Miniatura del frame congelado
  let thumb = document.getElementById('info-panel-thumb')
  if (!thumb) {
    thumb    = document.createElement('img')
    thumb.id  = 'info-panel-thumb'
    thumb.alt = 'Frame congelado'
    card.insertBefore(thumb, card.firstChild)
  }
  thumb.src          = frameDataUrl || ''
  thumb.style.display = frameDataUrl ? 'block' : 'none'

  document.getElementById('info-panel-title').textContent
    = componentData ? componentData.name : detection.label
  document.getElementById('info-panel-confidence').textContent
    = `Confianza: ${detection.confidence}%`

  const location   = document.getElementById('info-panel-location')
  const specs      = document.getElementById('info-panel-specs')
  const note       = document.getElementById('info-panel-note')
  const nodata     = document.getElementById('info-panel-nodata')
  const procsEl    = document.getElementById('info-panel-procedures')

  if (componentData) {
    nodata.style.display = 'none'
    location.textContent = componentData.location ? '📍 ' + componentData.location : ''

    specs.innerHTML = Object.entries(componentData.specifications || {})
      .filter(([k]) => k !== 'notes')
      .map(([k, v]) => `
        <div class="spec-item">
          <div class="spec-key">${k}</div>
          <div class="spec-val">${v}</div>
        </div>`).join('')

    const notesVal = componentData.specifications?.notes
    note.textContent   = notesVal ? '⚠ ' + notesVal : ''
    note.style.display = notesVal ? 'block' : 'none'

    procsEl.innerHTML     = `<div class="proc-section-title">Procedimientos de mantenimiento</div>
      ${renderProcedures(procedures)}`
    procsEl.style.display = 'block'
  } else {
    location.textContent    = ''
    specs.innerHTML         = ''
    note.style.display      = 'none'
    procsEl.innerHTML       = ''
    procsEl.style.display   = 'none'
    nodata.style.display    = 'block'
  }

  panel.classList.add('visible')
}

function hideInfoPanel() {
  document.getElementById('info-panel').classList.remove('visible')
}

// ── Callback YOLO ─────────────────────────────────────────────────────────────
function onDetectionResult(detections, source = DetectionMode.AI) {
  if (lockedDetection) return

  const info = document.getElementById('detection-info')

  if (detections.length === 0) {
    if (!forceQRMode && currentMode !== DetectionMode.SEARCHING) {
      currentMode      = DetectionMode.SEARCHING
      info.textContent = '🔍 Buscando componentes...'
      lastDetections   = []
      renderer.clear()
        }
    return
  }

  lastDetections = detections
  const best = detections.reduce((a, b) => a.confidence > b.confidence ? a : b)

  if (source === DetectionMode.QR) {
    currentMode      = DetectionMode.QR
    // En modo QR forzado mostrar cuántos QR se ven
    if (forceQRMode) {
      info.textContent = detections.length > 1
        ? `📷 ${detections.length} QR detectados — toca el que quieras`
        : `📷 QR detectado — toca para leer`
    } else {
      info.textContent = `📷 QR · ${best.label} — ${best.confidence}%`
    }
    // Marcadores visuales en vez de bbox completo
    renderer.renderQRMarkers(detections)
  } else {
    currentMode      = DetectionMode.AI
    info.textContent = `✅ ${best.label} — ${best.confidence}%`
    renderer.render(detections)
    }
}

// ── Tap: seleccionar componente ───────────────────────────────────────────────
async function onTap(event) {
  if (lockedDetection) return

  const touch = event.changedTouches ? event.changedTouches[0] : event
  const tapX  = touch.clientX
  const tapY  = touch.clientY

  const smoothed = renderer.getSmoothedScreenBoxes()

  // En modo QR forzado el renderer dibuja marcadores pero no actualiza
  // smoothedBoxes (eso es solo para YOLO). Buscar en lastDetections directamente.
  let hitLabel = null

  if (forceQRMode && lastDetections.length > 0) {
    // Calcular posición en pantalla de cada marcador QR y ver si el tap cae dentro
    const { sx, sy, offX, offY } = renderer._getScale()
    for (const det of lastDetections) {
      const [rx, ry, rw, rh] = det.bbox
      const x = rx * sx + offX
      const y = ry * sy + offY
      const w = rw * sx
      const h = rh * sy
      if (tapX >= x && tapX <= x + w && tapY >= y && tapY <= y + h) {
        hitLabel = det.label
        break
      }
    }
  } else if (smoothed && smoothed.size > 0) {
    for (const [label, box] of smoothed) {
      const { x, y, w, h } = box
      if (tapX >= x && tapX <= x + w && tapY >= y && tapY <= y + h) {
        hitLabel = label
        break
      }
    }
  }

  if (!hitLabel) return

  // Capturar frame y congelar
  const frameDataUrl = captureVideoFrame()
  if (videoElement) videoElement.pause()

  // Desactivar modo QR si estaba activo
  if (forceQRMode) {
    forceQRMode = false
    document.getElementById('qr-btn').classList.remove('active')
  }

  lockedDetection = hitLabel
  console.log(`AR-IA: bloqueado → ${hitLabel}`)

  const detObj        = lastDetections.find(d => d.label === hitLabel)
  const confidence    = detObj ? detObj.confidence : 0
  const componentData = findComponentData(hitLabel)

  let procedures = []
  if (componentData?.id) {
    const tDb = performance.now()
    try {
      procedures = await database.getProceduresByComponent(componentData.id)
      if (window.perfMonitor) {
        window.perfMonitor.record('db_query', performance.now() - tDb)
      }
    } catch (e) { console.warn('Error procedimientos:', e) }
  }

  showInfoPanel({ label: hitLabel, confidence }, componentData, procedures, frameDataUrl)
}

// ── Desbloquear ───────────────────────────────────────────────────────────────
function unlock(event) {
  if (event) event.stopPropagation()
  if (videoElement) videoElement.play()
  lockedDetection = null
  lastDetections  = []
  renderer.clear()
  hideInfoPanel()
  console.log('AR-IA: desbloqueado')
}

// ── Bucle de detección híbrido ────────────────────────────────────────────────
function startHybridDetection(video) {
  detector.startContinuousDetection(video, (detections) => {
    const tFrameStart = performance.now()
    let finalDetections = detections

    if (forceQRMode) {
      finalDetections = qrFallback.detectFrame(video)
      onDetectionResult(finalDetections, DetectionMode.QR)
    } else {
      if (detections.length > 0) {
        onDetectionResult(detections, DetectionMode.AI)
      } else {
        finalDetections = qrFallback.detectFrame(video)
        onDetectionResult(finalDetections, DetectionMode.QR)
      }
    }

    // perfMonitor: tiempo frame -> panel actualizado + jitter del bbox
    if (window.perfMonitor && finalDetections.length > 0) {
      window.perfMonitor.record('frame_to_panel', performance.now() - tFrameStart)
      for (const d of finalDetections) {
        const [x, y, w, h] = d.bbox
        window.perfMonitor.recordBboxPosition(d.label, x + w / 2, y + h / 2)
      }
    }
  })
  console.log('Sistema híbrido IA + QR iniciado')
}

// ── Inicialización ────────────────────────────────────────────────────────────
async function init() {
  const loadingScreen = document.getElementById('loading-screen')
  const splashStart   = performance.now()

  await database.init()
  await seedDatabase()
  dbComponents = await database.getAllComponents()

  const cameraOK = await camera.init()
  if (!cameraOK) return
  videoElement = camera.getVideoElement()

  renderer.init(videoElement)
  qrFallback.init()

  const modelOK = await detector.init()
  if (!modelOK) return

  const canvasEl = document.getElementById('ar-canvas')
  canvasEl.addEventListener('click',      onTap)
  canvasEl.addEventListener('touchstart', onTap, { passive: true })

  document.getElementById('info-panel-close').addEventListener('click', unlock)
  document.getElementById('qr-btn').addEventListener('click', toggleQRMode)

  // Esperar a que la animación del splash haya terminado
  const SPLASH_MS = 4500
  const elapsed   = performance.now() - splashStart
  if (elapsed < SPLASH_MS) {
    await new Promise(r => setTimeout(r, SPLASH_MS - elapsed))
  }

  // Fundido suave del splash
  loadingScreen.classList.add('fade-out')
  setTimeout(() => { loadingScreen.style.display = 'none' }, 400)

  fpsMonitor.start()
  startHybridDetection(videoElement)

  console.log('AR-IA System iniciado correctamente')
}

init()
