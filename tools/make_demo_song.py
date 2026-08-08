"""Generate Encore's public demo song from scratch — no third-party audio.

Why this exists
---------------
Encore needs a song it can serve on a PUBLIC site. Every commercial track (and
most "free" ones) carries rights we would have to verify and honour, so instead
this script SYNTHESISES an original piece: every sample is computed here from
sine waves, and the lyrics below were written for this project. There is nothing
in the output that belongs to anyone else, which makes the licence question
answerable without trusting a third party's metadata.

It also makes a better demo than a random track would. The mix is built with a
deliberate stereo layout:

    - the LEAD melody and the bass sit dead CENTRE (identical in L and R)
    - the chord pads are panned hard LEFT and RIGHT

so the app's centre-channel removal (L − R) provably cancels the lead and bass
and leaves the pads — you can hear exactly what the DSP did, which is the whole
point of the feature.

The .lrc is emitted from the same note table that renders the audio, so the
word timings cannot drift out of sync with the melody.

Usage:  python tools/make_demo_song.py
Writes: backend/catalog_data/centre-line/{audio.mp3,lyrics.lrc,cover.png}
Requires ffmpeg on PATH for the mp3/png encode.
"""

import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import wave

SAMPLE_RATE = 44100
BPM = 90.0
BEAT = 60.0 / BPM

# (syllable, midi note, start beat, duration in beats) — one phrase per line.
# C4 = 60. The range is C4–C5, comfortable for most voices to sing along with.
PHRASES = [
    [("Hold ", 67, 0.0, 1.0), ("the ", 69, 1.0, 0.5), ("cen", 67, 1.5, 0.5),
     ("tre ", 64, 2.0, 1.0), ("line", 60, 3.0, 1.0)],
    [("and ", 64, 0.0, 0.5), ("let ", 65, 0.5, 0.5), ("the ", 67, 1.0, 0.5),
     ("sides ", 69, 1.5, 1.5), ("go", 67, 3.0, 1.0)],
    [("eve", 72, 0.0, 1.0), ("ry", 69, 1.0, 0.5), ("thing ", 67, 1.5, 0.5),
     ("you ", 65, 2.0, 1.0), ("hear", 64, 3.0, 1.0)],
    [("is ", 62, 0.0, 0.5), ("yours ", 64, 0.5, 1.5), ("to ", 65, 2.0, 0.5),
     ("sing", 67, 2.5, 1.5)],
]

# Chord per phrase (midi notes), spread across the stereo field.
CHORDS = [
    [60, 64, 67],  # C
    [57, 60, 64],  # Am
    [53, 57, 60],  # F
    [55, 59, 62],  # G
]

INTRO_BEATS = 4.0
PHRASE_BEATS = 4.0
REPEATS = 2
TAIL_BEATS = 4.0


def midi_to_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def envelope(t: float, dur: float, attack=0.02, release=0.12) -> float:
    """Simple AD/R shape so notes don't click at their edges."""
    if t < 0 or t > dur:
        return 0.0
    if t < attack:
        return t / attack
    if t > dur - release:
        return max(0.0, (dur - t) / release)
    return 1.0


def add_tone(left, right, *, freq, start_s, dur_s, amp, pan, harmonics, vibrato=0.0):
    """Mix one note into the buffers.

    pan: 0.0 = centre (identical in both channels — this is what L−R cancels),
         -1.0 = hard left, +1.0 = hard right.
    """
    start_i = int(start_s * SAMPLE_RATE)
    n = int(dur_s * SAMPLE_RATE)
    l_gain = amp * min(1.0, 1.0 - pan) if pan > 0 else amp
    r_gain = amp * min(1.0, 1.0 + pan) if pan < 0 else amp

    for i in range(n):
        idx = start_i + i
        if idx >= len(left):
            break
        t = i / SAMPLE_RATE
        env = envelope(t, dur_s)
        if env <= 0:
            continue
        # A touch of vibrato on the lead makes it read as a sung line to follow.
        f = freq * (1.0 + vibrato * math.sin(2 * math.pi * 5.2 * t)) if vibrato else freq
        phase = 2 * math.pi * f * t
        sample = sum(level * math.sin(phase * (h + 1)) for h, level in enumerate(harmonics))
        sample *= env
        left[idx] += sample * l_gain
        right[idx] += sample * r_gain


