"""Bake a local TrueType font into a deterministic, one-bit PixelBlock glyph atlas."""

import argparse
import hashlib
import struct
from bisect import bisect_left
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from lyric_input import load_json, save_json


BASE = ''.join(chr(code) for code in range(32, 127)) + '·…♪“”‘’—–'


def unpack(fmt, data, offset):
    return struct.unpack_from('>' + fmt, data, offset)


def glyph_coverage(data, chars):
    """Read Unicode cmap formats 4 and 12 without substituting the font's missing glyph."""
    count, = unpack('H', data, 4)
    cmaps = [offset for tag, _, offset, _ in
             (unpack('4sIII', data, 12 + 16 * i) for i in range(count)) if tag == b'cmap']
    if not cmaps:
        raise ValueError('The font has no cmap table')
    cmap = cmaps[0]
    count, = unpack('H', data, cmap + 2)
    tables = []
    for i in range(count):
        platform, encoding, relative = unpack('HHI', data, cmap + 4 + 8 * i)
        offset = cmap + relative
        fmt, = unpack('H', data, offset)
        if (platform == 0 or (platform == 3 and encoding in (1, 10))) and fmt in (4, 12):
            tables.append((offset, fmt))
    if not tables:
        raise ValueError('The font needs a Unicode cmap in format 4 or 12')
    remaining = set(map(ord, chars))
    covered = set()
    for offset, fmt in dict.fromkeys(tables):
        found = set()
        if fmt == 12:
            count, = unpack('I', data, offset + 12)
            candidates = sorted(remaining)
            i = 0
            for j in range(count):
                start, end, glyph = unpack('III', data, offset + 16 + 12 * j)
                while i < len(candidates) and candidates[i] < start:
                    i += 1
                while i < len(candidates) and candidates[i] <= end:
                    if glyph + candidates[i] - start:
                        found.add(candidates[i])
                    i += 1
                if i == len(candidates):
                    break
        else:
            twice, = unpack('H', data, offset + 6)
            count = twice // 2
            ends = unpack(f'{count}H', data, offset + 14)
            starts = unpack(f'{count}H', data, offset + 16 + twice)
            deltas = unpack(f'{count}h', data, offset + 16 + 2 * twice)
            ranges_at = offset + 16 + 3 * twice
            offsets = unpack(f'{count}H', data, ranges_at)
            for code in remaining:
                if code > 0xfffe:
                    continue
                i = bisect_left(ends, code)
                if i >= count or code < starts[i]:
                    continue
                if offsets[i]:
                    glyph, = unpack('H', data, ranges_at + 2 * i + offsets[i] + 2 * (code - starts[i]))
                    glyph = (glyph + deltas[i]) & 0xffff if glyph else 0
                else:
                    glyph = (code + deltas[i]) & 0xffff
                if glyph:
                    found.add(code)
        remaining.difference_update(found)
        covered.update(found)
    return {chr(code) for code in covered}


def partial_share(font, sample):
    total, partial = 0, 0
    for char in sample:
        box = font.getbbox(char)
        image = Image.new('L', (max(1, box[2] - box[0]), max(1, box[3] - box[1])))
        ImageDraw.Draw(image).text((-box[0], -box[1]), char, font=font, fill=255)
        counts = image.histogram()
        total += sum(counts[1:])
        partial += sum(counts[1:255])
    return partial / max(total, 1)


