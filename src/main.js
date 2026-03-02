import './styles.css'
import { CameraModule } from './modules/camera.js'
import { FPSMonitor } from './modules/fps.js'

// AR-IA-TFG | Punto de entrada principal
console.log('AR-IA System iniciado')

const camera = new CameraModule()
const fpsMonitor = new FPSMonitor()

async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  const cameraOK = await camera.init()

  if (cameraOK) {
    loadingScreen.style.display = 'none'
    document.getElementById('detection-info').textContent = '🔍 Sistema listo'
    console.log('Iniciando FPS monitor...')
    fpsMonitor.start()
    console.log('AR-IA System iniciado correctamente')
  }
}

init()