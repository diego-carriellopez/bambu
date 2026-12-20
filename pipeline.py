"""Build parts and keep a record of each build. Shared by tools/build.py and the app."""
import ast
import importlib
import inspect
import json
import threading
import time
from pathlib import Path

import printer
from build123d import Mesher, export_stl

ROOT = Path(__file__).resolve().parent
PARTS = ROOT / "parts"
OUT = ROOT / "out"
HISTORY = OUT / "history.jsonl"

# Solid density, g/cm3: weight at 100 % infill, an upper bound for the real print.
DENSITY = {"PLA": 1.24, "PETG": 1.27, "TPU": 1.21}

_lock = threading.Lock()  # OpenCascade is not safe to drive from two threads at once


class BuildError(ValueError):
    pass


def part_names():
    return sorted(f.stem for f in PARTS.glob("*.py") if not f.stem.startswith("_"))


def _module(name, reload=False):
    if name not in part_names():
        raise BuildError(f"unknown part: {name}")
    mod = importlib.import_module(f"parts.{name}")
    return importlib.reload(mod) if reload else mod


def describe(name):
    mod = _module(name, reload=True)
    doc = inspect.getdoc(mod) or ""
    title, _, body = doc.partition("\n")
    last = OUT / f"{name}.json"
    return {
        "name": name,
        # LABEL / HELP are the UI strings (French); the docstring is the fallback
        "title": getattr(mod, "LABEL", "") or title.strip() or name,
        "doc": getattr(mod, "HELP", "") or body.strip(),
        "params": getattr(mod, "PARAMS", {}),
        "last_build": json.loads(last.read_text()) if last.exists() else None,
    }


def coerce(defaults, overrides):
    """Turn user strings into values of the same kind as the defaults; reject unknown keys."""
    out = {}
    for k, v in (overrides or {}).items():
        if k not in defaults:
            raise BuildError(f"unknown parameter: {k}")
        if isinstance(v, str):
            try:
                v = ast.literal_eval(v)
            except (ValueError, SyntaxError):
                raise BuildError(f"{k}: cannot read {v!r}")
        d = defaults[k]
        if isinstance(d, (int, float)) and not isinstance(d, bool):
            if not isinstance(v, (int, float)):
                raise BuildError(f"{k}: expected a number")
            v = float(v) if isinstance(d, float) else v
        elif isinstance(d, (tuple, list)):
            if not isinstance(v, (tuple, list)) or not all(isinstance(x, (int, float)) for x in v):
                raise BuildError(f"{k}: expected a list of numbers")
            v = tuple(v)
        out[k] = v
    return out


def build(name, overrides=None):
    with _lock:
        mod = _module(name, reload=True)
        defaults = getattr(mod, "PARAMS", {})
        params = {**defaults, **coerce(defaults, overrides)}
        t0 = time.time()
        try:
            shape = mod.make(**params)
        except Exception as e:  # a bad parameter combination breaks the geometry
            raise BuildError(f"{name}: geometry failed ({e})") from e
        bb = shape.bounding_box()
        size = [round(bb.size.X, 2), round(bb.size.Y, 2), round(bb.size.Z, 2)]
        if not printer.fits(size):
            raise BuildError(f"{name}: {size} mm exceeds the {printer.NAME} volume {list(printer.BUILD_VOLUME)}")
        OUT.mkdir(exist_ok=True)
        export_stl(shape, str(OUT / f"{name}.stl"))
        m = Mesher()
        m.add_shape(shape)
        m.write(str(OUT / f"{name}.3mf"))
        cm3 = shape.volume / 1000
        rec = {
            "name": name,
            "time": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "seconds": round(time.time() - t0, 1),
            "params": {k: list(v) if isinstance(v, tuple) else v for k, v in params.items()},
            "size_mm": size,
            "volume_cm3": round(cm3, 2),
            "grams_max": {m: round(cm3 * d, 1) for m, d in DENSITY.items()},
        }
        (OUT / f"{name}.json").write_text(json.dumps(rec, indent=1))
        with HISTORY.open("a") as f:
            f.write(json.dumps(rec) + "\n")
        return rec


def history(limit=30):
    if not HISTORY.exists():
        return []
    lines = HISTORY.read_text().splitlines()[-limit:]
    return [json.loads(x) for x in reversed(lines)]
