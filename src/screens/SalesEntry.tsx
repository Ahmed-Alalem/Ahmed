import React, { useState, useEffect } from 'react';
import { collection, addDoc, serverTimestamp, getDocs, onSnapshot, query, where, limit } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { useAuth } from '../components/AuthProvider';
import { Card, Input, Label, Button, cn, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { formatCurrency } from '../lib/utils';
import { MATERIAL_TYPES, PAYMENT_TYPES } from '../constants';
import { Calculator, Save, RefreshCw, Printer, ShieldCheck, AlertTriangle } from 'lucide-react';
import { Customer } from '../types';

export default function SalesEntry() {
  const { activePlant, plants } = usePlants();
  const { profile, user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Arabic normalization for reliable comparison
  const normalizeArabic = (text: string) => {
    if (!text) return '';
    return text.trim()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ');
  };
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [lastSavedData, setLastSavedData] = useState<any>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [truckHistory, setTruckHistory] = useState<{lastQty: number, lastDate: any} | null>(null);
  const [formData, setFormData] = useState({
    customerName: '',
    materialType: MATERIAL_TYPES[0],
    quantityM3: '',
    pricePerM3: '',
    paymentType: 'Cash' as 'Cash' | 'Credit',
    paymentMethod: 'Cash' as 'Cash' | 'Transfer' | 'Credit',
    isPayLaterToday: false,
    truckNumber: '',
    receiptNumber: '',
    bookNumber: '',
    bankAccountName: '',
    isTaxEnabled: false,
    taxMethod: 'exclusive' as 'inclusive' | 'exclusive',
    discountAmount: '',
    customDate: ''
  });

  const qty = (parseFloat(formData.quantityM3) || 0);
  const price = parseFloat(formData.pricePerM3) || 0;
  const discount = (parseFloat(formData.discountAmount) || 0);
  
  const normalizedInputForMatch = normalizeArabic(formData.customerName);
  const selectedCustomer = customers.find(c => normalizeArabic(c.name) === normalizedInputForMatch);

  const filteredCustomersForPlant = React.useMemo(() => {
    if (!activePlant || activePlant.id === 'total') return customers;
    return customers.filter(c => 
        !c.allowedPlantIds || 
        c.allowedPlantIds.length === 0 || 
        c.allowedPlantIds.includes(activePlant.id)
    );
  }, [customers, activePlant]);
  
  const subTotalCalc = (qty * price);
  
  const taxRate = 0.15;
  let taxAmount = 0;
  let subTotalWithDiscount = Math.max(0, subTotalCalc - discount);
  let finalSubTotal = subTotalWithDiscount;
  let total = subTotalWithDiscount;

  const isActuallyTaxEnabled = selectedCustomer?.hasVat ?? false;

  if (isActuallyTaxEnabled) {
      const customerTaxMethod = selectedCustomer?.vatMethod || formData.taxMethod || 'exclusive';
      if (customerTaxMethod === 'inclusive') {
          // السعر شامل الضريبة
          finalSubTotal = subTotalWithDiscount / (1 + taxRate);
          taxAmount = subTotalWithDiscount - finalSubTotal;
          total = subTotalWithDiscount;
      } else {
          // السعر غير شامل الضريبة (هذا ما طلبه المستخدم: 400 + 60 = 460)
          finalSubTotal = subTotalWithDiscount;
          taxAmount = subTotalWithDiscount * taxRate;
          total = subTotalWithDiscount + taxAmount;
      }
  }

  // Load customer tax settings when customer changes
  useEffect(() => {
     if (formData.customerName) {
         const norm = normalizeArabic(formData.customerName);
         const customer = customers.find(c => normalizeArabic(c.name) === norm);
         if (customer && customer.hasVat !== undefined) {
             setFormData(prev => ({ 
                 ...prev, 
                 isTaxEnabled: customer.hasVat || false, 
                 taxMethod: customer.vatMethod || 'exclusive' 
             }));
         }
     }
  }, [formData.customerName, customers]);

  // Load draft on mount
  useEffect(() => {
    const savedDraft = localStorage.getItem('sales_entry_draft');
    if (savedDraft) {
      try {
        const parsed = JSON.parse(savedDraft);
        setFormData(prev => ({ ...prev, ...parsed }));
      } catch (e) {
        console.warn("Failed to load draft");
      }
    }
    
    const unsubscribe = onSnapshot(collection(db, 'customers'), (snapshot) => {
      setCustomers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Customer)));
    });
    return () => unsubscribe();
  }, []);

  // Save draft on change
  useEffect(() => {
    localStorage.setItem('sales_entry_draft', JSON.stringify(formData));
    
    // Prevent accidental navigation/refresh if form has data
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (formData.customerName || formData.truckNumber || formData.quantityM3) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [formData]);

  // Check truck history for quantity mismatch
  useEffect(() => {
    if (formData.truckNumber.trim().length >= 3) {
      const checkTruck = async () => {
        try {
          const q = query(
            collection(db, 'sales'),
            where('truckNumber', '==', formData.truckNumber.trim()),
            limit(5)
          );
          const snap = await getDocs(q);
          if (!snap.empty) {
            // Find the most recent sale for this truck
            const salesData = snap.docs.map(d => d.data()).sort((a: any, b: any) => {
              const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date);
              const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date);
              return dateB - dateA;
            });
            
            const lastSale = salesData[0];
            setTruckHistory({
              lastQty: lastSale.quantityM3,
              lastDate: lastSale.date
            });
          } else {
            setTruckHistory(null);
          }
        } catch (err) {
          console.error("Error checking truck history:", err);
        }
      };

      const timer = setTimeout(checkTruck, 800);
      return () => clearTimeout(timer);
    } else {
      setTruckHistory(null);
    }
  }, [formData.truckNumber]);

  // Logic extracted to a clean function for direct calling
  const handleSaveData = async () => {
    setLoading(true);
    setSaveError(null);
    try {
      if (!formData.customerName.trim()) { throw new Error('اسم العميل إلزامي'); }
      
      // سحب معلومات العميل المسجل إذا وجد، لتطبيق إعداداته (مثل الضريبة)
      const normalizedInput = normalizeArabic(formData.customerName);
      const isExistingCredit = customers.some(c => 
          normalizeArabic(c.name) === normalizedInput
      );
      // لم نعد نمنع تسجيل كاش للعملاء المسجلين، بل نطبق إعداداتهم الضريبية تلقائياً

      if (!formData.truckNumber.trim()) { throw new Error('رقم اللوحة إلزامي'); }
      if (!formData.materialType) { throw new Error('نوع المادة إلزامي'); }
      if (!formData.quantityM3 || qty <= 0) { throw new Error('الكمية (م³) إلزامية وتكون أكبر من 0'); }
      if (!formData.pricePerM3 || price <= 0) { throw new Error('سعر المتر إلزامي ويكون أكبر من 0'); }

      const finalCustomerName = formData.customerName.trim() || 'بدون اسم';
      const finalTruckNumber = formData.truckNumber.trim() || 'غير محدد';
      const finalBankName = formData.bankAccountName.trim() || 'غير محدد';

      const saleData = {
        customerName: finalCustomerName,
        materialType: formData.materialType || "عام",
        trips: 1, 
        quantityM3: qty,
        pricePerM3: price,
        subTotal: finalSubTotal,
        taxAmount: taxAmount,
        totalAmount: total,
        isTaxEnabled: isActuallyTaxEnabled ?? false,
        taxMethod: formData.taxMethod || 'exclusive',
        taxRate: taxRate || 0.15,
        paymentType: formData.isPayLaterToday ? `Daily-${formData.paymentMethod}` : (selectedCustomer?.isEndOfDayPayer ? 'Credit' : (formData.paymentType || "Cash")),
        paymentMethod: formData.isPayLaterToday ? formData.paymentMethod : ((selectedCustomer?.isEndOfDayPayer || formData.paymentType === 'Credit') ? 'Credit' : (formData.paymentMethod || 'Cash')),
        isPayLaterToday: formData.isPayLaterToday || selectedCustomer?.isEndOfDayPayer || false,
        bankAccountName: formData.paymentMethod === 'Transfer' ? finalBankName : '',
        truckNumber: finalTruckNumber,
        receiptNumber: formData.receiptNumber || "",
        bookNumber: formData.bookNumber || "",
        plantId: activePlant?.id || "DEFAULT_PLANT",
        discountAmount: discount,
        date: (profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && formData.customDate
            ? new Date(formData.customDate)
            : serverTimestamp(),
        recordedBy: profile?.name || profile?.username || user?.email?.split('@')[0] || 'Anonymous'
      };
      
      console.log("Saving data to DB...");
      
      const docRef = await addDoc(collection(db, 'sales'), saleData);
      
      // Clear draft after successful save
      localStorage.removeItem('sales_entry_draft');
      
      // Instead of immediate reload, show print modal
      setLastSavedData({
        ...saleData,
        id: docRef.id,
        printDate: new Date().toLocaleDateString('ar-SA'),
        printTime: new Date().toLocaleTimeString('ar-SA')
      });
      setShowPrintModal(true);
      
      setFormData({
        customerName: '',
        materialType: MATERIAL_TYPES[0],
        quantityM3: '',
        pricePerM3: '',
        paymentType: 'Cash',
        paymentMethod: 'Cash',
        isPayLaterToday: false,
        truckNumber: '',
        receiptNumber: '',
        bookNumber: '',
        bankAccountName: '',
        discountAmount: '',
        customDate: '',
        isTaxEnabled: false,
        taxMethod: 'exclusive'
      });
      setLoading(false);
    } catch (e: any) {
      console.error(e);
      alert("خطأ: " + e.message);
      setLoading(false);
    }
  };

  if ((!activePlant || activePlant.id === 'total') && plants.length > 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center space-y-4">
        <div className="bg-amber-50 p-8 rounded-3xl border-2 border-amber-100 max-w-sm">
          <p className="text-amber-800 font-bold text-lg">الرجاء اختيار كسارة محددة من القائمة العلوية للبدء في تسجيل المبيعات. لا يمكن تسجيل مبيعات في وضع "الإجمالي".</p>
        </div>
      </div>
    );
  }

  return (
    <>
    <style>
      {`
        @media print {
          body * {
            visibility: hidden;
          }
          #print-area, #print-area * {
            visibility: visible;
          }
          #print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: auto;
          }
        }
      `}
    </style>
    <div className="max-w-4xl mx-auto px-4 md:px-0 pb-12 print:hidden">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 gap-4">
        <h1 className="text-3xl font-black text-brand-primary">تسجيل مبيعات جديدة</h1>
        
        {/* Force Plant Selection */}
        <div className="bg-emerald-100 p-4 rounded-xl border-4 border-emerald-400">
          <p className="text-sm font-bold text-emerald-800">الكسارة النشطة الآن:</p>
          <p className="text-2xl font-black text-emerald-900">{activePlant?.name || "الكسارة الرئيسية (نشطة)"}</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <Card className="space-y-6 p-6">
          {/* Section 0: Customer & Truck Info (Moved to Top as requested) */}
          <div className="space-y-4 pb-4 border-b border-gray-100">
            {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && (
                <div className="space-y-2 mb-2 p-3 bg-indigo-50 border-2 border-indigo-100 rounded-xl">
                    <Label className="text-indigo-800 font-black">تاريخ الإدخال (صلاحية الإدارة)</Label>
                    <Input 
                        type="date"
                        value={formData.customDate}
                        onChange={e => setFormData({...formData, customDate: e.target.value})}
                        className="font-bold border-indigo-200"
                    />
                    <p className="text-[10px] font-bold text-indigo-500">اتركه فارغاً لتسجيل العملية بتاريخ اليوم واللحظة الحالية.</p>
                </div>
            )}
            <div className="space-y-2">
              <Label className="text-brand-primary font-black">اسم العميل <span className="text-red-500">*</span></Label>
              {formData.paymentType === 'Credit' ? (
                  <select 
                      required
                      className="w-full bg-brand-bg border-0 rounded-lg px-4 py-3 focus:ring-2 focus:ring-brand-primary outline-none transition-all font-black text-lg cursor-pointer"
                      value={formData.customerName}
                      onChange={e => setFormData({...formData, customerName: e.target.value})}
                  >
                      <option value="">-- اختر عميل الآجل --</option>
                      {filteredCustomersForPlant.map(c => (
                          <option key={c.id} value={c.name}>
                              {c.name} {c.balance !== 0 ? `(${formatCurrency(c.balance)})` : ''}
                          </option>
                      ))}
                  </select>
              ) : (
                  <>
                    <Input 
                        required
                        value={formData.customerName}
                        onChange={(e) => {
                            setFormData({...formData, customerName: e.target.value});
                            setSaveError(null);
                        }}
                        placeholder="اكتب اسم العميل..." 
                        className={cn(
                            "font-black text-lg h-14 border-2 transition-all",
                            formData.paymentType === 'Cash' && customers.some(c => normalizeArabic(c.name) === normalizeArabic(formData.customerName))
                              ? "border-rose-500 bg-rose-50"
                              : "border-slate-100 focus:border-brand-primary"
                        )}
                    />
                    {formData.paymentType === 'Cash' && formData.customerName.trim() && customers.some(c => normalizeArabic(c.name) === normalizeArabic(formData.customerName)) && (
                        <p className="text-rose-600 text-[10px] font-black mt-1 animate-pulse">
                            ⚠️ هذا الاسم مسجل كعميل آجل! يرجى اختياره وتغيير النوع لآجل.
                        </p>
                    )}
                  </>
              )}
            </div>

            {selectedCustomer && (
              <div className="space-y-2">
                {selectedCustomer.hasVat && (
                  <div className="bg-emerald-50 border-2 border-emerald-200 p-4 rounded-2xl flex items-start gap-3 animate-in slide-in-from-left-2 duration-500">
                    <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
                    <div>
                      <p className="text-emerald-900 font-black text-sm">عميل ضريبي معتمد</p>
                      <p className="text-emerald-700 text-xs font-bold leading-relaxed">
                        سيتم إضافة ضريبة القيمة المضافة (15%) تلقائياً على إجمالي هذا العميل.
                      </p>
                    </div>
                  </div>
                )}
                <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl border border-gray-100 animate-in fade-in slide-in-from-top-1 duration-200">
                    <span className="text-xs font-bold text-gray-500">رصيد العميل الحالي في الكشوفات:</span>
                    <span className={cn(
                        "text-sm font-black",
                        selectedCustomer.balance > 0 ? "text-rose-600" : "text-emerald-600"
                    )}>
                        {formatCurrency(selectedCustomer.balance)}
                    </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-brand-primary font-black">رقم لوحة الشاحنة / السيارة <span className="text-red-500">*</span></Label>
              <div className="relative space-y-2">
                <Input 
                  required
                  value={formData.truckNumber}
                  onChange={e => setFormData({...formData, truckNumber: e.target.value})}
                  placeholder="مثال: أ ب ج 1234"
                  className="font-black text-2xl h-14 tracking-widest text-center"
                />
                {truckHistory && formData.quantityM3 && parseFloat(formData.quantityM3) !== truckHistory.lastQty && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl animate-bounce-subtle">
                    <p className="text-xs font-black text-amber-700 flex items-center gap-1">
                      <AlertTriangle className="w-4 h-4" /> تنبيه: هذه السيارة سُجلت سابقاً بحمولة ({truckHistory.lastQty} م³).
                    </p>
                    <p className="text-[10px] text-amber-600 font-bold mt-1">هل أنت متأكد من تغيير الأمتار لهذه السيارة؟</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 1: Payment Info */}
          <div className="space-y-4 pb-4 border-b border-gray-100">
            <div className="space-y-2">
              <Label className="font-bold text-slate-500">نوع الدفع</Label>
              <select 
                className="w-full bg-brand-bg border-0 rounded-lg px-4 py-3 focus:ring-2 focus:ring-brand-primary outline-none transition-all font-black text-lg"
                value={formData.paymentType}
                onChange={e => {
                  const newType = e.target.value as 'Cash' | 'Credit';
                  setFormData({
                      ...formData, 
                      paymentType: newType,
                      paymentMethod: newType === 'Cash' ? 'Cash' : 'Credit',
                      isPayLaterToday: false
                  });
                }}
              >
                <option value="Cash">نقدي (كاش)</option>
                <option value="Credit">آجل (على الحساب)</option>
              </select>
            </div>

            {formData.paymentType === 'Cash' && (
              <div className="space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                <div className="bg-amber-50 p-4 rounded-2xl border-2 border-amber-200 flex items-center justify-between">
                    <div>
                        <Label className="text-amber-900 font-black">يتحاسب نهاية اليوم؟</Label>
                        <p className="text-[10px] text-amber-600 font-bold">ضع علامة إذا كان العميل كاش سيحاسب في نهاية اليوم</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                          type="checkbox" 
                          className="sr-only peer"
                          checked={formData.isPayLaterToday}
                          onChange={(e) => setFormData({...formData, isPayLaterToday: e.target.checked})}
                      />
                      <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                    </label>
                </div>

                {!formData.isPayLaterToday && (
                  <div className="space-y-2">
                    <Label>وسيلة استلام المبلغ</Label>
                    <div className="flex gap-2">
                      <button 
                          type="button"
                          onClick={() => setFormData({...formData, paymentMethod: 'Cash'})}
                          className={cn(
                              "flex-1 py-3 px-4 rounded-xl font-bold border-2 transition-all",
                              formData.paymentMethod === 'Cash' 
                                  ? "bg-emerald-600 border-emerald-600 text-white shadow-lg scale-[1.02]" 
                                  : "bg-white border-gray-100 text-gray-500 hover:border-emerald-200"
                          )}
                      >
                          نقدي
                      </button>
                      <button 
                          type="button"
                          onClick={() => setFormData({...formData, paymentMethod: 'Transfer'})}
                          className={cn(
                              "flex-1 py-3 px-4 rounded-xl font-bold border-2 transition-all",
                              formData.paymentMethod === 'Transfer' 
                                  ? "bg-blue-600 border-blue-600 text-white shadow-lg scale-[1.02]" 
                                  : "bg-white border-gray-100 text-gray-500 hover:border-blue-200"
                          )}
                      >
                          تحويل بنكي
                      </button>
                    </div>
                  </div>
                )}

                {!formData.isPayLaterToday && formData.paymentMethod === 'Transfer' && (
                  <div className="space-y-2 animate-in slide-in-from-top-1 duration-200 mt-2">
                      <Label className="text-blue-600 font-black">الحساب المحول إليه (اختياري)</Label>
                      <Input 
                        placeholder="اسم البنك أو الحساب"
                        className="font-bold border-blue-200"
                        value={formData.bankAccountName}
                        onChange={e => setFormData({...formData, bankAccountName: e.target.value})}
                      />
                  </div>
                )}
              </div>
            )}
          </div>

            <div className="space-y-4 pb-4 border-b border-gray-100">
              <div className="space-y-2">
                <Label className="text-brand-primary font-black text-lg">نوع المادة <span className="text-red-500">*</span></Label>
                <select 
                  className="w-full bg-brand-bg border-0 rounded-lg px-4 py-3 focus:ring-2 focus:ring-brand-primary outline-none transition-all font-black"
                  value={formData.materialType}
                  onChange={e => setFormData({...formData, materialType: e.target.value})}
                >
                  {MATERIAL_TYPES.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-brand-accent font-black">الكمية م³ <span className="text-red-500">*</span></Label>
                  <Input 
                    type="text"
                    inputMode="decimal"
                    className="font-black text-lg h-12"
                    value={formData.quantityM3}
                    onChange={e => setFormData({...formData, quantityM3: e.target.value})}
                    placeholder="0.00"
                  />
                </div>
              <div className="space-y-2">
                <Label className="font-black text-brand-accent">
                    سعر المتر <span className="text-red-500">*</span>
                </Label>
                <Input 
                  type="text"
                  inputMode="decimal"
                  className="font-black text-lg h-12"
                  value={formData.pricePerM3}
                  onChange={e => setFormData({...formData, pricePerM3: e.target.value})}
                  placeholder="0.00"
                />
              </div>
            </div>

              <div className="space-y-2">
                <Label className="text-rose-600 font-black">خصم للعميل (بالريال)</Label>
                <Input 
                  type="text"
                  inputMode="decimal"
                  className="font-black text-lg h-12 border-rose-200 focus:ring-rose-500"
                  value={formData.discountAmount}
                  onChange={e => setFormData({...formData, discountAmount: e.target.value})}
                  placeholder="0.00"
                />
              </div>
            </div>

          {(selectedCustomer?.hasVat) && (
            <div className="space-y-4 pt-4 border-b border-gray-100 pb-4">
                  {isActuallyTaxEnabled && (
                      <div className="bg-amber-50 border-2 border-amber-200 p-4 rounded-2xl flex items-start gap-4 animate-in slide-in-from-top-2 duration-300">
                          <div className="bg-amber-100 p-2 rounded-xl">
                              <ShieldCheck className="w-6 h-6 text-amber-600" />
                          </div>
                          <div>
                              <p className="text-amber-900 font-black text-sm">تنبيه الضريبة مفعل</p>
                              <p className="text-amber-700 text-xs font-bold leading-relaxed mt-1">
                                  هذا العميل مسجل كعميل ضريبي. يتم احتساب ضريبة القيمة المضافة (15%) تلقائياً.
                              </p>
                          </div>
                      </div>
                  )}
                  
                  {isActuallyTaxEnabled && (
                      <div className="flex gap-2 bg-indigo-50 p-3 rounded-xl border border-indigo-100 mt-2">
                          <p className="text-center w-full text-indigo-700 font-bold text-sm">تنويه: السعر الإجمالي غير شامل الضريبة (سيتم إضافة ضريبة 15% على المجموع تلقائياً)</p>
                      </div>
                  )}
            </div>
          )}

          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>رقم السند ورقي</Label>
                <Input 
                  value={formData.receiptNumber}
                  onChange={e => setFormData({...formData, receiptNumber: e.target.value})}
                  placeholder="0000"
                />
              </div>
              <div className="space-y-2">
                <Label>رقم الدفتر</Label>
                <Input 
                  value={formData.bookNumber}
                  onChange={e => setFormData({...formData, bookNumber: e.target.value})}
                  placeholder="00"
                />
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-8">
          <Card className="bg-brand-primary text-white p-8 items-center justify-center flex flex-col space-y-4 shadow-2xl">
            <Calculator className="w-12 h-12 text-brand-accent opacity-50" />
            <div className="text-center w-full">
              {isActuallyTaxEnabled ? (
                <div className="space-y-3">
                  <div className="flex justify-between items-center text-sm font-bold text-gray-300 border-b border-white/10 pb-2">
                    <span>المبلغ غير خاضع:</span>
                    <span>{new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(finalSubTotal)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between items-center text-sm font-bold text-rose-300 border-b border-white/10 pb-2">
                      <span>الخصم الممنوح:</span>
                      <span>-{new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center text-sm font-bold text-emerald-300 border-b border-white/10 pb-2">
                    <span>ضريبة القيمة المضافة (15%):</span>
                    <span>{new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(taxAmount)}</span>
                  </div>
                  <div className="pt-2">
                    <p className="text-sm font-bold text-gray-400 uppercase tracking-widest">الإجمالي النهائي</p>
                    <h2 className="text-4xl md:text-5xl font-black">{new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(total)}</h2>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-widest">إجمالي المبلغ</p>
                  <h2 className="text-4xl md:text-5xl font-black">{new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(total)}</h2>
                </>
              )}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4">
            {saveError && (
                <div className="bg-rose-50 border-2 border-rose-200 p-4 rounded-2xl flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
                    <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                    <p className="text-rose-700 font-black text-xs leading-relaxed">{saveError}</p>
                </div>
            )}
            <button 
              type="button"
              onClick={handleSaveData}
              disabled={loading || (formData.paymentType === 'Cash' && customers.some(c => normalizeArabic(c.name) === normalizeArabic(formData.customerName)))}
              className={cn(
                  "h-24 text-2xl font-black text-white rounded-2xl shadow-xl flex items-center justify-center border-4 active:scale-95 transition-all",
                  formData.paymentType === 'Cash' && customers.some(c => normalizeArabic(c.name) === normalizeArabic(formData.customerName))
                    ? "bg-slate-300 border-slate-400 cursor-not-allowed"
                    : "bg-emerald-600 border-emerald-400 hover:bg-emerald-700 hover:scale-[1.01]"
              )}
            >
              {loading ? 'جاري الحفظ...' : 'حفظ السند'}
            </button>
            <Button 
              type="button" 
              variant="outline" 
              onClick={() => setShowClearConfirm(true)} 
              className="h-16 gap-2 font-bold border-2 hover:bg-slate-50 transition-all"
            >
              <RefreshCw className="w-5 h-5 text-brand-primary" /> مسح الشاشة
            </Button>
          </div>
        </div>
      </div>

      {/* Clear Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
          <Card className="max-w-sm w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl border-4 border-rose-50 text-center">
            <div className="mx-auto w-16 h-16 bg-rose-100 rounded-full flex items-center justify-center mb-2">
               <RefreshCw className="w-8 h-8 text-rose-600" />
            </div>
            <h3 className="text-2xl font-black text-rose-900">تأكيد المسح؟</h3>
            <p className="text-slate-500 font-bold">هذا الإجراء سيقوم بمسح كافة البيانات المدخلة في الشاشة الحالية والبدء من جديد.</p>
            
            <div className="flex flex-col gap-3 pt-4">
              <Button 
                onClick={() => window.location.reload()}
                className="h-14 bg-rose-600 hover:bg-rose-700 font-black text-lg"
              >
                نعم، امسح وابدأ من جديد
              </Button>
              <Button 
                variant="outline"
                onClick={() => setShowClearConfirm(false)}
                className="h-14 font-bold text-slate-500"
              >
                إلغاء، استمرار في التعديل
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Print Option Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 space-y-6 animate-in zoom-in-95 duration-200 shadow-2xl border-4 border-emerald-50 text-center">
            <div className="mx-auto w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mb-2">
               <ShieldCheck className="w-8 h-8 text-emerald-600" />
            </div>
            <h3 className="text-2xl font-black text-brand-primary">تم حفظ الفاتورة بنجاح!</h3>
            <p className="text-gray-500 font-bold">تجهيز المستندات (الشيول، المحاسب، العميل)</p>
            
            <div className="flex flex-col gap-3 pt-4">
              <Button 
                onClick={() => {
                  window.print();
                  setTimeout(() => {
                      setShowPrintModal(false);
                      window.location.reload();
                  }, 1000);
                }}
                className="h-16 bg-emerald-600 hover:bg-emerald-700 font-black text-lg gap-2"
              >
                <Printer className="w-6 h-6" /> طباعة المستندات والفاتورة
              </Button>
              <Button 
                variant="outline"
                onClick={() => {
                   setShowPrintModal(false);
                   // Form data is already reset in handleSaveData, we just dismiss the modal.
                   // To ensure super fast UI reset without reload:
                   window.scrollTo(0, 0);
                }}
                className="h-12 font-bold text-gray-500 hover:bg-gray-100"
              >
                تخطي (بدون طباعة)
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>

    {/* Dedicated Hidden Print Layout */}
    {lastSavedData && (
        <div id="print-area" className="hidden print:flex flex-col container mx-auto px-4 w-full text-black bg-white" dir="rtl">
            {/* 1. Loader Ticket */}
            <div className="break-after-page border-2 border-dashed border-gray-400 p-8 rounded-xl max-w-2xl mx-auto my-8">
                <div className="text-center border-b-2 border-black pb-4 mb-6">
                    <h2 className="text-3xl font-black">سند أمر تحميل (للشيول)</h2>
                    <p className="font-bold text-lg mt-2">موقع: {activePlant?.name || 'الكسارة'}</p>
                </div>
                <div className="grid grid-cols-2 gap-y-6 text-xl font-bold">
                    <p><strong>التاريخ:</strong> {lastSavedData.printDate}</p>
                    <p><strong>الوقت:</strong> {lastSavedData.printTime}</p>
                    <p><strong>رقم الشاحنة:</strong> {lastSavedData.truckNumber}</p>
                    <p><strong>نوع المادة:</strong> {lastSavedData.materialType}</p>
                    <p className="col-span-2 text-3xl text-center bg-gray-100 p-4 rounded-lg mt-2 font-black border-2 border-black">
                        الكمية المحملة: {lastSavedData.quantityM3} م³
                    </p>
                </div>
                <div className="mt-12 flex justify-between font-bold text-lg">
                    <p>توقيع سائق الشيول: ......................</p>
                    <p>توقيع سائق الشاحنة: ......................</p>
                </div>
            </div>

            {/* 2. Accountant Copy */}
            <div className="break-after-page border-2 border-dashed border-gray-400 p-8 rounded-xl max-w-2xl mx-auto my-8">
                <div className="text-center border-b-2 border-black pb-4 mb-6">
                    <h2 className="text-3xl font-black">سند محاسبة (نسخة الإدارة)</h2>
                    <p className="font-bold text-lg mt-2">رقم المرجع: {lastSavedData.id.slice(-6).toUpperCase()}</p>
                </div>
                <div className="grid grid-cols-2 gap-y-6 text-xl font-bold">
                    <p><strong>التاريخ:</strong> {lastSavedData.printDate} - {lastSavedData.printTime}</p>
                    <p><strong>العميل:</strong> {lastSavedData.customerName}</p>
                    <p><strong>المادة والكمية:</strong> {lastSavedData.quantityM3} م³ - {lastSavedData.materialType}</p>
                    <p><strong>رقم الشاحنة:</strong> {lastSavedData.truckNumber}</p>
                    <p><strong>حالة الدفع:</strong> {lastSavedData.paymentType === 'Cash' ? 'كاش (نقدي)' : 'آجل (ذمم)'}</p>
                    <p>
                        <strong>طريقة الدفع:</strong> {
                            lastSavedData.paymentMethod === 'Cash' ? 'نقداً/كاش' : 
                            lastSavedData.paymentMethod === 'Transfer' ? `تحويل بنكي (${lastSavedData.bankAccountName})` : '-'
                        }
                    </p>
                    <div className="col-span-2 space-y-2 mt-2">
                        {lastSavedData.isTaxEnabled && (
                            <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 text-lg space-y-1">
                                <div className="flex justify-between">
                                    <span>المجموع (قبل الضريبة):</span>
                                    <span>{lastSavedData.subTotal?.toFixed(2)} ريال</span>
                                </div>
                                <div className="flex justify-between text-emerald-700">
                                    <span>ضريبة القيمة المضافة (15%):</span>
                                    <span>{lastSavedData.taxAmount?.toFixed(2)} ريال</span>
                                </div>
                            </div>
                        )}
                        {lastSavedData.discountAmount > 0 && (
                            <div className="flex justify-between items-center text-lg font-bold text-rose-700">
                                <span>الخصم الممنوح:</span>
                                <span>-{lastSavedData.discountAmount?.toFixed(2)} ريال</span>
                            </div>
                        )}
                        <div className="flex justify-between items-center text-3xl bg-gray-100 p-4 rounded-lg border-2 border-black">
                            <span>قيمة السند النهائية:</span>
                            <span className="font-black">{lastSavedData.totalAmount} ريال</span>
                        </div>
                    </div>
                </div>
                <div className="mt-12 text-center font-bold text-lg">
                    <p>بواسطة: {lastSavedData.recordedBy}</p>
                </div>
            </div>

            {/* 3. Customer Invoice */}
            <div className="border-2 border-solid border-gray-800 p-8 rounded-xl max-w-2xl mx-auto my-8">
                <div className="text-center border-b-4 border-gray-800 pb-4 mb-6 flex justify-between items-center">
                    <div className="text-right">
                        <h2 className="text-4xl font-black text-gray-900">{activePlant?.name || 'الشركة'}</h2>
                        <p className="font-bold text-gray-600">فاتورة مبيعات ضريبية مبسطة</p>
                    </div>
                    <div className="text-left font-bold">
                        <p>تاريخ: {lastSavedData.printDate}</p>
                        <p>رقم: {lastSavedData.id.slice(-6).toUpperCase()}</p>
                    </div>
                </div>
                
                <div className="mb-6 border border-gray-300 p-4 rounded-lg">
                    <p className="text-xl font-bold mb-2"><strong>سادة /</strong> {lastSavedData.customerName}</p>
                    <p className="text-lg"><strong>البيان:</strong> مبيعات {lastSavedData.materialType}</p>
                </div>

                <Table className="w-full text-right mb-6">
                    <Thead>
                        <Tr className="bg-gray-100 border-y-2 border-gray-800">
                            <Th className="py-3 px-4 font-black">الوصف</Th>
                            <Th className="py-3 px-4 font-black">الكمية</Th>
                            <Th className="py-3 px-4 font-black">السعر</Th>
                            <Th className="py-3 px-4 font-black font-mono text-sm">VAT %</Th>
                            <Th className="py-3 px-4 font-black">الإجمالي</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        <Tr className="border-b border-gray-200">
                            <Td className="py-4 px-4 font-bold text-xl">{lastSavedData.materialType} (شاحنة: {lastSavedData.truckNumber})</Td>
                            <Td className="py-4 px-4 text-xl">{lastSavedData.quantityM3} م³</Td>
                            <Td className="py-4 px-4 text-xl">{lastSavedData.pricePerM3} ريال</Td>
                            <Td className="py-4 px-4 text-xl font-mono">{lastSavedData.isTaxEnabled ? '15%' : '0%'}</Td>
                            <Td className="py-4 px-4 font-black text-xl">{(lastSavedData.subTotal || lastSavedData.totalAmount).toFixed(2)} ريال</Td>
                        </Tr>
                    </Tbody>
                </Table>

                <div className="space-y-2 mb-6 border-t-2 border-gray-800 pt-4">
                    {lastSavedData.discountAmount > 0 && (
                        <div className="flex justify-between items-center text-xl font-bold text-rose-800">
                            <span>الخصم الممنوح:</span>
                            <span>-{lastSavedData.discountAmount?.toFixed(2)} ريال</span>
                        </div>
                    )}
                    {lastSavedData.isTaxEnabled && (
                        <>
                            <div className="flex justify-between items-center text-xl font-bold">
                                <span>المجموع الخاضع للضريبة (غير شامل):</span>
                                <span>{lastSavedData.subTotal?.toFixed(2)} ريال</span>
                            </div>
                            <div className="flex justify-between items-center text-xl font-bold text-emerald-800">
                                <span>مجموع ضريبة القيمة المضافة (15%):</span>
                                <span>{lastSavedData.taxAmount?.toFixed(2)} ريال</span>
                            </div>
                        </>
                    )}
                    <div className="flex justify-between items-center bg-gray-100 p-6 rounded-xl border-4 border-gray-800">
                        <p className="text-3xl font-black">الإجمالي شامل الضريبة</p>
                        <p className="text-5xl font-black">{lastSavedData.totalAmount} ريال</p>
                    </div>
                </div>

                <div className="mt-8 text-center text-gray-500 font-bold border-t pt-4">
                    <p>نشكر لتسوقكم معنا.</p>
                </div>
            </div>
        </div>
    )}
    </>
  );
}
