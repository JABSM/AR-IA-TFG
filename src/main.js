import './styles.css'
import { CameraModule } from './modules/camera.js'
import { FPSMonitor } from './modules/fps.js'
import { DatabaseModule } from './modules/database.js'

console.log('AR-IA System iniciado')

const camera = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database = new DatabaseModule()

async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  // Inicializar base de datos
  await database.init()

  // Inicializar cámara
  const cameraOK = await camera.init()

  if (cameraOK) {
    loadingScreen.style.display = 'none'
    document.getElementById('detection-info').textContent = '🔍 Sistema listo'
    fpsMonitor.start()
    console.log('AR-IA System iniciado correctamente')
  }
}

init()