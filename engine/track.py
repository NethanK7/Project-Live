"""Online position tracking (online DTW).

Given the song and key from identification, follow where the band is in
the reference, one frame at a time, using only the past.

For each new live frame every nearby reference frame gets a score:
    how badly it matches the live frame  +  the cheapest way to get there
where "getting there" is one of three moves since the last frame:
    stay    (band is slower than the reference)
    step 1  (same tempo)
    step 2  (band is faster)
The reference frame with the lowest running total is the current position.
"""
import numpy as np


class OnlineTracker:
    def __init__(self, ref, start_frame=0, back=10, ahead=40,
                 stay_pen=0.05, skip_pen=0.05, start_spread=0.02):
        self.ref = ref                       # (12, N) unit-length frames
        self.N = ref.shape[1]
        self.back, self.ahead = back, ahead
        self.stay_pen, self.skip_pen = stay_pen, skip_pen
        # Running cost: 0 at the estimated start, rising gently either side
        # so a slightly wrong first estimate can still be corrected.
        self.D = np.abs(np.arange(self.N) - start_frame) * start_spread
        self.pos = int(start_frame)

    def step(self, x):
        """Feed one live chroma frame. Returns (ref_frame, match_cost 0..1)."""
        lo = max(0, self.pos - self.back)
        hi = min(self.N, self.pos + self.ahead)
        local = 1.0 - self.ref[:, lo:hi].T @ x            # cosine distance

        padded = np.concatenate([[np.inf, np.inf], self.D])   # padded[j+2] == D[j]
        stay = padded[lo + 2:hi + 2] + self.stay_pen
        one = padded[lo + 1:hi + 1]
        two = padded[lo:hi] + self.skip_pen
        total = local + np.minimum(np.minimum(stay, one), two)

        best = int(np.argmin(total))
        new = np.full(self.N, np.inf)
        new[lo:hi] = total - total[best]                  # keep numbers small
        self.D = new
        self.pos = lo + best
        return self.pos, float(local[best])