def build():
    total_beats = INTRO_BEATS + (len(PHRASES) * PHRASE_BEATS * REPEATS) + TAIL_BEATS
    total_s = total_beats * BEAT
    n_samples = int(total_s * SAMPLE_RATE)
    left = [0.0] * n_samples
    right = [0.0] * n_samples

    lrc_lines: list[tuple[float, list[tuple[float, str]]]] = []

    beat_cursor = INTRO_BEATS
    for rep in range(REPEATS):
        for p_idx, phrase in enumerate(PHRASES):
            chord = CHORDS[p_idx % len(CHORDS)]
            phrase_start_s = beat_cursor * BEAT

            # --- chord pad: hard left / hard right, so it SURVIVES L−R ---
            for c_i, note in enumerate(chord):
                pan = -1.0 if c_i % 2 == 0 else 1.0
                add_tone(
                    left, right,
                    freq=midi_to_freq(note),
                    start_s=phrase_start_s,
                    dur_s=PHRASE_BEATS * BEAT * 0.98,
                    # Deliberately generous: these pads are the ONLY thing left
                    # after L−R, so they have to carry the karaoke mix on their own.
                    amp=0.19,
                    pan=pan,
                    harmonics=[1.0, 0.28, 0.12],
                )

            # A wide off-beat pluck, hard-panned, purely so the cancelled mix
            # keeps a sense of rhythm once the centred bass is gone.
            for b in range(int(PHRASE_BEATS)):
                add_tone(
                    left, right,
                    freq=midi_to_freq(chord[-1] + 12),
                    start_s=phrase_start_s + (b + 0.5) * BEAT,
                    dur_s=BEAT * 0.35,
                    amp=0.11,
                    pan=1.0 if b % 2 == 0 else -1.0,
                    harmonics=[1.0, 0.4, 0.2],
                )

            # --- bass: dead centre, so it gets cancelled (honestly!) ---
            for b in range(int(PHRASE_BEATS)):
                add_tone(
                    left, right,
                    freq=midi_to_freq(chord[0] - 24),
                    start_s=phrase_start_s + b * BEAT,
                    dur_s=BEAT * 0.85,
                    amp=0.16,
                    pan=0.0,
                    harmonics=[1.0, 0.35, 0.1],
                )

            # --- lead melody: dead centre, the "vocal" the DSP removes ---
            words: list[tuple[float, str]] = []
            for syllable, note, off_beats, dur_beats in phrase:
                note_start = phrase_start_s + off_beats * BEAT
                add_tone(
                    left, right,
                    freq=midi_to_freq(note),
                    start_s=note_start,
                    dur_s=dur_beats * BEAT * 0.95,
                    amp=0.30,
                    pan=0.0,
                    harmonics=[1.0, 0.5, 0.25, 0.12],
                    vibrato=0.006,
                )
                words.append((note_start, syllable))
            lrc_lines.append((phrase_start_s, words))
            beat_cursor += PHRASE_BEATS

    # Normalise to a comfortable peak, leaving headroom.
    peak = max(max(abs(v) for v in left), max(abs(v) for v in right)) or 1.0
    gain = 0.89 / peak
    return [v * gain for v in left], [v * gain for v in right], lrc_lines, total_s


def write_wav(path, left, right):
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        frames = bytearray()
        for l, r in zip(left, right):
            frames += struct.pack(
                "<hh",
                int(max(-1.0, min(1.0, l)) * 32767),
                int(max(-1.0, min(1.0, r)) * 32767),
            )
        w.writeframes(bytes(frames))


def fmt_ts(seconds: float, bracket="[") -> str:
    close = "]" if bracket == "[" else ">"
    total_ms = int(round(seconds * 1000))
    m = total_ms // 60000
    s = (total_ms % 60000) // 1000
    cs = (total_ms % 1000) // 10
    return f"{bracket}{m:02d}:{s:02d}.{cs:02d}{close}"


def write_lrc(path, lrc_lines):
    """Enhanced LRC: a line tag plus a <mm:ss.cc> tag before every syllable, so
    the singing view can highlight word by word."""
    out = [
        "[ti:Centre Line]",
        "[ar:Encore Demo]",
        "[by:Generated by tools/make_demo_song.py — original work]",
    ]
    for line_start, words in lrc_lines:
        body = "".join(f"{fmt_ts(ts, '<')}{text}" for ts, text in words)
        out.append(f"{fmt_ts(line_start)}{body}")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")


def main():
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        sys.exit("ffmpeg not found on PATH — needed to encode the mp3.")

    dest = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "backend", "catalog_data", "centre-line",
    )
    os.makedirs(dest, exist_ok=True)

    print("synthesising...")
    left, right, lrc_lines, total_s = build()

    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "demo.wav")
        write_wav(wav_path, left, right)
        print(f"  {total_s:.2f}s stereo written")

        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", wav_path,
             "-codec:a", "libmp3lame", "-b:a", "192k", os.path.join(dest, "audio.mp3")],
            check=True,
        )

    write_lrc(os.path.join(dest, "lyrics.lrc"), lrc_lines)

    # A plain generated cover so the card isn't a placeholder.
    subprocess.run(
        [ffmpeg, "-y", "-loglevel", "error",
         "-f", "lavfi", "-i", "color=c=0x0b1a2e:s=600x600",
         "-vf", ("drawbox=x=0:y=298:w=600:h=4:color=0x38bdf8@0.9:t=fill,"
                 "drawtext=text='CENTRE':fontcolor=white:fontsize=86:x=(w-text_w)/2:y=150,"
                 "drawtext=text='LINE':fontcolor=0x38bdf8:fontsize=86:x=(w-text_w)/2:y=340,"
                 "drawtext=text='ENCORE DEMO':fontcolor=0x7dd3fc@0.65:fontsize=24:x=(w-text_w)/2:y=470"),
         "-frames:v", "1", os.path.join(dest, "cover.png")],
        check=True,
    )

    print(f"wrote {dest}")
    for name in sorted(os.listdir(dest)):
        print(f"  {name}  {os.path.getsize(os.path.join(dest, name)):,} bytes")


if __name__ == "__main__":
    main()
