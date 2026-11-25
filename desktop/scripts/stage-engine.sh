#!/bin/sh
# Copies what the release app needs to run the engine without the repo:
#   src-tauri/staged/engine/  core/, engine/, ui/, pyproject.toml, uv.lock, python-version
#                             (bundled as Contents/Resources/engine)
#   src-tauri/staged/bin/     the uv binary (bundled as Contents/MacOS/uv)
# Run by `npm run build` before `tauri build`.
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)        # desktop/
repo=$(cd "$here/.." && pwd)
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
if [ -z "$py" ] && [ -f "$repo/.python-version" ]; then py=$(head -n1 "$repo/.python-version"); fi
if [ -z "$py" ] && [ -f "$repo/.venv/pyvenv.cfg" ]; then
  py=$(sed -n 's/^version_info = \([0-9]*\.[0-9]*\).*/\1/p' "$repo/.venv/pyvenv.cfg")
fi
py=${py:-3.12}

rm -rf "$out"
mkdir -p "$out/engine" "$out/bin"
for d in core engine ui; do
  rsync -a --exclude '__pycache__' --exclude '*.pyc' --exclude '.DS_Store' --exclude 'tests' "$repo/$d" "$out/engine/"
done
cp "$repo/pyproject.toml" "$repo/uv.lock" "$out/engine/"
printf '%s\n' "$py" > "$out/engine/python-version"
cp "$uv_bin" "$out/bin/uv-$triple"
chmod 755 "$out/bin/uv-$triple"

echo "stage-engine: staged engine (Python $py, $("$uv_bin" --version)) in $out"
du -sh "$out/engine" "$out/bin/uv-$triple"
