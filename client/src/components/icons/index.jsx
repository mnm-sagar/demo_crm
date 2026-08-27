import Icon from './Icon';

// Small, consistent, hand-authored icon set (stroke-based, 24x24 grid) used
// throughout the app in place of emoji/third-party icon fonts — see
// CLAUDE.md Part B. Each export accepts the same props as <Icon> (size,
// className, etc.).

export function IconDashboard(props) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="4.5" rx="1.5" />
      <rect x="13.5" y="10.5" width="7" height="10" rx="1.5" />
      <rect x="3.5" y="13" width="7" height="7.5" rx="1.5" />
    </Icon>
  );
}

export function IconLeads(props) {
  return (
    <Icon {...props}>
      <path d="M4 19V5a1 1 0 0 1 1-1h9l6 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" />
      <path d="M14 4v5a1 1 0 0 0 1 1h5" />
      <path d="M8 13h8M8 16.5h5" />
    </Icon>
  );
}

export function IconUsers(props) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M2.75 19.25c0-3.1 2.79-5.25 6.25-5.25s6.25 2.15 6.25 5.25" />
      <circle cx="17.25" cy="9" r="2.5" />
      <path d="M15.9 14.1c2.62.34 4.35 2.2 4.35 5.15" />
    </Icon>
  );
}

export function IconPlans(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.5 3.75 8l8.25 4.5L20.25 8Z" />
      <path d="m3.75 12 8.25 4.5L20.25 12" />
      <path d="m3.75 16 8.25 4.5L20.25 16" />
    </Icon>
  );
}

export function IconTenants(props) {
  return (
    <Icon {...props}>
      <path d="M5 20.5V5.75a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1V20.5" />
      <path d="M13.5 10h4.5a1 1 0 0 1 1 1v9.5" />
      <path d="M20.5 20.5h-17" />
      <path d="M7.75 8h1.5M7.75 11.25h1.5M7.75 14.5h1.5M7.75 17.75h1.5" />
      <path d="M15.5 13.5h1.25M15.5 16.75h1.25" />
    </Icon>
  );
}

export function IconPayments(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 9.75h18" />
      <path d="M6.5 14.25h4" />
    </Icon>
  );
}

export function IconLogout(props) {
  return (
    <Icon {...props}>
      <path d="M9.5 20H6a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 6 4h3.5" />
      <path d="M15.5 16.25 20 12l-4.5-4.25" />
      <path d="M20 12H9.5" />
    </Icon>
  );
}

export function IconLock(props) {
  return (
    <Icon {...props}>
      <rect x="5" y="10.5" width="14" height="9.5" rx="1.75" />
      <path d="M8 10.5V7.5a4 4 0 1 1 8 0v3" />
    </Icon>
  );
}

export function IconCheck(props) {
  return (
    <Icon {...props}>
      <path d="M4.5 12.75 9.5 17.5l10-11" />
    </Icon>
  );
}

export function IconCheckCircle(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M8 12.25 10.75 15l5.25-6" />
    </Icon>
  );
}

export function IconShield(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.25 19.25 6v6c0 5-3.1 8.05-7.25 9.75C7.85 20.05 4.75 17 4.75 12V6Z" />
      <path d="m8.75 12 2.25 2.25 4.25-4.75" />
    </Icon>
  );
}

export function IconCreditCard(props) {
  return (
    <Icon {...props}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 9.75h18" />
      <path d="M6.5 14.25h4" />
    </Icon>
  );
}

export function IconTeam(props) {
  return (
    <Icon {...props}>
      <circle cx="8.5" cy="8" r="3" />
      <circle cx="16" cy="9" r="2.35" />
      <path d="M2.75 19.5c0-2.9 2.55-4.9 5.75-4.9s5.75 2 5.75 4.9" />
      <path d="M14.9 14.9c2.4.32 4.1 2.05 4.1 4.6" />
    </Icon>
  );
}

export function IconFunnel(props) {
  return (
    <Icon {...props}>
      <path d="M4 5h16l-6 7.25V19l-4 1.5v-8.25Z" />
    </Icon>
  );
}

export function IconArrowRight(props) {
  return (
    <Icon {...props}>
      <path d="M4.5 12h15" />
      <path d="m13 5.5 6.5 6.5-6.5 6.5" />
    </Icon>
  );
}

export function IconChevronDown(props) {
  return (
    <Icon {...props}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function IconMenu(props) {
  return (
    <Icon {...props}>
      <path d="M4 6.5h16M4 12h16M4 17.5h16" />
    </Icon>
  );
}

export function IconLogoMark(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.5 20.25 8v8L12 20.5 3.75 16V8Z" />
      <path d="M12 3.5v17M3.75 8 12 12.5l8.25-4.5" />
    </Icon>
  );
}

export function IconSearch(props) {
  return (
    <Icon {...props}>
      <circle cx="10.75" cy="10.75" r="6.25" />
      <path d="m19.25 19.25-3.9-3.9" />
    </Icon>
  );
}

export function IconInbox(props) {
  return (
    <Icon {...props}>
      <path d="M4.5 12.5h4.2l1.3 2h4l1.3-2h4.2" />
      <path d="M6 5.5h12l2.5 7v6a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 18.5v-6Z" />
    </Icon>
  );
}

// Drawer close control (Part C) — small enough at typical sizes that a
// stroke-based X reads more cleanly than reusing IconLock/IconCheck shapes.
export function IconX(props) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

// ── Feedback / status icons (toasts, confirm dialog) ─────────────────────
export function IconAlertTriangle(props) {
  return (
    <Icon {...props}>
      <path d="M12 4.25 21 19.5H3Z" />
      <path d="M12 10v4" />
      <path d="M12 16.75h.01" />
    </Icon>
  );
}

export function IconAlertCircle(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 7.75v4.75" />
      <path d="M12 16.25h.01" />
    </Icon>
  );
}

export function IconInfo(props) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 11.25v5" />
      <path d="M12 7.75h.01" />
    </Icon>
  );
}

// ── Table row actions ────────────────────────────────────────────────────
// Icon-only controls; every call site pairs these with aria-label + title.
export function IconPencil(props) {
  return (
    <Icon {...props}>
      <path d="M4.5 19.5h3.25L18.5 8.75a2.3 2.3 0 0 0-3.25-3.25L4.5 16.25Z" />
      <path d="m14.25 6.5 3.25 3.25" />
    </Icon>
  );
}

export function IconTrash(props) {
  return (
    <Icon {...props}>
      <path d="M4.75 6.75h14.5" />
      <path d="M9.5 6.75V5.5a1.25 1.25 0 0 1 1.25-1.25h2.5A1.25 1.25 0 0 1 14.5 5.5v1.25" />
      <path d="M6.75 6.75 7.5 19a1.25 1.25 0 0 0 1.25 1.15h6.5A1.25 1.25 0 0 0 16.5 19l.75-12.25" />
      <path d="M10.5 10.5v6M13.5 10.5v6" />
    </Icon>
  );
}

export function IconPower(props) {
  return (
    <Icon {...props}>
      <path d="M12 3.75v7.5" />
      <path d="M17.25 6.4a7.25 7.25 0 1 1-10.5 0" />
    </Icon>
  );
}

export function IconChevronRight(props) {
  return (
    <Icon {...props}>
      <path d="m9 6 6 6-6 6" />
    </Icon>
  );
}

// Subscription expiry tile (Dashboard Part A).
export function IconCalendar(props) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.5h17" />
      <path d="M8 3v4M16 3v4" />
      <path d="M7.5 13h2M11 13h2M14.5 13h2M7.5 16.5h2M11 16.5h2" />
    </Icon>
  );
}
