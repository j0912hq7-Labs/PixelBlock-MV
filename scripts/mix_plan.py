"""Propose a repeatable mix of block and pixel shots from shared/data.json."""

import argparse
import math
import random
from pathlib import Path

from lyric_input import load_json, save_json, validate_lines


def lyric_spans(lines, duration):
    position = 0.0
    for i, line in enumerate(lines):
        start = min(duration, max(position, line['start']))
        if i == 0 and start <= 1.2:
            start = position
        if start > position:
            yield position, start, None
        end = min(duration, line['end'])
        if i + 1 < len(lines):
            next_start = min(duration, lines[i + 1]['start'])
            if round(next_start - end, 3) <= 1.2:
                end = next_start
        elif round(duration - end, 3) <= 0.8:
            end = duration
        if end > start:
            yield start, end, line
        position = max(start, end)
    if duration > position:
        yield position, duration, None


def other(world):
    return 'pixel' if world == 'block' else 'block'


def make_mix(data, seed, target, max_run):
    period, phase, duration = data['beat']['period'], data['beat']['phase'], data['duration']
    if not all(map(math.isfinite, (period, phase, duration))) or period <= 0 or duration <= 0:
        raise ValueError('Data needs a positive beat period and duration')
    validate_lines(data['lines'], duration)
    spans = list(lyric_spans(data['lines'], duration))

    def section(t):
        return next((row['kind'] or 'song' for row in data['sections'] if row['start'] <= t < row['end']), 'song')

    best = None
    for attempt in range(600):
        randomizer = random.Random(seed * 1000 + attempt)
        shots, previous, longest_run = [], {}, 0
        run = 0
        for start, end, line in spans:
            fast = any(word in section(start + 0.1).lower() for word in ('chorus', 'hook', 'bridge', 'drop'))
            lo, hi = (1.7, 2.8) if fast else (2.2, 3.6)
            cuts = [start]
            while end - cuts[-1] > hi:
                requested = cuts[-1] + randomizer.uniform(lo, hi)
                cut = phase + round((requested - phase) / period) * period
                if not lo * 0.8 <= cut - cuts[-1] <= hi:
                    cut = cuts[-1] + lo
                if end - cut < lo * 0.7:
                    break
                cuts.append(cut)
            if line and end - start > 4 and len(cuts) == 1:
                cuts.append((start + end) / 2)
            row_worlds = set()
            for index, (cut, following) in enumerate(zip(cuts, cuts[1:] + [end])):
                text = line['text'] if line else ''
                last_world = shots[-1]['world'] if shots else None
                if not shots:
                    world = 'block'
                elif run >= max_run:
                    world = other(last_world)
                elif line and index == 0 and text in previous:
                    world = other(previous[text])
                elif line and index == len(cuts) - 1 and end - start > 4 and len(row_worlds) == 1:
                    world = other(next(iter(row_worlds)))
                else:
                    world = 'block' if randomizer.random() < target else 'pixel'
                if line and index == 0:
                    previous[text] = world
                row_worlds.add(world)
                run = run + 1 if world == last_world else 1
                longest_run = max(longest_run, run)
                prefix = 'v' if world == 'block' else 'p'
                shots.append({'id': f'{prefix}{len(shots) + 1:02d}', 'start': round(cut, 3), 'end': round(following, 3),
                              'world': world, 'section': section(cut + 0.05), 'line': line['i'] if line else None,
                              'text': text})
        if not shots or any(shot['end'] <= shot['start'] for shot in shots):
            raise ValueError('Shot bounds are closer than the 1 ms output precision')
        total = sum(shot['end'] - shot['start'] for shot in shots)
        block = sum(shot['end'] - shot['start'] for shot in shots if shot['world'] == 'block') / total
        if best is None or abs(block - target) < abs(best['blockShare'] - target):
            best = {'schema': 'pixelblock-mix-plan-v1', 'seed': seed, 'blockShare': block,
                    'longestRun': longest_run, 'shots': shots}
        if abs(block - target) < 0.01 and attempt > 20:
            break
    if abs(best['blockShare'] - target) > 0.04:
        raise ValueError('No plan meets the requested time share and run limit. Adjust --share or --run for this cut.')
    best['blockShare'] = round(best['blockShare'], 3)
    return best


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', type=Path)
    parser.add_argument('--seed', type=int, default=7)
    parser.add_argument('--share', type=float, default=0.5, help='target block-world fraction of running time')
    parser.add_argument('--run', type=int, default=3, help='maximum consecutive shots in one world')
    parser.add_argument('--out', type=Path, default=Path('shared/mix-plan.json'), help='output path relative to the project')
    args = parser.parse_args()
    if args.run < 1 or not 0 <= args.share <= 1:
        parser.error('--run must be positive and --share must be within 0–1')
    data = args.project / 'shared' / 'data.json'
    output = args.project / args.out
    if output.resolve() == data.resolve():
        parser.error('Use a separate output file')
    try:
        plan = make_mix(load_json(data), args.seed, args.share, args.run)
        save_json(output, plan)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f'Mix planning failed: {error}\n')
    print(f"{len(plan['shots'])} shots, block world {plan['blockShare']:.1%}, longest run {plan['longestRun']}")


if __name__ == '__main__':
    main()
