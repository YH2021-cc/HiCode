from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

root = Path("app/design/shots")
out = Path("app/design/shots")

font_path = "C:/Windows/Fonts/msyh.ttc"
bold_path = "C:/Windows/Fonts/msyhbd.ttc"

def font(size, bold=False):
    return ImageFont.truetype(bold_path if bold else font_path, size)

themes = {
    "a": {"name": "AURORA", "cn": "深空蓝", "bg": "#07111f", "panel": "#0d1c2d", "text": "#e9f2ff", "muted": "#8193aa", "accent": "#53d6ff", "accent2": "#7c5cff", "default": False},
    "b": {"name": "PORCELAIN", "cn": "轻瓷白", "bg": "#eef3f9", "panel": "#ffffff", "text": "#132238", "muted": "#71819a", "accent": "#1867ff", "accent2": "#38b6b0", "default": True},
    "c": {"name": "GRAPHITE", "cn": "石墨", "bg": "#0f1211", "panel": "#181d1e", "text": "#eef2ee", "muted": "#8b9590", "accent": "#c5f36a", "accent2": "#60d6b2", "default": False},
}

W, H = 1800, 1250
cell_w, cell_h = 900, 625

for key, t in themes.items():
    canvas = Image.new("RGB", (W, H), t["bg"])
    draw = ImageDraw.Draw(canvas)
    pages = [("pinout", "引脚配置", "PINOUT"), ("clock", "时钟配置", "CLOCK"), ("project", "项目管理", "PROJECT")]
    for idx, (slug, cn, en) in enumerate(pages):
        img = Image.open(root / f"theme-{key}-{slug}.png").convert("RGB").resize((cell_w, cell_h), Image.LANCZOS)
        x = 0 if idx != 1 else cell_w
        y = 0 if idx < 2 else cell_h
        canvas.paste(img, (x, y))
        # border
        draw.rectangle([x, y, x + cell_w - 1, y + cell_h - 1], outline=t["accent"] if t["default"] else t["panel"], width=2)
        # label pill
        label = f"{cn}  /  {en}"
        f = font(18, True)
        tw = draw.textlength(label, font=f)
        draw.rounded_rectangle([x + 18, y + 18, x + 18 + tw + 28, y + 54], radius=18, fill=t["panel"])
        draw.text((x + 32, y + 25), label, font=f, fill=t["accent"] if t["default"] else t["text"])

    # info card in fourth cell
    x0, y0 = cell_w, cell_h
    draw.rounded_rectangle([x0 + 22, y0 + 22, W - 22, H - 22], radius=26, fill=t["panel"])
    # app mark
    mx, my, size = x0 + 64, y0 + 70, 104
    draw.rounded_rectangle([mx, my, mx + size, my + size], radius=28, fill=t["accent"])
    f_mark = font(62, True)
    draw.text((mx + 31, my + 12), "M", font=f_mark, fill=t["bg"])
    draw.text((mx + 18, my + 108), "HiCode", font=font(30, True), fill=t["text"])
    draw.text((mx + 18, my + 146), "MCU CONFIG STUDIO", font=font(12, True), fill=t["muted"])

    draw.text((x0 + 64, y0 + 242), f"THEME {key.upper()}", font=font(14, True), fill=t["accent"])
    draw.text((x0 + 64, y0 + 266), t["name"], font=font(44, True), fill=t["text"])
    draw.text((x0 + 64, y0 + 320), t["cn"], font=font(22, True), fill=t["muted"])
    if t["default"]:
        draw.rounded_rectangle([x0 + 64, y0 + 362, x0 + 166, y0 + 396], radius=17, fill=t["accent"])
        draw.text((x0 + 82, y0 + 370), "默认主题", font=font(14, True), fill=t["bg"])

    # swatches
    sx = x0 + 64
    for color in [t["bg"], t["panel"], t["accent"], t["accent2"], t["text"]]:
        draw.rounded_rectangle([sx, y0 + 424, sx + 54, y0 + 478], radius=14, fill=color, outline=t["muted"])
        sx += 64

    # pages list
    py = y0 + 508
    for cn, en in [("引脚配置", "Pinout"), ("时钟配置", "Clock Tree"), ("项目管理", "Project Manager")]:
        draw.text((x0 + 64, py), f"●  {cn}", font=font(15, True), fill=t["text"])
        draw.text((x0 + 230, py), en, font=font(13), fill=t["muted"])
        py += 28

    canvas.save(out / f"theme-{key}-overview.png", "PNG")
    print(out / f"theme-{key}-overview.png")
