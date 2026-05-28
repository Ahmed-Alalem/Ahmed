import { useState, useMemo, useRef, useEffect } from 'react';
import { format } from 'date-fns';
import { Card, Button, cn, Label, Input, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { Sale, Customer } from '../types';
import { ArrowRight, Share2, Search, X, Plus, Trash2, Edit2, Calculator, Calendar } from 'lucide-react';
import { parseISO, startOfWeek, endOfWeek, startOfMonth, endOfMonth, isWithinInterval } from 'date-fns';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { exportMultiSheetExcel } from '../lib/excelExport';
import { generateCustomExcel } from '../lib/customExcelExport';
import { MATERIAL_TYPES } from '../constants';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, getDocs, doc, deleteDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { useAuth } from '../components/AuthProvider';
import { Download } from 'lucide-react';

type DateFilter = 'all' | 'today' | 'week' | 'month' | 'custom';
export default function CustomerProfile({ name, onBack }: { name: string, onBack: () => void }) {
  const { activePlant } = usePlants();
  const { profile, user } = useAuth();
  const isOwner = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [receivedAt, setReceivedAt] = useState<'Plant' | 'External'>('Plant');
  const [currentPaymentMethod, setCurrentPaymentMethod] = useState<'Cash' | 'Transfer'>('Cash');
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [loadingPayment, setLoadingPayment] = useState(false);
  const printableAreaRef = useRef<HTMLDivElement>(null);

  // Edit States
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [saleEditForm, setSaleEditForm] = useState<Partial<Sale>>({});
  const [isUpdating, setIsUpdating] = useState(false);
  const [customerDoc, setCustomerDoc] = useState<Customer | null>(null);

  useEffect(() => {
    if (name === "عملاء الكاش") return;
    const q = query(collection(db, 'customers'), where('name', '==', name));
    const unsub = onSnapshot(q, (snap) => {
      if (!snap.empty) {
        setCustomerDoc({ id: snap.docs[0].id, ...snap.docs[0].data() } as Customer);
      }
    });
    return () => unsub();
  }, [name]);

  useEffect(() => {
    if (!activePlant) return;

    if (name === "عملاء الكاش") {
        let isMounted = true;
        let unsubscribeSales: any = null;
        let unsubscribeCustomers: any = null;

        unsubscribeCustomers = onSnapshot(collection(db, 'customers'), (custSnap) => {
            const formalNames = new Set(custSnap.docs.map(d => d.data().name));
            const q = activePlant.id === 'total' 
              ? collection(db, 'sales') 
              : query(collection(db, 'sales'), where('plantId', '==', activePlant.id));
            
            if (unsubscribeSales) unsubscribeSales();

            unsubscribeSales = onSnapshot(q, (snapshot) => {
                if (!isMounted) return;
                const allSales = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data({ serverTimestamps: 'estimate' }) } as Sale));
                // Only keep sales that don't match formal customers and are not box adjustments
                const cashGroupSales = allSales.filter(s => !formalNames.has(s.customerName) && s.materialType !== 'تسوية صندوق (إضافة)');
                setSales(cashGroupSales);
                setLoading(false);
            });
        });

        return () => {
            isMounted = false;
            if (unsubscribeSales) unsubscribeSales();
            if (unsubscribeCustomers) unsubscribeCustomers();
        };
    } else {
        const q = activePlant.id === 'total'
          ? query(collection(db, 'sales'), where('customerName', '==', name))
          : query(collection(db, 'sales'), where('plantId', '==', activePlant.id), where('customerName', '==', name));

        const unsubscribe = onSnapshot(q, (snapshot) => {
          setSales(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data({ serverTimestamps: 'estimate' }) } as Sale)));
          setLoading(false);
        });

        return unsubscribe;
    }
  }, [activePlant, name]);

  const handleRecordPayment = async () => {
      if (!paymentAmount || isNaN(parseFloat(paymentAmount)) || !activePlant) return;
      
      // التفتيش المحاسبي: الحوالة البنكية لا تدخل في عهدة المحاسب داخل الكسارة
      if (currentPaymentMethod === 'Transfer' && receivedAt === 'Plant') {
          alert("خطأ منطقي: الحوالة البنكية لا يمكن استلامها عيناً داخل الكسارة (عهدة المحاسب). يرجى اختيار 'استلام خارجي / حوالة' لتصحيح القيد.");
          return;
      }

      // التحقق من الحقول الإجبارية
      if (currentPaymentMethod === 'Cash' && !recipientName.trim()) {
          alert("يرجى كتابة اسم المستلم.");
          return;
      }

      if (currentPaymentMethod === 'Transfer' && !bankAccountName.trim()) {
          alert("عند الحوالة البنكية، يجب كتابة اسم الحساب الذي تم التحويل إليه.");
          return;
      }

      setLoadingPayment(true);
      try {
          await addDoc(collection(db, 'sales'), {
              customerName: name,
              totalAmount: parseFloat(paymentAmount),
              paymentType: 'Cash',
              paymentMethod: currentPaymentMethod,
              notes: paymentNotes,
              recipientName: currentPaymentMethod === 'Cash' ? recipientName : '',
              bankAccountName: currentPaymentMethod === 'Transfer' ? bankAccountName : '',
              receivedAt: receivedAt,
              materialType: 'تحصيل نقدي (سند قبض)',
              quantityM3: 0,
              pricePerM3: 0,
              trips: 0,
              date: serverTimestamp(),
              plantId: activePlant?.id === 'total' ? 'global' : activePlant?.id,
              recordedBy: profile?.email || 'Accounting'
          });
          
          setPaymentModalOpen(false);
          setPaymentAmount('');
          setPaymentNotes('');
          setRecipientName('');
          setBankAccountName('');
          setReceivedAt('Plant');
          if (receivedAt === 'External' && currentPaymentMethod === 'Cash') {
              alert(`تنبيه: تم إستلام مبلغ ${paymentAmount} ريال نقداً (استلام خارجي) بواسطة ${recipientName} بنجاح.`);
          } else {
              alert("تم تسجيل دفعة العميل بنجاح");
          }
      } catch (e) {
          console.error(e);
          alert("فشل في تسجيل الدفعة");
      } finally {
          setLoadingPayment(false);
      }
  };

  const handleExportExcel = () => {
    const sData = sortedLedgerData.map(s => ({
      'التاريخ': s.date?.toDate ? s.date.toDate().toLocaleString('ar-SA') : '',
      'البيان': s.materialType + (s.notes ? ` - ${s.notes}` : ''),
      'السيارة': s.truckNumber || '-',
      'مدين (قيمة المبيعات)': s.debit,
      'دائن (المسدد/التحصيلات)': s.credit,
      'الرصيد النهائي': s.balance,
      'طريقة الدفع / الوسيلة': s.paymentMethod === 'Cash' ? 'نقدي' : s.paymentMethod === 'Transfer' ? 'تحويل' : (s as any).paymentMethod === 'Daily' || s.paymentType?.startsWith('Daily') ? 'يومي' : 'آجل',
      'بواسطة': s.recordedBy
    }));

    exportMultiSheetExcel([
      { data: sData, sheetName: `كشف حساب ${name.substring(0, 20)}` }
    ], `كشف_حساب_${name}`);
  };

  const [isExportingToSheets, setIsExportingToSheets] = useState(false);

  const handleCopyForExcel = () => {
    const headers = ['التاريخ', 'البيان', 'السيارة', 'مدين (المبيعات)', 'دائن (التحصيلات)', 'الرصيد', 'ملاحظات/طريقة الدفع'];
    const rows = sortedLedgerData.map(s => {
      const date = s.date?.toDate ? format(s.date.toDate(), 'yyyy/MM/dd HH:mm') : '-';
      const desc = s.materialType + (s.notes ? ` - ${s.notes}` : '');
      const truck = s.truckNumber || '-';
      const debit = s.debit.toString();
      const credit = s.credit.toString();
      const balance = s.balance.toString();
      const method = s.paymentMethod === 'Cash' ? 'نقدي' : s.paymentMethod === 'Transfer' ? 'تحويل' : (s as any).paymentMethod === 'Daily' || s.paymentType?.startsWith('Daily') ? 'يومي' : 'آجل';
      return [date, desc, truck, debit, credit, balance, method].join('\t');
    });

    const tsv = [headers.join('\t'), ...rows].join('\n');
    navigator.clipboard.writeText(tsv).then(() => {
        alert("تم نسخ الجدول كشف حساب העملاء! يمكنك الآن الذهاب إلى (أي شيت محدد عندك) واختيار لصق (Paste).");
    }).catch(err => {
        alert("فشل في النسخ للحافظة.");
    });
  };

  const handleDownloadCustomExcel = async () => {
    setIsExportingToSheets(true);
    try {
      await generateCustomExcel(name, sortedLedgerData, !!customerDoc?.hasVat);
    } catch (e: any) {
      console.error(e);
      alert('فشل في إنشاء ملف الإكسيل التلقائي: ' + e.message);
    } finally {
      setIsExportingToSheets(false);
    }
  };

  const handleSharePDF = async () => {
    if (!printableAreaRef.current) return;
    
    // 1. Convert component to Image
    const canvas = await html2canvas(printableAreaRef.current, { scale: 2 });
    const imgData = canvas.toDataURL('image/png');
    
    // 2. Convert Image to PDF
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    
    // 3. Create PDF Blob
    const pdfBlob = pdf.output('blob');
    const file = new File([pdfBlob], `كشف_حساب_${name}.pdf`, { type: 'application/pdf' });
    
    // 4. Share Files via Web Share API
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({
                files: [file],
                title: 'كشف حساب',
                text: 'إليك كشف الحساب الخاص بـ ' + name
            });
        } catch (err) {
            console.error('Error sharing:', err);
        }
    } else {
        // Fallback: Just trigger download
        pdf.save(`كشف_حساب_${name}.pdf`);
    }
  };

  const computedAllTransactions = useMemo(() => {
    const entries = [...(sales || [])].sort((a, b) => {
        const dateA = a.date?.toDate?.() || new Date(0);
        const dateB = b.date?.toDate?.() || new Date(0);
        return dateA.getTime() - dateB.getTime(); // Ascending for balance
    });

    let balance = 0;
    let tripCount = 0;
    return entries.map(s => {
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        
        let debit = 0;
        let credit = 0;
        let currentTripIndex = null;
        
        if (isReceipt || isCreditAdjustment) {
             credit = s.totalAmount;
             balance -= credit;
        } else {
             debit = s.totalAmount;
             balance += debit;
             tripCount++;
             currentTripIndex = tripCount;
             
             if (s.paymentType === 'Cash' && s.materialType !== 'قيد تسوية حساب (يدوي)') {
                  credit = s.totalAmount;
                  balance -= credit;
             }
        }

        return {
            ...s,
            debit,
            credit,
            balance,
            isReceipt,
            isCreditAdjustment,
            tripIndex: currentTripIndex
        };
    });
  }, [sales]);

  const filteredTransactions = useMemo(() => {
    let result = computedAllTransactions;

    // Filter by Search Term (Customer Name)
    if (searchTerm.trim()) {
        result = result.filter(s => 
            s.customerName.toLowerCase().includes(searchTerm.toLowerCase())
        );
    }

    if (dateFilter === 'all') return result;

    const now = new Date();
    let start: Date, end: Date;

    if (dateFilter === 'today') {
      start = new Date(now.setHours(0,0,0,0));
      end = new Date(now.setHours(23,59,59,999));
    } else if (dateFilter === 'week') {
      start = startOfWeek(now, { weekStartsOn: 6 });
      end = endOfWeek(now, { weekStartsOn: 6 });
    } else if (dateFilter === 'month') {
      start = startOfMonth(now);
      end = endOfMonth(now);
    } else if (dateFilter === 'custom' && customRange.start && customRange.end) {
      start = parseISO(customRange.start);
      end = parseISO(customRange.end);
      end.setHours(23, 59, 59, 999);
    } else {
        return result;
    }

    return result.filter(s => {
      const saleDate = s.date?.toDate?.() || new Date(0);
      return saleDate >= start && saleDate <= end;
    });
  }, [computedAllTransactions, dateFilter, customRange, searchTerm]);

  const sortedLedgerData = useMemo(() => {
    return [...filteredTransactions].sort((a,b) => {
        const dateA = a.date?.toDate?.() || new Date(0);
        const dateB = b.date?.toDate?.() || new Date(0);
        if (dateA.getTime() !== dateB.getTime()) return dateA.getTime() - dateB.getTime();
        return (a.tripIndex || 0) - (b.tripIndex || 0);
    });
  }, [filteredTransactions]);

  const groupedLedgerData = useMemo(() => {
    const groups: Record<string, typeof sortedLedgerData> = {};
    sortedLedgerData.forEach(sale => {
        const date = sale.date?.toDate ? format(sale.date.toDate(), 'yyyy-MM-dd') : 'unknown';
        if (!groups[date]) groups[date] = [];
        groups[date].push(sale);
    });
    return groups;
  }, [sortedLedgerData]);

  const { materialSales, collectionReceipts } = useMemo(() => {
    const materials = filteredTransactions.filter(s => {
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        return !isReceipt && !isCreditAdjustment;
    });
    const receipts = filteredTransactions.filter(s => {
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';
        return isReceipt || isCreditAdjustment;
    });
    return { materialSales: materials, collectionReceipts: receipts };
  }, [filteredTransactions]);

  const tableTotals = useMemo(() => {
    let totalQty = 0;
    let totalBase = 0;
    let totalTax = 0;
    let totalSales = 0;
    let totalPayments = 0;
    
    sortedLedgerData.forEach(sale => {
        const qty = sale.quantityM3 || 0;
        const debit = sale.debit || 0;
        const credit = sale.credit || 0;
        
        if (debit > 0) {
            totalQty += qty;
            totalSales += debit;
            if (sale.isTaxEnabled) {
                const base = debit / 1.15;
                totalBase += base;
                totalTax += (debit - base);
            } else {
                totalBase += debit;
            }
        }
        if (credit > 0) {
            totalPayments += credit;
        }
    });

    return { totalQty, totalBase, totalTax, totalSales, totalPayments };
  }, [sortedLedgerData]);

  const stats = useMemo(() => {
    const isOwner = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';
    
    // 1. إجمالي المبيعات (قيمة البضاعة المسحوبة + تسويات المدين)
    const totalSalesValue = materialSales.reduce((acc, s) => {
        // إذا كان بيع كاش، هو مبيعات ولكنه يسدد فوراً
        return acc + s.totalAmount;
    }, 0);
    
    // 2. إجمالي المدفوعات (الدفع الفوري كاش في الفواتير + سندات القبض + تسويات الدائن)
    const totalPaid = filteredTransactions.reduce((acc, s) => {
        // مبيعات الكاش الفورية فقط - نستثني أي نوع آخر مثل 'Daily-' أو 'Credit' أو 'Advance'
        const isImmediateCash = s.paymentType === 'Cash' && s.paymentMethod === 'Cash' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
        const isImmediateTransfer = s.paymentType === 'Cash' && s.paymentMethod === 'Transfer' && s.materialType !== 'تحصيل نقدي (سند قبض)' && s.materialType !== 'قيد تسوية حساب (يدوي)';
        const isReceipt = s.materialType === 'تحصيل نقدي (سند قبض)';
        const isCreditAdjustment = s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Cash';

        if (isImmediateCash || isImmediateTransfer || isReceipt || isCreditAdjustment) {
            return acc + s.totalAmount;
        }
        return acc;
    }, 0);
    
    const totalQuantity = materialSales.reduce((acc, s) => acc + (s.quantityM3 || 0), 0);
    
    // 3. صافي الرصيد
    const periodNetBalance = totalSalesValue - totalPaid;
    
    // Group quantities by material type
    const materialSummary = materialSales.reduce((acc, s) => {
        if (s.quantityM3 > 0) {
            acc[s.materialType] = (acc[s.materialType] || 0) + s.quantityM3;
        }
        return acc;
    }, {} as Record<string, number>);

    const totalDailyPending = Math.max(0, totalSalesValue - totalPaid);

    return { credit: totalSalesValue, cash: totalPaid, dailyPending: totalDailyPending, periodNetBalance, totalQuantity, materialSummary, isOwner };
  }, [filteredTransactions, materialSales, profile]);

  const currentCustomerBalance = useMemo(() => {
    return computedAllTransactions.length > 0 
      ? computedAllTransactions[computedAllTransactions.length - 1].balance 
      : 0;
  }, [computedAllTransactions]);

  const formatQty = (qty: number) => {
      return parseFloat(qty.toFixed(2)).toString();
  };

  const handleUpdateSale = async () => {
    if (!editingSale || isUpdating) return;
    setIsUpdating(true);
    try {
        const safeData: any = Object.fromEntries(Object.entries(saleEditForm).filter(([_, v]) => v !== undefined));
        
        // Recalculate tax fields if needed
        if (safeData.isTaxEnabled && safeData.totalAmount) {
            const taxRate = 0.15;
            const subTotalCalc = safeData.quantityM3 ? safeData.quantityM3 * (safeData.pricePerM3 || 0) : safeData.totalAmount;
            
            if (!safeData.quantityM3) {
                 // if manual fixed amount override
                 const finalTotal = Number(safeData.totalAmount);
                 safeData.subTotal = finalTotal / (1 + taxRate);
                 safeData.taxAmount = finalTotal - safeData.subTotal;
                 safeData.taxMethod = 'inclusive';
            } else {
                 if (safeData.taxMethod === 'inclusive') {
                    safeData.subTotal = subTotalCalc / (1 + taxRate);
                    safeData.taxAmount = subTotalCalc - safeData.subTotal;
                    safeData.totalAmount = subTotalCalc;
                 } else {
                    safeData.subTotal = subTotalCalc;
                    safeData.taxAmount = subTotalCalc * taxRate;
                    safeData.totalAmount = subTotalCalc + safeData.taxAmount;
                 }
            }
        } else {
            safeData.taxAmount = 0;
            safeData.subTotal = safeData.totalAmount;
        }

        if (safeData.paymentType !== 'Daily') {
            safeData.isPayLaterToday = false;
        }

        await updateDoc(doc(db, 'sales', editingSale.id), safeData);
        setEditingSale(null);
        alert("تم تحديث العملية بنجاح!");
    } catch (e: any) {
        console.error(e);
        alert("فشل تحديث العملية: " + e.message);
    } finally {
        setIsUpdating(false);
    }
  };

  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustmentAmount, setAdjustmentAmount] = useState('');
  const [adjustmentNotes, setAdjustmentNotes] = useState('');
  const [adjustmentType, setAdjustmentType] = useState<'debit' | 'credit'>('debit');

  const handleAdjustment = async () => {
    if (!adjustmentAmount || isNaN(parseFloat(adjustmentAmount))) return;
    setIsUpdating(true);
    try {
        const amount = parseFloat(adjustmentAmount);
        // debit means customer owes us more (positive amount)
        // credit means customer paid us or we discount them (negative amount for balance calculation)
        const finalAmount = adjustmentType === 'debit' ? amount : -amount;
        
        await addDoc(collection(db, 'sales'), {
            customerName: name,
            totalAmount: Math.abs(finalAmount),
            paymentType: finalAmount > 0 ? 'Credit' : 'Cash',
            paymentMethod: finalAmount > 0 ? 'Credit' : 'Cash',
            materialType: 'قيد تسوية حساب (يدوي)',
            quantityM3: 0,
            pricePerM3: 0,
            trips: 0,
            date: serverTimestamp(),
            plantId: activePlant?.id === 'total' ? 'global' : activePlant?.id || '',
            recordedBy: profile?.email || 'Owner',
            notes: adjustmentNotes || `تسوية رصيد يدوية (${adjustmentType === 'debit' ? 'مدين' : 'دائن'})`
        });
        setIsAdjusting(false);
        setAdjustmentAmount('');
        setAdjustmentNotes('');
        alert("تمت تسوية الرصيد بنجاح ✅");
    } catch (e) {
        alert("فشل في تسوية الرصيد");
    } finally {
        setIsUpdating(false);
    }
  };

  if (loading) return (
    <div className="h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-brand-primary"></div>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50 p-6 rounded-2xl border border-slate-200">
        <div className="flex items-center gap-4">
           <Button 
                onClick={onBack} 
                variant="outline"
                className="h-12 w-12 md:w-auto md:px-4 rounded-full md:rounded-xl border-2 border-slate-300 hover:bg-white transition-all shadow-sm"
            >
             <ArrowRight className="w-6 h-6 md:ml-2" /> 
             <span className="hidden md:inline font-bold">العودة</span>
           </Button>
           <Button onClick={handleExportExcel} variant="outline" className="hidden-print border-emerald-200 text-emerald-600 hover:bg-emerald-50 h-12 px-4 rounded-xl font-bold flex items-center gap-2">
              <Download className="w-4 h-4" /> 
              <span>تصدير Excel</span>
           </Button>
           <div>
              <div className="flex items-center gap-2">
                <h1 className="text-3xl font-black text-slate-900 leading-tight">{name}</h1>
                {customerDoc?.hasVat && (
                    <span className="text-[10px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-black border border-indigo-200 uppercase tracking-tighter">
                        VAT { customerDoc.vatMethod === 'inclusive' ? 'شامل' : 'إضافي' }
                    </span>
                )}
              </div>
              <p className="text-slate-500 font-bold">كشف حساب العميل التفصيلي</p>
           </div>
        </div>
        <button 
            type="button"
            onClick={handleSharePDF}
            className="hidden-print bg-slate-100 text-slate-700 px-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-slate-200 transition-all"
        >
            <Share2 className="w-4 h-4" /> مشاركة الكشف
        </button>
         {name !== "عملاء الكاش" && (
            <div className="flex flex-col gap-2">
                <div className="flex justify-end gap-2 text-xs font-bold">
                    {isOwner && customerDoc && (
                        <button 
                          onClick={async () => {
                              const balanceMsg = currentCustomerBalance !== 0 
                                ? `\n\nنبه: هذا العميل لديه رصيد معلق (${formatCurrency(Math.abs(currentCustomerBalance))}). هل أنت متأكد؟` 
                                : "";
                              if (window.confirm(`هل أنت متأكد من حذف هذا العميل نهائياً؟${balanceMsg}`)) {
                                  try {
                                      await deleteDoc(doc(db, 'customers', customerDoc.id));
                                      onBack();
                                  } catch (e) {
                                      alert('فشل في حذف العميل');
                                  }
                              }
                          }}
                          className="px-3 py-1 rounded-lg border bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100 transition-colors"
                        >
                            حذف العميل
                        </button>
                    )}
                    {isOwner && customerDoc && (
                        <button 
                          onClick={async () => {
                              try {
                                  await updateDoc(doc(db, 'customers', customerDoc.id), { 
                                      hasVat: !customerDoc.hasVat,
                                      vatMethod: 'exclusive'
                                  });
                              } catch (e) {
                                  alert('فشل تحديث الإعداد الضريبي');
                              }
                          }}
                          className={cn("px-3 py-1 rounded-lg border", customerDoc.hasVat ? "bg-indigo-100 text-indigo-700 border-indigo-200" : "bg-slate-100 text-slate-500 border-slate-200")}
                        >
                            الضريبة (15%): {customerDoc.hasVat ? 'مفعلة' : 'معطلة'}
                        </button>
                    )}
                    {isOwner && customerDoc?.hasVat && (
                        <div className="px-3 py-1 rounded-lg border bg-indigo-50 text-indigo-600 border-indigo-200">
                            النوع: غير شامل (تضاف للرصيد تلقائياً)
                        </div>
                    )}
                </div>
                <div className="flex gap-2">
                    {isOwner && (
                        <Button 
                            variant="outline"
                            onClick={() => setIsAdjusting(true)}
                            className="h-12 border-rose-200 text-rose-600 hover:bg-rose-50 px-4 rounded-xl font-bold flex items-center gap-2"
                        >
                            <Calculator className="w-4 h-4" /> 
                            <span>تسوية الرصيد</span>
                        </Button>
                    )}
                    <Button 
                        onClick={() => setPaymentModalOpen(true)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg h-12 px-6 rounded-xl font-bold flex items-center gap-2"
                    >
                        <Plus className="w-5 h-5 shadow-inner" />
                        <span>سند قبض جديد</span>
                    </Button>
                </div>
            </div>
        )}
      </div>

      {/* Balance Adjustment Modal */}
      {isAdjusting && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
              <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 bg-white">
                  <div className="flex justify-between items-center border-b pb-4">
                    <div>
                        <h3 className="text-xl font-black text-rose-600">تسوية رصيد يدوي</h3>
                        <p className="text-xs font-bold text-slate-400 mt-1">تعديل المديونية المباشرة للعميل</p>
                    </div>
                    <button onClick={() => setIsAdjusting(false)} className="text-gray-400 hover:text-red-500"><X /></button>
                  </div>
                  
                  <div className="space-y-4">
                      <div className="flex gap-2 p-1 bg-slate-100 rounded-xl">
                          <button 
                            onClick={() => setAdjustmentType('debit')}
                            className={cn(
                                "flex-1 py-2 rounded-lg font-bold text-sm transition-all",
                                adjustmentType === 'debit' ? "bg-rose-600 text-white shadow-md" : "text-slate-500"
                            )}
                          >
                              إضافة مديونية (عليه)
                          </button>
                          <button 
                            onClick={() => setAdjustmentType('credit')}
                            className={cn(
                                "flex-1 py-2 rounded-lg font-bold text-sm transition-all",
                                adjustmentType === 'credit' ? "bg-emerald-600 text-white shadow-md" : "text-slate-500"
                            )}
                          >
                              خصم / دفعة (له)
                          </button>
                      </div>

                      <div className="space-y-2">
                          <Label>المبلغ المالي</Label>
                          <Input 
                            autoFocus
                            placeholder="0.00" 
                            type="number" 
                            className="text-2xl font-black h-14 text-center border-2 focus:border-rose-300" 
                            value={adjustmentAmount}
                            onChange={e => setAdjustmentAmount(e.target.value)}
                          />
                      </div>

                      <div className="space-y-2">
                          <Label>ملاحظات التسوية</Label>
                          <Input 
                            placeholder="مثال: تسوية رصيد سابق، خصم تشجيعي..." 
                            className="font-bold"
                            value={adjustmentNotes}
                            onChange={e => setAdjustmentNotes(e.target.value)}
                          />
                      </div>

                      <div className="flex flex-col gap-2 pt-4">
                          <Button 
                            onClick={handleAdjustment} 
                            disabled={isUpdating}
                            className={cn(
                                "h-14 font-black text-lg",
                                adjustmentType === 'debit' ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"
                            )}
                          >
                             {isUpdating ? 'جاري التسوية...' : 'تأكيد التسوية'}
                          </Button>
                          <Button 
                            variant="outline" 
                            onClick={() => setIsAdjusting(false)} 
                            className="h-12 font-bold"
                          >
                             إلغاء
                          </Button>
                      </div>
                  </div>
              </Card>
          </div>
      )}

      {paymentModalOpen && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xl font-black text-brand-primary">سند قبض نقدي</h3>
                    <button onClick={() => setPaymentModalOpen(false)} className="text-gray-400 hover:text-red-500"><X /></button>
                  </div>
                  <div className="space-y-4">
                      <div className="space-y-1">
                          <Label>المبلغ المستلم من العميل</Label>
                          <Input 
                            autoFocus
                            placeholder="0.00" 
                            type="number" 
                            className="text-2xl font-black h-16 text-center" 
                            value={paymentAmount}
                            onChange={e => setPaymentAmount(e.target.value)}
                          />
                      </div>
                      
                      <div className="space-y-2">
                        <Label>جهة الاستلام (المكان)</Label>
                        <div className="flex gap-2">
                          <button 
                              type="button"
                              onClick={() => {
                                if (currentPaymentMethod === 'Transfer') {
                                    alert("لا يمكن للمرور عبر الصندوق النقدي (المحاسب) في حالة الحوالات. يرجى اختيار 'استلام خارجي'.");
                                    return;
                                }
                                setReceivedAt('Plant');
                              }}
                              className={cn(
                                  "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                                  receivedAt === 'Plant' 
                                      ? "bg-emerald-600 border-emerald-600 text-white" 
                                      : "bg-white border-slate-100 text-slate-500 hover:border-emerald-200",
                                  currentPaymentMethod === 'Transfer' && "opacity-40 grayscale cursor-not-allowed"
                              )}
                          >
                              المحاسب (داخل الكسارة)
                          </button>
                          <button 
                              type="button"
                              onClick={() => setReceivedAt('External')}
                              className={cn(
                                  "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                                  receivedAt === 'External' 
                                      ? "bg-amber-600 border-amber-600 text-white" 
                                      : "bg-white border-slate-100 text-slate-500 hover:border-amber-200"
                              )}
                          >
                              استلام خارجي / حوالة
                          </button>
                        </div>
                        {receivedAt === 'External' && (
                            <div className="bg-amber-50 border-2 border-amber-200 p-3 rounded-xl mt-2 animate-in slide-in-from-top-1 duration-200">
                                <p className="text-amber-800 font-bold text-sm">
                                    تنبيه: هذا المبلغ (سواء كاش أو حوالة) لن يدخل في عهدة المحاسب داخل الكسارة وسيتم تسجيله كاستلام خارجي (بحوزة المالك).
                                </p>
                            </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <Label>وسيلة القبض</Label>
                        <div className="flex gap-2">
                          <button 
                              type="button"
                              onClick={() => setCurrentPaymentMethod('Cash')}
                              className={cn(
                                  "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                                  currentPaymentMethod === 'Cash' 
                                      ? "bg-emerald-600 border-emerald-600 text-white" 
                                      : "bg-white border-slate-100 text-slate-500 hover:border-emerald-200"
                              )}
                          >
                              نقدي
                          </button>
                          <button 
                              type="button"
                              onClick={() => {
                                setCurrentPaymentMethod('Transfer');
                                setReceivedAt('External');
                              }}
                              className={cn(
                                  "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                                  currentPaymentMethod === 'Transfer' 
                                      ? "bg-blue-600 border-blue-600 text-white" 
                                      : "bg-white border-slate-100 text-slate-500 hover:border-blue-200"
                              )}
                          >
                              تحويل بنكي
                          </button>
                        </div>
                      </div>

                      <div className="space-y-4 pt-2">
                        {currentPaymentMethod === 'Cash' && (
                          <div className="space-y-1 animate-in slide-in-from-top-1 duration-200">
                              <Label className={cn("font-black", receivedAt === 'External' ? "text-amber-600" : "text-emerald-600")}>
                                  اسم المستلم (إجباري)
                              </Label>
                              <Input 
                                placeholder={receivedAt === 'External' ? "من استلم المبلغ خارجياً؟" : "اسم المحاسب المستلم"} 
                                className="font-bold border-slate-200 focus:ring-brand-primary" 
                                value={recipientName}
                                onChange={e => setRecipientName(e.target.value)}
                              />
                          </div>
                        )}

                        {currentPaymentMethod === 'Transfer' && (
                          <div className="space-y-1 animate-in slide-in-from-top-1 duration-200">
                              <Label className="text-blue-600 font-black">على أي حساب تم التحويل؟ (إجباري)</Label>
                              <Input 
                                placeholder="اسم البنك أو صاحب الحساب" 
                                className="font-bold border-blue-200 focus:ring-blue-500" 
                                value={bankAccountName}
                                onChange={e => setBankAccountName(e.target.value)}
                              />
                          </div>
                        )}

                        <div className="space-y-1">
                            <Label>ملاحظات السند (اختياري)</Label>
                            <Input 
                              placeholder="أي تفاصيل إضافية..." 
                              className="font-bold border-slate-200" 
                              value={paymentNotes}
                              onChange={e => setPaymentNotes(e.target.value)}
                            />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-2">
                          <Button 
                            disabled={loadingPayment} 
                            onClick={handleRecordPayment} 
                            className="h-14 bg-emerald-600 hover:bg-emerald-700"
                          >
                             {loadingPayment ? 'جاري الحفظ...' : 'تأكيد القبض'}
                          </Button>
                          <Button 
                            variant="outline" 
                            onClick={() => setPaymentModalOpen(false)} 
                            className="h-14"
                          >
                             إلغاء
                          </Button>
                      </div>
                  </div>
              </Card>
          </div>
      )}
      
      {/* Controls */}
      <div className="flex flex-wrap gap-4 items-center bg-white p-4 rounded-xl shadow-sm border border-slate-200 print:hidden">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
            <input 
                type="text"
                placeholder={name === "عملاء الكاش" ? "بحث عن اسم عميل كاش معين..." : "بحث في العمليات..."}
                className="w-full h-10 pr-9 pl-4 rounded-lg border border-slate-200 font-bold focus:ring-2 focus:ring-brand-primary outline-none text-sm transition-all"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
            />
        </div>
        <div className="flex items-center gap-2 border-r border-slate-100 pr-4">
            <select 
                className="h-10 rounded-lg border-0 px-3 font-bold outline-none focus:ring-0 bg-transparent text-sm text-slate-700 cursor-pointer"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as DateFilter)}
            >
                <option value="all">كل الأوقات</option>
                <option value="today">اليوم</option>
                <option value="week">هذا الأسبوع</option>
                <option value="month">هذا الشهر</option>
                <option value="custom">تاريخ مخصص</option>
            </select>
        </div>
      </div>

      <div ref={printableAreaRef} className="space-y-6">
        {/* Bento Grid Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:hidden">
            {name === "عملاء الكاش" ? (
                <Card className="p-6 border-none text-white rounded-2xl transition-all duration-500 bg-emerald-700">
                    <p className="text-sm font-bold opacity-70">
                        إجمالي النقد المستلم الفعلي (وصل الصندوق)
                    </p>
                    <p className="text-4xl font-black mt-2 tracking-tight">
                        {formatCurrency(stats.cash)}
                    </p>
                    <div className="flex gap-4 mt-4 pt-4 border-t border-white/20">
                        <div>
                            <p className="text-[10px] opacity-70 font-bold uppercase">إجمالي المبيعات المسجلة</p>
                            <p className="text-lg font-bold">{formatCurrency(stats.credit)}</p>
                        </div>
                    </div>
                </Card>
            ) : (
                <Card className={cn(
                    "p-6 border-none text-white rounded-2xl transition-all duration-500",
                    currentCustomerBalance > 0 ? "bg-slate-900" : "bg-emerald-800"
                )}>
                    <p className="text-sm font-bold opacity-70">
                        {currentCustomerBalance > 0 ? "إجمالي المبلغ المطلوب من العميل" : "رصيد دفعات مقدمة (دائن للعميل)"}
                    </p>
                    <p className="text-4xl font-black mt-2 tracking-tight">
                        {formatCurrency(Math.abs(currentCustomerBalance))}
                        {customerDoc?.hasVat && (
                            <span className="block text-xs opacity-60 mt-1">شامل ضريبة القيمة المضافة</span>
                        )}
                    </p>
                    <p className="text-[10px] mt-2 opacity-50 font-bold">
                        {currentCustomerBalance > 0 
                          ? "هذا العميل في ذمته مبالغ يجب تحصيلها" 
                          : "العميل دفع مبالغ زائدة ويجب توريد بضاعة له"}
                    </p>
                </Card>
            )}

            <div className="grid grid-cols-2 gap-4">
                <Card className="p-4 border border-slate-200 rounded-2xl bg-white">
                    <p className="text-xs font-bold text-slate-500 mb-1">صافي قيمة المبيعات</p>
                    <p className="text-xl font-black text-rose-600">
                        {formatCurrency(materialSales.reduce((acc, s) => acc + (s.subTotal !== undefined ? s.subTotal : s.totalAmount), 0))}
                    </p>
                    <p className="text-[10px] font-bold text-indigo-500 mt-1">
                        + ضريبة (15%): {formatCurrency(materialSales.reduce((acc, s) => acc + (s.taxAmount || 0), 0))}
                    </p>
                </Card>
                <Card className="p-4 border border-slate-200 rounded-2xl bg-white">
                    <p className="text-xs font-bold text-slate-500 mb-1">إجمالي المبالغ المسددة</p>
                    <p className="text-xl font-black text-emerald-600">{formatCurrency(stats.cash)}</p>
                </Card>
            </div>
        </div>
        
        {/* Materials Summary */}
        <Card className="p-6 border border-slate-200 rounded-2xl bg-white print:hidden">
            <div className="flex justify-between items-center mb-6">
                <p className="text-sm font-bold text-slate-500">ملخص الكميات بالمادة</p>
                <div className="text-right">
                    <p className="text-xs font-bold text-slate-400">إجمالي الأمتار</p>
                    <p className="text-lg font-black text-slate-900">{formatQty(stats.totalQuantity)} م³</p>
                </div>
            </div>
            
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {Object.entries(stats.materialSummary).map(([material, qty]) => (
                    <div key={material} className="flex flex-col items-center p-3 bg-slate-50 rounded-xl">
                        <span className="text-xs font-bold text-slate-500">{material}</span>
                        <span className="text-lg font-black text-slate-900">{formatQty(qty as number)} م³</span>
                    </div>
                ))}
            </div>
        </Card>

        <div className="mt-8">
            <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/40 border border-slate-100 overflow-hidden relative">
               <div className="absolute top-0 right-0 w-full h-2 bg-gradient-to-r from-emerald-400 to-emerald-600"></div>
                <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row gap-4 justify-between items-center sm:items-start bg-slate-50/50">
                    <div>
                        <h2 className="text-2xl font-black text-slate-800">سجل حركة الحساب (كشف العميل التفصيلي)</h2>
                        <p className="text-sm font-bold text-slate-500 mt-1">يحتوي على كافة فواتير المبيعات، والمسحوبات، وسندات القبض مرتبة زمنياً.</p>
                    </div>
                    <div className="flex gap-2 flex-wrap justify-end print:hidden">
                        <Button 
                             onClick={() => window.print()} 
                             className="bg-indigo-600 text-white hover:bg-indigo-700 border-0 shadow-lg px-6 h-12 rounded-xl flex items-center gap-3 font-bold transition-transform hover:-translate-y-1 active:scale-95 whitespace-nowrap text-sm"
                        >
                             <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
                             طباعة الكشف
                        </Button>
                        <Button 
                             onClick={handleCopyForExcel} 
                             className="bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300 shadow-sm px-4 h-12 rounded-xl flex items-center gap-2 font-bold transition-transform active:scale-95 whitespace-nowrap text-sm"
                        >
                             <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3v5h5M16 13H8M16 17H8M10 9H8"/></svg>
                             نسخ (يدوي)
                        </Button>
                        <Button 
                             onClick={handleDownloadCustomExcel} 
                             disabled={isExportingToSheets}
                             className="bg-[#107c41] text-white hover:bg-[#185c37] border-0 shadow-lg px-6 h-12 rounded-xl flex items-center gap-3 font-bold transition-transform hover:-translate-y-1 active:scale-95 whitespace-nowrap text-sm"
                        >
                             <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 3v5h5M16 13H8M16 17H8M10 9H8"/></svg>
                             {isExportingToSheets ? 'جاري التحميل...' : 'تحميل الإكسل مرتب تلقائياً'}
                        </Button>
                    </div>
                </div>
                <div className="overflow-x-auto text-nowrap print:whitespace-normal p-4 print:p-0 print:overflow-visible print:w-full">
                    <div className="border-2 border-slate-900 bg-white shadow-sm inline-block min-w-full print:block print:w-full print:border-none print:shadow-none">
                        {/* Top Header Row similar to sheet */}
                        <div className="flex border-b-2 border-slate-900 print:border-slate-400 font-bold text-center divide-x-2 divide-x-reverse divide-slate-900 print:divide-slate-400">
                            <div className="flex-1 p-2 bg-slate-100/50 print:bg-transparent">إسم العميل</div>
                            <div className="flex-1 p-2 text-brand-primary print:text-black">{name}</div>
                            <div className="flex-1 p-2 bg-slate-100/50 print:bg-transparent">التأريخ</div>
                            <div className="flex-1 p-2">{format(new Date(), 'yyyy/MM/dd')}</div>
                            <div className="flex-1 p-2 bg-slate-100/50 print:bg-transparent">اليوم</div>
                            <div className="flex-1 p-2">{format(new Date(), 'EEEE')}</div>
                        </div>

                        {/* Main Table */}
                        <table className="w-full text-center border-collapse print:text-[11px]">
                            <thead>
                                <tr className="bg-[#1F497D] text-white text-[13px] print:text-[11px]">
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">الرقم</th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">رقم السند</th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">التاريخ</th>
                                    {name === "عملاء الكاش" && <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">اسم العميل</th>}
                                     <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">نوع المواد</th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">الكمية<br/><span className="text-[10px] print:text-[9px]">(m3)</span></th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">سعر الوحدة<br/><span className="text-[10px] print:text-[9px]">ر.س</span></th>
                                    {customerDoc?.hasVat && (
                                        <>
                                            <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">القيمة قبل الضريبة<br/><span className="text-[10px] print:text-[9px]">ر.س</span></th>
                                            <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">الضريبة<br/><span className="text-[10px] print:text-[9px]">15%</span></th>
                                        </>
                                    )}
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">المبيعات<br/><span className="text-[10px] print:text-[9px]">شامل</span></th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">الدفعات<br/><span className="text-[10px] print:text-[9px]">ر.س</span></th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">السيارة</th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold">الرصيد<br/><span className="text-[10px] print:text-[9px]">ر.س</span></th>
                                    <th className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-bold min-w-[120px] print:min-w-0">الملاحظات</th>
                                    {isOwner && <th className="border border-slate-900 print:hidden p-2 print:p-1 font-bold">إجراء</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {Object.entries(groupedLedgerData).sort((a, b) => a[0].localeCompare(b[0])).map(([date, salesInDay]) => (
                                    <>
                                        <tr className="bg-slate-100">
                                            <td colSpan={customerDoc?.hasVat ? 13 : 11} className="text-center font-bold p-2 text-slate-800">
                                                {date}
                                            </td>
                                        </tr>
                                        {salesInDay.map((sale, i) => {
                                    const qty = sale.quantityM3 || 0;
                                    const debit = sale.debit || 0; // Sales
                                    const credit = sale.credit || 0; // Payments
                                    let unit_price = 0;
                                    let baseAmount = 0;
                                    let taxAmount = 0;

                                    if (debit > 0) {
                                        if (customerDoc?.hasVat && sale.isTaxEnabled) {
                                            baseAmount = debit / 1.15;
                                            taxAmount = debit - baseAmount;
                                        } else {
                                            baseAmount = debit;
                                            taxAmount = 0;
                                        }
                                        unit_price = qty ? baseAmount / qty : 0;
                                    }

                                    return (
                                        <tr key={sale.id} className="hover:bg-slate-50 transition-colors text-[13px] font-bold text-slate-800 print:text-black">
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1">{sale.tripIndex || '-'}</td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1">{sale.receiptNumber || sale.bookNumber || '-'}</td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-xs text-slate-600 print:text-black" dir="ltr">{sale.date?.toDate ? format(sale.date.toDate(), 'yyyy/MM/dd') : '-'}</td>
                                            {name === "عملاء الكاش" && <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-slate-700">{sale.customerName}</td>}
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-brand-primary print:text-black">{sale.materialType}</td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1">{qty || ''}</td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1">
                                                {unit_price > 0 ? unit_price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                            </td>
                                            {customerDoc?.hasVat && (
                                                <>
                                                    <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-indigo-700 print:text-black">
                                                        {baseAmount > 0 ? baseAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                                    </td>
                                                    <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-rose-600 print:text-black text-xs">
                                                        {taxAmount > 0 ? taxAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                                    </td>
                                                </>
                                            )}
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-black">
                                                {debit > 0 ? debit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                            </td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-black text-emerald-700 print:text-black bg-emerald-50/20 print:bg-transparent">
                                                {credit > 0 ? credit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                            </td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-slate-500 print:text-black">{sale.truckNumber || '-'}</td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 font-black text-blue-900 print:text-black bg-blue-50/10 print:bg-transparent">
                                                {sale.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                            <td className="border border-slate-900 print:border-slate-400 p-2 print:p-1 text-right">
                                                {sale.notes ? sale.notes : (credit > 0 ? (sale.paymentMethod === 'Transfer' ? 'تحويل بنكي' : 'سداد نقدي') : '')}
                                            </td>

                                            
                                            {isOwner && (
                                                <td className="border border-slate-900 print:hidden p-1 text-center">
                                                    <div className="flex gap-1 justify-center relative z-10 w-fit mx-auto">
                                                        <button 
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setEditingSale(sale as any);
                                                                setSaleEditForm({
                                                                    customerName: sale.customerName,
                                                                    quantityM3: sale.quantityM3,
                                                                    totalAmount: sale.totalAmount,
                                                                    truckNumber: sale.truckNumber || '',
                                                                    notes: sale.notes || '',
                                                                    materialType: sale.materialType,
                                                                    paymentType: sale.paymentType,
                                                                    paymentMethod: sale.paymentMethod,
                                                                    receiptNumber: sale.receiptNumber || '',
                                                                    bookNumber: sale.bookNumber || '',
                                                                    receivedAt: sale.receivedAt,
                                                                    recipientName: sale.recipientName,
                                                                    bankAccountName: sale.bankAccountName || ''
                                                                });
                                                            }}
                                                            className="p-1.5 bg-slate-100 text-slate-400 hover:bg-brand-primary hover:text-white rounded transition-all"
                                                            title="تعديل"
                                                        >
                                                            <Edit2 className="w-3 h-3" />
                                                        </button>
                                                        {sale.paymentType?.startsWith('Daily') && (
                                                            <>
                                                                <button 
                                                                    type="button"
                                                                    onClick={async (e) => {
                                                                        e.stopPropagation();
                                                                        if (window.confirm('هل تود تسديد هذا الرد فوراً واعتباره مبيعات كاش نقدي؟')) {
                                                                            try {
                                                                                await updateDoc(doc(db, 'sales', sale.id), { paymentType: 'Cash', paymentMethod: 'Cash', isPayLaterToday: false });
                                                                            } catch (e) {}
                                                                        }
                                                                    }}
                                                                    className="p-1 px-2 mx-1 bg-amber-100 text-amber-700 hover:bg-emerald-600 hover:text-white rounded transition-all text-[10px] font-black"
                                                                    title="سداد كاش الآن"
                                                                >
                                                                    تسديد كاش
                                                                </button>
                                                                <button 
                                                                    type="button"
                                                                    onClick={async (e) => {
                                                                        e.stopPropagation();
                                                                        if (window.confirm('هل تود تسديد هذا الرد فوراً واعتباره مبيعات كاش بحوالة بنكية؟')) {
                                                                            try {
                                                                                await updateDoc(doc(db, 'sales', sale.id), { paymentType: 'Cash', paymentMethod: 'Transfer', isPayLaterToday: false });
                                                                            } catch (e) {}
                                                                        }
                                                                    }}
                                                                    className="p-1 px-2 mx-1 bg-blue-100 text-blue-700 hover:bg-emerald-600 hover:text-white rounded transition-all text-[10px] font-black"
                                                                    title="سداد حوالة الآن"
                                                                >
                                                                    تسديد حوالة
                                                                </button>
                                                            </>
                                                        )}
                                                        <button 
                                                            type="button"
                                                            onClick={async (e) => {
                                                                e.stopPropagation();
                                                                if (window.confirm('هل أنت متأكد من حذف هذه العملية؟ سيتم تحديث رصيد العميل فوراً.')) {
                                                                    try {
                                                                        await deleteDoc(doc(db, 'sales', sale.id));
                                                                    } catch (e) {
                                                                        alert("فشل الحذف");
                                                                    }
                                                                }
                                                            }}
                                                            className="p-1.5 bg-slate-100 text-slate-400 hover:bg-rose-600 hover:text-white rounded transition-all"
                                                            title="حذف"
                                                        >
                                                            <Trash2 className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </>
                        ))}
                                
                                {/* Totals Row */}
                                <tr className="bg-slate-200 text-[#1F497D] font-black text-[13px] print:text-[11px]">
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center" colSpan={name === "عملاء الكاش" ? 5 : 4}>الإجمالي</td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center">{tableTotals.totalQty > 0 ? formatQty(tableTotals.totalQty) : ''}</td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center bg-slate-300 print:bg-slate-300"></td>
                                    {customerDoc?.hasVat && (
                                        <>
                                            <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center text-indigo-700 print:text-black">
                                                {tableTotals.totalBase > 0 ? tableTotals.totalBase.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                            </td>
                                            <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center text-rose-600 print:text-black">
                                                {tableTotals.totalTax > 0 ? tableTotals.totalTax.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                            </td>
                                        </>
                                    )}
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center">
                                        {tableTotals.totalSales > 0 ? tableTotals.totalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                    </td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center text-emerald-700 print:text-black">
                                        {tableTotals.totalPayments > 0 ? tableTotals.totalPayments.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                    </td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center bg-slate-300 print:bg-slate-300" colSpan={2}>
                                        {Object.entries(stats.materialSummary).map(([m, q]) => `${m}: ${formatQty(q as number)} م³`).join(' | ')}
                                    </td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center text-blue-900 print:text-black" dir="ltr">
                                        {sortedLedgerData.length > 0 ? sortedLedgerData[sortedLedgerData.length - 1].balance.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '0.000'}
                                    </td>
                                    <td className="border border-slate-900 print:border-slate-400 p-3 print:p-1 text-center font-black" colSpan={isOwner ? 2 : 1}>
                                        الرصيد المترصد
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
      </div>

      {editingSale && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl">
            <h3 className="text-xl font-black text-brand-primary">
                {saleEditForm.materialType === 'تحصيل نقدي (سند قبض)' ? 'تعديل سند قبض' : 'تعديل بيانات الفاتورة'}
            </h3>
            <div className="space-y-4 text-right max-h-[70vh] overflow-y-auto p-2" dir="rtl">
               <div className="space-y-2">
                   <Label>اسم العميل</Label>
                   <Input value={saleEditForm.customerName} onChange={e => setSaleEditForm({...saleEditForm, customerName: e.target.value})} className="font-bold"/>
               </div>

               {saleEditForm.materialType !== 'تحصيل نقدي (سند قبض)' && (
                 <>
                   <div className="space-y-2">
                       <Label>المادة</Label>
                       <select 
                         className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                         value={saleEditForm.materialType}
                         onChange={e => setSaleEditForm({...saleEditForm, materialType: e.target.value})}
                       >
                         {MATERIAL_TYPES.map(m => <option key={m} value={m}>{m}</option>)}
                       </select>
                   </div>
                   <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                          <Label>الكمية (م³)</Label>
                          <Input type="number" value={saleEditForm.quantityM3} onChange={e => setSaleEditForm({...saleEditForm, quantityM3: parseFloat(e.target.value)})} className="font-bold text-left"/>
                      </div>
                      <div className="space-y-2">
                          <Label>المبلغ الإجمالي</Label>
                          <Input type="number" value={saleEditForm.totalAmount} onChange={e => setSaleEditForm({...saleEditForm, totalAmount: parseFloat(e.target.value)})} className="font-bold text-emerald-600 text-left"/>
                      </div>
                   </div>
                   <div className="grid grid-cols-2 gap-4 mt-4">
                      <div className="space-y-2">
                          <Label>نوع الدفع</Label>
                          <select 
                            className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                            value={saleEditForm.paymentType}
                            onChange={e => setSaleEditForm({...saleEditForm, paymentType: e.target.value as 'Cash' | 'Credit' | 'Advance' | 'Daily'})}
                          >
                            <option value="Cash">كاش</option>
                            <option value="Credit">آجل</option>
                            <option value="Daily">حساب يومي</option>
                            <option value="Advance">مسحوب من الرصيد</option>
                          </select>
                      </div>
                      {saleEditForm.paymentType === 'Cash' && (
                        <div className="space-y-2">
                          <Label>طريقة الدفع</Label>
                          <select 
                            className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                            value={saleEditForm.paymentMethod}
                            onChange={e => setSaleEditForm({...saleEditForm, paymentMethod: e.target.value as 'Cash' | 'Transfer'})}
                          >
                            <option value="Cash">نقدي</option>
                            <option value="Transfer">تحويل</option>
                          </select>
                        </div>
                      )}
                   </div>
                   <div className="space-y-2 mt-4 p-4 border border-slate-100 rounded-xl bg-slate-50">
                        <div className="flex items-center justify-between">
                            <Label className="text-brand-primary font-black">تطبيق الضريبة (15%)</Label>
                            <label className="relative inline-flex items-center cursor-pointer">
                              <input 
                                  type="checkbox" 
                                  className="sr-only peer"
                                  checked={saleEditForm.isTaxEnabled || false}
                                  onChange={(e) => setSaleEditForm({...saleEditForm, isTaxEnabled: e.target.checked})}
                              />
                              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                            </label>
                        </div>
                        {saleEditForm.isTaxEnabled && (
                            <div className="flex gap-2 mt-2">
                                <button 
                                    type="button"
                                    onClick={() => setSaleEditForm({...saleEditForm, taxMethod: 'inclusive'})}
                                    className={cn(
                                        "flex-1 py-1 rounded-lg font-bold text-xs outline-none",
                                        saleEditForm.taxMethod === 'inclusive' ? "bg-white text-emerald-700 shadow-sm border border-emerald-100" : "text-slate-500 bg-slate-100 hover:bg-slate-200"
                                    )}
                                >
                                    شامل الضريبة
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => setSaleEditForm({...saleEditForm, taxMethod: 'exclusive'})}
                                    className={cn(
                                        "flex-1 py-1 rounded-lg font-bold text-xs outline-none",
                                        saleEditForm.taxMethod === 'exclusive' ? "bg-white text-emerald-700 shadow-sm border border-emerald-100" : "text-slate-500 bg-slate-100 hover:bg-slate-200"
                                    )}
                                >
                                    غير شامل (تُضاف)
                                </button>
                            </div>
                        )}
                   </div>
                 </>
               )}

               {saleEditForm.materialType === 'تحصيل نقدي (سند قبض)' && (
                 <>
                   <div className="space-y-2">
                       <Label>المبلغ المحصل</Label>
                       <Input type="number" value={saleEditForm.totalAmount} onChange={e => setSaleEditForm({...saleEditForm, totalAmount: parseFloat(e.target.value)})} className="font-black text-emerald-600 text-2xl h-14 text-left"/>
                   </div>
                   <div className="grid grid-cols-2 gap-4">
                       <div className="space-y-2">
                           <Label>وسيلة القبض</Label>
                           <select 
                             className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                             value={saleEditForm.paymentMethod}
                             onChange={e => setSaleEditForm({...saleEditForm, paymentMethod: e.target.value as 'Cash' | 'Transfer'})}
                           >
                             <option value="Cash">نقدي</option>
                             <option value="Transfer">تحويل</option>
                           </select>
                       </div>
                       <div className="space-y-2">
                           <Label>جهة الاستلام</Label>
                           <select 
                             className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                             value={saleEditForm.receivedAt}
                             onChange={e => setSaleEditForm({...saleEditForm, receivedAt: e.target.value as 'Plant' | 'External'})}
                           >
                             <option value="Plant">الكسارة</option>
                             <option value="External">خارجي / حوالة</option>
                           </select>
                       </div>
                   </div>
                   {saleEditForm.paymentMethod === 'Cash' && (
                     <div className="space-y-2">
                         <Label>اسم المستلم</Label>
                         <Input value={saleEditForm.recipientName} onChange={e => setSaleEditForm({...saleEditForm, recipientName: e.target.value})} className="font-bold"/>
                     </div>
                   )}
                   {saleEditForm.paymentMethod === 'Transfer' && (
                     <div className="space-y-2">
                         <Label>اسم الحساب البنكي</Label>
                         <Input value={saleEditForm.bankAccountName} onChange={e => setSaleEditForm({...saleEditForm, bankAccountName: e.target.value})} className="font-bold border-blue-200"/>
                     </div>
                   )}
                 </>
               )}

               <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-2">
                       <Label>رقم الشاحنة</Label>
                       <Input value={saleEditForm.truckNumber} onChange={e => setSaleEditForm({...saleEditForm, truckNumber: e.target.value})} className="font-bold"/>
                   </div>
                   <div className="space-y-2">
                       <Label>رقم السند/الفاتورة</Label>
                       <Input value={saleEditForm.receiptNumber} onChange={e => setSaleEditForm({...saleEditForm, receiptNumber: e.target.value})} className="font-bold"/>
                   </div>
               </div>
               <div className="space-y-2">
                   <Label>ملاحظات</Label>
                   <Input value={saleEditForm.notes} onChange={e => setSaleEditForm({...saleEditForm, notes: e.target.value})} className="font-bold"/>
               </div>

               <div className="flex gap-2 pt-4">
                   <Button onClick={handleUpdateSale} disabled={isUpdating} className="flex-1 font-bold">حفظ التعديل</Button>
                   <Button onClick={() => setEditingSale(null)} variant="outline" className="flex-1 font-bold">إلغاء</Button>
               </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
