"""P6 — Surface EMG -> excitation -> activation (conventional processing, no learning).

Data: UCI "EMG dataset in Lower Limb" (CC BY 4.0), normal subject 1, seated knee extension (1Nsen):
RF, BF, VM, ST sEMG in mV at 1000 Hz + knee goniometer (50 Hz, up-sampled by the device software to 1 kHz).
EMG and goniometer come from the SAME recording (one Biometrics DataLOG) -> no clock synchronization is
needed; they are NOT from the MRI subject (cross-subject transfer).
Pipeline per channel: DC removal -> 4th-order zero-phase Butterworth band-pass 20-450 Hz -> full-wave
rectification -> 4th-order zero-phase low-pass 6 Hz (envelope) -> normalization by the trial's peak envelope
(no MVC available: relative normalization) -> first-order activation dynamics
    da/dt = (e - a) / tau,  tau = tau_act (e > a) or tau_deact (e <= a)   (Zajac 1989; Thelen 2003 values)
Activation is mechanical activation, not force. VM is used as the quadriceps proxy for VL (VL not recorded).
"""
import json, os
from pathlib import Path
import numpy as np
from scipy.signal import butter, filtfilt, welch, iirnotch, resample_poly
import matplotlib.pyplot as plt

from mimdt import ROOT

SRC = Path(os.environ["MIMDT_WORK"]) / "extracted/uci/SEMG_DB1/N_TXT/1Nsen.txt"
OUT = ROOT / "results" / "motion"; FIG = ROOT / "results" / "figures"
WEB = ROOT / "web" / "public" / "demo-data" / "signals"
FS = 1000.0
CH = {"RF": 0, "BF": 1, "VM": 2, "ST": 3}


def load(path):
    rows = []
    for l in open(path, encoding="latin1"):
        p = l.split()
        if len(p) == 5:
            try: rows.append([float(x) for x in p])
            except ValueError: pass
    return np.array(rows)


MAINS = 60.0  # Hz (recordings from Colombia); notch applied only if a spectral peak is detected (see main)
NOTCH = {"on": False}


def mains_peak_ratio(x, fs=FS):
    f, P = welch(x - x.mean(), fs=fs, nperseg=4096)
    peak = P[(f > MAINS - 1) & (f < MAINS + 1)].max()
    neigh = np.median(P[((f > MAINS - 10) & (f < MAINS - 3)) | ((f > MAINS + 3) & (f < MAINS + 10))])
    return float(peak / neigh)


def envelope(x, fs=FS, band=(20, 450), lp=6.0):
    x = x - x.mean()
    if NOTCH["on"]:
        for h in (1, 2, 3):
            b, a = iirnotch(MAINS * h, 30.0, fs); x = filtfilt(b, a, x)
    b, a = butter(4, [band[0] / (fs / 2), band[1] / (fs / 2)], btype="band"); bp = filtfilt(b, a, x)
    rect = np.abs(bp)
    b2, a2 = butter(4, lp / (fs / 2)); env = filtfilt(b2, a2, rect)
    return bp, rect, np.maximum(env, 0)


def activation(e, dt=1 / FS, tau_act=0.015, tau_deact=0.050):
    a = np.zeros_like(e); a[0] = e[0]
    for i in range(1, len(e)):
        tau = tau_act if e[i] > a[i - 1] else tau_deact
        a[i] = a[i - 1] + dt * (e[i] - a[i - 1]) / tau
    return np.clip(a, 0, 1)


