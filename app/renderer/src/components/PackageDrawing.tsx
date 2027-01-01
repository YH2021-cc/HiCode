import type { GuiPin } from '../../../shared/types';
import { useId } from 'react';
export type Pad = { name: string; number?: number; pin?: GuiPin };
const paths = {
  cpu: 'M5 5H19V19H5ZM9 9H15V15H9ZM9 2V5M15 2V5M9 19V22M15 19V22M2 9H5M2 15H5M19 9H22M19 15H22',
  clock: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M12 6V12L16 14',
  code: 'M7 7L2 12L7 17M17 7L22 12L17 17M14 4L10 20',
  search: 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21',
  down: 'M6 9L12 15L18 9',
  right: 'M9 6L15 12L9 18',
  x: 'M6 6L18 18M6 18L18 6',
  home: 'M2 11 10.6 3.6a2 2 0 0 1 2.8 0L22 11M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 16h4',
  plus: 'M5 12H19M12 5V19',
  minus: 'M5 12H19',
  fit: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M8 8H16V16H8Z',
  list: 'M8 6H21M8 12H21M8 18H21M3 6H4M3 12H4M3 18H4',
  wave: 'M2 12H6L9 4L14 20L17 12H22',
  link: 'M3 7H20L16 3M21 17H4L8 21',
  box: 'M3 7h18v3H3zM4 10v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9M3 7l3-4h12l3 4M10 14h4',
  check: 'M4 12L10 18L20 6',
  ok: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M8 12L11 15L16 9',
  pin: 'M6 4H18V14L12 21L6 14ZM10 9H14',
  undo: 'M4 11L9 6M4 11L9 16M4 11H15Q21 11 21 17V19',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  refresh: 'M21 4v6h-6M3 20v-6h6M21 10A9.2 9.2 0 0 0 4 8m-1 6a9.2 9.2 0 0 0 17 2',
  folder: 'M2 6H10L12 8H22V20H2Z',
  copy: 'M8 8H20V21H8ZM16 5V3H4V16H5',
  sliders: 'M3 7H7M11 7H21M3 17H14M18 17H21M7 5H11V9H7ZM14 15H18V19H14Z',
  flash: 'M14 2L4 14H11L10 22L20 10H13Z',
  layers: 'M2 7L12 2L22 7L12 12ZM2 12L12 17L22 12M2 17L12 22L22 17',
  arrow: 'M4 12H20M14 6L20 12L14 18',
  edit: 'M4 16L17 3L21 7L8 20L3 21ZM14 6L18 10',
  file: 'M5 3H14L19 8V21H5ZM14 3V9H19M8 13H16M8 17H13',
  grid: 'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
};
export function Icon({ n, s = 17 }: { n: keyof typeof paths; s?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[n]} />
    </svg>
  );
}
export const mark = 'M0 0H8V12H19V0H27V33H19V20H8V33H0ZM33 0H41V8H33ZM33 12H41V33H33Z';
const fixed = (p: Pad) => !p.pin,
  power = (p: Pad) => /^V/.test(p.name);
const short = (x?: string) =>
  (x || '')
    .replace(/^SYS_(JTMS-|JTCK-)?/, '')
    .replace('RCC_', '')
    .replace('GPIO_Output', 'OUTPUT')
    .replace('GPIO_Input', 'INPUT');
export const tones = {
  free: ['#e3eaf3', '#44546c'],
  power: ['#ffdeb1', '#a45a06'],
  sys: ['#e2ddff', '#6543c5'],
  used: ['#b9efde', '#047963'],
  sel: ['#245cfa', '#fff'],
};
const kind = (p: Pad, v?: string) =>
  power(p) ? 'power' : fixed(p) || /^(SYS|RCC)_/.test(v ?? '') ? 'sys' : v ? 'used' : 'free';
