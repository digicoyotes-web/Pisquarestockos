import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  Home,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Package,
  RotateCcw,
  Search,
  ShieldCheck,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type { NavSection, ReplenishmentOrder, WorkspaceState, WorkspaceUser } from './domain/types';
import { createSeedWorkspace } from './domain/seedData';
import { filterStateForUser } from './domain/inventoryEngine';
import { getPermissions, ROLE_PERMISSION_MATRIX } from './domain/permissions';
import {
  evaluatePasswordStatus,
  type AuthAccountSummary,
} from './domain/authPolicy';
import {
  isValidWorkspaceState,
  loadLocalWorkspace,
  saveLocalWorkspace,
} from './services/workspaceSync';
import {
  ApiAuthError,
  fetchAuthStatus,
  fetchServerWorkspace,
  logoutSession,
  saveServerWorkspace,
  type AuthSessionResponse,
  type AuthStatusResponse,
} from './services/authClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/AuthPortal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { NewOrderModal } from './components/NewOrderModal';
import { PrintableDocumentModal, type PrintableDocType } from './components/PrintableDocumentModal';
import { DashboardView } from './views/DashboardView';
import { OrdersView } from './views/OrdersView';
import { FulfillmentView } from './views/FulfillmentView';
import { ReceiptsView } from './views/ReceiptsView';
import { InventoryLedgerView } from './views/InventoryLedgerView';
import { ReturnsView } from './views/ReturnsView';
import { ReportsView } from './views/ReportsView';
import { CatalogueView } from './views/CatalogueView';
import { BranchesView } from './views/BranchesView';
import { UsersRolesView } from './views/UsersRolesView';
import { AuditView } from './views/AuditView';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface ToastMessage {
  text: string;
  tone: 'success' | 'info' | 'warning';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'branches', label: 'Branches', icon: Building2 },
  { id: 'orders', label: 'Branch Orders', icon: FileSpreadsheet },
  { id: 'fulfillment', label: 'Shipments', icon: Truck },
  { id: 'receipts', label: 'Goods Receipt', icon: ClipboardCheck },
  { id: 'returns', label: 'Returns', icon: RotateCcw },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'catalogue', label: 'Products', icon: Package },
  { id: 'users', label: 'Team & Roles', icon: Users },
  { id: 'audit', label: 'Audit Trail', icon: ShieldCheck },
];

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function getFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function IsometricCubeBrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M16 3L27.5 9.5L16 16L4.5 9.5L16 3Z" fill="#7C7BFF" />
      <path d="M4.5 9.5L16 16V29L4.5 22.5V9.5Z" fill="#5B5CE6" />
      <path d="M27.5 9.5L16 16V29L27.5 22.5V9.5Z" fill="#A5A6FF" />
      <path d="M16 16L16 29" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
      <path d="M4.5 9.5L16 16L27.5 9.5" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1" />
      <path d="M21.5 16.5L21.5 25.5" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.2" />
    </svg>
  );
}

