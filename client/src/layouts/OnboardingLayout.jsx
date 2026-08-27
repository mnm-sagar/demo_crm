import { Link, useNavigate } from 'react-router-dom';
import OnboardingSteps from '../components/OnboardingSteps';
import Button from '../components/Button';
import { IconLogoMark, IconLogout } from '../components/icons';
import { useAuth } from '../hooks/useAuth';

/**
 * Shared chrome for the sign-up wizard (/pricing → /register → /payment →
 * /payment/success) — a slim brand bar plus the step indicator, so the four
 * pages read as one flow rather than four unrelated screens
 * (CLAUDE.md Part A #5).
 *
 * /pricing and /register are reachable while logged out, but /payment and
 * /payment/success are protected routes — a "Log in" link there is wrong
 * (you're already logged in to be on the page at all) and confusing. Show
 * the right control for whichever is actually true.
 */
export default function OnboardingLayout({ step, wide, children }) {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="onboarding-page">
      <header className="onboarding-topbar">
        <Link to="/" className="brand-mark">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </Link>
        {isAuthenticated ? (
          <div className="onboarding-topbar-user">
            <span className="onboarding-topbar-email">{user?.email}</span>
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <IconLogout size={15} />
              Log out
            </Button>
          </div>
        ) : (
          <Link to="/login" className="onboarding-topbar-link">
            Log in
          </Link>
        )}
      </header>

      {/* A plan change reuses this chrome but is NOT the signup wizard — the
          caller passes step={null} so the "Choose plan -> Your details ->
          Payment -> Done" indicator is hidden rather than claiming a
          "Your details" step that never happens. */}
      {step && <OnboardingSteps current={step} />}

      <main className={wide ? 'onboarding-content onboarding-content-wide' : 'onboarding-content'}>{children}</main>
    </div>
  );
}
