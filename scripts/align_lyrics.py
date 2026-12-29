"""Put the original lyrics on the clock using manual timings or local Whisper DTW output."""

import argparse
import difflib
from pathlib import Path
from zipfile import BadZipFile

from lyric_input import SCHEMA, load_json, parse_lyrics, save_json, seconds, validate_lines


def manual(lines, timings):
    if not isinstance(timings, list) or len(timings) != len(lines):
        raise ValueError(f'Expected a JSON array with one timing object for each of the {len(lines)} lyric lines')
    for line, timing in zip(lines, timings):
        if not isinstance(timing, dict):
            raise ValueError(f"Line {line['i']} timing must be an object with start and end")
        line.update(start=timing.get('start'), end=timing.get('end'), verified=True)
    validate_lines(lines)
    for line, timing in zip(lines, timings):
        words = line['text'].split()
        values = timing.get('words', [None] * len(words))
        if not isinstance(values, list) or len(values) != len(words):
            raise ValueError(f"Line {line['i']} needs {len(words)} word starts or no words field")
        starts = [seconds(value, f"Line {line['i']} word start") for value in values if value is not None]
        if starts and (starts[0] < line['start'] or starts[-1] >= line['end']
                       or any(right <= left for left, right in zip(starts, starts[1:]))):
            raise ValueError(f"Line {line['i']} word starts must increase within the line's time span")
        line['words'] = [{'w': word, 'start': start, 'end': None, 'verified': start is not None}
                         for word, start in zip(words, values)]
    return {'method': 'manual'}


def token_start(token):
    dtw = token.get('t_dtw', -1)
    return dtw / 100 if dtw >= 0 else token['offsets']['from'] / 1000


def match_dtw(lines, asr, features):
    tokens = [token for segment in asr['transcription'] for token in segment['tokens']
              if not token['text'].startswith('[_') and not token['text'].lstrip().startswith('*')]
    recognized = []
    for index, token in enumerate(tokens):
        start = token_start(token)
        next_start = token_start(tokens[index + 1]) if index + 1 < len(tokens) else token['offsets']['to'] / 1000
        end = min(next_start, start + 0.8) if next_start > start else start + 0.05
        chars = [char for char in token['text'] if char.isalnum()]
        for k, char in enumerate(chars):
            step = (end - start) / len(chars)
            recognized.append((char.casefold(), start + step * k, start + step * (k + 1)))
    lyrics = []
    for line in lines:
        line['words'] = [{'w': word, 'start': None, 'end': None, 'verified': False}
                         for word in line['text'].split()]
        for word in line['words']:
            lyrics.extend((char.casefold(), line, word) for char in word['w'] if char.isalnum())
    matcher = difflib.SequenceMatcher(None, [c for c, *_ in lyrics], [c for c, *_ in recognized], autojunk=False)
    for left, right, length in matcher.get_matching_blocks():
        for (_, line, word), (_, start, end) in zip(lyrics[left:left + length], recognized[right:right + length]):
            if word['start'] is None:
                word['start'] = round(start, 3)
            word['end'] = round(end, 3)
            if 'start' not in line:
                line['start'] = round(start, 3)
            line['end'] = round(end, 3)

    hop, frames = features['hop_seconds'], features['frames']
    bands = [frame['bands'] for frame in frames] if isinstance(frames, list) else frames['bands']
    if not bands or hop <= 0:
        raise ValueError('Audio features must contain a positive hop and nonempty band frames')

    def vocal_at(t):
        return sum(bands[min(max(round(t / hop), 0), len(bands) - 1)][8:17])

    missing, checked = [], []
    for line in lines:
        if 'start' not in line:
            line.update(start=None, end=None, verified=False)
            missing.append(line['i'])
            continue
        start = line['start']
        pre = [vocal_at(start - 0.20 + j * hop) for j in range(max(1, int(0.15 / hop)))]
        window = [vocal_at(start - 0.06 + j * hop) for j in range(int(0.12 / hop) + 1)]
        rise = max(window) / max(sum(pre) / len(pre), 1e-6)
        line.update(vocal_rise_ratio=round(rise, 2), verified=rise >= 1.25)
        if line['verified']:
            checked.append(line['i'])
    for line, following in zip(lines, lines[1:]):
        if line['start'] is not None and following['start'] is not None:
            line['end'] = min(line['end'], following['start'])
    if not missing:
        validate_lines(lines, features.get('duration'))
    return {'method': 'Whisper DTW character matching with a vocal-band energy check',
            'line_level_verified': 'estimated', 'word_level_verified': False,
            'checked_lines': checked, 'checked_share': round(len(checked) / max(len(lines), 1), 2),
            'unmatched_lines': missing}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lyrics', type=Path, required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--timings', type=Path, help='JSON array of manual line times in seconds')
    source.add_argument('--asr', type=Path, help='full JSON exported by a local whisper-cli run with DTW enabled')
    parser.add_argument('--features', type=Path, help='audio-features.json (required with --asr)')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--keywords', type=Path, help='optional JSON mapping of line text to a list of keywords')
    parser.add_argument('--song-id', default='song')
    parser.add_argument('--language', default='en')
    args = parser.parse_args()
    if args.asr and not args.features:
        parser.error('--asr requires --features')
    inputs = (args.lyrics, args.timings, args.asr, args.features, args.keywords)
    if any(path and args.out.resolve() == path.resolve() for path in inputs):
        parser.error('Use a separate output file')
    try:
        lines = parse_lyrics(args.lyrics)
        keywords = load_json(args.keywords) if args.keywords else {}
        if args.timings:
            report = manual(lines, load_json(args.timings))
            if args.features:
                validate_lines(lines, load_json(args.features).get('duration'))
        else:
            report = match_dtw(lines, load_json(args.asr), load_json(args.features))
        for line in lines:
            line['keywords'] = keywords.get(line['text'], [])
        save_json(args.out, {'schema': SCHEMA, 'song_id': args.song_id, 'language': args.language,
                             'source': args.lyrics.name, 'alignment': report, 'lines': lines})
    except (OSError, BadZipFile, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f'Lyric alignment failed: {error}\n')
    if report.get('unmatched_lines'):
        parser.exit(1, f"Review unmatched lines {report['unmatched_lines']} in {args.out}\n")
    print(f'{len(lines)} lyric lines written to {args.out}')


if __name__ == '__main__':
    main()
