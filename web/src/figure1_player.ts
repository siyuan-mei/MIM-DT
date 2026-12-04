// Figure 1 player: four muted inline videos in two synchronized pairs (MRI input | segmentation; knee motion | muscle close-up).
// Each pair has one master (time reference) and one follower; the follower is corrected only when it drifts by more than one frame
// (no seeking on every frame). Sources stay inert (data-src) until the figure is near the viewport; playback starts at ≥ 50 %
// visibility when motion is allowed (not with reduced motion or data saver), pauses offscreen or in a hidden tab, and an explicit
// pause is remembered. A failed video keeps its poster.
import { warmPair, motionAllowed } from './paired_preview';

type Pair = { master: HTMLVideoElement; follower: HTMLVideoElement; fps: number };
export type Src = { mp4: string; webm: string; poster: string; mp4type: string; webmtype: string };
export class TeaserPlayer {
  readonly videos: HTMLVideoElement[]; readonly pairs: Pair[] = [];
  userPaused = false; private visible = false; private pauseSeq = 0; corrections = 0;
  onState?: (playing: boolean) => void;
  constructor(readonly root: HTMLElement, fps: Record<string, number> = {}) {
    this.videos = [...root.querySelectorAll<HTMLVideoElement>('video.f1g-v')];
    for (const pair of ['mri', 'motion']) {
      const m = this.videos.find((v) => v.dataset.pair === pair && v.dataset.role === 'master'), f = this.videos.find((v) => v.dataset.pair === pair && v.dataset.role === 'follower');
      if (m && f) this.pairs.push({ master: m, follower: f, fps: fps[pair] ?? 25 });
    }
    for (const v of this.videos) {
      v.addEventListener('playing', () => this.onState?.(this.playing()));
      v.addEventListener('pause', () => this.onState?.(this.playing()));
      v.addEventListener('error', () => setTimeout(() => { if (v.dataset.attached === '1' && (v.error || v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE)) v.dataset.state = 'failed'; }, 30), true);
    }
    for (const p of this.pairs) this.syncLoop(p);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.autoPause(); else this.maybeAuto(); });
  }
  playing() { return this.videos.some((v) => !v.paused); }
  warm() { for (const v of this.videos) warmPair(v); }
  /** follower := master time when they drift by more than one frame (and at loop wrap) */
  private syncLoop(p: Pair) {
    let last = 0;
    const fix = (t: number) => {
      const d = p.follower.currentTime - t; const wrap = t + 0.25 < last; last = t;
      if (p.follower.readyState >= 2 && (wrap || Math.abs(d) > 1 / p.fps)) { p.follower.currentTime = t; this.corrections++; }
      if (!p.master.paused && p.follower.paused && p.follower.dataset.state !== 'failed') p.follower.play().catch(() => {});
    };
    const v = p.master as any;
    if (typeof v.requestVideoFrameCallback === 'function') { const cb = (_n: number, md: { mediaTime: number }) => { fix(md.mediaTime); v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }
    else p.master.addEventListener('timeupdate', () => fix(p.master.currentTime));
    p.master.addEventListener('seeked', () => { p.follower.currentTime = p.master.currentTime; });
    p.master.addEventListener('pause', () => { if (!p.follower.paused) p.follower.pause(); p.follower.currentTime = p.master.currentTime; });
  }
  async play(explicit = false) {
    if (explicit) this.userPaused = false;
    this.warm(); const ps = this.pauseSeq;
    for (const p of this.pairs) { if (p.follower.readyState >= 1 && p.master.readyState >= 1) p.follower.currentTime = p.master.currentTime; }
    await Promise.all(this.videos.filter((v) => v.dataset.state !== 'failed').map((v) => v.play().catch(() => undefined)));
    if (ps !== this.pauseSeq || (!explicit && (!this.visible || document.hidden || this.userPaused))) this.pauseAll();
  }
  pause(explicit = false) { if (explicit) this.userPaused = true; this.pauseAll(); }
  private pauseAll() { this.pauseSeq++; for (const v of this.videos) if (!v.paused) v.pause(); }
  private autoPause() { if (this.playing()) this.pauseAll(); }
  private maybeAuto() { if (this.visible && !document.hidden && !this.userPaused && motionAllowed()) this.play(false); }
  observe(el: Element) {
    if (typeof IntersectionObserver !== 'function') { this.warm(); return; }
    new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) this.warm(); }, { rootMargin: '300px' }).observe(el);
    new IntersectionObserver((es) => { const e = es[es.length - 1]; const r = e.isIntersecting ? e.intersectionRatio : 0;
      this.visible = r >= 0.5 || (this.visible && r >= 0.1); if (r >= 0.5) this.maybeAuto(); else if (r < 0.1) this.autoPause(); }, { threshold: [0, 0.1, 0.5, 1] }).observe(el);
  }
  private swapVersion = 0;
  /** switch one pair (e.g. the movement of the lower panels) atomically: both videos get their new poster and sources in the same
   *  synchronous step, playback restarts from frame 0 together once both are ready; a newer switch supersedes an older one */
  async swapPair(pair: 'mri' | 'motion', a: Src, b: Src, fps?: number): Promise<boolean> {
    const p = this.pairs.find((x) => x.master.dataset.pair === pair); if (!p) return false;
    const v = ++this.swapVersion; const resume = this.playing() || (this.visible && !this.userPaused && !document.hidden && motionAllowed());
    this.pauseSeq++; p.master.pause(); p.follower.pause();
    const apply = (vid: HTMLVideoElement, s: Src) => {
      vid.poster = s.poster; const src = vid.querySelectorAll('source');
      src[0].dataset.src = s.mp4; src[0].type = `video/mp4; codecs="${s.mp4type}"`; src[1].dataset.src = s.webm; src[1].type = `video/webm; codecs="${s.webmtype}"`;
      if (vid.dataset.attached === '1') { src[0].src = s.mp4; src[1].src = s.webm; delete vid.dataset.state; vid.load(); }
    };
    apply(p.master, a); apply(p.follower, b); if (fps) p.fps = fps;
    if (p.master.dataset.attached !== '1') return true;
    const ready = (vid: HTMLVideoElement) => new Promise<void>((res) => { if (vid.readyState >= 2) return res(); const done = () => res();
      vid.addEventListener('loadeddata', done, { once: true }); vid.addEventListener('error', done, { once: true }); setTimeout(done, 10000); });
    await Promise.all([ready(p.master), ready(p.follower)]);
    if (v !== this.swapVersion) return false;
    p.master.currentTime = 0; p.follower.currentTime = 0;
    if (resume) await Promise.all([p.master, p.follower].map((x) => x.play().catch(() => undefined)));
    return true;
  }
  /** max |follower − master| over the pairs (seconds); QA hook */
  drift() { return Math.max(0, ...this.pairs.map((p) => Math.abs(p.follower.currentTime - p.master.currentTime))); }
}
