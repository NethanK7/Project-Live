"""Project Framework CLI (`pf`): scaffold, run, and generate cross-platform contracts.

    pf new my-app --target all        # Web + Desktop + iOS/Android (Capacitor + PWA)
    pf dev [path]                     # run a Project Framework app locally
    pf contract module:factory --out  # write commands.json, types.d.ts, Swift & Kotlin clients
    pf info                           # print framework version, kits and targets
"""
import argparse
import importlib
import json
import re
import subprocess
import sys
from pathlib import Path

from . import __version__
from . import contract as contract_mod


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9-]+", "-", name.strip().lower()).strip("-") or "my-app"


def _title(name: str) -> str:
    return " ".join(w.capitalize() for w in re.split(r"[-_\s]+", name.strip()) if w) or "My App"


def scaffold(name: str, dest: Path, target: str = "all") -> Path:
    """Create a runnable Project Framework app targeting web, desktop, and/or iOS & Android."""
    slug = _slug(name)
    title = _title(name)
    root = Path(dest) / slug
    if root.exists() and any(root.iterdir()):
        raise FileExistsError(f"Target directory already exists and is not empty: {root}")
    (root / "ui").mkdir(parents=True, exist_ok=True)

    (root / "app.py").write_text(
        f'"""{title} — built with Project Framework."""\n'
        "import uvicorn\n"
        "from project_framework import App, Hub, Module, StateModel, command, create_server\n\n\n"
        "class Model(StateModel):\n"
        "    def __init__(self, publish):\n"
        "        super().__init__(publish)\n"
        "        self.count = 0\n\n"
        "    def state(self):\n"
        '        return {"count": self.count}\n\n\n'
        "class Home(Module):\n"
        '    id, title = "home", "Home"\n\n'
        "    @command\n"
        "    def increment(self, by: int = 1):\n"
        "        self.show.count += by\n"
        "        self.show.changed()\n\n\n"
        "def build_app():\n"
        "    hub = Hub()\n"
        "    core = App(Model(hub.publish), hub.publish, [Home])\n"
        f'    web = create_server(core, hub, ui=str(__import__("pathlib").Path(__file__).parent / "ui"), '
        f'pages={{"/": "index.html"}}, title={title!r})\n'
        "    return core, web\n\n\n"
        'if __name__ == "__main__":\n'
        "    _, web = build_app()\n"
        '    uvicorn.run(web, host="0.0.0.0", port=8770)\n'
    )

    manifest_link = '<link rel="manifest" href="/ui/manifest.webmanifest">\n' if target in ("mobile", "all") else ""
    (root / "ui" / "index.html").write_text(
        "<!doctype html>\n"
        '<html lang="en">\n<head>\n'
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        f"<title>{title}</title>\n"
        f"{manifest_link}"
        '<link rel="stylesheet" href="/framework/app.css">\n'
        "</head>\n<body>\n"
        '<div id="app"></div>\n'
        '<script type="module" src="/ui/main.js"></script>\n'
        "</body>\n</html>\n"
    )

    (root / "ui" / "main.js").write_text(
        "import { app, start } from '/framework/core.js';\n"
        "import shell from '/framework/shell.js';\n\n"
        f"app.brand = {{ name: {title!r} }};\n"
        "app.register(shell);\n"
        "app.register({\n"
        "  id: 'home', title: 'Home', icon: 'home', page: true,\n"
        "  render: () => `<div style=\"padding:24px\"><h2>${app.S.count ?? 0}</h2>"
        "<button class=\"btn primary\" data-act=\"home.increment\">+1</button></div>`,\n"
        "  actions: { increment: () => app.send({ type: 'increment', by: 1 }) },\n"
        "});\n"
        "start();\n"
    )

    if target in ("mobile", "all"):
        (root / "ui" / "manifest.webmanifest").write_text(json.dumps({
            "name": title,
            "short_name": title,
            "start_url": "/",
            "display": "standalone",
            "background_color": "#0e1014",
            "theme_color": "#0e1014",
        }, indent=2) + "\n")
        (root / "capacitor.config.ts").write_text(
            "import type { CapacitorConfig } from '@capacitor/cli';\n\n"
            "const config: CapacitorConfig = {\n"
            f"  appId: 'com.projectframework.{slug.replace('-', '')}',\n"
            f"  appName: {title!r},\n"
            "  webDir: 'ui',\n"
            "  server: {\n"
            "    // Point to your engine host when running on iOS / Android devices\n"
            "    cleartext: true,\n"
            "  },\n"
            "};\n\n"
            "export default config;\n"
        )
        (root / "package.json").write_text(json.dumps({
            "name": slug,
            "version": "0.1.0",
            "private": True,
            "scripts": {
                "dev": "python app.py",
                "ios": "npx cap sync ios && npx cap open ios",
                "android": "npx cap sync android && npx cap open android",
            },
            "dependencies": {
                "@project-framework/sdk": "^0.1.0",
                "@project-framework/mobile": "^0.1.0",
                "@capacitor/core": "^7.0.0",
            },
            "devDependencies": {
                "@capacitor/cli": "^7.0.0",
                "@capacitor/ios": "^7.0.0",
                "@capacitor/android": "^7.0.0",
            },
        }, indent=2) + "\n")

    (root / "README.md").write_text(
        f"# {title}\n\n"
        "Built with **Project Framework** (Web, Desktop, iOS & Android).\n\n"
        "```bash\n"
        "python app.py          # run engine + web UI on http://127.0.0.1:8770\n"
        + ("npm run ios            # build & open in Xcode (iOS)\nnpm run android        # build & open in Android Studio\n" if target in ("mobile", "all") else "")
        + "```\n"
    )
    return root


