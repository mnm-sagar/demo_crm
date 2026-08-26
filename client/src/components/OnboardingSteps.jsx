import { IconCheck } from './icons';

const STEPS = [
  { key: 'plan', label: 'Choose plan' },
  { key: 'details', label: 'Your details' },
  { key: 'payment', label: 'Payment' },
  { key: 'done', label: 'Done' },
];

/**
 * Step indicator shared by the /pricing → /register → /payment →
 * /payment/success wizard (CLAUDE.md Part A #5). `current` is the step key;
 * everything before it renders as completed, everything after as upcoming.
 */
export default function OnboardingSteps({ current }) {
  const currentIndex = STEPS.findIndex((s) => s.key === current);

  return (
    <ol className="onboarding-steps" aria-label="Onboarding progress">
      {STEPS.map((step, i) => {
        const state = i < currentIndex ? 'done' : i === currentIndex ? 'active' : 'upcoming';
        return (
          <li key={step.key} className={`onboarding-step onboarding-step-${state}`}>
            <span className="onboarding-step-marker">
              {state === 'done' ? <IconCheck size={13} strokeWidth={2.25} /> : i + 1}
            </span>
            <span className="onboarding-step-label">{step.label}</span>
            {i < STEPS.length - 1 && <span className="onboarding-step-connector" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