function StockOSWorkspace() {
  // Auth state held strictly in React memory (never localStorage/sessionStorage)
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    ownerConfigured: true,
    envOwnerManaged: true,
    userCount: 0,
    userPasswordMaxAgeHours: 24,
  });
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authAccount, setAuthAccount] = useState<AuthAccountSummary | null>(null);
  const [pendingRotation, setPendingRotation] = useState<{
    token: string;
    user: AuthAccountSummary;
    reason?: 'expired' | 'forced';
  } | null>(null);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());

  const [fullState, setFullState] = useState<WorkspaceState>(
    () => loadLocalWorkspace() ?? createSeedWorkspace(),
  );
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [printTarget, setPrintTarget] = useState<{
    order: ReplenishmentOrder;
    docType: PrintableDocType;
  } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        ownerConfigured: false,
        envOwnerManaged: false,
        userCount: 0,
        userPasswordMaxAgeHours: 24,
      });
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // Re-check auth status when returning from Settings -> Secrets so Setup auto-switches to Sign In
  useEffect(() => {
    if (authToken) return;
    const onFocus = () => {
      void refreshStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authToken, refreshStatus]);

  useEffect(() => {
    saveLocalWorkspace(fullState);
  }, [fullState]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Live 60-second clock to enforce User 24-hour password expiry even during active sessions
  useEffect(() => {
    const interval = window.setInterval(() => {
      setClockTick(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!authAccount || !authToken || authAccount.accountType === 'OWNER') return;
    const status = evaluatePasswordStatus(authAccount, clockTick);
    if (status.mustChange) {
      setPendingRotation({
        token: authToken,
        user: authAccount,
        reason: status.expired ? 'expired' : 'forced',
      });
    }
  }, [authAccount, authToken, clockTick]);

  // Wire Cmd+K / Ctrl+K shortcut to focus workspace search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const showToast = (text: string, tone: ToastMessage['tone'] = 'success') => {
    setToast({ text, tone });
  };

  const handleAuthenticated = async (session: AuthSessionResponse) => {
    setAuthToken(session.token);
    setAuthAccount(session.user);
    setClockTick(Date.now());

    if (session.requiresPasswordChange || session.scope === 'password_change') {
      setPendingRotation({
        token: session.token,
        user: session.user,
        reason: session.reason ?? 'expired',
      });
      return;
    }

    setPendingRotation(null);
    setActiveNav('dashboard');
    void refreshStatus();

    // Load server-persisted workspace state if present
    try {
      const { workspace } = await fetchServerWorkspace(session.token);
      if (isValidWorkspaceState(workspace)) {
        setFullState(workspace);
      }
    } catch {
      // Fall back cleanly to local workspace state
    }

    showToast(
      session.user.accountType === 'OWNER'
        ? `Signed in as Owner (${session.user.username}).`
        : `Signed in as ${session.user.name} · Password valid for 24 hours.`,
      'success',
    );
  };

  const handleSignOut = async () => {
    const tok = authToken || pendingRotation?.token || null;
    try {
      await logoutSession(tok);
    } catch {
      // Ignore network errors on logout
    }
    setAuthToken(null);
    setAuthAccount(null);
    setPendingRotation(null);
    setAccountMenuOpen(false);
    setChangePwOpen(false);
    setToast(null);
    void refreshStatus();
  };

  // Map logged-in auth account into WorkspaceUser permissions & branch scope
  const currentUser: WorkspaceUser = useMemo(() => {
    if (!authAccount) {
      return (
        fullState.users[0] ?? {
          id: 'owner-fallback',
          name: 'Workspace Owner',
          email: 'owner@pisquare-ops.in',
          role: 'SUPER_ADMIN',
          branchId: 'ALL',
          active: true,
        }
      );
    }
    return {
      id: authAccount.id,
      name: authAccount.name,
      email: authAccount.email,
      role: authAccount.role,
      branchId: authAccount.branchId,
      active: authAccount.active,
    };
  }, [authAccount, fullState.users]);

  const perms = getPermissions(currentUser.role);
  const scopedState = useMemo(
    () => filterStateForUser(fullState, currentUser),
    [fullState, currentUser],
  );

  useEffect(() => {
    if (!perms.visibleNav.includes(activeNav)) {
      setActiveNav('dashboard');
    }
  }, [perms.visibleNav, activeNav]);

  const handleUpdateState = (next: WorkspaceState, message: string) => {
    setFullState(next);
    showToast(message, 'success');
    if (authToken && !pendingRotation) {
      void saveServerWorkspace(authToken, next).catch((err) => {
        if (err instanceof ApiAuthError && err.code === 'PASSWORD_EXPIRED' && authAccount) {
          setPendingRotation({
            token: authToken,
            user: authAccount,
            reason: 'expired',
          });
        }
      });
    }
  };

  // Loading auth status before rendering portal
  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#F5F6FA] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span>Loading StockOS...</span>
        </div>
      </div>
    );
  }

  // Gate behind Owner/User login or mandatory 1-day password change
  if (!authToken || !authAccount || pendingRotation) {
    return (
      <AuthPortal
        authStatus={authStatus}
        pendingRotation={pendingRotation}
        onAuthenticated={(sess) => void handleAuthenticated(sess)}
        onCancelRotation={() => void handleSignOut()}
      />
    );
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => perms.visibleNav.includes(item.id));
  const unreadNotifs = scopedState.notifications.filter((n) => !n.read);
  const currentNavMeta = NAV_ITEMS.find((i) => i.id === activeNav);
  const passwordStatus = evaluatePasswordStatus(authAccount, clockTick);
  const isOwnerAccount = authAccount.accountType === 'OWNER';

  const markAllNotificationsRead = () => {
    setFullState({
      ...fullState,
      notifications: fullState.notifications.map((n) => ({ ...n, read: true })),
    });
  };

  const renderSidebarContent = (collapsed = false) => (
    <div className="flex flex-col h-full bg-[#FAFAFD] border-r border-[#ECEEF4] text-slate-700 select-none">
      {/* Brand Header */}
      <div
        className={`h-[72px] flex items-center shrink-0 ${
          collapsed ? 'justify-center px-3' : 'justify-between px-5'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <IsometricCubeBrandMark />
          {!collapsed && (
            <span className="font-display font-bold text-[17px] tracking-tight text-slate-900 whitespace-nowrap">
              StockOS
            </span>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {collapsed && (
        <div className="px-3 pb-2 flex justify-center">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-white rounded-xl transition-colors"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clean Light Navigation */}
      <nav
        className={`flex-1 overflow-y-auto py-2 space-y-1 ${collapsed ? 'px-2.5' : 'px-3.5'}`}
        aria-label="Primary Workspace Navigation"
      >
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={collapsed ? item.label : undefined}
              onClick={() => {
                setActiveNav(item.id);
                setMobileMenuOpen(false);
                setAccountMenuOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center px-0 py-2.5' : 'gap-3 px-3.5 py-2.5'
              } text-[13.5px] rounded-xl transition-all whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-900 font-semibold border border-[#E7E9F2] shadow-[0_2px_8px_rgba(15,23,42,0.04)]'
                  : 'text-slate-500 font-medium border border-transparent hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  active ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Bottom Authenticated Account Card */}
      <div className={`p-3.5 shrink-0 relative ${collapsed ? 'px-2.5' : ''}`}>
        {accountMenuOpen && (
          <div className="absolute bottom-[78px] left-3.5 right-3.5 min-w-[224px] bg-white border border-[#E6E8F0] rounded-2xl shadow-[0_16px_40px_-12px_rgba(15,23,42,0.16)] p-2 z-50 space-y-1.5">
            <div className="px-2.5 py-2 border-b border-[#F0F1F6]">
              <p className="text-xs font-semibold text-slate-900 truncate">{authAccount.name}</p>
              <p className="text-[11px] font-mono text-slate-400 truncate">
                @{authAccount.username}
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                {isOwnerAccount ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>Permanent Owner Login</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{passwordStatus.label}</span>
                  </>
                )}
              </div>
            </div>

            {!isOwnerAccount && (
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setChangePwOpen(true);
                }}
                className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2"
              >
                <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                Change Password
              </button>
            )}

            {isOwnerAccount && (
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setActiveNav('users');
                }}
                className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2"
              >
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                Manage User Logins
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setAccountMenuOpen((o) => !o)}
          aria-expanded={accountMenuOpen}
          aria-label="Account menu"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center p-2' : 'justify-between gap-2.5 px-3 py-2.5'
          } bg-white border border-[#E7E9F2] rounded-xl shadow-[0_2px_6px_rgba(15,23,42,0.03)] hover:border-indigo-200 transition-colors text-left`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-display font-bold text-xs flex items-center justify-center shrink-0">
              {getInitials(authAccount.name)}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-slate-900 truncate leading-tight">
                  {authAccount.name}
                </p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {isOwnerAccount ? 'Owner · Permanent' : ROLE_PERMISSION_MATRIX[authAccount.role].shortLabel}
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <ChevronDown
              className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                accountMenuOpen ? 'rotate-180' : ''
              }`}
            />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F6FA] text-slate-900">
      {/* Desktop Light Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 no-print ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[85vw] h-full z-10">{renderSidebarContent(false)}</div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Airy Canvas-Integrated Header */}
        <header className="sticky top-0 z-30 h-[72px] bg-[#F5F6FA]/92 backdrop-blur-md px-5 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 bg-white border border-[#E7E9F2] rounded-xl transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
            {activeNav === 'dashboard' ? (
              <h1 className="font-display font-semibold text-lg sm:text-[21px] tracking-tight text-slate-900 truncate">
                <span className="sm:hidden">Hey {getFirstName(authAccount.name)}!</span>
                <span className="hidden sm:inline">
                  Hey {getFirstName(authAccount.name)}, welcome back!
                </span>
              </h1>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="hidden sm:inline text-xs font-medium text-slate-400 whitespace-nowrap">
                  StockOS
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display font-semibold text-lg sm:text-[20px] tracking-tight text-slate-900 truncate">
                  {currentNavMeta?.label ?? 'Dashboard'}
                </h1>
              </div>
            )}
          </div>

          {/* Search + Bell + Session Policy & Sign Out */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="relative hidden md:block w-60 lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                aria-label="Search products, SKU, order, or branch"
                placeholder="Search Products / SKU..."
                className="w-full pl-10 pr-10 py-2.5 text-[13px] bg-white border border-[#E7E9F2] rounded-xl text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 transition-colors"
              />
              <kbd className="hidden lg:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 pointer-events-none">
                ⌘K
              </kbd>
            </div>

            {/* Notification Bell Circle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label={`Operational notifications (${unreadNotifs.length} unread)`}
                className="relative w-10 h-10 rounded-full bg-white border border-[#E7E9F2] text-slate-600 hover:text-slate-900 hover:border-slate-300 flex items-center justify-center transition-colors"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadNotifs.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 text-[10px] font-semibold bg-rose-500 text-white min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full ring-2 ring-[#F5F6FA] tabular-nums">
                    {unreadNotifs.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-[#E7E9F2] rounded-2xl shadow-[0_18px_40px_-14px_rgba(15,23,42,0.16)] z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">Operational Alerts</span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {scopedState.notifications.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setActiveNav(n.targetView);
                          setNotifOpen(false);
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                          n.read ? 'opacity-65' : 'bg-indigo-50/35'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900 truncate">{n.title}</p>
                          <span
                            className={`text-[10px] font-medium shrink-0 ${
                              n.severity === 'critical'
                                ? 'text-rose-600'
                                : n.severity === 'warning'
                                ? 'text-amber-700'
                                : 'text-indigo-600'
                            }`}
                          >
                            {n.severity === 'critical'
                              ? 'Action'
                              : n.severity === 'warning'
                              ? 'Alert'
                              : 'Queue'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1 leading-snug">{n.message}</p>
                      </button>
                    ))}
                    {scopedState.notifications.length === 0 && (
                      <p className="p-5 text-xs text-slate-500 text-center">No operational alerts.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Password Expiry / Change Control for Users */}
            {!isOwnerAccount && (
              <button
                type="button"
                onClick={() => setChangePwOpen(true)}
                title="Change your password to renew the 24-hour validity window"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-[#E7E9F2] rounded-xl hover:border-indigo-200 hover:text-indigo-700 transition-colors whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>{passwordStatus.label}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSignOut()}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-[#E7E9F2] rounded-xl hover:border-rose-200 hover:text-rose-600 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Mobile Search Bar */}
        {['dashboard', 'orders', 'inventory', 'catalogue', 'audit'].includes(activeNav) && (
          <div className="px-5 pb-2 md:hidden no-print">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                aria-label="Search records"
                placeholder="Search Products / SKU..."
                className="w-full pl-10 pr-3 py-2 text-xs bg-white border border-[#E7E9F2] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>
        )}

        {/* Light Frosted Notification Toast */}
        {toast && (
          <div
            className="fixed bottom-5 right-5 z-40 max-w-md no-print animate-toast"
            role="status"
            aria-live="polite"
          >
            <div className="bg-white/95 backdrop-blur-md text-slate-800 text-xs px-4 py-3 rounded-2xl shadow-[0_14px_34px_-10px_rgba(15,23,42,0.16)] border border-[#E7E9F2] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {toast.tone === 'warning' ? (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      toast.tone === 'success' ? 'text-emerald-600' : 'text-indigo-600'
                    }`}
                  />
                )}
                <span className="leading-snug font-medium text-slate-800">{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active View Surface */}
        <main className="flex-1 px-5 lg:px-8 pb-8 pt-2 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              globalSearch={globalSearch}
              onNavigate={setActiveNav}
              onOpenNewOrder={() => setNewOrderOpen(true)}
            />
          )}
          {activeNav === 'orders' && (
            <OrdersView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              globalSearch={globalSearch}
              onUpdateState={handleUpdateState}
              onOpenNewOrder={() => setNewOrderOpen(true)}
              onPrintDoc={(order, docType) => setPrintTarget({ order, docType })}
            />
          )}
          {activeNav === 'fulfillment' && (
            <FulfillmentView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              onUpdateState={handleUpdateState}
              onPrintDoc={(order, docType) => setPrintTarget({ order, docType })}
            />
          )}
          {activeNav === 'receipts' && (
            <ReceiptsView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              onUpdateState={handleUpdateState}
              onPrintDoc={(order, docType) => setPrintTarget({ order, docType })}
            />
          )}
          {activeNav === 'inventory' && (
            <InventoryLedgerView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              globalSearch={globalSearch}
              onUpdateState={handleUpdateState}
            />
          )}
          {activeNav === 'returns' && (
            <ReturnsView
              state={scopedState}
              fullState={fullState}
              currentUser={currentUser}
              onUpdateState={handleUpdateState}
            />
          )}
          {activeNav === 'reports' && (
            <ReportsView state={scopedState} fullState={fullState} currentUser={currentUser} />
          )}
          {activeNav === 'catalogue' && (
            <CatalogueView
              state={fullState}
              currentUser={currentUser}
              globalSearch={globalSearch}
              onUpdateState={handleUpdateState}
            />
          )}
          {activeNav === 'branches' && (
            <BranchesView
              state={fullState}
              currentUser={currentUser}
              onUpdateState={handleUpdateState}
            />
          )}
          {activeNav === 'users' && (
            <UsersRolesView
              state={fullState}
              currentUser={currentUser}
              authToken={authToken}
              isOwnerAccount={isOwnerAccount}
              onUpdateState={handleUpdateState}
              onOwnerSessionUpdated={(session) => {
                setAuthToken(session.token);
                setAuthAccount(session.user);
                setClockTick(Date.now());
              }}
              onNotify={showToast}
            />
          )}
          {activeNav === 'audit' && <AuditView state={fullState} globalSearch={globalSearch} />}
        </main>

        <footer className="px-5 lg:px-8 py-4 border-t border-[#ECEEF4] text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 no-print">
          <span>Pi Square StockOS · Branch Ordering &amp; Inventory Platform</span>
          <span>Pi Square Innovations</span>
        </footer>
      </div>

      {newOrderOpen && (
        <NewOrderModal
          state={fullState}
          currentUser={currentUser}
          onClose={() => setNewOrderOpen(false)}
          onCreated={handleUpdateState}
        />
      )}

      {printTarget && (
        <PrintableDocumentModal
          order={printTarget.order}
          docType={printTarget.docType}
          branches={fullState.branches}
          products={fullState.products}
          onClose={() => setPrintTarget(null)}
        />
      )}

      {changePwOpen && !isOwnerAccount && (
        <ChangePasswordModal
          token={authToken}
          username={authAccount.username}
          onClose={() => setChangePwOpen(false)}
          onRotated={(session) => {
            setAuthToken(session.token);
            setAuthAccount(session.user);
            setClockTick(Date.now());
            setChangePwOpen(false);
            showToast('Password updated. Your new password is valid for 24 hours.', 'success');
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StockOSWorkspace />
    </ErrorBoundary>
  );
}
