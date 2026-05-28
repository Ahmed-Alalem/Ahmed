import React, { useEffect, useState, useMemo } from 'react';
import { collection, query, where, onSnapshot, addDoc, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { Card, Input, Label, cn, Button, PlantBadge } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { Sale, Customer } from '../types';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, isWithinInterval, parseISO } from 'date-fns';
import { motion } from 'motion/react';
import { Search, UserPlus, Calculator, ArrowRight, Trash2, Edit2, ChevronUp, ChevronDown, Plus, Users } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { doc, deleteDoc, updateDoc } from 'firebase/firestore';

type DateFilter = 'all' | 'today' | 'week' | 'month' | 'custom';

export default function CustomerLedger({ onSelect }: { onSelect: (name: string) => void }) {
  const { activePlant, plants } = usePlants();
  const { profile, user } = useAuth();
  const [sales, setSales] = useState<Sale[]>([]);
  const [formalCustomers, setFormalCustomers] = useState<Customer[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [loading, setLoading] = useState(true);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editName, setEditName] = useState('');
  const [editPlantIds, setEditPlantIds] = useState<string[]>([]);
  const [editIsEndOfDayPayer, setEditIsEndOfDayPayer] = useState(false);
  const [editHasVat, setEditHasVat] = useState(false);
  
  const addCustomer = async () => {
    if (!newCustomerName.trim()) return;
    try {
        const maxSort = formalCustomers.reduce((max, c) => Math.max(max, c.sortOrder || 0), 0);
        await addDoc(collection(db, 'customers'), {
            name: newCustomerName,
            balance: 0,
            priceTier: 'Standard',
            sortOrder: maxSort + 1,
            isEndOfDayPayer: false,
            hasVat: false
        });
        setNewCustomerName('');
    } catch (e: any) {
        alert(`فشل إضافة العميل.`);
    }
  };

  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'customers'), (snapshot) => {
      setFormalCustomers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Customer)));
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!activePlant) return;

    const q = activePlant.id === 'total' ? 
        collection(db, 'sales') : 
        query(collection(db, 'sales'), where('plantId', '==', activePlant.id));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data({ serverTimestamps: 'estimate' }) } as Sale));
      setSales(docs);
      setLoading(false);
    }, (error) => {
      setLoading(false);
    });

    return unsubscribe;
  }, [activePlant]);

  const filteredSales = useMemo(() => {
    const now = new Date();
    
    const parseDateSafely = (val: any) => {
        if (!val) return new Date(0);
        if (typeof val.toDate === 'function') return val.toDate();
        if (val.seconds) return new Date(val.seconds * 1000);
        const parsed = new Date(val);
        return isNaN(parsed.getTime()) ? new Date(0) : parsed;
    };

    return sales.filter(s => {
      const saleDate = parseDateSafely(s.date);
      if (isNaN(saleDate.getTime())) return false;
      
      try {
          if (dateFilter === 'today') return format(saleDate, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd');
          if (dateFilter === 'week') return isWithinInterval(saleDate, { start: startOfWeek(now), end: endOfWeek(now) });
          if (dateFilter === 'month') return isWithinInterval(saleDate, { start: startOfMonth(now), end: endOfMonth(now) });
          if (dateFilter === 'custom' && customRange.start && customRange.end) {
              const sDate = parseISO(customRange.start);
              const eDate = parseISO(customRange.end);
              // Ensure Dates are valid and start is before or equal to end
              if (isNaN(sDate.getTime()) || isNaN(eDate.getTime())) return false;
              
              let actualStart = sDate;
              let actualEnd = eDate;
              if (sDate > eDate) {
                  actualStart = eDate;
                  actualEnd = sDate;
              }
              // Set end to end of the day to cover the whole day
              actualEnd.setHours(23, 59, 59, 999);
              return isWithinInterval(saleDate, { start: actualStart, end: actualEnd });
          }
          return true;
      } catch (e) {
          return false; // Fail safe if date-fns throws
      }
    });
  }, [sales, dateFilter, customRange]);

  const customerData = React.useMemo(() => {
    const formalNames = new Set(formalCustomers.map((c: any) => c.name));
    // استبعاد عملاء الكاش واستبعاد حساب صندوق التغذية ومصروفاته من كشف عملاء الكاش
    const cashSalesTransactions = filteredSales.filter(s => !formalNames.has(s.customerName) && s.materialType !== 'تسوية صندوق (إضافة)');
    
    const totalCashCredit = cashSalesTransactions.reduce((acc, s) => {
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        if (!isReceipt && !isCreditAdjustment) return acc + s.totalAmount;
        return acc;
    }, 0);

    const totalCashPaid = cashSalesTransactions.reduce((acc, s) => {
        const isImmediateCash = s.paymentType === 'Cash' && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
        const isImmediateTransfer = s.paymentType === 'Cash' && s.paymentMethod === 'Transfer' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        if (isImmediateCash || isImmediateTransfer || isReceipt || isCreditAdjustment) return acc + s.totalAmount;
        return acc;
    }, 0);

    const cashGroupEntry = {
        name: "عملاء الكاش",
        isFormal: false,
        stats: { credit: totalCashCredit, cash: totalCashPaid, balance: totalCashCredit - totalCashPaid, lastDate: cashSalesTransactions[0]?.date },
    };

    const formalData = formalCustomers
        .slice()
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
        .map((customer: Customer) => {
        const customerTransactions = filteredSales.filter(s => s.customerName === customer.name);
        
        // المبيعات هي كل ما هو بيع مواد أو تسوية (مدين - زيادة مديونية)
        const totalSalesValue = customerTransactions.reduce((acc, s) => {
            const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
            const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
            if (!isReceipt && !isCreditAdjustment) return acc + s.totalAmount;
            return acc;
        }, 0);

        // التحصيلات هي نقدية الفواتير + سندات القبض + تسويات (دائن - دفع مقدم)
        const totalPaid = customerTransactions.reduce((acc, s) => {
            const isImmediateCash = s.paymentType === 'Cash' && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
            const isImmediateTransfer = s.paymentType === 'Cash' && s.paymentMethod === 'Transfer' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
            const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
            const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
            if (isImmediateCash || isImmediateTransfer || isReceipt || isCreditAdjustment) return acc + s.totalAmount;
            return acc;
        }, 0);
        
        return {
            name: customer.name,
            isFormal: true,
            hasVat: customer.hasVat,
            vatMethod: customer.vatMethod,
            allowedPlantIds: customer.allowedPlantIds,
            isEndOfDayPayer: customer.isEndOfDayPayer,
            stats: { 
                credit: totalSalesValue, 
                cash: totalPaid, 
                balance: totalSalesValue - totalPaid,
                lastDate: customerTransactions[0]?.date,
                lastPlantId: customerTransactions[0]?.lastPlantId
            }
        };
    });

    return [cashGroupEntry, ...formalData];
  }, [filteredSales, formalCustomers]);

  const filteredCustomers = React.useMemo(() => {
    return customerData.filter(c => {
        const matchesSearch = c.name.toLowerCase().includes(searchTerm.toLowerCase());
        if (!matchesSearch) return false;
        
        // Show all if 'total' is selected
        if (!activePlant || activePlant.id === 'total') return true;
        
        // Always show "Cash Customers" summary
        if (!c.isFormal) return true;
        
        // Filter formal customers by plant association
        return !(c as any).allowedPlantIds || (c as any).allowedPlantIds.length === 0 || (c as any).allowedPlantIds.includes(activePlant.id);
    });
  }, [customerData, searchTerm, activePlant]);

  const accountingSummary = React.useMemo(() => {
    const isOwner = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';
    const formalData = customerData.filter(c => c.isFormal);
    const totalDebts = formalData.filter(c => c.stats.balance > 0).reduce((acc, c) => acc + c.stats.balance, 0);
    const totalAdvances = formalData.filter(c => c.stats.balance < 0).reduce((acc, c) => acc + Math.abs(c.stats.balance), 0);
    return { totalDebts, totalAdvances, isOwner };
  }, [customerData, profile]);

  const moveCustomer = async (id: string, direction: 'up' | 'down') => {
    const sorted = [...formalCustomers].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const idx = sorted.findIndex(c => c.id === id);
    if (idx === -1) return;
    
    if (direction === 'up' && idx > 0) {
        const prev = sorted[idx - 1];
        const curr = sorted[idx];
        const temp = prev.sortOrder || 0;
        await updateDoc(doc(db, 'customers', curr.id), { sortOrder: temp });
        await updateDoc(doc(db, 'customers', prev.id), { sortOrder: curr.sortOrder || 0 });
    } else if (direction === 'down' && idx < sorted.length - 1) {
        const next = sorted[idx + 1];
        const curr = sorted[idx];
        const temp = next.sortOrder || 0;
        await updateDoc(doc(db, 'customers', curr.id), { sortOrder: temp });
        await updateDoc(doc(db, 'customers', next.id), { sortOrder: curr.sortOrder || 0 });
    }
  };

  const handleUpdateName = async () => {
    if (!editingCustomer || !editName.trim()) return;
    try {
        await updateDoc(doc(db, 'customers', editingCustomer.id), { 
            name: editName.trim(),
            allowedPlantIds: editPlantIds,
            isEndOfDayPayer: editIsEndOfDayPayer,
            hasVat: editHasVat
        });
        setEditingCustomer(null);
    } catch (e) {
        alert("فشل تحديث البيانات");
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="flex-1 space-y-4">
          <h1 className="text-3xl font-black text-brand-primary flex items-center gap-3">
             <Users className="w-8 h-8" />
             كشوف العملاء
          </h1>
          <div className="flex flex-wrap gap-2">
            {(['all', 'today', 'week', 'month'] as DateFilter[]).map((f) => (
              <button
                key={f}
                onClick={() => setDateFilter(f)}
                className={cn(
                  "px-4 py-2 rounded-xl font-bold text-sm transition-all",
                  dateFilter === f ? "bg-brand-primary text-white shadow-lg" : "bg-white text-gray-400 hover:bg-gray-50 border border-gray-100"
                )}
              >
                {f === 'all' && 'الكل'}
                {f === 'today' && 'اليوم'}
                {f === 'week' && 'الأسبوع'}
                {f === 'month' && 'الشهر'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
            <div className="relative">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                <Input 
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="ابحث بالاسم..."
                    className="pr-10 h-12 w-64 font-bold"
                />
            </div>
            {accountingSummary.isOwner && (
                <div className="flex gap-1">
                    <Input 
                        value={newCustomerName}
                        onChange={e => setNewCustomerName(e.target.value)}
                        placeholder="اسم عميل جديد..."
                        className="h-12 w-48 font-bold"
                    />
                    <Button onClick={addCustomer} className="h-12 w-12 p-0">
                        <Plus className="w-6 h-6" />
                    </Button>
                </div>
            )}
        </div>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="p-6 border-r-4 border-rose-500 shadow-sm">
             <p className="text-xs font-black text-gray-400 uppercase tracking-widest">إجمالي ديون العملاء (لنا)</p>
             <p className="text-3xl font-black text-rose-600 mt-2">{formatCurrency(accountingSummary.totalDebts)}</p>
          </Card>
          <Card className="p-6 border-r-4 border-emerald-500 shadow-sm">
             <p className="text-xs font-black text-gray-400 uppercase tracking-widest">إجمالي دفعات مقدمة (علينا)</p>
             <p className="text-3xl font-black text-emerald-600 mt-2">{formatCurrency(accountingSummary.totalAdvances)}</p>
          </Card>
          <Card className="p-6 border-r-4 border-brand-accent shadow-sm">
             <p className="text-xs font-black text-gray-400 uppercase tracking-widest">صافي المركز المالي</p>
             <p className="text-3xl font-black text-brand-primary mt-2">{formatCurrency(accountingSummary.totalDebts - accountingSummary.totalAdvances)}</p>
          </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pb-20">
        {filteredCustomers.map((c) => (
          <motion.div
            key={c.name}
            whileHover={{ scale: 1.02 }}
            className="group relative"
          >
            <Card 
              className={cn(
                "p-6 cursor-pointer hover:shadow-xl transition-all border-2",
                c.isFormal ? "border-transparent hover:border-brand-primary" : "border-emerald-50 bg-emerald-50/20"
              )}
              onClick={() => onSelect(c.name)}
            >
              <div className="flex justify-between items-start mb-4">
                <div className="space-y-1">
                  <h3 className="font-black text-lg text-slate-800 flex flex-wrap items-center gap-2">
                    {c.name}
                    {!c.isFormal && <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">كاش</span>}
                    {(c as any).isEndOfDayPayer && <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-black">نهاية اليوم</span>}
                    {c.isFormal && (c as any).hasVat && (
                        <span className="text-[9px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-black border border-indigo-200">
                            VAT { (c as any).vatMethod === 'inclusive' ? 'شامل' : 'إضافي' }
                        </span>
                    )}
                    {c.isFormal && (c as any).allowedPlantIds && (c as any).allowedPlantIds.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                            {(c as any).allowedPlantIds.map((pid: string) => {
                                const p = plants.find(pl => pl.id === pid);
                                return p ? (
                                    <span key={pid} className="text-[8px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded border border-slate-200 font-bold">
                                        {p.name}
                                    </span>
                                ) : null;
                            })}
                        </div>
                    )}
                  </h3>
                  <div className="flex gap-2 mb-1">
                      {(c.stats as any).lastPlantId && plants.find(p => p.id === (c.stats as any).lastPlantId) && 
                        <PlantBadge plantId={(c.stats as any).lastPlantId} name={plants.find(p => p.id === (c.stats as any).lastPlantId)!.name} />
                      }
                  </div>
                  <p className="text-xs font-bold text-slate-400">آخر عملية: {c.stats.lastDate?.toDate ? format(c.stats.lastDate.toDate(), 'yyyy/MM/dd') : 'لا يوجد'}</p>
                </div>
                {c.isFormal && accountingSummary.isOwner && (
                    <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                         <button onClick={(e) => { e.stopPropagation(); moveCustomer(formalCustomers.find(fc => fc.name === c.name)?.id!, 'up'); }} className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-brand-primary"><ChevronUp className="w-4 h-4" /></button>
                         <button onClick={(e) => { e.stopPropagation(); moveCustomer(formalCustomers.find(fc => fc.name === c.name)?.id!, 'down'); }} className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-brand-primary"><ChevronDown className="w-4 h-4" /></button>
                    </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white/50 p-3 rounded-xl border border-slate-100">
                    <p className="text-[10px] font-black text-slate-400 uppercase">
                        {c.isFormal ? "الرصيد النهائي" : "الكاش المستلم الفعلي"}
                    </p>
                    <p className={cn(
                        "text-lg font-black mt-1",
                        c.isFormal ? (c.stats.balance > 0 ? "text-rose-600" : c.stats.balance < 0 ? "text-emerald-600" : "text-slate-600") : "text-emerald-600"
                    )}>
                        {formatCurrency(c.isFormal ? c.stats.balance : Math.abs(c.stats.cash))}
                        {c.isFormal && (c as any).hasVat && (
                            <span className="block text-[9px] font-bold text-indigo-400 mt-0.5">شامل الضريبة</span>
                        )}
                    </p>
                </div>
                <div className="bg-white/50 p-3 rounded-xl border border-slate-100 flex flex-col justify-center">
                    <p className="text-[10px] font-black text-slate-400 uppercase">الحالة</p>
                    <p className="text-xs font-bold text-slate-600 mt-1">
                        {c.isFormal ? (c.stats.balance > 0 ? 'عليه مديونية' : c.stats.balance < 0 ? 'له دفعات' : 'خالص') : 'عملاء نقدي (كاش)'}
                    </p>
                </div>
              </div>

              {c.isFormal && accountingSummary.isOwner && (
                <div className="mt-4 flex gap-2 pt-4 border-t border-slate-100">
                   <Button 
                    variant="ghost" 
                    className="h-8 text-xs font-bold gap-2 text-slate-400 hover:text-blue-600"
                    onClick={(e) => {
                        e.stopPropagation();
                        const customer = formalCustomers.find(fc => fc.name === c.name)!;
                        setEditingCustomer(customer);
                        setEditName(customer.name);
                        setEditPlantIds(customer.allowedPlantIds || []);
                        setEditIsEndOfDayPayer(customer.isEndOfDayPayer || false);
                        setEditHasVat(customer.hasVat || false);
                    }}
                   >
                     <Edit2 className="w-3.5 h-3.5" /> تعديل الإعدادات
                   </Button>
                   <Button 
                    variant="ghost" 
                    className="h-8 text-xs font-bold gap-2 text-slate-400 hover:text-rose-600"
                    onClick={async (e) => {
                        e.stopPropagation();
                        const customer = formalCustomers.find(fc => fc.name === c.name);
                        if (customer) {
                            const balanceMsg = c.stats.balance !== 0 
                                ? `\n\nنبه: هذا العميل لديه رصيد (${formatCurrency(c.stats.balance)}). هل أنت متأكد؟` 
                                : "";
                            
                            if (window.confirm(`هل أنت متأكد من حذف هذا العميل؟ لن يتم حذف عملياته المسجلة.${balanceMsg}`)) {
                                try {
                                    await deleteDoc(doc(db, 'customers', customer.id));
                                } catch (err) {
                                    alert("فشل الحذف. قد لا تملك الصلاحيات الكافية.");
                                }
                            }
                        }
                    }}
                   >
                     <Trash2 className="w-3.5 h-3.5" /> حذف
                   </Button>
                </div>
              )}
            </Card>
          </motion.div>
        ))}
      </div>

      {editingCustomer && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
             <Card className="w-full max-w-md p-6 bg-white animate-in zoom-in-95 shadow-2xl">
                 <h2 className="text-xl font-black text-brand-primary mb-4">تعديل بيانات العميل والإعدادات</h2>
                 <div className="space-y-4">
                     <div className="space-y-2">
                         <Label>اسم العميل</Label>
                         <Input 
                            value={editName}
                            onChange={e => setEditName(e.target.value)}
                            className="font-bold h-12 text-lg"
                         />
                     </div>

                      <div className="grid grid-cols-2 gap-3 mb-4">
                          <label className="flex items-center gap-3 cursor-pointer p-3 bg-emerald-50 rounded-xl border border-emerald-100 italic">
                              <input 
                                type="checkbox"
                                className="w-5 h-5 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
                                checked={editIsEndOfDayPayer}
                                onChange={(e) => setEditIsEndOfDayPayer(e.target.checked)}
                              />
                              <span className="font-black text-emerald-900 text-sm">محاسبة نهاية اليوم</span>
                          </label>

                          <label className="flex items-center gap-3 cursor-pointer p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                              <input 
                                type="checkbox"
                                className="w-5 h-5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                                checked={editHasVat}
                                onChange={(e) => setEditHasVat(e.target.checked)}
                              />
                              <span className="font-black text-indigo-900 text-sm">عميل ضريبي (15%)</span>
                          </label>
                      </div>

                     <div className="space-y-3">
                         <Label className="text-sm font-bold text-slate-500">الكسارات المسموحة لهذا العميل</Label>
                         <div className="grid grid-cols-1 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-100">
                             <label className="flex items-center gap-3 cursor-pointer group">
                                 <input 
                                   type="checkbox"
                                   className="w-5 h-5 rounded border-slate-300 text-brand-primary focus:ring-brand-primary cursor-pointer"
                                   checked={editPlantIds.length === 0}
                                   onChange={() => setEditPlantIds([])}
                                 />
                                 <span className={cn("font-bold text-sm transition-colors", editPlantIds.length === 0 ? "text-brand-primary" : "text-slate-500 group-hover:text-slate-700")}>
                                     الكل (يعمل مع جميع الكسارات)
                                 </span>
                             </label>

                             {plants.filter(p => p.id !== 'total').map(plant => (
                                 <label key={plant.id} className="flex items-center gap-3 cursor-pointer group">
                                     <input 
                                       type="checkbox"
                                       className="w-5 h-5 rounded border-slate-300 text-brand-primary focus:ring-brand-primary cursor-pointer"
                                       checked={editPlantIds.includes(plant.id)}
                                       onChange={(e) => {
                                           if (e.target.checked) {
                                               setEditPlantIds([...editPlantIds, plant.id]);
                                           } else {
                                               setEditPlantIds(editPlantIds.filter(id => id !== plant.id));
                                           }
                                       }}
                                     />
                                     <span className={cn("font-bold text-sm transition-colors", editPlantIds.includes(plant.id) ? "text-brand-primary" : "text-slate-500 group-hover:text-slate-700")}>
                                         {plant.name}
                                     </span>
                                 </label>
                             ))}
                         </div>
                         <p className="text-[10px] font-bold text-slate-400">في حال عدم اختيار أي كسارة، سيظهر العميل في جميع الكسارات تلقائياً.</p>
                     </div>

                     <div className="flex gap-3 pt-2">
                         <Button onClick={handleUpdateName} className="flex-1 font-bold h-12 text-lg">حفظ البيانات</Button>
                         <Button onClick={() => setEditingCustomer(null)} variant="outline" className="flex-1 font-bold h-12">إلغاء</Button>
                     </div>
                 </div>
             </Card>
        </div>
      )}
    </div>
  );
}
