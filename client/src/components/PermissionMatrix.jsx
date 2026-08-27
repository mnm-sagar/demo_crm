import { PERMISSION_GROUPS, permissionLabel } from '../utils/constants';
import { hasFeature } from '../utils/format';

/**
 * The Tenant Owner's "assign allowed permissions" checkbox matrix, rendered
 * from utils/constants.js's PERMISSION_GROUPS — which mirrors the server's
 * export of the same name. Nothing here is hardcoded per-permission, so
 * adding a permission server-side only requires updating that mirror.
 *
 * UX only. The backend is the sole enforcement point:
 *   - requireFeature rejects a module the tenant's PLAN doesn't include,
 *     whatever is ticked here — which is why a group whose `module` isn't in
 *     the active plan renders disabled with an explanatory note rather than
 *     silently accepting grants that could never take effect.
 *   - requirePermission enforces the per-route permission.
 *   - users.controller.js's assertPermissionsGrantAllowed rejects the whole
 *     request (403 PERMISSION_GRANT_DENIED) if a non-owner submits this
 *     field at all — which is why callers must not render this component for
 *     a non-owner (see `disabled`).
 *
 * @param {string[]} value      currently selected permissions
 * @param {(next: string[]) => void} onChange
 * @param {object}  plan        the tenant's active plan (for module gating)
 * @param {boolean} disabled    render read-only (non-owner viewers)
 */
export default function PermissionMatrix({ value = [], onChange, plan, disabled = false }) {
  function toggle(permission, checked) {
    const next = checked ? [...new Set([...value, permission])] : value.filter((p) => p !== permission);
    onChange(next);
  }

  return (
    <fieldset>
      <legend>Permissions</legend>
      {PERMISSION_GROUPS.map((group) => {
        const inPlan = hasFeature(plan, group.module);
        return (
          <div key={group.module} className="permission-group">
            <p className="permission-group-title">
              {group.label}
              {!inPlan && <span className="muted small"> · not in your plan</span>}
            </p>
            <div className="permission-group-options">
              {group.permissions.map((permission) => (
                <label key={permission} className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={value.includes(permission)}
                    disabled={disabled || !inPlan}
                    onChange={(e) => toggle(permission, e.target.checked)}
                  />
                  <span>{permissionLabel(permission)}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
