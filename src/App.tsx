import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './components/AuthProvider';
import { PlantProvider, usePlants } from './components/PlantProvider';
import { Button, Card, Input, Label, cn } from './components/UI';
import { signInWithPopup, GoogleAuthProvider, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from './lib/firebase';
import { 
  LayoutDashboard, 
  ShoppingCart, 
  FileText, 
  TrendingUp,
  Truck, 
  Users, 
  Settings as SettingsIcon, 
  LogOut,
  ChevronRight,
  Menu,
  X,
  Plus,
  Factory,
  Calculator,
  Wallet
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Screens ---
import Dashboard from './screens/Dashboard';
import SalesEntry from './screens/SalesEntry';
import DailyLedger from './screens/DailyLedger';
import CustomerLedger from './screens/CustomerLedger';
import CustomerProfile from './screens/CustomerProfile';
import FleetManagement from './screens/FleetManagement';
import HRManagement from './screens/HRManagement';
import FinancialReports from './screens/FinancialReports';
import Settings from './screens/Settings';
import CustodyAndVendors from './screens/CustodyAndVendors';

type View = 'dashboard' | 'sales' | 'ledger' | 'financial' | 'customers' | 'customerDetail' | 'fleet' | 'hr' | 'custody' | 'settings';

/**
 * Error Boundary to prevent black/white screens on crashes.
 */
interface ErrorBoundaryProps {
  children: React.ReactNode;
}
interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  componentDidCatch(error: any, errorInfo: any) {
    console.error("App Crash:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-8 text-center" dir="rtl">
          <div className="bg-red-500/10 p-6 rounded-2xl border border-red-500/20 max-w-lg">
            <h2 className="text-2xl font-black mb-4 text-red-500">حدث خطأ تقني مفاجئ ⚠️</h2>
            <p className="text-slate-400 mb-6 font-bold">
              نعتذر عن هذا الخلل. لقد تسبب خطأ غير متوقع في توقف هذه الشاشة عن العمل.
            </p>
            <div className="text-left bg-black/30 p-4 rounded-lg mb-6 overflow-auto max-h-32 text-xs font-mono text-red-300">
              {String(this.state.error)}
            </div>
            <button 
              onClick={() => window.location.reload()}
              className="w-full bg-red-600 hover:bg-red-700 text-white font-black py-4 rounded-xl transition-all shadow-lg"
            >
              🔄 تحديث الصفحة وحل المشكلة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function MainLayout() {
  const { user, profile } = useAuth();
  const [activeView, setActiveView] = useState<View>(() => {
    const saved = localStorage.getItem('sahara_last_view');
    if (saved && ['dashboard', 'sales', 'ledger', 'customers', 'customerDetail', 'fleet', 'hr', 'expenses', 'custody', 'settings'].includes(saved)) {
      return saved as View;
    }
    return profile?.role === 'representative' ? 'custody' : 'dashboard';
  });

  useEffect(() => {
    if (activeView) {
      localStorage.setItem('sahara_last_view', activeView);
    }
  }, [activeView]);
  const [selectedCustomerName, setSelectedCustomerName] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth >= 768);
  
  const { plants, activePlant, setActivePlant } = usePlants();

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash && ['dashboard', 'sales', 'ledger', 'customers', 'customerDetail', 'fleet', 'hr', 'expenses', 'custody', 'settings'].includes(hash)) {
        setActiveView(hash as View);
      }
    };
    
    // Initial sync
    if (window.location.hash) {
      handleHashChange();
    } else {
      window.location.hash = activeView;
    }

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const menuItems = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard, roles: ['owner', 'accountant', 'admin'] },
    { id: 'sales', label: 'مبيعات جديدة', icon: ShoppingCart, roles: ['owner', 'scale'] },
    { id: 'ledger', label: 'شاشة اليومية', icon: FileText, roles: ['owner', 'accountant', 'scale'] },
    { id: 'financial', label: 'التفاصيل المالية', icon: TrendingUp, roles: ['owner', 'accountant'] },
    { id: 'customers', label: 'كشوف العملاء', icon: Users, roles: ['owner', 'accountant'] },
    { id: 'custody', label: 'العهد والمشتريات', icon: Wallet, roles: ['owner', 'representative', 'accountant'] },
    { id: 'fleet', label: 'المعدات والديزل', icon: Truck, roles: ['owner'] },
    { id: 'hr', label: 'شؤون الموظفين', icon: Users, roles: ['owner'] },
    { id: 'settings', label: 'الإعدادات', icon: SettingsIcon, roles: ['owner'] },
  ];

  const filteredMenu = menuItems.filter(item => item.roles.includes(profile?.role as string) || profile?.role === 'owner');

  // لا حاجة لـ useEffect للمراقبة، سنترك كل شيء ثابتاً
  return (
    <div className="flex h-screen print:h-auto bg-brand-bg overflow-hidden print:overflow-visible" dir="rtl">
      <motion.aside 
        initial={false}
        animate={{ 
          width: isSidebarOpen ? 280 : (window.innerWidth >= 768 ? 80 : 0)
        }}
        className={cn(
          "bg-brand-primary text-white flex flex-col z-30 overflow-hidden shrink-0 transition-all print:hidden",
          "fixed md:relative h-full"
        )}
      >
        <div className="p-6 flex items-center gap-3">
          {isSidebarOpen && (
            <span className="font-bold text-lg tracking-tight leading-tight">شركة<br/>الاعمال المتقدمه</span>
          )}
        </div>

        <nav className="flex-1 px-4 py-4 space-y-2">
          {filteredMenu.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                window.location.hash = item.id;
                setActiveView(item.id as View);
                if (window.innerWidth < 768) setIsSidebarOpen(false);
              }}
              className={cn(
                "w-full flex items-center gap-4 px-4 py-3 rounded-xl transition-all text-right",
                activeView === item.id 
                  ? "bg-brand-accent text-white shadow-lg" 
                  : "text-gray-400 hover:text-white hover:bg-white/10"
              )}
            >
              <item.icon className="w-5 h-5 flex-shrink-0" />
              {isSidebarOpen && <span className="font-bold whitespace-nowrap">{item.label}</span>}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10">
          <button 
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-4 px-4 py-3 text-gray-400 hover:text-red-400 rounded-xl transition-all text-right"
          >
            <LogOut className="w-5 h-5 flex-shrink-0" />
            {isSidebarOpen && <span className="font-bold">تسجيل الخروج</span>}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative min-w-0 overflow-hidden print:overflow-visible">
        {/* Header */}
        <header className="h-20 bg-white border-b border-gray-100 flex items-center justify-between px-4 md:px-8 z-10 print:hidden">
          <div className="flex items-center gap-4">
            <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-2 hover:bg-gray-100 rounded-lg outline-none">
              {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2">
              <div 
                className={cn(
                  "w-2.5 h-2.5 rounded-full animate-pulse transition-colors duration-500",
                  isOnline ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]" : "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]"
                )} 
                title={isOnline ? "متصل - يتم الحفظ سحابياً فوراً ✅" : "غير متصل - يتم الحفظ محلياً وسيرفع للسحاب فور الاتصال ⏳"}
              ></div>
              {!isOnline && (
                <span className="text-rose-500 font-black text-[10px] animate-bounce">
                  (أوفلاين - سيتم الحفظ عند عودة الإنترنت)
                </span>
              )}
              {isOnline && <span className="text-gray-400 font-bold text-sm hidden sm:inline">الكسارة:</span>}
              <select 
                value={activePlant?.id || ''} 
                onChange={(e) => {
                  const plant = plants.find(p => p.id === e.target.value);
                  if (plant) setActivePlant(plant);
                }}
                disabled={profile?.role === 'scale'}
                className="bg-brand-bg border-0 rounded-lg px-2 md:px-4 py-1.5 font-bold text-brand-primary focus:ring-2 focus:ring-brand-primary outline-none cursor-pointer disabled:opacity-50 text-sm"
              >
                {plants.length === 0 && <option value="">جاري تحميل المصانع...</option>}
                {plants.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="font-bold text-brand-primary">{profile?.name || profile?.username || profile?.email?.split('@')[0] || 'مستخدم النظام'}</p>
              <p className="text-xs font-semibold text-brand-accent uppercase tracking-widest">{profile?.role}</p>
            </div>
            <div className="w-10 h-10 rounded-full bg-brand-primary flex items-center justify-center text-white font-bold">
              {(profile?.name?.[0] || profile?.username?.[0] || profile?.email?.[0])?.toUpperCase()}
            </div>
          </div>
        </header>

        {/* View Content */}
        <div className="flex-1 overflow-y-auto print:overflow-visible p-8 print:p-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {activeView === 'dashboard' && <Dashboard />}
              {activeView === 'sales' && <SalesEntry />}
              {activeView === 'ledger' && <DailyLedger />}
              {activeView === 'financial' && <FinancialReports />}
              {activeView === 'customers' && (
                <CustomerLedger 
                  onSelect={(name) => { 
                    setSelectedCustomerName(name); 
                    setActiveView('customerDetail'); 
                    window.location.hash = 'customerDetail'; 
                  }} 
                />
              )}
              {activeView === 'customerDetail' && (
                <CustomerProfile 
                  name={selectedCustomerName!} 
                  onBack={() => { 
                    setActiveView('customers'); 
                    window.location.hash = 'customers'; 
                  }} 
                />
              )}
              {activeView === 'fleet' && <FleetManagement />}
              {activeView === 'hr' && <HRManagement />}
              {activeView === 'custody' && <CustodyAndVendors />}
              {activeView === 'settings' && <Settings />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function Login() {
  const { user } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [requestedRole, setRequestedRole] = useState('ميزان');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const VIRTUAL_DOMAIN = '@crushers.sys';

  const handleDemoLogin = async () => {
    setLoading(true);
    setErrorMsg('يتم إنشاء جلسة تجريبية... ⌛');
    try {
      await signInWithEmailAndPassword(auth, `demo${VIRTUAL_DOMAIN}`, 'demo123456');
    } catch (e: any) {
      if (e.code === 'auth/user-not-found' || e.code === 'auth/invalid-credential') {
        try {
          const cred = await createUserWithEmailAndPassword(auth, `demo${VIRTUAL_DOMAIN}`, 'demo123456');
          await setDoc(doc(db, 'users', cred.user.uid), {
            uid: cred.user.uid,
            email: `demo${VIRTUAL_DOMAIN}`,
            name: 'زائر لتجربة النظام',
            role: 'owner', // full access for the demo user
            status: 'active'
          });
        } catch (regErr: any) {
           setErrorMsg('حدث خطأ في إنشاء الحساب التجريبي: ' + regErr.message);
        }
      } else {
        setErrorMsg('فشل الدخول التجريبي: ' + e.message);
      }
    } finally {
      if (window.location.search.includes('demo=true')) {
          const url = new URL(window.location.href);
          url.searchParams.delete('demo');
          window.history.replaceState({}, document.title, url.toString());
      }
      setLoading(false);
    }
  };

  useEffect(() => {
    // Magic Link Auto-Login check
    const hash = window.location.hash;
    const search = window.location.search;
    
    // Check both hash and search to be safe
    const urlParams = new URLSearchParams(search || (hash.includes('?') ? hash.split('?')[1] : ''));
    let auto = urlParams.get('auto');
    let isDemo = urlParams.get('demo') === 'true';
    
    // Fallback: check hash directly if not found in search params (e.g. #auto=...)
    if (!auto && hash.includes('auto=')) {
      const match = hash.match(/auto=([^&]+)/);
      if (match) auto = match[1];
    }
    if (!isDemo && hash.includes('demo=true')) {
      isDemo = true;
    }

    if (isDemo && !user && !loading) {
        handleDemoLogin();
        return;
    }
    
    if (auto && !user && !loading) {
      try {
        setLoading(true);
        setErrorMsg('جاري جلب بيانات الدخول السريع... ✨');
        
        const safeAuto = auto.replace(/\s/g, ''); 
        const decoded = atob(decodeURIComponent(safeAuto));
        
        const parts = decoded.split(':::'); 
        const [u, p] = parts.length === 2 ? parts : decoded.split(':');
        
        if (u && p) {
          const finalEmail = u.includes('@') ? u.trim() : `${u.trim()}${VIRTUAL_DOMAIN}`;
          console.log("Attempting auto-login for:", finalEmail);
          signInWithEmailAndPassword(auth, finalEmail, p)
            .then(() => {
              // Deep clean: remove 'auto' from both search and hash
              const url = new URL(window.location.href);
              url.searchParams.delete('auto');
              let newHash = window.location.hash.replace(/auto=[^&]+&?/, '').replace(/[#&]$/, '');
              
              const finalPath = url.pathname + url.search + newHash;
              window.history.replaceState({}, document.title, finalPath || '/');
            })
            .catch(async err => {
              console.error("Auto login failed:", err);
              if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
                  try {
                      const cred = await createUserWithEmailAndPassword(auth, finalEmail, p);
                      await setDoc(doc(db, 'users', cred.user.uid), {
                        uid: cred.user.uid,
                        email: finalEmail,
                        username: u.includes('@') ? u.split('@')[0] : u.replace(/\s/g, '_'),
                        name: 'مستخدم جديد (رابط سريع)',
                        role: 'pending' // Manager approves it later
                      });
                      
                      const url = new URL(window.location.href);
                      url.searchParams.delete('auto');
                      let newHash = window.location.hash.replace(/auto=[^&]+&?/, '').replace(/[#&]$/, '');
                      const finalPath = url.pathname + url.search + newHash;
                      window.history.replaceState({}, document.title, finalPath || '/');
                  } catch (regErr: any) {
                      setErrorMsg('خطأ في إنشاء الحساب الجديد: ' + regErr.message);
                      setLoading(false);
                  }
              } else {
                  let msg = 'فشل الدخول التلقائي.';
                  if (err.code === 'auth/wrong-password') msg = 'كلمة المرور غير صحيحة.';
                  else msg = `خطأ: ${err.message}`;
                  setErrorMsg(msg);
                  setLoading(false);
              }
            });
        } else {
          throw new Error("Invalid format");
        }
      } catch (err: any) {
        setLoading(false);
        setErrorMsg('الرابط غير صالح.');
      }
    }
  }, [user]);

  const handleGoogleLogin = () => {
    const provider = new GoogleAuthProvider();
    signInWithPopup(auth, provider).catch(e => setErrorMsg(e.message));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    
    // Clean username from spaces
    const input = username.trim().toLowerCase();
    const finalEmail = input.includes('@') ? input : `${input.replace(/\s/g, '_')}${VIRTUAL_DOMAIN}`;
    
    setLoading(true);
    setErrorMsg('');
    try {
      if (isRegistering) {
        if (!name) { throw new Error('يرجى إدخال الاسم كاملاً'); }
        const cred = await createUserWithEmailAndPassword(auth, finalEmail, password);
        await setDoc(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          email: finalEmail,
          username: input.includes('@') ? input.split('@')[0] : input.replace(/\s/g, '_'),
          name,
          requestedRole,
          role: 'pending'
        });
      } else {
        await signInWithEmailAndPassword(auth, finalEmail, password);
      }
    } catch (e: any) {
      console.error(e);
      let translate = e.message;
      if (e.code === 'auth/invalid-credential') translate = 'بيانات الدخول غير صحيحة';
      if (e.code === 'auth/email-already-in-use') translate = 'هذا المستخدم مسجل مسبقاً';
      if (e.code === 'auth/user-not-found') translate = 'المستخدم غير موجود';
      if (e.code === 'auth/wrong-password') translate = 'كلمة المرور خاطئة';
      setErrorMsg(translate);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-bg flex items-center justify-center p-6">
      <Card className="max-w-md w-full p-10 text-center space-y-8">
        <div className="space-y-3">
          <h1 className="text-3xl font-black text-brand-primary tracking-tight leading-tight">شركة<br/>الاعمال المتقدمه</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-right">
          {errorMsg && <p className="text-red-500 font-bold text-sm bg-red-50 p-2 rounded-lg">{errorMsg}</p>}
          
          <div className="space-y-2">
            <Label>اسم المستخدم</Label>
            <Input 
              type="text" 
              placeholder="مثال: ahmad_2024"
              value={username} 
              onChange={e => setUsername(e.target.value)} 
              required 
              dir="ltr"
              className="text-left"
            />
          </div>
          
          {isRegistering && (
             <div className="space-y-2">
               <Label>الاسم الكامل</Label>
               <Input type="text" value={name} onChange={e => setName(e.target.value)} required />
             </div>
          )}

          <div className="space-y-2">
            <Label>كلمة المرور</Label>
            <Input type="password" value={password} onChange={e => setPassword(e.target.value)} required />
          </div>

          {isRegistering && (
             <div className="space-y-2">
               <Label>طبيعة العمل (الوظيفة المطلوبة)</Label>
               <select className="w-full border-2 border-gray-200 rounded-lg h-11 px-3 font-bold" value={requestedRole} onChange={e => setRequestedRole(e.target.value)}>
                 <option value="ميزان">ميزان (تسجيل المبيعات)</option>
                 <option value="محاسب">محاسب (إدارة الأرصدة والكشوف)</option>
                 <option value="مندوب">مندوب (العهد والمشتريات)</option>
                 <option value="إداري">إداري عام</option>
               </select>
             </div>
          )}

          <Button type="submit" disabled={loading} className="w-full py-4 text-lg font-bold">
            {loading ? 'جاري التحميل...' : (isRegistering ? 'إنشاء حساب جديد' : 'تسجيل الدخول')}
          </Button>

          <Button type="button" onClick={() => setIsRegistering(!isRegistering)} variant="outline" className="w-full font-bold text-brand-primary bg-blue-50 border-blue-200">
            {isRegistering ? 'لدي حساب بالفعل ! رجوع لتسجيل الدخول' : 'إنشاء حساب مستخدم جديد'}
          </Button>
          
        </form>

        <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-gray-300" />
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-white px-2 text-gray-500 font-bold">أو</span>
            </div>
        </div>

        <div className="space-y-3">
          <Button onClick={handleDemoLogin} disabled={loading} className="w-full py-3 gap-3 font-bold bg-amber-50 text-amber-700 border-2 border-amber-200 hover:bg-amber-100 shadow-sm relative overflow-hidden group">
            <div className="absolute inset-0 bg-amber-600/10 scale-0 group-hover:scale-100 transition-transform origin-center rounded-lg" />
            <span className="relative">دخول سريع كزائر 🚀</span>
          </Button>

          <Button onClick={handleGoogleLogin} disabled={loading} className="w-full py-3 gap-3 font-bold bg-white text-gray-700 border-2 border-gray-200 hover:bg-gray-50 shadow-sm">
            <svg className="w-5 h-5" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
               <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
               <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
               <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
               <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            الدخول السريع عبر جوجل
          </Button>
        </div>
      </Card>
    </div>
  );
}

function PendingApproval() {
  return (
    <div className="min-h-screen bg-brand-bg flex items-center justify-center p-6">
      <Card className="max-w-md w-full p-10 text-center space-y-6">
        <div className="flex justify-center">
          <div className="bg-amber-100 p-4 rounded-full">
             <LayoutDashboard className="w-12 h-12 text-amber-600" />
          </div>
        </div>
        <div className="space-y-4">
          <h2 className="text-2xl font-black text-gray-800">حسابك قيد المراجعة</h2>
          <p className="text-gray-500 font-bold leading-relaxed">
            تم تسجيل حسابك بنجاح. يرجى الانتظار حتى يقوم مدير النظام بمراجعة طلبك ومنحك الصلاحيات اللازمة للوصول للأنظمة.
          </p>
        </div>
        <Button onClick={() => signOut(auth)} variant="outline" className="w-full">
           تسجيل الخروج والعودة لاحقاً
        </Button>
      </Card>
    </div>
  );
}

function AppContent() {
  const { user, profile, loading, error } = useAuth() as any;

  if (loading) return (
    <div className="h-screen flex flex-col items-center justify-center space-y-4">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-brand-primary"></div>
      <p className="font-bold text-brand-primary">جاري التحميل...</p>
    </div>
  );

  if (!user) return <Login />;

  if (user && !profile) {
    return (
      <div className="h-screen flex flex-col items-center justify-center space-y-6 p-8 text-center" dir="rtl">
        <div className="bg-rose-50 p-6 rounded-2xl border-2 border-rose-100 max-w-md">
          <p className="text-rose-600 font-black text-xl mb-2">تعذر تحميل ملف المستخدم</p>
          <p className="text-gray-500 font-bold text-sm mb-6">
            رسالة الخطأ التقنية (يرجى نسخها للفريق التقني):<br/>
            <span className="text-red-500 font-mono text-xs">{String(error || 'مشكلة في الاتصال بقاعدة البيانات - تأكد من اتصالك')}</span>
          </p>
          <div className="space-y-3">
             <Button onClick={() => window.location.reload()} className="w-full font-bold">تحديث الصفحة 🔄</Button>
             <Button onClick={() => signOut(auth)} variant="outline" className="w-full text-rose-500 border-rose-200">تسجيل الخروج والمحاولة بحساب آخر</Button>
          </div>
        </div>
      </div>
    );
  }

  if (profile?.role === 'pending') {
     return <PendingApproval />;
  }

  return <MainLayout />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <PlantProvider>
          <AppContent />
        </PlantProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