def make_atlas(path, chars, *, native=12, em=None, asc=None, desc=None, tracking=0, license_name='', key=None):
    path = Path(path)
    if path.suffix.lower() != '.ttf':
        raise ValueError(f'Expected a local .ttf file: {path}')
    if type(native) is not int or not 4 <= native <= 96 or (em is not None and not 4 <= em <= 96):
        raise ValueError('Font sizes must be in the range 4–96 px')
    data = path.read_bytes()
    characters = sorted({char for char in BASE + ''.join(chars) if char == ' ' or not char.isspace()})
    supported = glyph_coverage(data, characters)
    sample = [char for char in 'AaHgm:.,0123가힙幕光' if char in supported]
    if em is None:
        sizes = range(max(4, native - 1), min(97, native + 5))
        scores = {size: round(partial_share(ImageFont.truetype(str(path), size), sample), 4) for size in sizes}
        best = min(scores, key=lambda size: (scores[size], abs(size - native)))
        em = best if scores[best] <= 0.02 else native
    font = ImageFont.truetype(str(path), em)
    default_asc, default_desc = font.getmetrics()
    asc = default_asc if asc is None else asc
    desc = default_desc if desc is None else desc
    if asc < 0 or desc < 0:
        raise ValueError('Font ascent and descent must be nonnegative')
    glyphs, raw, missing = {}, {}, []
    for char in characters:
        if char not in supported and char != ' ':
            missing.append(char)
            continue
        left, top, right, bottom = font.getbbox(char, anchor='ls')
        origin = max(0, -left)
        advance = max(0, round(font.getlength(char))) + origin
        width = max(advance, right + origin, 1)
        height = max(bottom - top, 1)
        image = Image.new('1', (width, height))
        ImageDraw.Draw(image).text((origin, -top), char, font=font, fill=1, anchor='ls')
        ink = image.getbbox()
        if ink is None:
            glyphs[char] = {'w': advance, 'oy': 0, 'rows': []}
            continue
        asc = max(asc, -(top + ink[1]))
        desc = max(desc, top + ink[3])
        rows = [''.join('#' if image.getpixel((x, y)) else '.' for x in range(width))
                for y in range(ink[1], ink[3])]
        raw[char] = (advance, top + ink[1], rows)
    for char, (advance, top, rows) in raw.items():
        glyphs[char] = {'w': advance, 'oy': asc + top, 'rows': rows}
    return {'schema': 'pixelblock-pixelfont-v1', 'font': key or path.stem.lower(), 'family': font.getname()[0],
            'native': native, 'em': em, 'asc': asc, 'desc': desc, 'box': asc + desc,
            'space': max(1, glyphs.get(' ', {}).get('w', native // 2)), 'tracking': tracking,
            'license': license_name, 'sha256': hashlib.sha256(data).hexdigest(), 'chars': len(glyphs),
            'missing': missing, 'glyphs': dict(sorted(glyphs.items()))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font', type=Path, required=True)
    parser.add_argument('--lyrics', type=Path, action='append', default=[])
    parser.add_argument('--text', action='append', default=[])
    parser.add_argument('--chars', default='')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--native', type=int, default=12)
    parser.add_argument('--em', type=int)
    parser.add_argument('--asc', type=int)
    parser.add_argument('--desc', type=int)
    parser.add_argument('--tracking', type=int, default=0)
    parser.add_argument('--license', default='', help='font license identifier or name')
    parser.add_argument('--strict', action='store_true', help='fail if the font lacks characters supplied by the caller')
    args = parser.parse_args()
    if any(args.out.resolve() == path.resolve() for path in (args.font, *args.lyrics)):
        parser.error('Use a separate output file')
    try:
        chars = args.chars + ''.join(args.text) + ''.join(line['text'] for path in args.lyrics for line in load_json(path)['lines'])
        atlas = make_atlas(args.font, chars, native=args.native, em=args.em, asc=args.asc, desc=args.desc,
                           tracking=args.tracking, license_name=args.license)
        missing = sorted(set(atlas['missing']).intersection(chars))
        if missing:
            print('Missing requested glyphs: ' + ', '.join(f'{char} (U+{ord(char):04X})' for char in missing))
            if args.strict:
                return 1
        save_json(args.out, atlas, compact=True)
    except (OSError, ValueError, KeyError, TypeError, struct.error) as error:
        parser.exit(1, f'Font baking failed: {error}\n')
    print(f"{atlas['chars']} glyphs at {atlas['em']} px written to {args.out}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