def main():
    OUT.mkdir(parents=True, exist_ok=True); FIG.mkdir(parents=True, exist_ok=True); WEB.mkdir(parents=True, exist_ok=True)
    d = load(SRC); t = np.arange(len(d)) / FS
    knee = d[:, 4]
    res = {"source": "UCI EMG dataset in Lower Limb (doi:10.24432/C5ZW3P, CC BY 4.0), file N_TXT/1Nsen.txt",
           "fs_hz": FS, "duration_s": float(t[-1]), "n_samples": int(len(d)),
           "knee_goniometer_deg": {"min": float(knee.min()), "max": float(knee.max())},
           "provenance": ["measured_emg", "measured_motion", "cross_subject_transfer"], "channels": {}}
    ratios = {name: mains_peak_ratio(d[:, c]) for name, c in CH.items()}
    NOTCH["on"] = max(ratios["VM"], ratios["RF"]) > 5.0
    res["mains_60hz_peak_to_neighbour_ratio"] = ratios
    res["notch_applied"] = {"on": NOTCH["on"], "rule": "IIR notch (Q=30) at 60/120/180 Hz if peak/neighbour PSD ratio > 5 in VM or RF"}
    sig = {}
    for name, c in CH.items():
        x = d[:, c]
        f, P = welch(x - x.mean(), fs=FS, nperseg=2048)
        bp, rect, env = envelope(x)
        e = env / env.max()
        a = activation(e)
        sig[name] = dict(raw=x, bp=bp, rect=rect, env=env, e=e, a=a)
        res["channels"][name] = {"raw_rms_mV": float(np.sqrt(np.mean((x - x.mean()) ** 2))), "peak_envelope_mV": float(env.max()),
                                 "median_power_freq_hz": float(f[np.searchsorted(np.cumsum(P) / P.sum(), 0.5)]),
                                 "power_frac_below_20hz": float(P[f < 20].sum() / P.sum()), "power_frac_above_450hz": float(P[f > 450].sum() / P.sum())}
    # sensitivity of the VM activation to dynamics constants and envelope cutoff (no ground truth -> spread only)
    base = sig["VM"]["a"]; sens = {}
    for ta, td in [(0.010, 0.040), (0.020, 0.060), (0.015, 0.100)]:
        aa = activation(sig["VM"]["e"], tau_act=ta, tau_deact=td)
        sens[f"tau_act={ta},tau_deact={td}"] = {"max_abs_diff": float(np.abs(aa - base).max()), "rmse": float(np.sqrt(np.mean((aa - base) ** 2)))}
    for lp in (4.0, 10.0):
        _, _, env = envelope(sig["VM"]["raw"], lp=lp); aa = activation(env / env.max())
        sens[f"envelope_lp={lp}Hz"] = {"max_abs_diff": float(np.abs(aa - base).max()), "rmse": float(np.sqrt(np.mean((aa - base) ** 2)))}
    res["vm_activation_sensitivity"] = sens
    # relation between activation and kinematics (descriptive, not a validation): lag between VM activation
    # and knee extension velocity (negative d(knee)/dt), via cross-correlation over +-1 s
    kv = -np.gradient(filtfilt(*butter(2, 6 / (FS / 2)), knee), 1 / FS)
    aa = base - base.mean(); vv = kv - kv.mean()
    lags = np.arange(-1000, 1001, 5)
    cc = [np.corrcoef(aa[max(0, -l):len(aa) - max(0, l)], vv[max(0, l):len(vv) - max(0, -l)])[0, 1] for l in lags]
    k = int(np.nanargmax(cc))
    res["vm_activation_vs_knee_extension_velocity"] = {"max_corr": float(cc[k]), "lag_ms": float(lags[k]),
                                                       "note": "lag<0: activation lags velocity; descriptive only"}
    # quasi-static gravitational knee-extension demand when seated (hip 90 deg): M_g ∝ cos(knee flexion)
    dem = np.cos(np.radians(filtfilt(*butter(2, 6 / (FS / 2)), knee))); dd = dem - dem.mean()
    cc2 = [np.corrcoef(aa[max(0, -l):len(aa) - max(0, l)], dd[max(0, l):len(dd) - max(0, -l)])[0, 1] for l in lags]
    k2 = int(np.nanargmax(cc2))
    res["vm_activation_vs_gravity_demand"] = {"corr_at_zero_lag": float(cc2[list(lags).index(0)]), "max_corr": float(cc2[k2]),
        "lag_ms_demand_after_activation": float(lags[k2]),
        "note": "demand proxy cos(knee flexion) for a seated shank; descriptive plausibility check within the same recording, "
                "NOT independent validation of activation or force"}
    # ---- figure ----
    sl = slice(0, len(t))
    fig, ax = plt.subplots(6, 1, figsize=(11, 12), sharex=True)
    ax[0].plot(t, knee, "k"); ax[0].set_ylabel("knee flexion\n(goniometer, °)")
    ax[1].plot(t, sig["VM"]["raw"], lw=0.4); ax[1].set_ylabel("VM raw (mV)")
    ax[2].plot(t, sig["VM"]["bp"], lw=0.4, c="C1"); ax[2].set_ylabel("band-pass\n20–450 Hz")
    ax[3].plot(t, sig["VM"]["rect"], lw=0.3, c="0.6"); ax[3].plot(t, sig["VM"]["env"], c="C3"); ax[3].set_ylabel("rectified +\n6 Hz envelope")
    ax[4].plot(t, sig["VM"]["e"], c="C3", label="excitation e (VM)"); ax[4].plot(t, sig["RF"]["e"], c="C0", alpha=0.7, label="excitation e (RF)")
    ax[4].set_ylabel("normalized\n(trial peak)"); ax[4].legend(loc="upper right", fontsize=8)
    ax[5].plot(t, sig["VM"]["e"], c="0.7", label="e"); ax[5].plot(t, sig["VM"]["a"], c="C2", label="activation a (τ 15/50 ms)")
    ax[5].set_ylabel("activation"); ax[5].legend(loc="upper right", fontsize=8); ax[5].set_xlabel("time (s)")
    fig.suptitle("Measured sEMG → activation (UCI subject N1, seated knee extension; cross-subject, CC BY 4.0)")
    fig.tight_layout(); fig.savefig(FIG / "emg_processing.png", dpi=110); plt.close(fig)
    # ---- exports: 50 Hz common timeline (matches motion_uci_seated_extension.json) + 250 Hz band-passed VM ----
    step = 20
    # V4: display copies must not alias the 20-450 Hz band into 0-125 Hz ([::4] did); never fed to the solver
    disp = lambda x: resample_poly(np.asarray(x, float), 1, 4)[: (len(x) + 3) // 4]
    web = {"source": res["source"], "license": "CC BY 4.0 (Sanchez & Sotelo 2014)", "provenance": res["provenance"],
           "time": t[::step].round(4).tolist(), "knee_deg": knee[::step].round(3).tolist(),
           "excitation": {k: v["e"][::step].round(4).tolist() for k, v in sig.items()},
           "activation_VM": sig["VM"]["a"][::step].round(4).tolist(), "activation_RF": sig["RF"]["a"][::step].round(4).tolist(),
           "emg_vm_bandpass_250hz": {"time0": 0.0, "dt": 0.004, "mV": disp(sig["VM"]["bp"]).round(4).tolist()},
           "channels": {k: {"raw_mV_250hz": disp(v["raw"] - v["raw"].mean()).round(4).tolist(),
                            "bandpass_mV_250hz": disp(v["bp"]).round(4).tolist(),
                            "envelope_mV_50hz": v["env"][::step].round(5).tolist(),
                            "excitation_50hz": v["e"][::step].round(4).tolist(),
                            "activation_50hz": v["a"][::step].round(4).tolist(),
                            "noise_level": bool(res["channels"][k]["raw_rms_mV"] < 0.005)} for k, v in sig.items()},
           "display_note": "raw and band-passed traces are anti-alias resampled 1 kHz -> 250 Hz (polyphase FIR, scipy resample_poly) for display only; all processing and every solver input used the 1 kHz signal",
           "normalization": "relative to trial peak envelope (no MVC recorded)", "quadriceps_proxy_for_VL": "VM",
           "tau_act_s": 0.015, "tau_deact_s": 0.050}
    json.dump(web, open(WEB / "emg_uci_n1_seated.json", "w"))
    json.dump(res, open(OUT / "emg_report.json", "w"), indent=1)
    print(json.dumps({k: res[k] for k in ["knee_goniometer_deg", "mains_60hz_peak_to_neighbour_ratio", "notch_applied", "channels", "vm_activation_vs_knee_extension_velocity", "vm_activation_vs_gravity_demand"]}, indent=1))


if __name__ == "__main__":
    main()
