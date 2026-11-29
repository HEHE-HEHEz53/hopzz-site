"""从用户提供的图标生成透明 PNG（多尺寸）+ favicon。"""
from PIL import Image
import os

SRC = r"C:\Users\HeHep\.dsh\attachments\v1\objects\ff\ff614fee60c68ac19f94e66be0767d48832cd20c3fbccec3a79852a49d4e36af"
OUT = r"D:\DSH\work\kagae\shared-static"
os.makedirs(OUT, exist_ok=True)

img = Image.open(SRC).convert("RGBA")
w, h = img.size
print("source", img.size, img.mode)

# 以“离白色的深浅”作为 alpha：白底全透明，色块按饱和度保留
px = img.load()
for y in range(h):
    for x in range(w):
        r, g, b, _ = px[x, y]
        ink = 255 - min(r, g, b)          # 白色=0，色块>0
        alpha = max(0, min(255, int(ink * 3.6)))
        # 统一取色块主色，避免边缘发灰
        px[x, y] = (176, 184, 208, alpha)

# 裁掉四周空白
bbox = img.getbbox()
if bbox:
    img = img.crop(bbox)
    print("cropped", img.size)

# 方形画布，留 8% 边距
side = max(img.size)
pad = int(side * 0.08)
canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
canvas.paste(img, ((canvas.width - img.width) // 2, (canvas.height - img.height) // 2), img)

for size, name in [(512, "icon.png"), (192, "icon-192.png"), (64, "favicon.png"), (180, "apple-touch-icon.png")]:
    canvas.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), "PNG")
    print("saved", name, size)

print("done")
