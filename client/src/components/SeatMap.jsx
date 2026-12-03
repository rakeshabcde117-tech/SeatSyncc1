import { Fragment, memo } from 'react';
import { money } from '../format.js';

function seatState(id, { booked, held, selected }) {
  if (booked.has(id)) return 'booked';
  if (selected.has(id)) return 'selected';
  if (held.has(id)) return 'held';
  return 'free';
}

const LABELS = { free: 'available', selected: 'selected', held: 'on hold by someone', booked: 'booked' };

function SeatMap({ layout, booked, held, selected, flash, onToggle }) {
  const aisles = new Set(layout.aisles ?? []);
  const cols = Array.from({ length: layout.cols }, (_, i) => i + 1);
  let lastTier = null;

  return (
    <div className="seatmap">
      <div className="screen" aria-hidden="true">
        <span>Screen</span>
      </div>

      <div className="seatmap__scroll">
        <div className="seatmap__grid">
          {layout.rows.map((row) => {
            const tier = layout.tiers.find((t) => t.rows.includes(row));
            const showTier = tier && tier.name !== lastTier;
            lastTier = tier?.name ?? lastTier;

            return (
              <Fragment key={row}>
                {showTier && (
                  <div className="tier-label">
                    <span>{tier.name}</span>
                    <span>{money(tier.price)}</span>
                  </div>
                )}
                <div className="seat-row">
                  <span className="seat-row__label">{row}</span>
                  {cols.map((c) => {
                    const id = `${row}${c}`;
                    const state = seatState(id, { booked, held, selected });
                    const locked = state === 'booked' || state === 'held';
                    return (
                      <Fragment key={id}>
                        <button
                          type="button"
                          className={`seat seat--${state}${flash.has(id) ? ' seat--flash' : ''}`}
                          disabled={locked}
                          aria-pressed={state === 'selected'}
                          aria-label={`Seat ${id}, ${LABELS[state]}${tier ? `, ${money(tier.price)}` : ''}`}
                          title={`${id} · ${tier?.name ?? ''} ${tier ? money(tier.price) : ''}`}
                          onClick={() => onToggle(id)}
                        >
                          <span>{c}</span>
                        </button>
                        {aisles.has(c) && c !== layout.cols && <span className="aisle" aria-hidden="true" />}
                      </Fragment>
                    );
                  })}
                  <span className="seat-row__label">{row}</span>
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>

      <ul className="legend">
        <li>
          <i className="seat seat--free" /> Available
        </li>
        <li>
          <i className="seat seat--selected" /> Your pick
        </li>
        <li>
          <i className="seat seat--held" /> On hold
        </li>
        <li>
          <i className="seat seat--booked" /> Sold
        </li>
      </ul>
    </div>
  );
}

export default memo(SeatMap);
