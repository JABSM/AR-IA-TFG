import './styles.css'
import { CameraModule } from './modules/camera.js'
import { FPSMonitor } from './modules/fps.js'
import { DatabaseModule } from './modules/database.js'
import { initialComponents, initialProcedures } from './modules/database-seed.js'
import { DetectorModule } from './modules/detector.js'
import { RendererModule } from './modules/renderer.js'
import { AROverlayModule } from './modules/ar-overlay.js'

console.log('AR-IA System iniciado')

const camera    = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database  = new DatabaseModule()
const detector  = new DetectorModule()
const renderer  = new RendererModule()
const arOverlay = new AROverlayModule()

let dbComponents = [] // cache local de componentes

async function seedDatabase() {
  const existing = await database.getAllComponents()
  if (existing.length === 0) {
    for (const component of initialComponents) await database.addComponent(component)
    for (const procedure of initialProcedures) await database.addProcedure(procedure)
    console.log(`Base de datos poblada: ${initialComponents.length} componentes`)
  } else {
    console.log(`Base de datos: ${existing.length} componentes cargados`)
  }
}

function onDetectionResult(detections) {
  const info = document.getElementById('detection-info')

  // Limpiar canvas de bounding boxes si no hay detecciones
  if (detections.length === 0) {
    info.textContent = '🔍 Buscando componentes...'
    renderer.clear()
    arOverlay.clearAll()
    return
  }

  // Detección con mayor confianza para el HUD inferior
  const best = detections.reduce((a, b) => a.confidence > b.confidence ? a : b)
  info.textContent = `✅ ${best.label} — ${best.confidence}%`

  // Dibujar bounding boxes en canvas 2D
  renderer.render(detections)

  // Actualizar paneles AR con datos de la BD
  arOverlay.updateDetections(detections, dbComponents)
}

async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  // 1. Base de datos
  await database.init()
  await seedDatabase()
  dbComponents = await database.getAllComponents()

  // 2. Cámara
  const cameraOK = await camera.init()
  if (!cameraOK) return

  // 3. Renderer bounding boxes
  renderer.init(camera.getVideoElement())

  // 4. Overlay AR Three.js
  arOverlay.init()

  // 5. Modelo IA
  const modelOK = await detector.init()
  if (!modelOK) return

  // 6. Arrancar sistema
  loadingScreen.style.display = 'none'
  fpsMonitor.start()

  // 7. Detección continua
  detector.startContinuousDetection(
    camera.getVideoElement(),
    onDetectionResult
  )

  console.log('AR-IA System iniciado correctamente')
}

init()