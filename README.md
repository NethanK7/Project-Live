# Project Framework

Everything lives in **[project-framework/](project-framework/README.md)**: the framework (the product) and the apps built on it.

```
project-framework/
  packages/engine/      the framework's Python package (engine, kits, contract generator)
  packages/ui/          the framework's window side (shipped inside that package)
  apps/project-live/    Project Live: presentation software that follows the band
  examples/hello/       the smallest app
  pyproject.toml        one uv workspace for all of it
```

```bash
cd project-framework
uv sync --all-packages
uv run pytest -q packages/engine/tests apps/project-live/tests
cd apps/project-live && uv run python -m conductor        # Project Live on http://127.0.0.1:8765
```
