"""Stage-level latency logging.

Gap 4 of the proposal claims nobody measures the cumulative cost of the
whole pipeline. This module exists so every stage is timed from the first
commit, rather than bolted on at the end.
"""
import time
from contextlib import contextmanager


class StageTimer:
    def __init__(self):
        self.stages = {}

    @contextmanager
    def stage(self, name):
        start = time.perf_counter()
        try:
            yield
        finally:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            self.stages.setdefault(name, []).append(elapsed_ms)

    def last(self, name):
        return self.stages[name][-1]

    def total_last(self):
        return sum(v[-1] for v in self.stages.values())

    def summary(self):
        out = {}
        for name, vals in self.stages.items():
            vals_sorted = sorted(vals)
            out[name] = {
                "n": len(vals),
                "mean_ms": sum(vals) / len(vals),
                "median_ms": vals_sorted[len(vals_sorted) // 2],
                "max_ms": vals_sorted[-1],
            }
        return out
