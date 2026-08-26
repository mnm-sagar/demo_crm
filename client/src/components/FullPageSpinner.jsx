import Spinner from './Spinner';

/** Full-viewport loading state — used while a stored session is being
 * re-validated on first load (see AuthContext's bootstrap effect), so
 * ProtectedRoute/RootRedirect don't flash the wrong screen in the meantime. */
export default function FullPageSpinner() {
  return (
    <div className="full-page-spinner">
      <Spinner />
    </div>
  );
}
