import { Link } from 'react-router-dom';
import OnboardingSteps from '../components/OnboardingSteps';
import { IconLogoMark } from '../components/icons';

/**
 * Shared chrome for the sign-up wizard (/pricing → /register → /payment →
 * /payment/success) — a slim brand bar plus the step indicator, so the four
 * pages read as one flow rather than four unrelated screens
 * (CLAUDE.md Part A #5).
 */
export default function OnboardingLayout({ step, wide, children }) {
  return (
    <div className="onboarding-page">
      <header className="onboarding-topbar">
        <Link to="/" className="brand-mark">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </Link>
        <Link to="/login" className="onboarding-topbar-link">
          Log in
        </Link>
      </header>

      <OnboardingSteps current={step} />

      <main className={wide ? 'onboarding-content onboarding-content-wide' : 'onboarding-content'}>{children}</main>
    </div>
  );
}
