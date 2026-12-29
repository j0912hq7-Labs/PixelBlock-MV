"""Use audio features and lyric sections to propose a beat-based shot plan."""

import argparse
import math
import re
from bisect import bisect_left
from pathlib import Path

from lyric_input import load_json, save_json, validate_lines

DEFAULT_CFG = {
    'slow_s': 6.5, 'fast_s': 2.0,
    'section_stage': {'intro': 'entry', 'verse': 'entry', 'pre': 'escalation', 'chorus': 'peak', 'bridge': 'release', 'solo': 'release', 'outro': 'aftertaste'},
    'min_beats': 3, 'max_beats': 11,
    'stage_energy_default': {'entry': 0.2, 'escalation': 0.5, 'peak': 0.85, 'release': 0.35, 'aftertaste': 0.15}, 'stage_blend': 0.4,
    # Section averages give precedence to the range for the section's role. Energy mode maps energy directly to shot length.
    'pacing_mode': 'energy', 'min_shot_s': 1.5, 'max_shot_s': 6.0,
    'section_avg': {'intro': [3.0, 5.0], 'verse': [3.0, 5.0], 'pre': [2.5, 4.0], 'chorus': [1.5, 3.0], 'bridge': [3.0, 5.0], 'solo': [3.0, 5.0], 'outro': [3.0, 6.0]},
}
STAGE_MOOD = {  # per arc stage; the song mood shifts the 'peak' and 'release' words
    'entry': 'calm', 'escalation': 'hopeful', 'peak': 'driven', 'release': 'bittersweet', 'aftertaste': 'fading'}
PEAK_BY_SONG = {'calm': 'hopeful', 'lonely': 'bittersweet', 'hopeful': 'euphoric', 'warm': 'warm', 'driven': 'driven',
                'bittersweet': 'bittersweet', 'euphoric': 'euphoric', 'fading': 'fading'}
STATE = {  # enter/exit looks per stage (plain words the shot list can cite)
    'entry': ('empty/dusk', 'settled/dusk'), 'escalation': ('settled/dusk', 'charged/night'), 'peak': ('charged/night', 'built/night'),
    'release': ('built/night', 'quiet/neon'), 'aftertaste': ('quiet/neon', 'lights-out')}


def lerp(a, b, k): return a + (b - a) * k
def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))


def norm(vals):
    if not vals:
        return []
    lo, hi = min(vals), max(vals)
    return [0.0 if hi - lo < 1e-9 else (v - lo) / (hi - lo) for v in vals]


def base_name(s):
    return re.sub(r'\d+$', '', s)


def rebalance(secs, cfg, band=0.15, window=4):
    """Move one beat between shots of a section until no 4 consecutive shots sit inside one +-15 % length band (R17).
    A move is kept only when it really breaks that window; neighbours are tried first, then any other shot of the same section."""
    flat = [(si, i) for si, s in enumerate(secs) for i in range(len(s['draft_beats']))]
    get = lambda f: secs[f[0]]['draft_beats'][f[1]]
    def put(f, v): secs[f[0]]['draft_beats'][f[1]] = v
    def uniform(a):
        ls = [get(f) for f in flat[a:a + window]]
        if None in ls: return False
        m = sum(ls) / window
        return all(abs(l - m) / m <= band for l in ls)
    for _ in range(40):
        bad = next((a for a in range(len(flat) - window + 1) if uniform(a)), None)
        if bad is None: break
        fixed = False
        for j in (bad + 2, bad + 1, bad + 3, bad):
            fj = flat[j]
            if get(fj) is None: continue
            order = [o for o in (j + 1, j - 1) if 0 <= o < len(flat)] + sorted((o for o in range(len(flat)) if o not in (j, j + 1, j - 1)), key=lambda q: -(get(flat[q]) or 0))
            for o in order:
                fo = flat[o]
                if fo[0] != fj[0] or get(fo) is None or get(fo) - 1 < cfg['min_beats']: continue
                put(fj, get(fj) + 1); put(fo, get(fo) - 1)
                if not uniform(bad):
                    fixed = True; break
                put(fj, get(fj) - 1); put(fo, get(fo) + 1)
            if fixed: break
        if not fixed: break


def uniform_window(secs_list, band=0.15):
    """R17: the lengths all sit inside one +-band around their mean"""
    m = sum(secs_list) / len(secs_list)
    return m > 0 and max(abs(x - m) for x in secs_list) / m <= band


