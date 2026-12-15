import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Check, ChefHat, ChevronDown, CircleDollarSign,
  ClipboardList, CreditCard, LayoutDashboard, Leaf, LogOut, Menu as MenuIcon, Package,
  Plus, QrCode, Search, Settings2, ShoppingBag, Sparkles, Table2, UsersRound, UtensilsCrossed, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useNavigate, useOutletContext } from 'react-router-dom';
import { z } from 'zod';
import type React from 'react';
import { api } from './api';
import { ProtectedRoute } from './components/ProtectedRoute';
import { apiError, SocketBridge } from './components/SocketBridge';
import { LanguageSelector } from './components/LanguageSelector';
import { defaultStoreThemeSettings, ThemePicker, type StoreThemeSettings } from './components/ThemePicker';
import { CustomerRegisterPage, LoginPage, PasswordHelpPage, RegisterPage } from './pages/AuthPages';
import { CustomerOrderPage } from './pages/customer/CustomerOrderPage';
import { PlatformPage } from './pages/admin/PlatformPage';
import { LocalizationEditor } from './pages/settings/LocalizationEditor';
import { useLocalization } from './localization/LocalizationContext';
import { useAuth } from './state/AuthContext';
import type { Branch, MenuItem, RestaurantOrder } from './types';
import { EmptyState, ErrorBanner, LoadingState, PageHeader } from './components/PagePrimitives';
import { formatCurrency } from './utils/format';
import { translateStatic } from './localization/translator';

type PlatformTheme = 'classic' | 'sunrise';
interface AppContext {
  branchId: string;
  branch: Branch | undefined;
  branches: Branch[];
  reloadKey: number;
  reload: () => void;
  reloadBranches: () => void;
  selectBranch: (id: string) => void;
  platformTheme: PlatformTheme;
  setPlatformTheme: (theme: PlatformTheme) => void;
  applyWorkspaceTheme: (theme: StoreThemeSettings) => void;
}
interface WorkspaceThemeStyle extends React.CSSProperties {
  '--forest'?: string;
  '--forest-deep'?: string;
  '--theme-accent'?: string;
  '--workspace-background'?: string;
}
interface OrderNotification { id: string; orderNumber: number; read: boolean }
const navItems = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/orders', label: 'Orders', icon: ClipboardList },
  { to: '/app/menu', label: 'Menu', icon: UtensilsCrossed },
  { to: '/app/tables', label: 'Tables', icon: Table2 },
  { to: '/app/inventory', label: 'Inventory', icon: Package },
  { to: '/app/platform', label: 'Platform', icon: Settings2, admin: true },
];
const orderStatuses: string[] = ['Pending', 'Preparing', 'Ready', 'Completed'];

export function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/platform/login" element={<LoginPage admin />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/customer/register" element={<CustomerRegisterPage />} />
    <Route path="/order" element={<CustomerOrderPage />} />
    <Route path="/forgot-password" element={<PasswordHelpPage mode="forgot" />} />
    <Route path="/reset-password" element={<PasswordHelpPage mode="reset" />} />
    <Route element={<ProtectedRoute roles={['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager', 'Waiter', 'Cook', 'KitchenStaff']} />}>
      <Route path="/app" element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="menu" element={<MenuPage />} />
        <Route path="tables" element={<TablesPage />} />
        <Route element={<ProtectedRoute roles={['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager', 'KitchenStaff']} />}>
          <Route path="inventory" element={<InventoryPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['SuperAdmin']} />}>
          <Route path="platform" element={<PlatformPage />} />
        </Route>
        <Route path="settings" element={<SettingsPage />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/app" replace />} />
  </Routes>;
}

