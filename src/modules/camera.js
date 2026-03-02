// AR-IA | Módulo de captura de cámara
// Gestiona el acceso a la cámara mediante Camera API

export class CameraModule {
  constructor() {
    this.videoElement = document.getElementById('camera-feed')
    this.stream = null
    this.isActive = false
  }

  async init() {
    try {
      // Solicitar acceso a la cámara trasera para AR con móvil
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment', // cámara trasera...
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      })

      this.videoElement.srcObject = this.stream
      this.isActive = true

      console.log('Cámara iniciada correctamente')
      return true

    } catch (error) {
      console.error('Error al acceder a la cámara:', error)
      this.handleError(error)
      return false
    }
  }

  handleError(error) {
    const detectionInfo = document.getElementById('detection-info')

    if (error.name === 'NotAllowedError') {
      detectionInfo.textContent = '⚠️ Permiso de cámara denegado'
    } else if (error.name === 'NotFoundError') {
      detectionInfo.textContent = '⚠️ No se encontró cámara disponible'
    } else {
      detectionInfo.textContent = '⚠️ Error al iniciar la cámara'
    }
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop())
      this.isActive = false
      console.log('Cámara detenida')
    }
  }

  getVideoElement() {
    return this.videoElement
  }
}