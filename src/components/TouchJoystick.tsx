import { PointerEvent as ReactPointerEvent, useCallback, useRef, useState } from 'react';
import { TouchControlInput } from './FlightCanvas';

interface TouchJoystickProps {
  throttle: number;
  hudCollapsed: boolean;
  onTouchInput: (input: TouchControlInput) => void;
  onThrottleChange: (throttle: number) => void;
}

const STICK_MAX_RADIUS = 50;

export function TouchJoystick({
  throttle,
  hudCollapsed,
  onTouchInput,
  onThrottleChange,
}: TouchJoystickProps) {
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const throttleTrackRef = useRef<HTMLDivElement | null>(null);
  const throttlePointerIdRef = useRef<number | null>(null);

  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [yawDir, setYawDir] = useState<-1 | 0 | 1>(0);
  const pitchRollRef = useRef<{ pitch: number; roll: number; active: boolean }>({
    pitch: 0,
    roll: 0,
    active: false,
  });
  const yawRef = useRef<number>(0);

  const emitInput = useCallback(() => {
    onTouchInput({
      pitch: pitchRollRef.current.pitch,
      roll: pitchRollRef.current.roll,
      yaw: yawRef.current,
      active: pitchRollRef.current.active || yawRef.current !== 0,
    });
  }, [onTouchInput]);

  const updateStickFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const base = stickBaseRef.current;
      if (!base) return;
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > STICK_MAX_RADIUS) {
        dx = (dx / dist) * STICK_MAX_RADIUS;
        dy = (dy / dist) * STICK_MAX_RADIUS;
      }
      setKnobOffset({ x: dx, y: dy });

      // Pulling stick DOWN (+dy) pitches NOSE UP (+1); pushing RIGHT (+dx) rolls RIGHT (+1)
      const normRoll = dx / STICK_MAX_RADIUS;
      const normPitch = dy / STICK_MAX_RADIUS;
      pitchRollRef.current = {
        pitch: Math.abs(normPitch) < 0.06 ? 0 : normPitch,
        roll: Math.abs(normRoll) < 0.06 ? 0 : normRoll,
        active: true,
      };
      emitInput();
    },
    [emitInput],
  );

  const handleStickPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerIdRef.current = e.pointerId;
    updateStickFromPoint(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateStickFromPoint(e.clientX, e.clientY);
  };

  const releaseStick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    stickPointerIdRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    pitchRollRef.current = { pitch: 0, roll: 0, active: false };
    emitInput();
  };

  const updateThrottleFromPoint = useCallback(
    (clientY: number) => {
      const track = throttleTrackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const ratio = 1 - (clientY - rect.top) / rect.height;
      const clamped = Math.max(0, Math.min(1, ratio));
      onThrottleChange(clamped);
    },
    [onThrottleChange],
  );

  const handleThrottleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    throttlePointerIdRef.current = e.pointerId;
    updateThrottleFromPoint(e.clientY);
  };

  const handleThrottleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (throttlePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateThrottleFromPoint(e.clientY);
  };

  const handleThrottleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (throttlePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    throttlePointerIdRef.current = null;
  };

  const setYaw = (val: -1 | 0 | 1) => {
    yawRef.current = val;
    setYawDir(val);
    emitInput();
  };

  return (
    <div
      data-testid="touch-joystick-overlay"
      className={`fixed inset-x-0 z-25 pointer-events-none flex items-end justify-between px-3 sm:px-6 select-none transition-all ${
        hudCollapsed ? 'bottom-16 sm:bottom-20' : 'bottom-60 sm:bottom-24'
      }`}
    >
      {/* Bottom-Left: 2-Axis Virtual Pitch/Roll Flight Stick */}
      <div className="flex flex-col items-center gap-1.5 pointer-events-auto">
        <div
          ref={stickBaseRef}
          role="slider"
          aria-label="Touchscreen Virtual Flight Joystick"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={Math.round((knobOffset.y / STICK_MAX_RADIUS) * 100)}
          onPointerDown={handleStickPointerDown}
          onPointerMove={handleStickPointerMove}
          onPointerUp={releaseStick}
          onPointerCancel={releaseStick}
          className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-[#0a101b]/82 border-2 border-sky-500/50 touch-none flex items-center justify-center shadow-lg cursor-grab active:cursor-grabbing"
        >
          {/* Crosshair Axis Guides */}
          <div className="absolute inset-x-5 top-1/2 h-px bg-slate-600/60 pointer-events-none" />
          <div className="absolute inset-y-5 left-1/2 w-px bg-slate-600/60 pointer-events-none" />
          <span className="absolute top-1.5 text-[9px] font-mono-tabular font-semibold text-slate-400 pointer-events-none">
            NOSE DN
          </span>
          <span className="absolute bottom-1.5 text-[9px] font-mono-tabular font-semibold text-slate-400 pointer-events-none">
            PULL UP
          </span>
          <span className="absolute left-2 text-[9px] font-mono-tabular font-semibold text-slate-400 pointer-events-none">
            L
          </span>
          <span className="absolute right-2 text-[9px] font-mono-tabular font-semibold text-slate-400 pointer-events-none">
            R
          </span>

          {/* Movable Thumb Knob */}
          <div
            style={{
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
            className="w-12 h-12 rounded-full bg-sky-500/90 border-2 border-sky-200 shadow-md flex items-center justify-center pointer-events-none"
          >
            <div className="w-3 h-3 rounded-full bg-white/90" />
          </div>
        </div>
        <span className="text-[10px] font-mono-tabular font-semibold text-slate-300 bg-[#0a101b]/85 px-2 py-0.5 rounded border border-slate-700/60">
          PITCH / ROLL
        </span>
      </div>

      {/* Bottom-Right: Vertical Touch Throttle Lever + Rudder Yaw Pad */}
      <div className="flex items-end gap-2.5 pointer-events-auto">
        {/* Rudder Yaw Left / Right */}
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Rudder Yaw Left"
              onPointerDown={(e) => {
                e.stopPropagation();
                setYaw(-1);
              }}
              onPointerUp={() => setYaw(0)}
              onPointerLeave={() => setYaw(0)}
              onPointerCancel={() => setYaw(0)}
              className={`w-11 h-11 rounded-lg border font-mono-tabular text-xs font-bold touch-none cursor-pointer ${
                yawDir === -1
                  ? 'bg-sky-600 border-sky-300 text-white'
                  : 'bg-[#0a101b]/85 border-slate-600 text-slate-200'
              }`}
            >
              YAW L
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Rudder Yaw Right"
              onPointerDown={(e) => {
                e.stopPropagation();
                setYaw(1);
              }}
              onPointerUp={() => setYaw(0)}
              onPointerLeave={() => setYaw(0)}
              onPointerCancel={() => setYaw(0)}
              className={`w-11 h-11 rounded-lg border font-mono-tabular text-xs font-bold touch-none cursor-pointer ${
                yawDir === 1
                  ? 'bg-sky-600 border-sky-300 text-white'
                  : 'bg-[#0a101b]/85 border-slate-600 text-slate-200'
              }`}
            >
              YAW R
            </button>
          </div>
          <span className="text-[10px] font-mono-tabular font-semibold text-slate-300 bg-[#0a101b]/85 px-2 py-0.5 rounded border border-slate-700/60">
            RUDDER
          </span>
        </div>

        {/* Vertical Touch Throttle */}
        <div className="flex flex-col items-center gap-1.5">
          <div
            ref={throttleTrackRef}
            role="slider"
            aria-label="Touchscreen Throttle Lever"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(throttle * 100)}
            onPointerDown={handleThrottleDown}
            onPointerMove={handleThrottleMove}
            onPointerUp={handleThrottleUp}
            onPointerCancel={handleThrottleUp}
            className="relative w-12 h-36 rounded-xl bg-[#0a101b]/88 border-2 border-slate-600 touch-none overflow-hidden cursor-ns-resize"
          >
            {/* Filled Thrust Bar */}
            <div
              style={{ height: `${Math.round(throttle * 100)}%` }}
              className="absolute inset-x-0 bottom-0 bg-amber-500/45 border-t-2 border-amber-300 pointer-events-none"
            />
            {/* Handle Bar */}
            <div
              style={{ bottom: `calc(${Math.round(throttle * 100)}% - 10px)` }}
              className="absolute inset-x-1 h-5 rounded bg-amber-400 border border-amber-100 shadow flex items-center justify-center pointer-events-none"
            >
              <div className="w-5 h-0.5 bg-slate-900" />
            </div>
            <span className="absolute top-1 inset-x-0 text-center text-[9px] font-mono-tabular font-bold text-amber-300 pointer-events-none">
              TOGA
            </span>
            <span className="absolute bottom-1 inset-x-0 text-center text-[9px] font-mono-tabular font-bold text-slate-400 pointer-events-none">
              IDLE
            </span>
          </div>
          <span className="text-[10px] font-mono-tabular font-semibold text-amber-300 bg-[#0a101b]/85 px-2 py-0.5 rounded border border-slate-700/60">
            THR {Math.round(throttle * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
}
