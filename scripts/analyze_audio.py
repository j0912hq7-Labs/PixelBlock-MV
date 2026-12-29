"""Measure audio energy, frequency bands, onsets and an estimated beat grid locally.

Outputs per-20ms RMS, spectral flux and 24 log-spaced
bands, plus estimated onsets, tempo candidates, a steady beat grid with a
snapped variant, assumed-4/4 downbeats, per-bar energy and tempo-drift windows.

Everything under "tempo" and "beats" is an estimate for cutting on the beat. Verify the
BPM and the downbeat by listening before cutting, and review any listed drift windows.
"""
import argparse
import json
import math
from pathlib import Path

import numpy as np

from local_tools import command, executable

RATE, HOP, SIZE = 22050, 441, 2048          # 50 feature frames per second
BPM_MIN, BPM_MAX, BPM_PRIOR = 60.0, 200.0, 120.0


def decode(source, ffmpeg):
    output = command([ffmpeg, '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', str(source),
                      '-map', '0:a:0', '-vn', '-ac', '1',
                      '-ar', str(RATE), '-f', 'f32le', 'pipe:1'])
    samples = np.frombuffer(output, dtype='<f4').astype(np.float64)
    if not samples.size:
        raise ValueError('The audio contains no decodable samples')
    if not np.isfinite(samples).all():
        raise ValueError('The audio contains invalid samples')
    return samples


