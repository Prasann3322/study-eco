import { formatClock } from '../../context/StudyTimerContext';

const TICK_COUNT = 60;

interface TimerDialProps {
  durationSeconds: number;
  remainingSeconds: number;
  elapsedSeconds: number;
  isRunning: boolean;
  isCompleted: boolean;
  isRinging: boolean;
  sizeClass?: string;
}

export default function TimerDial({
  durationSeconds,
  remainingSeconds,
  elapsedSeconds,
  isRunning,
  isCompleted,
  isRinging,
  sizeClass = 'w-[268px] h-[268px] sm:w-[320px] sm:h-[320px]',
}: TimerDialProps) {
  const targetMinutes = Math.round(durationSeconds / 60);
  const hasElapsed = elapsedSeconds >= 1;
  const progressFraction =
    durationSeconds > 0
      ? Math.min(1, Math.max(0, elapsedSeconds / durationSeconds))
      : 0;

  const viewBoxSize = 320;
  const center = viewBoxSize / 2;
  const trackRadius = 128;
  const strokeWidth = 4.5;
  const circumference = 2 * Math.PI * trackRadius;
  const strokeDashoffset = circumference * (1 - progressFraction);

  const angleRad = progressFraction * 2 * Math.PI - Math.PI / 2;
  const headX = center + trackRadius * Math.cos(angleRad);
  const headY = center + trackRadius * Math.sin(angleRad);

  const isThreeDigitMins = Math.floor(remainingSeconds / 60) >= 100;
  const accentColor = 'var(--accent)';

  const statusText = isRinging
    ? "Time's up"
    : isRunning
      ? 'Focusing'
      : isCompleted
        ? 'Completed'
        : hasElapsed
          ? 'Paused'
          : 'Ready';

  return (
    <div className={`relative ${sizeClass} flex items-center justify-center select-none`}>
      {/* Ambient Concentric Motif (2 clean circles; fades to a thin hairline while running) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 600"
        fill="none"
        className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[195%] h-[195%] text-[var(--accent)] transition-opacity duration-700 ${
          isRunning ? 'opacity-[0.03]' : 'opacity-[0.1]'
        }`}
      >
        <circle cx="300" cy="300" r="275" stroke="currentColor" strokeWidth={isRunning ? '0.7' : '1'} />
        <circle cx="300" cy="300" r="210" stroke="currentColor" strokeWidth={isRunning ? '0.6' : '1'} strokeDasharray="6 12" />
      </svg>

      {/* Outward glowing circular waves (max 2 rings at a time, originating from timer track radius) */}
      {isRunning && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <span className="eco-timer-halo-ring" />
          <span className="eco-timer-wave-ring" style={{ animationDelay: '0s' }} />
          <span className="eco-timer-wave-ring" style={{ animationDelay: '2.6s' }} />
        </div>
      )}

      <svg
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        className="relative z-10 w-full h-full overflow-visible"
        aria-hidden="true"
      >
        {/* Quiet inner concentric accents that soften while waves run */}
        <circle
          cx={center}
          cy={center}
          r={154}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={1}
          opacity={isRunning ? 0.25 : 0.9}
          className="transition-opacity duration-700"
        />
        <circle
          cx={center}
          cy={center}
          r={98}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={1}
          strokeDasharray="2 7"
          opacity={isRunning ? 0.18 : 0.7}
          className="transition-opacity duration-700"
        />

        {/* Delicate 60-tick dial ring */}
        {Array.from({ length: TICK_COUNT }).map((_, i) => {
          const isMajor = i % 5 === 0;
          const tickAngle = (i / TICK_COUNT) * 2 * Math.PI - Math.PI / 2;
          const innerR = isMajor ? 140 : 144;
          const outerR = 148;
          const x1 = center + innerR * Math.cos(tickAngle);
          const y1 = center + innerR * Math.sin(tickAngle);
          const x2 = center + outerR * Math.cos(tickAngle);
          const y2 = center + outerR * Math.sin(tickAngle);
          const passed = i / TICK_COUNT <= progressFraction && progressFraction > 0;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={passed ? accentColor : 'currentColor'}
              strokeWidth={isMajor ? 1.5 : 0.9}
              strokeLinecap="round"
              className={passed ? 'opacity-85' : 'text-[var(--text-muted)] opacity-25'}
            />
          );
        })}

        {/* Track */}
        <circle
          cx={center}
          cy={center}
          r={trackRadius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={strokeWidth}
        />

        {/* Crisp minimal progress arc */}
        <circle
          cx={center}
          cy={center}
          r={trackRadius}
          fill="none"
          stroke={accentColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          transform={`rotate(-90 ${center} ${center})`}
          className="transition-[stroke-dashoffset] duration-300 ease-linear"
        />

        {/* Minimal active bead */}
        {progressFraction > 0.002 && progressFraction < 0.999 && (
          <circle
            cx={headX}
            cy={headY}
            r={5}
            fill="var(--bg-primary)"
            stroke={accentColor}
            strokeWidth={2.5}
          />
        )}
      </svg>

      {/* Center readout */}
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center px-7">
        <span
          className={`text-[12px] font-medium tracking-wide mb-2 transition-colors ${
            isRinging || isCompleted || isRunning
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          {statusText}
        </span>

        <span
          className={`font-mono tabular-nums font-medium tracking-tight text-[var(--header-primary)] leading-none ${
            isThreeDigitMins ? 'text-[44px] sm:text-[54px]' : 'text-[52px] sm:text-[62px]'
          }`}
        >
          {formatClock(remainingSeconds)}
        </span>

        <span className="mt-3 text-[12px] text-[var(--text-muted)] font-mono tabular-nums">
          {formatClock(elapsedSeconds)} / {targetMinutes}m
        </span>
      </div>
    </div>
  );
}
