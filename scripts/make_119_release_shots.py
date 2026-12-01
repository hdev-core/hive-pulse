#!/usr/bin/env python3
"""Render the 1.19.0 release images for the week 19 announcement.

Inputs are real 380x600 popup captures (headless Chrome, deviceScaleFactor 2) made from the
1.18.0 and 1.19.0 builds and saved in ../layout-audit/. Nothing here is mocked up: the
images only frame and label those captures.
"""
import os, sys
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brand_style as bs  # noqa: E402

AUDIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'layout-audit')
OUT = 'enhancements/images'
SHADOW = (10, 16, 34)


def framed(path, w):
    im = Image.open(path).convert('RGB')
    im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    pad = 6
    f = Image.new('RGB', (im.width + 2 * pad, im.height + 2 * pad), bs.GOLD)
    f.paste(im, (pad, pad))
    return f


def before_after():
    W, H = 1920, 1500
    im = bs.gold_ground(W, H, bloom=(0.5, 0.2), intensity=0.8, seed=119)
    d = ImageDraw.Draw(im)
    bs.gold_text(im, (W // 2, 50), 'HivePulse 1.19.0: a compact popup', bs.font('bold', 72), anchor='ma', stroke=7)
    shots = [('BEFORE  ·  1.18.0', os.path.join(AUDIT, 'view-switch.png'),
              'Three header rows · 7 tabs · 2.9 screens to scroll'),
             ('AFTER  ·  1.19.0', os.path.join(AUDIT, 'after', 'view-switch.png'),
              'One header row · 5 tabs · every frontend on one screen')]
    for i, (label, path, sub) in enumerate(shots):
        cx = W // 4 + i * (W // 2)
        d.text((cx, 170), label, font=bs.font('bold', 44), fill=bs.INK, anchor='ma',
               stroke_width=5, stroke_fill=SHADOW)
        fr = framed(path, 700)
        im.paste(fr, (cx - fr.width // 2, 240))
        d.text((cx, 240 + fr.height + 24), sub, font=bs.font('semi', 30), fill=bs.INK_2,
               anchor='ma', stroke_width=4, stroke_fill=SHADOW)
    return im


def header():
    W = 1600
    shot = framed(os.path.join(AUDIT, 'after', 'header-hdev-tooltip.png'), 1400)
    H = shot.height + 230
    im = bs.gold_ground(W, H, bloom=(0.5, 0.3), intensity=0.8, seed=1191)
    d = ImageDraw.Draw(im)
    bs.gold_text(im, (W // 2, 40), 'Voting Power and RC, always in view', bs.font('bold', 60), anchor='ma', stroke=6)
    im.paste(shot, ((W - shot.width) // 2, 140))
    d.text((W // 2, 140 + shot.height + 26), 'Tap a pill for what it means  ·  Settings behind the gear',
           font=bs.font('semi', 32), fill=bs.INK_2, anchor='ma', stroke_width=4, stroke_fill=SHADOW)
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, im in (('release-1.19.0-before-after.jpg', before_after()),
                     ('release-1.19.0-header.jpg', header())):
        p = os.path.join(OUT, name)
        im.save(p, 'JPEG', quality=88, optimize=True, progressive=True)
        print(f'  {p}  {os.path.getsize(p)/1024:.0f} KB  {im.width}x{im.height}')


if __name__ == '__main__':
    main()