type DrawingProps = {
  pins: Pad[];
  device: string;
  pkg: string;
  core: string;
  mini?: boolean;
  nativeShadow?: boolean;
  pick?: Pad;
  select?: (p: Pad) => void;
  query?: string;
  hover?: (tip?: { p: Pad; x: number; y: number }) => void;
  focus?: (g: SVGGElement) => void;
  related?: string[];
};
export function PackageDrawing(props: DrawingProps) {
  return packageSvg(props, useId().replaceAll(':', ''));
}
export function packageSvg({
  pins,
  device,
  pkg,
  core,
  mini,
  nativeShadow,
  pick,
  select,
  query = '',
  hover,
  focus,
  related,
}: DrawingProps, uid: string) {
  const dual = /TSSOP|SSOP|SOIC|DIP|SO-/i.test(pkg),
    bga = /BGA|WLCSP/i.test(pkg);
  const count = Math.ceil(pins.length / (dual ? 2 : 4)),
    b = count > 20 ? 225 : 184,
    pitch = (b * 2 - 30) / count,
    h = Math.min(pitch - 2.3, 23),
    fs = Math.min(h * 0.89, 14.6);
  const cols = Math.ceil(Math.sqrt(pins.length)),
    gap = (b * 2 - 70) / cols;
  const signals = new Set<string>(),
    conflicts = new Set<string>();
  for (const { pin } of pins)
    if (pin?.signal && !pin.signal.startsWith('GPIO_')) {
      if (signals.has(pin.signal)) conflicts.add(pin.signal);
      signals.add(pin.signal);
    }
  return (
    <svg
      className="pkg-drawing"
      viewBox={mini ? '-285 -285 570 570' : count > 20 ? '-418 -391 836 782' : '-405 -365 810 730'}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={uid + 'case'} x2=".85" y2="1">
          <stop stopColor="#465367" />
          <stop offset=".44" stopColor="#303b4d" />
          <stop offset="1" stopColor="#192333" />
        </linearGradient>
        <linearGradient id={uid + 'rim'} x2=".32" y2="1">
          <stop stopColor="#647388" />
          <stop offset=".2" stopColor="#324158" />
          <stop offset=".95" stopColor="#0c1322" />
        </linearGradient>
        <linearGradient id={uid + 'tin'}>
          <stop stopColor="#7788a0" />
          <stop offset=".12" stopColor="#dae3ee" />
          <stop offset=".32" stopColor="#fcfdff" />
          <stop offset=".5" stopColor="#9baec2" />
          <stop offset=".85" stopColor="#768aa3" />
          <stop offset="1" stopColor="#38475e" />
        </linearGradient>
        <pattern id={uid + 'texture'} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".55" fill="#fff" opacity=".06" />
          <circle cx="3" cy="3" r=".65" opacity=".1" />
        </pattern>
      </defs>
      <g style={nativeShadow ? undefined : { filter: 'drop-shadow(0px 10px 12px #22375832)' }}>
        <rect
          x={-b}
          y={-b}
          width={2 * b}
          height={2 * b}
          rx="15"
          fill={'url(#' + uid + 'rim)'}
          stroke="#233149"
          strokeWidth="2"
        />
        <rect
          x={6 - b}
          y={6 - b}
          width={2 * b - 12}
          height={2 * b - 12}
          rx="11"
          fill={'url(#' + uid + 'case)'}
          stroke="#ffffff36"
        />
        <rect
          x={7 - b}
          y={7 - b}
          width={2 * b - 14}
          height={2 * b - 14}
          rx="11"
          fill={'url(#' + uid + 'texture)'}
        />
      </g>
      <circle cx={36 - b} cy={36 - b} r="9" fill="#17202f" stroke="#ffffff40" strokeWidth="2" />
      <circle cx={36 - b} cy={36 - b} r="5.5" fill="#293449" />
      {!bga && (
        <g fill="#dae4f0" textAnchor="middle" style={{ fontFamily: 'Consolas,monospace' }}>
          <path d={mark} transform="translate(-24 -102) scale(1.17)" opacity=".87" />
          <text y="-14" fontSize="29" fontWeight="bold" letterSpacing=".5">
            {device}
          </text>
          <text y="16" fontSize="16" fill="#b5c3d8" letterSpacing="1.6">
            {pkg} · {core.toUpperCase()}
          </text>
          <path d="M-101 39H101" stroke="#ffffff32" />
          <g transform="translate(-98 57)" opacity=".67">
            {Array.from({ length: 196 }, (_, i) =>
              i % 14 === 0 || i >= 182 || Math.sin(i * i) > 0 ? (
                <rect key={i} x={(i % 14) * 3} y={Math.floor(i / 14) * 3} width="2.8" height="2.8" />
              ) : null,
            )}
          </g>
          <text x="28" y="72" fontSize="15" letterSpacing="1.7">
            STM32 · {device.slice(5, 7)}
          </text>
          <text x="28" y="95" fontSize="13.5" fill="#aab8cd" letterSpacing="1.1">
            ARM 32-BIT
          </text>
        </g>
      )}
      {pins.map((p, i) => {
        const side = Math.floor(i / count) * (dual ? 2 : 1),
          y = pitch * ((i % count) - (count - 1) / 2),
          active = pick === p,
          v = p.pin?.extiMode ? 'EXTI' + p.pin.index : p.pin?.signal || '',
          label = p.pin?.label,
          hit =
            query &&
            [p.name, label, v, p.number].some((x) =>
              String(x ?? '')
                .toLowerCase()
                .includes(query),
            ),
          [bg, fg] =
            active || hit ? tones.sel : conflicts.has(v) ? ['#ffdddd', '#b21d35'] : tones[kind(p, v)],
          rev = side >= 2,
          x = -b - 22,
          txt = label || short(v);
        if (bga)
          return (
            <g
              className="lead chip-ball-group"
              key={i}
              data-pin={p.name} data-signal={v} data-picked={active} data-conflict={conflicts.has(v)}
              style={{animationDelay: Math.min(160, i * 170 / pins.length) + 'ms'}}
              transform={
                'translate(' +
                ((i % cols) - (cols - 1) / 2) * gap +
                ' ' +
                (Math.floor(i / cols) - (cols - 1) / 2) * gap +
                ')'
              }
              onMouseEnter={(e) => hover?.({ p, x: e.clientX, y: e.clientY })}
              onMouseLeave={() => hover?.()}
              onDoubleClick={(e) => focus?.(e.currentTarget)}
              onClick={() => select?.(p)}
              onPointerDown={(e) => e.stopPropagation()}
              opacity={query && !hit ? 0.25 : 1}
            >
              <circle className="land" r={gap * 0.43} fill={bg} />
              <text fill={fg} fontSize={gap * 0.19} y=".35em" textAnchor="middle">
                {p.name}
              </text>
            </g>
          );
        return (
          <g
            className="lead chip-pin-group"
            data-pin={p.name} data-signal={v} data-picked={active} data-conflict={conflicts.has(v)}
              style={{animationDelay: Math.min(160, i * 170 / pins.length) + 'ms'}}
            onMouseMove={(e) => hover?.({ p, x: e.clientX, y: e.clientY })}
            onMouseLeave={() => hover?.()}
            onDoubleClick={(e) => focus?.(e.currentTarget)}
            key={i}
            transform={'rotate(' + -90 * side + ') translate(0 ' + y + ')'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => select?.(p)}
            opacity={query && !hit ? 0.27 : 1}
          >
            <rect
              x={x}
              y={-h * 0.32}
              width="23"
              height={h * 0.64}
              rx="1.7"
              fill={active ? '#245cfa' : 'url(#' + uid + 'tin)'}
              stroke="#74859b"
              strokeWidth=".7"
            />
            {!mini && (
              <>
                <rect x={x - 188} y={-pitch / 2} width="208" height={pitch} fill="transparent" />
                <text
                  x={14 - b}
                  y=".34em"
                  fill={active ? '#fff' : '#a7b6cb'}
                  fontSize={Math.min(fs * 0.84, 11)}
                  textAnchor="middle"
                  transform={rev ? 'rotate(180 ' + (14 - b) + ' 0)' : ''}
                >
                  {p.number}
                </text>
                <rect
                  className="land"
                  x={x - 66}
                  y={-h / 2}
                  width="66"
                  height={h}
                  rx={Math.min(h / 4, 5)}
                  fill={bg}
                  stroke={active || related?.includes(p.name) ? '#245cfa' : fg}
                  strokeOpacity={active || related?.includes(p.name) ? 1 : 0.14}
                />
                <g transform={rev ? 'rotate(180 ' + (x - 33) + ' 0)' : ''}>
                  <text
                    x={x - 33}
                    y=".35em"
                    textAnchor="middle"
                    fill={fg}
                    fontWeight="650"
                    fontSize={Math.min(fs, 90 / p.name.length)}
                  >
                    {p.name}
                  </text>
                  {txt && (
                    <text
                      x={x - 33 + (rev ? 41 : -41)}
                      y=".35em"
                      textAnchor={rev ? 'start' : 'end'}
                      fill={active ? '#245cfa' : tones[kind(p, v)][1]}
                      fontSize={Math.min(fs, 13.6)}
                      fontWeight="600"
                      textLength={txt.length > 12 ? 98 : undefined}
                      lengthAdjust="spacingAndGlyphs"
                    >
                      {txt}
                    </text>
                  )}
                </g>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
