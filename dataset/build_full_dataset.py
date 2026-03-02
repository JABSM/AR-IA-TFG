# AR-IA | Construcción del dataset completo
# Procesa todos los escaneos y genera train/val/test split

import os
import shutil
import random
from pathlib import Path
from generate_dataset import generate_dataset, generate_yaml

# Mapa de componentes: nombre → class_id ────────────────────────────────────
# Añadir aquí cada componente a medida que se escaneen
COMPONENTS = {
    'bateria':              0,
    'filtro_aceite':        1,
    'filtro_aire':          2,
    'deposito_refrigerante':3,
    'deposito_frenos':      4,
    'deposito_limpiaparab': 5,
    'volante':              6,
    'pedal_freno':          7,
    'fusibles_habitaculo':  8,
    'fusibles_motor':       9,
    'faros_delanteros':     10,
    'frenos_delanteros':    11,
}

# Nombres legibles para dataset.yaml
CLASS_NAMES = list(COMPONENTS.keys())

# Carpetas de escaneos OBJ
SCANS_DIR  = Path('dataset/raw')
OUTPUT_DIR = Path('dataset/annotated')

# Split train/val/test
SPLIT = {'train': 0.7, 'val': 0.2, 'test': 0.1}

def split_dataset(annotated_dir: Path):
    """Divide las imágenes generadas en train/val/test."""
    imgs_dir   = annotated_dir / 'images'
    labels_dir = annotated_dir / 'labels'
    
    all_images = list(imgs_dir.glob('*.jpg'))
    random.shuffle(all_images)
    
    n = len(all_images)
    n_train = int(n * SPLIT['train'])
    n_val   = int(n * SPLIT['val'])
    
    splits = {
        'train': all_images[:n_train],
        'val':   all_images[n_train:n_train + n_val],
        'test':  all_images[n_train + n_val:]
    }
    
    for split_name, split_imgs in splits.items():
        (annotated_dir / 'images' / split_name).mkdir(parents=True, exist_ok=True)
        (annotated_dir / 'labels' / split_name).mkdir(parents=True, exist_ok=True)
        
        for img_path in split_imgs:
            label_path = labels_dir / (img_path.stem + '.txt')
            
            shutil.move(str(img_path),
                        str(annotated_dir / 'images' / split_name / img_path.name))
            if label_path.exists():
                shutil.move(str(label_path),
                            str(annotated_dir / 'labels' / split_name / label_path.name))
    
    print(f"\n  📊 Split completado:")
    for split_name, imgs in splits.items():
        print(f"     {split_name:6s}: {len(imgs):4d} imágenes")

def main():
    print("\n" + "="*60)
    print("  AR-IA Dataset Builder — Peugeot 5008 Allure 2012")
    print("="*60)
    
    total_generated = 0
    components_processed = []
    
    for component_name, class_id in COMPONENTS.items():
        # Buscar archivo OBJ del escaneo
        obj_path = SCANS_DIR / component_name / f"{component_name}.obj"
        
        if not obj_path.exists():
            print(f"\n  ⚠️  Escaneo no encontrado: {obj_path}")
            print(f"     Coloca el .obj en: {obj_path.parent}")
            continue
        
        n_imgs = generate_dataset(
            obj_path       = str(obj_path),
            component_name = component_name,
            class_id       = class_id,
            output_dir     = str(OUTPUT_DIR)
        )
        
        total_generated += n_imgs
        components_processed.append(component_name)
    
    if total_generated == 0:
        print("\n  ❌ No se encontró ningún escaneo en dataset/raw/")
        print("     Estructura esperada:")
        print("     dataset/raw/bateria/bateria.obj")
        print("     dataset/raw/filtro_aceite/filtro_aceite.obj")
        print("     etc.")
        return
    
    print(f"\n{'='*60}")
    print(f"  ✅ Total generado: {total_generated:,} imágenes")
    print(f"  📦 Componentes:    {len(components_processed)}")
    
    # Split train/val/test
    print(f"\n  Dividiendo en train/val/test...")
    split_dataset(OUTPUT_DIR)
    
    # Generar dataset.yaml
    generate_yaml(str(OUTPUT_DIR), CLASS_NAMES)
    
    print(f"\n  🚀 Dataset listo para entrenar con YOLO")
    print(f"     yolo train data={OUTPUT_DIR}/dataset.yaml model=yolov8n.pt")

if __name__ == '__main__':
    main()