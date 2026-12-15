import { Navigate, Outlet, useOutletContext } from 'react-router-dom';
import { useAuth } from '../state/AuthContext';
import type { AppRole } from '../types';

export function ProtectedRoute({ roles }: { roles?: AppRole[] }) {
  const { user, loading } = useAuth();
  const outletContext = useOutletContext<unknown>();
  if (loading) return <div className="screen-loader"><span className="spinner-border" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.some((role) => user.roles.includes(role))) {
    return <Navigate to={user.roles.includes('Customer') ? '/order' : '/app'} replace />;
  }
  return <Outlet context={outletContext} />;
}
