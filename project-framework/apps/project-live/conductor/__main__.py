"""python -m conductor [--port 8765]: start the engine."""
import argparse
import os
import signal
import threading
import time

import uvicorn

from . import server

ap = argparse.ArgumentParser(prog="python -m conductor", description="Start the Project Live engine.")
ap.add_argument("--port", type=int, default=server.PORT)
server.PORT = ap.parse_args().port


def follow_parent(pid, every=1.0):
    """Started by the desktop app (PL_PARENT_PID): stop cleanly, saving the show, once the app is gone."""
    while True:
        time.sleep(every)
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            os.kill(os.getpid(), signal.SIGTERM)       # uvicorn's own graceful shutdown: modules stop, files are saved
            return
        except PermissionError:
            pass                                       # it exists (owned by someone else): keep running


if os.environ.get("PL_PARENT_PID", "").isdigit():
    threading.Thread(target=follow_parent, args=(int(os.environ["PL_PARENT_PID"]),), daemon=True).start()
# every interface, so iPads can reach /remote; server.LocalOnly keeps everything else to this Mac
uvicorn.run(server.app, host="0.0.0.0", port=server.PORT, log_level="warning")
