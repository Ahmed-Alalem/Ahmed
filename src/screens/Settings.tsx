import React, { useState, useEffect } from 'react';
import { collection, getDocs, deleteDoc, doc, updateDoc, writeBatch, onSnapshot, addDoc, serverTimestamp, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Card, Button, Label, Input, cn, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { Trash2, ShieldAlert, RefreshCcw, Database, Users, CheckCircle, XCircle, Link, Copy, ExternalLink, Key, Factory, Plus, FileJson, Upload, Download as DownloadIcon } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { usePlants } from '../components/PlantProvider';
import { UserProfile, UserRole } from '../types';
import { formatCurrency } from '../lib/utils';

export default function Settings() {
  const { profile, user } = useAuth();
  const { plants } = usePlants();
  const [newPlantName, setNewPlantName] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  
  // New state for Log
  const [allTransactions, setAllTransactions] = useState<any[]>([]);

  useEffect(() => {
    // Fetch all sales/expenses for log
    const fetchData = async () => {
        const salesSnap = await getDocs(collection(db, 'sales'));
        const expensesSnap = await getDocs(collection(db, 'expenses'));
        const sales = salesSnap.docs.map(d => ({id: d.id, ...d.data(), type: 'sale'}));
        const expenses = expensesSnap.docs.map(d => ({id: d.id, ...d.data(), type: 'expense'}));
        const combined = [...sales, ...expenses].sort((a: any, b: any) => {
            const parseDate = (val: any) => {
                if (!val) return 0;
                if (typeof val.toDate === 'function') return val.toDate().getTime();
                if (val.seconds) return val.seconds * 1000;
                const d = new Date(val);
                return isNaN(d.getTime()) ? 0 : d.getTime();
            };
            return parseDate(b.date) - parseDate(a.date);
        });
        setAllTransactions(combined.slice(0, 100));
    };
    fetchData();
  }, []);

  const handleDeleteTransaction = async (id: string, type: string) => {
      if(window.confirm("حذف نهائي؟")) {
          await deleteDoc(doc(db, type === 'sale' ? 'sales' : 'expenses', id));
          setAllTransactions(allTransactions.filter(t => t.id !== id));
      }
  };

  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleFullBackup = async () => {
    setBackingUp(true);
    try {
        const collectionsToBackup = ['plants', 'sales', 'expenses', 'customers', 'fleet', 'hr', 'attendance', 'salaries', 'users'];
        const backupData: Record<string, any[]> = {};

        for (const colName of collectionsToBackup) {
            const snap = await getDocs(collection(db, colName));
            backupData[colName] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        }

        const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const now = new Date();
        const timestamp = `${now.getFullYear()}-${now.getMonth()+1}-${now.getDate()}_${now.getHours()}-${now.getMinutes()}`;
        a.href = url;
        a.download = `sahara_backup_${timestamp}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        alert("📊 تم تصدير نسخة احتياطية كاملة بنجاح! احتفظ بهذا الملف لاستخدامه عند الحاجة.");
    } catch (e: any) {
        alert("فشل التصدير: " + e.message);
    } finally {
        setBackingUp(false);
    }
  };

  const handleRestoreBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const confirmMsg = "⚠️ تحذير: استعادة النسخة سيقوم بدمج البيانات المرفوعة مع البيانات الحالية واستبدال السجلات المطابقة في المعرف (ID). هل أنت متأكد من المتابعة؟";
    if (!window.confirm(confirmMsg)) {
        event.target.value = '';
        return;
    }

    setRestoring(true);
    try {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const data = JSON.parse(e.target?.result as string);
                const collections = Object.keys(data);
                
                let totalRestored = 0;
                for (const colName of collections) {
                    const docs = data[colName];
                    if (!Array.isArray(docs)) continue;

                    // Write in batches of 400
                    for (let i = 0; i < docs.length; i += 400) {
                        const batch = writeBatch(db);
                        const chunk = docs.slice(i, i + 400);
                        chunk.forEach((docData: any) => {
                            const { id, ...cleanData } = docData;
                            const docRef = doc(db, colName, id);
                            batch.set(docRef, cleanData, { merge: true });
                        });
                        await batch.commit();
                        totalRestored += chunk.length;
                    }
                }
                alert(`✅ تم استعادة ${totalRestored} سجل بنجاح! سيتم تحديث الصفحة الآن لرؤية التغييرات.`);
                window.location.reload();
            } catch (err: any) {
                alert("خطأ في قراءة ملف النسخة: " + err.message);
            }
        };
        reader.readAsText(file);
    } catch (e: any) {
        alert("فشل العملية: " + e.message);
    } finally {
        setRestoring(false);
        if (event.target) event.target.value = '';
    }
  };

  const handleAddPlant = async () => {
    if (!newPlantName) return;
    await addDoc(collection(db, 'plants'), { name: newPlantName, location: 'غير محدد', createdAt: serverTimestamp() });
    setNewPlantName('');
  };

  const handleUpdatePlant = async (id: string, name: string) => {
      await updateDoc(doc(db, 'plants', id), { name });
  };

  const handleDeletePlant = async (id: string) => {
      if (plants.length <= 1) {
          alert("لا يمكن حذف الكسارة الوحيدة المتبقية!");
          return;
      }
      
      const confirmMsg = "تحذير خطير: حذف الكسارة سيؤدي إلى حذف كافة بياناتها (مبيعات، مصروفات، معدات، موظفين) نهائياً! هل أنت متأكد؟";
      if (window.confirm(confirmMsg)) {
          try {
              // 1. حذف الكسارة نفسها أولاً (للتأكد من القدرة على الحذف)
              await deleteDoc(doc(db, 'plants', id));
              
              // 2. تصفية البيانات المرتبطة على دفعات (Batches) لتجنب حدود فايربيز (500 عنصر)
              const collectionsToClean = ['sales', 'expenses', 'fleet', 'hr', 'attendance', 'salaries'];
              
              for (const col of collectionsToClean) {
                  const q = query(collection(db, col), where('plantId', '==', id));
                  const snap = await getDocs(q);
                  
                  if (snap.empty) continue;

                  // تقسيم العناصر إلى مجموعات من 400 (للبقاء في المنطقة الآمنة)
                  const docs = snap.docs;
                  for (let i = 0; i < docs.length; i += 400) {
                      const batch = writeBatch(db);
                      const chunk = docs.slice(i, i + 400);
                      chunk.forEach(d => batch.delete(doc(db, col, d.id)));
                      await batch.commit();
                  }
              }
              
              alert("تم حذف الكسارة وكافة سجلاتها بنجاح! سيتم الآن تحديث الصفحة.");
              window.location.reload();
          } catch (e: any) {
              console.error("Deletion Error:", e);
              let msg = "حدث خطأ غير متوقع.";
              if (e.message.includes('permission-denied')) {
                  msg = "عذراً، لا تملك الصلاحية الكافية لحذف الكسارة.";
              }
              alert(msg + "\n" + e.message);
          }
      }
  };
  const [resetting, setResetting] = useState(false);
  const [resettingTransactions, setResettingTransactions] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [magicLinkData, setMagicLinkData] = useState({ username: '', password: '' });
  const [generatedLink, setGeneratedLink] = useState('');
  const [copying, setCopying] = useState(false);

  const VIRTUAL_DOMAIN = '@crushers.sys';

  useEffect(() => {
     const unsubscribe = onSnapshot(collection(db, 'users'), (snap) => {
         const list = snap.docs.map(doc => doc.data() as UserProfile);
         setUsersList(list);
     });
     return unsubscribe;
  }, []);

  const resetTransactionsOnly = async () => {
    if (confirmText !== 'تحدي الصحراء') {
      alert("يرجى كتابة نص التأكيد بشكل صحيح");
      return;
    }

    if (!window.confirm("هل أنت متأكد تماماً؟ سيتم حذف كافة العمليات المالية (مبيعات، مصروفات، مرتبات...) وستبقى أسماء العملاء والموردين والموظفين والمعدات بأرصدة صفرية!")) {
      return;
    }

    setResettingTransactions(true);
    try {
      const collectionsToClear = [
          'sales', 
          'expenses', 
          'salaries', 
          'attendance', 
          'custody_transactions', 
          'vendor_transactions',
          'acc_journals'
      ];
      
      for (const colName of collectionsToClear) {
        const snap = await getDocs(collection(db, colName));
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
            const batch = writeBatch(db);
            const chunk = docs.slice(i, i + 400);
            chunk.forEach(d => batch.delete(doc(db, colName, d.id)));
            await batch.commit();
        }
      }

      // Reset vendors balances
      const vendorsSnap = await getDocs(collection(db, 'vendors'));
      const vendorDocs = vendorsSnap.docs;
      for (let i = 0; i < vendorDocs.length; i += 400) {
          const batch = writeBatch(db);
          const chunk = vendorDocs.slice(i, i + 400);
          chunk.forEach(d => batch.update(doc(db, 'vendors', d.id), { balance: 0 }));
          await batch.commit();
      }

      // Reset representatives balances
      const repsSnap = await getDocs(collection(db, 'representatives'));
      const repsDocs = repsSnap.docs;
      for (let i = 0; i < repsDocs.length; i += 400) {
          const batch = writeBatch(db);
          const chunk = repsDocs.slice(i, i + 400);
          chunk.forEach(d => batch.update(doc(db, 'representatives', d.id), { custodyBalance: 0 }));
          await batch.commit();
      }

      alert("تم حذف جميع العمليات والأرقام بنجاح! الرصيد للعملاء والموردين الآن أصفار.");
      setConfirmText('');
      window.location.reload();
    } catch (e: any) {
      console.error(e);
      alert("حدث خطأ أثناء التصفير: " + e.message);
    } finally {
      setResettingTransactions(false);
    }
  };

  const resetData = async () => {
    if (confirmText !== 'تحدي الصحراء') {
      alert("يرجى كتابة نص التأكيد بشكل صحيح");
      return;
    }

    if (!window.confirm("هل أنت متأكد تماماً؟ سيتم حذف كافة المبيعات والتحصيلات والمصروفات ولا يمكن التراجع!")) {
      return;
    }

    setResetting(true);
    try {
      const collectionsToClear = ['sales', 'expenses', 'customers', 'fleet', 'hr'];
      
      for (const colName of collectionsToClear) {
        const snap = await getDocs(collection(db, colName));
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.delete(doc(db, colName, d.id));
        });
        await batch.commit();
      }

      alert("تم تصفير كافة البيانات بنجاح! يمكنك الآن البدء من جديد.");
      setConfirmText('');
      window.location.reload(); // Reload to refresh all states
    } catch (e: any) {
      console.error(e);
      alert("حدث خطأ أثناء التصفير: " + e.message);
    } finally {
      setResetting(false);
    }
  };

  const [customOrigin, setCustomOrigin] = useState(window.location.origin);

  const generateMagicLink = () => {
      if (!magicLinkData.username || !magicLinkData.password) {
          alert('يرجى إدخال اسم المستخدم وكلمة المرور');
          return;
      }
      
      const cleanU = magicLinkData.username.trim().toLowerCase();
      // If it looks like an email already, use it, otherwise append virtual domain
      const finalE = cleanU.includes('@') ? cleanU : `${cleanU}${VIRTUAL_DOMAIN}`;

      const token = btoa(`${finalE}:::${magicLinkData.password}`);
      const encodedToken = encodeURIComponent(token);
      
      const fullUrl = `${customOrigin}/#auto=${encodedToken}`;
      setGeneratedLink(fullUrl);
  };

  const copyToClipboard = () => {
      navigator.clipboard.writeText(generatedLink);
      setCopying(true);
      setTimeout(() => setCopying(false), 2000);
  };

  const isOwner = user?.email?.toLowerCase() === 'asport199a@gmail.com' || profile?.role === 'owner';

  const handleUpdateRole = async (uid: string, newRole: UserRole) => {
    try {
      await updateDoc(doc(db, 'users', uid), { role: newRole });
    } catch (e: any) {
      alert("فشل تحديث الصلاحية: " + e.message);
    }
  };

  const handleDeleteUser = async (uid: string) => {
      // Deleting a user from the system requires auth admin sdk, 
      // but we can just delete from firestore or set role to 'rejected'. 
      // For simplicity we will remove their profile, effectively forcing re-auth.
      if (window.confirm("حذف حساب الموظف المرفوض؟")) {
          await deleteDoc(doc(db, 'users', uid));
      }
  };

  if (!profile || !isOwner) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center">
        <ShieldAlert className="w-16 h-16 text-rose-500 mb-4" />
        <h2 className="text-2xl font-black text-brand-primary">وصول مرفوض</h2>
        <p className="text-slate-500 font-bold">عذراً، هذه الإعدادات متاحة فقط لمالك النظام.</p>
        <p className="text-[10px] text-slate-300 mt-2">بريدك الحالي: {profile?.email || 'جاري التحميل...'}</p>
        {!profile && <p className="text-xs text-amber-600 font-bold mt-2">تنبيه: لم يتم تحميل ملف التعريف الخاص بك بعد.</p>}
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl mx-auto" dir="rtl">
      <div>
        <h1 className="text-4xl font-black text-brand-primary">الإعدادات المتقدمة</h1>
        <p className="text-slate-400 font-bold mt-1">إدارة بيانات النظام والعمليات الحساسة</p>
      </div>

      <div className="grid gap-6">

        <Card className="p-8 border-2 border-slate-100 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-brand-primary/10 rounded-xl">
              <Factory className="w-6 h-6 text-brand-primary" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">إدارة الكسارات</h3>
              <p className="text-xs text-slate-400 font-bold">إضافة أو تعديل مسميات الكسارات</p>
            </div>
          </div>
          
          <div className="space-y-4">
              <div className="flex gap-2">
                  <Input 
                    value={newPlantName}
                    onChange={e => setNewPlantName(e.target.value)}
                    placeholder="اسم الكسارة الجديد..."
                    className="font-bold"
                  />
                  <Button onClick={handleAddPlant} className="font-bold gap-2">
                      <Plus className="w-4 h-4" /> إضافة
                  </Button>
              </div>
              <div className="space-y-2">
                  {plants.map(p => {
                      if (p.id === 'total') return null;
                      return (
                          <div key={p.id} className="flex gap-2 p-3 bg-slate-50 rounded-xl border">
                              <Input 
                                value={p.name}
                                onChange={e => handleUpdatePlant(p.id, e.target.value)}
                                className="font-bold flex-1"
                              />
                              <Input 
                                type="color"
                                value={p.color || '#3b82f6'}
                                onChange={e => updateDoc(doc(db, 'plants', p.id), { color: e.target.value })}
                                className="w-16 p-1 cursor-pointer"
                              />
                               <Button onClick={() => handleDeletePlant(p.id)} variant="outline" className="text-rose-500 hover:text-rose-700">
                                  <Trash2 className="w-4 h-4" />
                              </Button>
                          </div>
                      )
                  })}
              </div>
          </div>
        </Card>

        <Card className="p-8 border-2 border-indigo-100 shadow-sm bg-indigo-50/10 mb-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-indigo-600/10 rounded-xl">
              <Database className="w-6 h-6 text-indigo-600" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">إضافة بيانات تجريبية (مؤقت)</h3>
              <p className="text-xs text-slate-400 font-bold">لغرض الاختبار والتأكد من صحة الترحيل للشاشات الأخرى</p>
            </div>
          </div>
          <Button 
             onClick={async () => {
                 if(!window.confirm('سيتم إضافة ٣ حركات تجريبية (مبيعات آجل محمد، مبيعات كاش خالد، سداد مورد). متأكد؟')) return;
                 try {
                     const batch = writeBatch(db);
                     
                     // حركة رقم 1: محمد (آجل - Credit)
                     const ref1 = doc(collection(db, 'sales'));
                     batch.set(ref1, {
                         customerName: "محمد تجريبي",
                         materialType: "رمل أبيض",
                         trips: 10,
                         quantityM3: 100,
                         pricePerM3: 10,
                         totalAmount: 1000,
                         paymentType: "Credit",
                         paymentMethod: "Credit",
                         isPayLaterToday: false,
                         truckNumber: "تجربة-111",
                         plantId: plants[0]?.id || "DEFAULT_PLANT",
                         date: serverTimestamp(),
                         recordedBy: "نظام الذكاء الاصطناعي",
                         notes: "فاتورة آجل تجريبية تم إضافتها آلياً"
                     });

                     // حركة رقم 2: خالد (كاش - Cash)
                     const ref2 = doc(collection(db, 'sales'));
                     batch.set(ref2, {
                         customerName: "خالد تجريبي",
                         materialType: "كنكري",
                         trips: 1,
                         quantityM3: 20,
                         pricePerM3: 15,
                         totalAmount: 300,
                         paymentType: "Cash",
                         paymentMethod: "Cash",
                         isPayLaterToday: false,
                         truckNumber: "تجربة-222",
                         plantId: plants[0]?.id || "DEFAULT_PLANT",
                         date: serverTimestamp(),
                         recordedBy: "نظام الذكاء الاصطناعي",
                         notes: "فاتورة كاش تجريبية تم إضافتها آلياً"
                     });

                     // حركة رقم 3: سداد مورد نقدي
                     const ref3 = doc(collection(db, 'expenses'));
                     batch.set(ref3, {
                         amount: 500,
                         description: "سداد فاتورة ديزل تجريبية",
                         category: "سداد مورد (نقدي)",
                         recipient: "مورد تجريبي",
                         plantId: plants[0]?.id || "DEFAULT_PLANT",
                         date: serverTimestamp(),
                         recordedBy: "نظام الذكاء الاصطناعي",
                         employeeId: ""
                     });

                     await batch.commit();
                     alert("تم ضخ البيانات التجريبية بنجاح! راجع اليومية وكشوفات الحساب.");
                 } catch (e: any) {
                     alert("خطأ: " + e.message);
                 }
             }}
             className="w-full bg-indigo-600 hover:bg-indigo-700 font-bold"
          >
             <Plus className="w-4 h-4 mr-2" /> ضخ بيانات تجريبية (AI Test)
          </Button>
        </Card>

        {/* إدارة المستخدمين */}
        <Card className="p-8 border-2 border-slate-100 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-brand-primary/10 rounded-xl">
              <Users className="w-6 h-6 text-brand-primary" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">إدارة المستخدمين والصلاحيات</h3>
              <p className="text-xs text-slate-400 font-bold">الموافقة على الموظفين الجدد وتحديد أدوارهم</p>
            </div>
          </div>

          <div className="overflow-x-auto border rounded-xl overflow-hidden">
            <Table>
              <Thead className="bg-slate-50 border-b">
                <Tr>
                  <Th className="p-4">الموظف / اليوزر</Th>
                  <Th className="p-4">الدور الحالي</Th>
                  <Th className="p-4">تغيير الصلاحية</Th>
                  <Th className="p-4">التحكم</Th>
                </Tr>
              </Thead>
              <Tbody>
                {usersList.map((u) => (
                  <Tr key={u.uid} className="hover:bg-slate-50/50 transition-colors">
                    <Td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-brand-primary/10 flex items-center justify-center text-brand-primary font-bold text-xs uppercase">
                          {(u.name?.[0] || u.username?.[0] || u.email?.[0] || '?')}
                        </div>
                        <div>
                          <p className="font-bold text-slate-800">{u.name || 'بدون اسم'}</p>
                          <p className="text-[10px] text-slate-400 font-mono">@{u.username || u.email.split('@')[0]}</p>
                        </div>
                      </div>
                    </Td>
                    <Td className="p-4 text-center">
                      <span className={cn(
                        "px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider",
                        u.role === 'owner' ? "bg-amber-100 text-amber-600" :
                        u.role === 'pending' ? "bg-rose-100 text-rose-600 animate-pulse" :
                        "bg-blue-100 text-blue-600"
                      )}>
                        {u.role === 'pending' ? 'قيد الانتظار' : u.role}
                      </span>
                    </Td>
                    <Td className="p-4 min-w-[150px]">
                      <select 
                        value={u.role}
                        onChange={(e) => handleUpdateRole(u.uid, e.target.value as any)}
                        className="w-full bg-white border border-slate-200 rounded-lg h-9 px-2 text-xs font-bold focus:ring-2 focus:ring-brand-primary outline-none"
                      >
                        <option value="pending">معلق (بانتظار الموافقة)</option>
                        <option value="owner">مالك (صلاحيات كاملة)</option>
                        <option value="accountant">محاسب</option>
                        <option value="scale">ميزان / بواب</option>
                        <option value="representative">مندوب مشتريات</option>
                      </select>
                    </Td>
                    <Td className="p-4 text-center">
                       <Button 
                         variant="outline" 
                         size="sm" 
                         onClick={() => handleDeleteUser(u.uid)}
                         className="text-rose-500 hover:text-white hover:bg-rose-500 border-rose-100"
                       >
                         <Trash2 className="w-4 h-4" />
                       </Button>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </div>
        </Card>

        <Card className="p-8 border-2 border-slate-100 shadow-sm bg-emerald-50/10">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-emerald-600/10 rounded-xl">
              <FileJson className="w-6 h-6 text-emerald-600" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">النسخ الاحتياطي والأمان</h3>
              <p className="text-xs text-slate-400 font-bold">حماية بياناتك من الحذف المفاجئ</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
             <div className="p-6 bg-white border-2 border-emerald-100 rounded-2xl flex flex-col items-center text-center space-y-4">
                <div className="p-4 bg-emerald-50 rounded-full">
                    <DownloadIcon className="w-8 h-8 text-emerald-600" />
                </div>
                <div>
                    <h4 className="font-black text-slate-900">تصدير نسخة احتياطية</h4>
                    <p className="text-[10px] text-slate-500 font-bold mt-1">حمل ملف يحتوي على كافة بيانات النظام الحالية</p>
                </div>
                <Button 
                    onClick={handleFullBackup} 
                    disabled={backingUp}
                    className="w-full h-12 bg-emerald-600 hover:bg-emerald-700 font-bold gap-2"
                >
                    {backingUp ? <RefreshCcw className="w-4 h-4 animate-spin" /> : <DownloadIcon className="w-4 h-4" />}
                    {backingUp ? "جاري التصدير..." : "تحميل النسخة الآن (JSON)"}
                </Button>
             </div>

             <div className="p-6 bg-white border-2 border-blue-100 rounded-2xl flex flex-col items-center text-center space-y-4">
                <div className="p-4 bg-blue-50 rounded-full">
                    <Upload className="w-8 h-8 text-blue-600" />
                </div>
                <div>
                    <h4 className="font-black text-slate-900">استعادة من ملف</h4>
                    <p className="text-[10px] text-slate-500 font-bold mt-1">ارفع ملف النسخة الاحتياطية لاستعادة البيانات</p>
                </div>
                <div className="w-full relative">
                    <input 
                        type="file" 
                        accept=".json" 
                        onChange={handleRestoreBackup}
                        className="absolute inset-0 opacity-0 cursor-pointer z-10"
                        disabled={restoring}
                    />
                    <Button 
                        disabled={restoring}
                        className="w-full h-12 bg-blue-600 hover:bg-blue-700 font-bold gap-2"
                    >
                        {restoring ? <RefreshCcw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                        {restoring ? "جاري الاستعادة..." : "اختيار ملف الاستعادة"}
                    </Button>
                </div>
             </div>
          </div>
        </Card>

        <Card className="p-8 border-2 border-slate-100 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-brand-primary/10 rounded-xl">
              <Database className="w-6 h-6 text-brand-primary" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">إدارة قاعدة البيانات</h3>
              <p className="text-xs text-slate-400 font-bold">تحكم في سجلاتك التاريخية</p>
            </div>
          </div>

          <div className="bg-rose-50 border-2 border-rose-100 rounded-2xl p-6 space-y-4">
            <div className="flex items-start gap-4">
              <div className="bg-rose-100 p-2 rounded-lg">
                <ShieldAlert className="w-5 h-5 text-rose-600" />
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-rose-900 leading-tight">منطقة الخطر: تصفير شامل للبيانات</h4>
                <p className="text-xs text-rose-700 font-bold leading-relaxed">
                  هذا الخيار سيقوم بحذف **كافة السجلات التالية**:
                  <br />
                  • جميع المبيعات والتحصيلات (سندات القبض)
                  <br />
                  • جميع المصروفات واليوميات
                  <br />
                  • أسماء العملاء والموردين وكشوف حساباتهم
                  <br />
                  • بيانات الموظفين والمعدات
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-rose-200">
              <Label className="text-rose-900 font-black">لتأكيد العملية، يرجى كتابة العبارة التالية: "تحدي الصحراء"</Label>
              <Input 
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                placeholder="اكتب عبارة التأكيد هنا..."
                className="bg-white border-rose-200 focus:border-rose-500 font-bold text-rose-900"
              />
              <div className="flex flex-col md:flex-row gap-3 mt-4">
                  <Button 
                    onClick={resetTransactionsOnly}
                    disabled={resettingTransactions || resetting || confirmText !== 'تحدي الصحراء'}
                    className={cn(
                      "flex-1 py-4 font-black transition-all gap-2 shadow-lg",
                      confirmText === 'تحدي الصحراء' 
                        ? "bg-orange-600 hover:bg-orange-700 text-white" 
                        : "bg-slate-200 text-slate-400 cursor-not-allowed"
                    )}
                  >
                    {resettingTransactions ? (
                        <RefreshCcw className="w-5 h-5 animate-spin" />
                    ) : (
                        <Trash2 className="w-5 h-5" />
                    )}
                    {resettingTransactions ? "جاري التصفير..." : "تصفير العمليات المكتوبة فقط (مع الاحتفاظ بالعملاء)"}
                  </Button>

                  <Button 
                    onClick={resetData}
                    disabled={resetting || resettingTransactions || confirmText !== 'تحدي الصحراء'}
                    className={cn(
                      "flex-1 py-4 font-black transition-all gap-2 shadow-lg",
                      confirmText === 'تحدي الصحراء' 
                        ? "bg-rose-600 hover:bg-rose-700 text-white" 
                        : "bg-slate-200 text-slate-400 cursor-not-allowed"
                    )}
                  >
                    {resetting ? (
                        <RefreshCcw className="w-5 h-5 animate-spin" />
                    ) : (
                        <Trash2 className="w-5 h-5" />
                    )}
                    {resetting ? "جاري الحذف..." : "حذف كل شيء (عمليات + عملاء)"}
                  </Button>
              </div>
            </div>
          </div>
        </Card>

        {/* مولد روابط الدخول السريع */}
        <Card className="p-8 border-2 border-slate-100 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-brand-primary/10 rounded-xl">
              <Key className="w-6 h-6 text-brand-primary" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">روابط الدخول السريع (Magic Links)</h3>
              <p className="text-xs text-slate-400 font-bold">إنشاء رابط يفتح التطبيق مباشرة دون تسجيل جيميل</p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-6">
             <div className="space-y-2">
                 <Label>رابط الموقع (Domain)</Label>
                 <Input 
                   value={customOrigin} 
                   onChange={e => setCustomOrigin(e.target.value)}
                   placeholder="https://example.com"
                   className="bg-white font-mono text-xs"
                 />
                 <p className="text-[10px] text-slate-400 font-bold">
                    * تأكد أن هذا الرابط يطابق الرابط الذي تفتحه في المتصفح حالياً.
                 </p>
             </div>
             
             <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>اسم المستخدم</Label>
                    <Input 
                      value={magicLinkData.username} 
                      onChange={e => setMagicLinkData({...magicLinkData, username: e.target.value})}
                      placeholder="مثال: ahmad_2024"
                      className="bg-white font-bold"
                    />
                </div>
                <div className="space-y-2">
                    <Label>كلمة المرور</Label>
                    <Input 
                      type="password"
                      value={magicLinkData.password} 
                      onChange={e => setMagicLinkData({...magicLinkData, password: e.target.value})}
                      placeholder="كلمة السر الخاصة بالحساب"
                      className="bg-white font-bold"
                    />
                </div>
             </div>

             <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                <p className="text-xs text-blue-700 font-bold leading-relaxed">
                   سيتم توليد رابط مشفر يحتوي على بيانات الدخول. أي شخص يملك هذا الرابط سيتمكن من فتح التطبيق فوراً.
                   استخدم هذا للخيار للأجهزة الثابتة في الكسارة أو للموظفين لتسهيل دخولهم.
                </p>
             </div>

             <Button onClick={generateMagicLink} className="w-full font-bold gap-2">
                <Link className="w-4 h-4" />
                توليد الرابط الآن
             </Button>

             {generatedLink && (
                 <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
                    <Label className="text-brand-primary font-black">الرابط المولد (جاهز للنسخ):</Label>
                    <div className="flex gap-2">
                        <Input 
                          readOnly 
                          value={generatedLink} 
                          className="font-mono text-[10px] bg-white border-brand-primary/20 text-slate-500" 
                        />
                        <Button 
                          onClick={copyToClipboard}
                          size="sm" 
                          variant="outline" 
                          className={cn("shrink-0 font-bold gap-1 transition-all", copying ? "bg-emerald-500 text-white border-emerald-500" : "bg-white")}
                        >
                           {copying ? <CheckCircle className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                           {copying ? 'تم النسخ' : 'نسخ'}
                        </Button>
                    </div>
                    <p className="text-[10px] text-slate-400 font-bold">
                        * يمكنك إرسال هذا الرابط عبر واتساب للموظف، وبمجرد النقر عليه سيفتح النظام فوراً.
                    </p>
                 </div>
             )}
          </div>
        </Card>

        {/* Transactions Logs */}
        <Card className="p-8 border-2 border-slate-100 shadow-sm">
           <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-brand-primary/10 rounded-xl">
              <Database className="w-6 h-6 text-brand-primary" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800">سجل العمليات (CRUD)</h3>
              <p className="text-xs text-slate-400 font-bold">عرض وحذف وتعديل العمليات</p>
            </div>
          </div>
          <div className="max-h-[500px] overflow-y-auto border rounded-xl">
            <Table className="w-full text-xs text-right" dir="rtl">
                <Thead className="bg-slate-50 border-b">
                    <Tr>
                        <Th className="p-3">النوع</Th>
                        <Th className="p-3">البيان</Th>
                        <Th className="p-3">المبلغ</Th>
                        <Th className="p-3">التحكم</Th>
                    </Tr>
                </Thead>
                <Tbody>
                    {allTransactions.map((t: any) => (
                        <Tr key={t.id} className="border-b">
                            <Td className="p-3 font-bold">{t.type === 'sale' ? 'مبيعات/تحصيل' : 'صرفية'}</Td>
                            <Td className="p-3">{t.description || t.customerName}</Td>
                            <Td className="p-3 font-black">{formatCurrency(t.totalAmount || t.amount)}</Td>
                            <Td className="p-3">
                                <Button onClick={() => handleDeleteTransaction(t.id, t.type)} variant="outline" className="text-rose-500 h-8">
                                    <Trash2 className="w-4 h-4" />
                                </Button>
                            </Td>
                        </Tr>
                    ))}
                </Tbody>
            </Table>
          </div>
        </Card>

        <Card className="p-8 border-2 border-slate-100 shadow-sm opacity-50 cursor-not-allowed">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-slate-100 rounded-xl text-slate-400">
                        <Database className="w-6 h-6" />
                    </div>
                    <div>
                        <h3 className="text-lg font-black text-slate-400">تصدير إكسل (Excel)</h3>
                        <p className="text-xs text-slate-300 font-bold italic">قريباً: تصدير كافة التقارير والحسابات</p>
                    </div>
                </div>
                <Button disabled variant="outline">غير متاح حالياً</Button>
            </div>
        </Card>
      </div>
    </div>
  );
}
