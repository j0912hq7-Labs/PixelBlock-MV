"""Align original lyrics to local word hints, with optional corrections in a JSON file."""

import argparse
import wave
from pathlib import Path

import numpy as np

from asr_words import read_pcm
from lyric_input import SCHEMA, load_json, parse_lyrics, save_json, seconds, validate_lines


def hangul_parts(char):
    index = ord(char) - 0xAC00
    return (index // 588, index % 588 // 28, index % 28) if 0 <= index < 11172 else None


def similarity(a, b):
    if a.casefold() == b.casefold():
        return 1.0
    x, y = hangul_parts(a), hangul_parts(b)
    if x is None or y is None:
        return -0.6
    score = 0.35 * (x[0] == y[0]) + 0.4 * (x[1] == y[1]) + 0.15 * (x[2] == y[2])
    return score if score >= 0.4 else -0.6


def match_characters(lyrics, recognized):
    n, m = len(lyrics), len(recognized)
    gap = -0.45
    trace = np.zeros((n + 1, m + 1), dtype=np.uint8)
    trace[1:, 0] = 1
    trace[0, 1:] = 2
    previous = gap * np.arange(m + 1)
    current = np.empty(m + 1)
    for i, char in enumerate(lyrics, 1):
        current[0] = gap * i
        for j, other in enumerate(recognized, 1):
            scores = (previous[j - 1] + similarity(char, other), previous[j] + gap, current[j - 1] + gap)
            step = max(range(3), key=scores.__getitem__)
            trace[i, j] = step
            current[j] = scores[step]
        previous, current = current, previous
    matches = {}
    i, j = n, m
    while i or j:
        step = trace[i, j]
        if step == 0:
            if similarity(lyrics[i - 1], recognized[j - 1]) > 0:
                matches[i - 1] = j - 1
            i -= 1
            j -= 1
        elif step == 1:
            i -= 1
        else:
            j -= 1
    return matches


def recognized_chars(asr, duration):
    result = []
    for segment in asr:
        for word in segment['words']:
            start = seconds(word['start'], 'ASR word start')
            end = min(duration, seconds(word['end'], 'ASR word end'))
            chars = [char for char in word['w'] if char.isalnum()]
            if not chars or end <= start:
                continue
            step = (end - start) / len(chars)
            result.extend((char, start + step * k, start + step * (k + 1)) for k, char in enumerate(chars))
    return result


def vocal_flux(samples):
    padded = np.pad(samples, (0, 512))
    frames = np.lib.stride_tricks.sliding_window_view(padded, 512)[::160]
    magnitude = np.abs(np.fft.rfft(frames * np.hanning(512), axis=1))[:, 4:140]
    logged = np.log1p(30 * magnitude)
    flux = np.r_[0, np.maximum(0, np.diff(logged, axis=0)).sum(axis=1)]
    return flux, np.sqrt((magnitude ** 2).mean(axis=1))


def nearest_onset(t, flux, radius=0.22):
    lo = max(0, round((t - radius) * 100))
    hi = min(len(flux), round((t + radius) * 100) + 1)
    times = np.arange(lo, hi) / 100
    scores = flux[lo:hi] * (1 - np.abs(times - t) / (radius * 1.6))
    return float(times[np.argmax(scores)]) if scores.size and scores.max() > 0 else t


def interpolate(words, anchors, duration):
    chosen = {-1: 0.0, len(words): duration, **anchors}
    ordered = sorted(chosen.items())
    for (left, start), (right, end) in zip(ordered, ordered[1:]):
        if end < start or (left >= 0 and end <= start) or (end == start and right > left + 1):
            raise ValueError('Corrected word starts must increase and fit inside the vocal track')
        if left >= 0:
            words[left]['start'] = start
        guesses = [(i, words[i]['start']) for i in range(left + 1, right)]
        last = start
        accepted = [(left, start)]
        for index, value in guesses:
            if value is not None and last + 0.01 < value < end - 0.01:
                accepted.append((index, value))
                last = value
        accepted.append((right, end))
        for (first, t0), (stop, t1) in zip(accepted, accepted[1:]):
            weights = [max(1, sum(c.isalnum() for c in word['w'])) for word in words[max(0, first):stop]]
            advance = weights[0] if first >= 0 and weights else 0
            total = sum(weights)
            for i in range(first + 1, stop):
                words[i].update(start=t0 + (t1 - t0) * advance / total, end=None, verified=False)
                advance += max(1, sum(c.isalnum() for c in words[i]['w']))


def align(lines, asr, samples, corrections):
    duration = len(samples) / 16000
    source = recognized_chars(asr, duration)
    words = []
    chars = []
    word_ranges = []
    anchors = {}
    for line in lines:
        offset = len(words)
        line['words'] = [{'w': token, 'start': None, 'end': None, 'verified': False}
                         for token in line['text'].split()]
        correction = corrections.get(str(line['i']), {})
        for index, value in correction.get('words', {}).items():
            word_index = int(index)
            if not 0 <= word_index < len(line['words']):
                raise ValueError(f"Line {line['i']} has no word index {word_index}")
            anchors[offset + word_index] = seconds(value, f"Line {line['i']} word start")
        if 'start' in correction:
            start = seconds(correction['start'], f"Line {line['i']} start")
            if offset in anchors and anchors[offset] < start:
                raise ValueError(f"Line {line['i']} starts after its first corrected word")
            anchors.setdefault(offset, start)
        for word in line['words']:
            begin = len(chars)
            chars.extend(c for c in word['w'] if c.isalnum())
            word_ranges.append(range(begin, len(chars)))
            words.append(word)
    if not words:
        return
    if not source and not anchors:
        raise ValueError('No usable ASR word times. Supply manual timings with align_lyrics.py.')
    matches = match_characters(chars, [c for c, *_ in source])
    flux, rms = vocal_flux(samples)
    for word, positions in zip(words, word_ranges):
        hits = [index for index in positions if index in matches]
        if hits and len(hits) * 2 >= len(positions):
            start = source[matches[hits[0]]][1]
            end = source[matches[hits[-1]]][2]
            step = (end - start) / len(hits)
            estimate = max(0, start - step * (hits[0] - positions.start) * 0.9)
            word.update(start=nearest_onset(estimate, flux),
                        end=end + step * (positions.stop - 1 - hits[-1]) * 0.9, verified=True)
    if not anchors and not any(word['verified'] for word in words):
        raise ValueError('The ASR words did not match the lyrics. Check the audio or use manual timings.')
    for index in anchors:
        words[index].update(end=None, verified=True)
    interpolate(words, anchors, duration)

    loudness = float(np.quantile(rms, 0.9))
    offset = 0
    for line_index, line in enumerate(lines):
        correction = corrections.get(str(line['i']), {})
        end_index = offset + len(line['words'])
        line['start'] = correction.get('start', words[offset]['start'])
        next_line = words[end_index]['start'] if end_index < len(words) else duration
        if line_index + 1 < len(lines):
            next_correction = corrections.get(str(lines[line_index + 1]['i']), {})
            next_line = next_correction.get('start', next_line)
        for i in range(offset, end_index):
            word = words[i]
            next_start = words[i + 1]['start'] if i + 1 < end_index else next_line
            guessed_end = word['end'] or word['start'] + 0.32 * len(word['w']) + 0.2
            word['end'] = max(word['start'], min(guessed_end, next_start))
        last = words[end_index - 1]
        edge = round(last['end'] * 100)
        while edge / 100 < next_line - 0.05 and edge < len(rms) and rms[edge:edge + 12].mean() > loudness * 0.1:
            edge += 1
        proposed = max(last['end'], min(edge / 100, next_line - 0.02))
        line['end'] = correction.get('end', proposed)
        end = seconds(line['end'], f"Line {line['i']} end")
        if any(word['start'] >= end for word in line['words']):
            raise ValueError(f"Line {line['i']} ends at or before one of its word starts")
        for word in line['words']:
            word['start'] = round(word['start'], 3)
            word['end'] = round(min(word['end'], end), 3)
        last['end'] = round(end, 3)
        line['start'] = round(line['start'], 3)
        line['end'] = round(end, 3)
        offset = end_index
    validate_lines(lines, duration)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('lyrics', 'asr', 'vocals', 'out'):
        parser.add_argument(f'--{name}', type=Path, required=True)
    parser.add_argument('--fix', type=Path, help='manual corrections by one-based line and zero-based word index')
    parser.add_argument('--song-id', default='song')
    parser.add_argument('--language', default='en')
    args = parser.parse_args()
    inputs = (args.lyrics, args.asr, args.vocals, args.fix)
    if any(path and args.out.resolve() == path.resolve() for path in inputs):
        parser.error('Use a separate output file')
    try:
        lines = parse_lyrics(args.lyrics)
        asr = load_json(args.asr)
        fixes = load_json(args.fix) if args.fix else {}
        align(lines, asr, read_pcm(args.vocals), fixes)
        save_json(args.out, {'schema': SCHEMA, 'song_id': args.song_id, 'language': args.language,
                             'source': args.lyrics.name, 'alignment': {'method': 'word hints with vocal onsets'},
                             'lines': lines})
    except (OSError, EOFError, wave.Error, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f'Word alignment failed: {error}\n')
    matched = sum(word['verified'] for line in lines for word in line['words'])
    print(f'{len(lines)} lines and {matched} matched or manually timed words written to {args.out}')


if __name__ == '__main__':
    main()
