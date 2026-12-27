# Lab

Research for the project report. Nothing here is needed to run Project Live.

```
scripts/     evaluation and training (run from the repository root: uv run python lab/scripts/<name>.py)
  make_test_audio.py   synthetic songs and degraded queries -> references/, queries/
  build_library.py     references/ -> results/library.npz
  eval_m1.py           music identification accuracy and speed -> results/m1_results.csv
  simulate_live.py     the live tracker over the queries, as if a band played them
  identify_clip.py     identify one clip
  eval_lyrics.py       lyric following on a real recording (as the live listener hears it)
  tune_tracker.py      fit the lyric tracker's settings to saved recordings
  export_dataset.py    cut taught songs into clips for fine-tuning Whisper -> dataset/, dataset.zip
  train_decision.py    train the go-live model from session logs
training/    the Colab notebook that fine-tunes Whisper on sung lyrics
references/ queries/ results/ dataset/   generated data (not in git)
```
