"""Read local lyrics and validate the timing fields consumed by the renderer."""

import json
import math
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from xml.etree import ElementTree
from zipfile import ZipFile


SECTIONS = (
    ('pre', 'pre'), ('chorus', 'chorus'), ('hook', 'chorus'), ('final', 'chorus'),
    ('verse', 'verse'), ('bridge', 'bridge'), ('outro', 'outro'), ('intro', 'intro'),
    ('solo', 'solo'), ('inter', 'interlude'), ('rap', 'verse'),
    ('후렴', 'chorus'), ('브릿지', 'bridge'), ('절', 'verse'),
    ('副歌', 'chorus'), ('主歌', 'verse'), ('桥段', 'bridge'), ('橋段', 'bridge'),
)
SCHEMA = 'pixelblock-lyrics-timing-v1'


def read_text(path):
    return Path(path).read_text(encoding='utf-8-sig')


def load_json(path):
    return json.loads(read_text(path))


def save_json(path, value, *, compact=False):
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    result = json.dumps(value, ensure_ascii=False, allow_nan=False, indent=None if compact else 2,
                        separators=(',', ':') if compact else None)
    temporary = None
    try:
        with NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=target.parent,
                                prefix=f'.{target.name}.', suffix='.tmp', delete=False) as output:
            temporary = Path(output.name)
            output.write(result + '\n')
        temporary.replace(target)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def paragraphs(path):
    path = Path(path)
    if path.suffix.lower() != '.docx':
        return read_text(path).splitlines()
    namespace = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    with ZipFile(path) as document:
        root = ElementTree.fromstring(document.read('word/document.xml'))
    return [''.join(node.text or '' for node in paragraph.findall('.//w:t', namespace))
            for paragraph in root.findall('.//w:p', namespace)]


def parse_lyrics(path):
    lines = []
    section, role = 'verse1', 'verse'
    counts = {}
    for raw in paragraphs(path):
        text = raw.strip()
        if not text:
            continue
        header = re.fullmatch(r'\[([^\]]+)\]|【([^】]+)】', text)
        if header:
            tag = (header[1] or header[2]).strip().lower()
            if not tag:
                continue
            role = next((kind for key, kind in SECTIONS if key in tag), tag)
            counts[role] = counts.get(role, 0) + 1
            section = f'{role}{counts[role]}'
            continue
        if not lines and not counts:
            counts['verse'] = 1
        lines.append({'i': len(lines) + 1, 'text': text, 'section': section, 'role': role})
    return lines


def seconds(value, label):
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise ValueError(f'{label} must be a nonnegative number of seconds')
    return value


def validate_lines(lines, duration=None):
    previous_end = 0
    for line in lines:
        label = f"Line {line['i']}"
        start = seconds(line.get('start'), f'{label} start')
        end = seconds(line.get('end'), f'{label} end')
        if start + 1e-6 < previous_end or end <= start:
            raise ValueError(f'{label} needs a positive time span after the previous line')
        if duration is not None and end > duration + 0.001:
            raise ValueError(f'{label} ends after the audio ({duration:g} s)')
        previous_end = end