def _load_factory(spec: str):
    mod_name, _, attr = spec.partition(":")
    if not mod_name or not attr:
        raise ValueError("Factory must be in the form 'module.path:callable'")
    mod = importlib.import_module(mod_name)
    fn = getattr(mod, attr)
    res = fn()
    return res[0] if isinstance(res, tuple) else res


def main(argv=None):
    ap = argparse.ArgumentParser(prog="pf", description="Project Framework CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_new = sub.add_parser("new", help="Scaffold a new Project Framework app")
    p_new.add_argument("name", help="App name (e.g. my-app)")
    p_new.add_argument("--dir", default=".", help="Parent directory (default: current directory)")
    p_new.add_argument("--target", choices=("web", "desktop", "mobile", "all"), default="all")

    p_dev = sub.add_parser("dev", help="Run a Project Framework app locally")
    p_dev.add_argument("path", nargs="?", default="app.py", help="Path to app.py")

    p_con = sub.add_parser("contract", help="Generate JSON, TypeScript, Swift (iOS) & Kotlin (Android) contracts")
    p_con.add_argument("factory", help="Python import path module:factory returning an App")
    p_con.add_argument("--out", default="contract", help="Output directory")
    p_con.add_argument("--mobile", action="store_true", help="Also generate ProjectClient.swift and ProjectClient.kt")

    sub.add_parser("info", help="Show Project Framework version and capabilities")

    args = ap.parse_args(argv)
    if args.cmd == "new":
        created = scaffold(args.name, Path(args.dir), target=args.target)
        print(f"Created {created} (target={args.target})")
        return 0
    if args.cmd == "dev":
        return subprocess.call([sys.executable, args.path])
    if args.cmd == "contract":
        app = _load_factory(args.factory)
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        generated = contract_mod.mobile_files(app) if args.mobile else contract_mod.files(app)
        for fname, content in generated.items():
            (out / fname).write_text(content)
            print(f"Wrote {out / fname}")
        return 0
    if args.cmd == "info":
        print(f"Project Framework {__version__}")
        print("Targets:  Web (PWA), Desktop (Tauri / Native), iOS (Capacitor / Swift), Android (Capacitor / Kotlin)")
        print("Kits:     kits.dmx (Art-Net, sACN, USB DMX), kits.audio (beats, sections, live stems)")
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
