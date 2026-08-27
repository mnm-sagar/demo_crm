import Button from './Button';
import { IconCheck } from './icons';
import { featureLabel, formatMoney } from '../utils/format';

/**
 * One plan tile. Prices/features always come from the plan object passed in
 * (sourced from GET /api/plans, the DB-backed source of truth) — never
 * hardcoded here (CLAUDE.md §1 Plans / Part C).
 */
export default function PricingCard({ plan, highlight, onSelect, ctaLabel = 'Choose this plan', disabled = false }) {
  return (
    <div className={highlight ? 'pricing-card pricing-card-highlight' : 'pricing-card'}>
      {highlight && <span className="pricing-card-badge">Most popular</span>}
      <h3 className="pricing-card-name">{plan.name}</h3>
      <p className="pricing-card-price">
        {formatMoney(plan.price, plan.currency)}
        <span className="pricing-card-period">/ {plan.validityDays} days</span>
      </p>
      <ul className="pricing-card-features">
        {plan.features.map((f) => (
          <li key={f}>
            <IconCheck size={16} strokeWidth={2} className="pricing-card-check" />
            {featureLabel(f)}
          </li>
        ))}
      </ul>
      {onSelect && (
        <Button
          // A disabled tile is showing state, not offering an action — the
          // filled "most popular" treatment would read as the primary thing
          // to click on the page.
          variant={highlight && !disabled ? 'primary' : 'secondary'}
          block
          disabled={disabled}
          onClick={() => onSelect(plan)}
          // The grid can hold several plans with identical CTA text — name
          // the plan so each button has a distinct accessible name.
          aria-label={`${ctaLabel}: ${plan.name}`}
        >
          {ctaLabel}
        </Button>
      )}
    </div>
  );
}
