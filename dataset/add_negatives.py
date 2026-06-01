# AR-IA
# Generador de imagenes negativas para el dataset YOLO
# Las imagenes negativas son fondos reales SIN ningun componente anotado.
# Enseñan al modelo a NO detectar cuando no hay componente en escena.
#
# Uso: python add_negatives.py
# Fuente: raw/backgrounds/ (mismas imagenes de download_backgrounds.py)
# Salida: añade imagenes a dataset/train/ y dataset/val/ con labels vacios

import random
import numpy as np
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter
from tqdm import tqdm

# ── Configuracion ─────────────────────────────────────────────────────────────
# Rutas relativas al script (todo dentro de dataset/)
BG_DIR      = Path(__file__).parent / 'raw' / 'backgrounds'
DATASET_DIR = Path(__file__).parent    # carpeta donde estan train/ val/ test/

IMG_SIZE    = 640

# Cuantas negativas generar por split
# Referencia: con 12 componentes el dataset tendra ~9.000 train y ~2.500 val positivas
# Un 20-25% de negativas es suficiente para romper el sesgo sin desbalancear
N_TRAIN     = 2000
N_VAL       = 500

# Numero de variantes por imagen de fondo (recortes y augmentaciones)
# 185 fondos x ~11 variantes = ~2.000 train aprox
VARIANTS_PER_BG_TRAIN = 11
VARIANTS_PER_BG_VAL   = 3

# ── Augmentaciones para negativas ─────────────────────────────────────────────
def augment_negative(img: Image.Image, idx: int) -> Image.Image:
    """
    Variantes de augmentacion para imagenes negativas.
    Para maximizar la diversidad visual.
    """
    if idx == 0:
        # Original
        return img
    elif idx == 1:
        # Recorte aleatorio y resize
        w, h   = img.size
        crop_r = random.uniform(0.6, 0.95)
        cw, ch = int(w * crop_r), int(h * crop_r)
        x0 = random.randint(0, w - cw)
        y0 = random.randint(0, h - ch)
        return img.crop((x0, y0, x0+cw, y0+ch)).resize((IMG_SIZE, IMG_SIZE), Image.LANCZOS)
    elif idx == 2:
        # Brillo
        return ImageEnhance.Brightness(img).enhance(random.uniform(0.5, 1.5))
    elif idx == 3:
        # Contraste
        return ImageEnhance.Contrast(img).enhance(random.uniform(0.6, 1.6))
    elif idx == 4:
        # Flip horizontal
        return img.transpose(Image.FLIP_LEFT_RIGHT)
    elif idx == 5:
        # Flip vertical (valido para fondos, no para componentes)
        return img.transpose(Image.FLIP_TOP_BOTTOM)
    elif idx == 6:
        # Rotacion 90 grados
        return img.rotate(90)
    elif idx == 7:
        # Rotacion 180 grados
        return img.rotate(180)
    elif idx == 8:
        # Blur
        return img.filter(ImageFilter.GaussianBlur(radius=random.uniform(0.5, 2.0)))
    elif idx == 9:
        # Ruido gaussiano
        arr = np.array(img).astype(np.float32)
        return Image.fromarray(
            np.clip(arr + np.random.normal(0, 12, arr.shape), 0, 255).astype(np.uint8)
        )
    elif idx == 10:
        # Recorte pequenyo (zoom in agresivo)
        w, h   = img.size
        crop_r = random.uniform(0.4, 0.65)
        cw, ch = int(w * crop_r), int(h * crop_r)
        x0 = random.randint(0, w - cw)
        y0 = random.randint(0, h - ch)
        return img.crop((x0, y0, x0+cw, y0+ch)).resize((IMG_SIZE, IMG_SIZE), Image.LANCZOS)
    return img

def save_negative(split_dir: Path, filename: str, img: Image.Image):
    """Guarda imagen + label vacio (sin anotaciones = imagen negativa en YOLO)."""
    img_path   = split_dir / 'images' / f"{filename}.jpg"
    label_path = split_dir / 'labels' / f"{filename}.txt"
    img_path.parent.mkdir(parents=True, exist_ok=True)
    label_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(img_path, 'JPEG', quality=92)
    label_path.write_text('')   # archivo vacio = negativo en formato YOLO

