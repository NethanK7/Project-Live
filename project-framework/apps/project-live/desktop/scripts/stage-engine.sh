#!/bin/sh
# Copies what the release app needs to run the engine without the repo, as the same uv workspace:
#   src-tauri/staged/engine/                     (bundled as Contents/Resources/engine)
#     pyproject.toml, uv.lock, python-version    the workspace root
#     packages/engine/, packages/ui/             Project Framework (Python package, window side)
#     apps/project-live/                         this app (conductor/, ui/, pyproject.toml)
#   src-tauri/staged/bin/     the uv binary (bundled as Contents/MacOS/uv)
# Run by `npm run build` before `tauri build`.
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)        # apps/project-live/desktop/
repo=$(cd "$here/.." && pwd)                   # apps/project-live/
workspace=$(cd "$repo/../.." && pwd)           # the Project Framework workspace
out="$here/src-tauri/staged"

uv_bin=${PL_UV:-$(command -v uv || true)}
if [ -z "$uv_bin" ] || [ ! -x "$uv_bin" ]; then
  echo "stage-engine: uv not found (install it, or set PL_UV=/path/to/uv)" >&2
  exit 1
fi
# Follow the Homebrew symlink so we copy the real binary.
uv_bin=$(cd "$(dirname "$uv_bin")" && cd "$(dirname "$(readlink "$uv_bin" || echo "$uv_bin")")" && pwd)/$(basename "$(readlink "$uv_bin" || echo "$uv_bin")")
triple=$(rustc -vV | sed -n 's/^host: //p')

# The Python version the engine is developed on: .python-version, else the repo's .venv.
py=${PL_PYTHON:-}
if [ -z "$py" ] && [ -f "$workspace/.python-version" ]; then py=$(head -n1 "$workspace/.python-version"); fi
if [ -z "$py" ] && [ -f "$workspace/.venv/pyvenv.cfg" ]; then
  py=$(sed -n 's/^version_info = \([0-9]*\.[0-9]*\).*/\1/p' "$workspace/.venv/pyvenv.cfg")
fi
py=${py:-3.12}

rm -rf "$out"
mkdir -p "$out/engine/packages/engine" "$out/engine/apps/project-live" "$out/bin"
copy() { rsync -a --exclude '__pycache__' --exclude '*.pyc' --exclude '.DS_Store' "$@"; }
cp "$workspace/pyproject.toml" "$workspace/uv.lock" "$out/engine/"
for d in src pyproject.toml; do copy "$workspace/packages/engine/$d" "$out/engine/packages/engine/"; done
copy "$workspace/packages/ui" "$out/engine/packages/"
[ -f "$repo/ui/build/lights.js" ] || { echo "stage-engine: the Svelte pages are not built (npm run web)" >&2; exit 1; }
for d in conductor ui pyproject.toml; do copy "$repo/$d" "$out/engine/apps/project-live/"; done
printf '%s\n' "$py" > "$out/engine/python-version"
# the framework is installed (not linked) into the app's venv: a new hash makes first-launch setup run again
(cd "$out/engine/packages" && find . -type f | LC_ALL=C sort | xargs shasum | shasum | cut -d' ' -f1) > "$out/engine/framework-hash"
cp "$uv_bin" "$out/bin/uv-$triple"
chmod 755 "$out/bin/uv-$triple"

echo "stage-engine: staged engine (Python $py, $("$uv_bin" --version)) in $out"
du -sh "$out/engine" "$out/bin/uv-$triple"
