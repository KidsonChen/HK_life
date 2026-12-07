import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../api.js';
import { BusIcon, SearchIcon } from '../icons.jsx';
import RouteMap from './RouteMap.jsx';

const OPS = [
  {
    key: 'kmb',
    label: '九巴',
    en: 'KMB',
    color: '#D71920',
    ink: '#FFFFFF',
    defaultRoute: '968',
    popular: ['968', '1A', '6C', '104', '271', '269D']
  },
  {
    key: 'citybus',
    label: '城巴',
    en: 'CITYBUS',
    color: '#FFC72C',
    ink: '#0B2545',
    defaultRoute: '720',
    popular: ['720', '1', '6', '969', 'A11', 'E11']
  }
];

function cleanStopName(name) {
  if (!name) return '';
  return name.replace(/\s*\([A-Z0-9-]+\)\s*$/i, '').trim();
}

function extractStopCode(name) {
  if (!name) return '';
  const m = name.match(/\(([A-Z0-9-]+)\)\s*$/i);
  return m ? m[1] : '';
}

function etaParts(mins) {
  if (mins === null || mins === undefined || Number.isNaN(mins)) {
    return { num: '--', unit: '', arriving: false };
  }
  if (mins <= 0) return { num: '即將到達', unit: '', arriving: true };
  if (mins === 1) return { num: '1', unit: '分鐘', arriving: true };
  return { num: String(mins), unit: '分鐘', arriving: false };
}

