"""python -m conductor [--port 8765]: start the engine."""
import argparse

import uvicorn

from . import server

ap = argparse.ArgumentParser(prog="python -m conductor", description="Start the Project Live engine.")
ap.add_argument("--port", type=int, default=server.PORT)
server.PORT = ap.parse_args().port
# every interface, so iPads can reach /remote; server.LocalOnly keeps everything else to this Mac
uvicorn.run(server.app, host="0.0.0.0", port=server.PORT, log_level="warning")