def r17_windows(lengths, window=4, band=0.15):
    return [a for a in range(len(lengths) - window + 1) if uniform_window(lengths[a:a + window], band)]


def plan_section_lengths(B, P, lo, hi, minb, maxb, tg, hist_ms, first_extra=0.0, band=0.15, window=4):
    """Choose whole-beat shot lengths for one section of B beats.
    * the shot count n is chosen so the section MEAN sits inside [lo, hi] seconds (closest to the energy-driven mean target tg);
    * the lengths come from a dynamic-programming search over every split of B into n lengths in [minb, maxb]: cost = distance to the energy target per position,
      plus a hard penalty for any window of 4 consecutive shots (the previous section's last shots included: hist_ms) that sits inside one +-15 % band (R17),
      plus a small one for near-uniform windows (+-20 %) and for equal neighbours, so lengths really vary (by 2+ beats where the section allows) instead of by one beat;
    * a section whose duration lies in the gap between avg_max and 2*avg_min (no whole number of shots averages inside the range) returns a note and the nearest count.
    Returns (lengths in beats, note or None, number of R17 windows left)."""
    total_s = B * P + first_extra
    maxb = min(maxb, max(minb + 2, int(1.4 * hi / P)))             # a shot of one kind may exceed the section's range by 40 % at most (keeps the search small and the lengths plausible)
    feas = [n for n in range(1, B // minb + 1) if n * minb <= B <= n * maxb]
    if not feas:
        return [B], ('section shorter than one minimum shot' if B < minb else 'no whole-beat split fits the shot length limits'), 0
    ok = [n for n in feas if lo - 1e-9 <= total_s / n <= hi + 1e-9]
    note = None
    if ok:
        cand = ok
    else:
        dist = lambda n: max(lo - total_s / n, total_s / n - hi, 0.0)
        best = min(dist(n) for n in feas)
        cand = [n for n in feas if abs(dist(n) - best) < 1e-9]
        note = (f"infeasible: {total_s:.2f} s cannot be split into whole shots averaging {lo:g}-{hi:g} s; using {cand[0]} shot(s) = {total_s / cand[0]:.2f} s each "
                f"(between avg_max and 2 * avg_min no shot count fits)")
    mt = sum(tg[:B]) / max(1, B)                                   # mean target length in beats
    cand.sort(key=lambda n: abs(B / n - mt))
    PEN = 1000.0
    results = []
    for n in cand:
        memo = {}

        def go(i, rem, last):
            if i == n:
                return (0.0, ()) if rem == 0 else (float('inf'), ())
            key = (i, rem, last)
            if key in memo:
                return memo[key]
            best = (float('inf'), ())
            left = n - i - 1
            for l in range(minb, maxb + 1):
                r = rem - l
                if r < left * minb or r > left * maxb:
                    continue
                sec_l = int(round((l * P + (first_extra if i == 0 else 0.0)) * 1000))
                t = max(1.0, tg[B - rem])
                c = ((l - t) / t) ** 2
                if last and last[-1] == sec_l:
                    c += 0.05
                w = (last + (sec_l,))[-window:]
                if len(w) == window:
                    m = sum(w) / window
                    dev = max(abs(x - m) for x in w) / m
                    c += PEN if dev <= band else (0.15 if dev <= band + 0.05 else 0.0)
                sub_c, sub_l = go(i + 1, r, (last + (sec_l,))[-(window - 1):])
                if c + sub_c < best[0]:
                    best = (c + sub_c, (l,) + sub_l)
            memo[key] = best
            return best
        cost, lens = go(0, B, tuple(hist_ms[-(window - 1):]))
        if lens:
            results.append((int(cost // PEN), cost % PEN + 0.3 * ((B / n - mt) / max(1.0, mt)) ** 2, n, list(lens)))
            if cost < PEN:
                break                                              # the count closest to the energy target already avoids every uniform window
    if not results:
        return [B], 'no whole-beat split found', 0
    viol, _, n, lens = min(results, key=lambda r: (r[0], r[1]))
    return lens, note, viol


def build(feat, lyr, cfg, mood_override=None, gap=8.0):
    P, PH = feat['beats']['period_seconds'], feat['beats']['phase_seconds']
    if P is None or PH is None or P <= 0:
        raise ValueError('Audio features need a valid beat grid. Run analyze_audio.py with --bpm if tempo is unavailable.')
    off = int(feat['beats'].get('downbeat_offset') or 0)
    dur = feat['duration']
    validate_lines(lyr['lines'], dur)
    bars = feat['bars']
    en_raw = [0.7 * b['rms'] + 0.3 * b['flux'] for b in bars]
    en = norm(en_raw)
    ons = sorted(feat.get('onsets', []))
    dens_raw = []
    for b in bars:
        dens_raw.append(bisect_left(ons, b['end']) - bisect_left(ons, b['t']))
    dn = norm(dens_raw)
    bar_rows = [{'i': b['i'], 't0': round(b['t'], 3), 't1': round(b['end'], 3), 'energy': round(e, 3), 'density': round(d, 3)}
                for b, e, d in zip(bars, en, dn)]

    def energy_at(t0, t1):
        xs = [r['energy'] for r in bar_rows if r['t1'] > t0 and r['t0'] < t1]
        return sum(xs) / len(xs) if xs else 0.0

    beat = lambda k: PH + P * k
    kdown = lambda t: max(0, int((t - PH) // P))   # beat index at or before t
    is_down = lambda k: (k - off) % 4 == 0

    def snap_down(t):          # nearest downbeat to t (a section starts on a downbeat close to its first line)
        k = kdown(t)
        cands = [j for j in range(max(0, k - 4), k + 6) if is_down(j)]
        return min(cands, key=lambda j: abs(beat(j) - t))

    # sections from the lyric lines (+ intro, + gaps longer than `gap` seconds become a solo)
    raw = []
    for l in lyr['lines']:
        name = l.get('section') or 'verse1'
        if raw and raw[-1]['name'] == name:
            raw[-1]['last_end'] = l['end']
        else:
            raw.append({'name': name, 'first': l['start'], 'last_end': l['end']})
    secs = []
    first_k = snap_down(raw[0]['first'] - 0.3) if raw else 0
    if raw and 1.0 < beat(first_k) < dur and raw[0]['first'] > 1.0 and base_name(raw[0]['name']) != 'intro':
        secs.append({'name': 'intro', 'k0': 0, 'start': 0.0})
    for n, r in enumerate(raw):
        if n and r['first'] - raw[n - 1]['last_end'] > gap:
            solo_start = raw[n - 1]['last_end'] + 0.5
            solo_k = snap_down(solo_start)
            start = min(beat(solo_k), (solo_start + r['first']) / 2)
            if secs[-1]['start'] < start < r['first']:
                secs.append({'name': 'solo', 'k0': solo_k, 'start': start})
        k = snap_down(r['first'] - 0.3)
        start = beat(k) if secs else 0.0
        if secs and (start <= secs[-1]['start'] or start >= dur):
            start = r['first']
            k = kdown(start)
        if secs and start <= secs[-1]['start']:
            continue
        secs.append({'name': r['name'], 'k0': k, 'start': start})
    if not secs:
        secs.append({'name': 'song', 'k0': 0, 'start': 0.0})
    for n, s in enumerate(secs):
        following = secs[n + 1] if n + 1 < len(secs) else None
        s['end'] = following['start'] if following else dur
        s['k1'] = following['k0'] if following else None
    song_en = sum(r['energy'] for r in bar_rows) / max(1, len(bar_rows))
    bpm = 60.0 / P
    mood = mood_override or ('bittersweet' if bpm < 95 and song_en < 0.5 else 'driven' if bpm >= 110 else 'hopeful' if song_en >= 0.5 else 'calm')
    out_secs = []
    for n, s in enumerate(secs):
        kind = base_name(s['name'])
        kind = 'solo' if kind == 'interlude' else kind
        stage = cfg['section_stage'].get(kind, 'entry')
        e_mean = energy_at(s['start'], s['end'])
        half = (s['start'] + s['end']) / 2
        slope = energy_at(half, s['end']) - energy_at(s['start'], half)
        if kind == 'verse' and e_mean > 0.55: stage = 'escalation'
        if kind == 'chorus' and e_mean < 0.4: stage = 'escalation'
        sm = STAGE_MOOD[stage]
        if stage == 'peak': sm = PEAK_BY_SONG.get(mood, sm)
        if stage == 'release' and mood in ('warm', 'hopeful'): sm = 'warm'
        ent, ext = STATE[stage]
        dens = 'high' if e_mean >= 0.65 else 'mid' if e_mean >= 0.35 else 'low'
        out_secs.append({'name': s['name'], 'kind': kind, 'start': round(s['start'], 3), 'end': round(s['end'], 3), 'k0': s['k0'], 'k1': s['k1'],
                         'energy_mean': round(e_mean, 3), 'energy_slope': round(slope, 3), 'arc_stage': stage, 'mood': sm,
                         'enter_state': ent, 'exit_state': ext, 'shot_density': dens})
    # a section may not end the way it began: if two neighbours share exit==enter of the next, shift the later enter label
    for a, b in zip(out_secs, out_secs[1:]):
        if a['exit_state'] == b['exit_state']:
            b['exit_state'] = b['exit_state'] + '+'
    # draft shots per section (one running history across sections, so the 'uniform' guard also sees the previous section)
    hist = []
    sec_mode = cfg.get('pacing_mode') == 'section_avg'
    minb = max(1, math.ceil(cfg['min_shot_s'] / P - 1e-9)) if sec_mode else cfg['min_beats']
    maxb = max(minb, int(cfg['max_shot_s'] // P)) if sec_mode else cfg['max_beats']
    if sec_mode: cfg = dict(cfg, min_beats=minb, max_beats=maxb)
    hist_ms = []                                             # section_avg: the last shots (ms) of the sections planned so far, so a window never starts a run of equal shots
    for s in out_secs:
        k, k1 = s['k0'], s['k1']
        endk = max(k + 1, k1 if k1 is not None else int((dur - PH) // P))
        lens = []
        if sec_mode:
            lo, hi = cfg['section_avg'].get(s['kind'], cfg['section_avg']['verse'])

            def tgt(kk, s=s, endk=endk, lo=lo, hi=hi):                 # energy-driven target length (beats) of a shot starting on beat kk, centre-biased inside the range
                t0 = beat(kk)
                probe = min(cfg['slow_s'], max(cfg['fast_s'], (endk - kk) * P))
                e = (1 - cfg['stage_blend']) * energy_at(t0, t0 + probe) + cfg['stage_blend'] * cfg['stage_energy_default'][s['arc_stage']]
                if s['arc_stage'] == 'escalation':
                    e = clamp(e + 0.25 * (kk - s['k0']) / max(1, endk - s['k0']))
                return min(cfg['max_shot_s'], max(cfg['min_shot_s'], lerp(hi, lo, 0.25 + 0.5 * clamp(e)))) / P
            B = endk - k
            first_extra = max(0.0, beat(k) - s['start'])              # the intro starts at 0.0, its first beat comes later: that lead-in belongs to its first shot
            lens, note, viol = plan_section_lengths(B, P, lo, hi, minb, maxb, [tgt(k + j) for j in range(B + 1)], hist_ms, first_extra)
            s['pacing_range_s'] = [lo, hi]
            if note: s['pacing_note'] = note
            if viol: s['pacing_r17_windows'] = viol
            hist_ms += [int(round((n * P + (first_extra if i == 0 else 0.0)) * 1000)) for i, n in enumerate(lens)]
            s['draft_beats'] = lens
            continue
        while k < endk:
            t0 = beat(k)
            if s['kind'] == 'intro' and not lens:
                lens.append(endk - k); break
            probe = min(cfg['slow_s'], max(cfg['fast_s'], (endk - k) * P))
            e = energy_at(t0, t0 + probe)
            e = (1 - cfg['stage_blend']) * e + cfg['stage_blend'] * cfg['stage_energy_default'][s['arc_stage']]   # measured energy, pulled toward the stage's character
            if s['arc_stage'] == 'escalation':           # accelerate: later shots in a build get shorter
                e = clamp(e + 0.25 * (k - s['k0']) / max(1, endk - s['k0']))
            target = lerp(cfg['slow_s'], cfg['fast_s'], clamp(e))
            n = int(round(target / P))
            n = max(cfg['min_beats'], min(cfg['max_beats'], n))
            r3 = hist[-3:]
            if len(r3) == 3 and all(abs(x - n) / n <= 0.15 for x in r3):       # 'uniform disease' guard (R17): break a run of equal shots
                n = max(cfg['min_beats'], min(cfg['max_beats'], n + (1 if len(lens) % 2 == 0 else -1)))
            if endk - (k + n) < cfg['min_beats']: n = endk - k   # fold a short remainder into this shot
            if k1 is None and endk - (k + n) < 0: n = endk - k
            lens.append(n); hist.append(n); k += n
        s['draft_beats'] = lens
    if not sec_mode: rebalance(out_secs, cfg)                 # section_avg already searched every section against R17
    for s in out_secs:
        proposed = [s['k0'] + sum(s['draft_beats'][:i]) for i in range(len(s['draft_beats']))]
        internal = [(index, beat(index)) for index in proposed[1:] if s['start'] < beat(index) < s['end']]
        cuts = [s['start'], *(t for _, t in internal), s['end']]
        s['draft_seconds'] = [round(b - a, 3) for a, b in zip(cuts, cuts[1:])]
        s['draft_cut_beats'] = [s['k0'], *(index for index, _ in internal)]
        beat_edges = s['draft_cut_beats'] + [s['k0'] + sum(s['draft_beats'])]
        s['draft_beats'] = [b - a for a, b in zip(beat_edges, beat_edges[1:])]
        if s['k1'] is None and s['draft_beats']:           # last section runs to the end of the file
            s['draft_beats'][-1] = None
    doc = {'schema': 'pixelblock-song-map-v1', 'song_id': lyr.get('song_id'), 'duration': dur, 'bpm': round(bpm, 2),
           'grid': {'period': P, 'phase': PH, 'downbeat_offset': off}, 'song_mood': mood, 'energy_mean': round(song_en, 3),
           'note': 'Bar energy combines 70% RMS and 30% spectral flux, min-max normalized. Stages and draft cuts are suggestions.',
           'bars': bar_rows, 'sections': out_secs}
    if sec_mode:
        flat = [x for s in out_secs for x in s['draft_seconds']]
        bad = r17_windows(flat)
        doc['pacing_check'] = {'mode': 'section_avg', 'shots': len(flat), 'r17_windows': len(bad), 'first_uniform_window_at_shot': (bad[0] + 1) if bad else None,
                               'infeasible_sections': [s['name'] for s in out_secs if s.get('pacing_note')]}
    return doc


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--features', required=True); ap.add_argument('--lyrics', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--config'); ap.add_argument('--mood'); ap.add_argument('--gap', type=float, default=8.0)
    ap.add_argument('--pacing', choices=['energy', 'section_avg'], help='shot-length rule (default: configuration, then energy)')
    a = ap.parse_args()
    cfg = dict(DEFAULT_CFG)
    if a.config:
        c = load_json(a.config); p = c.get('pacing', {})
        cfg.update({'slow_s': p.get('slow_s', 6.5), 'fast_s': p.get('fast_s', 2.0), 'section_stage': p.get('section_stage', cfg['section_stage']), 'stage_energy_default': p.get('stage_energy_default', cfg['stage_energy_default'])})
        if p.get('pacing_mode'): cfg['pacing_mode'] = p['pacing_mode']
        if isinstance(p.get('section_avg'), dict): cfg['section_avg'] = {k: ([v['min'], v['max']] if 'min' in v else v['range']) if isinstance(v, dict) else v for k, v in p['section_avg'].items()}   # {kind: {min, max, source}} or {kind: [min, max]}
        cfg['min_shot_s'] = p.get('min_shot_s', cfg['min_shot_s']); cfg['max_shot_s'] = p.get('max_shot_s', cfg['max_shot_s'])
    if a.pacing: cfg['pacing_mode'] = a.pacing
    if Path(a.out).resolve() in (Path(a.features).resolve(), Path(a.lyrics).resolve()):
        ap.error('Use a separate output file')
    try:
        sm = build(load_json(a.features), load_json(a.lyrics), cfg, a.mood, a.gap)
        save_json(a.out, sm)
    except (OSError, ValueError, KeyError, TypeError) as error:
        ap.exit(1, f'Song map failed: {error}\n')
    print(f"song-map: {len(sm['bars'])} bars, {len(sm['sections'])} sections, mood {sm['song_mood']}, mean energy {sm['energy_mean']}")
    for s in sm['sections']:
        ds = s['draft_seconds']
        print(f"  {s['name']:8s} {s['start']:7.2f}-{s['end']:7.2f} {s['arc_stage']:10s} e={s['energy_mean']:.2f} {s['mood']:11s} shots={len(ds)} {ds}")
        if s.get('pacing_note'): print(f"    note: {s['pacing_note']}")
    pc = sm.get('pacing_check')
    if pc:
        print(f"pacing check (section_avg): {pc['shots']} draft shots, uniform windows: {pc['r17_windows']}" + (f"  WARNING: first at shot {pc['first_uniform_window_at_shot']}" if pc['r17_windows'] else ''))


if __name__ == '__main__':
    main()
