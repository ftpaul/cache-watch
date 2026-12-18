import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

const MONO = "Menlo, Consolas, 'DejaVu Sans Mono', monospace";
const SANS = "-apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const GRAY = '#949494'; // same as assets/line-gray.svg
const YELLOW = '#ffd700';

export const END = 340; // end card starts here
export const DURATION = 420;
const YELLOW_AT = 100;
const PRESS_AT = 262;

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const fade = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], clamp);

const CAPTIONS = [
  { from: 0, to: 100, text: 'You step away from your session.' },
  { from: 100, to: 178, text: '2 hours later, your cache expired.' },
  { from: 178, to: 252, text: 'A new session is likely to cost less.' },
  { from: 252, to: END - 8, text: 'One button copies a summary to take with you.' },
];

const Caption: React.FC<{ frame: number }> = ({ frame }) => (
  <>
    {CAPTIONS.map((c, i) => {
      const inO = i === 0 ? 1 : fade(frame, c.from - 4, c.from + 8);
      const o = Math.min(inO, 1 - fade(frame, c.to - 8, c.to));
      const y = i === 0 ? 0 : (1 - fade(frame, c.from - 4, c.from + 12)) * 18;
      return (
        <div key={c.text} style={{
          position: 'absolute', left: 0, right: 0, top: 215, textAlign: 'center',
          fontFamily: SANS, fontWeight: 700, fontSize: 72, color: 'white', letterSpacing: -1.5,
          opacity: o, transform: `translateY(${y}px)`,
        }}>{c.text}</div>
      );
    })}
  </>
);

const Terminal: React.FC<{ frame: number }> = ({ frame }) => {
  const { fps } = useVideoConfig();
  const enter = i0(frame, fps);

  // Countdown 42 -> 1 min, then the real string "less than 1 min left".
  const mins = Math.max(1, Math.round(interpolate(frame, [18, 92], [42, 1], { ...clamp, easing: Easing.inOut(Easing.quad) })));
  const warm = frame < YELLOW_AT;
  const text = warm
    ? `Cache: ${frame >= 92 ? 'less than 1' : mins} min left · Context: 215K`
    : 'Cache expired 2 h ago · Context: 215K, started at 101K. For a new task, a new session costs less.';
  const color = warm ? GRAY : YELLOW;

  const btn = spring({ frame: frame - YELLOW_AT - 2, fps, config: { damping: 200 } }); // 0 -> 1 reveals the button row
  const row = 70 * btn;
  const textFlash = interpolate(frame, [YELLOW_AT, YELLOW_AT + 6, YELLOW_AT + 24], [0, 1, 0], clamp);
  const press = interpolate(frame, [PRESS_AT, PRESS_AT + 5, PRESS_AT + 14], [1, 0.94, 1], clamp);
  const glow = interpolate(frame, [PRESS_AT, PRESS_AT + 6, PRESS_AT + 30], [0, 1, 0], clamp);

  return (
    <div style={{
      position: 'absolute', left: 40, right: 40, top: 430, height: 232 + row, borderRadius: 18,
      background: '#1a1a1a', border: '2px solid #2c2c2c', boxShadow: '0 30px 80px rgba(0,0,0,0.6)',
      opacity: enter, transform: `translateY(${(1 - enter) * 30}px)`, fontFamily: MONO,
    }}>
      <div style={{
        position: 'absolute', left: 40, top: 38, fontSize: 29, color, whiteSpace: 'nowrap',
        textShadow: `0 0 ${24 * textFlash}px rgba(255,215,0,${0.9 * textFlash})`,
      }}>{text}</div>
      {btn > 0.01 && (
        <div style={{
          position: 'absolute', left: 40, top: 98, fontSize: 29, fontWeight: 700, color: 'white',
          opacity: btn, transform: `scale(${press})`, transformOrigin: 'left center',
          padding: '4px 14px', margin: '-4px -14px', borderRadius: 8,
          outline: `3px solid rgba(255,215,0,${glow})`,
        }}>[ Copy summary ]</div>
      )}
      <div style={{ position: 'absolute', left: 40, right: 40, top: 100 + row, borderTop: '2px solid #808080' }} />
      <div style={{ position: 'absolute', left: 40, top: 126 + row, fontSize: 29, color: '#e6e6e6' }}>❯</div>
      <div style={{ position: 'absolute', left: 40, right: 40, top: 176 + row, borderTop: '2px solid #808080' }} />
    </div>
  );
};
// Terminal is visible from frame 0 (thumbnail frame is not black).
const i0 = (frame: number, fps: number) => 0.6 + 0.4 * spring({ frame, fps, config: { damping: 200 } });

const EndCard: React.FC<{ frame: number }> = ({ frame }) => {
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 18 } });
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', opacity: fade(frame, 0, 10) }}>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 140, color: 'white', letterSpacing: 0, transform: `scale(${0.92 + 0.08 * s})` }}>
        stay-or-go
      </div>
      <div style={{ fontFamily: SANS, fontSize: 48, color: '#cfcfcf', marginTop: 28, opacity: fade(frame, 10, 24) }}>
        Continue this Claude Code session, or start a new one?
      </div>
      <div style={{
        fontFamily: MONO, fontSize: 32, color: YELLOW, marginTop: 70, padding: '22px 36px',
        border: '2px solid #3a3a3a', borderRadius: 12, background: '#1a1a1a', opacity: fade(frame, 24, 36),
      }}>
        /plugin install stay-or-go --marketplace ftpaul/stay-or-go
      </div>
    </AbsoluteFill>
  );
};

export const StayOrGo: React.FC = () => {
  const frame = useCurrentFrame();
  const main = 1 - fade(frame, END - 10, END); // main scene is fully gone before the end card starts
  return (
    <AbsoluteFill style={{ backgroundColor: '#0c0c0d' }}>
      {frame < END && (
        <AbsoluteFill style={{ opacity: main }}>
          <Caption frame={frame} />
          <Terminal frame={frame} />
        </AbsoluteFill>
      )}
      {frame >= END && <EndCard frame={frame - END} />}
    </AbsoluteFill>
  );
};
