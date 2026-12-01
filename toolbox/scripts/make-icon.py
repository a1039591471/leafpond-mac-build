from PIL import Image, ImageDraw

size = 256
img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角底板
d.rounded_rectangle([0, 0, size - 1, size - 1], radius=58, fill=(10, 11, 18, 255))

# 中心光晕
for r in range(108, 0, -2):
    alpha = int(46 * (1 - r / 108) ** 1.6)
    d.ellipse([128 - r, 128 - r, 128 + r, 128 + r], fill=(124, 92, 255, alpha))

# 渐变圆环（用分段圆弧近似）
for i in range(180):
    start = i * 2
    end = start + 2.2
    t = i / 180
    color = (
        int(167 + (34 - 167) * t),
        int(139 + (211 - 139) * t),
        int(250 + (238 - 250) * t),
        255,
    )
    d.arc([40, 40, 216, 216], start=start, end=end, fill=color, width=13)

# 中心点
d.ellipse([110, 110, 146, 146], fill=(255, 255, 255, 255))
d.ellipse([119, 119, 137, 137], fill=(124, 92, 255, 255))

img.save('electron/icon.png')
print('icon written')
