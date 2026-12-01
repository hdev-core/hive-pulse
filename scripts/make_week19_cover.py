#!/usr/bin/env python3
"""Render the Week 19 HivePulse contest cover.

Week 18 drew three entrants, all on a perfect 200/200, against a threshold of five, so it
paid nothing and its 300 HIVE rolled into week 19. The hero is the pool, because this time
the pool IS the story: 600 at the same five entrants. The band underneath says why, so the
number cannot be read as a promise the round has not earned.
"""

from PIL import Image, ImageDraw
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brand_style as bs  # noqa: E402

W, H = 1920, 1080
OUT = 'enhancements/images/contest-week19-cover.jpg'
SHADOW = (10, 16, 34)
GREEN = (140, 228, 160)


def main():
    im = bs.gold_ground(W, H, bloom=(0.5, 0.34), intensity=1.12, seed=191)
    d = ImageDraw.Draw(im)
    bs.badge(im, 92, 74, d=104)
    d.text((222, 92), 'HIVEPULSE', font=bs.font('bold', 40), fill=bs.GOLD_HI,
           stroke_width=4, stroke_fill=SHADOW)
    d.text((222, 138), 'SEO CONTEST', font=bs.font('semi', 34), fill=bs.INK_2,
           stroke_width=4, stroke_fill=SHADOW)

    # ── the pool is the story this week
    bs.gold_text(im, (W // 2, 230), '600 HIVE', bs.font('bold', 210), anchor='ma', stroke=11)
    d.text((W // 2, 476), 'Week 19 is open. Five entrants unlock it.',
           font=bs.font('semi', 42), fill=bs.INK, anchor='ma',
           stroke_width=5, stroke_fill=SHADOW)

    # ── why it doubled
    band_y = 552
    for y in (band_y, band_y + 128):
        d.line([(170, y), (W - 170, y)], fill=bs.GOLD, width=3)
    d.text((W // 2, band_y + 22), 'WEEK 18: THREE ENTRIES, THREE PERFECT 200/200 SCORES',
           font=bs.font('semi', 32), fill=GREEN, anchor='ma',
           stroke_width=4, stroke_fill=SHADOW)
    bs.gold_text(im, (W // 2, band_y + 64), 'Two writers short of five, so its 300 HIVE rolled over',
                 bs.font('bold', 44), anchor='ma', stroke=6)

    # ── the ask
    ask_y = band_y + 172
    d.text((W // 2, ask_y), '600 AT FIVE ENTRANTS  ·  700 AT TEN  ·  900 AT TWENTY',
           font=bs.font('bold', 36), fill=bs.INK, anchor='ma',
           stroke_width=5, stroke_fill=SHADOW)
    d.text((W // 2, ask_y + 52),
           'Bring one writer you know. That is how a round pays.',
           font=bs.font('reg', 30), fill=bs.INK_2, anchor='ma',
           stroke_width=4, stroke_fill=SHADOW)

    by = ask_y + 132
    for i, (head, sub) in enumerate([
        ('+25 HIVE', 'REFERRAL  ·  BOTH of you  ·  NO account-age limit'),
        ('50 HIVE', 'MOST ENGAGED QUOTE-RT ON X  ·  @HdevCore'),
    ]):
        cx = W // 4 + i * (W // 2)
        bs.gold_text(im, (cx, by), head, bs.font('bold', 48), anchor='ma', stroke=5)
        d.text((cx, by + 62), sub, font=bs.font('semi', 24), fill=bs.INK_2, anchor='ma',
               stroke_width=4, stroke_fill=SHADOW)
    d.line([(W // 2, by + 4), (W // 2, by + 84)], fill=(72, 88, 120), width=2)

    d.text((W // 2, H - 48), 'Week 19 closes 8 December 2026, 12:00 UTC   ·   Tag #hivepulse',
           font=bs.font('semi', 29), fill=bs.INK_2, anchor='mm',
           stroke_width=5, stroke_fill=SHADOW)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    im.save(OUT, 'JPEG', quality=90, optimize=True, progressive=True)
    print(f'  {OUT}  {os.path.getsize(OUT)/1024:.0f} KB  {W}x{H}')


if __name__ == '__main__':
    main()