function AppShell() {
  const { user, signOut } = useAuth();
  const { setBranchId: setLocalizationBranch, translate } = useLocalization();
  const navigate = useNavigate();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceTheme, setWorkspaceTheme] = useState<StoreThemeSettings | null>(null);
  const [branchId, setBranchId] = useState(localStorage.getItem('restaurant_branch') ?? '');
  const [reloadKey, setReloadKey] = useState(0);
  const [branchVersion, setBranchVersion] = useState(0);
  const [platformTheme, setPlatformThemeState] = useState<PlatformTheme>(() =>
    localStorage.getItem('restaurant_platform_theme') === 'sunrise' ? 'sunrise' : 'classic');
  const [branchError, setBranchError] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspacePickerRef = useRef<HTMLDivElement>(null);
  const workspaceRequestId = useRef(0);
  const [notifications, setNotifications] = useState<OrderNotification[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const reload = useCallback(() => setReloadKey((value) => value + 1), []);
  const reloadBranches = useCallback(() => setBranchVersion((value) => value + 1), []);
  const addOrderNotification = useCallback((order: { id: string; orderNumber: number }) => {
    setNotifications((current) => [{ ...order, read: false }, ...current.filter((item) => item.id !== order.id)].slice(0, 20));
  }, []);

  const loadWorkspaceTheme = useCallback((id: string) => {
    const requestId = ++workspaceRequestId.current;
    if (!id) {
      setWorkspaceTheme(null);
      setWorkspaceLoading(false);
      return;
    }
    setWorkspaceLoading(true);
    setBranchError('');
    api.get('/restaurant/settings')
      .then(({ data }) => {
        if (requestId !== workspaceRequestId.current) return;
        setWorkspaceTheme({
          themeName: data.themeName ?? defaultStoreThemeSettings.themeName,
          themePrimary: data.themePrimary ?? defaultStoreThemeSettings.themePrimary,
          themeAccent: data.themeAccent ?? defaultStoreThemeSettings.themeAccent,
          themeBackground: data.themeBackground ?? defaultStoreThemeSettings.themeBackground,
        });
      })
      .catch((error) => {
        if (requestId !== workspaceRequestId.current) return;
        setWorkspaceTheme(null);
        setBranchError(apiError(error));
      })
      .finally(() => {
        if (requestId === workspaceRequestId.current) setWorkspaceLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    setBranchesLoading(true);
    api.get('/branches').then(({ data }) => {
      if (!active) return;
      setBranches(data);
      setBranchError('');
      const current = localStorage.getItem('restaurant_branch');
      let selectedId = '';
      if (current && data.some((branch: Branch) => branch.id === current)) { selectedId = current; }
      else if (data[0]) {
        selectedId = data[0].id;
      }
      if (selectedId) {
        localStorage.setItem('restaurant_branch', selectedId);
        setBranchId(selectedId);
        setLocalizationBranch(selectedId);
        loadWorkspaceTheme(selectedId);
      } else {
        localStorage.removeItem('restaurant_branch');
        setBranchId('');
        setLocalizationBranch('');
        loadWorkspaceTheme('');
      }
    }).catch((error) => {
      if (active) {
        setBranchError(apiError(error));
        loadWorkspaceTheme('');
      }
    })
      .finally(() => { if (active) setBranchesLoading(false); });
    return () => { active = false; };
  }, [user?.userId, branchVersion, setLocalizationBranch, loadWorkspaceTheme]);

  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const changeBranch = (id: string) => {
    setBranchId(id);
    setWorkspaceMenuOpen(false);
    setNotifications([]);
    setNotificationsOpen(false);
    if (id) localStorage.setItem('restaurant_branch', id);
    else localStorage.removeItem('restaurant_branch');
    setLocalizationBranch(id);
    loadWorkspaceTheme(id);
    reload();
  };
  const setPlatformTheme = (theme: PlatformTheme) => {
    localStorage.setItem('restaurant_platform_theme', theme);
    setPlatformThemeState(theme);
  };
  const applyWorkspaceTheme = (theme: StoreThemeSettings) => setWorkspaceTheme(theme);
  const signOutAndLeave = async () => { await signOut(); navigate('/login'); };
  const branchContext: AppContext = {
    branchId, branch: selectedBranch, branches, reloadKey, reload, reloadBranches,
    selectBranch: changeBranch, platformTheme, setPlatformTheme, applyWorkspaceTheme,
  };
  const unreadNotifications = notifications.filter((notification) => !notification.read).length;
  const workspaceThemeClass = workspaceTheme ? `workspace-theme-${workspaceTheme.themeName.toLowerCase()}` : '';
  const workspaceThemeStyle: WorkspaceThemeStyle | undefined = workspaceTheme ? {
    ...(workspaceTheme.themeName === 'Custom' ? {
      '--forest': workspaceTheme.themePrimary,
      '--forest-deep': workspaceTheme.themePrimary,
      '--theme-accent': workspaceTheme.themeAccent,
    } : {}),
    '--workspace-background': workspaceTheme.themeBackground,
  } : undefined;
  const toggleNotifications = () => {
    setNotificationsOpen((open) => !open);
    setNotifications((current) => current.map((notification) => ({ ...notification, read: true })));
  };

  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !workspacePickerRef.current?.contains(event.target)) {
        setWorkspaceMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [workspaceMenuOpen]);

  return <div className={`app-shell ${workspaceThemeClass} ${user?.roles.includes('SuperAdmin') && platformTheme === 'sunrise' ? 'platform-theme-sunrise' : ''}`} style={workspaceThemeStyle}>
    <SocketBridge branchId={branchId || undefined} onOrderChange={reload} onOrderCreated={addOrderNotification} />
    <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
      <Link to="/app" className="brand sidebar-brand"><span className="brand-mark"><Leaf size={18} /></span> {translateStatic(" thyme")}<span className="brand-dot">{translateStatic(".")}</span></Link>
      <div className="workspace-label">{translateStatic("WORKSPACE")}</div>
      <div className="workspace-picker" ref={workspacePickerRef}>
        <button type="button" className="side-branch" aria-haspopup="menu" aria-expanded={workspaceMenuOpen}
          aria-label={translateStatic("Choose a workspace")} onClick={() => setWorkspaceMenuOpen((open) => !open)}>
          <span className="branch-avatar"><UtensilsCrossed size={15} /></span>
          <span className="branch-name">{selectedBranch?.name ?? (branches.length ? translateStatic("Choose a workspace") : translateStatic("No active workspaces"))}</span>
          <ChevronDown size={14} />
        </button>
        {workspaceMenuOpen && <div className="workspace-menu" role="menu" aria-label={translateStatic("Restaurant workspaces")}>
          {branches.map((branch) => <button type="button" role="menuitemradio" aria-checked={branch.id === branchId}
            className={`workspace-option ${branch.id === branchId ? 'active' : ''}`} key={branch.id}
            onClick={() => changeBranch(branch.id)}>
            <span className="workspace-option-icon"><UtensilsCrossed size={14} /></span>
            <span>{branch.name}</span>
            {branch.id === branchId && <Check size={14} />}
          </button>)}
          {!branches.length && <span className="workspace-empty">{translateStatic("No active workspaces")}</span>}
        </div>}
      </div>
      <nav className="side-nav">
        {navItems.filter((item) => (!item.admin || user?.roles.includes('SuperAdmin')) &&
          (!(user?.roles.some((role) => ['Waiter', 'Cook'].includes(role))) || ['Overview', 'Orders', 'Tables'].includes(item.label)))
          .map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => { setMobileMenu(false); setWorkspaceMenuOpen(false); }} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
            <Icon size={18} strokeWidth={1.8} /><span>{translate(label)}</span>
            {label === 'Orders' && <span className="nav-indicator" />}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="trial-card"><span className="trial-icon"><Sparkles size={16} /></span><strong>{translateStatic("Good things take thyme.")}</strong><span>{translateStatic("Your workspace is ready to grow.")}</span><Link to="/app/settings">{translateStatic("Explore settings ")}<ArrowRight size={13} /></Link></div>
        <button className="profile-button" onClick={() => navigate('/app/settings')}>
          <span className="profile-avatar">{user?.fullName.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
          <span className="profile-copy"><strong>{user?.fullName}</strong><small>{user?.roles[0]?.replace('Restaurant', '')}</small></span><ChevronDown size={15} />
        </button>
      </div>
    </aside>
    {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label={translateStatic("Close navigation")} />}
    <main className="main-panel">
      <header className="topbar">
        <button className="mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label={translateStatic("Open navigation")}><MenuIcon size={20} /></button>
        <div className="breadcrumb"><span>{translateStatic("Workspace")}</span><span className="crumb-slash">{translateStatic("/")}</span><strong>{selectedBranch?.name ?? 'Restaurant OS'}</strong></div>
        <div className="top-actions">
          <label className="branch-select-label"><UtensilsCrossed size={15} /><span>{translateStatic("Workspace")}</span>
            <select aria-label={translateStatic("Select workspace")} value={branchId} onChange={(event) => changeBranch(event.target.value)}>
              {branches.length === 0 && <option value="">{translateStatic("No branch access")}</option>}
              {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select><ChevronDown size={13} />
          </label>
          <LanguageSelector />
          <div className="notification-menu">
            <button className="icon-button notification-button" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`}
              aria-expanded={notificationsOpen} onClick={toggleNotifications}>
              <Bell size={18} />
              {unreadNotifications > 0 && <span className="notification-count">{unreadNotifications > 9 ? translateStatic("9+") : unreadNotifications}</span>}
            </button>
            {notificationsOpen && <section className="notification-panel" aria-label={translateStatic("Notifications")}>
              <div className="notification-panel-heading"><strong>{translateStatic("Notifications")}</strong>
                <button onClick={() => setNotifications([])} disabled={notifications.length === 0}>{translateStatic("Clear")}</button>
              </div>
              {notifications.length === 0 ? <p className="notification-empty">{translateStatic("You’re all caught up.")}</p> :
                notifications.map((notification) => <button className={`notification-item ${notification.read ? '' : 'unread'}`} key={notification.id}
                  onClick={() => { setNotificationsOpen(false); navigate('/app/orders'); }}>
                  <span className="notification-dot" />
                  <span><strong>{translateStatic("New order #")}{notification.orderNumber}</strong><small>{translateStatic("Tap to view the order.")}</small></span>
                </button>)}
            </section>}
          </div>
          <button className="top-logout" title={translateStatic("Logout")} aria-label={translateStatic("Logout")} onClick={signOutAndLeave}><LogOut size={15} /><span>{translateStatic("Logout")}</span></button>
        </div>
      </header>
      {branchError && <div className="content-wrap"><ErrorBanner message={branchError} /></div>}
      <div className="content-wrap">
        {branchesLoading || workspaceLoading ? <LoadingState label={translate('Loading workspace and theme…')} /> : <Outlet context={branchContext} />}
      </div>
    </main>
  </div>;
}

function useAppContext() { return useOutletContext<AppContext>(); }

function DashboardPage() {
  const { branchId, branch, reloadKey, reload } = useAppContext();
  const { user } = useAuth();
  const isServiceStaff = Boolean(user?.roles.some((role) => ['Waiter', 'Cook'].includes(role)));
  const canCreateOrder = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager', 'Waiter', 'KitchenStaff'].includes(role)));
  const [data, setData] = useState<{ metrics: { OrdersToday: number; SalesToday: number; OpenOrders: number }; recentOrders: RestaurantOrder[] }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [openingOrderId, setOpeningOrderId] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<RestaurantOrder[]>();
  const openOrder = async (order: RestaurantOrder) => {
    setOpeningOrderId(order.id);
    setError('');
    try {
      const { data: details } = await api.get(`/restaurant/orders/${order.id}`);
      setSelectedOrder(details);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setOpeningOrderId('');
    }
  };
  useEffect(() => {
    if (!branchId) { setLoading(false); return; }
    setLoading(true);
    api.get('/restaurant/dashboard').then(({ data: value }) => { setData(value); setError(''); }).catch((err) => setError(apiError(err))).finally(() => setLoading(false));
  }, [branchId, reloadKey]);
  const metric = data?.metrics;
  return <>
    <PageHeader eyebrow="SUNDAY, MADE SIMPLE" title={timeGreeting()} description={`Here’s what’s happening at ${branch?.name ?? 'your restaurant'} today.`}
      action={canCreateOrder && <Link className="btn btn-forest" to="/app/orders"><Plus size={17} /> {translateStatic(" New order")}</Link>} />
    {error && <ErrorBanner message={error} />}
    {!branchId ? <EmptyState title="Choose a restaurant branch" text="Select a location from the top bar to see its operations." icon={<UtensilsCrossed />} /> : loading ? <LoadingState label="Loading dashboard…" /> :
      <>
        <section className="metric-grid">
          {!isServiceStaff && <MetricCard label="Today’s sales" value={formatCurrency(Number(metric?.SalesToday ?? 0))} delta="Across today’s orders" icon={<CircleDollarSign size={19} />} tone="green" />}
          <MetricCard label="Orders today" value={String(metric?.OrdersToday ?? 0)} delta="Served with care" icon={<ShoppingBag size={19} />} tone="peach" />
          <MetricCard label="Open orders" value={String(metric?.OpenOrders ?? 0)} delta="A little love in the kitchen" icon={<ChefHat size={19} />} tone="lavender" />
          <MetricCard label="Your location" value={branch?.name ?? '—'} delta="Your selected workspace" icon={<UtensilsCrossed size={19} />} tone="cream" />
        </section>
        <div className="dashboard-grid">
          <section className="surface-card orders-card">
            <div className="card-heading"><div><span className="eyebrow">{translateStatic("THE LATEST")}</span><h2>{translateStatic("Recent orders")}</h2></div><Link to="/app/orders" className="text-link">{translateStatic("View all ")}<ArrowRight size={15} /></Link></div>
            <RecentOrders orders={data?.recentOrders ?? []} onSelect={(order) => void openOrder(order)} openingOrderId={openingOrderId} />
          </section>
          <section className="surface-card welcome-card">
            <div className="welcome-art"><span className="welcome-sun" /><span className="welcome-hill hill-one" /><span className="welcome-hill hill-two" /><span className="welcome-leaf"><Leaf size={40} /></span></div>
            <span className="eyebrow">{translateStatic("A THOUGHT FOR TODAY")}</span><h2>{translateStatic("Make room")}<br />{translateStatic("for the good stuff.")}</h2><p>{translateStatic("Every smooth service starts with a little breathing room. You’ve got this.")}</p>
            {!isServiceStaff && <Link to="/app/menu" className="text-link">{translateStatic("Check your menu ")}<ArrowRight size={15} /></Link>}
          </section>
        </div>
        <section className="quick-actions">
          <div className="quick-title"><span className="eyebrow">{translateStatic("A GOOD PLACE TO START")}</span><h2>{translateStatic("Your quick actions")}</h2></div>
          {canCreateOrder && <QuickAction icon={<ClipboardList />} title="Take an order" text="Start a fresh ticket" to="/app/orders" />}
          {!isServiceStaff && <QuickAction icon={<UtensilsCrossed />} title="Tend to the menu" text="Make a little update" to="/app/menu" />}
          <QuickAction icon={<QrCode />} title="Set your tables" text="Get your floor in order" to="/app/tables" />
        </section>
      </>}
    {selectedOrder && <OrderDetailsModal order={selectedOrder} onClose={() => setSelectedOrder(undefined)} />}
  </>;
}

function timeGreeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Morning, sunshine' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function MetricCard({ label, value, delta, icon, tone }: { label: string; value: string; delta: string; icon: React.ReactNode; tone: string }) {
  return <article className="metric-card"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}>{icon}</span></div><strong className="metric-value">{value}</strong><div className="metric-delta"><ArrowUpRight size={14} />{delta}</div></article>;
}

function RecentOrders({
  orders,
  onSelect,
  openingOrderId,
}: {
  orders: RestaurantOrder[];
  onSelect: (order: RestaurantOrder) => void;
  openingOrderId: string;
}) {
  if (!orders.length) return <div className="quiet-empty"><span className="empty-icon"><ShoppingBag /></span><strong>{translateStatic("Nothing on the pass just yet.")}</strong><span>{translateStatic("Your next order will show up here.")}</span></div>;
  return <div className="recent-list">{orders.slice(0, 5).map((order, index) => <button type="button" className="recent-row recent-row-button" key={`${order.id}-${index}`} onClick={() => onSelect(order)} disabled={openingOrderId === order.id} aria-label={`${translateStatic("View details for order ")}${order.orderNumber}`}>
    <span className={`order-dot dot-${index % 4}`} /><span className="recent-main"><strong>{translateStatic("Order #")}{order.orderNumber}</strong><span>{order.tableNumber ? `Table ${order.tableNumber}` : order.orderType} {translateStatic(" · ")}{timeAgo(order.createdAt)}</span></span><span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span><strong className="recent-total">{formatCurrency(Number(order.total))}</strong><ArrowRight size={14} className="recent-open-icon" />
  </button>)}</div>;
}

function QuickAction({ icon, title, text, to }: { icon: React.ReactNode; title: string; text: string; to: string }) {
  return <Link to={to} className="quick-action"><span className="quick-icon">{icon}</span><span><strong>{title}</strong><small>{text}</small></span><ArrowRight size={16} /></Link>;
}

function OrdersPage() {
  const { branchId, reloadKey, reload } = useAppContext();
  const { user } = useAuth();
  const canCreateOrder = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager', 'Waiter', 'KitchenStaff'].includes(role)));
  const canManageBills = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [history, setHistory] = useState<RestaurantOrder[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<RestaurantOrder[]>();
  const [paymentTarget, setPaymentTarget] = useState<{ id: string; orderId: string; orderNumber: number; balance: number }>();
  const fetchOrders = useCallback(() => {
    if (!branchId) { setLoading(false); return; }
    setLoading(true);
    Promise.all([api.get('/restaurant/orders'), api.get('/restaurant/menu')])
      .then(([ordersResponse, menuResponse]) => { setOrders(ordersResponse.data); setMenu(menuResponse.data); setError(''); })
      .catch((err) => setError(apiError(err)))
      .finally(() => setLoading(false));
  }, [branchId]);
  useEffect(() => { fetchOrders(); }, [fetchOrders, reloadKey]);
  const grouped = useMemo(() => {
    const map = new Map<string, RestaurantOrder[]>();
    for (const row of orders) map.set(row.id, [...(map.get(row.id) ?? []), row]);
    return [...map.values()];
  }, [orders]);
  const historyGrouped = useMemo(() => {
    const map = new Map<string, RestaurantOrder[]>();
    for (const row of history) map.set(row.id, [...(map.get(row.id) ?? []), row]);
    return [...map.values()];
  }, [history]);
  const loadHistory = async () => {
    setShowHistory(true);
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data } = await api.get('/restaurant/orders/history');
      setHistory(data);
    } catch (err) {
      setHistoryError(apiError(err));
    } finally {
      setHistoryLoading(false);
    }
  };
  const updateStatus = async (order: RestaurantOrder, status: string) => {
    if (order.status === status) return;
    setBusy(order.id);
    try { await api.patch(`/restaurant/orders/${order.id}/status`, { status }); fetchOrders(); reload(); }
    catch (err) { setError(apiError(err)); }
    finally { setBusy(''); }
  };
  const createBill = async (order: RestaurantOrder) => {
    setBusy(order.id);
    try {
      const response = await api.post(`/restaurant/orders/${order.id}/bill`);
      const pdf = await api.get(`/restaurant/bills/${order.id}/pdf`, { responseType: 'blob' });
      const objectUrl = URL.createObjectURL(pdf.data);
      const download = document.createElement('a');
      download.href = objectUrl;
      download.download = `bill-${order.orderNumber}.pdf`;
      download.click();
      URL.revokeObjectURL(objectUrl);
      const balance = Number(response.data.balance ?? response.data.total);
      if (balance > 0) setPaymentTarget({ id: response.data.id, orderId: order.id, orderNumber: order.orderNumber, balance });
      else { setError('This bill is already fully settled.'); fetchOrders(); reload(); }
    } catch (err) { setError(apiError(err)); }
    finally { setBusy(''); }
  };
  return <>
    <PageHeader eyebrow="THE PASS" title="Orders" description="A clear view of what’s cooking, right now."
      action={canCreateOrder && <button className="btn btn-forest" onClick={() => setShowNew(true)}><Plus size={17} /> {translateStatic(" New order")}</button>} />
    {error && <ErrorBanner message={error} />}
    <div className="orders-view-tabs">
      <button type="button" className={!showHistory ? 'active' : ''} onClick={() => setShowHistory(false)}>{translateStatic("Open orders")}</button>
      <button type="button" className={showHistory ? 'active' : ''} onClick={() => void loadHistory()}>{translateStatic("Order history")}</button>
    </div>
    {!showHistory && (!branchId ? <EmptyState title="Choose a restaurant branch" text="Select a location to manage its orders." icon={<ClipboardList />} /> : loading ? <LoadingState label="Loading orders…" /> : grouped.length === 0 ?
      <EmptyState title="A clear pass." text="No open orders right now. Start a new order when your guests are ready." icon={<ChefHat />} action={canCreateOrder && <button className="btn btn-forest" onClick={() => setShowNew(true)}><Plus size={16} /> {translateStatic(" Take an order")}</button>} /> :
      <section className="orders-board">{grouped.map((group) => {
        const order = group[0];
        const total = group.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0), 0);
        return <article className="order-ticket" key={order.id}>
          <div className="ticket-top"><button className="ticket-detail-button" onClick={() => setSelectedOrder(group)} aria-label={`View details for order ${order.orderNumber}`}><span className="ticket-number">{translateStatic("#")}{order.orderNumber}</span><span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status}</span><small>{translateStatic("View details")}</small></button><span className="ticket-time">{timeAgo(order.createdAt)}</span></div>
          <div className="ticket-meta">{order.tableNumber ? `Table ${order.tableNumber}` : order.orderType} {order.notes && <span>{translateStatic("· ")}{order.notes}</span>}</div>
          <div className="ticket-items">{group.map((item, index) => <div className="ticket-item" key={`${item.id}-${index}`}><span><b>{item.quantity}{translateStatic("×")}</b> {item.itemName}</span><span>{formatCurrency(Number(item.quantity) * Number(item.unitPrice))}</span></div>)}</div>
          <div className="ticket-total"><span>{translateStatic("Total")}</span><strong>{formatCurrency(total)}</strong></div>
          <div className="ticket-actions">
            <label className="order-status-control"><span className="visually-hidden">{translateStatic("Update order status")}</span><select className="form-select" aria-label={`Update status for order ${order.orderNumber}`} value={order.status} disabled={busy === order.id} onChange={(event) => void updateStatus(order, event.target.value)}>
              {!orderStatuses.includes(order.status) && <option value={order.status}>{order.status}</option>}
              {orderStatuses.map((status) => <option value={status} key={status}>{status}</option>)}
            </select></label>
            {canManageBills && <button className="btn btn-soft" disabled={busy === order.id} onClick={() => createBill(order)}><CreditCard size={15} /> {busy === order.id ? translateStatic("Working…") : translateStatic("Create bill")}</button>}
          </div>
        </article>;
      })}</section>)}
    {showHistory && (historyLoading ? <LoadingState label="Loading order history…" /> : historyError ? <ErrorBanner message={historyError} /> : !historyGrouped.length ?
      <EmptyState title="No completed orders yet." text="Completed and cancelled orders will appear here." icon={<ClipboardList />} /> :
      <div className="table-responsive"><table className="table inventory-table order-history-table">
        <thead><tr><th>{translateStatic("Order")}</th><th>{translateStatic("Placed at")}</th><th>{translateStatic("Table")}</th><th>{translateStatic("Waiter")}</th><th>{translateStatic("Created by")}</th><th>{translateStatic("Status")}</th><th>{translateStatic("Total")}</th><th>{translateStatic("Details")}</th></tr></thead>
        <tbody>{historyGrouped.map((group) => {
          const order = group[0];
          return <tr key={order.id}>
            <td><strong>#{order.orderNumber}</strong><small>{group.length} {translateStatic("items")}</small></td>
            <td>{new Date(order.createdAt).toLocaleString()}</td>
            <td>{order.tableNumber ? `${translateStatic("Table ")}${order.tableNumber}` : translateStatic(order.orderType)}</td>
            <td>{order.waiterName ?? translateStatic("Unassigned")}</td>
            <td>{order.createdByName ?? translateStatic("Guest order")}</td>
            <td><span className={`status-pill status-${order.status.toLowerCase()}`}>{translateStatic(order.status)}</span></td>
            <td>{formatCurrency(Number(order.total ?? 0))}</td>
            <td><button className="btn btn-soft" onClick={() => setSelectedOrder(group)}>{translateStatic("View details")}</button></td>
          </tr>;
        })}</tbody>
      </table></div>)}
    {showNew && <NewOrderModal menu={menu} onClose={() => setShowNew(false)} onCreated={() => { setShowNew(false); fetchOrders(); reload(); }} />}
    {paymentTarget && <PaymentModal target={paymentTarget} onClose={() => setPaymentTarget(undefined)} onPaid={() => { setPaymentTarget(undefined); fetchOrders(); reload(); }} />}
    {selectedOrder && <OrderDetailsModal order={selectedOrder} onClose={() => setSelectedOrder(undefined)} />}
  </>;
}

function OrderDetailsModal({ order, onClose }: { order: RestaurantOrder[]; onClose: () => void }) {
  const first = order[0];
  const items = order.filter((item) => item.itemName);
  const total = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0), 0);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="order-modal order-details-modal" role="dialog" aria-modal="true" aria-labelledby="order-details-title">
      <div className="modal-header"><div><span className="eyebrow">{first.tableNumber ? `TABLE ${first.tableNumber}` : first.orderType.toUpperCase()}</span><h2 id="order-details-title">{translateStatic("Order #")}{first.orderNumber}</h2></div><button className="icon-button" onClick={onClose} aria-label={translateStatic("Close order details")}><X /></button></div>
      <div className="order-details-meta"><span className={`status-pill status-${first.status.toLowerCase()}`}>{first.status}</span><span>{new Date(first.createdAt).toLocaleString()}</span></div>
      {(first.waiterName || first.createdByName) && <div className="order-details-meta"><span>{translateStatic("Waiter")}: {first.waiterName ?? translateStatic("Unassigned")}</span><span>{translateStatic("Created by")}: {first.createdByName ?? translateStatic("Guest order")}</span></div>}
      {first.notes && <p className="order-details-notes">{first.notes}</p>}
      <div className="order-details-items">{items.length ? items.map((item, index) => <div className="ticket-item" key={`${item.id}-${index}`}><span><b>{item.quantity}{translateStatic("×")}</b> {item.itemName}{item.itemNotes && <small className="order-item-notes">{item.itemNotes}</small>}</span><span>{formatCurrency(Number(item.quantity) * Number(item.unitPrice))}</span></div>) : <p className="order-details-notes">{translateStatic("No items were returned for this order.")}</p>}</div>
      <div className="ticket-total"><span>{translateStatic("Total")}</span><strong>{formatCurrency(total)}</strong></div>
      <div className="form-modal-actions"><button className="btn btn-forest" onClick={onClose}>{translateStatic("Done")}</button></div>
    </section>
  </div>;
}

function PaymentModal({ target, onClose, onPaid }: { target: { id: string; orderId: string; orderNumber: number; balance: number }; onClose: () => void; onPaid: () => void }) {
  const [amount, setAmount] = useState(target.balance.toFixed(2));
  const [method, setMethod] = useState('Cash');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await api.post(`/restaurant/bills/${target.id}/payments`, { amount: Number(amount), method }); onPaid(); }
    catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="form-modal payment-modal" onSubmit={submit}>
    <div className="modal-header"><div><span className="eyebrow">{translateStatic("ORDER #")}{target.orderNumber}</span><h2>{translateStatic("Record a payment")}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={translateStatic("Close")}><X /></button></div>
    <div className="form-modal-body"><div className="payment-balance"><span>{translateStatic("Outstanding balance")}</span><strong>{formatCurrency(target.balance)}</strong></div><FormField label="Payment amount"><input className="form-control" type="number" min="0.01" max={target.balance} step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></FormField><FormField label="Payment method"><select className="form-select" value={method} onChange={(event) => setMethod(event.target.value)}><option value="Cash">{translateStatic("Cash")}</option><option value="Card">{translateStatic("Card")}</option><option value="Online">{translateStatic("Online")}</option><option value="Other">{translateStatic("Other")}</option></select></FormField>{error && <ErrorBanner message={error} />}</div>
    <div className="form-modal-actions"><button type="button" className="btn btn-soft" onClick={onClose}>{translateStatic("Not now")}</button><button className="btn btn-forest" disabled={busy}>{busy ? translateStatic("Recording…") : translateStatic("Record payment")} <ArrowRight size={15} /></button></div>
  </form></div>;
}

function NewOrderModal({ menu, onClose, onCreated }: { menu: MenuItem[]; onClose: () => void; onCreated: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [tables, setTables] = useState<{ id: string; tableNumber: string; status: string }[]>([]);
  const [tableId, setTableId] = useState('');
  const [orderType, setOrderType] = useState('DineIn');
  useEffect(() => { api.get('/restaurant/tables').then(({ data }) => setTables(data.filter((table: { status: string }) => table.status === 'Available'))).catch((err) => setError(apiError(err))); }, []);
  const items = Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
  const total = menu.reduce((sum, item) => sum + (quantities[item.id] ?? 0) * Number(item.price), 0);
  const submit = async () => {
    if (!items.length) { setError('Choose at least one menu item.'); return; }
    setBusy(true); setError('');
    try { await api.post('/restaurant/orders', { items, tableId: tableId || null, orderType }); onCreated(); }
    catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="order-modal" role="dialog" aria-modal="true" aria-labelledby="order-modal-title">
      <div className="modal-header"><div><span className="eyebrow">{translateStatic("A FRESH TICKET")}</span><h2 id="order-modal-title">{translateStatic("Take an order")}</h2></div><button className="icon-button" onClick={onClose} aria-label={translateStatic("Close")}><X /></button></div>
      <div className="modal-options"><label>{translateStatic("Order type")}<select className="form-select" value={orderType} onChange={(event) => setOrderType(event.target.value)}><option value="DineIn">{translateStatic("Dine in")}</option><option value="Takeaway">{translateStatic("Takeaway")}</option><option value="Delivery">{translateStatic("Delivery")}</option></select></label>
        {orderType === 'DineIn' && <label>{translateStatic("Table")}<select className="form-select" value={tableId} onChange={(event) => setTableId(event.target.value)}><option value="">{translateStatic("No table selected")}</option>{tables.map((table) => <option value={table.id} key={table.id}>{table.tableNumber}</option>)}</select></label>}
      </div>
      <div className="modal-menu">{menu.filter((item) => item.isAvailable).map((item) => <div className="menu-pick" key={item.id}><div><strong>{item.name}</strong><small>{item.category} {translateStatic(" · ")}{formatCurrency(Number(item.price))}</small></div><div className="quantity-stepper"><button onClick={() => setQuantities((current) => ({ ...current, [item.id]: Math.max(0, (current[item.id] ?? 0) - 1) }))}>{translateStatic("−")}</button><span>{quantities[item.id] ?? 0}</span><button onClick={() => setQuantities((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }))}>{translateStatic("+")}</button></div></div>)}</div>
      {error && <ErrorBanner message={error} />}
      <div className="modal-footer"><span>{translateStatic("Order total ")}<strong>{formatCurrency(total)}</strong></span><button className="btn btn-forest" disabled={busy} onClick={submit}>{busy ? translateStatic("Sending…") : translateStatic("Send to kitchen")} <ArrowRight size={16} /></button></div>
    </section>
  </div>;
}

function MenuPage() {
  const { branchId, reloadKey } = useAppContext();
  const { user } = useAuth();
  const canManage = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [offers, setOffers] = useState<{ id: string; name: string; menuItem: string; discountPercent: number; startsAt: string; endsAt: string; isActive: boolean }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showCategory, setShowCategory] = useState(false);
  const [showOffer, setShowOffer] = useState(false);
  const refresh = useCallback(() => {
    setLoading(true);
    return Promise.all([api.get('/restaurant/menu'), api.get('/restaurant/categories'), api.get('/restaurant/offers')])
      .then(([menu, category, offer]) => { setItems(menu.data); setCategories(category.data); setOffers(offer.data); setError(''); })
      .catch((err) => setError(apiError(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (branchId) void refresh(); else setLoading(false); }, [branchId, reloadKey, refresh]);
  const toggle = async (item: MenuItem) => {
    try { await api.patch(`/restaurant/menu/${item.id}/availability`, { isAvailable: !item.isAvailable }); await refresh(); }
    catch (err) { setError(apiError(err)); }
  };
  const grouped = categories.map((category) => ({ ...category, items: items.filter((item) => item.categoryId === category.id) }));
  return <>
    <PageHeader eyebrow="MADE WITH CARE" title="Your menu" description="The good stuff, exactly how you want to serve it."
      action={canManage && <><button className="btn btn-outline-forest" disabled={!items.length} onClick={() => setShowOffer(true)}><Sparkles size={15} /> {translateStatic(" Add offer")}</button><button className="btn btn-outline-forest" onClick={() => setShowCategory(true)}><Plus size={16} /> {translateStatic(" Add category")}</button><button className="btn btn-forest" onClick={() => setShowForm(true)}><Plus size={17} /> {translateStatic(" Add dish")}</button></>} />
    {error && <ErrorBanner message={error} />}
    {offers.length > 0 && <section className="offer-strip"><div className="offer-strip-heading"><span className="eyebrow">{translateStatic("A LITTLE SOMETHING SPECIAL")}</span><strong>{translateStatic("Current & upcoming offers")}</strong></div>{offers.map((offer) => <div className={`offer-chip ${!offer.isActive ? 'offer-inactive' : ''}`} key={offer.id}><span className="offer-discount">{Number(offer.discountPercent)}{translateStatic("% off")}</span><span><strong>{offer.name}</strong><small>{offer.menuItem} {translateStatic(" · until ")}{new Date(offer.endsAt).toLocaleDateString()}</small></span>{canManage && <button className="offer-toggle" onClick={async () => { try { await api.patch(`/restaurant/offers/${offer.id}/active`, { isActive: !offer.isActive }); await refresh(); } catch (err) { setError(apiError(err)); } }}>{offer.isActive ? translateStatic("Pause") : translateStatic("Resume")}</button>}</div>)}</section>}
    {loading ? <LoadingState label="Loading menu…" /> : !categories.length ? <EmptyState title="Start with a little structure." text={canManage ? 'Add a category like Mains or Drinks, then fill it with your signature dishes.' : 'The menu is waiting for your restaurant manager to add its first category.'} icon={<UtensilsCrossed />} action={canManage && <button className="btn btn-forest" onClick={() => setShowCategory(true)}><Plus size={16} /> {translateStatic(" Add your first category")}</button>} /> :
      <div className="menu-sections">{grouped.map((category) => <section className="surface-card menu-section" key={category.id}>
        <div className="menu-section-heading"><div><span className="eyebrow">{translateStatic("A LITTLE SOMETHING FOR EVERYONE")}</span><h2>{category.name}</h2></div><span className="item-count">{category.items.length} {translateStatic(" dishes")}</span></div>
        {!category.items.length ? <p className="empty-category">{translateStatic("No dishes here yet. Add the first one when you’re ready.")}</p> : <div className="menu-grid">{category.items.map((item) => <article className={`dish-card ${!item.isAvailable ? 'dish-unavailable' : ''}`} key={item.id}>
          <div className="dish-art">{item.imageUrl ? <img src={item.imageUrl} alt={translateStatic("")} /> : <span><UtensilsCrossed size={22} /></span>}{canManage && <button onClick={() => toggle(item)} className={`availability ${item.isAvailable ? 'available' : ''}`} title={item.isAvailable ? translateStatic("Mark unavailable") : translateStatic("Mark available")}><i /></button>}</div>
          <div className="dish-info"><div><h3>{item.name}</h3><span>{item.description || category.name}</span></div><strong>{Number(item.originalPrice) > Number(item.price) && <del>{formatCurrency(Number(item.originalPrice))}</del>}{formatCurrency(Number(item.price))}</strong></div>
        </article>)}</div>}
      </section>)}</div>}
    {showForm && <DishForm categories={categories} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); void refresh(); }} />}
    {showCategory && <CategoryForm onClose={() => setShowCategory(false)} onSaved={() => { setShowCategory(false); void refresh(); }} />}
    {showOffer && <OfferForm menu={items} onClose={() => setShowOffer(false)} onSaved={() => { setShowOffer(false); void refresh(); }} />}
  </>;
}

function OfferForm({ menu, onClose, onSaved }: { menu: MenuItem[]; onClose: () => void; onSaved: () => void }) {
  const schema = z.object({
    menuItemId: z.string().guid(),
    name: z.string().trim().min(1).max(120),
    discountPercent: z.coerce.number().gt(0).max(100),
    startsAt: z.string().min(1),
    endsAt: z.string().min(1),
  });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      menuItemId: menu[0]?.id,
      startsAt: new Date().toISOString().slice(0, 16),
      endsAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    },
  });
  const [error, setError] = useState('');
  const submit = handleSubmit(async (values) => {
    try {
      await api.post('/restaurant/offers', {
        ...values,
        startsAt: new Date(values.startsAt).toISOString(),
        endsAt: new Date(values.endsAt).toISOString(),
      });
      onSaved();
    } catch (err) { setError(apiError(err)); }
  });
  return <FormModal title="Create a menu offer" onClose={onClose} onSubmit={submit} busy={isSubmitting} error={error} canSubmit={menu.length > 0}>
    {!menu.length ? <p className="settings-note">{translateStatic("Add a dish to your menu before creating an offer.")}</p> : <>
      <label className="form-label">{translateStatic("Dish")}<select className="form-select" {...register('menuItemId')}>{menu.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <FormField label="Offer name" error={errors.name?.message}><input className="form-control" placeholder={translateStatic("Lunch special")} {...register('name')} /></FormField>
      <FormField label="Discount (%)" error={errors.discountPercent?.message}><input className="form-control" type="number" min="0.01" max="100" step="0.01" {...register('discountPercent')} /></FormField>
      <div className="offer-dates"><FormField label="Starts"><input className="form-control" type="datetime-local" {...register('startsAt')} /></FormField><FormField label="Ends"><input className="form-control" type="datetime-local" {...register('endsAt')} /></FormField></div>
    </>}
  </FormModal>;
}

function DishForm({ categories, onClose, onSaved }: { categories: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const schema = z.object({ categoryId: z.string().guid(), name: z.string().trim().min(1), description: z.string().max(500).optional(), price: z.coerce.number().min(0) });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { categoryId: categories[0]?.id } });
  const [error, setError] = useState('');
  const [image, setImage] = useState<File>();
  const submit = handleSubmit(async (values) => {
    try {
      let imageUrl: string | undefined;
      if (image) {
        const formData = new FormData();
        formData.append('image', image);
        const uploaded = await api.post('/restaurant/uploads/images', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
        imageUrl = uploaded.data.url;
      }
      await api.post('/restaurant/menu', { ...values, imageUrl });
      onSaved();
    }
    catch (err) { setError(apiError(err)); }
  });
  return <FormModal title="Add a dish" onClose={onClose} onSubmit={submit} busy={isSubmitting} error={error}>
    <label className="form-label">{translateStatic("Category")}<select className="form-select" {...register('categoryId')}>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
    <FormField label="Dish name" error={errors.name?.message}><input className="form-control" placeholder={translateStatic("Roasted tomato tart")} {...register('name')} /></FormField>
    <FormField label="A little description" error={errors.description?.message}><textarea className="form-control" rows={2} placeholder={translateStatic("What makes it special?")} {...register('description')} /></FormField>
    <FormField label="Price" error={errors.price?.message}><input className="form-control" type="number" step="0.01" min="0" placeholder={translateStatic("18.00")} {...register('price')} /></FormField>
    <FormField label="Dish photo (JPEG, PNG, or WebP; up to 5 MB)"><input className="form-control" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0])} /></FormField>
  </FormModal>;
}

function CategoryForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const schema = z.object({ name: z.string().trim().min(1).max(100) });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const [error, setError] = useState('');
  const submit = handleSubmit(async (values) => { try { await api.post('/restaurant/categories', values); onSaved(); } catch (err) { setError(apiError(err)); } });
  return <FormModal title="Add a category" onClose={onClose} onSubmit={submit} busy={isSubmitting} error={error}>
    <FormField label="Category name" error={errors.name?.message}><input className="form-control" placeholder={translateStatic("Seasonal favourites")} {...register('name')} /></FormField>
  </FormModal>;
}

function FormModal({ title, children, onClose, onSubmit, busy, error, canSubmit = true }: { title: string; children: React.ReactNode; onClose: () => void; onSubmit: () => void; busy: boolean; error: string; canSubmit?: boolean }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="form-modal" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <div className="modal-header"><div><span className="eyebrow">{translateStatic("A LITTLE SOMETHING NEW")}</span><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={translateStatic("Close")}><X /></button></div>
    <div className="form-modal-body">{children}{error && <ErrorBanner message={error} />}</div>
    <div className="form-modal-actions"><button type="button" className="btn btn-soft" onClick={onClose}>{translateStatic("Cancel")}</button><button className="btn btn-forest" disabled={busy || !canSubmit}>{busy ? translateStatic("Saving…") : translateStatic("Save")} <ArrowRight size={15} /></button></div>
  </form></div>;
}

function FormField({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  const { translate } = useLocalization();
  return <div className="field-group"><label className="form-label">{translate(label)}</label>{children}{error && <div className="field-error">{translate(error)}</div>}</div>;
}

function TablesPage() {
  const { branchId, reloadKey } = useAppContext();
  const { user } = useAuth();
  const canManage = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const [tables, setTables] = useState<{ id: string; tableNumber: string; capacity: number; status: string }[]>([]);
  const [error, setError] = useState('');
  const [tableNumber, setTableNumber] = useState('');
  const [capacity, setCapacity] = useState('2');
  const [qr, setQr] = useState<{ tableNumber: string; dataUrl: string }>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    setLoading(true);
    return api.get('/restaurant/tables').then(({ data }) => { setTables(data); setError(''); }).catch((err) => setError(apiError(err))).finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (branchId) void refresh(); else setLoading(false); }, [branchId, reloadKey, refresh]);
  const addTable = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true);
    try { await api.post('/restaurant/tables', { tableNumber, capacity: Number(capacity) }); setTableNumber(''); await refresh(); }
    catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };
  const showQr = async (id: string) => {
    try { const { data } = await api.get(`/restaurant/tables/${id}/qr`); setQr(data); }
    catch (err) { setError(apiError(err)); }
  };
  return <>
    <PageHeader eyebrow="MAKE YOURSELF AT HOME" title="Tables & floor" description="A little room for everyone." />
    {error && <ErrorBanner message={error} />}
    <section className="surface-card table-toolbar"><div><span className="eyebrow">{translateStatic("YOUR FLOOR PLAN")}</span><h2>{tables.length} {tables.length === 1 ? translateStatic("table") : translateStatic("tables")}</h2></div>
      {canManage && <form className="inline-form" onSubmit={addTable}><input className="form-control" placeholder={translateStatic("Table name or number")} value={tableNumber} onChange={(event) => setTableNumber(event.target.value)} required maxLength={20} /><input className="form-control capacity-input" type="number" min="1" max="100" value={capacity} onChange={(event) => setCapacity(event.target.value)} aria-label={translateStatic("Seats")} /><button className="btn btn-forest" disabled={busy}><Plus size={16} /> {translateStatic(" Add table")}</button></form>}
    </section>
    {loading ? <LoadingState label="Loading tables…" /> : tables.length ? <div className="table-grid">{tables.map((table, index) => <article className={`table-card table-card-${table.status.toLowerCase()}`} key={table.id}>
      <div className={`table-illustration table-tone-${index % 4}`} aria-hidden="true">
        <span className="table-chair chair-top" /><span className="table-chair chair-right" />
        <span className="table-chair chair-bottom" /><span className="table-chair chair-left" />
        <span className="table-surface"><Table2 size={22} /></span>
      </div>
      <div className="table-card-info">
        <div className="table-card-heading"><strong>{translateStatic("Table ")}{table.tableNumber}</strong><span className={`status-pill status-${table.status.toLowerCase()}`}>{translateStatic(table.status)}</span></div>
        <span className="table-capacity"><UsersRound size={14} />{table.capacity} {translateStatic(" seats")}</span>
        <button className="table-qr-link" aria-label={`Show QR code for table ${table.tableNumber}`} onClick={() => showQr(table.id)}><QrCode size={14} />{translateStatic("View QR menu")}</button>
      </div>
    </article>)}</div>
      : <EmptyState title="Your floor, your way." text="Add your tables and we’ll help keep the room flowing." icon={<Table2 />} />}
    {qr && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setQr(undefined); }}><section className="qr-modal"><button className="icon-button qr-close" onClick={() => setQr(undefined)} aria-label={translateStatic("Close")}><X /></button><span className="eyebrow">{translateStatic("A LITTLE TABLE MAGIC")}</span><h2>{translateStatic("Table ")}{qr.tableNumber}</h2><p>{translateStatic("Guests can scan this to open the digital menu.")}</p><img src={qr.dataUrl} alt={`QR code for table ${qr.tableNumber}`} /><a className="btn btn-forest" href={qr.dataUrl} download={`table-${qr.tableNumber}-qr.png`}>{translateStatic("Download QR code ")}<ArrowRight size={15} /></a></section></div>}
  </>;
}

function InventoryPage() {
  const { branchId, reloadKey } = useAppContext();
  const { user } = useAuth();
  const canManage = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const [items, setItems] = useState<{ id: string; name: string; unit: string; quantity: number; reorderLevel: number }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState('');
  const [adjustments, setAdjustments] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ name: '', unit: '', quantity: '0', reorderLevel: '0' });
  const refresh = useCallback(() => {
    setLoading(true);
    return api.get('/restaurant/inventory').then(({ data }) => {
      setItems(data);
      setAdjustments(Object.fromEntries(data.map((item: { id: string; quantity: number }) => [item.id, String(item.quantity)])));
      setError('');
    }).catch((err) => setError(apiError(err))).finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (branchId) void refresh(); else setLoading(false); }, [branchId, reloadKey, refresh]);
  const add = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      await api.post('/restaurant/inventory', { ...form, quantity: Number(form.quantity), reorderLevel: Number(form.reorderLevel) });
      setForm({ name: '', unit: '', quantity: '0', reorderLevel: '0' }); await refresh();
    } catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };
  const updateStock = async (id: string) => {
    setUpdating(id);
    try { await api.patch(`/restaurant/inventory/${id}`, { quantity: Number(adjustments[id]) }); await refresh(); }
    catch (err) { setError(apiError(err)); }
    finally { setUpdating(''); }
  };
  return <>
    <PageHeader eyebrow="BEHIND THE SCENES" title="Inventory" description="Keep an eye on the ingredients that make it all happen." />
    {error && <ErrorBanner message={error} />}
    <section className="surface-card inventory-card">{canManage && <form className="inventory-form" onSubmit={add}>
      <FormField label="Ingredient"><input className="form-control" placeholder={translateStatic("e.g. Oat milk")} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></FormField>
      <FormField label="Unit"><input className="form-control" placeholder={translateStatic("litres, kg…")} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} required /></FormField>
      <FormField label="On hand"><input className="form-control" type="number" min="0" step="0.01" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} required /></FormField>
      <FormField label="Low stock at"><input className="form-control" type="number" min="0" step="0.01" value={form.reorderLevel} onChange={(event) => setForm({ ...form, reorderLevel: event.target.value })} required /></FormField>
      <button className="btn btn-forest" disabled={busy}><Plus size={16} /> {translateStatic(" Add stock")}</button>
    </form>}
    {loading ? <LoadingState label="Loading inventory…" /> : !items.length ? <div className="inventory-empty"><Package size={22} /><span>{translateStatic("Your inventory list is ready when you are.")}</span></div> : <div className="table-responsive"><table className="table inventory-table"><thead><tr><th>{translateStatic("Ingredient")}</th><th>{translateStatic("On hand")}</th><th>{translateStatic("Reorder point")}</th><th>{translateStatic("Stock status")}</th>{canManage && <th>{translateStatic("Adjust stock")}</th>}</tr></thead><tbody>{items.map((item) => {
      const low = Number(item.quantity) <= Number(item.reorderLevel);
      return <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.quantity} {item.unit}</td><td>{item.reorderLevel} {item.unit}</td><td><span className={`stock-pill ${low ? 'stock-low' : 'stock-ok'}`}><i />{low ? translateStatic("Running low") : translateStatic("In good shape")}</span></td>{canManage && <td><div className="stock-adjust"><input className="form-control" type="number" min="0" step="0.01" value={adjustments[item.id] ?? item.quantity} onChange={(event) => setAdjustments({ ...adjustments, [item.id]: event.target.value })} aria-label={`Set ${item.name} quantity`} /><button className="btn btn-soft" disabled={updating === item.id} onClick={() => updateStock(item.id)}>{updating === item.id ? translateStatic("Saving…") : translateStatic("Save")}</button></div></td>}</tr>;
    })}</tbody></table></div>}</section>
  </>;
}

function SettingsPage() {
  const { user, branches, refreshProfile } = useAuth();
  const { translate } = useLocalization();
  const { reloadBranches, branchId, applyWorkspaceTheme } = useAppContext();
  const canManageRestaurant = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const canEditLocalization = Boolean(user?.roles.some((role) => ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'].includes(role)));
  const [restaurantSettings, setRestaurantSettings] = useState({
    ...defaultStoreThemeSettings, taxRate: '0', serviceChargeRate: '0', receiptFooter: '',
  });
  const [settingsFeedback, setSettingsFeedback] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try { await api.post('/auth/change-password', { currentPassword, newPassword }); setSuccess('Password updated. Please sign in again on your other devices.'); setCurrentPassword(''); setNewPassword(''); }
    catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchFeedback, setBranchFeedback] = useState('');
  const [staffForm, setStaffForm] = useState({ email: '', fullName: '', role: 'Waiter' });
  useEffect(() => {
    if (!branchId || !canManageRestaurant) { setSettingsLoading(false); return; }
    setSettingsLoading(true);
    api.get('/restaurant/settings')
      .then(({ data }) => setRestaurantSettings({
        taxRate: String(data.taxRate), serviceChargeRate: String(data.serviceChargeRate),
        receiptFooter: data.receiptFooter ?? '', themeName: data.themeName ?? 'Thyme',
        themePrimary: data.themePrimary ?? defaultStoreThemeSettings.themePrimary,
        themeAccent: data.themeAccent ?? defaultStoreThemeSettings.themeAccent,
        themeBackground: data.themeBackground ?? defaultStoreThemeSettings.themeBackground,
      }))
      .catch((err) => setSettingsFeedback(apiError(err)))
      .finally(() => setSettingsLoading(false));
  }, [branchId, canManageRestaurant]);
  const saveRestaurantSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setSettingsBusy(true); setSettingsFeedback('');
    try {
      const { data } = await api.patch('/restaurant/settings', {
        taxRate: Number(restaurantSettings.taxRate),
        serviceChargeRate: Number(restaurantSettings.serviceChargeRate),
        receiptFooter: restaurantSettings.receiptFooter,
        themeName: restaurantSettings.themeName,
        themePrimary: restaurantSettings.themePrimary,
        themeAccent: restaurantSettings.themeAccent,
        themeBackground: restaurantSettings.themeBackground,
      });
      setRestaurantSettings({
        taxRate: String(data.taxRate), serviceChargeRate: String(data.serviceChargeRate),
        receiptFooter: data.receiptFooter ?? '', themeName: data.themeName ?? 'Thyme',
        themePrimary: data.themePrimary ?? defaultStoreThemeSettings.themePrimary,
        themeAccent: data.themeAccent ?? defaultStoreThemeSettings.themeAccent,
        themeBackground: data.themeBackground ?? defaultStoreThemeSettings.themeBackground,
      });
      applyWorkspaceTheme({
        themeName: data.themeName ?? defaultStoreThemeSettings.themeName,
        themePrimary: data.themePrimary ?? defaultStoreThemeSettings.themePrimary,
        themeAccent: data.themeAccent ?? defaultStoreThemeSettings.themeAccent,
        themeBackground: data.themeBackground ?? defaultStoreThemeSettings.themeBackground,
      });
      setSettingsFeedback(translate('Restaurant settings saved.'));
    } catch (err) { setSettingsFeedback(apiError(err)); }
    finally { setSettingsBusy(false); }
  };
  const addBranch = async (event: React.FormEvent) => {
    event.preventDefault();
    try { await api.post('/branches', { name: branchName }); setBranchName(''); setBranchFeedback('Your new branch is ready.'); setShowBranchForm(false); await refreshProfile(); reloadBranches(); }
    catch (err) { setBranchFeedback(apiError(err)); }
  };
  const inviteStaff = async (event: React.FormEvent) => {
    event.preventDefault(); setBranchFeedback('');
    try {
      const { data } = await api.post(`/branches/${branchId}/staff`, staffForm);
      setBranchFeedback(data.setupEmailSent === false ? 'The account was created, but the setup email could not be delivered. Check SMTP and use password reset.' : 'Your team member has been invited.');
      setStaffForm({ email: '', fullName: '', role: 'Waiter' });
    } catch (err) { setBranchFeedback(apiError(err)); }
  };
  return <>
    <PageHeader eyebrow="YOUR LITTLE CORNER" title="Settings" description="Make your workspace feel like yours." />
    <section className="settings-grid">
      <article className="surface-card settings-card"><span className="eyebrow">{translate('YOUR PROFILE')}</span><h2>{translate('Personal details')}</h2><div className="profile-detail"><span className="profile-avatar large">{user?.fullName.slice(0, 1).toUpperCase()}</span><div><strong>{user?.fullName}</strong><span>{user?.email}</span><small>{user?.roles.join(', ')}</small></div></div></article>
      <article className="surface-card settings-card"><span className="eyebrow">{translate('A SAFER LITTLE SPACE')}</span><h2>{translate('Change password')}</h2><form onSubmit={changePassword} className="password-form"><FormField label="Current password"><input className="form-control" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></FormField><FormField label="New password"><input className="form-control" type="password" autoComplete="new-password" minLength={12} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></FormField>{error && <div className="field-error">{error}</div>}{success && <div className="success-text">{translate(success)}</div>}<button className="btn btn-forest" disabled={busy}>{busy ? translate('Updating…') : translate('Update password')}</button></form></article>
      {canManageRestaurant && <article className="surface-card settings-card branch-settings"><span className="eyebrow">{translate('A FEW LITTLE DETAILS')}</span><h2>{translate('Taxes & receipts')}</h2>{settingsLoading ? <LoadingState label="Loading settings…" /> : <form className="restaurant-settings-form" onSubmit={saveRestaurantSettings}><FormField label="Tax rate (%)"><input className="form-control" type="number" min="0" max="100" step="0.01" value={restaurantSettings.taxRate} onChange={(event) => setRestaurantSettings({ ...restaurantSettings, taxRate: event.target.value })} /></FormField><FormField label="Service charge (%)"><input className="form-control" type="number" min="0" max="100" step="0.01" value={restaurantSettings.serviceChargeRate} onChange={(event) => setRestaurantSettings({ ...restaurantSettings, serviceChargeRate: event.target.value })} /></FormField><FormField label="Receipt footer"><input className="form-control" maxLength={500} value={restaurantSettings.receiptFooter} onChange={(event) => setRestaurantSettings({ ...restaurantSettings, receiptFooter: event.target.value })} placeholder={translateStatic("Thanks for joining us.")} /></FormField><button className="btn btn-forest" disabled={settingsBusy}>{settingsBusy ? translate('Saving…') : translate('Save settings')}</button>{settingsFeedback && <span className="success-text">{settingsFeedback}</span>}</form>}</article>}
      {canManageRestaurant && <article className="surface-card settings-card branch-settings theme-settings-card"><span className="eyebrow">{translate('MAKE IT YOURS')}</span><h2>{translate('Storefront theme')}</h2>{settingsLoading ? <LoadingState label="Loading settings…" /> : <form className="restaurant-settings-form" onSubmit={saveRestaurantSettings}><p className="settings-note">{translate('Choose a style for this store’s public ordering page.')}</p><ThemePicker value={restaurantSettings} onChange={(theme) => setRestaurantSettings((current) => ({ ...current, ...theme }))} /><button className="btn btn-forest" disabled={settingsBusy}>{settingsBusy ? translate('Saving…') : translate('Save theme')}</button>{settingsFeedback && <span className="success-text">{settingsFeedback}</span>}</form>}</article>}
      {user?.roles.includes('RestaurantOwner') && <article className="surface-card settings-card branch-settings"><span className="eyebrow">{translateStatic("GROWING TOGETHER")}</span><h2>{translateStatic("Your locations")}</h2>{branches.map((branch) => <div className="branch-row" key={branch.id}><span className="branch-avatar"><UtensilsCrossed size={15} /></span><span>{branch.name}</span><span className="status-pill status-active">{translateStatic("Active")}</span></div>)}{branchFeedback && <div className="success-text">{branchFeedback}</div>}{showBranchForm ? <form className="inline-form branch-create" onSubmit={addBranch}><input className="form-control" value={branchName} onChange={(event) => setBranchName(event.target.value)} placeholder={translateStatic("New location name")} required minLength={2} /><button className="btn btn-forest">{translateStatic("Create location")}</button><button type="button" className="btn btn-soft" onClick={() => setShowBranchForm(false)}>{translateStatic("Cancel")}</button></form> : <button className="btn btn-outline-forest mt-3" onClick={() => setShowBranchForm(true)}><Plus size={16} /> {translateStatic(" Add a location")}</button>}</article>}
      {user?.roles.some((role) => ['RestaurantOwner', 'RestaurantAdmin'].includes(role)) && <article className="surface-card settings-card branch-settings"><span className="eyebrow">{translateStatic("A GOOD TEAM MAKES ALL THE DIFFERENCE")}</span><h2>{translateStatic("Invite your team")}</h2><p className="settings-note">{translateStatic("Invitations are sent to the selected location.")}</p><form className="staff-invite-form" onSubmit={inviteStaff}><FormField label="Full name"><input className="form-control" value={staffForm.fullName} onChange={(event) => setStaffForm({ ...staffForm, fullName: event.target.value })} required minLength={2} maxLength={160} /></FormField><FormField label="Email"><input className="form-control" type="email" value={staffForm.email} onChange={(event) => setStaffForm({ ...staffForm, email: event.target.value })} required /></FormField><FormField label="Role"><select className="form-select" value={staffForm.role} onChange={(event) => setStaffForm({ ...staffForm, role: event.target.value })}><option value="Waiter">{translateStatic("Waiter")}</option><option value="Cook">{translateStatic("Cook")}</option></select></FormField><button className="btn btn-forest"><Plus size={15} /> {translateStatic(" Send invitation")}</button></form></article>}
      {canEditLocalization && branchId && <LocalizationEditor branchId={branchId} />}
    </section>
  </>;
}

function timeAgo(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
