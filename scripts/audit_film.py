"""Check a rendered film's format, duration, audio track and picture motion."""

import argparse
import json
import math
import subprocess
from collections import deque
from fractions import Fraction
from pathlib import Path

import numpy as np

from local_tools import command, executable
from lyric_input import load_json


FPS = 30
LUMA = np.array([0.2126, 0.7152, 0.0722])


def inspect_frames(ffmpeg, video, stream, width, height, portrait, duration):
    history = deque(maxlen=10)
    swings = []
    motion_height = int(height * (0.68 if portrait else 0.8))
    frame_size = width * height * 3
    black_frames, black_times, stillness = 0, [], []
    still_start = None
    frame_count = 0
    args = [ffmpeg, '-nostdin', '-loglevel', 'error', '-xerror', '-protocol_whitelist', 'file,pipe', '-i', str(video),
            '-map', f'0:{stream}',
            '-vf', f'scale={width}:{height}:flags=area', '-fps_mode', 'passthrough',
            '-pix_fmt', 'rgb24', '-c:v', 'rawvideo', '-threads:v', '1', '-f', 'rawvideo', 'pipe:1']

    def end_still(index):
        if still_start is not None and index - still_start > FPS:
            stillness.append((round((still_start - 10) / FPS, 2), round((index - still_start + 10) / FPS, 2)))

    with subprocess.Popen(args, stdout=subprocess.PIPE) as proc:
        while raw := proc.stdout.read(frame_size):
            if len(raw) != frame_size:
                raise ValueError('FFmpeg returned an incomplete video frame')
            i = frame_count
            frame_count += 1
            rgb = np.frombuffer(raw, np.uint8).reshape(height, width, 3).astype(np.int16)
            luma = rgb @ LUMA
            if luma.mean() < 6 and (i / FPS < duration - 1.2 or duration <= 1.2):
                black_frames += 1
                if len(black_times) < 6:
                    black_times.append(round(i / FPS, 2))
            if len(history) == 10:
                changed = (np.abs(rgb[:motion_height] - history[0][0][:motion_height]).max(axis=-1) > 10).mean()
                if changed < 0.004:
                    still_start = i if still_start is None else still_start
                else:
                    end_still(i)
                    still_start = None
            relative = (luma / 255) ** 2.2
            if i >= 3:
                prior = history[-3][1]
                delta = relative - prior
                rising = delta > 0.1
                direction = 0
                if rising.mean() > 0.25 and prior[rising].mean() < 0.8:
                    direction = 1
                elif (delta < -0.1).mean() > 0.25:
                    direction = -1
                if direction:
                    if swings and swings[-1][1] == direction:
                        swings[-1] = (i, direction)
                    else:
                        swings.append((i, direction))
            history.append((rgb, relative))
        if proc.wait() != 0 or not frame_count:
            raise ValueError('FFmpeg could not decode the video stream')
    end_still(frame_count)
    worst, since, first = 0, 0, 0
    for index, (frame, _) in enumerate(swings):
        while frame - swings[first][0] >= FPS:
            first += 1
        count = index - first + 1
        if count > worst:
            worst, since = count, swings[first][0] / FPS
    return black_frames, black_times, stillness, worst, since


def parse_size(value):
    try:
        width, height = map(int, value.lower().split('x'))
        if width > 0 and height > 0:
            return width, height
    except ValueError:
        pass
    raise argparse.ArgumentTypeError('expected WIDTHxHEIGHT with positive integers')


def stream_span(stream):
    times = []
    for seconds, ticks in (('start_time', 'start_pts'), ('duration', 'duration_ts')):
        value = stream.get(seconds)
        if value in (None, 'N/A'):
            count = stream.get(ticks)
            if count in (None, 'N/A') or not stream.get('time_base'):
                return None
            value = Fraction(count) * Fraction(stream['time_base'])
        times.append(float(value))
    start, duration = times
    if not math.isfinite(start) or not math.isfinite(duration) or duration <= 0:
        return None
    return start, start + duration


def audio_coverage(audio, picture):
    video_span = stream_span(picture)
    audio_span = stream_span(audio)
    if audio_span is None or video_span is None:
        return False, 'audio and video stream start and end times are required'
    tolerance = 1 / FPS
    if audio['codec_name'] == 'aac':
        sample_rate = int(audio.get('sample_rate') or 0)
        if sample_rate > 0:
            # Allow frame quantization plus two AAC access units for encoder delay and padding.
            tolerance = min(0.125, tolerance + 2048 / sample_rate)
    start_error, end_error = (abs(a - v) for a, v in zip(audio_span, video_span))
    message = (f'{audio["codec_name"]} at {audio.get("sample_rate", "?")} Hz, '
               f'audio {audio_span[0]:.3f}–{audio_span[1]:.3f} s, '
               f'video {video_span[0]:.3f}–{video_span[1]:.3f} s (tolerance {tolerance:.3f} s)')
    return max(start_error, end_error) <= tolerance, message


