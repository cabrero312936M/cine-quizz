"""Prépare les images du jeu à partir des fichiers Gemini (assets/) -> img/.
Les cartes violet et orange n'existent pas : on les obtient en changeant la
teinte du rouge de la carte rouge (l'or et le crème ne bougent pas)."""
import colorsys, shutil
from pathlib import Path
from PIL import Image

A = Path(__file__).resolve().parent.parent / "assets"
OUT = A.parent / "img"
OUT.mkdir(exist_ok=True)
G = "Gemini_Generated_Image_"
cards = {"rouge": "qh3zkhqh3zkhqh3z", "bleu": "u38evdu38evdu38e", "vert": "2cdg0l2cdg0l2cdg",
         "jaune": "xql4oyxql4oyxql4", "noir": "hli1zhhli1zhhli1", "argent": "1sm82h1sm82h1sm8"}
for name, k in cards.items():
    Image.open(A / f"{G}{k}.jpeg").convert("RGB").save(OUT / f"carte-{name}.jpg", quality=88)

def recolor(src, hue, sat_mul, val_mul):
    im = Image.open(src).convert("RGB")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b = (c / 255 for c in px[x, y])
            h, s, v = colorsys.rgb_to_hsv(r, g, b)
            # pixels rouges uniquement (teinte ~0°, assez saturés)
            if s > 0.3 and (h < 0.045 or h > 0.94):
                r, g, b = colorsys.hsv_to_rgb(hue, min(1, s * sat_mul), min(1, v * val_mul))
                px[x, y] = (int(r * 255), int(g * 255), int(b * 255))
    return im

red = OUT / "carte-rouge.jpg"
recolor(red, 0.77, 0.85, 1.0).save(OUT / "carte-violet.jpg", quality=88)
recolor(red, 0.045, 1.0, 1.45).save(OUT / "carte-orange.jpg", quality=88)

shutil.copy(A / f"{G}z2tmfcz2tmfcz2tm.png", OUT / "bobine.png")
shutil.copy(A / f"{G}z2tmfcz2tmfcz2tm (7).png", OUT / "pion.png")
print("ok", sorted(p.name for p in OUT.iterdir()))
