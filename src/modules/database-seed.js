// En revisón

// AR-IA
// Datos iniciales Peugeot 5008 Allure 2012 - 1.6 HDi 112cv
// Fuente, Manual del propietario Peugeot 5008 + Manual Haynes DV6 + Web

export const initialComponents = [
  {
    name: 'Batería',
    yoloClass: 'bateria',
    category: 'motor',
    location: 'Compartimento motor, lateral derecho',
    specifications: {
      voltage: '12V',
      capacity: '70Ah',
      type: 'Plomo-ácido',
      maintenanceInterval: '4-5 años',
      notes: 'Tras desconexión es posible tener que recodificar la radio'
    },
    procedureIds: []
  },
  {
    name: 'Filtro de aceite',
    yoloClass: 'filtro-aceite',
    category: 'motor',
    location: 'Parte superior del motor, zona central ligeramenrte derecha',
    specifications: {
      type: 'Cartucho desmontable',
      changeInterval: '20.000 km o 1 año',
      torque: '25 Nm',
      oilSpec: '5W30 ACEA C3 (Total Quartz Ineo ECS)',
      oilCapacity: '4.5L con filtro / 4.25L sin filtro',
      reference: 'Motor DV6C'
    },
    procedureIds: []
  },
  {
    name: 'Filtro de aire',
    yoloClass: 'filtro-aire',
    category: 'motor',
    location: 'Caja de filtro centro/detras del motor',
    specifications: {
      type: 'Panel rectangular',
      changeInterval: '20.000 km o 2 años',
      notes: 'Inspeccionar cada 10.000 km en condiciones de polvo'
    },
    procedureIds: []
  },
  {
    name: 'Depósito refrigerante',
    yoloClass: 'deposito-refrigerante',
    category: 'motor',
    location: 'Compartimento motor, lateral izquierdo',
    specifications: {
      type: 'OAT G12+ (verde)',
      minLevel: 'MIN',
      maxLevel: 'MAX',
      changeInterval: '60.000 km o 5 años',
      notes: '¡¡¡No mezclar con refrigerante rosa!!!'
    },
    procedureIds: []
  },
  {
    name: 'Depósito líquido de frenos',
    yoloClass: 'deposito-frenos',
    category: 'motor',
    location: 'Compartimento motor, frente en el lado del conductor',
    specifications: {
      type: 'DOT 4',
      minLevel: 'MIN',
      maxLevel: 'MAX',
      changeInterval: '2 años independiente del kilometraje',
      notes: 'Nivel bajo puede indicar desgaste de pastillas o una fuga leve'
    },
    procedureIds: []
  },
  {
    name: 'Depósito limpiaparabrisas',
    yoloClass: 'deposito-limpiaparabrisas',
    category: 'motor',
    location: 'Compartimento motor, lateral izquierdo',
    specifications: {
      capacity: '3.5L',
      type: 'Agua con aditivo limpiaparabrisas',
      notes: 'En invierno usar anticongelante para limpiaparabrisas'
    },
    procedureIds: []
  },
  {
    name: 'Volante',
    yoloClass: 'volante',
    category: 'habitaculo',
    location: 'Columna de dirección, habitáculo conductor',
    specifications: {
      airbag: 'Sí, frontal conductor',
      controls: 'Audio, teléfono, velocidad crucero, ordenador de abordo',
      notes: 'No manipular columna con airbag sin desconectar batería 15min antes'
    },
    procedureIds: []
  },
  {
    name: 'Pedal de freno',
    yoloClass: 'pedal-freno',
    category: 'habitaculo',
    location: 'Habitáculo zona conductor',
    specifications: {
      type: 'Freno hidráulico asistido',
      abs: 'Sí',
      esp: 'Sí',
      notes: 'Juego libre pedal: 3-5mm'
    },
    procedureIds: []
  },
  {
    name: 'Fusibles habitáculo',
    yoloClass: 'fusibles-habitaculo',
    category: 'fusibles',
    location: 'Salpicadero lateral izquierdo, detrás de la tapa extraíble',
    specifications: {
      access: 'Tirar de la tapa lateral izquierda del salpicadero',
      notes: 'Diagrama de fusibles en la tapa interior y en el manual de usuario'
    },
    procedureIds: []
  },
  {
    name: 'Fusibles motor',
    yoloClass: 'fusibles-motor',
    category: 'fusibles',
    location: 'Compartimento motor, caja negra lateral derecho',
    specifications: {
      access: 'Abrir tapa presionando los dos clips laterales',
      notes: 'Incluye relés principales. Diagrama en tapa interior'
    },
    procedureIds: []
  },
  {
    name: 'Faros delanteros',
    yoloClass: 'faros-delanteros',
    category: 'iluminacion',
    location: 'Frontal del vehículo, ambos lados',
    specifications: {
      lowBeam: 'H7 55W',
      highBeam: 'H7 55W',
      position: 'W5W',
      notes: 'Regulación automática según carga. Ajuste manual en faros'
    },
    procedureIds: []
  },
  {
    name: 'Frenos delanteros',
    yoloClass: 'frenos-delanteros',
    category: 'frenos',
    location: 'Ruedas delanteras',
    specifications: {
      type: 'Disco ventilado',
      discDiameter: '302mm',
      minDiscThickness: '26mm',
      padMinThickness: '2mm',
      torqueBrakeCaliper: '30 Nm'
    },
    procedureIds: []
  }
]

export const initialProcedures = [
  {
    componentId: 1,
    operationType: 'inspección',
    steps: [
      'Apagar el vehículo y retirar las llaves del contacto',
      'Abrir el capó y localizar la batería en el lateral derecho',
      'Inspeccionar los bornes buscando corrosión (depósito blanquecino)',
      'Verificar que los cables están bien apretados',
      'Medir voltaje con multímetro: >12.4V correcto, <12V requiere carga',
      'Tras desconexión: Es posible tener que recodificar la radio con util de diagnosis'
    ],
    tools: ['Multímetro', 'Llave 10mm'],
    estimatedTime: 10,
    riskLevel: 'amarillo'
  },
  {
    componentId: 2,
    operationType: 'sustitución',
    steps: [
      'Motor frío. Localizar el alojamiento del filtro en la parte superior ligeramente derecha',
      'Desenroscar el tapón del alojamiento con llave de vaso 27mm',
      'Extraer el cartucho de filtro usado con cuidado',
      'Limpiar el alojamiento con un trapo',
      'Insertar el nuevo cartucho con junta nueva lubricada',
      'Apretar el tapón a 25 Nm',
      'Cambiar también el aceite en la misma operación',
      'Arrancar, verificar ausencia de fugas y resetear indicador servicio'
    ],
    tools: ['Llave de vaso 27mm', 'Llave dinamometrica', 'Recipiente recogida', 'Trapo'],
    estimatedTime: 45,
    riskLevel: 'amarillo'
  }
]
