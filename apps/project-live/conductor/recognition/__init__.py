"""The recognition algorithms, with no app code: plain functions and classes over audio and text.

    music/      find and follow a song from its sound
                features (CENS chroma, key, tempo) · stream (live chroma from past audio only)
                identify (which song and key: OTI + subsequence DTW) · track (where in it: online DTW)
                library (reference recordings on disk)
    lyrics.py   find and follow a song from its words (Whisper + fuzzy alignment)
    timing.py   a small stopwatch for the evaluation scripts
"""
