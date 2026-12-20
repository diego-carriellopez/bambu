# bambu

Parametric 3D-printable parts written in Python for a Bambu Lab A1 printer, with a small tablet app to
preview, tune and build them.

Part of a home "agentic" system that runs on a single Raspberry Pi 4: every app is a systemd user service
bound to localhost and published over Tailscale (one HTTPS host, one path per app), and Claude Code agents
work on the projects using a shared Markdown knowledge base as their common memory.

## Why

Small functional parts (brackets, clips, adapters) are faster to get right when the geometry is code:
change a parameter, rebuild, print. Every part is checked against the printer's build volume and
designed against measured fit clearances rather than guesses.

## How it works

- `printer.py` - the A1 profile: 256 mm cube build volume, 0.4 mm nozzle, minimum wall, and the radial
  clearances for press, snug and slide fits.
- `parts/<name>.py` - one part per file: a `PARAMS` dict, a `make(**params)` function returning a
  build123d solid, and optional UI strings (`LABEL`, `HELP`).
- `pipeline.py` - imports a part, coerces user overrides to the type of each default, builds the solid,
  rejects it if it does not fit the bed, exports STL and 3MF, and appends a record (size, volume,
  maximum filament weight per material) to `out/history.jsonl`. A lock serialises OpenCascade calls.
- `tools/build.py` - command line over the pipeline.
- `app/` - standard-library HTTP server plus a PWA: dashboard of parts and builds, a three.js 3D preview,
  parameter form, build button and 3MF/STL downloads. All routes are relative so it works under any
  mount path (`/bambu/` behind `tailscale serve`).

The first part, `tolerance_test`, is a calibration coupon: holes of increasing clearance next to pegs at
nominal diameter, used to fill in `printer.CLEARANCE` for this machine.

## Run

```sh
uv venv -p 3.13 .venv && VIRTUAL_ENV=.venv uv pip install -e .
.venv/bin/python tools/build.py tolerance_test              # default parameters
.venv/bin/python tools/build.py tolerance_test diameter=6   # override one
.venv/bin/python tools/build.py --all
.venv/bin/python app/server.py --port 8798                  # app on http://127.0.0.1:8798/
```

Outputs go to `out/` (git-ignored). Open the 3MF in Bambu Studio or Bambu Handy to slice and print.

Built with: Python 3.13, build123d (OpenCascade), standard-library `http.server`, three.js (vendored, MIT,
see `app/web/vendor/THREE-LICENSE`).

## Limitations

- One part so far; the clearance values are starting points until the coupon has been printed and measured.
- No slicing or printer control: the app stops at the 3MF file.
- Building on a Raspberry Pi takes a few seconds per part; one build runs at a time.
- The UI text is in French.
- No authentication: the server binds to localhost and relies on Tailscale for access control.
