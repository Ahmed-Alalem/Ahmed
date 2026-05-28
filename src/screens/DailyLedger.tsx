import React, { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot, orderBy, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { Card, Button, cn, Label, Input, PlantBadge, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { Sale, Expense, Customer } from '../types';
import { MATERIAL_TYPES, EXPENSE_CATEGORIES } from '../constants';
import { format, isSameDay } from 'date-fns';
import { useAuth } from '../components/AuthProvider';
import { Minus, Plus, X, Receipt, Wallet, Download, Trash2, Edit2, Printer, AlertTriangle, CheckCircle } from 'lucide-react';
import { exportMultiSheetExcel } from '../lib/excelExport';
import { doc, deleteDoc, updateDoc, getDocs } from 'firebase/firestore';

export default function DailyLedger() {
  const { activePlant, plants } = usePlants();
  const { profile, user } = useAuth();
  const isOwner = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [hrStaff, setHrStaff] = useState<any[]>([]);
  const [hrAttendance, setHrAttendance] = useState<any[]>([]);
  const [hrSalaries, setHrSalaries] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'cash' | 'credit'>('all');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  
  // Expense Modal State
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ 
    amount: '', 
    description: '', 
    category: EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1], 
    recipient: '',
    employeeId: '',
    customDate: ''
  });
  const [savingExpense, setSavingExpense] = useState(false);

  // Collection Modal State
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [collectionForm, setCollectionForm] = useState({ 
    amount: '', 
    customerName: '', 
    method: 'Cash' as 'Cash' | 'Transfer', 
    notes: '', 
    recipientName: '',
    bankAccountName: '',
    receivedAt: 'Plant' as 'Plant' | 'External',
    customDate: '',
    readOnlyCustomerName: false
  });
  const [savingCollection, setSavingCollection] = useState(false);

  // Box Adjustment State
  const [boxAdjustModalOpen, setBoxAdjustModalOpen] = useState(false);
  const [editingAdjust, setEditingAdjust] = useState<any>(null); // State to hold item being edited
  const [boxAdjustForm, setBoxAdjustForm] = useState({
    type: 'add' as 'add' | 'withdraw',
    amount: '',
    notes: '',
    customDate: ''
  });
  const [savingBoxAdjust, setSavingBoxAdjust] = useState(false);

  // Edit States
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [saleEditForm, setSaleEditForm] = useState<Partial<Sale>>({});
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseEditForm, setExpenseEditForm] = useState<Partial<Expense>>({});
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    if (!activePlant) return;

    // Sales Query
    const salesQueryConditions = activePlant?.id === 'total' 
        ? collection(db, 'sales')
        : query(collection(db, 'sales'), where('plantId', '==', activePlant.id));

    const unsubscribeSales = onSnapshot(salesQueryConditions, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ 
        id: doc.id, 
        ...doc.data({ serverTimestamps: 'estimate' }) 
      } as Sale));
      const parseDateForSort = (val: any) => {
        if (!val) return 0;
        if (typeof val.toDate === 'function') return val.toDate().getTime();
        if (val.seconds) return val.seconds * 1000;
        const d = new Date(val);
        return isNaN(d.getTime()) ? 0 : d.getTime();
      };
      docs.sort((a, b) => {
        const da = parseDateForSort(a.date);
        const db = parseDateForSort(b.date);
        return da - db;
      });
      setSales(docs);
      setLoading(false);
    });

    // Expenses Query
    const expenseQueryConditions = activePlant?.id === 'total'
        ? collection(db, 'expenses')
        : query(collection(db, 'expenses'), where('plantId', '==', activePlant.id));

    const unsubscribeExpenses = onSnapshot(expenseQueryConditions, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ 
        id: doc.id, 
        ...doc.data({ serverTimestamps: 'estimate' }) 
      } as Expense));
      setExpenses(docs);
    });

    // Customers Query (for collection modal)
    const unsubscribeCustomers = onSnapshot(collection(db, 'customers'), (snapshot) => {
      setCustomers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Customer)));
    });

    // HR Data Queries
    const qHr = query(collection(db, 'hr'), where('plantId', '==', activePlant.id));
    const unsubscribeHr = onSnapshot(qHr, (snapshot) => {
      setHrStaff(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    const qAttendance = query(collection(db, 'attendance'), where('plantId', '==', activePlant.id));
    const unsubscribeAttendance = onSnapshot(qAttendance, (snapshot) => {
       setHrAttendance(snapshot.docs.map(doc => doc.data()));
    });

    const qSalaries = query(collection(db, 'salaries'), where('plantId', '==', activePlant.id));
    const unsubscribeSalaries = onSnapshot(qSalaries, (snapshot) => {
       setHrSalaries(snapshot.docs.map(doc => doc.data()));
    });

    return () => {
        unsubscribeSales();
        unsubscribeExpenses();
        unsubscribeCustomers();
        unsubscribeHr();
        unsubscribeAttendance();
        unsubscribeSalaries();
    };
  }, [activePlant]);

  const handleAddCollection = async () => {
    if (!collectionForm.amount || !collectionForm.customerName || !activePlant) return;

    // التفتيش المحاسبي: الحوالة البنكية لا تدخل في عهدة المحاسب داخل الكسارة
    if (collectionForm.method === 'Transfer' && collectionForm.receivedAt === 'Plant') {
        alert("خطأ منطقي: الحوالة البنكية لا يمكن استلامها عيناً داخل الكسارة (عهدة المحاسب). يرجى اختيار 'استلام خارجي / حوالة' كجهة استلام.");
        return;
    }

    // التحقق من الحقول الإجبارية
    if (collectionForm.method === 'Cash' && !collectionForm.recipientName.trim()) {
        alert("يرجى كتابة اسم المستلم.");
        return;
    }

    if (collectionForm.method === 'Transfer' && !collectionForm.bankAccountName.trim()) {
        alert("عند الحوالة البنكية، يجب كتابة اسم الحساب الذي تم التحويل إليه.");
        return;
    }

    setSavingCollection(true);
    try {
        await addDoc(collection(db, 'sales'), {
            customerName: collectionForm.customerName,
            totalAmount: parseFloat(collectionForm.amount),
            paymentType: 'Cash',
            paymentMethod: collectionForm.method,
            notes: collectionForm.notes,
            recipientName: collectionForm.method === 'Cash' ? collectionForm.recipientName : '',
            bankAccountName: collectionForm.method === 'Transfer' ? collectionForm.bankAccountName : '',
            receivedAt: collectionForm.receivedAt,
            materialType: 'تحصيل نقدي (سند قبض)',
            quantityM3: 0,
            pricePerM3: 0,
            trips: 0,
            date: (profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && collectionForm.customDate
                ? new Date(collectionForm.customDate)
                : serverTimestamp(),
            plantId: activePlant.id,
            recordedBy: profile?.name || profile?.username || user?.email?.split('@')[0] || 'Accounting'
        });
        if (collectionForm.receivedAt === 'External' && collectionForm.method === 'Cash') {
            alert(`تنبيه: تم إستلام مبلغ ${collectionForm.amount} ريال نقداً (استلام خارجي) بواسطة ${collectionForm.recipientName} بنجاح.`);
        }
        setCollectionModalOpen(false);
        setCollectionForm({ 
            amount: '', 
            customerName: '', 
            method: 'Cash', 
            notes: '', 
            recipientName: '', 
            bankAccountName: '', 
            receivedAt: 'Plant',
            customDate: '',
            readOnlyCustomerName: false
        });
    } catch (error) {
        console.error("Error adding collection:", error);
        alert("خطأ في حفظ سند القبض");
    } finally {
        setSavingCollection(false);
    }
  };

  const handleBoxAdjust = async () => {
    if (!boxAdjustForm.amount || !activePlant) return;
    setSavingBoxAdjust(true);
    try {
        const amount = parseFloat(boxAdjustForm.amount);
        const dateObj = boxAdjustForm.customDate ? new Date(boxAdjustForm.customDate) : serverTimestamp();
        
        // إذا كان هناك editingAdjust إذن نحن في وضع التعديل
        if (editingAdjust) {
             const docRef = editingAdjust.type === 'withdraw' ? doc(db, 'expenses', editingAdjust.id) : doc(db, 'sales', editingAdjust.id);
             if (editingAdjust.type === 'withdraw') {
                 await updateDoc(docRef, {
                    amount: amount,
                    description: boxAdjustForm.notes || 'سحب نقدي من الإدارة',
                    date: dateObj
                 });
             } else {
                 await updateDoc(docRef, {
                    totalAmount: amount,
                    notes: boxAdjustForm.notes || 'تغذية صندوق من الإدارة',
                    date: dateObj
                 });
             }
        } else {
          // إضافة جديد
          if (boxAdjustForm.type === 'withdraw') {
              // سحب صندوق (مصروف من فئة تسوية)
              await addDoc(collection(db, 'expenses'), {
                  amount: amount,
                  description: boxAdjustForm.notes || 'سحب نقدي من الإدارة',
                  category: 'سحب مبالغ للإدارة (تسوية)',
                  recipient: 'مدير النظام',
                  plantId: activePlant.id,
                  date: dateObj,
                  recordedBy: profile?.name || profile?.username || user?.email?.split('@')[0] || 'Owner'
              });
          } else {
              // إضافة للصندوق
              await addDoc(collection(db, 'sales'), {
                  customerName: 'تغذية صندوق',
                  totalAmount: amount,
                  paymentType: 'Cash',
                  paymentMethod: 'Cash',
                  notes: boxAdjustForm.notes || 'تغذية صندوق من الإدارة',
                  recipientName: 'صندوق المحاسبة',
                  materialType: 'تسوية صندوق (إضافة)',
                  quantityM3: 0,
                  pricePerM3: 0,
                  trips: 0,
                  date: dateObj,
                  plantId: activePlant.id,
                  recordedBy: profile?.name || profile?.username || user?.email?.split('@')[0] || 'Owner'
              });
          }
        }
        
        setBoxAdjustModalOpen(false);
        setEditingAdjust(null);
        setBoxAdjustForm({ type: 'add', amount: '', notes: '', customDate: '' });
        alert("تمت العملية بنجاح ✅");
    } catch (e: any) {
        console.error("Error adjusting box:", e);
        alert("فشل في عمل التسوية.");
    } finally {
        setSavingBoxAdjust(false);
    }
  };

  const getEmployeeLedgerStats = (employeeId: string) => {
    if (!employeeId) return null;
    const employee = hrStaff.find(s => s.id === employeeId);
    if (!employee) return null;

    const employeeAttendance = hrAttendance.filter(r => r.employeeId === employeeId);
    const employeePayments = hrSalaries.filter(r => r.employeeId === employeeId);
    
    // Calculate total earned based on attendance records
    // Method: (Days worked this month + Previous months with records)
    // To simplify and make it accurate: Count all distinct months with attendance
    const attendanceMonths = Array.from(new Set(employeeAttendance.map(r => r.date.slice(0, 7)))) as string[];
    const totalEarnedSoFar = attendanceMonths.length * (employee.salary || 0);
    const totalPaidEver = employeePayments.reduce((sum, p) => sum + (p.netPaid || 0), 0);
    
    // Entitlement = What we SHOULD have paid him for all months he worked vs what we gave him
    const totalEntitlement = Math.max(0, totalEarnedSoFar - totalPaidEver);
    
    return { 
        name: employee.name, 
        salary: employee.salary, 
        totalEntitlement, 
        totalPaidEver,
        monthsWorked: attendanceMonths.length
    };
  };

  const handleAddExpense = async () => {
    if (!expenseForm.amount || !activePlant) return;
    setSavingExpense(true);
    try {
        const amount = parseFloat(expenseForm.amount);
        const expenseData: any = {
            amount: amount,
            description: expenseForm.description || 'مصروف عام',
            category: expenseForm.category,
            recipient: expenseForm.recipient,
            plantId: activePlant.id,
            date: (profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && expenseForm.customDate
                ? new Date(expenseForm.customDate)
                : serverTimestamp(),
            recordedBy: profile?.name || profile?.username || user?.email?.split('@')[0] || 'System'
        };

        if (expenseForm.employeeId) {
            expenseData.employeeId = expenseForm.employeeId;
        }

        const expenseDocRef = await addDoc(collection(db, 'expenses'), expenseData);

        // If it's a salary or advance for an employee, also record in 'salaries' for HR tracking
        if (expenseForm.employeeId && expenseForm.category === 'سلف ورواتب') {
            const desc = expenseForm.description || '';
            await addDoc(collection(db, 'salaries'), {
                expenseId: expenseDocRef.id,
                employeeId: expenseForm.employeeId,
                employeeName: expenseForm.recipient,
                plantId: activePlant.id,
                month: new Date().toISOString().slice(0, 7), // Default to current month
                baseSalary: 0,
                overtimeHours: 0,
                overtimePay: 0,
                // Check if the description implies it's a loan/advance or full salary
                deductions: desc.includes('سلفة') || desc.includes('مقدم') || desc.includes('سلفه') ? amount : 0, 
                deductionNotes: desc || 'مصروف مقيد من اليومية',
                netPaid: amount,
                paidAt: serverTimestamp(),
                source: 'ledger' // To distinguish from HR screen payments
            });
        }

        setExpenseModalOpen(false);
        setExpenseForm({ amount: '', description: '', category: EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1], recipient: '', employeeId: '', customDate: '' });
    } catch (error) {
        console.error("Error adding expense:", error);
        alert("خطأ في حفظ المصروف");
    } finally {
        setSavingExpense(false);
    }
  };

  const stats = React.useMemo(() => {
    // فلترة المبيعات والمصروفات حسب اليوم المختار (تجنب مشاكل الوقت في سفاري)
    const parseDateSafely = (val: any) => {
        if (!val) return new Date(0);
        if (typeof val.toDate === 'function') return val.toDate();
        if (val.seconds) return new Date(val.seconds * 1000);
        const parsed = new Date(val);
        return isNaN(parsed.getTime()) ? new Date(0) : parsed;
    };

    let targetDate = new Date(selectedDate + 'T12:00:00');
    if (isNaN(targetDate.getTime())) {
        targetDate = new Date();
    }

    const daySales = sales.filter(s => {
        if (!s.date) return false;
        const d = parseDateSafely(s.date);
        if (isNaN(d.getTime())) return false;
        try {
            return isSameDay(d, targetDate);
        } catch (e) {
            return false;
        }
    });
    const dayExpenses = expenses.filter(e => {
        if (!e.date) return false;
        const d = parseDateSafely(e.date);
        if (isNaN(d.getTime())) return false;
        try {
            return isSameDay(d, targetDate);
        } catch (e) {
            return false;
        }
    });

    // المبيعات النقدية: كاش وفعلًا نقدي (ليس تحويل بنكي)
    // تصنيف الحركات المالية بدقة
    const materialSalesOnly = daySales.filter(s => MATERIAL_TYPES.includes(s.materialType) || s.materialType === 'عام');
    const manualAdjustments = daySales.filter(s => s.materialType === 'قيد تسوية حساب (يدوي)');
    const receipts = daySales.filter(s => s.materialType === 'تحصيل نقدي (سند قبض)');
    
    // إضافات ومسحوبات الإدارة (عهد المدير)
    const adminWithdrawals = dayExpenses.filter(e => e.category === 'سحب مبالغ للإدارة (تسوية)');
    const adminDeposits = daySales.filter(s => s.materialType === 'تسوية صندوق (إضافة)');
    
    const adminWithdrawalsSAR = adminWithdrawals.reduce((a, e) => a + e.amount, 0);
    const adminDepositsSAR = adminDeposits.reduce((a, s) => a + s.totalAmount, 0);

    const custodyTransfersOut = dayExpenses.filter(e => e.category === 'تغذية عهدة مندوب');
    const custodyTransfersSAR = custodyTransfersOut.reduce((a, e) => a + e.amount, 0);

    // المصروفات التشغيلية (استبعاد مسحوبات الإدارة ومصروفات المناديب وسداد الموردين ותغذية العهد)
    const isVendorCashPayment = (cat: string) => cat === 'سداد مورد (نقدي)' || cat === 'سداد مورد' || cat === 'سداد فوري (نقدي)';
    const isVendorBankPayment = (cat: string) => cat === 'سداد مورد (حوالة بنكية)';

    const operationalExpenses = dayExpenses.filter(e => 
        e.category !== 'سحب مبالغ للإدارة (تسوية)' && 
        e.category !== 'تغذية عهدة مندوب' &&
        !isVendorCashPayment(e.category) &&
        !isVendorBankPayment(e.category) &&
        !e.representativeId
    );
    const operationalExpensesSAR = operationalExpenses.reduce((acc, e) => acc + e.amount, 0);
    
    // سداد موردين (نقدي)
    const vendorCashPayments = dayExpenses.filter(e => isVendorCashPayment(e.category));
    const vendorCashPaymentsSAR = vendorCashPayments.reduce((acc, e) => acc + e.amount, 0);

    // سداد موردين (حوالات بنكية)
    const vendorBankPayments = dayExpenses.filter(e => isVendorBankPayment(e.category));
    const vendorBankPaymentsSAR = vendorBankPayments.reduce((acc, e) => acc + e.amount, 0);
    
    // مصروفات مناديب (من العهدة) - للعرض فقط
    const custodyExpenses = dayExpenses.filter(e => e.representativeId && e.category !== 'تغذية عهدة مندوب');
    const custodyExpensesSAR = custodyExpenses.reduce((acc, e) => acc + e.amount, 0);

    // 3. المبيعات الآجلة الحقيقية (مواد + مسحوبات من المقدم)
    const creditSales = [
        ...materialSalesOnly.filter(s => s.paymentType === 'Credit' || s.paymentType === 'Advance')
    ];
    
    // 4. التحصيلات (سندات القبض)
    const collections = receipts;
    const cashCollections = receipts.filter(r => r.paymentMethod === 'Cash' && r.receivedAt === 'Plant');
    const debtCollections = receipts.filter(r => r.paymentMethod === 'Cash' && r.receivedAt === 'External');
    const bankTransfers = receipts.filter(r => r.paymentMethod === 'Transfer');

    const isOwner = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';
    
    // --- حساب الرصيد المرحل من الأيام السابقة ---
    const startOfTargetDate = new Date(targetDate.getTime());
    startOfTargetDate.setHours(0, 0, 0, 0);

    const pastCashSales = sales.filter(s => {
        if (!s.date) return false;
        const d = parseDateSafely(s.date);
        return d < startOfTargetDate && s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Cash' && (MATERIAL_TYPES.includes(s.materialType) || s.materialType === 'عام');
    });

    const pastCollections = sales.filter(s => {
        if (!s.date) return false;
        const d = parseDateSafely(s.date);
        return d < startOfTargetDate && s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Cash' && s.receivedAt !== 'External';
    });

    const pastBoxAdditions = sales.filter(s => {
        if (!s.date) return false;
        const d = parseDateSafely(s.date);
        return d < startOfTargetDate && (s.materialType === 'تسوية صندوق (إضافة)' || s.materialType === 'إضافة مبلغ للإدارة (تسوية)');
    });

    const pastCashIn = pastCashSales.reduce((a, s) => a + s.totalAmount, 0) 
                     + pastCollections.reduce((a, s) => a + s.totalAmount, 0)
                     + pastBoxAdditions.reduce((a, s) => a + s.totalAmount, 0);

    const pastExpenses = expenses.filter(e => {
        if (!e.date) return false;
        const d = parseDateSafely(e.date);
        if (e.representativeId && e.category !== 'تغذية عهدة مندوب') return false; 
        if (e.category === 'سداد مورد (حوالة بنكية)') return false;
        return d < startOfTargetDate;
    });

    const pastCashOut = pastExpenses.reduce((eAcc, e) => eAcc + e.amount, 0);
    const previousCarryoverSAR = pastCashIn - pastCashOut;

    // --- ملخص العملاء اليوميين ---
    const customerNamesToday = Array.from(new Set(materialSalesOnly.map(s => s.customerName).filter(Boolean)));
    const dailyCustomerSummaries = customerNamesToday.map(cName => {
         const theirSalesToday = materialSalesOnly.filter(s => s.customerName === cName);
         const dailyPayerSales = theirSalesToday.filter(s => (s.paymentType?.startsWith('Daily-') || s.isPayLaterToday) && s.paymentMethod !== 'Transfer');
         const hasDaily = dailyPayerSales.length > 0;
         const totalDailyOwed = dailyPayerSales.reduce((acc, s) => acc + s.totalAmount, 0);
         const collectionsToday = collections.filter(c => c.customerName === cName);
         const cashCollectedToday = collectionsToday.filter(c => c.paymentMethod === 'Cash' && c.receivedAt !== 'External').reduce((acc, c) => acc + c.totalAmount, 0);
         const externalCashCollectedToday = collectionsToday.filter(c => c.paymentMethod === 'Cash' && c.receivedAt === 'External').reduce((acc, c) => acc + c.totalAmount, 0);
         const transferCollectedToday = collectionsToday.filter(c => c.paymentMethod === 'Transfer').reduce((acc, c) => acc + c.totalAmount, 0);
         const totalCollectedToday = cashCollectedToday + externalCashCollectedToday + transferCollectedToday;
         const remainingDaily = hasDaily ? Math.max(0, totalDailyOwed - totalCollectedToday) : 0;

         const materialBreakdown = theirSalesToday.reduce((acc: any, sale) => {
             const mat = sale.materialType || 'غير محدد';
             if (!acc[mat]) acc[mat] = { loads: 0, m3: 0, amount: 0 };
             acc[mat].loads += 1;
             acc[mat].m3 += parseFloat(sale.quantityM3 as any) || 0;
             acc[mat].amount += sale.totalAmount || 0;
             return acc;
         }, {});

         return {
             name: cName,
             loads: theirSalesToday.length,
             totalOwed: theirSalesToday.reduce((acc, s) => acc + s.totalAmount, 0),
             totalM3: theirSalesToday.reduce((acc, s) => acc + (parseFloat(s.quantityM3 as any) || 0), 0),
             materialBreakdown,
             hasDaily,
             totalDailyOwed,
             cashCollectedToday,
             transferCollectedToday,
             totalCollectedToday,
             remainingDaily
         };
    }).filter(c => c.loads > 0);

    const dailyCustomersCashCollected = dailyCustomerSummaries.reduce((acc, c) => acc + c.cashCollectedToday, 0);
    const dailyCustomersTransferCollected = dailyCustomerSummaries.reduce((acc, c) => acc + c.transferCollectedToday, 0);

    // 1. مبيعات الكاش الحقيقية (المدفوعة فوراً)
    const cashSales = materialSalesOnly.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Cash');
    const transferSales = materialSalesOnly.filter(s => s.paymentType === 'Cash' && !s.isPayLaterToday && s.paymentMethod === 'Transfer');

    // الإيراد النقدي والتحويلات
    const cashSalesSAR = cashSales.reduce((acc, s) => acc + s.totalAmount, 0) + dailyCustomersCashCollected;
    const transferSalesSAR = transferSales.reduce((acc, s) => acc + s.totalAmount, 0) + dailyCustomersTransferCollected;

    // استخراج تحصيلات عملاء اليومي الخارجية (الكاش الخارجي)
    const dailyCustomersExternalCollected = dailyCustomerSummaries.reduce((acc, c) => {
         const collectionsToday = collections.filter(coll => coll.customerName === c.name);
         return acc + collectionsToday.filter(coll => coll.paymentMethod === 'Cash' && coll.receivedAt === 'External').reduce((sum, coll) => sum + coll.totalAmount, 0);
    }, 0);
    
    // 3. التحصيلات (سندات القبض العادية فقط - بعد خصم سداد عملاء اليومي)
    const cashCollectionsSAR = cashCollections.reduce((acc, s) => acc + s.totalAmount, 0) - dailyCustomersCashCollected;
    const debtCollectionsSAR = debtCollections.reduce((acc, s) => acc + s.totalAmount, 0) - dailyCustomersExternalCollected;
    const bankTransfersSAR = bankTransfers.reduce((acc, s) => acc + s.totalAmount, 0) - dailyCustomersTransferCollected;
    
    // النقدي الداخل للصندوق اليوم = (مبيعات كاش + تحصيلات كاش (داخل) + تسويات الإضافة)
    const grossBoxSAR = cashSalesSAR + cashCollectionsSAR + adminDepositsSAR;
    
    // صافي العهدة النهائي = (رصيد الأمس) + (المحصل اليوم) - (مصروفات اليوم)
    const totalExpensesSAR = operationalExpensesSAR + vendorCashPaymentsSAR + custodyTransfersSAR + adminWithdrawalsSAR;
    const netBoxSAR = previousCarryoverSAR + grossBoxSAR - totalExpensesSAR;

    // الإيراد الإجمالي (صافي المبيعات قبل الضريبة)
    // نستخدم subTotal إذا كان موجوداً، وإلا نستخدم totalAmount كفالباك
    const totalRevenueSAR = materialSalesOnly.reduce((acc, s) => acc + (s.subTotal !== undefined ? s.subTotal : s.totalAmount), 0);
    
    // إجمالي قيمة الضريبة لليوم
    const totalTaxSAR = materialSalesOnly.reduce((acc, s) => acc + (s.taxAmount || 0), 0);

    const dailyCustomersRemainingSAR = dailyCustomerSummaries.reduce((acc, c) => acc + c.remainingDaily, 0);
    const creditSAR = creditSales.reduce((acc, s) => acc + s.totalAmount, 0) + dailyCustomersRemainingSAR;
    
    const totalM3 = materialSalesOnly.reduce((acc, s) => acc + (s.quantityM3 || 0), 0);
    const dailyPayerTrips = materialSalesOnly.filter(s => s.paymentType?.startsWith('Daily-') || s.isPayLaterToday).reduce((acc, s) => acc + (s.trips || 0), 0);
    const cashTrips = cashSales.reduce((acc, s) => acc + (s.trips || 0), 0) + transferSales.reduce((acc, s) => acc + (s.trips || 0), 0) + dailyPayerTrips;
    const creditTrips = creditSales.reduce((acc, s) => acc + (s.trips || 0), 0);
    const totalTrips = materialSalesOnly.reduce((acc, s) => acc + (s.trips || 0), 0);
    
    // الفلترة للجدول: نعرض كل العمليات لهذا اليوم
    const ledgerTransactions = daySales.sort((a, b) => {
        const da = parseDateSafely(a.date).getTime();
        const db = parseDateSafely(b.date).getTime();
        return da - db;
    });

    const breakdown = materialSalesOnly.reduce((acc, s) => {
      if (!acc[s.materialType]) {
        acc[s.materialType] = { quantity: 0, trips: 0 };
      }
      acc[s.materialType].quantity += (s.quantityM3 || 0);
      acc[s.materialType].trips += (s.trips || 0);
      return acc;
    }, {} as Record<string, { quantity: number, trips: number }>);

    let filteredSales = ledgerTransactions;
    if (activeTab === 'cash') {
        filteredSales = ledgerTransactions.filter(s => 
            ((s.paymentType === 'Cash' || s.paymentType?.startsWith('Daily-')) && s.paymentMethod === 'Cash' && !s.isPayLaterToday) || 
            (s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Cash') ||
            s.materialType === 'تسوية صندوق (إضافة)'
        );
    }
    if (activeTab === 'transfer') {
        filteredSales = ledgerTransactions.filter(s => 
            ((s.paymentType === 'Cash' || s.paymentType?.startsWith('Daily-')) && s.paymentMethod === 'Transfer') || 
            (s.materialType === 'تحصيل نقدي (سند قبض)' && s.paymentMethod === 'Transfer')
        );
    }
    if (activeTab === 'credit') {
        filteredSales = ledgerTransactions.filter(s => 
            s.paymentType === 'Credit' || 
            s.paymentType === 'Advance' ||
            s.isPayLaterToday ||
            (s.materialType === 'قيد تسوية حساب (يدوي)' && s.paymentType === 'Credit')
        );
    }

    return { 
        isOwner,
        previousCarryoverSAR,
        adminDepositsSAR,
        adminWithdrawalsSAR,
        custodyTransfersSAR,
        cashSalesSAR, 
        transferSalesSAR,
        cashCollectionsSAR,
        debtCollectionsSAR,
        bankTransfersSAR,
        collectionsSAR: debtCollectionsSAR,
        expensesSAR: operationalExpensesSAR,
        dayExpenses: operationalExpenses,
        vendorCashPayments,
        vendorCashPaymentsSAR,
        vendorBankPayments: vendorBankPayments,
        vendorBankPaymentsSAR,
        adminMovements: [...adminDeposits, ...adminWithdrawals.map(w => ({...w, materialType: 'سحب مبالغ للإدارة (تسوية)'}))],
        grossBoxSAR,
        netBoxSAR,
        creditSAR, 
        totalRevenueSAR, 
        totalTaxSAR,
        totalM3, 
        cashTrips, 
        creditTrips, 
        totalTrips, 
        breakdown, 
        collections, 
        materialSalesOnly,
        filteredSales,
        dailyCustomerSummaries
    };
  }, [sales, expenses, activeTab, selectedDate, customers, profile]);

  const handleExportDailyExcel = () => {
    const salesData = stats.materialSalesOnly.map(s => ({
      'التاريخ': s.date?.toDate ? s.date.toDate().toLocaleString('ar-SA') : '',
      'رقم الفاتورة': s.receiptNumber,
      'رقم الدفتر': s.bookNumber,
      'العميل': s.customerName,
      'المادة': s.materialType,
      'الكمية (م3)': s.quantityM3,
      'رقم الشاحنة': s.truckNumber,
      'نوع الدفع': s.paymentType === 'Cash' ? 'نقدي' : 'آجل',
      'طريقة الدفع': s.paymentMethod === 'Transfer' ? 'تحويل' : s.paymentMethod === 'Cash' ? 'كاش' : 'آجل',
      'المبلغ الإجمالي': s.totalAmount,
      'المسؤول': s.recordedBy
    }));

    const collectionsData = stats.collections.map(c => ({
      'التاريخ': c.date?.toDate ? c.date.toDate().toLocaleString('ar-SA') : '',
      'رقم السند': c.receiptNumber,
      'العميل': c.customerName,
      'المبلغ': c.totalAmount,
      'طريقة التحصيل': c.paymentMethod === 'Transfer' ? 'تحويل' : 'كاش',
      'المستلم': c.recordedBy
    }));

    const expensesData = stats.dayExpenses.map(e => ({
      'التاريخ': e.date?.toDate ? e.date.toDate().toLocaleString('ar-SA') : '',
      'المبلغ': e.amount,
      'البيان': e.description,
      'الفئة': e.category,
      'المستلم': e.recipient,
      'المسؤول': e.recordedBy
    }));

    const bankPaymentsData = stats.vendorBankPayments.map(e => ({
      'التاريخ': e.date?.toDate ? e.date.toDate().toLocaleString('ar-SA') : '',
      'المبلغ': e.amount,
      'البيان': e.description,
      'المستلم/المورد': e.category,
      'المسؤول': e.recordedBy
    }));

    const dailyCustomersData = stats.dailyCustomerSummaries.map(c => ({
      'اسم العميل': c.name,
      'إجمالي الأحمال (الردود)': c.loads,
      'إجمالي الأمتار': c.totalM3,
      'المبلغ الإجمالي (عليه)': c.totalOwed,
      'تفاصيل المواد': Object.entries(c.materialBreakdown || {}).map(([m, d]: [string, any]) => `${m}: ${d.loads} رد (${d.m3}م) بـ ${d.amount} ريال`).join(' | ')
    }));

    exportMultiSheetExcel([
      { data: salesData, sheetName: 'المبيعات' },
      { data: collectionsData, sheetName: 'التحصيلات' },
      { data: expensesData, sheetName: 'المصروفات التشغيلية' },
      { data: bankPaymentsData, sheetName: 'سداد موردين (حوالات)' },
      { data: dailyCustomersData, sheetName: 'كشوف العملاء اليوميين' }
    ], `تقرير_يومي_${selectedDate}`);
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

  const handleUpdateExpense = async () => {
    if (!editingExpense || isUpdating) return;
    setIsUpdating(true);
    try {
        await updateDoc(doc(db, 'expenses', editingExpense.id), expenseEditForm);
        
        // Also update the linked advance if it's salary
        if (expenseEditForm.category === 'سلف ورواتب') {
            const qSalaries = query(collection(db, 'salaries'), where('expenseId', '==', editingExpense.id));
            const snap = await getDocs(qSalaries);
            for (const d of snap.docs) {
                await updateDoc(doc(db, 'salaries', d.id), {
                    netPaid: expenseEditForm.amount || 0,
                    advanceNotes: expenseEditForm.description || '',
                    deductions: (expenseEditForm.description?.includes('سلفة') || expenseEditForm.description?.includes('مقدم') || expenseEditForm.description?.includes('سلفه')) ? (expenseEditForm.amount || 0) : 0,
                    employeeName: expenseEditForm.recipient
                });
            }
        }
        
        setEditingExpense(null);
        alert("تم تحديث المصروف بنجاح!");
    } catch (e) {
        alert("فشل تحديث المصروف");
    } finally {
        setIsUpdating(false);
    }
  };

  return (
    <>
    <div className="space-y-8 pb-12 hidden-print" dir="rtl">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
            <h1 className="text-4xl font-black text-brand-primary">شاشة اليومية</h1>
            <p className="text-slate-400 font-bold mt-1">تتبع المبيعات، التحصيلات، والمصروفات اللحظية</p>
            <div className="flex gap-2 mt-4">
                <Button 
                    onClick={() => setCollectionModalOpen(true)} 
                    disabled={activePlant?.id === 'total'}
                    className={cn(
                        "bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2",
                        activePlant?.id === 'total' && "opacity-50 cursor-not-allowed grayscale"
                    )}
                >
                    <Plus className="w-4 h-4" /> تسجيل سند قبض (تحصيل)
                </Button>
                <Button 
                    onClick={() => setExpenseModalOpen(true)} 
                    variant="outline" 
                    disabled={activePlant?.id === 'total'}
                    className={cn(
                        "border-rose-200 text-rose-600 hover:bg-rose-50 font-bold gap-2",
                        activePlant?.id === 'total' && "opacity-50 cursor-not-allowed grayscale"
                    )}
                >
                    <Minus className="w-4 h-4" /> تسجيل مصروف (صرفية)
                </Button>
            </div>
            {activePlant?.id === 'total' && (
                <p className="text-[10px] text-amber-600 font-bold mt-2">⚠️ لا يمكن إضافة سندات قبض أو صرف في وضع "الإجمالي". يرجى اختيار كسارة محددة.</p>
            )}
            <div className="mt-4 flex items-center gap-2 bg-white/50 p-2 rounded-xl border border-dashed border-slate-300 w-fit">
                <span className="text-xs font-bold text-slate-500">اليوم المعروض:</span>
                <input 
                    type="date" 
                    value={selectedDate} 
                    onChange={e => setSelectedDate(e.target.value)}
                    className="bg-transparent border-none font-black text-brand-primary outline-none text-sm cursor-pointer"
                />
            </div>
            <div className="mt-2 flex gap-2">
                <Button 
                    onClick={handleExportDailyExcel}
                    variant="outline" 
                    className="border-slate-200 text-slate-600 hover:bg-slate-50 font-bold gap-2 text-xs"
                >
                    <Download className="w-4 h-4" /> تصدير إكسل
                </Button>
                <Button 
                    onClick={() => window.print()}
                    variant="outline" 
                    className="border-brand-primary text-brand-primary hover:bg-brand-primary/10 font-bold gap-2 text-xs"
                >
                    <Printer className="w-4 h-4" /> طباعة وتصدير PDF
                </Button>
            </div>
        </div>
        <div className="flex flex-col gap-3 w-full md:w-[400px]">
           {/* Row 1: Cash and Credit side by side */}
           <div className="grid grid-cols-2 gap-3">
              <Card className="px-5 py-3 border-2 border-emerald-100 bg-white">
                  <p className="text-[10px] font-bold text-slate-400">مبيعات كاش (ورقي)</p>
                  <p className="text-lg font-black text-emerald-600">{formatCurrency(stats.cashSalesSAR)}</p>
              </Card>
              <Card className="px-5 py-3 border-2 border-blue-100 bg-white">
                  <p className="text-[10px] font-bold text-slate-400">مبيعات حوالات (بنك)</p>
                  <p className="text-lg font-black text-blue-600">{formatCurrency(stats.transferSalesSAR)}</p>
              </Card>
           </div>
           
           {/* Row 1.5: Credit */}
           <Card className="px-5 py-3 border-2 border-rose-100 bg-white">
               <p className="text-[10px] font-bold text-slate-400">مبيعات الآجل (ذمم)</p>
               <p className="text-lg font-black text-rose-600">{formatCurrency(stats.creditSAR)}</p>
           </Card>
           
           {/* Row 2: Total Sales */}
           <Card className="px-5 py-3 border-2 border-blue-100 bg-blue-50/20">
              <div className="flex justify-between items-start">
                 <div>
                   <p className="text-[10px] font-bold text-blue-400">صافي المبيعات (قبل الضريبة)</p>
                   <p className="text-xl font-black text-blue-700">{formatCurrency(stats.totalRevenueSAR)}</p>
                 </div>
                 {stats.totalTaxSAR > 0 && (
                   <div className="text-left">
                       <p className="text-[10px] font-bold text-indigo-400">قيمة الضريبة (15%)</p>
                       <p className="text-xs font-black text-indigo-600">+{formatCurrency(stats.totalTaxSAR)}</p>
                   </div>
                 )}
              </div>
           </Card>

           {/* Row 3: Collections */}
           <Card className="px-5 py-3 border-2 border-amber-100 bg-amber-50/20">
              <p className="text-[10px] font-bold text-amber-500">تحصيلات الديون (إجمالي)</p>
              <p className="text-xl font-black text-amber-600">{formatCurrency((stats.cashCollectionsSAR || 0) + (stats.debtCollectionsSAR || 0) + (stats.bankTransfersSAR || 0))}</p>
              {stats.debtCollectionsSAR > 0 && (
                <p className="text-[9px] text-amber-600/70 font-bold mt-1">يتضمن {formatCurrency(stats.debtCollectionsSAR)} استلام المالك</p>
              )}
           </Card>

           {/* Row 4: Today's Expenses */}
           <Card className="px-5 py-3 border-2 border-red-100 bg-white">
              <div className="flex justify-between items-center">
                <div>
                   <p className="text-[10px] font-bold text-red-500">صرفيات التشغيل والرواتب (نقد)</p>
                   <p className="text-xl font-black text-red-600">{formatCurrency(stats.expensesSAR)}</p>
                   {stats.adminWithdrawalsSAR > 0 && (
                     <p className="text-[9px] text-orange-600 font-bold mt-1">+ {formatCurrency(stats.adminWithdrawalsSAR)} مسحوبات إدارية</p>
                   )}
                </div>
                <div className="p-2 bg-red-50 rounded-lg">
                    <Receipt className="w-5 h-5 text-red-400" />
                </div>
              </div>
           </Card>

           {/* Row 4.5: Previous Day Carryover */}
           <Card className="px-5 py-3 border-2 border-slate-100 bg-slate-50 gap-2 flex justify-between items-center">
               <div>
                 <p className="text-[10px] font-bold text-slate-500">رصيد نقدية مرحل من الأيام السابقة</p>
                 <p className="text-lg font-black text-slate-700">{formatCurrency(stats.previousCarryoverSAR)}</p>
               </div>
               {isOwner && (
                   <Button 
                       onClick={() => {
                            setEditingAdjust(null);
                            setBoxAdjustForm({
                                amount: '',
                                type: 'add',
                                notes: '',
                                customDate: ''
                            });
                            setBoxAdjustModalOpen(true);
                       }}
                       variant="outline"
                       size="sm"
                       className="text-[10px] h-8 bg-white border-slate-200 text-slate-600 font-bold hover:bg-slate-100"
                   >
                       تسوية العهدة
                   </Button>
               )}
           </Card>

           {/* Row 5: Final Net Box Cash - LARGE */}
           <Card className="px-6 py-5 bg-emerald-600 text-white shadow-xl border-4 border-emerald-400 ring-4 ring-emerald-50 mt-1">
              <div className="flex justify-between items-center">
                <div>
                  <p className="text-xs font-bold text-emerald-100 uppercase tracking-widest">إجمالي النقدي الفعلي بالصندوق</p>
                  <p className="text-3xl font-black mt-1 leading-none">{formatCurrency(stats.netBoxSAR)}</p>
                  <div className="text-[10px] font-bold text-emerald-200 mt-2 space-y-0.5">
                    <p>(مرحل: {formatCurrency(stats.previousCarryoverSAR)}) + (مبيعات + تحصيل: {formatCurrency(stats.cashSalesSAR + stats.cashCollectionsSAR)})</p>
                    <p>+ (تغذية إدارة: {formatCurrency(stats.adminDepositsSAR)}) - (صرف تشغيلي: {formatCurrency(stats.expensesSAR)}) - (سحب إدارة: {formatCurrency(stats.adminWithdrawalsSAR)})</p>
                    {(stats.vendorCashPaymentsSAR > 0 || stats.custodyTransfersSAR > 0) && (
                      <p>- (موردين نقد: {formatCurrency(stats.vendorCashPaymentsSAR)}) - (عهد مناديب: {formatCurrency(stats.custodyTransfersSAR)})</p>
                    )}
                  </div>
                </div>
                <div className="text-emerald-300 opacity-20">
                   <svg className="w-12 h-12" fill="currentColor" viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V6h16v12zm-3-5h1v1h-1v-1zm-2-2h1v1h-1v-1zm-2 2h1v1h-1v-1zm-2-2h1v1h-1v-1z"/></svg>
                </div>
              </div>
           </Card>
        </div>
      </div>

      {/* Trips stats summary top */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4 bg-white border-2 border-gray-100 flex flex-col items-center">
              <p className="text-gray-500 font-bold text-xs mb-1">ردود الكاش</p>
              <p className="text-2xl font-black text-emerald-600">{stats.cashTrips}</p>
          </Card>
          <Card className="p-4 bg-white border-2 border-gray-100 flex flex-col items-center">
              <p className="text-gray-500 font-bold text-xs mb-1">ردود الآجل</p>
              <p className="text-2xl font-black text-red-600">{stats.creditTrips}</p>
          </Card>
          <Card className="p-4 bg-gray-100 border-2 border-gray-200 flex flex-col items-center">
              <p className="text-gray-500 font-bold text-xs mb-1">إجمالي الردود</p>
              <p className="text-2xl font-black text-brand-primary">{stats.totalTrips}</p>
          </Card>
          <Card className="p-4 bg-brand-accent/10 border-2 border-brand-accent/20 flex flex-col items-center">
              <p className="text-brand-accent font-bold text-xs mb-1">إجمالي الأمتار</p>
              <p className="text-2xl font-black text-brand-accent">{stats.totalM3.toLocaleString()} م³</p>
          </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Sidebar: Collections & Materials */}
        <div className="lg:col-span-1 space-y-6">
          <Card className="p-6 bg-white border-2 border-gray-100 shadow-sm">
            <h3 className="text-lg font-black text-gray-800 mb-6 border-b pb-2 flex items-center gap-2">
                <div className="w-2 h-6 bg-brand-accent rounded-full"></div>
                تفصيل الكميات والمواد
            </h3>
            <div className="space-y-6">
              {Object.entries(stats.breakdown).map(([material, data]: [string, any]) => (
                <div key={material} className="flex justify-between items-center group">
                  <div>
                    <p className="font-bold text-brand-primary group-hover:text-brand-accent transition-colors">{material}</p>
                    <p className="text-xs text-gray-400 font-bold">{data.trips} ردود</p>
                  </div>
                  <div className="text-left font-black text-slate-900 border-l-4 border-brand-accent pr-3">
                    {data.quantity.toLocaleString()} م³
                  </div>
                </div>
              ))}
              {Object.keys(stats.breakdown).length === 0 && (
                <p className="text-center text-gray-400 font-bold py-8 italic">لا توجد بيانات متاحة للمواد حالياً</p>
              )}
            </div>
          </Card>

          {/* New Expenses Sidebar Section */}
          <Card className="p-0 overflow-hidden border-2 border-rose-100 bg-white shadow-sm">
            <div className="p-4 bg-rose-50/50 border-b border-rose-100 flex items-center justify-between">
              <h3 className="font-black text-rose-900 flex items-center gap-2">
                صرفيات اليوم (Petty Cash)
              </h3>
              <span className="text-[10px] bg-rose-200 text-rose-800 px-2 py-0.5 rounded-full font-black">
                {expenses.length} بنود
              </span>
            </div>
            <div className="max-h-[300px] overflow-y-auto">
                <Table className="w-full text-xs text-right">
                    <Thead className="bg-slate-50 text-slate-400 font-bold border-b">
                        <Tr>
                            <Th className="p-3 block whitespace-nowrap overflow-hidden text-ellipsis w-auto">البيان</Th>
                            <Th className="p-3 text-center block whitespace-nowrap overflow-hidden text-ellipsis w-auto">المبلغ</Th>
                        </Tr>
                    </Thead>
                    <Tbody className="divide-y divide-slate-50">
                        {stats.dayExpenses.map(e => (
                            <Tr key={e.id} className="hover:bg-rose-50/30">
                                <Td className="p-3 text-right">
                                    <div className="font-bold text-slate-600">{e.description}</div>
                                    <div className="flex flex-wrap items-center gap-1 text-[9px] text-slate-400 font-normal">
                                        <span>{e.category}</span>
                                        {e.recipient && <span>• المستلم: {e.recipient}</span>}
                                    </div>
                                </Td>
                                <Td className="p-3 font-black text-rose-600 text-center">
                                    <div className="flex flex-col items-center">
                                        <span>{formatCurrency(e.amount)}</span>
                                            {isOwner && (
                                                <div className="flex gap-2 mt-1">
                                                    <button 
                                                        onClick={() => {
                                                            setEditingExpense(e);
                                                            setExpenseEditForm({
                                                                amount: e.amount,
                                                                description: e.description,
                                                                category: e.category,
                                                                recipient: e.recipient,
                                                                materialType: 'مصاريف', // just for logic
                                                                employeeId: e.employeeId || ''
                                                            });
                                                        }}
                                                        className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-all"
                                                        title="تعديل المصروف"
                                                    >
                                                        <Edit2 className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button 
                                                        onClick={async () => {
                                                            if (window.confirm('هل أنت متأكد من حذف هذا المصروف؟')) {
                                                                try {
                                                                    await deleteDoc(doc(db, 'expenses', e.id));
                                                                    if (e.category === 'سلف ورواتب') {
                                                                        const qSalaries = query(collection(db, 'salaries'), where('expenseId', '==', e.id));
                                                                        const snap = await getDocs(qSalaries);
                                                                        for (const d of snap.docs) {
                                                                            await deleteDoc(doc(db, 'salaries', d.id));
                                                                        }
                                                                    }
                                                                    alert("تم حذف المصروف");
                                                                } catch (err) {
                                                                    alert("فشل الحذف");
                                                                }
                                                            }
                                                        }}
                                                        className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-all"
                                                        title="حذف المصروف"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}
                                    </div>
                                </Td>
                            </Tr>
                        ))}
                        {stats.dayExpenses.length === 0 && (
                            <Tr><Td colSpan={2} className="p-8 text-center text-slate-300 font-bold italic">لا توجد صرفيات مسجلة</Td></Tr>
                        )}
                    </Tbody>
                </Table>
            </div>
          </Card>

          {stats.vendorCashPayments && stats.vendorCashPayments.length > 0 && (
            <Card className="p-0 overflow-hidden border-2 border-orange-100 bg-white shadow-sm mt-4">
              <div className="p-4 bg-orange-50/50 border-b border-orange-100 flex items-center justify-between">
                <h3 className="font-black text-orange-900 flex items-center gap-2">
                  سداد موردين (نقدي)
                </h3>
                <span className="text-[10px] bg-orange-200 text-orange-800 px-2 py-0.5 rounded-full font-black">
                  {stats.vendorCashPayments.length} سداد
                </span>
              </div>
              <div className="max-h-[200px] overflow-y-auto">
                  <Table className="w-full text-xs text-right">
                      <Thead className="bg-slate-50 text-slate-400 font-bold border-b">
                          <Tr>
                              <Th className="p-3 block whitespace-nowrap overflow-hidden text-ellipsis w-auto">البيان</Th>
                              <Th className="p-3 text-center block whitespace-nowrap overflow-hidden text-ellipsis w-auto">المبلغ</Th>
                          </Tr>
                      </Thead>
                      <Tbody className="divide-y divide-slate-50">
                          {stats.vendorCashPayments.map((e: any) => (
                              <Tr key={e.id} className="hover:bg-orange-50/30">
                                  <Td className="p-3 text-right">
                                      <div className="font-bold text-slate-600">{e.description}</div>
                                  </Td>
                                  <Td className="p-3 font-black text-orange-600 text-center">
                                      {formatCurrency(e.amount)}
                                  </Td>
                              </Tr>
                          ))}
                      </Tbody>
                  </Table>
              </div>
            </Card>
          )}

          {stats.vendorBankPayments.length > 0 && (
            <Card className="p-0 overflow-hidden border-2 border-teal-100 bg-white shadow-sm mt-4">
              <div className="p-4 bg-teal-50/50 border-b border-teal-100 flex items-center justify-between">
                <h3 className="font-black text-teal-900 flex items-center gap-2">
                  سداد موردين (حوالات بنكية)
                </h3>
                <span className="text-[10px] bg-teal-200 text-teal-800 px-2 py-0.5 rounded-full font-black">
                  {stats.vendorBankPayments.length} حوالة
                </span>
              </div>
              <div className="max-h-[200px] overflow-y-auto">
                  <Table className="w-full text-xs text-right">
                      <Thead className="bg-slate-50 text-slate-400 font-bold border-b">
                          <Tr>
                              <Th className="p-3 block whitespace-nowrap overflow-hidden text-ellipsis w-auto">البيان</Th>
                              <Th className="p-3 text-center block whitespace-nowrap overflow-hidden text-ellipsis w-auto">المبلغ</Th>
                          </Tr>
                      </Thead>
                      <Tbody className="divide-y divide-slate-50">
                          {stats.vendorBankPayments.map(e => (
                              <Tr key={e.id} className="hover:bg-teal-50/30">
                                  <Td className="p-3 text-right">
                                      <div className="font-bold text-slate-600">{e.description}</div>
                                  </Td>
                                  <Td className="p-3 font-black text-teal-600 text-center">
                                      {formatCurrency(e.amount)}
                                  </Td>
                              </Tr>
                          ))}
                      </Tbody>
                  </Table>
              </div>
            </Card>
          )}

          {/* New Collections Sidebar Section */}
          <Card className="p-0 overflow-hidden border-2 border-emerald-100 bg-white shadow-sm">
            <div className="p-4 bg-emerald-50/50 border-b border-emerald-100 flex items-center justify-between">
              <h3 className="font-black text-emerald-900 flex items-center gap-2">
                تحصيلات الديون (سندات القبض)
              </h3>
              <span className="text-[10px] bg-emerald-200 text-emerald-800 px-2 py-0.5 rounded-full font-black">
                {stats.collections.length} عمليات
              </span>
            </div>
            <div className="max-h-[400px] overflow-y-auto">
                <Table className="w-full text-xs text-right">
                    <Thead className="bg-slate-50 text-slate-400 font-bold border-b">
                        <Tr>
                            <Th className="p-3 block whitespace-nowrap overflow-hidden text-ellipsis w-[120px]">العميل / السيارة</Th>
                            <Th className="p-3 text-center block w-auto">المبلغ</Th>
                        </Tr>
                    </Thead>
                    <Tbody className="divide-y divide-slate-50">
                        {stats.collections.map(r => (
                            <Tr key={r.id} className="hover:bg-emerald-50/30">
                                <Td className="p-3">
                                    <div className="font-bold text-brand-primary whitespace-nowrap">
                                        {r.customerName}
                                        {r.truckNumber && <span className="mr-2 text-brand-accent">({r.truckNumber})</span>}
                                    </div>
                                    {r.notes && <div className="text-[9px] text-slate-400 font-normal">{r.notes}</div>}
                                </Td>
                                <Td className="p-3 font-black text-emerald-600 text-center">
                                    <div className="flex flex-col items-center">
                                        <span>{formatCurrency(r.totalAmount)}</span>
                                        {isOwner && (
                                            <div className="flex gap-2 mt-1">
                                                <button 
                                                    onClick={() => {
                                                        setEditingSale(r);
                                                        setSaleEditForm({
                                                            customerName: r.customerName,
                                                            totalAmount: r.totalAmount,
                                                            paymentMethod: r.paymentMethod,
                                                            notes: r.notes || '',
                                                            recipientName: r.recipientName || '',
                                                            bankAccountName: r.bankAccountName || '',
                                                            receivedAt: r.receivedAt,
                                                            truckNumber: r.truckNumber || '',
                                                            receiptNumber: r.receiptNumber || '',
                                                            materialType: r.materialType,
                                                            paymentType: r.paymentType
                                                        });
                                                    }}
                                                    className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-all"
                                                    title="تعديل السند"
                                                >
                                                    <Edit2 className="w-3.5 h-3.5" />
                                                </button>
                                                <button 
                                                    onClick={async () => {
                                                        if (window.confirm('هل أنت متأكد من حذف هذا التحصيل؟ سيؤثر ذلك على رصيد العميل.')) {
                                                            try {
                                                                await deleteDoc(doc(db, 'sales', r.id));
                                                                alert("تم الحذف بنجاح");
                                                            } catch (err) {
                                                                alert("فشل الحذف");
                                                            }
                                                        }
                                                    }}
                                                    className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-all"
                                                    title="حذف السند"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </Td>
                            </Tr>
                        ))}
                        {stats.collections.length === 0 && (
                            <Tr><Td colSpan={2} className="p-12 text-center text-slate-300 font-bold italic">لا توجد تحصيلات اليوم</Td></Tr>
                        )}
                    </Tbody>
                </Table>
            </div>
          </Card>

          {/* Admin Movements Section */}
          <Card className="p-0 overflow-hidden border-2 border-amber-100 bg-white shadow-sm">
            <div className="p-4 bg-amber-50/50 border-b border-amber-100 flex items-center justify-between">
              <h3 className="font-black text-amber-900 flex items-center gap-2">
                حركات عهد المدير / الإدارة
              </h3>
              <span className="text-[10px] bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full font-black">
                {stats.adminMovements.length} عمليات
              </span>
            </div>
            <div className="max-h-[300px] overflow-y-auto">
                <Table className="w-full text-xs text-right">
                    <Thead className="bg-slate-50 text-slate-400 font-bold border-b">
                        <Tr>
                            <Th className="p-3 whitespace-nowrap block w-[160px] overflow-hidden text-ellipsis">البيان / النوع</Th>
                            <Th className="p-3 text-center block w-auto">المبلغ</Th>
                        </Tr>
                    </Thead>
                    <Tbody className="divide-y divide-slate-50">
                        {stats.adminMovements.map((move: any) => (
                            <Tr key={move.id} className="hover:bg-amber-50/30 font-bold">
                                <Td className="p-3">
                                    <div className={cn(
                                        "text-[10px] px-1.5 py-0.5 rounded-full inline-block mb-1",
                                        move.materialType === 'تسوية صندوق (إضافة)' ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"
                                    )}>
                                        {move.materialType === 'تسوية صندوق (إضافة)' ? 'تغذية صندوق (عهد)' : 'سحب مبالغ للإدارة'}
                                    </div>
                                    <div className="text-slate-600 truncate max-w-[150px]">{move.notes || move.description}</div>
                                </Td>
                                <Td className={cn(
                                    "p-3 text-center font-black",
                                    move.materialType === 'تسوية صندوق (إضافة)' ? "text-emerald-600" : "text-orange-600"
                                )}>
                                    <div className="flex flex-col items-center">
                                       <span>{move.materialType === 'تسوية صندوق (إضافة)' ? '+' : '-'}{formatCurrency(move.totalAmount || move.amount)}</span>
                                       {isOwner && (
                                            <div className="flex gap-2 mt-1">
                                                <button 
                                                    onClick={() => {
                                                        const isWithdrawal = move.materialType === 'سحب مبالغ للإدارة (تسوية)';
                                                        setEditingAdjust({ id: move.id, type: isWithdrawal ? 'withdraw' : 'add' });
                                                        setBoxAdjustForm({
                                                            amount: (move.totalAmount || move.amount).toString(),
                                                            type: isWithdrawal ? 'withdraw' : 'add',
                                                            notes: move.notes || move.description || '',
                                                            customDate: move.date?.toDate ? move.date.toDate().toISOString().split('T')[0] : ''
                                                        });
                                                        setBoxAdjustModalOpen(true);
                                                    }}
                                                    className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-all"
                                                    title="تعديل الحركة"
                                                >
                                                    <Edit2 className="w-3.5 h-3.5" />
                                                </button>
                                                <button 
                                                    onClick={async () => {
                                                        if (window.confirm('حذف حركة الإدارة؟')) {
                                                            try {
                                                                const col = move.materialType === 'تسوية صندوق (إضافة)' ? 'sales' : 'expenses';
                                                                await deleteDoc(doc(db, col, move.id));
                                                                alert("تم الحذف");
                                                            } catch (err) {
                                                                alert("فشل الحذف");
                                                            }
                                                        }
                                                    }}
                                                    className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-all"
                                                    title="حذف الحركة"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                       )}
                                    </div>
                                </Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </div>
          </Card>
        </div>

        {/* Sales Table */}
        <div className="lg:col-span-2 space-y-4">
          {stats.dailyCustomerSummaries.filter(c => c.hasDaily || customers.find(cust => cust.name === c.name)?.isEndOfDayPayer).length > 0 && (
              <Card className="p-0 overflow-hidden border-2 border-amber-500 shadow-xl bg-gradient-to-r from-amber-50 to-white">
                <div className="bg-amber-100 p-4 border-b border-amber-200 flex justify-between items-center">
                  <h3 className="font-black text-amber-900 text-lg flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                    تحصيلات العملاء اليوميين (سيحاسب نهاية اليوم)
                  </h3>
                  <span className="text-xs bg-amber-200 px-3 py-1 rounded-full font-bold text-amber-800">يجب تسويتها قبل إغلاق اليومية</span>
                </div>
                <div className="p-4">
                  <Table className="w-full text-right" dir="rtl">
                      <Thead>
                          <Tr className="text-amber-800 border-b border-amber-200">
                              <Th className="pb-3 text-right">اسم العميل</Th>
                              <Th className="pb-3 text-center">المبلغ المطلوب لليوم</Th>
                              <Th className="pb-3 text-center">المسدد فعلياً اليوم</Th>
                              <Th className="pb-3 text-center">المتبقي</Th>
                              <Th className="pb-3 text-center">إجراء</Th>
                          </Tr>
                      </Thead>
                      <Tbody>
                          {stats.dailyCustomerSummaries.filter(c => c.hasDaily || customers.find(cust => cust.name === c.name)?.isEndOfDayPayer).map(c => (
                              <Tr key={c.name} className="border-b border-amber-100 last:border-0 hover:bg-white transition-colors">
                                  <Td className="py-4 font-black text-lg text-slate-800 w-[30%]">{c.name}</Td>
                                  <Td className="py-4 text-center font-bold text-slate-600">{formatCurrency(c.totalDailyOwed)}</Td>
                                  <Td className="py-4 text-center font-bold text-emerald-600">{formatCurrency(c.totalCollectedToday)}</Td>
                                  <Td className="py-4 text-center">
                                      {c.remainingDaily > 0 ? (
                                          <span className="bg-rose-100 text-rose-700 px-3 py-1 rounded-full font-black">
                                            باقي {formatCurrency(c.remainingDaily)}
                                          </span>
                                      ) : (
                                          <span className="bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full font-black flex items-center justify-center gap-1 w-fit mx-auto">
                                            <CheckCircle className="w-4 h-4" /> تمت التسوية
                                          </span>
                                      )}
                                  </Td>
                                  <Td className="py-4 text-center">
                                      {c.remainingDaily > 0 && (
                                          <Button 
                                            size="sm" 
                                            className="bg-amber-600 hover:bg-amber-700 font-bold text-white shadow-sm"
                                            onClick={() => {
                                                setCollectionForm({
                                                    ...collectionForm,
                                                    customerName: c.name,
                                                    amount: c.remainingDaily.toString(),
                                                    method: 'Cash',
                                                    receivedAt: 'Plant',
                                                    notes: 'تسوية حساب مبيعات اليوم',
                                                    readOnlyCustomerName: true
                                                });
                                                setCollectionModalOpen(true);
                                            }}
                                          >
                                              إنشاء سند قبض
                                          </Button>
                                      )}
                                  </Td>
                              </Tr>
                          ))}
                      </Tbody>
                  </Table>
                </div>
              </Card>
          )}

          <div className="flex p-1 bg-slate-100 rounded-xl w-fit">
              <button 
                onClick={() => setActiveTab('all')}
                className={cn("px-6 py-2 rounded-lg font-bold text-sm transition-all", activeTab === 'all' ? "bg-white shadow-sm text-brand-primary" : "text-slate-500 hover:text-slate-700")}
              >
                  الكل
              </button>
              <button 
                onClick={() => setActiveTab('cash')}
                className={cn("px-6 py-2 rounded-lg font-bold text-sm transition-all", activeTab === 'cash' ? "bg-white shadow-sm text-emerald-600" : "text-slate-500 hover:text-slate-700")}
              >
                  كاش اليوم
              </button>
              <button 
                onClick={() => setActiveTab('transfer')}
                className={cn("px-6 py-2 rounded-lg font-bold text-sm transition-all", activeTab === 'transfer' ? "bg-white shadow-sm text-blue-600" : "text-slate-500 hover:text-slate-700")}
              >
                  حوالات بنكية
              </button>
              <button 
                onClick={() => setActiveTab('credit')}
                className={cn("px-6 py-2 rounded-lg font-bold text-sm transition-all", activeTab === 'credit' ? "bg-white shadow-sm text-rose-600" : "text-slate-500 hover:text-slate-700")}
              >
                  الآجل (مدين)
              </button>
          </div>

          <Card className="p-0 overflow-hidden border-2 border-gray-100 shadow-sm">
            <div className="bg-gray-50/80 p-4 border-b border-gray-100 flex justify-between items-center">
              <h3 className="font-black text-gray-700">سجل حركة العمليات اليومية</h3>
              <span className="text-xs bg-gray-200 px-3 py-1 rounded-full font-bold text-gray-500">{stats.filteredSales.length} عملية</span>
            </div>
            <div className="overflow-x-auto text-nowrap">
              <Table className="w-full text-right" dir="rtl">
                <Thead className="bg-gray-50 text-gray-400 text-[11px] uppercase tracking-wider font-black border-b border-gray-100">
                  <Tr>
                    <Th className="py-2 px-2 text-center w-[40px]">#</Th>
                    <Th className="py-2 px-2 text-center w-[80px]">الكسارة</Th>
                    <Th className="py-2 px-3">العميل</Th>
                    <Th className="py-2 px-3">المادة</Th>
                    <Th className="py-2 px-2 text-center">الأمتار</Th>
                    <Th className="py-2 px-3 text-center">المبلغ</Th>
                    <Th className="py-2 px-3 text-center">وسيلة القبض</Th>
                    <Th className="py-2 px-3 text-center w-[80px]">الحالة</Th>
                    <Th className="py-2 px-2 text-center w-[80px]">السيارة</Th>
                    <Th className="py-2 px-2 text-center w-[60px]">رقم السند</Th>
                    {isOwner && <Th className="py-2 px-1 text-center w-[40px]">إجراء</Th>}
                  </Tr>
                </Thead>
                <Tbody className="divide-y divide-gray-100 bg-white">
                  {loading ? (
                    <Tr><Td colSpan={isOwner ? 11 : 10} className="text-center py-20 text-gray-400 font-bold">جاري تحميل البيانات...</Td></Tr>
                  ) : stats.filteredSales.length === 0 ? (
                    <Tr><Td colSpan={isOwner ? 11 : 10} className="text-center py-20 text-gray-400 font-bold italic">لا توجد مبيعات في هذا القسم.</Td></Tr>
                  ) : (
                    stats.filteredSales.map((sale, index) => {
                      const plant = plants.find(p => p.id === sale.plantId);
                      return (
                      <Tr key={sale.id} className="hover:bg-brand-primary/[0.02] transition-colors group">
                        <Td className="py-2 px-2 text-center text-[10px] text-gray-300 font-bold">{index + 1}</Td>
                        <Td className="py-2 px-2 text-center">
                            {plant && <PlantBadge plantId={plant.id} name={plant.name} />}
                        </Td>
                        <Td className="py-2 px-3 font-bold text-gray-800 break-words whitespace-normal">{sale.customerName}</Td>
                        <Td className="py-2 px-3 break-words whitespace-normal">
                            <div className={cn(
                                "font-bold text-xs",
                                sale.materialType === 'تحصيل نقدي (سند قبض)' ? "text-emerald-600" : 
                                sale.materialType === 'تسوية صندوق (إضافة)' || sale.materialType === 'سحب مبالغ للإدارة (تسوية)' ? "text-amber-600" : "text-gray-500"
                            )} data-material-type={sale.materialType}>
                                {sale.materialType === 'تحصيل نقدي (سند قبض)' ? 'تحصيل دفعة عميل (سند قبض)' : 
                                 sale.materialType === 'تسوية صندوق (إضافة)' ? 'تغذية صندوق (تسوية)' :
                                 sale.materialType === 'سحب مبالغ للإدارة (تسوية)' ? 'سحب إدارة (تسوية)': sale.materialType}
                            </div>
                            {sale.notes && <div className="text-[9px] text-slate-400 font-normal mt-0.5">{sale.notes}</div>}
                        </Td>
                        <Td className="py-2 px-2 font-black text-slate-800 text-center">
                            {sale.materialType === 'تحصيل نقدي (سند قبض)' ? '-' : `${sale.quantityM3} م³`}
                        </Td>
                        <Td className="py-2 px-3 font-black text-slate-900 text-center">
                            <div className="flex flex-col items-center">
                                <span>{formatCurrency(sale.totalAmount)}</span>
                                <div className="flex flex-wrap gap-1 mt-1 justify-center">
                                    {sale.isTaxEnabled && (
                                        <span className={cn(
                                            "text-[8px] px-1.5 py-0.5 rounded border font-black whitespace-nowrap",
                                            sale.taxMethod === 'inclusive' ? "bg-indigo-50 text-indigo-600 border-indigo-100" : "bg-emerald-50 text-emerald-600 border-emerald-100"
                                        )}>
                                            {sale.taxMethod === 'inclusive' ? 'شامل الضريبة' : 'ضريبة إضافية'}
                                        </span>
                                    )}
                                    {sale.discountAmount && sale.discountAmount > 0 && (
                                        <span className="text-[8px] px-1.5 py-0.5 rounded border bg-rose-50 text-rose-500 border-rose-100 font-black whitespace-nowrap">
                                            خصم {formatCurrency(sale.discountAmount)}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </Td>
                        <Td className="py-2 px-3 text-center">
                            <span className={cn(
                                "inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold",
                                sale.paymentMethod === 'Cash' ? "text-emerald-700 bg-emerald-50" : 
                                sale.paymentMethod === 'Transfer' ? "text-blue-700 bg-blue-50" : 
                                sale.paymentMethod?.startsWith('Daily-') ? "text-amber-700 bg-amber-50 border border-amber-100" :
                                "text-slate-400 bg-slate-50"
                            )}>
                                {sale.paymentMethod === 'Cash' ? 'نقدي (موقع)' : 
                                 sale.paymentMethod === 'Transfer' ? 'تحويل بنكي' : 
                                 sale.paymentMethod?.startsWith('Daily-') ? 'حساب يومي' : 'آجل'}
                            </span>
                        </Td>
                        <Td className="py-2 px-3 text-center">
                          <span className={cn(
                            "px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest",
                            sale.paymentType === 'Cash' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 
                            sale.paymentType === 'Advance' ? 'bg-amber-100 text-amber-700 border border-amber-200' : 
                            sale.paymentType === 'Daily' ? 'bg-amber-600 text-white border border-amber-700 shadow-sm' :
                            'bg-rose-100 text-rose-700 border border-rose-200'
                          )}>
                            {sale.paymentType === 'Cash' ? 'كاش' : 
                             sale.paymentType === 'Daily' ? 'يومي' : 'آجل'}
                          </span>
                        </Td>
                        <Td className="py-2 px-2 text-center truncate">
                            <span className="bg-slate-100 text-brand-primary px-2 py-1 rounded-lg font-black text-[10px] border border-slate-200 whitespace-nowrap">
                                {sale.truckNumber || '-'}
                            </span>
                        </Td>
                        <Td className="py-2 px-2 text-gray-600 font-black text-center whitespace-nowrap text-[10px]">{sale.receiptNumber || '-'}</Td>
                        {isOwner && (
                            <Td className="py-2 px-1 text-center">
                                <div className="flex flex-col xl:flex-row items-center justify-center gap-1 relative z-10 w-full h-full">
                                    <button 
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (sale.materialType === 'تسوية صندوق (إضافة)') {
                                              setEditingAdjust({id: sale.id, type: 'add'});
                                              setBoxAdjustForm({type: 'add', amount: sale.totalAmount.toString(), notes: sale.notes || '', customDate: sale.date?.toDate ? sale.date.toDate().toISOString().split('T')[0] : ''});
                                              setBoxAdjustModalOpen(true);
                                            } else {
                                                setEditingSale(sale);
                                                setSaleEditForm({
                                                    customerName: sale.customerName,
                                                    materialType: sale.materialType,
                                                    quantityM3: sale.quantityM3,
                                                    totalAmount: sale.totalAmount,
                                                    truckNumber: sale.truckNumber,
                                                    notes: sale.notes || '',
                                                    receiptNumber: sale.receiptNumber,
                                                    paymentType: sale.paymentType,
                                                    paymentMethod: sale.paymentMethod,
                                                    bookNumber: sale.bookNumber,
                                                    recipientName: sale.recipientName,
                                                    bankAccountName: sale.bankAccountName,
                                                    receivedAt: sale.receivedAt
                                                });
                                            }
                                        }}
                                        className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded transition-all shadow-sm flex-1 xl:flex-none"
                                        title="تعديل"
                                    >
                                        <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            if (window.confirm('بعد حذف هذه العملية، سيتم إعادة الأوزان والديون إلى سابق عهدها. هل أنت متأكد؟')) {
                                                try {
                                                   await deleteDoc(doc(db, 'sales', sale.id));
                                                   alert("تم حذف الفاتورة بنجاح");
                                                } catch (err) {
                                                   alert("فشل حذف الفاتورة");
                                                }
                                            }
                                        }}
                                        className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded transition-all shadow-sm flex-1 xl:flex-none"
                                        title="حذف الفاتورة"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </Td>
                        )}
                      </Tr>
                    );
                    })
                  )}
                </Tbody>
              </Table>
            </div>
          </Card>
        </div>
      </div>

      {/* Expense Entry Modal */}
      {expenseModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl border-4 border-rose-50">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-100 rounded-lg"><Minus className="w-5 h-5 text-rose-600" /></div>
                <h3 className="text-xl font-black text-brand-primary">تسجيل صرفية جديدة</h3>
              </div>
              <button 
                onClick={() => setExpenseModalOpen(false)} 
                className="text-gray-400 hover:text-red-500 transition-colors"
                disabled={savingExpense}
              >
                <X />
              </button>
            </div>

            <div className="space-y-4">
              {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && (
                  <div className="space-y-2 p-3 bg-indigo-50 border-2 border-indigo-100 rounded-xl mb-4">
                      <Label className="text-indigo-800 font-black">تاريخ الصرفية (صلاحية الإدارة)</Label>
                      <Input 
                          type="date"
                          value={expenseForm.customDate}
                          onChange={e => setExpenseForm({...expenseForm, customDate: e.target.value})}
                          className="font-bold border-indigo-200"
                          disabled={savingExpense}
                      />
                  </div>
              )}
              <div className="space-y-2">
                <Label>بند الصرف (التصنيف)</Label>
                <select 
                  className="w-full bg-slate-50 border-0 rounded-xl p-4 font-bold outline-none focus:ring-2 focus:ring-rose-500 transition-all cursor-pointer"
                  value={expenseForm.category}
                  onChange={e => {
                    const cat = e.target.value;
                    setExpenseForm({ ...expenseForm, category: cat, employeeId: '' });
                  }}
                  disabled={savingExpense}
                >
                  {EXPENSE_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {(expenseForm.category === 'سلف ورواتب') && (
                <div className="space-y-4 animate-in slide-in-from-top-2 duration-300">
                    <div className="space-y-2">
                        <Label className="text-brand-primary font-black">اختيار الموظف</Label>
                        <select 
                            className="w-full bg-blue-50 border-2 border-blue-100 rounded-xl p-4 font-bold outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer"
                            value={expenseForm.employeeId}
                            onChange={e => {
                                const empId = e.target.value;
                                const emp = hrStaff.find(s => s.id === empId);
                                setExpenseForm({
                                    ...expenseForm, 
                                    employeeId: empId, 
                                    recipient: emp ? emp.name : ''
                                });
                            }}
                            disabled={savingExpense}
                        >
                            <option value="">-- اختر الموظف من القائمة --</option>
                            {hrStaff.map(s => (
                                <option key={s.id} value={s.id}>{s.name} ({s.position})</option>
                            ))}
                        </select>
                    </div>

                    {expenseForm.employeeId && (() => {
                        const stats = getEmployeeLedgerStats(expenseForm.employeeId);
                        if (!stats) return null;
                        const currentAmountBeingPaid = parseFloat(expenseForm.amount) || 0;
                        const remainingBalance = Math.max(0, stats.totalEntitlement - currentAmountBeingPaid);

                        return (
                            <div className="bg-slate-50 rounded-2xl p-4 space-y-3 shadow-inner border border-slate-200 animate-in fade-in zoom-in duration-300">
                                <div className="flex justify-between items-center border-b border-slate-200 pb-2">
                                    <span className="text-xs text-slate-500 font-bold">الراتب الأساسي المعتمد:</span>
                                    <span className="font-black text-slate-800">{formatCurrency(stats.salary)}</span>
                                </div>
                                
                                <div className="space-y-1">
                                    <div className="flex justify-between items-center text-rose-600">
                                        <span className="text-xs font-bold">الرصيد المستحق للموظف (قبل الصرف):</span>
                                        <span className="font-black text-lg">{formatCurrency(stats.totalEntitlement)}</span>
                                    </div>
                                    <p className="text-[10px] text-slate-400 text-left">(ديون رواتب سابقة وحالية لم تُصرف)</p>
                                </div>

                                <div className="bg-emerald-50 border border-emerald-100 p-3 rounded-xl flex justify-between items-center">
                                    <span className="text-xs text-emerald-800 font-bold block">المتبقي له بعد خصم هذا المبلغ:</span>
                                    <span className="font-black text-xl text-emerald-600 tracking-tighter">
                                        {formatCurrency(remainingBalance)}
                                    </span>
                                </div>
                                
                                {stats.monthsWorked === 0 && (
                                    <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 mt-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 animate-pulse" />
                                        <p className="text-[10px] text-amber-700 font-bold leading-relaxed">
                                            تنبيه: لا يوجد سجل "تحضير" لهذا الموظف في النظام (رصيده 0). يرجى تحضيره من شاشة شؤون الموظفين أولاً.
                                        </p>
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </div>
              )}

              <div className="space-y-2 pt-2">
                <Label>المبلغ المنصرف (ريال)</Label>
                <Input 
                  autoFocus
                  type="number"
                  placeholder="0"
                  className="text-3xl font-black h-16 text-center text-rose-600 focus:ring-rose-500 bg-white shadow-sm border-2"
                  value={expenseForm.amount}
                  onChange={e => setExpenseForm({...expenseForm, amount: e.target.value})}
                  disabled={savingExpense}
                />
              </div>

              <div className="space-y-2">
                <Label>اسم المستفيد / المستلم</Label>
                <Input 
                  placeholder={expenseForm.category === 'سلف ورواتب' ? "اسم الموظف" : "اسم الجهة أو الشخص المستلم"}
                  className="font-bold bg-white border-slate-200"
                  value={expenseForm.recipient}
                  onChange={e => setExpenseForm({...expenseForm, recipient: e.target.value})}
                  disabled={savingExpense || (expenseForm.category === 'سلف ورواتب' && !!expenseForm.employeeId)}
                />
              </div>

              <div className="space-y-2">
                <Label>البيان / التفاصيل</Label>
                <Input 
                  placeholder={expenseForm.category === 'سلف ورواتب' ? "مثال: سلفة أسبوعية، راتب شهر 3..." : "مثال: بنزين للشيول، صيانة..."}
                  className="font-bold bg-white"
                  value={expenseForm.description}
                  onChange={e => setExpenseForm({...expenseForm, description: e.target.value})}
                  disabled={savingExpense}
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button 
                  onClick={handleAddExpense}
                  disabled={savingExpense || !expenseForm.amount}
                  className="flex-1 h-14 bg-rose-600 hover:bg-rose-700 font-bold shadow-lg"
                >
                  {savingExpense ? 'جاري الحفظ...' : 'تأكيد الخصم من النقدية'}
                </Button>
                <Button 
                  variant="outline"
                  onClick={() => setExpenseModalOpen(false)}
                  disabled={savingExpense}
                  className="flex-1 h-14 font-bold"
                >
                  إلغاء
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Collection Receipt Modal */}
      {collectionModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl border-4 border-emerald-50">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-100 rounded-lg"><Wallet className="w-5 h-5 text-emerald-600" /></div>
                <h3 className="text-xl font-black text-brand-primary">تسجيل سند قبض (تحصيل)</h3>
              </div>
              <button 
                onClick={() => setCollectionModalOpen(false)} 
                className="text-gray-400 hover:text-red-500 transition-colors"
                disabled={savingCollection}
              >
                <X />
              </button>
            </div>

            <div className="space-y-4">
              {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && (
                  <div className="space-y-2 p-3 bg-indigo-50 border-2 border-indigo-100 rounded-xl">
                      <Label className="text-indigo-800 font-black">تاريخ حركة القبض (صلاحية الإدارة)</Label>
                      <Input 
                          type="date"
                          value={collectionForm.customDate}
                          onChange={e => setCollectionForm({...collectionForm, customDate: e.target.value})}
                          className="font-bold border-indigo-200"
                          disabled={savingCollection}
                      />
                  </div>
              )}
              <div className="space-y-2">
                <Label>اسم العميل</Label>
                <div className="relative">
                  <select 
                    className="w-full bg-slate-50 border-0 rounded-xl p-4 font-bold outline-none focus:ring-2 focus:ring-emerald-500 transition-all h-14"
                    value={collectionForm.customerName}
                    onChange={e => setCollectionForm({...collectionForm, customerName: e.target.value})}
                    disabled={savingCollection || collectionForm.readOnlyCustomerName}
                  >
                    <option value="" disabled>اختر العميل من القائمة...</option>
                    {customers.filter(c => c.name !== "عملاء الكاش").map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>المبلغ المستلم</Label>
                <Input 
                  type="number"
                  placeholder="0.00"
                  className="text-2xl font-black h-16 text-center text-emerald-600 focus:ring-emerald-500"
                  value={collectionForm.amount}
                  onChange={e => setCollectionForm({...collectionForm, amount: e.target.value})}
                  disabled={savingCollection}
                />
              </div>

              <div className="space-y-4">
                {collectionForm.method === 'Cash' && (
                  <div className="space-y-2 animate-in slide-in-from-top-1 duration-200">
                      <Label className={cn("font-black", collectionForm.receivedAt === 'External' ? "text-amber-600" : "text-emerald-600")}>
                          اسم المستلم (إجباري)
                      </Label>
                      <Input 
                        placeholder={collectionForm.receivedAt === 'External' ? "من استلم المبلغ خارجياً؟" : "اسم المحاسب المستلم"}
                        className="font-bold border-slate-200 focus:ring-brand-primary"
                        value={collectionForm.recipientName}
                        onChange={e => setCollectionForm({...collectionForm, recipientName: e.target.value})}
                        disabled={savingCollection}
                      />
                  </div>
                )}

                {collectionForm.method === 'Transfer' && (
                  <div className="space-y-2 animate-in slide-in-from-top-1 duration-200">
                      <Label className="text-blue-600 font-black">على أي حساب تحولت؟ (إجباري)</Label>
                      <Input 
                        placeholder="اسم البنك أو صاحب الحساب"
                        className="font-bold border-blue-200 focus:ring-blue-500"
                        value={collectionForm.bankAccountName}
                        onChange={e => setCollectionForm({...collectionForm, bankAccountName: e.target.value})}
                        disabled={savingCollection}
                      />
                  </div>
                )}

                <div className="space-y-2">
                  <Label>ملاحظات السند (اختياري)</Label>
                  <Input 
                    placeholder="أي تفاصيل إضافية..."
                    className="font-bold border-slate-200"
                    value={collectionForm.notes}
                    onChange={e => setCollectionForm({...collectionForm, notes: e.target.value})}
                    disabled={savingCollection}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>جهة الاستلام (المكان)</Label>
                <div className="flex gap-2">
                    <button 
                        type="button"
                        disabled={collectionForm.method === 'Transfer'}
                        onClick={() => {
                            if (collectionForm.method === 'Transfer') {
                                alert("الحوالات لا تدخل عهدة المحاسب.");
                                return;
                            }
                            setCollectionForm({...collectionForm, receivedAt: 'Plant'});
                        }}
                        className={cn(
                            "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                            collectionForm.receivedAt === 'Plant' 
                                ? "bg-emerald-600 border-emerald-600 text-white" 
                                : "bg-white border-slate-100 text-slate-500 hover:border-emerald-200",
                            collectionForm.method === 'Transfer' && "opacity-40 grayscale cursor-not-allowed"
                        )}
                    >
                        المحاسب (داخل الكسارة)
                    </button>
                    <button 
                        type="button"
                        onClick={() => setCollectionForm({...collectionForm, receivedAt: 'External'})}
                        className={cn(
                            "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                            collectionForm.receivedAt === 'External' 
                                ? "bg-amber-600 border-amber-600 text-white" 
                                : "bg-white border-slate-100 text-slate-500 hover:border-amber-200"
                        )}
                    >
                        استلام خارجي / حوالة
                    </button>
                </div>
                {collectionForm.receivedAt === 'External' && (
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
                        onClick={() => setCollectionForm({...collectionForm, method: 'Cash'})}
                        className={cn(
                            "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                            collectionForm.method === 'Cash' 
                                ? "bg-emerald-600 border-emerald-600 text-white" 
                                : "bg-white border-slate-100 text-slate-500 hover:border-emerald-200"
                        )}
                    >
                        نقدي
                    </button>
                    <button 
                        type="button"
                        onClick={() => setCollectionForm({...collectionForm, method: 'Transfer', receivedAt: 'External'})}
                        className={cn(
                            "flex-1 py-3 px-2 rounded-xl font-bold text-xs border-2 transition-all",
                            collectionForm.method === 'Transfer' 
                                ? "bg-blue-600 border-blue-600 text-white" 
                                : "bg-white border-slate-100 text-slate-500 hover:border-blue-200"
                        )}
                    >
                        تحويل بنكي
                    </button>
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <Button 
                  onClick={handleAddCollection}
                  disabled={savingCollection || !collectionForm.amount || !collectionForm.customerName}
                  className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 font-bold shadow-lg"
                >
                  {savingCollection ? 'جاري الحفظ...' : 'تأكيد القبض'}
                </Button>
                <Button 
                  variant="outline"
                  onClick={() => setCollectionModalOpen(false)}
                  disabled={savingCollection}
                  className="flex-1 h-14 font-bold"
                >
                  إلغاء
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Box Adjustment Modal */}
      {boxAdjustModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-slate-100 rounded-full -mr-16 -mt-16 transition-transform group-hover:scale-110" />
            <div className="relative">
              <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-slate-50 text-slate-600 rounded-xl">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                      <h3 className="text-xl font-black text-slate-800">تسوية صندوق النقدي</h3>
                      <p className="text-xs font-bold text-slate-400 mt-1">خاص بإدارة المنشأة</p>
                  </div>
                </div>
                <button onClick={() => setBoxAdjustModalOpen(false)} className="text-gray-400 hover:text-red-500 transition-colors"><X /></button>
              </div>

              {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && (
                <div className="space-y-4 mb-4 border-b pb-4">
                     <Label className="text-slate-600 font-black">تاريخ حركة التسوية (سحب/تغذية للأيام السابقة):</Label>
                    <Input 
                      type="date" 
                      className="font-black h-12 border-2 border-slate-200"
                      value={boxAdjustForm.customDate}
                      onChange={e => setBoxAdjustForm({...boxAdjustForm, customDate: e.target.value})}
                      disabled={savingBoxAdjust}
                    />
                    <p className="text-[10px] text-slate-400 font-bold -mt-2">إذا تم ترك التاريخ فارغاً، سيتم التسجيل بتاريخ ووقت اليوم.</p>
                </div>
              )}

              <div className="flex gap-2 p-1 bg-slate-100 rounded-xl mb-4">
                  <button 
                      onClick={() => setBoxAdjustForm({...boxAdjustForm, type: 'withdraw'})}
                      className={cn(
                          "flex-1 py-2 rounded-lg font-bold text-sm transition-all",
                          boxAdjustForm.type === 'withdraw' ? "bg-rose-600 text-white shadow-md" : "text-slate-500 hover:bg-slate-200"
                      )}
                  >
                      سحب نقدية من المحاسبة
                  </button>
                  <button 
                      onClick={() => setBoxAdjustForm({...boxAdjustForm, type: 'add'})}
                      className={cn(
                          "flex-1 py-2 rounded-lg font-bold text-sm transition-all",
                          boxAdjustForm.type === 'add' ? "bg-emerald-600 text-white shadow-md" : "text-slate-500 hover:bg-slate-200"
                      )}
                  >
                      إيداع عهدة للمحاسبة
                  </button>
              </div>

              <div className="space-y-2 pt-2">
                <Label>المبلغ المالي (ريال)</Label>
                <Input 
                  autoFocus
                  type="number"
                  placeholder="0"
                  className={cn(
                      "text-3xl font-black h-16 text-center focus:ring bg-white shadow-sm border-2",
                      boxAdjustForm.type === 'withdraw' ? "text-rose-600 focus:ring-rose-200" : "text-emerald-600 focus:ring-emerald-200"
                  )}
                  value={boxAdjustForm.amount}
                  onChange={e => setBoxAdjustForm({...boxAdjustForm, amount: e.target.value})}
                  disabled={savingBoxAdjust}
                />
              </div>

              <div className="space-y-2 mt-4">
                <Label>البيان / تفاصيل التسوية</Label>
                <Input 
                  placeholder={boxAdjustForm.type === 'withdraw' ? "مثال: استلام إيراد اليوم من المحاسب..." : "مثال: إيداع كاش للعهدة اليومية.."}
                  className="font-bold bg-white border-slate-200"
                  value={boxAdjustForm.notes}
                  onChange={e => setBoxAdjustForm({...boxAdjustForm, notes: e.target.value})}
                  disabled={savingBoxAdjust}
                />
              </div>

              <div className="flex gap-3 pt-6">
                <Button 
                  onClick={handleBoxAdjust}
                  disabled={savingBoxAdjust || !boxAdjustForm.amount}
                  className={cn(
                      "flex-1 h-14 font-bold shadow-lg",
                      boxAdjustForm.type === 'withdraw' ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700" 
                  )}
                >
                  {savingBoxAdjust ? 'جاري التنفيذ...' : (boxAdjustForm.type === 'withdraw' ? 'تأكيد السحب' : 'تأكيد الإيداع')}
                </Button>
                <Button 
                  variant="outline"
                  onClick={() => setBoxAdjustModalOpen(false)}
                  disabled={savingBoxAdjust}
                  className="flex-1 h-14 font-bold"
                >
                  إلغاء
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Update Sale Modal */}
      {editingSale && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl">
            <h3 className="text-xl font-black text-brand-primary">
                {editingSale.materialType === 'تحصيل نقدي (سند قبض)' ? 'تعديل سند قبض' : 'تعديل بيانات الفاتورة'}
            </h3>
            <div className="space-y-4 max-h-[70vh] overflow-y-auto p-2 text-right" dir="rtl">
               <div className="space-y-2">
                   <Label>اسم العميل</Label>
                   <Input value={saleEditForm.customerName} onChange={e => setSaleEditForm({...saleEditForm, customerName: e.target.value})} className="font-bold"/>
               </div>

               {editingSale.materialType !== 'تحصيل نقدي (سند قبض)' && (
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
                            onChange={e => setSaleEditForm({...saleEditForm, paymentType: e.target.value as 'Cash' | 'Credit' | 'Advance'})}
                          >
                            <option value="Cash">كاش</option>
                            <option value="Credit">آجل</option>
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
                            <Label className="text-brand-primary font-black">حالة الضريبة (مرتبطة بملف العميل)</Label>
                            <span className={cn("px-3 py-1 rounded-full text-xs font-bold", saleEditForm.isTaxEnabled ? "bg-amber-100 text-amber-700" : "bg-gray-200 text-gray-500")}>
                                {saleEditForm.isTaxEnabled ? 'مفعلة' : 'غير مفعلة'}
                            </span>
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

               {editingSale.materialType === 'تحصيل نقدي (سند قبض)' && (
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
                   <Button onClick={handleUpdateSale} disabled={isUpdating} className="flex-1 font-bold">حفظ التغييرات</Button>
                   <Button onClick={() => setEditingSale(null)} variant="outline" className="flex-1 font-bold">إلغاء</Button>
               </div>
            </div>
          </Card>
        </div>
      )}

      {/* Update Expense Modal */}
      {editingExpense && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl">
            <h3 className="text-xl font-black text-rose-800">تعديل بيانات المصروف</h3>
            <div className="space-y-4 text-right" dir="rtl">
               <div className="space-y-2">
                   <Label>المبلغ</Label>
                  <Input type="number" value={expenseEditForm.amount} onChange={e => setExpenseEditForm({...expenseEditForm, amount: parseFloat(e.target.value)})} className="text-xl font-black text-rose-600 text-left"/>
               </div>
               <div className="space-y-2">
                   <Label>البيان / الوصف</Label>
                   <Input value={expenseEditForm.description} onChange={e => setExpenseEditForm({...expenseEditForm, description: e.target.value})} className="font-bold"/>
               </div>
               <div className="space-y-2">
                   <Label>التصنيف</Label>
                   <select 
                     className="w-full bg-slate-50 border-0 rounded-xl p-3 font-bold outline-none"
                     value={expenseEditForm.category}
                     onChange={e => setExpenseEditForm({...expenseEditForm, category: e.target.value})}
                   >
                     {EXPENSE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                   </select>
               </div>
               <div className="space-y-2">
                   <Label>المستلم</Label>
                   <Input value={expenseEditForm.recipient} onChange={e => setExpenseEditForm({...expenseEditForm, recipient: e.target.value})} className="font-bold"/>
               </div>
               <div className="flex gap-2 pt-4">
                   <Button onClick={handleUpdateExpense} disabled={isUpdating} className="flex-1 font-bold bg-rose-600">حفظ التعديل</Button>
                   <Button onClick={() => setEditingExpense(null)} variant="outline" className="flex-1 font-bold">إلغاء</Button>
               </div>
            </div>
          </Card>
        </div>
      )}
    </div>

    {/* Print-only layout */}
    <div className="print-only text-black bg-white min-h-screen" dir="rtl">
        <div className="text-center border-b-2 border-black pb-4 mb-6">
            <h1 className="text-3xl font-black mb-2">تقرير اليومية</h1>
            <p className="text-xl font-bold">تاريخ المعاملات: {selectedDate}</p>
        </div>
        
        <div className="grid grid-cols-2 gap-8 mb-8">
            <div>
                <h2 className="text-2xl font-black mb-4 border-b pb-2">ملخص الصندوق</h2>
                <ul className="text-lg space-y-3 font-medium">
                    <li className="flex justify-between"><span>إجمالي المبيعات الفورية (نقد وحوالات):</span> <span className="font-bold">{formatCurrency((stats.cashSalesSAR || 0) + (stats.transferSalesSAR || 0))}</span></li>
                    <li className="flex justify-between"><span>تحصيلات مسددة ووردت للصندوق:</span> <span className="font-bold">{formatCurrency(stats.cashCollectionsSAR || 0)}</span></li>
                    {stats.debtCollectionsSAR > 0 && (
                        <li className="flex justify-between text-slate-500"><span>تحصيلات (استلام خارجي/للمالك):</span> <span className="font-bold">{formatCurrency(stats.debtCollectionsSAR || 0)}</span></li>
                    )}
                    <li className="flex justify-between"><span>مصروفات ورواتب اليوم:</span> <span className="font-bold text-red-600">-{formatCurrency((stats.expensesSAR || 0) + (stats.vendorCashPaymentsSAR || 0) + (stats.adminWithdrawalsSAR || 0) + (stats.custodyTransfersSAR || 0))}</span></li>
                    <li className="flex justify-between border-t-2 border-black pt-3 mt-3 text-xl font-black">
                        <span>الرصيد الفعلي للصندوق الآن:</span> 
                        <span>{formatCurrency(stats.netBoxSAR || 0)}</span>
                    </li>
                </ul>
            </div>
            <div>
                <h2 className="text-2xl font-black mb-4 border-b pb-2">تفاصيل الكميات</h2>
                <ul className="text-lg space-y-2">
                    {Object.entries(stats.breakdown || {}).map(([mat, data]: [string, any]) => (
                        <li key={mat} className="flex justify-between border-b border-dashed border-gray-300 pb-2">
                            <span>{mat}</span> 
                            <span className="font-bold">{data.quantity} م³ <span className="text-sm font-medium mr-2 text-gray-600">({data.trips} حمل)</span></span>
                        </li>
                    ))}
                    <li className="flex justify-between border-t-2 border-black pt-2 font-black mt-2">
                        <span>إجمالي الكميات المباعة (م³):</span> 
                        <span>{stats.totalM3}</span>
                    </li>
                </ul>
            </div>
        </div>

        {stats.dailyCustomerSummaries && stats.dailyCustomerSummaries.length > 0 && (
            <div className="mt-12 break-inside-avoid">
                <h2 className="text-2xl font-black mb-4 border-b-2 border-black pb-2">كشوف المبيعات المجمعة للعملاء (تحميل اليوم)</h2>
                <Table className="w-full text-center text-base">
                    <Thead>
                        <Tr className="bg-slate-100">
                            <Th className="border-b-2 border-slate-800 p-2 text-right w-1/4 max-w-[150px]">العميل / تفاصيل المواد</Th>
                            <Th className="border-b-2 border-slate-800 p-2 text-center w-auto max-w-[100px]">إجمالي الأحمال</Th>
                            <Th className="border-b-2 border-slate-800 p-2 text-center w-auto max-w-[100px]">إجمالي الأمتار (م³)</Th>
                            <Th className="border-b-2 border-slate-800 p-2 text-left w-auto max-w-[100px]">إجمالي المبلغ</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {stats.dailyCustomerSummaries.map(c => (
                            <React.Fragment key={c.name}>
                                <Tr className="border-b-2 border-slate-300 bg-slate-50">
                                    <Td className="p-3 font-black text-right text-lg max-w-[150px] whitespace-normal break-words">{c.name}</Td>
                                    <Td className="p-3 font-black text-xl text-brand-primary text-center max-w-[100px]">{c.loads}</Td>
                                    <Td className="p-3 font-bold text-lg text-center max-w-[100px]">{c.totalM3}</Td>
                                    <Td className="p-3 font-black text-xl text-left text-rose-600 max-w-[100px]">{formatCurrency(c.totalOwed)}</Td>
                                </Tr>
                                {Object.entries(c.materialBreakdown || {}).map(([m, d]: [string, any]) => (
                                    <Tr key={m} className="border-b border-dashed border-slate-200 text-sm">
                                        <Td className="py-2 px-6 text-right text-slate-600 flex items-center gap-2 max-w-[150px] whitespace-normal">
                                            <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                                            {m}
                                        </Td>
                                        <Td className="py-2 text-center text-slate-600 max-w-[100px]">{d.loads} رد</Td>
                                        <Td className="py-2 text-center text-slate-600 max-w-[100px]">{d.m3} م³</Td>
                                        <Td className="py-2 text-left text-slate-600 font-bold max-w-[100px]">{formatCurrency(d.amount)}</Td>
                                    </Tr>
                                ))}
                            </React.Fragment>
                        ))}
                    </Tbody>
                </Table>
            </div>
        )}

        <div className="mt-12 break-inside-avoid">
            <h2 className="text-2xl font-black mb-4 border-b-2 border-black pb-2">تفاصيل جميع الردود (الحركات)</h2>
            <Table className="w-full text-center text-xs">
                <Thead>
                    <Tr className="bg-slate-100">
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[80px]">رقم الفاتورة</Th>
                        <Th className="border-b border-slate-800 p-2 text-right w-auto max-w-[120px]">العميل</Th>
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[100px]">المادة</Th>
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[50px]">الكمية</Th>
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[50px]">السعر</Th>
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[70px]">السيارة</Th>
                        <Th className="border-b border-slate-800 p-2 text-center w-auto max-w-[80px]">طريقة الدفع</Th>
                        <Th className="border-b border-slate-800 p-2 text-left w-auto max-w-[100px]">الإجمالي</Th>
                    </Tr>
                </Thead>
                <Tbody>
                    {stats.materialSalesOnly.slice().sort((a,b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0)).map((s, idx) => (
                        <Tr key={s.id || idx} className="border-b border-slate-200">
                            <Td className="p-2 font-mono text-center max-w-[80px] break-words whitespace-normal">{s.receiptNumber}</Td>
                            <Td className="p-2 font-bold text-right max-w-[120px] break-words whitespace-normal">{s.customerName}</Td>
                            <Td className="p-2 text-slate-600 text-center max-w-[100px] break-words whitespace-normal">{s.materialType}</Td>
                            <Td className="p-2 text-center max-w-[50px]">{s.quantityM3}</Td>
                            <Td className="p-2 text-center max-w-[50px]">{s.pricePerM3}</Td>
                            <Td className="p-2 text-center max-w-[70px] whitespace-nowrap">{s.truckNumber}</Td>
                            <Td className="p-2 text-center max-w-[80px] whitespace-nowrap">{s.paymentMethod === 'Cash' ? 'كاش' : s.paymentMethod === 'Transfer' ? 'حوالة' : 'آجل'}</Td>
                            <Td className="p-2 font-bold text-left max-w-[100px] whitespace-nowrap">{formatCurrency(s.totalAmount)}</Td>
                        </Tr>
                    ))}
                </Tbody>
            </Table>
        </div>
        
        {stats.collections && stats.collections.length > 0 && (
            <div className="mt-12 break-inside-avoid">
                <h2 className="text-2xl font-black mb-4 border-b-2 border-black pb-2">سندات القبض والتحصيلات</h2>
                <Table className="w-full text-center text-sm">
                    <Thead className="bg-emerald-50 text-emerald-900 border-emerald-200">
                        <Tr>
                            <Th className="border-b-2 p-2 text-center max-w-[80px] w-auto">رقم السند</Th>
                            <Th className="border-b-2 p-2 text-right max-w-[120px] w-auto">العميل</Th>
                            <Th className="border-b-2 p-2 text-center max-w-[100px] w-auto">القيمة</Th>
                            <Th className="border-b-2 p-2 text-center max-w-[100px] w-auto">طريقة الدفع</Th>
                            <Th className="border-b-2 p-2 w-1/3 text-center">البيان</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {stats.collections.map((c: any, idx) => (
                            <Tr key={c.id || idx} className="border-b border-emerald-100">
                                <Td className="p-2 font-mono text-center max-w-[80px] break-words whitespace-normal">{c.receiptNumber}</Td>
                                <Td className="p-2 font-bold text-right max-w-[120px] break-words whitespace-normal">{c.customerName}</Td>
                                <Td className="p-2 font-bold text-emerald-700 text-center max-w-[100px] whitespace-nowrap">{formatCurrency(c.totalAmount)}</Td>
                                <Td className="p-2 text-center max-w-[100px] whitespace-nowrap">{c.paymentMethod === 'Transfer' ? 'حوالة بنكية' : 'كاش'}</Td>
                                <Td className="p-2 text-gray-600 truncate max-w-xs text-center">{c.notes || '-'}</Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </div>
        )}

        {stats.dayExpenses && stats.dayExpenses.length > 0 && (
            <div className="mt-12 break-inside-avoid">
                <h2 className="text-2xl font-black mb-4 border-b-2 border-black pb-2">المصروفات والرواتب المدفوعة</h2>
                <Table className="w-full text-center text-sm">
                    <Thead className="bg-rose-50 text-rose-900 border-rose-200">
                        <Tr>
                            <Th className="border-b-2 p-2 text-right max-w-[150px] w-auto">البيان</Th>
                            <Th className="border-b-2 p-2 text-center max-w-[100px] w-auto">التصنيف</Th>
                            <Th className="border-b-2 p-2 text-center max-w-[100px] w-auto">المبلغ</Th>
                            <Th className="border-b-2 p-2 text-center max-w-[120px] w-auto">المستلم</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {stats.dayExpenses.map((e: any, idx) => (
                            <Tr key={e.id || idx} className="border-b border-rose-100">
                                <Td className="p-2 font-bold text-right max-w-[150px] break-words whitespace-normal">{e.description}</Td>
                                <Td className="p-2 text-slate-600 text-center max-w-[100px] break-words whitespace-normal">{e.category}</Td>
                                <Td className="p-2 font-bold text-rose-700 text-center max-w-[100px] whitespace-nowrap">{formatCurrency(e.amount)}</Td>
                                <Td className="p-2 text-center max-w-[120px] break-words whitespace-normal">{e.recipient || '-'}</Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </div>
        )}

        {stats.vendorCashPayments && stats.vendorCashPayments.length > 0 && (
            <div className="mt-8 break-inside-avoid">
                <h2 className="text-2xl font-black mb-4 border-b-2 border-orange-400 pb-2">سداد لموردين (نقدي من الصندوق)</h2>
                <Table className="w-full text-center text-sm">
                    <Thead className="bg-orange-50 text-orange-900 border-orange-200">
                        <Tr>
                            <Th className="border-b-2 p-2 text-right">البيان</Th>
                            <Th className="border-b-2 p-2 text-center">المبلغ</Th>
                            <Th className="border-b-2 p-2 text-center">بواسطة</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {stats.vendorCashPayments.map((e: any, idx) => (
                            <Tr key={e.id || idx} className="border-b border-orange-100">
                                <Td className="p-2 font-bold text-right">{e.description}</Td>
                                <Td className="p-2 font-black text-orange-700 text-center whitespace-nowrap">{formatCurrency(e.amount)}</Td>
                                <Td className="p-2 text-center text-slate-600">{e.recordedBy || 'المحاسب'}</Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </div>
        )}

        {stats.vendorBankPayments && stats.vendorBankPayments.length > 0 && (
            <div className="mt-8 break-inside-avoid">
                <h2 className="text-2xl font-black mb-4 border-b-2 border-teal-400 pb-2">سداد لموردين (حوالات بنكية)</h2>
                <Table className="w-full text-center text-sm">
                    <Thead className="bg-teal-50 text-teal-900 border-teal-200">
                        <Tr>
                            <Th className="border-b-2 p-2 text-right">البيان</Th>
                            <Th className="border-b-2 p-2 text-center">المبلغ</Th>
                            <Th className="border-b-2 p-2 text-center">بواسطة</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {stats.vendorBankPayments.map((e: any, idx) => (
                            <Tr key={e.id || idx} className="border-b border-teal-100">
                                <Td className="p-2 font-bold text-right">{e.description}</Td>
                                <Td className="p-2 font-black text-teal-700 text-center whitespace-nowrap">{formatCurrency(e.amount)}</Td>
                                <Td className="p-2 text-center text-slate-600">{e.recordedBy || 'المحاسب'}</Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </div>
        )}
        
        <div className="mt-16 text-center text-gray-500 font-bold border-t pt-4">
            نظام إدارة الكسارات والمبيعات المطور
        </div>
    </div>
    </>
  );
}
