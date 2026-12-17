"""Bande-son originale du trailer, synthétisée (aucun échantillon externe, donc libre de droits).
Musique synthwave 110 BPM + bruitages calés sur les événements du metteur en scène.
Usage : python trailer_audio.py events.json sortie.wav
"""
import json
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 44100
data = json.load(open(sys.argv[1], encoding="utf-8"))
N = int(data["total"] * SR)
music = np.zeros(N)
sfx = np.zeros(N)
rng = np.random.default_rng(7)
t_all = np.arange(N) / SR


def add(buf, start, sig, gain=1.0):
    i = int(start * SR)
    if i >= N:
        return
    sig = sig[: N - i]
    buf[i : i + len(sig)] += sig * gain


def env(n, a=0.005, r=0.2):
    t = np.arange(n) / SR
    return np.minimum(1, t / a) * np.exp(-t / r)


def tone(freq, dur, shape="saw"):
    t = np.arange(int(dur * SR)) / SR
    ph = (t * freq) % 1
    if shape == "saw":
        return 2 * ph - 1
    if shape == "sq":
        return np.sign(np.sin(2 * np.pi * freq * t))
    return np.sin(2 * np.pi * freq * t)


def lp(x, cut):
    b, a = butter(2, cut / (SR / 2))
    return lfilter(b, a, x)


def hp(x, cut):
    b, a = butter(2, cut / (SR / 2), "high")
    return lfilter(b, a, x)


hz = lambda m: 440 * 2 ** ((m - 69) / 12)
BPM = 110
beat = 60 / BPM
# Am - F - C - G, deux mesures chacun.
CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
bars = int(data["total"] / (4 * beat)) + 1
intro_end = 8 * beat  # 2 mesures d'ambiance avant la rythmique
for bar in range(bars):
    t0 = bar * 4 * beat
    chord = CHORDS[(bar // 2) % 4]
    # Nappe : dents de scie désaccordées, filtrées.
    pad = sum(lp(tone(hz(m) * d, 4 * beat), 1800) for m in chord for d in (0.997, 1.003))
    pad *= np.minimum(1, np.arange(len(pad)) / (0.4 * SR)) * np.minimum(1, (len(pad) - np.arange(len(pad))) / (0.3 * SR))
    add(music, t0, pad, 0.05)
    if t0 < intro_end:
        continue
    for k in range(8):  # basse en croches
        n = int(0.9 * beat / 2 * SR)
        b = lp(tone(hz(chord[0] - 12), beat / 2 * 0.9, "sq"), 500) * env(n, 0.003, 0.18)
        add(music, t0 + k * beat / 2, b, 0.22)
    for k in range(16):  # arpège en doubles croches
        m = chord[k % 3] + 12 * (1 + (k // 3) % 2)
        n = int(beat / 4 * SR)
        add(music, t0 + k * beat / 4, lp(tone(hz(m), beat / 4, "sq"), 3000) * env(n, 0.002, 0.06), 0.035)
    for k in range(4):  # grosse caisse sur chaque temps
        n = int(0.35 * SR)
        tt = np.arange(n) / SR
        kick = np.sin(2 * np.pi * (50 + 120 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 9)
        add(music, t0 + k * beat, kick, 0.55)
    for k in (1, 3):  # caisse claire
        n = int(0.25 * SR)
        add(music, t0 + k * beat, hp(rng.normal(size=n), 1500) * env(n, 0.001, 0.07), 0.18)
    for k in range(8):  # charleston
        n = int(0.05 * SR)
        add(music, t0 + k * beat / 2 + beat / 4, hp(rng.normal(size=n), 7000) * env(n, 0.001, 0.015), 0.08)

for kind, t in data["events"]:
    if kind == "click":
        n = int(0.06 * SR)
        add(sfx, t, (tone(1800, 0.06, "sin") * 0.6 + hp(rng.normal(size=n), 3000) * 0.4) * env(n, 0.001, 0.012), 0.5)
    elif kind == "key":
        n = int(0.03 * SR)
        add(sfx, t, hp(rng.normal(size=n), 4000) * env(n, 0.0005, 0.006), 0.12)
    elif kind == "whoosh":
        n = int(0.45 * SR)
        noise = rng.normal(size=n)
        sweep = np.concatenate([lp(noise[i : i + 2205], 300 + 3500 * np.sin(np.pi * i / n)) for i in range(0, n, 2205)])[:n]
        add(sfx, t - 0.05, sweep * np.sin(np.pi * np.arange(n) / n) ** 2, 0.35)
    elif kind == "title":
        n = int(1.2 * SR)
        shimmer = sum(tone(hz(m), 1.2, "sin") for m in (76, 81, 88)) * env(n, 0.01, 0.5)
        add(sfx, t, shimmer, 0.12)
    elif kind == "boom":
        n = int(2.5 * SR)
        tt = np.arange(n) / SR
        boom = np.sin(2 * np.pi * (35 + 80 * np.exp(-tt * 6)) * tt) * np.exp(-tt * 1.6)
        add(sfx, t, boom + lp(rng.normal(size=n), 400) * np.exp(-tt * 3) * 0.5, 0.8)

# Fondu de la musique au début et à la fin.
fade = np.minimum(1, t_all / 2.0) * np.minimum(1, (data["total"] - t_all) / 3.0)
mix = music * fade + sfx
mix /= max(1e-9, np.abs(mix).max()) / 0.89
st = np.stack([mix, np.roll(mix, int(0.012 * SR)) * 0.9 + mix * 0.1], axis=1)  # léger élargissement stéréo
wavfile.write(sys.argv[2], SR, (st * 32767).astype(np.int16))
print("audio", round(data["total"], 1), "s,", len(data["events"]), "événements")