# ── Pipeline principal ────────────────────────────────────────────────────────
def main():
    print("\n" + "="*60)
    print("  AR-IA Negative Image Generator")
    print("="*60)

    # 1. Verificar carpeta de fondos
    if not BG_DIR.exists():
        print(f"\n  ERROR: No se encuentra {BG_DIR}")
        print(f"  Ejecuta download_backgrounds.py primero.")
        return

    bg_paths = list(BG_DIR.glob('*.jpg'))
    if not bg_paths:
        print(f"\n  ERROR: No hay imagenes JPG en {BG_DIR}")
        return

    print(f"\n  Fondos disponibles : {len(bg_paths)} imagenes")
    print(f"  Objetivo train     : {N_TRAIN} negativas")
    print(f"  Objetivo val       : {N_VAL} negativas")

    # 2. Verificar dataset
    train_dir = DATASET_DIR / 'train'
    val_dir   = DATASET_DIR / 'val'

    if not train_dir.exists() or not val_dir.exists():
        print(f"\n  ERROR: No se encuentra el dataset en {DATASET_DIR}")
        print(f"  Genera el dataset con generate_dataset.py primero.")
        return

    # Contar negativos ya existentes para continuar numeracion
    existing_train = len([f for f in (train_dir / 'images').glob('neg_*.jpg')])
    existing_val   = len([f for f in (val_dir   / 'images').glob('neg_*.jpg')])
    print(f"\n  Negativos existentes: {existing_train} train | {existing_val} val")

    if existing_train >= N_TRAIN and existing_val >= N_VAL:
        print(f"  Ya se alcanzo el objetivo. No se generan mas.")
        print(f"  Elimina los archivos neg_*.jpg/txt manualmente si quieres regenerar.")
        return

    # 3. Cargar fondos
    print(f"\n  Cargando fondos en memoria...")
    bg_images = []
    for p in tqdm(bg_paths, desc="  Cargando", unit="img"):
        try:
            img = Image.open(p).convert('RGB').resize((IMG_SIZE, IMG_SIZE), Image.LANCZOS)
            bg_images.append(img)
        except Exception as e:
            print(f"\n  Aviso: no se pudo cargar {p.name} -> {e}")

    print(f"  {len(bg_images)} fondos cargados")

    # 4. Generar negativas train
    n_train_needed = max(0, N_TRAIN - existing_train)
    n_val_needed   = max(0, N_VAL   - existing_val)

    print(f"\n  Generando {n_train_needed} negativas para TRAIN...")
    idx = existing_train
    generated_train = 0

    # Mezclar fondos y variantes para cubrir N_TRAIN
    random.shuffle(bg_images)
    pbar = tqdm(total=n_train_needed, unit="img")
    for bg in bg_images:
        if generated_train >= n_train_needed:
            break
        for v in range(VARIANTS_PER_BG_TRAIN):
            if generated_train >= n_train_needed:
                break
            aug_img  = augment_negative(bg, v)
            filename = f"neg_{idx:05d}"
            save_negative(train_dir, filename, aug_img)
            idx             += 1
            generated_train += 1
            pbar.update(1)
    pbar.close()

    # 5. Generar negativas val
    print(f"\n  Generando {n_val_needed} negativas para VAL...")
    idx = existing_val
    generated_val = 0

    random.shuffle(bg_images)
    pbar = tqdm(total=n_val_needed, unit="img")
    for bg in bg_images:
        if generated_val >= n_val_needed:
            break
        for v in range(VARIANTS_PER_BG_VAL):
            if generated_val >= n_val_needed:
                break
            aug_img  = augment_negative(bg, v)
            filename = f"neg_val_{idx:05d}"
            save_negative(val_dir, filename, aug_img)
            idx           += 1
            generated_val += 1
            pbar.update(1)
    pbar.close()

    # 6. Resumen
    final_train = len(list((train_dir / 'images').glob('neg_*.jpg')))
    final_val   = len(list((val_dir   / 'images').glob('neg_*.jpg')))

    print("\n" + "="*60)
    print(f"  Negativas generadas")
    print(f"  Train : {generated_train:,}  (total neg: {final_train:,})")
    print(f"  Val   : {generated_val:,}  (total neg: {final_val:,})")
    print("="*60)
    print(f"\n  Proporcion estimada en train:")
    total_train_imgs = len(list((train_dir / 'images').glob('*.jpg')))
    pct = (final_train / total_train_imgs * 100) if total_train_imgs else 0
    print(f"  {final_train:,} negativas / {total_train_imgs:,} total = {pct:.1f}%")
    print(f"\n  Las negativas tienen label .txt vacio (formato YOLO estandar)")
    print(f"  El modelo aprendera a NO detectar en estas escenas.")

if __name__ == '__main__':
    main()
