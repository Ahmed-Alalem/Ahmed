import React, { useEffect, useState, useMemo } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { Card, Button, Input, Label, cn, PlantBadge, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { Sale, Expense } from '../types';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area,
  Legend
} from 'recharts';
import { Calendar, Download, TrendingUp, Wallet, ArrowDownCircle, ArrowUpCircle, Calculator, BadgeCheck, BarChart3, User, ArrowRight, FileText } from 'lucide-react';
import { format, isWithinInterval, parseISO, startOfMonth, subMonths } from 'date-fns';
import { exportMultiSheetExcel } from '../lib/excelExport';

type DetailCategory = 
  | 'cashSales' | 'cashReceipts' | 'boxAdditions' 
  | 'cashExpenses' | 'adminWithdrawals' | 'netCash'
  | 'grossRevenue' | 'tax' | 'operatingExpenses' | 'netProfit'
  | 'ownerWithdrawals' | 'ownerDeposits';

export default function FinancialReports() {
  const { activePlant, plants } = usePlants();
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailView, setDetailView] = useState<{ category: DetailCategory, title: string } | null>(null);
  
  const [dateRange, setDateRange] = useState({
    start: format(startOfMonth(new Date()), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  const parseDateSafely = (val: any) => {
    if (!val) return new Date(0);
    if (typeof val.toDate === 'function') return val.toDate();
    if (val.seconds) return new Date(val.seconds * 1000);
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? new Date(0) : parsed;
  };

  useEffect(() => {
    if (!activePlant) return;

    const qSales = activePlant?.id === 'total' 
      ? collection(db, 'sales')
      : query(collection(db, 'sales'), where('plantId', '==', activePlant.id));
    const unsubscribeSales = onSnapshot(qSales, (snapshot) => {
      setSales(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Sale)));
    });

    const qExpenses = activePlant?.id === 'total'
      ? collection(db, 'expenses')
      : query(collection(db, 'expenses'), where('plantId', '==', activePlant.id));
    const unsubscribeExpenses = onSnapshot(qExpenses, (snapshot) => {
      setExpenses(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Expense)));
      setLoading(false);
    });

    return () => {
      unsubscribeSales();
      unsubscribeExpenses();
    };
  }, [activePlant]);

  const financialStats = useMemo(() => {
    const sDate = parseISO(dateRange.start);
    const eDate = parseISO(dateRange.end);
    
    const start = isNaN(sDate.getTime()) ? startOfMonth(new Date()) : sDate;
    const end = isNaN(eDate.getTime()) ? new Date() : eDate;
    end.setHours(23, 59, 59, 999);

    const filteredSales = sales.filter(s => {
      const d = parseDateSafely(s.date);
      return d >= start && d <= end;
    });

    const filteredExpenses = expenses.filter(e => {
      const d = parseDateSafely(e.date);
      return d >= start && d <= end;
    });

    // 1. حسابات الصندوق (التدفق النقدي) Cash Flow
    
    // المقبوضات النقدية 
    const cashSales = filteredSales.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'تسوية صندوق (إضافة)' && s.materialType !== 'قيد تسوية حساب (يدوي)');
    const cashReceipts = filteredSales.filter(s => s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Cash' && s.receivedAt !== 'External');
    const boxAdditions = filteredSales.filter(s => s.materialType === 'تسوية صندوق (إضافة)');
    
    const totalCashSalesIn = cashSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalCashReceiptsIn = cashReceipts.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalBoxAdditionsIn = boxAdditions.reduce((acc, s) => acc + s.totalAmount, 0);
    
    const totalCashIn = totalCashSalesIn + totalCashReceiptsIn + totalBoxAdditionsIn;

    // المدفوعات النقدية 
    // استبعاد الحوالات البنكية للموردين، واستبعاد مشتريات المندوبين من عهدهم (إلا إذا كانت المصروفات المسجلة هنا هي نقداً من الصندوق)
    const cashExpenses = filteredExpenses.filter(e => e.category !== 'سحب مبالغ للإدارة (تسوية)' && e.category !== 'سداد مورد (حوالة بنكية)' && (!e.representativeId || e.category === 'تغذية عهدة مندوب'));
    const boxWithdrawals = filteredExpenses.filter(e => e.category === 'سحب مبالغ للإدارة (تسوية)');
    
    const totalCashExpensesOut = cashExpenses.reduce((acc, e) => acc + e.amount, 0);
    const totalBoxWithdrawalsOut = boxWithdrawals.reduce((acc, e) => acc + e.amount, 0);

    const totalCashOut = totalCashExpensesOut + totalBoxWithdrawalsOut;
    
    const netCashBalance = totalCashIn - totalCashOut;

    // --- حسابات المالك المباشرة (خارج الصندوق المحاسبي) ---
    // أي مبالغ استلمت خارجياً (حوالات أو كاش خارجي) تعتبر بحوزة المالك وتضاف لمسحوباته
    const externalReceipts = filteredSales.filter(s => s.materialType === 'تحصيل نقدي (سند قبض)' && s.receivedAt === 'External');
    const totalExternalReceiptsOut = externalReceipts.reduce((acc, s) => acc + s.totalAmount, 0);

    const bankTransferSales = filteredSales.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Transfer');
    const totalBankTransfersOut = bankTransferSales.reduce((acc, s) => acc + s.totalAmount, 0);

    const bankVendorPayments = filteredExpenses.filter(e => e.category === 'سداد مورد (حوالة بنكية)');
    const totalBankVendorPaymentsOut = bankVendorPayments.reduce((acc, e) => acc + e.amount, 0);

    // إجمالي مسحوبات المالك = السحب من الدرج + التحصيل الخارجي + مبيعات الحوالات - سداد الموردين حوالات
    const totalOwnerWithdrawals = totalBoxWithdrawalsOut + totalExternalReceiptsOut + totalBankTransfersOut - totalBankVendorPaymentsOut;

    // 2. إجمالي الإيرادات (الأرباح والخسائر) Income Statement
    // نستثني سندات القبض وتسويات الدفع المقدم وتسوية الصندوق (لأنها ليست مبيعات بضاعة)
    const salesOnly = filteredSales.filter(s => {
          const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
          const isBoxAdd = s.materialType === 'تسوية صندوق (إضافة)';
          const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
          return !isReceipt && !isBoxAdd && !isCreditAdjustment;
    });

    const totalGrossRevenue = salesOnly.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalNetRevenue = salesOnly.reduce((acc, s) => acc + (s.subTotal !== undefined ? s.subTotal : s.totalAmount), 0);
    const totalTax = salesOnly.reduce((acc, s) => acc + (s.taxAmount || 0), 0);

    // مصروفات التشغيل (استبعاد المسحوبات الإدارية وتغذية العهد لأن التغذية أصل وليست مصروف)
    const operationalExpenses = filteredExpenses.filter(e => e.category !== 'سحب مبالغ للإدارة (تسوية)' && e.category !== 'تغذية عهدة مندوب');
    const totalOperatingExpenses = operationalExpenses.reduce((acc, e) => acc + e.amount, 0);
    
    const netProfit = totalNetRevenue - totalOperatingExpenses; // الربح الصافي

    // تجميع البيانات للرسم البياني (حسب اليوم)
    const dailyMap: Record<string, { date: string, sales: number, expenses: number }> = {};
    
    let current = new Date(start);
    let limit = 0;
    while (current <= end && limit < 366) {
      const key = format(current, 'yyyy-MM-dd');
      dailyMap[key] = { date: format(current, 'MM/dd'), sales: 0, expenses: 0 };
      current.setDate(current.getDate() + 1);
      limit++;
    }

    salesOnly.forEach(s => {
      const d = parseDateSafely(s.date);
      const key = format(d, 'yyyy-MM-dd');
      if (dailyMap[key]) dailyMap[key].sales += (s.subTotal !== undefined ? s.subTotal : s.totalAmount);
    });

    operationalExpenses.forEach(e => {
      const d = parseDateSafely(e.date);
      const key = format(d, 'yyyy-MM-dd');
      if (dailyMap[key]) dailyMap[key].expenses += e.amount;
    });

    const chartData = Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalCashIn,
      totalCashSalesIn,
      totalCashReceiptsIn,
      totalBoxAdditionsIn,
      totalCashOut,
      totalCashExpensesOut,
      totalBoxWithdrawalsOut,
      netCashBalance,

      totalRevenue: totalNetRevenue,
      totalGrossRevenue,
      totalTax,
      totalOperatingExpenses,
      netProfit,
      totalOwnerWithdrawals,
      
      filteredSales,
      filteredExpenses,
      chartData
    };
  }, [sales, expenses, dateRange]);

  const handleExportExcel = () => {
    const sData = financialStats.filteredSales.map(s => ({
      'التاريخ': s.date?.toDate ? s.date.toDate().toLocaleString('ar-SA') : '',
      'الكسارة': plants.find(p => p.id === s.plantId)?.name || '',
      'البيان': s.materialType,
      'الكمية': s.quantityM3,
      'الإجمالي': s.totalAmount,
      'العميل': s.customerName,
      'المسؤول': s.recordedBy
    }));

    const eData = financialStats.filteredExpenses.map(e => ({
      'التاريخ': e.date?.toDate ? e.date.toDate().toLocaleString('ar-SA') : '',
      'الكسارة': plants.find(p => p.id === e.plantId)?.name || '',
      'البيان': e.description,
      'المبلغ': e.amount,
      'الفئة': e.category,
      'المستلم': e.recipient
    }));

    exportMultiSheetExcel([
      { data: sData, sheetName: 'المبيعات' },
      { data: eData, sheetName: 'المصروفات' }
    ], `التقرير_المالي_${dateRange.start}_إلى_${dateRange.end}`);
  };

  if (loading) return <div className="p-8 text-center font-bold">جاري تحميل البيانات المالية...</div>;

  const renderDetailView = () => {
    if (!detailView) return null;

    let items: (Sale | Expense)[] = [];
    const { category } = detailView;

    if (category === 'cashSales') {
      items = financialStats.filteredSales.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'تسوية صندوق (إضافة)' && s.materialType !== 'قيد تسوية حساب (يدوي)');
    } else if (category === 'cashReceipts') {
      items = financialStats.filteredSales.filter(s => s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Cash' && s.receivedAt !== 'External');
    } else if (category === 'boxAdditions' || category === 'ownerDeposits') {
      items = financialStats.filteredSales.filter(s => s.materialType === 'تسوية صندوق (إضافة)');
    } else if (category === 'cashExpenses') {
      items = financialStats.filteredExpenses.filter(e => e.category !== 'سحب مبالغ للإدارة (تسوية)' && e.category !== 'سداد مورد (حوالة بنكية)' && (!e.representativeId || e.category === 'تغذية عهدة مندوب'));
    } else if (category === 'adminWithdrawals') {
      items = financialStats.filteredExpenses.filter(e => e.category === 'سحب مبالغ للإدارة (تسوية)');
    } else if (category === 'netCash') {
      // Show all box movements
      const salesItems = financialStats.filteredSales.filter(s => 
        (s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)') ||
        (s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Cash' && s.receivedAt !== 'External') ||
        (s.materialType === 'تسوية صندوق (إضافة)')
      );
      const expenseItems = financialStats.filteredExpenses.filter(e => e.category !== 'سداد مورد (حوالة بنكية)' && (!e.representativeId || e.category === 'تغذية عهدة مندوب' || e.category === 'سحب مبالغ للإدارة (تسوية)'));
      items = [...salesItems, ...expenseItems];
    } else if (category === 'grossRevenue') {
      items = financialStats.filteredSales.filter(s => {
          const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
          const isBoxAdd = s.materialType === 'تسوية صندوق (إضافة)';
          const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
          return !isReceipt && !isBoxAdd && !isCreditAdjustment;
      });
    } else if (category === 'tax') {
      items = financialStats.filteredSales.filter(s => (s.taxAmount || 0) > 0);
    } else if (category === 'operatingExpenses') {
      items = financialStats.filteredExpenses.filter(e => e.category !== 'سحب مبالغ للإدارة (تسوية)' && e.category !== 'تغذية عهدة مندوب');
    } else if (category === 'ownerWithdrawals') {
      const withdrawals = financialStats.filteredExpenses.filter(e => e.category === 'سحب مبالغ للإدارة (تسوية)');
      const externalReceipts = financialStats.filteredSales.filter(s => s.materialType === 'تحصيل نقدي (سند قبض)' && s.receivedAt === 'External');
      const bankTransfers = financialStats.filteredSales.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Transfer');
      const bankVendorPayments = financialStats.filteredExpenses.filter(e => e.category === 'سداد مورد (حوالة بنكية)');
      items = [...withdrawals, ...externalReceipts, ...bankTransfers, ...bankVendorPayments];
    }

    const sortedItems = items.sort((a, b) => {
      const da = parseDateSafely(a.date);
      const db = parseDateSafely(b.date);
      return db.getTime() - da.getTime();
    });

    return (
      <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={() => setDetailView(null)} className="rounded-full w-10 h-10 p-0 hover:bg-slate-100 border-2">
            <ArrowRight className="w-5 h-5" />
          </Button>
          <div>
            <h2 className="text-3xl font-black text-slate-800">{detailView.title}</h2>
            <p className="text-slate-500 font-bold">تفاصيل العمليات للفترة المحددة</p>
          </div>
        </div>

        <Card className="overflow-hidden border-2 border-slate-200">
          <div className="overflow-x-auto">
            <Table>
              <Thead>
                <Tr className="bg-slate-50 font-black">
                  <Th className="text-right">التاريخ</Th>
                  <Th className="text-right">البيان / الفئة</Th>
                  <Th className="text-right">الجهة / العميل</Th>
                  <Th className="text-right">النوع</Th>
                  <Th className="text-right">المبلغ</Th>
                  <Th className="text-right">المسؤول</Th>
                </Tr>
              </Thead>
              <Tbody>
                {sortedItems.length === 0 ? (
                  <Tr>
                    <Td colSpan={6} className="text-center py-12 text-slate-400 font-bold">لاتوجد عمليات مسجلة في هذا القسم خلال هذه الفترة</Td>
                  </Tr>
                ) : (
                  sortedItems.map((item, idx) => {
                    const isSale = (item as any).materialType !== undefined;
                    let amount = isSale ? (item as any).totalAmount : (item as any).amount;
                    const description = isSale ? (item as any).materialType : (item as any).description;
                    const entity = isSale ? (item as any).customerName : ((item as any).recipient || (item as any).category);
                    
                    // Context-aware amount
                    if (category === 'tax' && isSale) {
                      amount = (item as any).taxAmount || 0;
                    } else if (category === 'grossRevenue' && isSale) {
                      amount = (item as any).subTotal !== undefined ? (item as any).subTotal : (item as any).totalAmount;
                    }
                    
                    // Specific logic for Owner Withdrawals to show what kind of item it is
                    let typeTag = isSale ? 'مبيعات / تحصيل' : 'مصروفات / سحب';
                    let typeColor = isSale ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700';

                    if (category === 'ownerWithdrawals') {
                      if (isSale && (item as any).materialType === 'تحصيل نقدي (سند قبض)') {
                        typeTag = 'تحصيل خارجي';
                        typeColor = 'bg-amber-100 text-amber-700';
                      } else if (isSale) {
                        typeTag = 'مبيعات حوالة';
                        typeColor = 'bg-indigo-100 text-indigo-700';
                      } else if ((item as any).category === 'سحب مبالغ للإدارة (تسوية)') {
                        typeTag = 'سحب إداري';
                        typeColor = 'bg-rose-100 text-rose-700';
                      } else if ((item as any).category === 'سداد مورد (حوالة بنكية)') {
                        typeTag = 'سداد مورد (حوالة)';
                        typeColor = 'bg-slate-100 text-slate-700';
                      }
                    }

                    return (
                      <Tr key={idx} className="hover:bg-slate-50 transition-colors">
                        <Td className="font-bold text-slate-500">
                          {item.date?.toDate ? format(item.date.toDate(), 'yyyy/MM/dd HH:mm') : '-'}
                        </Td>
                        <Td className="font-black text-slate-800">{description}</Td>
                        <Td className="font-bold text-slate-600">{entity}</Td>
                        <Td>
                          <span className={cn("px-2 py-1 rounded text-[10px] font-black", typeColor)}>
                            {typeTag}
                          </span>
                        </Td>
                        <Td className={cn("font-black text-lg", (isSale || category === 'ownerDeposits') && category !== 'ownerWithdrawals' ? "text-emerald-600" : "text-rose-600")}>
                          {category === 'ownerWithdrawals' && (item as any).category === 'سداد مورد (حوالة بنكية)' ? '-' : ''}
                          {formatCurrency(amount)}
                        </Td>
                        <Td className="text-xs font-bold text-slate-400">{item.recordedBy}</Td>
                      </Tr>
                    );
                  })
                )}
              </Tbody>
            </Table>
          </div>
        </Card>
      </div>
    );
  };

  return (
    <div className="space-y-8 pb-12" dir="rtl">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl font-black text-brand-primary">التفاصيل المالية التاريخية</h1>
          <p className="text-slate-400 font-bold mt-1">متابعة الأرباح، المصروفات، والإيرادات عبر فترات زمنية مخصصة</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
            <div className="flex items-center gap-2 bg-white p-2 rounded-xl border border-slate-200">
                <Calendar className="w-4 h-4 text-slate-400" />
                <input 
                    type="date" 
                    value={dateRange.start}
                    onChange={e => setDateRange({...dateRange, start: e.target.value})}
                    className="bg-transparent border-none font-bold text-sm outline-none cursor-pointer"
                />
                <span className="text-slate-300">إلى</span>
                <input 
                    type="date" 
                    value={dateRange.end}
                    onChange={e => setDateRange({...dateRange, end: e.target.value})}
                    className="bg-transparent border-none font-bold text-sm outline-none cursor-pointer"
                />
            </div>
            <Button onClick={handleExportExcel} variant="outline" className="gap-2 font-bold border-2 border-slate-200 hover:bg-slate-50">
                <Download className="w-4 h-4" /> تصدير التقرير
            </Button>
        </div>
      </div>

      {detailView ? renderDetailView() : (
        <>
          {/* 1. التدفق النقدي (حركة الصندوق الفعلي) */}
          <div className="mb-8">
          <h2 className="text-2xl font-black text-slate-800 mb-4 flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-600" /> التدفق المالي والصندوق (Cash Flow)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card 
                onClick={() => setDetailView({ category: 'cashSales', title: 'إجمالي النقد الداخل للصندوق' })}
                className="p-6 border-2 border-emerald-100 bg-emerald-50 text-emerald-900 space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70 text-emerald-700">إجمالي النقد الداخل للصندوق</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.totalCashIn)}</h3>
                    </div>
                    <div className="bg-emerald-200 p-2 rounded-lg group-hover:bg-emerald-300 transition-colors">
                        <ArrowUpCircle className="w-6 h-6 text-emerald-700" />
                    </div>
                </div>
                <div className="pt-2 border-t border-emerald-200/50 space-y-1">
                    <div className="flex justify-between text-xs font-bold text-emerald-600">
                        <span>المبيعات النقدية:</span>
                        <span>{formatCurrency(financialStats.totalCashSalesIn)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-emerald-600">
                        <span>تحصيلات العملاء الكاش:</span>
                        <span>{formatCurrency(financialStats.totalCashReceiptsIn)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-emerald-600">
                        <span>تغذية الصندوق (من المالك):</span>
                        <span>{formatCurrency(financialStats.totalBoxAdditionsIn)}</span>
                    </div>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'cashExpenses', title: 'إجمالي النقد الخارج من الصندوق' })}
                className="p-6 border-2 border-rose-100 bg-rose-50 text-rose-900 space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70 text-rose-700">إجمالي النقد الخارج من الصندوق</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.totalCashOut)}</h3>
                    </div>
                    <div className="bg-rose-200 p-2 rounded-lg group-hover:bg-rose-300 transition-colors">
                        <ArrowDownCircle className="w-6 h-6 text-rose-700" />
                    </div>
                </div>
                <div className="pt-2 border-t border-rose-200/50 space-y-1">
                    <div className="flex justify-between text-xs font-bold text-rose-600">
                        <span>المصروفات النقدية والموردين:</span>
                        <span>{formatCurrency(financialStats.totalCashExpensesOut)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-rose-600">
                        <span>مسحوبات الإدارة (أرباح):</span>
                        <span>{formatCurrency(financialStats.totalBoxWithdrawalsOut)}</span>
                    </div>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'netCash', title: 'الرصيد النقدي المتبقي (الصندوق)' })}
                className={cn(
                    "p-6 border-2 space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group",
                    financialStats.netCashBalance >= 0 
                      ? "border-blue-100 bg-blue-50 text-blue-900" 
                      : "border-orange-100 bg-orange-50 text-orange-900"
                )}
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">الرصيد النقدي المتبقي بالصندوق</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.netCashBalance)}</h3>
                    </div>
                    <div className={cn("p-2 rounded-lg group-hover:bg-opacity-80 transition-colors", financialStats.netCashBalance >= 0 ? "bg-blue-200" : "bg-orange-200")}>
                        <Wallet className={cn("w-6 h-6", financialStats.netCashBalance >= 0 ? "text-blue-700" : "text-orange-700")} />
                    </div>
                </div>
                <div className={cn("pt-2 border-t text-xs font-bold flex items-center gap-2", financialStats.netCashBalance >= 0 ? "border-blue-200/50 text-blue-600" : "border-orange-200/50 text-orange-600")}>
                    <BadgeCheck className="w-4 h-4" />
                    <span>الكاش الفعلي المفترض وجوده بالدرج</span>
                </div>
            </Card>
          </div>
      </div>

      {/* 2. الأرباح والخسائر (Income Statement) */}
      <div className="mb-8">
          <h2 className="text-2xl font-black text-slate-800 mb-4 flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-indigo-600" /> قائمة الدخل (P&L) - شامل الآجل
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card 
                onClick={() => setDetailView({ category: 'grossRevenue', title: 'إجمالي المبيعات والآجل' })}
                className="p-6 border-none bg-indigo-600 text-white space-y-4 shadow-xl shadow-indigo-600/20 cursor-pointer hover:scale-[1.02] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">إجمالي المبيعات (بدون الضريبة)</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.totalRevenue)}</h3>
                    </div>
                    <div className="bg-white/20 p-2 rounded-lg group-hover:bg-white/30 transition-colors">
                        <TrendingUp className="w-6 h-6" />
                    </div>
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-xs font-bold">
                    <ArrowUpCircle className="w-4 h-4 text-emerald-400" />
                    <span>قيمة المبيعات الكاش والآجل معاً</span>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'tax', title: 'إجمالي ضريبة الـ VAT' })}
                className="p-6 border-none bg-slate-800 text-white space-y-4 shadow-xl shadow-slate-800/20 cursor-pointer hover:scale-[1.02] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">إجمالي ضريبة الـ VAT (15%)</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.totalTax)}</h3>
                    </div>
                    <div className="bg-white/20 p-2 rounded-lg group-hover:bg-white/30 transition-colors">
                        <Calculator className="w-6 h-6" />
                    </div>
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-xs font-bold">
                    <BadgeCheck className="w-4 h-4 text-slate-400" />
                    <span>جاهزة للإقرار الضريبي</span>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'operatingExpenses', title: 'المصروفات التشغيلية' })}
                className="p-6 border-none bg-rose-600 text-white space-y-4 shadow-xl shadow-rose-600/20 cursor-pointer hover:scale-[1.02] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">المصروفات التشغيلية</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.totalOperatingExpenses)}</h3>
                    </div>
                    <div className="bg-white/20 p-2 rounded-lg group-hover:bg-white/30 transition-colors">
                        <Wallet className="w-6 h-6" />
                    </div>
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-xs font-bold">
                    <ArrowDownCircle className="w-4 h-4 text-rose-200" />
                    <span>الرواتب والمصروفات، بدون المسحوبات</span>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'netProfit', title: 'صافي الربح التشغيلي' })}
                className={cn(
                    "p-6 border-none text-white space-y-4 shadow-xl cursor-pointer hover:scale-[1.02] transition-all group",
                    financialStats.netProfit >= 0 
                        ? "bg-emerald-600 shadow-emerald-600/20" 
                        : "bg-orange-600 shadow-orange-600/20"
                )}
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">صافي الأرباح التشغيلية</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">{formatCurrency(financialStats.netProfit)}</h3>
                    </div>
                    <div className="bg-white/20 p-2 rounded-lg group-hover:bg-white/30 transition-colors">
                        <BadgeCheck className="w-6 h-6" />
                    </div>
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-xs font-bold">
                    <TrendingUp className="w-4 h-4 font-mono" />
                    <span>(المبيعات - المصروفات التشغيلية)</span>
                </div>
            </Card>
          </div>
      </div>

      {/* 3. حساب جاري المالك (Owner's Equity) */}
      <div className="mb-8">
          <h2 className="text-2xl font-black text-slate-800 mb-4 flex items-center gap-2">
            <User className="w-6 h-6 text-amber-600" /> حساب جاري المالك (Owner's Equity)
          </h2>
          <p className="text-sm text-slate-500 mb-4 font-bold">بما أنها منشأة فردية، هذا القسم يلخص حقوقك المالية الناتجة عن أرباح الشركة مضافاً إليها ما قمت بضخه من أموالك الخاصة واستبعاد ما قمت بسحبه.</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card 
                onClick={() => setDetailView({ category: 'netProfit', title: 'صافي أرباح الفترة' })}
                className="p-6 border-2 border-slate-100 bg-white space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70 text-slate-600">صافي أرباح الفترة (Net Profit)</p>
                        <h3 className="text-2xl font-black mt-1 text-slate-800 leading-none">{formatCurrency(financialStats.netProfit)}</h3>
                    </div>
                    <div className="bg-slate-100 p-2 rounded-lg group-hover:bg-slate-200 transition-colors">
                        <TrendingUp className="w-5 h-5 text-slate-600" />
                    </div>
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-xs font-bold text-slate-500">
                    <span>(الأرباح التشغيلية المحققة)</span>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'ownerDeposits', title: 'إيداعات المالك الشخصية' })}
                className="p-6 border-2 border-emerald-100 bg-emerald-50 space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70 text-emerald-700">إيداعات المالك (تمويل شخصي)</p>
                        <h3 className="text-2xl font-black mt-1 text-emerald-900 leading-none">{formatCurrency(financialStats.totalBoxAdditionsIn)}</h3>
                    </div>
                    <div className="bg-emerald-200 p-2 rounded-lg group-hover:bg-emerald-300 transition-colors">
                        <ArrowUpCircle className="w-5 h-5 text-emerald-700" />
                    </div>
                </div>
                <div className="pt-2 border-t border-emerald-200/50 flex items-center gap-2 text-xs font-bold text-emerald-600">
                    <span>(تمويل للصندوق من حسابك الخاص)</span>
                </div>
            </Card>

            <Card 
                onClick={() => setDetailView({ category: 'ownerWithdrawals', title: 'تفاصيل مسحوبات المالك' })}
                className="p-6 border-2 border-rose-100 bg-rose-50 space-y-4 shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group"
            >
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70 text-rose-700">مسحوبات المالك (أرباح وحوالات)</p>
                        <h3 className="text-2xl font-black mt-1 text-rose-900 leading-none">{formatCurrency(financialStats.totalOwnerWithdrawals)}</h3>
                    </div>
                    <div className="bg-rose-200 p-2 rounded-lg group-hover:bg-rose-300 transition-colors">
                        <ArrowDownCircle className="w-5 h-5 text-rose-700" />
                    </div>
                </div>
                <div className="pt-2 border-t border-rose-200/50 flex flex-col gap-1 text-[11px] font-bold text-rose-600">
                    <span>(يشمل مسحوبات درج + استلام خارجي + مبيعات حوالات للمالك)</span>
                </div>
            </Card>

            <Card className={cn(
                "p-6 border-2 space-y-4 shadow-sm",
                (financialStats.netProfit + financialStats.totalBoxAdditionsIn - financialStats.totalOwnerWithdrawals) >= 0 
                    ? "border-amber-200 bg-amber-50 text-amber-900" 
                    : "border-red-200 bg-red-50 text-red-900"
            )}>
                <div className="flex justify-between items-start">
                    <div>
                        <p className="text-sm font-bold opacity-70">إجمالي حقوق المالك (استحقاقك)</p>
                        <h3 className="text-3xl font-black mt-1 leading-none">
                          {formatCurrency(financialStats.netProfit + financialStats.totalBoxAdditionsIn - financialStats.totalOwnerWithdrawals)}
                        </h3>
                    </div>
                    <div className={cn("p-2 rounded-lg", (financialStats.netProfit + financialStats.totalBoxAdditionsIn - financialStats.totalOwnerWithdrawals) >= 0 ? "bg-amber-200" : "bg-red-200")}>
                        <User className={cn("w-6 h-6", (financialStats.netProfit + financialStats.totalBoxAdditionsIn - financialStats.totalOwnerWithdrawals) >= 0 ? "text-amber-700" : "text-red-700")} />
                    </div>
                </div>
                <div className={cn("pt-2 border-t text-xs font-bold flex items-center gap-2", (financialStats.netProfit + financialStats.totalBoxAdditionsIn - financialStats.totalOwnerWithdrawals) >= 0 ? "border-amber-200/50 text-amber-700" : "border-red-200/50 text-red-700")}>
                    <BadgeCheck className="w-4 h-4" />
                    <span>= الأرباح + الإيداعات - مسحوبات المالك</span>
                </div>
            </Card>
          </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
            <h3 className="text-lg font-black text-brand-primary mb-6 flex items-center gap-2">
                <BarChart3 className="w-5 h-5" /> مقارنة المبيعات والمصروفات اليومية
            </h3>
            <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={financialStats.chartData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#94a3b8' }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#94a3b8' }} />
                        <Tooltip 
                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', direction: 'rtl' }}
                            itemStyle={{ fontWeight: 'bold', fontSize: '12px' }}
                        />
                        <Legend iconType="circle" />
                        <Bar dataKey="sales" name="المبيعات" fill="#2563eb" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expenses" name="المصروفات" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </Card>

        <Card className="p-6">
            <h3 className="text-lg font-black text-brand-primary mb-6 flex items-center gap-2">
                <TrendingUp className="w-5 h-5" /> منحنى الربحية التراكمي
            </h3>
            <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={financialStats.chartData}>
                        <defs>
                            <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#059669" stopOpacity={0.1}/>
                                <stop offset="95%" stopColor="#059669" stopOpacity={0}/>
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#94a3b8' }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#94a3b8' }} />
                        <Tooltip 
                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', direction: 'rtl' }}
                            itemStyle={{ fontWeight: 'bold', fontSize: '12px' }}
                        />
                        <Area 
                            type="monotone" 
                            dataKey={(d) => d.sales - d.expenses} 
                            name="الربح اليومي" 
                            stroke="#059669" 
                            strokeWidth={3}
                            fillOpacity={1} 
                            fill="url(#colorProfit)" 
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </Card>
      </div>

      {/* Transaction Details */}
      <Card className="overflow-hidden border-slate-200">
        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <h3 className="text-lg font-black text-brand-primary">سجل العمليات خلال الفترة المحددة</h3>
        </div>
        <div className="overflow-x-auto">
            <Table>
                <Thead>
                    <Tr>
                        <Th>الكسارة</Th>
                        <Th>التاريخ</Th>
                        <Th>النوع</Th>
                        <Th>البيان / المصلحة</Th>
                        <Th>المدين (مباع)</Th>
                        <Th>الدائن (مصروف)</Th>
                        <Th>الموظف المسؤول</Th>
                    </Tr>
                </Thead>
                <Tbody>
                    {[...financialStats.filteredSales, ...financialStats.filteredExpenses]
                        .filter(f => (f as any).materialType !== 'تحصيل نقدي (سند قبض)')
                        .sort((a,b) => {
                            const da = parseDateSafely(a.date);
                            const db = parseDateSafely(b.date);
                            return db.getTime() - da.getTime();
                        })
                        .map((item, idx) => {
                            const isSale = (item as any).materialType !== undefined;
                            const itemPlant = plants.find(p => p.id === item.plantId);
                            return (
                                <Tr key={idx}>
                                    <Td>
                                        {itemPlant && <PlantBadge plantId={itemPlant.id} name={itemPlant.name} />}
                                    </Td>
                                    <Td className="font-bold text-slate-500">
                                        {item.date?.toDate ? format(item.date.toDate(), 'yyyy/MM/dd HH:mm') : '-'}
                                    </Td>
                                    <Td>
                                        <span className={cn(
                                            "px-2 py-1 rounded text-[10px] font-black",
                                            isSale ? "bg-blue-100 text-blue-700" : "bg-rose-100 text-rose-700"
                                        )}>
                                            {isSale ? 'مبيعات' : 'مصروفات'}
                                        </span>
                                    </Td>
                                    <Td className="font-black text-slate-800">
                                        {isSale ? (item as any).materialType : (item as any).description}
                                        {isSale && <span className="text-[10px] font-bold text-slate-400 mr-2">({(item as any).customerName})</span>}
                                    </Td>
                                    <Td className="font-bold text-emerald-600">
                                        {isSale ? formatCurrency((item as any).totalAmount || 0) : '-'}
                                    </Td>
                                    <Td className="font-bold text-rose-600">
                                        {!isSale ? formatCurrency((item as any).amount || 0) : '-'}
                                    </Td>
                                    <Td className="text-xs font-bold text-slate-400">
                                        {item.recordedBy}
                                    </Td>
                                </Tr>
                            );
                        })
                    }
                </Tbody>
            </Table>
        </div>
      </Card>
      </>
      )}
    </div>
  );
}
