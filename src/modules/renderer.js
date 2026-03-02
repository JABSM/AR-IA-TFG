// AR-IA | Módulo de renderizado de detecciones
// Dibuja bounding boxes y etiquetas sobre el canvas AR

export class RendererModule {
  constructor() {
    this.canvas = document.getElementById('ar-canvas')
    this.ctx = this.canvas.getContext('2d')
    this.isActive = false
  }

  init(videoElement) {
    // Sincronizar tamaño canvas con el vídeo
    const resize = () => {
      this.canvas.width = videoElement.videoWidth || window.innerWidth
      this.canvas.height = videoElement.videoHeight || window.innerHeight
    }

    resize()
    videoElement.addEventListener('loadedmetadata', resize)
    window.addEventListener('resize', resize)

    this.isActive = true
    console.log('Renderer iniciado')
  }

  render(detections) {
    // Limpiar frame anterior
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)

    if (!detections || detections.length === 0) return

    detections.forEach(detection => {
      const [x, y, w, h] = detection.bbox
      const color = this.getConfidenceColor(detection.confidence)

      // Bounding box
      this.ctx.strokeStyle = color
      this.ctx.lineWidth = 2
      this.ctx.strokeRect(x, y, w, h)

      // Fondo etiqueta
      const label = `${detection.label} ${detection.confidence}%`
      this.ctx.font = '14px Segoe UI'
      const textWidth = this.ctx.measureText(label).width
      this.ctx.fillStyle = color + 'cc'
      this.ctx.fillRect(x, y - 24, textWidth + 12, 24)

      // Texto etiqueta
      this.ctx.fillStyle = '#000'
      this.ctx.fillText(label, x + 6, y - 6)

      // Indicador fallback QR si confianza baja
      if (detection.needsFallback) {
        this.ctx.strokeStyle = '#ffaa00'
        this.ctx.setLineDash([5, 5])
        this.ctx.strokeRect(x, y, w, h)
        this.ctx.setLineDash([])
      }
    })
  }

  getConfidenceColor(confidence) {
    if (confidence >= 85) return '#00ff88'  // verde — objetivo cumplido
    if (confidence >= 70) return '#00d4ff'  // azul — aceptable
    return '#ffaa00'                         // naranja — bajo, activar fallback
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
  }
}