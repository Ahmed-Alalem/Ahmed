import React, { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { useAuth } from '../components/AuthProvider';
import { Card, cn, Button, PlantBadge, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { MATERIAL_TYPES } from '../constants';
import { 
  TrendingUp, 
  Wallet, 
  Users, 
  Fuel, 
  ArrowUpRight,
  Zap,
  BarChart3,
  PieChart as PieChartIcon
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell,
  AreaChart,
  Area
} from 'recharts';

export default function Dashboard() {
  const { activePlant, plants } = usePlants();
  const { profile } = useAuth();
  const [stats, setStats] = useState({
    todaySalesCash: 0,
    todaySalesCredit: 0,
    monthSales: 0,
    customerTotalDebt: 0,
    totalAdvances: 0,
    todayCashFlow: 0,
    dieselStock: 32000,
    recentSales: [] as any[],
    materialData: [] as any[],
    paymentData: [] as any[],
    weeklyData: [] as any[]
  });

  useEffect(() => {
    if (!activePlant) return;
    
    const q = activePlant?.id === 'total'
      ? collection(db, 'sales')
      : query(collection(db, 'sales'), where('plantId', '==', activePlant.id));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const salesDocs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
      salesDocs.sort((a, b) => {
        const da = a.date?.toDate?.() || new Date();
        const db = b.date?.toDate?.() || new Date();
        return db.getTime() - da.getTime();
      });

      const now = new Date();
      const todayString = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
      const monthPrefix = todayString.substring(0, 7);

      let todayCash = 0;
      let todayCredit = 0;
      let monthRevenue = 0;
      let todayCashFlow = 0;
      
      const customerBalances: Record<string, number> = {};
      const materialMap: Record<string, number> = {};
      const weeklyMap: Record<string, number> = {};

      // Initialize weekly map for last 7 days
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        weeklyMap[key] = 0;
      }

      salesDocs.forEach((s: any) => {
        const sAmount = s.totalAmount || 0;
        const sDate = s.date?.toDate ? s.date.toDate() : new Date();
        const sDateString = `${sDate.getFullYear()}-${String(sDate.getMonth()+1).padStart(2,'0')}-${String(sDate.getDate()).padStart(2,'0')}`;
        const isCollection = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        const isBoxAdjustment = s.materialType === 'تسوية صندوق (إضافة)';
        const cName = s.customerName;
        
        if (!customerBalances[cName]) customerBalances[cName] = 0;

        if (isCollection || isCreditAdjustment) {
            customerBalances[cName] -= sAmount;
        } else if (!isBoxAdjustment) { // it's a sale
             if (s.paymentType === 'Credit' || s.paymentType === 'Advance') {
                  customerBalances[cName] += sAmount;
             }
             // For Cash Sales, balance is unchanged (0 net effect).
        }

        // الإيرادات اليومية والشهرية (استبعاد التحصيلات وتسويات الدفع المقدم وإضافات الصندوق)
        if (!isCollection && !isCreditAdjustment && !isBoxAdjustment) {
            if (sDateString === todayString) {
              if (s.paymentType === 'Cash') todayCash += sAmount;
              else todayCredit += sAmount;
            }
            if (sDateString.substring(0, 7) === monthPrefix) monthRevenue += sAmount;
            
            // توزيع المواد (فقط للمبيعات الحقيقية)
            const mat = s.materialType || 'غير محدد';
            if (MATERIAL_TYPES.includes(mat)) {
                materialMap[mat] = (materialMap[mat] || 0) + sAmount;
            }
            
            // التوزيع الأسبوعي
            if (weeklyMap[sDateString] !== undefined) {
              weeklyMap[sDateString] += sAmount;
            }
        }

        // التدفق النقدي لليوم (الصندوق) - يشمل المبيعات النقدية والتحصيلات والتسويات الدائنة
        if (s.paymentType === 'Cash' && sDateString === todayString && s.receivedAt !== 'External' && s.paymentMethod === 'Cash') {
            todayCashFlow += sAmount;
        }
      });

      const totalClientDebts = Object.entries(customerBalances).reduce((acc, [name, bal]) => 
        (name !== "عملاء الكاش" && bal > 0) ? acc + bal : acc, 0);
      const totalClientAdvances = Object.entries(customerBalances).reduce((acc, [name, bal]) => 
        (name !== "عملاء الكاش" && bal < 0) ? acc + Math.abs(bal) : acc, 0);

      const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6'];

      setStats({
        todaySalesCash: todayCash,
        todaySalesCredit: todayCredit,
        monthSales: monthRevenue,
        customerTotalDebt: totalClientDebts,
        totalAdvances: totalClientAdvances,
        todayCashFlow: todayCashFlow,
        dieselStock: 32000,
        recentSales: salesDocs.slice(0, 8).map(d => ({
          customer: d.customerName,
          material: d.materialType,
          amount: d.totalAmount,
          status: d.paymentType,
          plantId: d.plantId
        })),
        materialData: Object.entries(materialMap).map(([name, value], i) => ({ 
          name, 
          value, 
          fill: COLORS[i % COLORS.length] 
        })),
        paymentData: [
          { name: 'كاش', value: todayCash, fill: '#10b981' },
          { name: 'آجل', value: todayCredit, fill: '#ef4444' }
        ],
        weeklyData: Object.entries(weeklyMap).map(([date, amount]) => ({
          date: date.substring(5), // MM-DD
          amount
        }))
      });
    }, (err) => {
      console.error("Dashboard subscription error:", err);
    });

    return unsubscribe;
  }, [activePlant]);

  const statCards = [
    { label: 'مبيعات الكاش (اليوم)', value: formatCurrency(stats.todaySalesCash), icon: Zap, sub: 'محصّل نقداً', color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'مبيعات الآجل (اليوم)', value: formatCurrency(stats.todaySalesCredit), icon: TrendingUp, sub: 'ذمم مدينة', color: 'text-rose-600', bg: 'bg-rose-50' },
    { label: 'مديونيات العملاء (إجمالي)', value: formatCurrency(stats.customerTotalDebt), icon: Users, sub: 'أرصدة بالخارج', color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'دفعات معلقة للعملاء', value: formatCurrency(stats.totalAdvances), icon: Wallet, sub: 'دفعات مقدمة', color: 'text-amber-600', bg: 'bg-amber-50' },
  ];

  const totalToday = stats.todaySalesCash + stats.todaySalesCredit;

  return (
    <div className="space-y-8 pb-10">
      {/* Top Header Card */}
      <Card className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-8 rounded-3xl shadow-2xl relative overflow-hidden border-none">
          <div className="relative z-10 flex flex-col md:flex-row justify-between items-center gap-8">
              <div className="text-center md:text-right">
                  <h2 className="text-3xl font-black mb-2 flex items-center gap-3 justify-center md:justify-start">
                    <TrendingUp className="w-8 h-8 text-emerald-400" />
                    لوحة المبيعات والتحليلات
                  </h2>
                  <p className="text-slate-400 font-bold ml-11">مراقبة الأداء المالي اللحظي للكسارة</p>
              </div>
              <div className="flex flex-wrap justify-center gap-4">
                  <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 px-8 border border-white/10 min-w-[160px] text-center">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">إجمالي مبيعات اليوم</p>
                      <p className="text-2xl font-black text-white">{formatCurrency(totalToday)}</p>
                  </div>
                  <div className="bg-emerald-500/20 backdrop-blur-md rounded-2xl p-4 px-8 border border-emerald-500/20 min-w-[160px] text-center">
                      <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest mb-1">نقدية الصندوق</p>
                      <p className="text-2xl font-black text-emerald-400">{formatCurrency(stats.todayCashFlow)}</p>
                  </div>
              </div>
          </div>
          <div className="absolute -bottom-10 -left-10 w-64 h-64 bg-emerald-500/10 rounded-full blur-[100px]"></div>
          <div className="absolute -top-10 -right-10 w-64 h-64 bg-blue-500/10 rounded-full blur-[100px]"></div>
      </Card>

      {/* Primary Stats Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
        {statCards.map((stat, i) => (
          <Card key={i} className="group p-6 border-none shadow-sm hover:shadow-md transition-all">
            <div className="flex items-center justify-between mb-4">
              <div className={cn("p-3 rounded-xl transition-transform group-hover:scale-110", stat.bg, stat.color)}>
                <stat.icon className="w-6 h-6" />
              </div>
              <ArrowUpRight className="w-4 h-4 text-gray-300 group-hover:text-gray-400" />
            </div>
            <p className="text-xs font-bold text-gray-400 uppercase mb-1">{stat.label}</p>
            <h3 className="text-2xl font-black text-slate-800">{stat.value}</h3>
            <p className="text-[10px] font-bold text-slate-400 mt-2 flex items-center gap-1">
              <span className="w-1 h-1 rounded-full bg-gray-300"></span>
              {stat.sub}
            </p>
          </Card>
        ))}
      </div>

      {/* Charts Section */}
      <div className="grid lg:grid-cols-2 gap-8">
        <Card className="p-8 border-none shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h3 className="text-xl font-black text-slate-800 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-brand-primary" />
                حركة المبيعات (آخر ٧ أيام)
              </h3>
              <p className="text-xs text-slate-400 font-bold mt-1">إجمالي المبيعات اليومية بالريال</p>
            </div>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.weeklyData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.1}/>
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fontSize: 10, fontWeight: 700, fill: '#94a3b8'}} dy={10} />
                <YAxis hide />
                <Tooltip 
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', fontWeight: 'bold' }}
                  formatter={(value: any) => [formatCurrency(value), 'المبيعات']}
                />
                <Area type="monotone" dataKey="amount" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorAmount)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="grid md:grid-cols-2 gap-8">
          <Card className="p-8 border-none shadow-sm flex flex-col">
            <h3 className="text-lg font-black text-slate-800 mb-6 flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-emerald-500" />
              توزيع المواد
            </h3>
            <div className="flex-1 h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.materialData}
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {stats.materialData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value: any) => formatCurrency(value)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 space-y-2">
              {stats.materialData.slice(0, 3).map((item, i) => (
                <div key={i} className="flex items-center justify-between text-xs font-bold">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{backgroundColor: item.fill}}></div>
                    <span className="text-slate-500">{item.name}</span>
                  </div>
                  <span className="text-slate-800">{formatCurrency(item.value)}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-8 border-none shadow-sm flex flex-col">
            <h3 className="text-lg font-black text-slate-800 mb-6 flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-rose-500" />
              طرق الدفع (اليوم)
            </h3>
            <div className="flex-1 h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.paymentData}
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {stats.paymentData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value: any) => formatCurrency(value)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 flex justify-around">
               <div className="text-center">
                  <p className="text-[10px] font-bold text-slate-400">كاش</p>
                  <p className="font-black text-emerald-600">{formatCurrency(stats.todaySalesCash)}</p>
               </div>
               <div className="text-center">
                  <p className="text-[10px] font-bold text-slate-400">آجل</p>
                  <p className="font-black text-rose-600">{formatCurrency(stats.todaySalesCredit)}</p>
               </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Recent Transactions & Status Table */}
      <div className="grid lg:grid-cols-3 gap-8">
        <Card className="lg:col-span-2 space-y-6 p-8 border-none shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-black text-slate-800">آخر مبيعات تم تسجيلها</h2>
            <Button variant="ghost" className="text-brand-primary font-bold text-xs">عرض الكل</Button>
          </div>
          <div className="overflow-x-auto">
            <Table className="w-full text-right" dir="rtl">
              <Thead>
                <Tr className="border-b border-slate-100 text-slate-400 text-[11px] uppercase tracking-wider font-black">
                  <Th className="pb-4 px-4 font-black">العميل</Th>
                  <Th className="pb-4 px-4 font-black">الكسارة</Th>
                  <Th className="pb-4 px-4 font-black">المادة</Th>
                  <Th className="pb-4 px-4 font-black">المبلغ</Th>
                  <Th className="pb-4 px-4 font-black text-center">الحالة</Th>
                </Tr>
              </Thead>
              <Tbody className="divide-y divide-slate-50">
                {stats.recentSales.map((sale, i) => {
                  const salePlant = plants.find(p => p.id === sale.plantId);
                  return (
                  <Tr key={i} className="group hover:bg-slate-50/50 transition-colors">
                    <Td className="py-4 px-4 font-bold text-slate-800 whitespace-nowrap">{sale.customer}</Td>
                    <Td className="py-4 px-4">
                      {salePlant && <PlantBadge plantId={salePlant.id} name={salePlant.name} />}
                    </Td>
                    <Td className="py-4 px-4 text-slate-500 font-bold">{sale.material}</Td>
                    <Td className="py-4 px-4 font-black text-slate-900">{formatCurrency(sale.amount)}</Td>
                    <Td className="py-4 px-4 text-center">
                      <span className={cn(
                        "px-3 py-1 rounded-full text-[10px] font-black tracking-widest",
                        sale.status === 'Cash' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      )}>
                        {sale.status === 'Cash' ? 'كاش' : 'آجل'}
                      </span>
                    </Td>
                  </Tr>
                  )
                })}
                {stats.recentSales.length === 0 && (
                  <Tr><Td colSpan={5} className="py-10 text-center text-slate-400 italic">لا توجد عمليات مسجلة حالياً</Td></Tr>
                )}
              </Tbody>
            </Table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="p-8 border-none shadow-sm bg-brand-primary text-white space-y-6">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white/10 rounded-lg"><Fuel className="w-5 h-5 text-orange-400" /></div>
              <h2 className="text-xl font-black">المخزون اللحظي</h2>
            </div>
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-slate-300">الديزل (الخزان الرئيسي)</span>
                  <span>{stats.dieselStock.toLocaleString()} لتر</span>
                </div>
                <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                  <div className="h-full bg-orange-400 w-3/4 rounded-full shadow-[0_0_10px_rgba(251,146,60,0.5)]"></div>
                </div>
                <p className="text-[10px] text-slate-400">يكفي لـ ١٢ يوم من العمل الطبيعي</p>
              </div>
              <div className="pt-4 border-t border-white/10 space-y-4 font-bold">
                 <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400">الحالة التشغيلية</span>
                    <span className="text-emerald-400 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                      تعمل بكفاءة
                    </span>
                 </div>
                 <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400">القوى العاملة</span>
                    <span>٢٤ موظف</span>
                 </div>
              </div>
            </div>
          </Card>
          
          <Card className="p-6 border-none shadow-sm bg-emerald-600 text-white flex items-center justify-between overflow-hidden relative">
            <div className="relative z-10">
              <p className="text-xs font-bold text-emerald-100 uppercase mb-1">تنبيهات النظام</p>
              <h4 className="text-lg font-black leading-tight">لا توجد أعطال فنية<br/>مسجلة اليوم</h4>
            </div>
            <Zap className="w-12 h-12 text-emerald-400 opacity-30 relative z-10" />
            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl"></div>
          </Card>
        </div>
      </div>
    </div>
  );
}

