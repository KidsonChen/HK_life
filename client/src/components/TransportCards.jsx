import React from 'react';
import { ArrowIcon, TrainIcon } from '../icons.jsx';

const LINE_META = {
  kmb: { label: '九巴', en: 'KMB' },
  citybus: { label: '城巴', en: 'CITYBUS' },
  mtr: { label: '港鐵', en: 'MTR' }
};

export default function TransportCards({ data, onOpen, ops = ['citybus', 'kmb', 'mtr'], title = '即時運輸資料' }) {
  return (
    <section className="card card--transport" id="transport" aria-labelledby="transport-title">
      <div className="card__head">
        <h2 id="transport-title"><TrainIcon size={18} /> {title}</h2>
        <span className="card__badge">點擊查詢全部路線與站點</span>
      </div>
      <div className={`transport-grid transport-grid--cols-${ops.length}`}>
        {ops.map((op) => {
          const items = data[op];
          const meta = LINE_META[op] || { label: op, en: '' };
          return (
            <div
              key={op}
              className="transport-col"
              data-line={op}
              role="button"
              tabIndex={0}
              aria-label={`${meta.label} — 查詢路線及抵達時間`}
              onClick={() => onOpen(op)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(op); } }}
            >
              <div className="transport-col__head">
                <span className="transport-col__dot" />
                <span className="transport-col__title">{meta.label}</span>
                <span className="transport-col__en">{meta.en}</span>
              </div>
              {items === null ? (
                <div className="skeleton skeleton--line" />
              ) : items.length === 0 ? (
                <div className="state-msg">暫無資料</div>
              ) : (
                <div className="transport-items">
                  {items.map((it, i) => {
                    const bad = /延誤|故障|暫停|closed|delay|suspend/i.test(it.status);
                    return (
                      <div className="transport-item" key={i}>
                        <span className="transport-item__route">{it.route}</span>
                        <span className={`transport-item__status ${bad ? 'is-bad' : ''}`}>{it.status}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="transport-col__hint">查詢全部路線及到站時間 <ArrowIcon size={14} /></div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
