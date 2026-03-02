import './styles.css'
import { CameraModule } from './modules/camera.js'

// AR-IA-TFG | Punto de entrada principal
// Módulos 
console.log('AR-IA System iniciado')

// Modulo Camera API
const camera = new CameraModule()

async function init() {
  // Ocultar pantalla de carga
  const loadingScreen = document.getElementById('loading-screen')

  const cameraOK = await camera.init()

  if (cameraOK) {
    loadingScreen.style.display = 'none'
    document.getElementById('detection-info').textContent = '🔍 Sistema listo'
    console.log('AR-IA System iniciado correctamente')
  }
}

init()