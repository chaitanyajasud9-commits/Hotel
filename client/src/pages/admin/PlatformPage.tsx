import { ArrowRight, Palette, Plus, Store } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../../api';
import { apiError } from '../../components/SocketBridge';
import { defaultStoreThemeSettings, ThemePicker, type StoreThemeSettings } from '../../components/ThemePicker';
import { ErrorBanner, LoadingState, PageHeader } from '../../components/PagePrimitives';
import { useLocalization } from '../../localization/LocalizationContext';
import type { Branch } from '../../types';

interface Tenant {
  id: string;
  businessName: string;
  status: string;
  branchCount: number;
  userCount: number;
  createdAt: string;
}

interface RestaurantForm {
  businessName: string;
  ownerFullName: string;
  ownerEmail: string;
  temporaryPassword: string;
}

const emptyRestaurant: RestaurantForm = {
  businessName: '',
  ownerFullName: '',
  ownerEmail: '',
  temporaryPassword: '',
};

interface PlatformContext {
  branchId: string;
  branches: Branch[];
  reloadBranches: () => void;
  selectBranch: (id: string) => void;
  platformTheme: 'classic' | 'sunrise';
  setPlatformTheme: (theme: 'classic' | 'sunrise') => void;
}

export function PlatformPage() {
  const { translate } = useLocalization();
  const navigate = useNavigate();
  const { branchId, branches, reloadBranches, selectBranch, platformTheme, setPlatformTheme } = useOutletContext<PlatformContext>();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [form, setForm] = useState(emptyRestaurant);
  const [theme, setTheme] = useState<StoreThemeSettings>(defaultStoreThemeSettings);
  const [adminTenant, setAdminTenant] = useState<Tenant | null>(null);
  const [adminForm, setAdminForm] = useState({ fullName: '', email: '' });
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  useEffect(() => {
    api.get('/platform/tenants')
      .then(({ data }) => setTenants(data))
      .catch((err) => setError(apiError(err)))
      .finally(() => setLoading(false));
  }, []);

  const createRestaurant = async (event: FormEvent) => {
    event.preventDefault();
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/platform/tenants', { ...form, ...theme });
      setTenants((current) => [data, ...current]);
      reloadBranches();
      selectBranch(data.branchId);
      setForm(emptyRestaurant);
      setTheme(defaultStoreThemeSettings);
      setShowCreateForm(false);
      setNotice('Restaurant and owner account created. Share the temporary password securely with the owner.');
    } catch (err) {
      setError(apiError(err));
    } finally {
      setCreating(false);
    }
  };

  const createRestaurantAdmin = async (event: FormEvent) => {
    event.preventDefault();
    if (!adminTenant) return;
    setCreatingAdmin(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/platform/tenants/${adminTenant.id}/admins`, adminForm);
      setTenants((current) => current.map((tenant) =>
        tenant.id === adminTenant.id ? { ...tenant, userCount: tenant.userCount + 1 } : tenant));
      setNotice(data.setupEmailSent
        ? 'Restaurant admin created. A password setup email was sent.'
        : 'Restaurant admin created, but the password setup email could not be delivered.');
      setAdminTenant(null);
      setAdminForm({ fullName: '', email: '' });
    } catch (err) {
      setError(apiError(err));
    } finally {
      setCreatingAdmin(false);
    }
  };

  const setTenantStatus = async (tenant: Tenant) => {
    const status = tenant.status === 'Active' ? 'Suspended' : 'Active';
    try {
      await api.patch(`/platform/tenants/${tenant.id}/status`, { status });
      setTenants((current) => current.map((item) => item.id === tenant.id ? { ...item, status } : item));
    } catch (err) {
      setError(apiError(err));
    }
  };

  return <>
    <PageHeader eyebrow="THYME HQ" title="Platform" description="Manage restaurants and open a workspace to work with that store’s data." />
    {error && <ErrorBanner message={error} />}
    {notice && <div className="success-text platform-notice" role="status">{translate(notice)}</div>}
    <div className="platform-console-grid">
      <section className="surface-card platform-console-card">
        <div className="platform-console-heading"><span className="platform-console-icon"><Store size={18} /></span><div><span className="eyebrow">{translate('RESTAURANT OPERATIONS')}</span><h2>{translate('Switch workspace')}</h2></div></div>
        <p>{translate('Choose a restaurant workspace. Changes to its menu, orders, tables, settings, and labels stay in that workspace.')}</p>
        <div className="platform-workspace-controls">
          <select className="form-select" aria-label={translate('Select restaurant workspace')} value={branchId} onChange={(event) => selectBranch(event.target.value)}>
            <option value="">{translate('Select a workspace')}</option>
            {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
          </select>
          <button className="btn btn-forest" disabled={!branchId} onClick={() => navigate('/app')}>{translate('Open workspace')}<ArrowRight size={15} /></button>
        </div>
        {!branches.length && <span className="platform-workspace-empty">{translate('No active restaurant workspaces are available.')}</span>}
      </section>
      <section className="surface-card platform-console-card platform-appearance-card">
        <div className="platform-console-heading"><span className="platform-console-icon"><Palette size={18} /></span><div><span className="eyebrow">{translate('YOUR ADMIN EXPERIENCE')}</span><h2>{translate('Platform appearance')}</h2></div></div>
        <p>{translate('This preference changes only the platform interface, not any restaurant storefront.')}</p>
        <div className="platform-theme-options" role="group" aria-label={translate('Platform theme')}>
          <button type="button" className={`platform-theme-option ${platformTheme === 'classic' ? 'selected' : ''}`} aria-pressed={platformTheme === 'classic'} onClick={() => setPlatformTheme('classic')}>
            <span className="platform-theme-preview platform-theme-preview-classic" /><span><strong>{translate('Classic')}</strong><small>{translate('Forest and cream')}</small></span>
          </button>
          <button type="button" className={`platform-theme-option ${platformTheme === 'sunrise' ? 'selected' : ''}`} aria-pressed={platformTheme === 'sunrise'} onClick={() => setPlatformTheme('sunrise')}>
            <span className="platform-theme-preview platform-theme-preview-sunrise" /><span><strong>{translate('Sunrise gradient')}</strong><small>{translate('Orange, yellow, and pink')}</small></span>
          </button>
        </div>
      </section>
    </div>
    <section className="surface-card platform-card">
      <div className="card-heading">
        <div><span className="eyebrow">{translate('THE COMMUNITY')}</span><h2>{translate('Restaurant tenants')}</h2></div>
        <div className="platform-actions">
          <span className="item-count">{tenants.length} {translate('total')}</span>
          <button className="btn btn-forest" onClick={() => {
            if (showCreateForm) { setForm(emptyRestaurant); setTheme(defaultStoreThemeSettings); }
            setShowCreateForm(!showCreateForm);
            setError('');
          }}>
            <Plus size={15} /> {translate('Add restaurant')}
          </button>
        </div>
      </div>
      {showCreateForm && <form className="restaurant-create-form" onSubmit={(event) => void createRestaurant(event)}>
        <div className="restaurant-create-fields">
          <label className="form-label">{translate('Restaurant name')}<input className="form-control" value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} minLength={2} maxLength={160} required /></label>
          <label className="form-label">{translate('Owner name')}<input className="form-control" value={form.ownerFullName} onChange={(event) => setForm({ ...form, ownerFullName: event.target.value })} minLength={2} maxLength={160} required /></label>
          <label className="form-label">{translate('Owner email')}<input className="form-control" type="email" autoComplete="email" value={form.ownerEmail} onChange={(event) => setForm({ ...form, ownerEmail: event.target.value })} maxLength={320} required /></label>
          <label className="form-label">{translate('Temporary password')}<input className="form-control" type="password" autoComplete="new-password" value={form.temporaryPassword} onChange={(event) => setForm({ ...form, temporaryPassword: event.target.value })} minLength={12} maxLength={128} pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{12,128}" required /><small className="field-hint">{translate('At least 12 characters with lowercase, uppercase, and a number. Ask the owner to change it after signing in.')}</small></label>
        </div>
        <div className="restaurant-create-theme">
          <span className="form-label">{translate('Initial storefront theme')}</span>
          <ThemePicker value={theme} onChange={setTheme} />
        </div>
        <div className="restaurant-create-actions">
          <button className="btn btn-forest" disabled={creating}>{creating ? translate('Creating…') : translate('Create restaurant and owner')}</button>
          <button className="btn btn-soft" type="button" disabled={creating} onClick={() => {
            setForm(emptyRestaurant);
            setTheme(defaultStoreThemeSettings);
            setShowCreateForm(false);
          }}>{translate('Cancel')}</button>
        </div>
      </form>}
      {adminTenant && <form className="restaurant-create-form" onSubmit={(event) => void createRestaurantAdmin(event)}>
        <div className="platform-console-heading"><span className="platform-console-icon"><Plus size={18} /></span><div><span className="eyebrow">{translate('RESTAURANT ADMIN')}</span><h2>{translate('Add an admin for')} {adminTenant.businessName}</h2></div></div>
        <p>{translate('The admin will be added to all active workspaces for this restaurant and receive a secure password setup link.')}</p>
        <div className="restaurant-create-fields">
          <label className="form-label">{translate('Admin name')}<input className="form-control" value={adminForm.fullName} onChange={(event) => setAdminForm({ ...adminForm, fullName: event.target.value })} minLength={2} maxLength={160} required /></label>
          <label className="form-label">{translate('Admin email')}<input className="form-control" type="email" autoComplete="email" value={adminForm.email} onChange={(event) => setAdminForm({ ...adminForm, email: event.target.value })} maxLength={320} required /></label>
        </div>
        <div className="restaurant-create-actions">
          <button className="btn btn-forest" disabled={creatingAdmin}>{creatingAdmin ? translate('Creating…') : translate('Create restaurant admin')}</button>
          <button className="btn btn-soft" type="button" disabled={creatingAdmin} onClick={() => setAdminTenant(null)}>{translate('Cancel')}</button>
        </div>
      </form>}
      {loading ? <LoadingState label="Loading restaurants…" /> : <>
        <div className="table-responsive"><table className="table inventory-table">
          <thead><tr><th>{translate('Business')}</th><th>{translate('Status')}</th><th>{translate('Branches')}</th><th>{translate('People')}</th><th>{translate('Joined')}</th><th>{translate('Workspace')}</th><th>{translate('Actions')}</th></tr></thead>
          <tbody>{tenants.map((tenant) => <tr key={tenant.id}>
            <td><strong>{tenant.businessName}</strong></td>
            <td><span className={`status-pill status-${tenant.status.toLowerCase()}`}>{translate(tenant.status)}</span></td>
            <td>{tenant.branchCount}</td><td>{tenant.userCount}</td>
            <td>{new Date(tenant.createdAt).toLocaleDateString()}</td>
            <td><button className="btn btn-outline-forest tenant-workspace-button" disabled={!branches.some((branch) => branch.tenantId === tenant.id)} onClick={() => {
              const workspace = branches.find((branch) => branch.tenantId === tenant.id);
              if (!workspace) return;
              selectBranch(workspace.id);
              navigate('/app');
            }}>{translate('Open workspace')}</button></td>
            <td className="platform-actions"><button className="btn btn-soft" disabled={tenant.status !== 'Active'} onClick={() => {
              setAdminTenant(tenant);
              setAdminForm({ fullName: '', email: '' });
              setError('');
              setNotice('');
            }}>{translate('Add admin')}</button><button className="btn btn-soft tenant-toggle" onClick={() => void setTenantStatus(tenant)}>{translate(tenant.status === 'Active' ? 'Suspend' : 'Reactivate')}</button></td>
          </tr>)}</tbody>
        </table></div>
        {!tenants.length && <div className="inventory-empty">{translate('No restaurants have joined yet.')}</div>}
      </>}
    </section>
  </>;
}
