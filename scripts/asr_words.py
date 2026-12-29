"""Generate word hints from a local 16 kHz mono WAV and a local faster-whisper model."""

import argparse
import os
import wave
from pathlib import Path

import numpy as np

from lyric_input import save_json


def read_pcm(path):
    with wave.open(str(path), 'rb') as track:
        if (track.getframerate(), track.getnchannels(), track.getsampwidth()) != (16000, 1, 2):
            raise ValueError('Expected 16 kHz mono signed 16-bit PCM WAV')
        samples = np.frombuffer(track.readframes(track.getnframes()), dtype='<i2')
    if not samples.size:
        raise ValueError('The WAV contains no samples')
    return samples.astype(np.float32) / 32768


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('vocals', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--model', type=Path, required=True, help='directory of an existing CTranslate2 Whisper model')
    parser.add_argument('--lang', default='en', help='Whisper language code, such as en, zh or ko')
    args = parser.parse_args()
    model_path = args.model.resolve()
    for name in ('model.bin', 'config.json', 'tokenizer.json'):
        if not (model_path / name).is_file():
            parser.error(f'Missing required local model file: {model_path / name}')
    if args.out.resolve() == args.vocals.resolve() or args.out.resolve().is_relative_to(model_path):
        parser.error('Choose an output separate from the input audio and model')
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        parser.exit(1, 'Local ASR requires the optional faster-whisper package. See guides/audio.md.\n')
    try:
        samples = read_pcm(args.vocals)
        model = WhisperModel(str(model_path), device='cpu', compute_type='int8', local_files_only=True)
        segments, _ = model.transcribe(
            samples, language=args.lang, word_timestamps=True,
            condition_on_previous_text=False, vad_filter=True,
            vad_parameters={'min_silence_duration_ms': 400, 'speech_pad_ms': 250}, beam_size=5)
        result = [
            {'start': segment.start, 'end': segment.end, 'text': segment.text, 'words': [
                {'w': word.word, 'start': word.start, 'end': word.end, 'p': word.probability}
                for word in segment.words or []]}
            for segment in segments
        ]
        words = sum(len(segment['words']) for segment in result)
        if not words:
            raise ValueError('No words detected. Check the audio and language.')
        save_json(args.out, result)
    except (OSError, EOFError, wave.Error, ValueError, RuntimeError) as error:
        parser.exit(1, f'ASR failed: {error}\n')
    print(f'{len(result)} segments and {words} words written to {args.out}')


if __name__ == '__main__':
    main()
