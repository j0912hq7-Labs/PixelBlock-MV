"""Local command-line tools shared by the production scripts."""

import os
import shutil
import subprocess


def executable(name, override=None):
    variable = f'PIXELBLOCK_{name.upper()}'
    requested = override or os.environ.get(variable) or name
    found = shutil.which(requested)
    if found is None:
        raise ValueError(f'{name} executable not found. Set {variable} to its local path or add it to PATH.')
    return found


def command(args):
    result = subprocess.run(args, capture_output=True)
    if result.returncode:
        detail = result.stderr.decode('utf-8', errors='replace').strip()
        raise ValueError(detail or f'{args[0]} exited with status {result.returncode}')
    return result.stdout
