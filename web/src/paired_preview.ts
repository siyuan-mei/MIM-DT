// V5 paired motion preview: ONE offline-encoded movie (activation on | off, same camera, every solver output frame) shared by the
// homepage Figure 2 and the /demo/ entry. No WebGL, no Three.js, no GLB. The <source> elements carry data-src only, so an offscreen
// or never-used player requests no bytes; proximity attaches the sources (the browser then picks ONE supported encoding, MP4 first),
// substantial visibility starts playback when motion is allowed, explicit pause is remembered.
export type PairState = 'poster' | 'loading' | 'playing' | 'paused' | 'failed';
export interface PairMeta { fps: number; frames: number; peak: number; time: number[]; knee: number[]; act: number[]; excluded: number[] }

/** constant-rate export, one encoded frame per solver output frame (figure1.json video.frame_map = identity) */
export function solverFrame(mediaTime: number, fps: number, frameCount: number) {
  return Math.min(frameCount - 1, Math.max(0, Math.floor(mediaTime * fps + 1e-6)));
}
export function warmPair(video: HTMLVideoElement) {
  if (video.dataset.attached === '1') return;
  video.dataset.attached = '1'; video.preload = 'auto';
  for (const s of video.querySelectorAll<HTMLSourceElement>('source[data-src]')) s.src = s.dataset.src!;
  video.load();
}
export function motionAllowed() {
  const rm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sd = !!(navigator as any).connection?.saveData;
  return !rm && !sd;
}
export function metaFromFigure1(f1: any, ev: any): PairMeta {
  const v = f1.video, tr = f1.trace;
  return { fps: v.fps, frames: v.frames, peak: v.peak_frame ?? f1.frame, time: tr.time_s, knee: tr.knee_deg, act: tr.activation, excluded: ev?.promotion?.inadmissible_frames ?? [] };
}

export class PairedPreview {
  state: PairState = 'poster';
  /** true after the reader pressed pause: scrolling back or returning to the tab does not restart playback */
  userPaused = false;
  private visible = false; private pauseSeq = 0; private everPlayed = false; private lastFrame = -1;
  constructor(readonly video: HTMLVideoElement, readonly meta: PairMeta, readonly on: { frame?: (k: number) => void; state?: (s: PairState) => void } = {}) {
    const v = video;
    v.addEventListener('playing', () => { this.everPlayed = true; this.set('playing'); });
    v.addEventListener('pause', () => { if (this.state !== 'failed') this.set(this.everPlayed || v.currentTime > 0 ? 'paused' : 'poster'); });
    v.addEventListener('waiting', () => { if (this.state === 'playing') this.set('loading'); });
    v.addEventListener('seeked', () => this.tick());
    v.addEventListener('timeupdate', () => this.tick());
    // failure = no playable source left (sources skipped by type fire no error) or a decode/network error on the element
    // failed = every source exhausted (NETWORK_NO_SOURCE) after the sources were attached (inert data-src sources also 'fail' before), or a
    // media error on the LAST candidate; an error on the MP4 while the WebM is still to be tried is not a failure
    const check = () => setTimeout(() => {
      if (v.dataset.attached !== '1') return; const srcs = [...v.querySelectorAll('source')].map((x) => x.src);
      if (v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE || (v.error && v.currentSrc && v.currentSrc === srcs[srcs.length - 1])) this.set('failed');
    }, 30);
    v.addEventListener('error', check, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.autoPause(); else this.maybeAuto(); });
    const loop = (_now: number, md?: { mediaTime: number }) => { this.tick(md?.mediaTime); this.rvfc(loop); };
    this.rvfc(loop);
  }
  private rvfc(cb: (now: number, md?: { mediaTime: number }) => void) {
    const v = this.video as any;
    if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(cb); else requestAnimationFrame((n) => cb(n));
  }
  private set(s: PairState) { if (this.state === s) return; this.state = s; this.video.dataset.state = s; this.on.state?.(s); this.tick(); }
  /** solver frame currently on screen: the poster IS frame `peak`, whatever currentTime says before playback */
  displayedFrame(mediaTime?: number) {
    if (!this.everPlayed && this.video.currentTime === 0) return this.meta.peak;
    return solverFrame(mediaTime ?? this.video.currentTime, this.meta.fps, this.meta.frames);
  }
  private tick(mediaTime?: number) { const k = this.displayedFrame(mediaTime); if (k !== this.lastFrame) { this.lastFrame = k; this.on.frame?.(k); } }
  warm() { if (this.state !== 'failed') warmPair(this.video); }
  async play(explicit = false) {
    if (this.state === 'failed') return;
    if (explicit) this.userPaused = false;
    this.warm(); const ps = this.pauseSeq;   // only a later pause/hide/3D launch cancels this play (not another play request)
    if (this.state === 'poster') this.set('loading');
    try { await this.video.play(); } catch { if (ps === this.pauseSeq && this.video.paused && (this.state as PairState) !== 'failed') this.set(this.everPlayed ? 'paused' : 'poster'); return; }
    if (ps !== this.pauseSeq || (!explicit && (!this.visible || document.hidden || this.userPaused))) this.video.pause();   // a pause/hide/3D launch won the race
  }
  pause(explicit = false) { if (explicit) this.userPaused = true; this.pauseSeq++; this.video.pause(); }
  private autoPause() { if (!this.video.paused) { this.pauseSeq++; this.video.pause(); } }
  private maybeAuto() { if (this.visible && !document.hidden && !this.userPaused && motionAllowed() && this.state !== 'failed') this.play(false); }
  /** proximity (≈300 px) warms; ≥ 50 % visibility plays when allowed; leaving the viewport pauses */
  observe(el: Element) {
    if (typeof IntersectionObserver !== 'function') { this.warm(); return; }
    new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) this.warm(); }, { rootMargin: '300px' }).observe(el);
    // hysteresis: auto-play needs ≥ 50 % in view; pausing happens only when the figure is essentially offscreen (< 10 %), so scrolling to
    // the controls under a tall figure does not stop the movie the reader just started
    new IntersectionObserver((es) => { const e = es[es.length - 1]; const r = e.isIntersecting ? e.intersectionRatio : 0;
      this.visible = r >= 0.5 || (this.visible && r >= 0.1); if (r >= 0.5) this.maybeAuto(); else if (r < 0.1) this.autoPause(); },
      { threshold: [0, 0.1, 0.5, 1] }).observe(el);
  }
  /** jump to a solver frame (peak-frame inspection, tests) */
  seekFrame(k: number) {
    this.warm(); const go = () => { this.video.currentTime = (k + 0.5) / this.meta.fps; };
    if (this.video.readyState >= 1) go(); else this.video.addEventListener('loadedmetadata', go, { once: true });
  }
}