def audit(args):
    video = args.video.resolve(strict=True)
    ffmpeg = executable('ffmpeg', args.ffmpeg)
    ffprobe = executable('ffprobe', args.ffprobe)
    data = load_json(args.data)
    duration = float(data['duration'])
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Expected a positive duration in data.json')
    probe = json.loads(command([ffprobe, '-v', 'error', '-protocol_whitelist', 'file,pipe',
                                '-show_streams', '-show_format', '-of', 'json', str(video)]))
    picture = next((stream for stream in probe['streams'] if stream['codec_type'] == 'video'
                    and not stream.get('disposition', {}).get('attached_pic')), None)
    audio = next((stream for stream in probe['streams'] if stream['codec_type'] == 'audio'), None)
    if not picture:
        raise ValueError('No video stream')
    failures = []

    def report(ok, name, message):
        print(f"{'PASS' if ok else 'FAIL'} {name}: {message}")
        if not ok:
            failures.append(name)

    width, height = picture['width'], picture['height']
    portrait = width < height
    expected = args.size or ((1080, 1920) if portrait else (1920, 1080))
    frame_rate = picture.get('avg_frame_rate', '0/1')
    rate = Fraction(frame_rate) if frame_rate not in ('0/0', 'N/A') else 0
    report((width, height) == expected and picture['pix_fmt'] == 'yuv420p' and rate == FPS,
           'format', f"{width}x{height} {picture['codec_name']} {picture['pix_fmt']} at {frame_rate} fps")
    actual_duration = float(probe['format']['duration'])
    picture_duration = float(picture.get('duration', actual_duration))
    report(abs(actual_duration - duration) < 0.15 and abs(picture_duration - duration) < 0.15,
           'length', f'{picture_duration:.2f} s video, {actual_duration:.2f} s container, {duration:.2f} s expected')
    if audio is None:
        report(args.silent, 'audio', 'silent export' if args.silent else 'no audio stream')
    else:
        covered, audio_message = audio_coverage(audio, picture)
        report(covered, 'audio', audio_message)

    screen = (90, 160) if portrait else (160, 90)
    black, times, stillness, swings, since = inspect_frames(ffmpeg, video, picture['index'], *screen, portrait, duration)
    report(not black, 'black', f'{black} dark frames before the closing fade allowance {times}')
    report(not stillness, 'stillness', f'{len(stillness)} stretches over 1.3 s {stillness[:10]}')
    report(swings <= 6, 'flash', f'{swings} luminance swings in a one-second window at {since:.2f} s (limit 6)')
    if args.sheet:
        args.sheet.mkdir(parents=True, exist_ok=True)
        size, tile = ('216:384', '15x4') if portrait else ('384:216', '8x8')
        command([ffmpeg, '-nostdin', '-loglevel', 'error', '-n', '-protocol_whitelist', 'file,pipe', '-i', str(video),
                 '-map', f"0:{picture['index']}",
                 '-vf', f'fps=1,scale={size}:flags=area,tile={tile}', str(args.sheet / 'sec_%02d.png')])
    print('RESULT ' + ('FAIL ' + ', '.join(failures) if failures else 'PASS'))
    return int(bool(failures))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('data', type=Path, help='data.json matching the export and its duration')
    parser.add_argument('--sheet', type=Path, help='directory for 1 fps contact sheets; use an empty directory')
    parser.add_argument('--size', type=parse_size, help='expected WIDTHxHEIGHT for a test export')
    parser.add_argument('--silent', action='store_true', help='allow a deliberately silent export with no audio stream')
    parser.add_argument('--ffmpeg', help='local FFmpeg executable (default: PIXELBLOCK_FFMPEG or PATH)')
    parser.add_argument('--ffprobe', help='local FFprobe executable (default: PIXELBLOCK_FFPROBE or PATH)')
    args = parser.parse_args()
    try:
        return audit(args)
    except (OSError, ValueError, KeyError, TypeError, ZeroDivisionError) as error:
        print(f'RESULT FAIL {error}')
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