function etaClockText(now, mins) {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return '';
  const d = new Date(now.getTime() + Math.max(0, mins) * 60000);
  return d.toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function etaText(mins) {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return '--';
  if (mins <= 0) return '即將到達';
  return `${mins} 分鐘`;
}

// 乘車時間推算：由整條路線各站的最快 ETA 曲線推導每段區間行車分鐘
function buildLinkTimes(stopsEtas) {
  const seqs = Object.keys(stopsEtas).map(Number).sort((a, b) => a - b);
  const first = seqs.map(s => {
    const arr = stopsEtas[s];
    if (!arr || !arr.length) return null;
    return arr.map(e => e.mins).sort((a, b) => a - b)[0];
  });
  const links = [];
  for (let i = 0; i < first.length - 1; i++) {
    if (first[i] == null || first[i + 1] == null) { links.push(null); continue; }
    const d = first[i] - first[i + 1];
    links.push(d > 0 ? d : 1);
  }
  return links;
}

function computeRide(boardSeq, alightSeq, boardEtas, linkTimes, seqs) {
  if (boardSeq == null || alightSeq == null || !boardEtas || !boardEtas.length || !linkTimes) return [];
  const bi = seqs.indexOf(Number(boardSeq));
  const ai = seqs.indexOf(Number(alightSeq));
  if (bi < 0 || ai < 0 || ai <= bi) return [];
  let ride = 0;
  for (let i = bi; i < ai; i++) {
    const lt = linkTimes[i];
    if (lt == null) return [];
    ride += lt;
  }
  return boardEtas
    .map(e => ({ mins: e.mins, dest: e.dest, remark: e.remark }))
    .filter(x => x.mins != null)
    .sort((a, b) => a.mins - b.mins)
    .map(e => ({
      boardMins: e.mins,
      alightMins: e.mins + ride,
      ride,
      dest: e.dest
    }));
}

/* 香港巴士站電子到站顯示屏 (LED / LCD E-Panel) */
function LedArrivalBoard({ opMeta, route, dest, stopName, stopCode, clock, now, countdown, rows, loadingEta }) {
  return (
    <div className="hk-led" role="region" aria-label={`${route} 號巴士站電子到站顯示屏`}>
      <div className="hk-led__top">
        <div className="hk-led__route-group">
          <span
            className="hk-led__route-plate"
            style={{ background: opMeta.color, color: opMeta.ink }}
          >
            {route}
          </span>
          <div className="hk-led__dest-wrap">
            <span className="hk-led__to">往</span>
            <span className="hk-led__dest">{dest}</span>
          </div>
        </div>
        <div className="hk-led__clock-wrap">
          <span className="hk-led__clock" aria-label="現在時間">{clock}</span>
          <span className="hk-led__refresh">
            <i className="hk-led__pulse" aria-hidden="true" />
            {countdown}s
          </span>
        </div>
      </div>

      <div className="hk-led__station">
        <span className="hk-led__here-tag">本車站</span>
        <span className="hk-led__station-name">{stopName}</span>
        {stopCode && <span className="hk-led__station-code">{stopCode}</span>}
      </div>

      <div className="hk-led__cols" aria-hidden="true">
        <span>班次</span>
        <span>方向 / 備註</span>
        <span>預計到站</span>
      </div>

      <ol className="hk-led__rows">
        {loadingEta && (
          <li className="hk-led__msg">正在讀取實時到站資料…</li>
        )}
        {!loadingEta && rows.length === 0 && (
          <li className="hk-led__msg">暫無到站資料（可能已過服務時間或班次較疏）</li>
        )}
        {!loadingEta && rows.slice(0, 4).map((r, i) => {
          const p = etaParts(r.mins);
          const arrivalClock = etaClockText(now, r.mins);
          const isScheduled = r.remark && /原定/.test(r.remark);
          return (
            <li className={`hk-led__row ${p.arriving ? 'is-soon' : ''} ${i === 0 ? 'is-first' : ''}`} key={i}>
              <span className="hk-led__ord">
                <span className="hk-led__ord-num">{i + 1}</span>
              </span>
              <span className="hk-led__info">
                <span className="hk-led__dir">往 {r.label}</span>
                <span className="hk-led__tags">
                  {r.remark ? (
                    <span className={`hk-led__tag ${isScheduled ? 'is-sched' : 'is-warn'}`}>
                      {r.remark}
                    </span>
                  ) : (
                    <span className="hk-led__tag is-live">實時定位</span>
                  )}
                  {arrivalClock && <span className="hk-led__at">約 {arrivalClock}</span>}
                </span>
              </span>
              <span className="hk-led__eta">
                {p.arriving && <i className="hk-led__blink" aria-hidden="true" />}
                <span className={`hk-led__mins ${p.unit ? '' : 'is-text'}`}>{p.num}</span>
                {p.unit && <span className="hk-led__unit">{p.unit}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function BusBoardCard() {
  const [op, setOp] = useState('kmb');
  const [route, setRoute] = useState('968');
  const [input, setInput] = useState('968');
  const [dir, setDir] = useState('outbound');
  const [stopQuery, setStopQuery] = useState('');

  const [stops, setStops] = useState(null);
  const [boardStop, setBoardStop] = useState(null);
  const [boardEtas, setBoardEtas] = useState(null);
  const [alightStop, setAlightStop] = useState(null);
  const [linkTimes, setLinkTimes] = useState(null);
  const [linkSeqs, setLinkSeqs] = useState([]);

  const [status, setStatus] = useState('loading');
  const [countdown, setCountdown] = useState(30);
  const [clock, setClock] = useState(() => new Date());
  const loadSeqRef = useRef(0);

  const opMeta = OPS.find(o => o.key === op) || OPS[0];
  const clockStr = clock.toLocaleTimeString('zh-HK', { hour12: false });

  const fetchEta = useCallback(async (stop, curOp = op, curRoute = route, curDir = dir) => {
    if (!stop) return [];
    try {
      const d = await api.eta(curOp, { route: curRoute, dir: curDir, stop: stop.id });
      return d.etas || [];
    } catch { return []; }
  }, [op, route, dir]);

  const loadStops = useCallback(async () => {
    if (!route) return;
    const reqId = ++loadSeqRef.current;
    setStatus('loading');
    setStops(null);
    setBoardStop(null);
    setBoardEtas(null);
    setAlightStop(null);
    setLinkTimes(null);
    setLinkSeqs([]);
    setStopQuery('');

    try {
      const d = await api.stops(op, route, dir);
      if (loadSeqRef.current !== reqId) return;
      const list = d.stops || [];
      setStops(list);
      setStatus(list.length ? 'ok' : 'error');
      setCountdown(30);

      if (!list.length) return;

      // 預設立即選取第一個站，讓電子顯示屏即時呈現到站時間
      const firstStop = list[0];
      setBoardStop(firstStop);
      const firstEtas = await fetchEta(firstStop, op, route, dir);
      if (loadSeqRef.current !== reqId) return;
      setBoardEtas(firstEtas);

      // 背景抓整條路線 ETA 曲線，供推算乘車時間使用（不阻塞介面）
      const seqs = list.map(s => s.seq);
      const stopsEtas = { [firstStop.seq]: firstEtas };
      await Promise.all(list.slice(1).map(async (s) => {
        try {
          const ed = await api.eta(op, { route, dir, stop: s.id });
          stopsEtas[s.seq] = ed.etas || [];
        } catch { stopsEtas[s.seq] = []; }
      }));
      if (loadSeqRef.current !== reqId) return;
      setLinkSeqs(seqs);
      setLinkTimes(buildLinkTimes(stopsEtas));
    } catch {
      if (loadSeqRef.current !== reqId) return;
      setStops([]);
      setStatus('error');
    }
  }, [op, route, dir, fetchEta]);

  useEffect(() => { loadStops(); }, [loadStops]);

  useEffect(() => {
    const refresh = async () => {
      if (boardStop) setBoardEtas(await fetchEta(boardStop));
      setCountdown(30);
    };
    const t1 = setInterval(refresh, 30000);
    const t2 = setInterval(() => setCountdown(c => (c <= 1 ? 30 : c - 1)), 1000);
    const t3 = setInterval(() => setClock(new Date()), 1000);
    return () => { clearInterval(t1); clearInterval(t2); clearInterval(t3); };
  }, [boardStop, fetchEta]);

  const switchOp = (nextOp) => {
    if (nextOp === op) return;
    const meta = OPS.find(o => o.key === nextOp) || OPS[0];
    setOp(nextOp);
    setRoute(meta.defaultRoute);
    setInput(meta.defaultRoute);
    setDir('outbound');
  };

  const quickPickRoute = (rNo) => {
    setInput(rNo);
    setRoute(rNo);
  };

  const submit = (e) => {
    e.preventDefault();
    const v = input.trim().toUpperCase();
    if (v) setRoute(v);
  };

  const pickBoard = async (stop) => {
    setBoardStop(stop);
    setBoardEtas(null);
    if (alightStop && alightStop.seq <= stop.seq) {
      setAlightStop(null);
    }
    setBoardEtas(await fetchEta(stop));
    setCountdown(30);
  };

  const toggleAlight = (stop) => {
    if (alightStop?.id === stop.id) {
      setAlightStop(null);
    } else {
      setAlightStop(stop);
    }
  };

  const toRows = (etas) => (etas || [])
    .slice()
    .sort((a, b) => (a.mins ?? 999) - (b.mins ?? 999))
    .map(e => ({
      label: e.dest || (dir === 'outbound' ? '去程' : '回程'),
      mins: e.mins,
      remark: e.remark
    }));

  const rides = useMemo(
    () => computeRide(boardStop?.seq, alightStop?.seq, boardEtas, linkTimes, linkSeqs),
    [boardStop, alightStop, boardEtas, linkTimes, linkSeqs]
  );

  const terminusName = useMemo(() => {
    if (boardEtas?.[0]?.dest) return boardEtas[0].dest;
    if (stops?.length) return cleanStopName(stops[stops.length - 1].name);
    return dir === 'outbound' ? '去程終點' : '回程終點';
  }, [boardEtas, stops, dir]);

  const originName = useMemo(() => {
    if (stops?.length) return cleanStopName(stops[0].name);
    return '';
  }, [stops]);

  const filteredStops = useMemo(() => {
    if (!stops) return [];
    const q = stopQuery.trim().toLowerCase();
    if (!q) return stops;
    return stops.filter(s => s.name.toLowerCase().includes(q) || String(s.seq) === q);
  }, [stops, stopQuery]);

  const stopsCountBetween = boardStop && alightStop ? alightStop.seq - boardStop.seq : 0;

  return (
    <section
      className={`card card--board card--op-${op}`}
      style={{ '--op-color': opMeta.color, '--op-ink': opMeta.ink }}
      aria-labelledby="bus-board-title"
    >
      <div className="card__head">
        <h2 id="bus-board-title"><BusIcon size={20} /> 香港巴士站牌 · 即時到站</h2>
        <span className="card__badge">{opMeta.label} {opMeta.en} · {countdown}s 更新</span>
      </div>

      {/* 頂部查詢列 */}
      <form className="bus-toolbar" onSubmit={submit}>
        <div className="op-switch" role="group" aria-label="巴士公司">
          {OPS.map(o => (
            <button
              key={o.key}
              type="button"
              className={`op-switch__btn op-switch__btn--${o.key} ${op === o.key ? 'is-active' : ''}`}
              onClick={() => switchOp(o.key)}
            >
              <span className="op-switch__zh">{o.label}</span>
              <span className="op-switch__en">{o.en}</span>
            </button>
          ))}
        </div>

        <div className="bus-search">
          <label className="sr-only" htmlFor="board-route">輸入路線編號</label>
          <input
            id="board-route"
            className="bus-search__input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="路線如 968"
            autoComplete="off"
          />
          <button type="submit" className="bus-search__go">查詢</button>
        </div>

        <div className="seg" role="group" aria-label="行車方向">
          <button
            type="button"
            className={`seg__btn ${dir === 'outbound' ? 'is-active' : ''}`}
            onClick={() => setDir('outbound')}
          >
            去程
          </button>
          <button
            type="button"
            className={`seg__btn ${dir === 'inbound' ? 'is-active' : ''}`}
            onClick={() => setDir('inbound')}
          >
            回程
          </button>
        </div>
      </form>

      {/* 常用路線快選 */}
      <div className="bus-quick" aria-label="常用路線">
        <span className="bus-quick__label">常用路線</span>
        <div className="bus-quick__list">
          {opMeta.popular.map(rNo => (
            <button
              key={rNo}
              type="button"
              className={`bus-quick__chip ${route === rNo ? 'is-active' : ''}`}
              onClick={() => quickPickRoute(rNo)}
            >
              {rNo}
            </button>
          ))}
        </div>
      </div>

      {status === 'loading' && (
        <div className="bus-loading">
          <div className="skeleton skeleton--block" />
          <div className="skeleton skeleton--line" />
        </div>
      )}

      {status === 'error' && (
        <div className="state-msg state-msg--error">
          找不到 {opMeta.label} {route}（{dir === 'outbound' ? '去程' : '回程'}）的站點資料，請切換方向或輸入其他路線編號。
        </div>
      )}

      {status === 'ok' && stops && (
        <div className="hk-bus-layout">
          {/* 左側：香港巴士站牌（乳豬盤 / 路線站序牌） */}
          <div className="hk-pole" aria-label="香港巴士站牌路線表">
            {/* 站牌頂部旗牌 */}
            <div className="hk-pole__flag">
              <div className="hk-pole__flag-top">
                <span className="hk-pole__brand">{opMeta.label} {opMeta.en}</span>
                <button
                  type="button"
                  className="hk-pole__flip"
                  onClick={() => setDir(d => (d === 'outbound' ? 'inbound' : 'outbound'))}
                  title="切換去程／回程"
                >
                  ⇄ {dir === 'outbound' ? '轉回程' : '轉去程'}
                </button>
              </div>
              <div className="hk-pole__flag-main">
                <span className="hk-pole__num">{route}</span>
                <div className="hk-pole__dest">
                  <span className="hk-pole__to-label">往 TO</span>
                  <strong className="hk-pole__to-name">{terminusName}</strong>
                  {originName && (
                    <span className="hk-pole__from">由 {originName} 開出 · 共 {stops.length} 站</span>
                  )}
                </div>
              </div>
            </div>

            {/* 站點快速搜尋（多於 8 站時顯示） */}
            {stops.length > 8 && (
              <div className="hk-pole__filter">
                <SearchIcon size={15} />
                <input
                  type="search"
                  className="hk-pole__filter-input"
                  value={stopQuery}
                  onChange={(e) => setStopQuery(e.target.value)}
                  placeholder="搜尋站名或站序…"
                  aria-label="搜尋車站"
                />
                {stopQuery && (
                  <button type="button" className="hk-pole__filter-clear" onClick={() => setStopQuery('')}>
                    清除
                  </button>
                )}
              </div>
            )}

            <div className="hk-pole__legend" aria-hidden="true">
              <span>點選站名查到站時間</span>
              <span>點「落車」推算車程</span>
            </div>

            {/* 垂直路線站序表（乳豬盤） */}
            <ol className="hk-strip">
              {filteredStops.length === 0 && (
                <li className="state-msg">找不到符合「{stopQuery}」的車站</li>
              )}
              {filteredStops.map((s) => {
                const isBoard = boardStop?.id === s.id;
                const isAlight = alightStop?.id === s.id;
                const inJourney =
                  boardStop && alightStop && s.seq >= boardStop.seq && s.seq <= alightStop.seq;
                const canAlight = boardStop && s.seq > boardStop.seq;
                const isFirst = s.seq === 1;
                const isLast = s.seq === stops.length;
                const stopTitle = cleanStopName(s.name);
                const code = extractStopCode(s.name);

                return (
                  <li
                    key={s.id}
                    className={[
                      'hk-stop',
                      isBoard ? 'is-board' : '',
                      isAlight ? 'is-alight' : '',
                      inJourney ? 'is-journey' : '',
                      isFirst ? 'is-first' : '',
                      isLast ? 'is-last' : ''
                    ].filter(Boolean).join(' ')}
                  >
                    <button
                      type="button"
                      className="hk-stop__main"
                      onClick={() => pickBoard(s)}
                      aria-current={isBoard ? 'location' : undefined}
                    >
                      <span className="hk-stop__track" aria-hidden="true">
                        <span className="hk-stop__line hk-stop__line--top" />
                        <span className="hk-stop__node">{s.seq}</span>
                        <span className="hk-stop__line hk-stop__line--bot" />
                      </span>
                      <span className="hk-stop__text">
                        <span className="hk-stop__name">{stopTitle}</span>
                        <span className="hk-stop__meta">
                          {isBoard && <em className="hk-stop__badge hk-stop__badge--board">本車站 · 上車</em>}
                          {isAlight && <em className="hk-stop__badge hk-stop__badge--alight">落車站</em>}
                          {isFirst && !isBoard && <em className="hk-stop__badge hk-stop__badge--term">總站</em>}
                          {isLast && !isAlight && <em className="hk-stop__badge hk-stop__badge--term">終點站</em>}
                          {code && <span className="hk-stop__code">{code}</span>}
                        </span>
                      </span>
                    </button>

                    {canAlight && (
                      <button
                        type="button"
                        className={`hk-stop__alight-btn ${isAlight ? 'is-active' : ''}`}
                        onClick={() => toggleAlight(s)}
                        aria-pressed={isAlight}
                      >
                        {isAlight ? '已選落車' : '設為落車'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          {/* 右側：電子到站顯示屏 + 車程推算 + 路線地圖 */}
          <div className="hk-bus-side">
            {boardStop && (
              <LedArrivalBoard
                opMeta={opMeta}
                route={route}
                dest={terminusName}
                stopName={cleanStopName(boardStop.name)}
                stopCode={extractStopCode(boardStop.name)}
                clock={clockStr}
                now={clock}
                countdown={countdown}
                rows={toRows(boardEtas)}
                loadingEta={boardEtas === null}
              />
            )}

            {alightStop && boardStop && (
              <div className="ride-panel">
                <div className="ride-panel__head">
                  <div>
                    <div className="ride-panel__eyebrow">預計車程 · 共 {stopsCountBetween} 個站</div>
                    <div className="ride-panel__route">
                      {cleanStopName(boardStop.name)} → {cleanStopName(alightStop.name)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ride-panel__clear"
                    onClick={() => setAlightStop(null)}
                  >
                    取消落車站
                  </button>
                </div>

                {!linkTimes ? (
                  <div className="ride-panel__loading">正在根據沿線到站時間推算車程…</div>
                ) : rides.length === 0 ? (
                  <div className="state-msg">暫無法推算乘車時間（部分中途站缺少班次資料）。</div>
                ) : (
                  <ol className="ride-list">
                    {rides.slice(0, 3).map((r, i) => (
                      <li className={`ride-row ${i === 0 ? 'is-next' : ''}`} key={i}>
                        <div className="ride-row__col">
                          <span className="ride-row__num">第 {i + 1} 班</span>
                          <span className="ride-row__sub">
                            {etaText(r.boardMins)}上車（{etaClockText(clock, r.boardMins)}）
                          </span>
                        </div>
                        <div className="ride-row__arrow" aria-hidden="true">→</div>
                        <div className="ride-row__col">
                          <span className="ride-row__eta">{etaClockText(clock, r.alightMins)}</span>
                          <span className="ride-row__sub">約 {etaText(r.alightMins)}到達</span>
                        </div>
                        <div className="ride-row__time">
                          <span className="ride-row__dur">{r.ride} 分</span>
                          <span className="ride-row__sub">車程</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="ride-panel__note">
                  車程由沿線各站官方預計到站時間差累加推算，僅供參考。
                </div>
              </div>
            )}

            {boardStop && (
              <RouteMap
                op={op}
                route={route}
                dir={dir}
                boardSeq={boardStop?.seq}
                alightSeq={alightStop?.seq}
              />
            )}
          </div>
        </div>
      )}

      <p className="card__hint">
        到站時間取自九巴及城巴官方開放數據（ETA），每 30 秒自動更新。點選站牌上的車站即可查看該站電子到站顯示屏，點「設為落車」即可推算乘車時間。
      </p>
    </section>
  );
}
