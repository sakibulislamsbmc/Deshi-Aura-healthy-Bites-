import { useCallback, useRef, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type { Language } from '@/src/types';

interface PatternLockProps {
  lang: Language;
  mode?: 'verify' | 'setup';
  status?: 'idle' | 'error' | 'success';
  disabled?: boolean;
  message?: string | null;
  saveLabel?: string;
  onComplete: (nodes: number[]) => void;
  onReset?: () => void;
}

const NODE_COORDS: Array<{ id: number; x: number; y: number }> = [
  { id: 0, x: 40, y: 40 },
  { id: 1, x: 120, y: 40 },
  { id: 2, x: 200, y: 40 },
  { id: 3, x: 40, y: 120 },
  { id: 4, x: 120, y: 120 },
  { id: 5, x: 200, y: 120 },
  { id: 6, x: 40, y: 200 },
  { id: 7, x: 120, y: 200 },
  { id: 8, x: 200, y: 200 },
];

const HIT_RADIUS = 30;
const MIN_DOTS = 4;

export function PatternLock({
  lang,
  mode = 'verify',
  status = 'idle',
  disabled = false,
  message = null,
  saveLabel,
  onComplete,
  onReset,
}: PatternLockProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [tooShort, setTooShort] = useState(false);

  const selectedRef = useRef<number[]>([]);
  selectedRef.current = selected;

  const getSvgCoords = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * 240;
    const y = ((clientY - rect.top) / rect.height) * 240;
    return { x, y };
  }, []);

  const findNearestNode = useCallback((x: number, y: number): number | null => {
    for (const node of NODE_COORDS) {
      const dx = x - node.x;
      const dy = y - node.y;
      if (dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS) {
        return node.id;
      }
    }
    return null;
  }, []);

  const addNodeIfMissing = useCallback((nodeId: number) => {
    const current = selectedRef.current;
    if (current.includes(nodeId)) return;

    const nextNodes = [...current];
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const prevCoord = NODE_COORDS[prev];
      const nextCoord = NODE_COORDS[nodeId];
      const midX = (prevCoord.x + nextCoord.x) / 2;
      const midY = (prevCoord.y + nextCoord.y) / 2;
      const midNode = NODE_COORDS.find((n) => n.x === midX && n.y === midY);
      if (midNode && !nextNodes.includes(midNode.id)) {
        nextNodes.push(midNode.id);
      }
    }
    nextNodes.push(nodeId);
    selectedRef.current = nextNodes;
    setSelected(nextNodes);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pos = getSvgCoords(e.clientX, e.clientY);
    if (!pos) return;
    setTooShort(false);
    setDrawing(true);
    setPointerPos(pos);
    selectedRef.current = [];
    setSelected([]);
    const hit = findNearestNode(pos.x, pos.y);
    if (hit !== null) {
      addNodeIfMissing(hit);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing || disabled) return;
    const pos = getSvgCoords(e.clientX, e.clientY);
    if (!pos) return;
    setPointerPos(pos);
    const hit = findNearestNode(pos.x, pos.y);
    if (hit !== null) {
      addNodeIfMissing(hit);
    }
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    setDrawing(false);
    setPointerPos(null);
    const path = selectedRef.current;
    if (path.length === 0) return;
    if (path.length < MIN_DOTS) {
      setTooShort(true);
      if (mode === 'verify') {
        window.setTimeout(() => {
          setSelected([]);
          selectedRef.current = [];
        }, 650);
      }
      return;
    }
    // Verify mode unlocks immediately on lift; Setup mode keeps pattern visible so user taps explicit Save!
    if (mode === 'verify') {
      onComplete(path);
      window.setTimeout(() => {
        setSelected([]);
        selectedRef.current = [];
      }, 350);
    }
  };

  const handleClear = () => {
    setSelected([]);
    selectedRef.current = [];
    setDrawing(false);
    setPointerPos(null);
    setTooShort(false);
    onReset?.();
  };

  const handleConfirmSetup = () => {
    if (selectedRef.current.length < MIN_DOTS) {
      setTooShort(true);
      return;
    }
    onComplete([...selectedRef.current]);
  };

  const strokeColor =
    status === 'error' || tooShort
      ? '#DC2626'
      : status === 'success'
        ? '#143D2B'
        : '#D96B27';

  const activeFill =
    status === 'error' || tooShort
      ? '#DC2626'
      : '#143D2B';

  const activeRing =
    status === 'error' || tooShort
      ? 'rgba(220,38,38,0.2)'
      : 'rgba(217,107,39,0.24)';

  const defaultHint =
    mode === 'setup'
      ? selected.length >= MIN_DOTS
        ? lang === 'bn'
          ? 'প্যাটার্নটি প্রস্তুত! সংরক্ষণ করতে নিচে সেভ বাটনে চাপ দিন।'
          : 'Pattern ready! Tap Save Pattern below.'
        : lang === 'bn'
          ? 'কমপক্ষে ৪টি ডট সংযুক্ত করে নতুন প্যাটার্ন আঁকুন'
          : 'Connect at least 4 dots to draw your pattern'
      : lang === 'bn'
        ? 'আঙুল বা মাউস দিয়ে আপনার প্যাটার্ন আঁকুন'
        : 'Draw your pattern to unlock';

  const shortHint =
    lang === 'bn'
      ? 'কমপক্ষে ৪টি ডট সংযুক্ত করতে হবে'
      : 'Connect at least 4 dots';

  return (
    <div className="flex flex-col items-center gap-3.5 select-none w-full">
      <div
        className={`rounded-3xl border p-3 backdrop-blur-xl transition-all shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_12px_28px_-14px_rgba(20,61,43,0.22)] ${
          status === 'error' || tooShort
            ? 'border-red-300 bg-red-50/55'
            : status === 'success'
              ? 'border-[#143D2B]/40 bg-[#EBF2EE]/65'
              : 'border-white/80 bg-white/55'
        } ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
      >
        <svg
          ref={svgRef}
          viewBox="0 0 240 240"
          className="w-[228px] h-[228px] sm:w-[244px] sm:h-[244px] touch-none cursor-crosshair"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="Pattern lock pad"
        >
          {/* Connected segments */}
          {selected.map((nodeId, idx) => {
            if (idx === 0) return null;
            const a = NODE_COORDS[selected[idx - 1]];
            const b = NODE_COORDS[nodeId];
            return (
              <line
                key={`${a.id}-${b.id}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={strokeColor}
                strokeWidth={5.5}
                strokeLinecap="round"
              />
            );
          })}

          {/* Trailing line to active pointer */}
          {drawing && selected.length > 0 && pointerPos && (
            <line
              x1={NODE_COORDS[selected[selected.length - 1]].x}
              y1={NODE_COORDS[selected[selected.length - 1]].y}
              x2={pointerPos.x}
              y2={pointerPos.y}
              stroke={strokeColor}
              strokeWidth={3.5}
              strokeOpacity={0.5}
              strokeLinecap="round"
            />
          )}

          {/* 3x3 Dots */}
          {NODE_COORDS.map((node) => {
            const orderIdx = selected.indexOf(node.id);
            const isSelected = orderIdx !== -1;
            return (
              <g key={node.id}>
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={isSelected ? 22 : 16}
                  fill={isSelected ? activeRing : 'rgba(255,255,255,0.4)'}
                />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={isSelected ? 12 : 7.5}
                  fill={isSelected ? activeFill : '#FFFFFF'}
                  stroke={isSelected ? activeFill : '#A8B7AE'}
                  strokeWidth={isSelected ? 0 : 2}
                />
                {isSelected && mode === 'setup' ? (
                  <text
                    x={node.x}
                    y={node.y + 4}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {orderIdx + 1}
                  </text>
                ) : (
                  isSelected && <circle cx={node.x} cy={node.y} r={3.5} fill="#FFFFFF" />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p
        className={`text-xs font-medium text-center leading-snug max-w-[270px] ${
          status === 'error' || tooShort
            ? 'text-red-700'
            : status === 'success' || (mode === 'setup' && selected.length >= MIN_DOTS)
              ? 'text-[#143D2B]'
              : 'text-[#52645A]'
        }`}
      >
        {tooShort ? shortHint : message || defaultHint}
      </p>

      {/* Setup mode: Explicit Redraw + Save Pattern buttons */}
      {mode === 'setup' ? (
        <div className="w-full max-w-[270px] flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={selected.length === 0 || disabled}
            onClick={handleClear}
            className="min-h-[44px] px-4 rounded-2xl glass-card text-xs font-semibold text-[#1A2921] hover:bg-white/80 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'আবার আঁকুন' : 'Redraw'}</span>
          </button>
          <button
            type="button"
            disabled={selected.length < MIN_DOTS || disabled}
            onClick={handleConfirmSetup}
            className="flex-1 min-h-[44px] px-4 rounded-2xl btn-3d-forest text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>
              {saveLabel || (lang === 'bn' ? 'প্যাটার্ন সেভ করুন' : 'Save Pattern')}
            </span>
          </button>
        </div>
      ) : (
        selected.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="text-xs font-semibold text-[#52645A] hover:text-[#143D2B] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{lang === 'bn' ? 'মুছুন' : 'Clear'}</span>
          </button>
        )
      )}
    </div>
  );
}