def features(samples):
    times = np.arange(0, len(samples), HOP)
    padded = np.pad(samples, (SIZE // 2, SIZE))
    window = np.hanning(SIZE)
    frequency = np.fft.rfftfreq(SIZE, 1 / RATE)
    edges = np.geomspace(40, 10000, 25)
    band_matrix = np.zeros((len(frequency), 24))
    for j in range(24):
        selected = (frequency >= edges[j]) & (frequency < edges[j + 1])
        if selected.any():
            band_matrix[selected, j] = 1 / selected.sum()
    rms = np.zeros(len(times))
    flux = np.zeros(len(times))
    bands = np.zeros((len(times), 24))
    previous = np.zeros(len(frequency))
    chunk = 1024
    for start in range(0, len(times), chunk):
        index = times[start:start + chunk, None] + np.arange(SIZE)[None, :]
        frames = padded[index]
        rms[start:start + chunk] = np.sqrt(np.mean(frames * frames, axis=1))
        spectrum = np.abs(np.fft.rfft(frames * window, axis=1))
        compressed = np.log1p(spectrum)
        shifted = np.vstack([previous[None, :], compressed[:-1]])
        flux[start:start + chunk] = np.maximum(compressed - shifted, 0).sum(axis=1)
        previous = compressed[-1]
        bands[start:start + chunk] = compressed @ band_matrix

    def normalized(array):
        scale = np.quantile(array, .98, axis=0)
        return np.clip(array / np.maximum(scale, 1e-9), 0, 1)

    return times / RATE, normalized(rms), normalized(flux), normalized(bands), edges


def detect_onsets(flux, times):
    onsets = []
    gap = int(.15 * RATE / HOP)
    last = -gap
    for i in range(1, len(flux) - 1):
        local = flux[max(0, i - 25):min(len(flux), i + 26)]
        if (flux[i] > .25 and flux[i] > np.median(local) * 1.7
                and flux[i] >= flux[i - 1] and flux[i] > flux[i + 1]
                and i - last >= gap):
            onsets.append(round(float(times[i]), 3))
            last = i
    return onsets


def onset_envelope(flux):
    """Flux with its slow trend removed, so autocorrelation sees the rhythm, not the dynamics."""
    width = min(len(flux), 25)
    kernel = np.ones(width) / width
    trend = np.convolve(flux, kernel, mode='same')
    envelope = np.maximum(flux - trend, 0)
    return envelope


def tempo_candidates(envelope):
    fps = RATE / HOP
    n = len(envelope)
    if n < int(fps * 4) or not envelope.any():
        return []
    centered = envelope - envelope.mean()
    size = 1 << (2 * n - 1).bit_length()
    spectrum = np.fft.rfft(centered, size)
    acf = np.fft.irfft(spectrum * np.conj(spectrum), size)[:n]
    acf = acf / max(acf[0], 1e-9)
    lag_min = int(np.floor(60 * fps / BPM_MAX))
    lag_max = int(np.ceil(60 * fps / BPM_MIN))
    lags = np.arange(lag_min, min(lag_max, n - 1) + 1)
    bpms = 60 * fps / lags
    prior = np.exp(-0.5 * (np.log2(bpms / BPM_PRIOR) / 1.0) ** 2)
    score = acf[lags] * prior
    candidates = []
    order = np.argsort(score)[::-1]
    for i in order:
        bpm = float(bpms[i])
        if any(abs(bpm - c['bpm']) / c['bpm'] < .04 for c in candidates):
            continue
        # refine lag with a parabolic fit over neighbours, for a fractional period
        lag = lags[i]
        if 1 <= i < len(lags) - 1:
            y0, y1, y2 = acf[lags[i - 1]], acf[lag], acf[lags[i + 1]]
            denominator = (y0 - 2 * y1 + y2)
            offset = 0.5 * (y0 - y2) / denominator if abs(denominator) > 1e-12 else 0.0
            lag = lag + float(np.clip(offset, -0.5, 0.5))
        candidates.append({'bpm': round(60 * fps / lag, 2), 'score': round(float(score[i]), 4),
                           'acf': round(float(acf[lags[i]]), 4)})
        if len(candidates) == 5:
            break
    return candidates


def beat_phase(envelope, period_frames):
    """Phase (in frames) whose comb of beats collects the most onset energy."""
    n = len(envelope)
    steps = max(int(round(period_frames * 8)), 8)
    best, best_score = 0.0, -1.0
    for k in range(steps):
        phase = period_frames * k / steps
        positions = np.arange(phase, n - 1, period_frames)
        low = np.floor(positions).astype(int)
        frac = positions - low
        values = envelope[low] * (1 - frac) + envelope[np.minimum(low + 1, n - 1)] * frac
        score = values.sum()
        if score > best_score:
            best, best_score = phase, score
    return best, best_score


def grid_metrics(grid, events, period_seconds, tolerance=0.035, prefix=''):
    """How well a candidate grid explains a list of event times (onsets, or lyric line starts).

    hit_rate: share of events within `tolerance` of a grid point. chance: what a random event would
    score (2 * tolerance / period). lift = hit_rate / chance: about 1 means the events do not confirm
    this grid at all; 2 or more means they clearly sit on it. coverage: share of grid points that have
    an event. lift is comparable across tempi; hit_rate alone favours denser grids."""
    if not len(grid) or not len(events):
        return {prefix + 'hit_rate': 0.0, prefix + 'coverage': 0.0, prefix + 'chance': 0.0, prefix + 'lift': 0.0}
    grid = np.asarray(grid, dtype=float)
    events = np.asarray(events, dtype=float)
    def nearest(value, sorted_reference):
        right = np.searchsorted(sorted_reference, value)
        left_point = sorted_reference[np.maximum(right - 1, 0)]
        right_point = sorted_reference[np.minimum(right, len(sorted_reference) - 1)]
        return np.minimum(np.abs(value - left_point), np.abs(value - right_point))

    nearest_point = nearest(events, grid)
    nearest_event = nearest(grid, events)
    hit_rate = float((nearest_point <= tolerance).mean())
    coverage = float((nearest_event <= tolerance).mean())
    chance = min(1.0, 2 * tolerance / period_seconds)
    return {prefix + 'hit_rate': round(hit_rate, 3), prefix + 'coverage': round(coverage, 3),
            prefix + 'chance': round(chance, 3), prefix + 'lift': round(hit_rate / max(chance, 1e-9), 2)}


def read_line_starts(path):
    """Line start times from a lyrics-timing JSON (any schema with lines[].start, or a flat list)."""
    data = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    lines = data.get('lines', data) if isinstance(data, dict) else data
    starts = []
    for line in lines:
        if isinstance(line, dict):
            for key in ('start', 'begin', 't'):
                if key in line and line[key] is not None:
                    starts.append(float(line[key]))
                    break
        elif isinstance(line, (int, float)):
            starts.append(float(line))
    return sorted(starts)


def relations(candidates):
    """Octave and dotted relations between candidates, so the person can reason about them."""
    notes = []
    for a in candidates:
        for b in candidates:
            if a is b:
                continue
            for factor, name in ((2, '2x'), (1.5, '1.5x'), (3, '3x'), (4 / 3, '4/3x')):
                if abs(a['bpm'] - b['bpm'] * factor) / a['bpm'] < .01:
                    notes.append(f"{a['bpm']} ≈ {name} {b['bpm']}")
    return notes


def snap_beats(grid, envelope, period_frames, times):
    fps = RATE / HOP
    radius = max(int(round(period_frames * .12)), 1)
    snapped = []
    for t in grid:
        i = int(round(t * fps))
        lo, hi = max(0, i - radius), min(len(envelope), i + radius + 1)
        if hi <= lo:
            snapped.append(round(float(t), 3))
            continue
        j = lo + int(np.argmax(envelope[lo:hi]))
        if envelope[j] > .15 and envelope[j] >= envelope[min(i, len(envelope) - 1)] * 1.05:
            snapped.append(round(float(times[j]), 3))
        else:
            snapped.append(round(float(t), 3))
    return snapped


def downbeat_offset(grid, bands, rms, times):
    """Of the four beat phases in an assumed 4/4 bar, the one with the strongest low end and level."""
    fps = RATE / HOP
    low = bands[:, :6].mean(axis=1)
    scores = []
    for offset in range(4):
        picks = [int(round(t * fps)) for t in grid[offset::4]]
        picks = [i for i in picks if 0 <= i < len(low)]
        if not picks:
            scores.append(0.0)
            continue
        scores.append(float(np.mean(low[picks]) + 0.5 * np.mean(rms[picks])))
    scores = np.array(scores)
    offset = int(np.argmax(scores))
    spread = float(scores.max() - np.median(scores))
    confidence = float(np.clip(spread / max(scores.max(), 1e-9) * 3, 0, 1))
    return offset, round(confidence, 3)


def drift_windows(envelope, bpm, duration, window_seconds=30.0):
    fps = RATE / HOP
    out = []
    step = int(window_seconds * fps)
    for start in range(0, len(envelope) - step // 2, step):
        segment = envelope[start:start + step]
        if len(segment) < int(fps * 8) or segment.max() <= 0:
            continue
        candidates = tempo_candidates(segment)
        if not candidates:
            continue
        # compare against bpm or its octave relatives
        local = candidates[0]['bpm']
        relatives = [bpm, bpm * 2, bpm / 2, bpm * 1.5, bpm / 1.5, bpm * 4 / 3, bpm * 3 / 4]
        deviation = min(abs(local - r) / r for r in relatives) * 100
        if deviation > 2.0:
            out.append({'start': round(start / fps, 2), 'end': round(min((start + step) / fps, duration), 2),
                        'local_bpm': local, 'deviation_pct': round(deviation, 1)})
    return out


def analyze(source, output, ffmpeg, bpm_override=None, lyrics=None, downbeat_override=None):
    line_starts = read_line_starts(lyrics) if lyrics else []
    samples = decode(source, ffmpeg)
    duration = len(samples) / RATE
    times, rms, flux, bands, edges = features(samples)
    onsets = detect_onsets(flux, times)
    envelope = onset_envelope(flux)
    candidates = tempo_candidates(envelope)
    fps = RATE / HOP

    tempo = {'bpm': None, 'confidence': 0.0, 'candidates': candidates,
             'method': 'autocorrelation of spectral flux, log-normal prior centred on 120 BPM; '
                       'octave errors (x2, /2, x1.5) are possible: choose by listening',
             'is_estimate': True}
    beats = {'grid': [], 'snapped': [], 'downbeats': [], 'period_seconds': None, 'phase_seconds': None,
             'meter_assumed': '4/4', 'downbeat_offset': None, 'downbeat_confidence': 0.0,
             'drift_windows': [], 'is_estimate': True}
    bars = []
    # score every candidate's phase-fitted grid against the onsets, then rank by ACF x fit
    for candidate in candidates:
        period = 60 * fps / candidate['bpm']
        period_seconds = 60 / candidate['bpm']
        phase, _ = beat_phase(envelope, period)
        grid = np.arange(phase, len(envelope), period) / fps
        grid = grid[grid < duration]
        candidate.update(grid_metrics(grid, onsets, period_seconds, 0.035, 'onset_'))
        if line_starts:
            offset, _ = downbeat_offset(grid, bands, rms, times)
            candidate.update(grid_metrics(grid, line_starts, period_seconds, 0.06, 'lyric_beat_'))
            candidate.update(grid_metrics(grid[offset::4], line_starts, 4 * period_seconds, 0.08, 'lyric_bar_'))
        evidence = candidate['onset_lift']
        if line_starts:
            evidence = max(evidence, candidate['lyric_beat_lift'], candidate['lyric_bar_lift'])
        candidate['combined'] = round(candidate['score'] * (0.5 + 0.5 * min(evidence, 2.0) / 2.0), 4)
    candidates.sort(key=lambda c: c['combined'], reverse=True)
    tempo['relations'] = relations(candidates)
    tempo['reading'] = ('onset_lift / lyric_*_lift near 1.0 = the events do not confirm that grid; 2.0+ = they sit on it. '
                        'When every candidate is near 1.0 the song has little percussive evidence: confirm the BPM with '
                        'the person on a beat-check preview, then re-run with --bpm.')
    estimate = candidates[0] if candidates and candidates[0]['combined'] > 0 else None
    bpm = bpm_override or (estimate['bpm'] if estimate else None)
    if bpm:
        if candidates and not bpm_override:
            top = candidates[0]['combined']
            runner = candidates[1]['combined'] if len(candidates) > 1 else 0.0
            tempo['confidence'] = round(float(np.clip((top - runner) / max(top, 1e-9), 0, 1)), 3)
        else:
            tempo['confidence'] = 1.0 if bpm_override else 0.0
        tempo['bpm'] = round(float(bpm), 2)
        tempo['bpm_source'] = 'override' if bpm_override else 'estimate'
        period = 60 * fps / bpm
        phase, _ = beat_phase(envelope, period)
        grid = np.arange(phase, len(envelope), period) / fps
        grid = grid[grid < duration]
        beats['grid'] = [round(float(t), 3) for t in grid]
        beats['snapped'] = snap_beats(grid, envelope, period, times)
        beats['period_seconds'] = round(60 / bpm, 5)
        beats['phase_seconds'] = round(float(phase / fps), 3)
        offset, confidence = downbeat_offset(grid, bands, rms, times)
        if downbeat_override is not None:
            offset, confidence = downbeat_override % 4, 1.0
            beats['downbeat_source'] = 'override'
        beats['downbeat_offset'] = offset
        beats['downbeat_confidence'] = confidence
        beats['downbeats'] = beats['grid'][offset::4]
        beats['drift_windows'] = drift_windows(envelope, bpm, duration)
        bar_starts = grid[offset::4]
        for i, t in enumerate(bar_starts):
            end = bar_starts[i + 1] if i + 1 < len(bar_starts) else duration
            lo = min(len(rms) - 1, int(t * fps))
            hi = max(int(end * fps), lo + 1)
            bars.append({'i': i, 't': round(float(t), 3), 'end': round(float(end), 3),
                         'rms': round(float(rms[lo:hi].mean()), 4),
                         'flux': round(float(flux[lo:hi].mean()), 4)})

    frames = [{'t': round(float(t), 3), 'rms': round(float(rms[i]), 4), 'flux': round(float(flux[i]), 4),
               'bands': np.round(bands[i], 4).tolist()} for i, t in enumerate(times)]
    data = {'schema': 'pixelblock-audio-features-v2', 'source': Path(source).name,
            'duration': round(duration, 6), 'hop_seconds': HOP / RATE,
            'band_edges_hz': edges.round(2).tolist(),
            'onsets': onsets, 'onsets_are_estimates': True,
            'tempo': tempo, 'beats': beats, 'bars': bars, 'frames': frames,
            'verify': 'Listen to a few bars and confirm the BPM, downbeat and any reported drift before cutting.'}
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    summary = {'duration': data['duration'], 'frames': len(frames), 'onsets': len(onsets),
               'bpm': tempo['bpm'], 'bpm_confidence': tempo['confidence'],
               'candidates': [c['bpm'] for c in candidates],
               'beats': len(beats['grid']), 'downbeat_offset': beats['downbeat_offset'],
               'downbeat_confidence': beats['downbeat_confidence'],
               'drift_windows': len(beats['drift_windows']), 'output': str(output)}
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('audio', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--bpm', type=float, default=None,
                        help='use this BPM (verified by ear) instead of the estimate; the grid is still phase-fitted')
    parser.add_argument('--lyrics', type=Path, default=None,
                        help='lyrics-timing JSON (lines[].start): line starts are scored against each tempo candidate')
    parser.add_argument('--downbeat-offset', type=int, choices=range(4),
                        help='grid index (0-3) of the first bar downbeat, confirmed by ear on the beat-check preview')
    parser.add_argument('--ffmpeg', help='local FFmpeg executable (default: PIXELBLOCK_FFMPEG or PATH)')
    args = parser.parse_args()
    if args.bpm is not None and (not math.isfinite(args.bpm) or not 1 <= args.bpm <= 600):
        parser.error('--bpm must be between 1 and 600')
    if args.output.resolve() in (args.audio.resolve(), args.lyrics.resolve() if args.lyrics else None):
        parser.error('Use a separate output file')
    try:
        analyze(args.audio.resolve(strict=True), args.output.resolve(), executable('ffmpeg', args.ffmpeg), args.bpm,
                args.lyrics.resolve(strict=True) if args.lyrics else None, args.downbeat_offset)
    except (OSError, ValueError) as error:
        parser.exit(1, f'{error}\n')
