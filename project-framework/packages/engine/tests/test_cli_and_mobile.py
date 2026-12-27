import json
from project_framework import App, Hub, Module, StateModel, command
from project_framework import cli, contract


class _DemoModel(StateModel):
    def __init__(self, publish):
        super().__init__(publish)
        self.count = 0

    def state(self):
        return {"count": self.count}


class _DemoModule(Module):
    id, title = "demo", "Demo"

    @command("bump_counter")
    def bump(self, amount: int = 1, label: str = "tap"):
        """Increase the counter."""
        self.show.count += amount


def test_mobile_contract_generates_swift_and_kotlin():
    hub = Hub()
    app = App(_DemoModel(hub.publish), hub.publish, [_DemoModule])
    out = contract.mobile_files(app)
    assert set(out) == {"commands.json", "types.d.ts", "ProjectClient.swift", "ProjectClient.kt"}
    assert "public func bumpCounter(amount: Double? = nil, label: String? = nil)" in out["ProjectClient.swift"]
    assert "fun bumpCounter(amount: Double? = null, label: String? = null)" in out["ProjectClient.kt"]


def test_cli_scaffolds_cross_platform_app(tmp_path):
    root = cli.scaffold("Stage Companion", tmp_path, target="all")
    assert root.name == "stage-companion"
    assert (root / "app.py").exists()
    assert (root / "ui" / "index.html").exists()
    assert (root / "ui" / "main.js").exists()
    assert (root / "ui" / "manifest.webmanifest").exists()
    assert (root / "capacitor.config.ts").exists()
    pkg = json.loads((root / "package.json").read_text())
    assert "ios" in pkg["scripts"] and "android" in pkg["scripts"]


def test_cli_info_runs_cleanly(capsys):
    assert cli.main(["info"]) == 0
    out = capsys.readouterr().out
    assert "Project Framework" in out and "iOS" in out and "Android" in out
