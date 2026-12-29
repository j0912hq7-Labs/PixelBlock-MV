"""Combine analysis, lyric timing, section maps and local font atlases into shared/data.json."""

import argparse
import math
import os
import struct
import sys
from pathlib import Path

from bake_pixelfont import make_atlas
from lyric_input import load_json, save_json, validate_lines


ROLES = ('main', 'small', 'tiny', 'mono', 'head')
SHOW_FILES = ('show.js', 'worlds.js', 'art.js', 'cover.js', 'shorts.js')


def fonts_for(project, explicit, size, license_name):
    location = explicit or os.getenv('PIXELBLOCK_FONTS') or project / 'fonts'
    location = Path(location)
    if location.is_dir():
        registry = location / 'fonts.json'
        if registry.is_file():
            roles = load_json(registry)['roles']
            if 'main' not in roles:
                raise ValueError('fonts.json requires a main role')
            result = {}
            for role in (*ROLES, 'hanja'):
                if role not in roles and role == 'hanja':
                    continue
                entry = roles.get(role, roles['main'])
                if isinstance(entry, str):
                    entry = {'file': entry}
                result[role] = (location / entry['file'], {'native': entry.get('native_px', size or 12),
                                'em': entry.get('em', size), 'asc': entry.get('ascent'),
                                'desc': entry.get('descent'), 'license_name': entry.get('license', license_name)})
            return result
        fonts = sorted(path for path in location.iterdir() if path.is_file() and path.suffix.lower() == '.ttf')
        if len(fonts) == 1:
            location = fonts[0]
        else:
            raise ValueError(f'{location} needs one .ttf or fonts.json. You can choose one font with --font.')
    if not location.is_file():
        raise ValueError('Choose a local TTF with --font, set PIXELBLOCK_FONTS, or put a TTF in the project fonts/ directory')
    return {role: (location, {'native': size or 12, 'em': size, 'license_name': license_name}) for role in ROLES}


def energy_frames(features, period, phase):
    frames = features['frames']
    rms = [frame['rms'] if isinstance(frame, dict) else frame for frame in frames] if isinstance(frames, list) else frames['rms']
    hop, duration = features['hop_seconds'], features['duration']
    if not rms or hop <= 0:
        raise ValueError('Audio features must contain RMS frames and a positive hop')
    top = sorted(rms)[int(len(rms) * 0.97)] or 1
    step = period / 2
    phase = phase % period
    energy = []
    for index in range(max(0, math.ceil((duration - phase) / step))):
        t = phase + index * step
        first = int(t / hop)
        last = max(first + 1, int((t + step) / hop))
        segment = rms[first:last] or [0]
        energy.append(round(min(1, sum(segment) / len(segment) / top), 3))
    return energy


def audio_file(project, supplied):
    source = (project / (supplied or Path('sources/audio.wav'))).resolve()
    if not source.is_relative_to(project):
        raise ValueError('The audio file must be inside the project directory')
    if source.is_file():
        return source.relative_to(project).as_posix()
    if supplied is not None or source.exists():
        raise ValueError(f'Audio file is missing or is not a regular file: {source}')
    return None


def build_data(project, title, artist, language, font, size, license_name, extra, audio=None):
    project = project.resolve()
    audio_path = audio_file(project, audio)
    shared = project / 'shared'
    timing = load_json(shared / 'lyrics-timing.json')
    features = load_json(shared / 'audio-features.json')
    song_map = shared / 'song-map.json'
    sections = load_json(song_map)['sections'] if song_map.is_file() else []
    duration = features['duration']
    period, phase = features['beats']['period_seconds'], features['beats']['phase_seconds']
    if period is None or phase is None or not math.isfinite(period) or period <= 0:
        raise ValueError('Audio features need a valid beat grid. Run analyze_audio.py with --bpm if tempo is unavailable.')
    lyric_lines = timing['lines']
    validate_lines(lyric_lines, duration)
    required = title + artist + ''.join(line['text'] for line in lyric_lines) + extra
    source_text = ''.join((shared / filename).read_text(encoding='utf-8-sig') for filename in SHOW_FILES
                          if (shared / filename).is_file())
    all_chars = required + source_text
    fonts = {}
    prepared = {}
    for role, (path, settings) in fonts_for(project, font, size, license_name).items():
        key = (path.resolve(), tuple(settings.items()))
        if key not in prepared:
            prepared[key] = make_atlas(path, all_chars, **settings)
        fonts[role] = prepared[key]
    required_chars = {char for char in required if not char.isspace()}
    main_missing = required_chars - set(fonts['main']['glyphs'])
    missing = main_missing | (set(title) - set(fonts['head']['glyphs']))
    missing = sorted(char for char in missing if not char.isspace())
    if missing:
        codes = ', '.join(f'{char} (U+{ord(char):04X})' for char in missing)
        raise ValueError(f'Choose a font that covers this text. Missing glyphs: {codes}')
    for role, atlas in fonts.items():
        absent = required_chars.intersection(atlas['missing'])
        if absent:
            print(f"Font {role} lacks {len(absent)} requested character(s). Check text drawn in this role.")

    lines = [{'i': line['i'], 'text': line['text'], 'start': line['start'], 'end': line['end'],
              'section': line.get('section'),
              'words': [{'w': word['w'], 'start': word.get('start'), 'end': word.get('end')}
                        for word in line.get('words', [])]} for line in lyric_lines]
    data = {'schema': 'pixelblock-data-v1', 'title': title, 'artist': artist, 'lang': language, 'duration': duration,
            'beat': {'period': period, 'phase': phase}, 'downs': features['beats']['downbeats'],
            'sections': [{'kind': section.get('kind'), 'start': section['start'], 'end': section['end']} for section in sections]
                        or [{'kind': 'song', 'start': 0, 'end': duration}],
            'lines': lines, 'energy': energy_frames(features, period, phase), 'fonts': fonts}
    if audio_path is not None:
        data['audioFile'] = audio_path
    else:
        print('No project audio selected. For a render with sound, rerun with --audio or pass --audio to the renderer.',
              file=sys.stderr)
    for role, atlas in fonts.items():
        save_json(shared / 'fonts' / f'{role}.json', atlas, compact=True)
    save_json(shared / 'data.json', data, compact=True)
    print(f'{len(lines)} lyric lines, {len(data["sections"])} sections and {len(fonts)} font roles written to {shared / "data.json"}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', type=Path)
    parser.add_argument('--title', required=True)
    parser.add_argument('--artist', default='')
    parser.add_argument('--lang', default='en', choices=('en', 'zh', 'zh_hant', 'ko'))
    parser.add_argument('--audio', type=Path, help='render source inside the project (relative to the project root or an absolute local path)')
    parser.add_argument('--font', type=Path, help='one local TTF for all roles')
    parser.add_argument('--font-size', type=int, help='explicit raster size in pixels (default: auto near 12 px)')
    parser.add_argument('--font-license', default='', help='font license identifier or name for atlas metadata')
    parser.add_argument('--text', action='append', default=[], help='extra literal text for the glyph atlas')
    args = parser.parse_args()
    try:
        build_data(args.project, args.title, args.artist, args.lang, args.font, args.font_size,
                   args.font_license, ''.join(args.text), args.audio)
    except (OSError, ValueError, KeyError, TypeError, struct.error) as error:
        parser.exit(1, f'Data assembly failed: {error}\n')


if __name__ == '__main__':
    main()
