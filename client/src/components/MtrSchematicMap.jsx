import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { findRoute } from '../mtrTransfer.js';
import { SCHEMATIC, elbow } from '../mtrSchematic.js';

const CELL = 9;
const PAD = 42;
const POSITIONS = Object.values(SCHEMATIC);
const MIN_X = Math.min(...POSITIONS.map(([x]) => x));
const MAX_X = Math.max(...POSITIONS.map(([x]) => x));
const MIN_Y = Math.min(...POSITIONS.map(([, y]) => y));
const MAX_Y = Math.max(...POSITIONS.map(([, y]) => y));
const MAP_WIDTH = (MAX_X - MIN_X) * CELL + PAD * 2;
const MAP_HEIGHT = (MAX_Y - MIN_Y) * CELL + PAD * 2;

const mapPoint = ([x, y]) => [PAD + (x - MIN_X) * CELL, PAD + (y - MIN_Y) * CELL];
const labelSide = (code) => SCHEMATIC[code][0] > (MIN_X + MAX_X) / 2 ? 1 : -1;

function RouteDiagram({ lines, stationNames, stationLineCount, from, to, plan }) {
  const route = useMemo(() => {
    const stations = new Set();
    const edges = new Set();
    const colors = new Map();
    plan.segments.forEach((segment) => {
      const codes = segment.stationCodes || [];
      codes.forEach((code, index) => {
        stations.add(code);
        colors.set(code, segment.color);
        if (index < codes.length - 1) {
          edges.add(`${segment.lineCode}|${[code, codes[index + 1]].sort().join('-')}`);
        }
      });
    });
    return { stations, edges, colors };
  }, [plan]);

  return (
    <div className="mtr-route-map">
      <div className="mtr-route-map__canvas">
        <svg
          className="mtr-route-map__svg"
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          role="img"
          aria-label={`港鐵路線圖，已標示${stationNames[from]}至${stationNames[to]}的行車路線`}
        >
          {lines.map((line) => {
            const codes = line.stations.map(([code]) => code).filter((code) => SCHEMATIC[code]);
            return codes.slice(0, -1).map((code, index) => {
              const next = codes[index + 1];
              const edge = `${line.code}|${[code, next].sort().join('-')}`;
              const isOnRoute = route.edges.has(edge);
              const points = elbow(SCHEMATIC[code], SCHEMATIC[next]).map(mapPoint);
              return (
                <polyline
                  key={edge}
                  points={points.map((point) => point.join(',')).join(' ')}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={isOnRoute ? 8 : 4}
                  strokeOpacity={isOnRoute ? 1 : 0.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            });
          })}

          {Object.keys(stationNames).filter((code) => SCHEMATIC[code]).map((code) => {
            const [x, y] = mapPoint(SCHEMATIC[code]);
            const isFrom = code === from;
            const isTo = code === to;
            const isOnRoute = route.stations.has(code);
            const isInterchange = stationLineCount[code] > 1;
            const side = labelSide(code);
            const markerColor = isFrom ? '#15803D' : isTo ? '#DC2626' : route.colors.get(code) || '#334155';
            const showLabel = isFrom || isTo || isOnRoute || isInterchange;
            return (
              <g key={code}>
                <circle
                  cx={x}
                  cy={y}
                  r={isFrom || isTo ? 8 : isOnRoute ? 5.5 : isInterchange ? 6 : 4}
                  fill={isFrom || isTo ? markerColor : '#FFFFFF'}
                  stroke={markerColor}
                  strokeWidth={isFrom || isTo ? 3 : 2}
                />
                {showLabel && (
                  <text
                    className={`mtr-route-map__label ${isFrom ? 'is-origin' : ''} ${isTo ? 'is-destination' : ''}`}
                    x={x + side * 11}
                    y={y + 4}
                    textAnchor={side > 0 ? 'start' : 'end'}
                  >
                    {stationNames[code]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="mtr-route-map__legend" aria-label="路線圖圖例">
        <span><i className="is-origin" />出發站</span>
        <span><i className="is-route" />行車路線</span>
        <span><i className="is-destination" />目的站</span>
      </div>
      <p className="mtr-route-map__note">港鐵路線示意圖；實際站距及地理位置可能不同。</p>
    </div>
  );
}

export default function MtrSchematicMap() {
  const [lines, setLines] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [selection, setSelection] = useState({ from: '', to: '' });
  const [pending, setPending] = useState({ from: '' });
  const [activeLineCode, setActiveLineCode] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const firstStationRef = useRef(null);
  const triggerRef = useRef(null);
  const routeResultRef = useRef(null);

  useEffect(() => {
    let active = true;
    api.mtrLines()
      .then((data) => {
        if (!active) return;
        const availableLines = Array.isArray(data) ? data : [];
        setLines(availableLines);
        setLoadState(availableLines.length ? 'ready' : 'error');
      })
      .catch(() => {
        if (active) setLoadState('error');
      });
    return () => { active = false; };
  }, []);

  const stationNames = useMemo(() => {
    const names = {};
    lines.forEach((line) => line.stations.forEach(([code, name]) => { names[code] = name; }));
    return names;
  }, [lines]);

  const stationLineCount = useMemo(() => {
    const counts = {};
    lines.forEach((line) => line.stations.forEach(([code]) => {
      counts[code] = (counts[code] || 0) + 1;
    }));
    return counts;
  }, [lines]);

  const plan = useMemo(() => {
    if (!selection.from || !selection.to) return null;
    return findRoute(lines, selection.from, selection.to);
  }, [lines, selection]);

  const activeLine = lines.find((line) => line.code === activeLineCode);

  useEffect(() => {
    if (!activeLineCode) return undefined;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setActiveLineCode('');
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    firstStationRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      triggerRef.current?.focus();
    };
  }, [activeLineCode]);

  useEffect(() => {
    if (!selection.from || !selection.to || !routeResultRef.current) return;
    routeResultRef.current.focus({ preventScroll: true });
    routeResultRef.current.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start'
    });
  }, [selection]);

  const openPicker = (line, event) => {
    triggerRef.current = event.currentTarget;
    setPending({ from: '' });
    setSelectionError('');
    setActiveLineCode(line.code);
  };

  const closePicker = () => setActiveLineCode('');

  const chooseStation = (code) => {
    setSelectionError('');
    if (!pending.from) {
      setPending({ from: code });
      return;
    }
    if (pending.from === code) {
      setSelectionError('請選擇不同的出發站與目的站。');
      return;
    }
    setSelection({ from: pending.from, to: code });
    closePicker();
  };

  const swapStations = () => {
    setSelection(({ from, to }) => ({ from: to, to: from }));
  };

  const routeLines = new Set((plan?.segments || []).map((segment) => segment.lineCode));

  return (
    <>
      <section className="card card--mtr-lines">
      <div className="card__head">
        <h2>港鐵路線</h2>
        <span className="card__badge">
          {loadState === 'ready' ? `${lines.length} 條路線 · 點選卡片選站` : '港鐵路線查詢'}
        </span>
      </div>

      {loadState === 'loading' && <div className="skeleton skeleton--block" role="status">載入港鐵路線…</div>}
      {loadState === 'error' && (
        <div className="state-msg state-msg--error" role="alert">港鐵路線資料暫時無法載入，請稍後再試。</div>
      )}
      {loadState === 'ready' && (
        <div className="mtr-line-grid">
          {lines.map((line) => (
            <button
              type="button"
              className={`mtr-line-card ${routeLines.has(line.code) ? 'is-on-route' : ''}`}
              key={line.code}
              style={{ '--mtr-line-color': line.color }}
              onClick={(event) => openPicker(line, event)}
              aria-label={`選擇${line.name}車站，${line.stations.length} 個車站`}
            >
              <span className="mtr-line-card__top">
                <span className="mtr-line-card__code">{line.code}</span>
                <span className="mtr-line-card__count">{line.stations.length} 個車站</span>
              </span>
              <strong className="mtr-line-card__name">{line.name}</strong>
              <span className="mtr-line-card__termini">{line.termini}</span>
              <span className="mtr-line-card__action">點選車站 <span aria-hidden="true">→</span></span>
            </button>
          ))}
        </div>
      )}

      {selection.from && selection.to && (
        <div ref={routeResultRef} className="mtr-route-result" aria-live="polite" tabIndex={-1}>
          <div className="mtr-route-result__head">
            <div>
              <span className="mtr-route-result__eyebrow">最快路線</span>
              <strong>{stationNames[selection.from]} → {stationNames[selection.to]}</strong>
            </div>
            <div className="mtr-route-result__actions">
              <button type="button" onClick={swapStations}>交換</button>
              <button type="button" onClick={() => setSelection({ from: '', to: '' })}>清除</button>
            </div>
          </div>

          {plan ? (
            <div className="transfer-plan">
              <div className="transfer-plan__summary">
                <span className="transfer-plan__stat"><strong>{plan.transfers}</strong> 次轉車</span>
                <span className="transfer-plan__stat"><strong>{plan.totalStops}</strong> 個站</span>
                <span className="transfer-plan__stat">約 <strong>{plan.est}</strong> 分鐘</span>
              </div>
              <RouteDiagram
                lines={lines}
                stationNames={stationNames}
                stationLineCount={stationLineCount}
                from={selection.from}
                to={selection.to}
                plan={plan}
              />
              <div className="transfer-plan__segs">
                {plan.segments.map((segment, index) => (
                  <div className="transfer-seg" key={segment.lineCode} style={{ borderLeftColor: segment.color }}>
                    <span className="transfer-seg__badge" style={{ background: segment.color }}>
                      {segment.lineName}
                    </span>
                    <div className="transfer-seg__info">
                      <div className="transfer-seg__route">{segment.from} → {segment.to}</div>
                      <div className="transfer-seg__meta">
                        {segment.stops} 個站{index < plan.segments.length - 1 ? ` · 於 ${segment.to} 轉車` : ' · 到達'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="state-msg state-msg--error" role="alert">找不到這兩個車站之間的路線。</div>
          )}
        </div>
      )}

      <p className="card__hint">
        點選路線卡片，再選出發站與目的站；可在選站視窗切換路線，查詢跨線最快路徑。
        時間為粗估（每站約 3 分鐘、每次轉車約 7 分鐘）。
      </p>
      </section>

      {activeLine && createPortal(
        <div
          className="mtr-picker"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mtr-picker-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePicker();
          }}
        >
          <section className="mtr-picker__panel">
            <header className="mtr-picker__head">
              <div>
                <span className="mtr-picker__eyebrow">港鐵路線 · 車站選擇</span>
                <h2 id="mtr-picker-title">{activeLine.name}</h2>
              </div>
              <button type="button" className="mtr-picker__close" onClick={closePicker} aria-label="關閉選站視窗">
                ×
              </button>
            </header>

            <div className="mtr-picker__steps" aria-live="polite">
              <span className={pending.from ? 'is-complete' : 'is-current'}>
                <b>1</b> 出發站{pending.from ? ` · ${stationNames[pending.from]}` : ''}
              </span>
              <span className={pending.from ? 'is-current' : ''}>
                <b>2</b> 目的站
              </span>
            </div>

            <div className="mtr-picker__line-tabs" role="group" aria-label="選擇港鐵路線">
              {lines.map((line) => (
                <button
                  type="button"
                  key={line.code}
                  className={`mtr-picker__line-tab ${activeLineCode === line.code ? 'is-active' : ''}`}
                  style={{ '--mtr-line-color': line.color }}
                  aria-pressed={activeLineCode === line.code}
                  onClick={() => {
                    setActiveLineCode(line.code);
                    setSelectionError('');
                  }}
                >
                  <i aria-hidden="true" />
                  {line.name}
                </button>
              ))}
            </div>

            <div className="mtr-picker__body">
              <p className="mtr-picker__hint">
                {pending.from
                  ? '選擇目的站；如需跨線，先切換上方路線。'
                  : '先選出發站；如需跨線，稍後可切換至其他路線。'}
              </p>
              {selectionError && <p className="mtr-picker__error" role="alert">{selectionError}</p>}
              <ol className="mtr-station-grid">
                {activeLine.stations.map(([code, name], index) => {
                  const isOrigin = pending.from === code;
                  return (
                    <li key={`${activeLine.code}-${code}`}>
                      <button
                        ref={index === 0 ? firstStationRef : undefined}
                        type="button"
                        className={`mtr-station-option ${isOrigin ? 'is-origin' : ''}`}
                        style={{ '--mtr-line-color': activeLine.color }}
                        onClick={() => chooseStation(code)}
                        aria-pressed={isOrigin}
                      >
                        <span className="mtr-station-option__seq">{String(index + 1).padStart(2, '0')}</span>
                        <span className="mtr-station-option__name">{name}</span>
                        {stationLineCount[code] > 1 && <span className="mtr-station-option__transfer">轉車</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}
