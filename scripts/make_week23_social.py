#!/usr/bin/env python3
"""Render the four Week 23 short-form promo banners (1600x900), one per post in
enhancements/week23-promo.md. Same brand ground as the cover; one message each."""

from PIL import ImageDraw
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brand_style as bs  # noqa: E402

W, H = 1600, 900
SHADOW = (10, 16, 34)
GREEN = (140, 228, 160)
OUTDIR = 'enhancements/images/social'

BANNERS = [
    ('week23-1-nine-winners', 'WEEK 22 RESULTS', '9 winners', 'Eleven entries, nine perfect posts, 400 HIVE shared'),
    ('week23-2-new-year-post', 'GOT A NEW YEAR POST IN YOU?', 'SEO 70', 'Any topic, any language. HivePulse shows your score live.'),
    ('week23-3-real-people', 'ONE PERSON, ONE ENTRY', 'Real writers', 'Bring a new one and you both get 25 HIVE'),
    ('week23-4-last-call', 'LAST CALL', 'Closes 5 Jan', '12:00 UTC  ·  publish time is what counts'),
]


def render(name, kicker, hero, sub, seed):
    im = bs.gold_ground(W, H, bloom=(0.5, 0.42), intensity=1.1, seed=seed)
    d = ImageDraw.Draw(im)
    bs.badge(im, 70, 58, d=88)
    d.text((176, 70), 'HIVEPULSE', font=bs.font('bold', 34), fill=bs.GOLD_HI,
           stroke_width=4, stroke_fill=SHADOW)
    d.text((176, 108), 'SEO CONTEST  ·  WEEK 23', font=bs.font('semi', 28), fill=bs.INK_2,
           stroke_width=4, stroke_fill=SHADOW)
    d.text((W // 2, 262), kicker, font=bs.font('semi', 40), fill=GREEN, anchor='ma',
           stroke_width=5, stroke_fill=SHADOW)
    bs.gold_text(im, (W // 2, 330), hero, bs.font('bold', 150), anchor='ma', stroke=9)
    d.text((W // 2, 560), sub, font=bs.font('semi', 40), fill=bs.INK, anchor='ma',
           stroke_width=5, stroke_fill=SHADOW)
    d.text((W // 2, H - 60), 'Tag #hivepulse   ·   closes 5 January 2027, 12:00 UTC',
           font=bs.font('semi', 28), fill=bs.INK_2, anchor='mm',
           stroke_width=5, stroke_fill=SHADOW)
    out = f'{OUTDIR}/{name}.jpg'
    im.save(out, 'JPEG', quality=88, optimize=True, progressive=True)
    print(f'  {out}  {os.path.getsize(out)/1024:.0f} KB')


if __name__ == '__main__':
    os.makedirs(OUTDIR, exist_ok=True)
    for i, b in enumerate(BANNERS):
        render(*b, seed=2310 + i)
