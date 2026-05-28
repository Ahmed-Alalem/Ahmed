import React, { useState, useEffect, useMemo } from 'react';
import { Card, Button, Input, Label, cn, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { useAuth } from '../components/AuthProvider';
import { usePlants } from '../components/PlantProvider';
import { 
    collection, 
    query, 
    onSnapshot, 
    addDoc, 
    serverTimestamp, 
    doc, 
    updateDoc, 
    deleteDoc, 
    where,
    orderBy,
    getDoc,
    setDoc,
    increment
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../lib/firebase';
import { formatCurrency } from '../lib/utils';
import { GoogleGenAI } from "@google/genai";
import { 
    Wallet, 
    Users, 
    FileText, 
    Plus, 
    ArrowDownRight, 
    ArrowUpRight,
    ArrowRight,
    Paperclip,
    ExternalLink,
    Store,
    Eye,
    X
} from 'lucide-react';
import type { Representative, Vendor, Expense, CustodyTransaction } from '../types';

// Safe date formatter helper
const formatDate = (dateVal: any, type: 'time' | 'date') => {
    try {
        if (!dateVal) return '-';
        let d: Date;
        if (dateVal.seconds) d = new Date(dateVal.seconds * 1000);
        else if (dateVal instanceof Date) d = dateVal;
        else d = new Date(dateVal);
        
        if (isNaN(d.getTime())) return '-';
        
        return type === 'time' 
            ? d.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })
            : d.toLocaleDateString('en-GB');
    } catch {
        return '-';
    }
};

export default function CustodyAndVendors() {
    const { profile, user } = useAuth();
    const { activePlant, plants } = usePlants();
    const [activeTab, setActiveTab] = useState<'my_custody' | 'manage_reps' | 'vendors'>('my_custody');
    const [simulatedRep, setSimulatedRep] = useState<any>(null);

    // Default tab based on role
    useEffect(() => {
        const emailMatch = user?.email?.toLowerCase() === 'asport199a@gmail.com';
        if (profile?.role === 'representative' && !emailMatch) {
            setActiveTab('my_custody');
        } else if (profile?.role === 'owner' || profile?.role === 'accountant' || emailMatch) {
            setActiveTab('manage_reps');
        }
    }, [profile?.role, user?.email]);

    const handleSimulate = (rep: any) => {
        setSimulatedRep(rep);
        setActiveTab('my_custody');
    };

    return (
        <div className="space-y-6">
            {simulatedRep && activeTab === 'my_custody' && (
                <div className="bg-amber-50 border-2 border-amber-200 p-4 rounded-xl flex justify-between items-center animate-in slide-in-from-top-4">
                    <div className="flex items-center gap-3">
                        <div className="bg-amber-500 text-white p-2 rounded-full ring-4 ring-amber-100 italic font-black">AI</div>
                        <p className="font-bold text-amber-900">أنت الآن تتحكم بحساب المندوب: <span className="text-xl underline decoration-amber-500 decoration-4 underline-offset-4">{simulatedRep.name}</span></p>
                    </div>
                    <Button variant="outline" onClick={() => setSimulatedRep(null)} className="border-amber-500 text-amber-700 font-bold hover:bg-amber-100 h-9">إلغاء التحكم</Button>
                </div>
            )}
            <div className="flex gap-2 bg-white p-2 rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
                <TabButton 
                    active={activeTab === 'manage_reps'} 
                    onClick={() => setActiveTab('manage_reps')} 
                    icon={Users}
                    hidden={profile?.role === 'representative'}
                >
                    إدارة المناديب والعهد
                </TabButton>
                <TabButton 
                    active={activeTab === 'my_custody'} 
                    onClick={() => setActiveTab('my_custody')} 
                    icon={Wallet}
                >
                    {simulatedRep ? "عهدتي (وضع التحكم)" : "عهدتي ومشترياتي"}
                </TabButton>
                <TabButton 
                    active={activeTab === 'vendors'} 
                    onClick={() => setActiveTab('vendors')} 
                    icon={Store}
                    hidden={profile?.role === 'representative'}
                >
                    الموردين (المشتريات الآجلة)
                </TabButton>
            </div>

            {activeTab === 'manage_reps' && <ManageRepresentatives onSimulate={handleSimulate} />}
            {activeTab === 'my_custody' && <MyCustody profile={profile} activePlant={activePlant} plants={plants} simulatedRepId={simulatedRep?.id} />}
            {activeTab === 'vendors' && <VendorsManager activePlant={activePlant} />}
        </div>
    );
}

function TabButton({ active, onClick, children, icon: Icon, hidden }: any) {
    if (hidden) return null;
    return (
        <button
            onClick={onClick}
            className={cn(
                "flex items-center gap-2 px-6 py-3 rounded-lg font-bold transition-all whitespace-nowrap",
                active ? "bg-brand-primary text-white shadow-md shadow-brand-primary/20" : "text-gray-500 hover:bg-gray-50"
            )}
        >
            <Icon className="w-5 h-5" />
            {children}
        </button>
    );
}

// ------------------------------------------------------------------------------------------------
// 1. Manage Representatives (Admin/Owner View)
// ------------------------------------------------------------------------------------------------
function ManageRepresentatives({ onSimulate }: any) {
    const [representatives, setRepresentatives] = useState<Representative[]>([]);
    const [isAddingFunds, setIsAddingFunds] = useState<Representative | null>(null);
    const [fundAmount, setFundAmount] = useState('');
    const [fundNotes, setFundNotes] = useState('');
    const { profile } = useAuth();
    const { activePlant } = usePlants();
    
    // Create profiles for users with role 'representative' if they don't have a record
    useEffect(() => {
        const qUsers = query(collection(db, 'users'), where('role', '==', 'representative'));
        const unsubUsers = onSnapshot(qUsers, async (userSnap) => {
            const currentRepsDoc = await getDoc(doc(db, 'system', 'representatives_list'));
            const existingsData = currentRepsDoc.exists() ? currentRepsDoc.data() : {};
            
            userSnap.docs.forEach(async (uDoc) => {
                const userData = uDoc.data();
                // Check if they exist in our custom representatives collection
                const checkDoc = await getDoc(doc(db, 'representatives', uDoc.id));
                if (!checkDoc.exists()) {
                   await setDoc(doc(db, 'representatives', uDoc.id), {
                       userId: uDoc.id,
                       name: userData.name || userData.username || userData.email.split('@')[0],
                       custodyBalance: 0,
                       createdAt: serverTimestamp()
                   });
                }
            });
        });

        // Listen to reps list
        const qReps = collection(db, 'representatives');
        const unsubReps = onSnapshot(qReps, (snap) => {
            setRepresentatives(snap.docs.map(d => ({ id: d.id, ...d.data() } as Representative)));
        }, (err) => console.error("Snapshot ManageReps Error:", err));

        return () => { unsubUsers(); unsubReps(); };
    }, []);

    const handleAddFunds = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isAddingFunds || !fundAmount) return;

        const amountNum = parseFloat(fundAmount);
        
        // 1. Record transaction
        const transRef = await addDoc(collection(db, 'custody_transactions'), {
            representativeId: isAddingFunds.id,
            date: new Date(),
            amount: amountNum,
            type: 'add',
            description: fundNotes || 'تحويل عهدة جديدة',
            recordedBy: profile?.name || profile?.email,
            createdAt: serverTimestamp()
        });

        const expenseDocId = 'exp_' + transRef.id;
        await setDoc(doc(db, 'expenses', expenseDocId), {
           date: new Date(),
           amount: amountNum,
           category: 'تغذية عهدة مندوب',
           description: `تغذية عهدة المندوب ${isAddingFunds.name} - ${fundNotes}`,
           recordedBy: profile?.name || profile?.email || 'Accounting',
           createdAt: serverTimestamp(),
           custodyTransId: transRef.id,
           plantId: activePlant?.id === 'total' ? 'global' : (activePlant?.id || 'main')
        });

        // 2. Update rep balance
        await setDoc(doc(db, 'representatives', isAddingFunds.id), {
            custodyBalance: increment(amountNum)
        }, { merge: true });

        setIsAddingFunds(null);
        setFundAmount('');
        setFundNotes('');
        alert('تم إضافة العهدة بنجاح');
    };

    return (
        <div className="space-y-6">
            <h2 className="text-xl font-bold">حسابات المناديب</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {representatives.map(rep => (
                    <Card key={rep.id} className="p-6 flex flex-col h-full hover:shadow-lg transition-shadow border-2 border-transparent hover:border-brand-primary/20">
                        <div className="flex justify-between items-start mb-4">
                            <div className="flex-1">
                                <h3 className="font-bold text-lg truncate w-full">{rep.name}</h3>
                                <p className="text-sm text-gray-500">الرصيد المتاح للعهدة</p>
                            </div>
                            <div className="p-3 bg-blue-50 text-blue-600 rounded-full shrink-0">
                                <Wallet className="w-6 h-6" />
                            </div>
                        </div>
                        <div className="text-3xl font-black text-brand-primary mb-6">
                            {formatCurrency(rep.custodyBalance)}
                        </div>
                        <div className="flex flex-col gap-2 mt-auto">
                             <Button onClick={() => setIsAddingFunds(rep)} className="w-full gap-2 py-6">
                                <Plus className="w-4 h-4" /> تغذية العهدة
                            </Button>
                            <Button onClick={() => onSimulate(rep)} variant="outline" className="w-full gap-2 border-brand-primary text-brand-primary font-bold h-12">
                                <ArrowDownRight className="w-4 h-4" /> التحكم كمندوب 
                            </Button>
                            <Button onClick={() => {
                                const newBalance = prompt('تعديل رصيد العهدة (للتصحيح):', String(rep.custodyBalance || 0));
                                if (newBalance !== null && !isNaN(parseFloat(newBalance))) {
                                    setDoc(doc(db, 'representatives', rep.id), { custodyBalance: parseFloat(newBalance) }, { merge: true });
                                }
                            }} variant="outline" className="w-full gap-2 text-gray-500 hover:text-red-600 hover:bg-red-50 border-gray-200 h-10 mt-1">
                                <Wallet className="w-4 h-4" /> تصحيح الرصيد (يدوي)
                            </Button>
                        </div>
                    </Card>
                ))}
                {representatives.length === 0 && (
                    <div className="col-span-full p-8 text-center text-gray-500 border-2 border-dashed rounded-xl">
                        لا يوجد مناديب مسجلين في النظام. قم بإضافة موظفين واجعل دورهم (مندوب).
                    </div>
                )}
            </div>

            {isAddingFunds && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
                    <Card className="max-w-md w-full p-6 space-y-6">
                        <div className="flex justify-between items-center">
                            <h3 className="text-xl font-bold">تغذية عهدة المندوب: {isAddingFunds.name}</h3>
                            <button onClick={() => setIsAddingFunds(null)} className="text-gray-400 hover:text-black">
                                <X className="w-5 h-5"/>
                            </button>
                        </div>
                        <form onSubmit={handleAddFunds} className="space-y-4">
                            <div className="space-y-2">
                                <Label>المبلغ</Label>
                                <Input type="number" min="1" step="0.01" value={fundAmount} onChange={e => setFundAmount(e.target.value)} required placeholder="مثال: 5000" />
                            </div>
                            <div className="space-y-2">
                                <Label>ملاحظات (اختياري)</Label>
                                <Input value={fundNotes} onChange={e => setFundNotes(e.target.value)} placeholder="مثال: حوالة بنكية، نقداً..." />
                            </div>
                            <div className="pt-4 flex gap-3">
                                <Button type="submit" className="flex-1">حفظ وتحويل للعهدة</Button>
                                <Button type="button" variant="outline" onClick={() => setIsAddingFunds(null)}>إلغاء</Button>
                            </div>
                        </form>
                    </Card>
                </div>
            )}
        </div>
    );
}


// ------------------------------------------------------------------------------------------------
// 2. My Custody (Representative View)
// ------------------------------------------------------------------------------------------------
function MyCustody({ profile, activePlant, plants, simulatedRepId }: any) {
    const [myAccount, setMyAccount] = useState<Representative | null>(null);
    const [transactions, setTransactions] = useState<any[]>([]);
    const [expenses, setExpenses] = useState<Expense[]>([]);
    const [pendingActivities, setPendingActivities] = useState<any[]>([]);
    const [viewImage, setViewImage] = useState<string | null>(null);

    // Combine and sort with useMemo with extra safety
    const allActivity = useMemo(() => {
        try {
            const pendingArr = Array.isArray(pendingActivities) ? pendingActivities.map(p => ({ ...p, isPurchase: true, type: 'deduct' })) : [];
            const txsArr = Array.isArray(transactions) ? transactions : [];
            const expArr = Array.isArray(expenses) ? expenses : [];

            const combined = [
                ...expArr.map(e => ({ ...e, isPurchase: true, type: 'deduct' })),
                ...txsArr.filter(t => {
                    const desc = t?.description || '';
                    return !(t?.type === 'deduct' && typeof desc === 'string' && desc.includes('مشتريات'));
                }).map(t => ({ ...t, isPurchase: false })),
                ...pendingArr
            ];
            
            return combined.sort((a: any, b: any) => {
                const getTime = (val: any) => {
                    if (!val) return 0;
                    if (typeof val === 'number') return val;
                    if (val.seconds) return val.seconds * 1000;
                    if (val.toDate && typeof val.toDate === 'function') return val.toDate().getTime();
                    if (val instanceof Date) return val.getTime();
                    const d = new Date(val);
                    return isNaN(d.getTime()) ? 0 : d.getTime();
                };
                return getTime(b?.date) - getTime(a?.date);
            });
        } catch (err) {
            console.error("Critical error in activity sorting:", err);
            return [];
        }
    }, [pendingActivities, transactions, expenses]);

    // Dedup with extra safety
    const uniqueActivity = useMemo(() => {
        try {
            const seen = new Set();
            const result = [];
            for (const item of allActivity) {
                if (!item) continue;
                const key = item.localId || item.id || Math.random().toString();
                if (!seen.has(key)) {
                    seen.add(key);
                    result.push(item);
                }
            }
            return result;
        } catch (err) {
            console.error("Critical error in de-duplication:", err);
            return [];
        }
    }, [allActivity]);

    const [isAddingPurchase, setIsAddingPurchase] = useState(false);
    const [uploading, setUploading] = useState(false);
    
    // Purchase Form State
    const [amount, setAmount] = useState('');
    const [desc, setDesc] = useState('');
    const [category, setCategory] = useState('مشتريات عامة');
    const [fileUrl, setFileUrl] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [targetPlantId, setTargetPlantId] = useState(activePlant?.id || '');
    const [formError, setFormError] = useState('');
    // Update targetPlantId when activePlant changes
    useEffect(() => {
        if (activePlant?.id) {
            setTargetPlantId(activePlant.id);
        }
    }, [activePlant?.id]);

    useEffect(() => {
        const targetId = simulatedRepId || profile?.uid;
        if (!targetId) return;
        
        // Get my representative profile
        const unsubMe = onSnapshot(doc(db, 'representatives', targetId), (doc) => {
            if (doc.exists()) {
                setMyAccount({ id: doc.id, ...doc.data() } as Representative);
            } else if (simulatedRepId) {
                // If simulating but no rep record found (unlikely but safe)
                setMyAccount(null);
            }
        }, (err) => console.error("Snapshot MyAccount Error:", err));

        // Get my custody incoming transactions
        const qTx = query(collection(db, 'custody_transactions'), where('representativeId', '==', targetId));
        const unsubTx = onSnapshot(qTx, (snap) => {
            const txs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            setTransactions(txs);
        }, (err) => console.error("Snapshot Transactions Error:", err));

        // Get my purchases (expenses)
        const qExp = query(collection(db, 'expenses'), where('representativeId', '==', targetId));
        const unsubExp = onSnapshot(qExp, (snap) => {
            const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Expense));
            list.sort((a,b) => {
                const tA = a.date?.seconds || 0;
                const tB = b.date?.seconds || 0;
                return tB - tA;
            });
            setExpenses(list);
        }, (err) => console.error("Snapshot Expenses Error:", err));

        return () => { unsubMe(); unsubTx(); unsubExp(); };
    }, [profile?.uid, simulatedRepId, targetPlantId]);

    // 1. Load pending from localStorage
    useEffect(() => {
        try {
            const saved = localStorage.getItem('local_pending_v2');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed)) {
                    const now = Date.now();
                    // Expiry: 48 hours
                    const filtered = parsed.filter((p: any) => (now - (p.localTimestamp || 0)) < 172800000);
                    setPendingActivities(filtered);
                }
            }
        } catch (e) {
            console.error("Failed to load local pending:", e);
            localStorage.removeItem('local_pending_v2');
        }
    }, []);

    // 2. Sync to localStorage
    useEffect(() => {
        try {
            if (pendingActivities.length > 0) {
                localStorage.setItem('local_pending_v2', JSON.stringify(pendingActivities));
            } else {
                localStorage.removeItem('local_pending_v2');
            }
        } catch (e) {
            console.error("Storage full or error", e);
            // If full, keep only the 3 most recent pending items to avoid crashing
            if (pendingActivities.length > 3) {
                const recent = pendingActivities.slice(0, 3);
                try { localStorage.setItem('local_pending_v2', JSON.stringify(recent)); } catch (e2) {}
            }
        }
    }, [pendingActivities]);

    /* 
    // Commented out Auto-cleanup: we rely on visual deduplication in uniqueActivity instead.
    // This prevents items from disappearing if the server rejects the write.
    useEffect(() => {
        if (Array.isArray(expenses) && expenses.length > 0 && Array.isArray(pendingActivities) && pendingActivities.length > 0) {
            setPendingActivities(prev => {
                if (!Array.isArray(prev)) return [];
                return prev.filter(p => {
                    const found = expenses.find(e => 
                        (e.localId && e.localId === p.localId) || 
                        (e.amount === p.amount && e.description === p.description && Math.abs((e.date?.seconds || 0) - (p.date?.seconds || 0)) < 300)
                    );
                    return !found;
                });
            });
        }
    }, [expenses]);
    */

    const handleDeleteActivity = async (act: any) => {
        if (!confirm('هل أنت متأكد من رغبتك في حذف هذه العملية؟ سيتم استرجاع/خصم المبلغ من العهدة.')) return;
        
        try {
            if (act.isPurchase || act.type === 'deduct') {
                // It's an expense or deduction
                const docRef = doc(db, 'expenses', act.id);
                await deleteDoc(docRef);
                // Refund balance
                if (myAccount && act.amount) {
                    await setDoc(doc(db, 'representatives', myAccount.id), {
                        custodyBalance: increment(act.amount)
                    }, { merge: true });
                }
                setPendingActivities(prev => prev.filter(p => p.id !== act.id));
            } else if (act.type === 'add') {
                // It's an added fund
                const docRef = doc(db, 'representatives', myAccount!.id);
                await setDoc(docRef, {
                    custodyBalance: increment(-act.amount)
                }, { merge: true });
                // We should also delete the transaction
                if (act.id) {
                     await deleteDoc(doc(db, 'custody_transactions', act.id));
                     await deleteDoc(doc(db, 'expenses', 'exp_' + act.id));
                }
            }
        } catch (err: any) {
            console.error("Delete error: ", err);
            alert("حدث خطأ أثناء الحذف: " + err.message);
        }
    };

    const compressImage = (f: File, maxRes = 1000): Promise<Blob | File> => {
        return new Promise((resolve) => {
            const timeout = setTimeout(() => resolve(f), 5000); 
            const reader = new FileReader();
            reader.readAsDataURL(f);
            reader.onload = (event: any) => {
                const img = new Image();
                img.src = event.target.result;
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        let width = img.width;
                        let height = img.height;
                        const max = maxRes; 
                        
                        if (width > height && width > max) {
                            height *= max / width;
                            width = max;
                        } else if (height > max) {
                            width *= max / height;
                            height = max;
                        }

                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx?.drawImage(img, 0, 0, width, height);
                        canvas.toBlob((blob) => {
                            clearTimeout(timeout);
                            resolve(blob || f);
                        }, 'image/jpeg', maxRes > 500 ? 0.7 : 0.4); 
                    } catch (e) {
                        clearTimeout(timeout);
                        resolve(f);
                    }
                };
                img.onerror = () => { clearTimeout(timeout); resolve(f); };
            };
            reader.onerror = () => { clearTimeout(timeout); resolve(f); };
        });
    };

    const handleSavePurchase = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        if (!myAccount || !amount) return;

        const amountStr = amount.replace(/[٠-٩]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)]);
        const purchaseAmount = parseFloat(amountStr);
        if (isNaN(purchaseAmount) || purchaseAmount <= 0) {
            setFormError('يرجى إدخال مبلغ صحيح.');
            return;
        }
        
        if (purchaseAmount > myAccount.custodyBalance) {
            setFormError('عفواً، رصيد العهدة الحالي (' + formatCurrency(myAccount.custodyBalance) + ') لا يكفي لتسجيل هذه المشتريات. يرجى طلب تغذية العهدة أولاً.');
            return;
        }

        setUploading(true);

        try {
            const localId = 'loc_' + Date.now();
            let localBase64 = '';
            
            if (file) {
                if (file.type.startsWith('image/')) {
                    try {
                        // Compress to max 800px width/height to keep size small (~50-100kb), safe for Firestore
                        const thumbBlob = await compressImage(file, 800); 
                        localBase64 = await new Promise((res) => {
                           const r = new FileReader();
                           r.onload = () => res(r.result as string);
                           r.readAsDataURL(thumbBlob as Blob);
                        });
                    } catch (imgErr) {
                        console.error("Image compression error:", imgErr);
                    }
                } else {
                    if (file.size > 800 * 1024) {
                        setUploading(false);
                        setFormError("عذراً، حجم المستند يتجاوز 800 كيلوبايت لضمان سرعة التطبيق. يرجى وضع رابط بدلاً من الرفع، أو تصغير حجم المستند وتصويره.");
                        return;
                    }
                    localBase64 = await new Promise((res) => {
                       const r = new FileReader();
                       r.onload = () => res(r.result as string);
                       r.readAsDataURL(file);
                    });
                }
            }

            const now = new Date();
            const expenseData = {
                localId,
                plantId: targetPlantId,
                date: now,
                amount: purchaseAmount,
                description: desc,
                category: category,
                recordedBy: profile?.name || profile?.username || profile?.email?.split('@')[0] || '',
                representativeId: myAccount.id,
                fileUrl: localBase64,  // Save Base64 directly!
                isVerifiedAmount: true,
                aiWarning: '', 
                createdAt: serverTimestamp()
            };

            const docId = localId.replace('loc_', 'exp_');
            const docRef = doc(db, 'expenses', docId);
            
            // Save exactly as normal transaction
            await setDoc(docRef, expenseData);
            await setDoc(doc(db, 'representatives', myAccount.id), {
                userId: myAccount.id,
                name: myAccount.name || 'حسابي',
                custodyBalance: increment(-purchaseAmount)
            }, { merge: true });

            setIsAddingPurchase(false);
            setAmount('');
            setDesc('');
            setFileUrl('');
            setFile(null);
            setUploading(false);

        } catch (err: any) {
            console.error("Save error:", err);
            setFormError("فشل الحفظ: " + err.message);
            setUploading(false);
        }
    };

    if (!myAccount) return <div className="text-center p-8 bg-white rounded-2xl border border-gray-100 shadow-sm">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-brand-primary mx-auto mb-4"></div>
        <p className="font-bold text-gray-500">جاري تحميل بيانات العهدة...</p>
        <p className="text-xs text-gray-400 mt-2 italic">إذا استمر التحميل طويلاً، تأكد من وجود صلاحية "مندوب" لحسابك.</p>
    </div>;

    return (
        <div className="space-y-6">
            <Card className="bg-gradient-to-br from-brand-primary to-brand-primary/80 text-white p-6 md:p-8 relative overflow-hidden">
                <div className="absolute -right-10 -top-10 w-48 h-48 bg-white/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <h2 className="text-brand-accent/90 font-bold mb-2 uppercase tracking-wider text-sm flex items-center gap-2">
                        <Wallet className="w-4 h-4" /> الرصيد الحالي للعهدة
                    </h2>
                    <div className="text-5xl md:text-6xl font-black tracking-tight drop-shadow-md">{formatCurrency(myAccount.custodyBalance)}</div>
                    <p className="mt-3 text-white/90 text-sm max-w-md leading-relaxed">مرحباً {myAccount.name}، هذا هو المبلغ المتبقي معك حالياً لتسيير المشتريات والمصروفات.</p>
                </div>
            </Card>

            {!isAddingPurchase && (
                <Button 
                    onClick={() => setIsAddingPurchase(true)} 
                    className="w-full text-lg py-8 shadow-xl shadow-brand-primary/20 hover:scale-[1.01] transition-transform font-bold text-white bg-brand-primary"
                >
                    <Plus className="w-6 h-6 ml-2" />
                    تسجيل فاتورة مشتريات جديدة (خصم من العهدة)
                </Button>
            )}

            {isAddingPurchase && (
                <Card className="p-6 border-brand-primary border-2 shadow-lg">
                    <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                        <Wallet className="w-5 h-5" /> تسجيل مشتريات من العهدة
                    </h3>
                    
                    {formError && (
                        <div className="mb-6 p-4 bg-red-50 border-2 border-red-200 rounded-xl flex items-center gap-3 text-red-600 font-bold">
                            <span className="text-2xl">⚠️</span>
                            <p>{formError}</p>
                        </div>
                    )}
                    
                    <form onSubmit={handleSavePurchase} className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <Label>المصنع المهدر (أين ذهبت المشتريات؟)</Label>
                            <select 
                                className="w-full border-2 border-gray-200 rounded-lg h-11 px-3 bg-gray-50"
                                value={targetPlantId} 
                                onChange={(e) => setTargetPlantId(e.target.value)}
                                required
                            >
                                <option value="">- اختر المصنع -</option>
                                {plants.map((p: any) => (
                                    <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                            </select>
                        </div>
                         <div className="space-y-2">
                            <Label>التصنيف</Label>
                            <select 
                                className="w-full border-2 border-gray-200 rounded-lg h-11 px-3 bg-gray-50"
                                value={category} 
                                onChange={(e) => setCategory(e.target.value)}
                            >
                                <option value="مشتريات عامة">مشتريات عامة</option>
                                <option value="قطع غيار">قطع غيار</option>
                                <option value="صيانة معدات">صيانة معدات</option>
                                <option value="ديزل">ديزل</option>
                                <option value="وقود">وقود</option>
                                <option value="مكتبية">مكتبية ونثريات</option>
                            </select>
                        </div>
                        <div className="space-y-2">
                            <Label>المبلغ المدفوع (شامل الضريبة إن وجدت)</Label>
                            <Input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required placeholder="مثال: 150.5" />
                        </div>
                        <div className="space-y-2">
                            <Label>البيان / التفاصيل</Label>
                            <Input value={desc} onChange={e => setDesc(e.target.value)} required placeholder="مثال: شراء فلاتر للشيول مقاس كذا..." />
                        </div>
                        <div className="space-y-4 md:col-span-2 p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                            <Label className="text-brand-primary font-bold">إرفاق الفاتورة (صورة أو PDF)</Label>
                            <input 
                                type="file" 
                                className="block w-full text-sm text-gray-500
                                  file:mr-4 file:py-2 file:px-4
                                  file:rounded-full file:border-0
                                  file:text-sm file:font-semibold
                                  file:bg-brand-primary/10 file:text-brand-primary
                                  hover:file:bg-brand-primary/20
                                  cursor-pointer"
                                onChange={e => {
                                    if (e.target.files && e.target.files[0]) {
                                        setFile(e.target.files[0]);
                                    }
                                }}
                            />
                            {file && <span className="text-xs text-emerald-600 font-bold block mt-1">تمت إضافة الملف: {file.name}</span>}
                            
                            <div className="mt-2">
                                <Label className="text-gray-500 text-xs">أو يمكنك وضع رابط الفاتورة (درايف وغيرها) إذا كانت محفوظة مسبقاً</Label>
                                <Input value={fileUrl} onChange={e => setFileUrl(e.target.value)} placeholder="مثال: https://..." className="mt-1 bg-white" />
                            </div>
                        </div>
                        
                        <div className="md:col-span-2 pt-4 flex gap-3 border-t border-gray-100">
                            <Button type="submit" disabled={uploading} className="w-full py-4 text-lg">
                                {uploading ? 'جاري الرفع والحفظ...' : 'تسجيل الشراء وخصم الرصيد'}
                            </Button>
                            <Button type="button" variant="outline" onClick={() => { setIsAddingPurchase(false); setFormError(''); }} className="w-32">إلغاء</Button>
                        </div>
                    </form>
                </Card>
            )}

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
                <div className="p-6 border-b border-gray-100">
                    <h3 className="text-xl font-bold">كشف حساب العهدة (العمليات الأخيرة)</h3>
                </div>
                <Table>
                     <Thead>
                        <Tr>
                            <Th>الوقت والتاريخ</Th>
                            <Th>نوع العملية</Th>
                            <Th>البيان والتفاصيل</Th>
                            <Th className="whitespace-nowrap italic">وارد (+)</Th>
                            <Th className="whitespace-nowrap italic">منصرف (-)</Th>
                            <Th className="min-w-[150px] text-center font-bold text-brand-primary">صورة الفاتورة (المرفق)</Th>
                            {(profile?.role === 'owner' || profile?.role === 'accountant') && (
                                <Th className="text-center text-red-500 min-w-[50px]">X</Th>
                            )}
                        </Tr>
                    </Thead>
                    <Tbody>
                        {uniqueActivity.map((act: any, i) => (
                            <Tr key={act.id + (act.localId || i)} className={act.isPending ? "bg-brand-primary/[0.03] border-brand-primary/20" : ""}>
                                <Td>
                                    <div className="font-bold text-gray-900 flex items-center gap-2">
                                        {formatDate(act.date, 'time')}
                                        {act.isPending && <span className="inline-flex h-2 w-2 rounded-full bg-orange-500 animate-pulse" title="قيد المزامنة"></span>}
                                    </div>
                                    <div className="text-xs text-gray-500">
                                        {formatDate(act.date, 'date')}
                                    </div>
                                    {act.isPending && <div className="text-[10px] text-orange-600 font-bold mt-1 bg-orange-50 px-1 rounded inline-block">محفوظ محلياً (أوفلاين)</div>}
                                </Td>
                                <Td>
                                     {act.type === 'add' 
                                        ? <span className="bg-emerald-100 text-emerald-700 px-2 py-1 rounded text-xs font-bold">تغذية عهدة</span>
                                        : <span className="bg-rose-100 text-rose-700 px-2 py-1 rounded text-xs font-bold">مشتريات</span>
                                     }
                                </Td>
                                <Td>
                                    <div className="font-bold">{act.description}</div>
                                    <div className="text-gray-400 text-xs flex items-center gap-1">
                                        <Store className="w-3 h-3" /> {act.category}
                                        {act.recordedBy && <span className="mr-2 border-r pr-2 whitespace-nowrap">بواسطة: {act.recordedBy}</span>}
                                    </div>
                                </Td>
                                <Td className="font-black text-emerald-600">{act.type === 'add' ? formatCurrency(act.amount) : '-'}</Td>
                                <Td className="font-black text-rose-600">{act.type === 'deduct' ? formatCurrency(act.amount) : '-'}</Td>
                                <Td className="text-center">
                                    <div className="flex flex-col items-center gap-2 relative">
                                        {(() => {
                                            const itemTimeMS = act.localTimestamp || (act.date?.seconds ? act.date.seconds * 1000 : 0) || (act.date?.toDate?.().getTime()) || (act.date instanceof Date ? act.date.getTime() : 0) || Date.now();
                                            const isStuck = act.aiWarning === 'PENDING' && (Date.now() - itemTimeMS) > 300000;
                                            
                                            if (act.fileUrl) {
                                                const isImage = act.fileUrl.startsWith('data:image/') || act.fileUrl.match(/\.(jpeg|jpg|gif|png|webp)$/i);
                                                const isDataPdf = act.fileUrl.startsWith('data:application/pdf') || act.fileUrl.startsWith('data:application/msword') || act.fileUrl.startsWith('data:application/vnd');
                                                
                                                if (!isImage) {
                                                    return (
                                                         <div className="flex flex-col items-center gap-2 w-full py-1">
                                                             <a href={act.fileUrl} target="_blank" rel="noopener noreferrer" download={isDataPdf ? "مستند.pdf" : undefined}
                                                                className={`w-full text-brand-primary bg-brand-primary/10 border border-brand-primary/20 px-2 py-4 rounded-xl text-xs font-black flex flex-col items-center justify-center gap-2 shadow-sm transition-transform hover:bg-brand-primary/20`}>
                                                                 <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
                                                                 فتح المستند / الرابط
                                                             </a>
                                                         </div>
                                                    );
                                                }

                                                return (
                                                    <div className="flex flex-col items-center gap-2 w-full py-1">
                                                        <button type="button" onClick={() => setViewImage(act.fileUrl)} 
                                                           className={`group relative w-24 h-24 rounded-lg overflow-hidden border-4 shadow-lg transition-all ${isStuck ? 'border-amber-400' : 'border-brand-primary/10 hover:border-brand-primary'}`}>
                                                            <img src={act.fileUrl} alt="فاتورة" className="w-full h-full object-cover" />
                                                            <div className="absolute inset-0 bg-brand-primary/40 opacity-0 md:group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                                                <Eye className="w-8 h-8 text-white" />
                                                            </div>
                                                        </button>
                                                        
                                                        <button type="button" onClick={() => setViewImage(act.fileUrl)} 
                                                           className={`w-full text-white px-4 py-3 rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-md active:scale-95 transition-transform ${isStuck ? 'bg-amber-500 hover:bg-amber-600' : 'bg-brand-primary hover:bg-brand-primary/95'}`}>
                                                            <Eye className="w-5 h-5" /> 
                                                            {isStuck ? 'صورة محلية (لم ترفع)' : (act.aiWarning === 'PENDING' ? 'فتح (جاري الرفع...)' : 'فتح الفاتورة')}
                                                        </button>
                                                    </div>
                                                );
                                            }

                                            if (act.aiWarning === 'PENDING' || act.aiWarning === 'FAILED_UPLOAD' || act.aiWarning === 'جاري رفع المرفق...' || act.aiWarning === 'جاري الرفع...') {
                                                if (isStuck || act.aiWarning === 'FAILED_UPLOAD') {
                                                    return (
                                                        <div className="flex flex-col items-center gap-1 p-3 bg-red-50 rounded-xl border border-red-100 text-red-500 text-center">
                                                            <span className="text-xs font-black">فشل رفع المرفق</span>
                                                            <span className="text-[10px] opacity-80">{act.errorMsg || '(يجب إرفاق ملف آخر من التفاصيل لاحقاً)'}</span>
                                                            <button 
                                                                onClick={() => {
                                                                    if(act.id && !act.isPending) {
                                                                        updateDoc(doc(db, 'expenses', act.id), { aiWarning: '' }).catch(console.error);
                                                                    } else {
                                                                        setPendingActivities(prev => prev.filter(p => p.localId !== act.localId));
                                                                    }
                                                                }}
                                                                className="mt-1 bg-white border border-red-200 px-3 py-1 rounded text-[10px] font-bold text-red-600 shadow-sm active:scale-95"
                                                            >
                                                                مسح وإخفاء الخطأ
                                                            </button>
                                                        </div>
                                                    );
                                                }
                                                return (
                                                    <div className="flex flex-col items-center gap-2 p-4 bg-brand-primary/5 rounded-2xl border-2 border-dashed border-brand-primary/20 text-brand-primary">
                                                        <div className="w-8 h-8 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
                                                        <span className="text-[10px] font-black animate-pulse">جاري الرفع الآن...</span>
                                                    </div>
                                                );
                                            }

                                            if (act.isPurchase) {
                                                return <span className="text-gray-400 text-xs italic bg-gray-50 px-3 py-2 rounded-lg border border-gray-100">لا توجد صورة</span>;
                                            }

                                            return <span className="text-gray-200 text-[10px]">-</span>;
                                        })()}
                                    </div>
                                </Td>
                                {(profile?.role === 'owner' || profile?.role === 'accountant') && (
                                    <Td className="text-center align-middle">
                                        {!act.isPending && (
                                            <button 
                                                onClick={() => handleDeleteActivity(act)}
                                                className="text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 p-2 rounded-lg transition-colors border border-red-200"
                                                title="حذف العملية واسترجاع المبلغ"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
                                            </button>
                                        )}
                                    </Td>
                                )}
                            </Tr>
                        ))}
                        {allActivity.length === 0 && (
                            <Tr><Td colSpan={7} className="text-center text-gray-400 font-bold">لا توجد حركات مسجلة على عهدتك حتى الآن.</Td></Tr>
                        )}
                    </Tbody>
                </Table>
            </div>

            {viewImage && (
                <div className="fixed inset-0 z-50 flex justify-center items-center p-4 sm:p-8" 
                     onClick={() => setViewImage(null)}>
                    <div className="absolute inset-0 bg-black/80 backdrop-blur-sm"></div>
                    <div className="relative z-10 w-full h-full flex flex-col items-center justify-center pointer-events-none">
                        <img 
                            src={viewImage} 
                            alt="مرفق الفاتورة" 
                            className="max-w-full max-h-full object-contain rounded-xl shadow-2xl ring-4 ring-white/20 pointer-events-auto" 
                            onClick={(e) => e.stopPropagation()} 
                        />
                        <button 
                            className="absolute top-4 right-4 bg-white/20 hover:bg-white text-white hover:text-black rounded-full p-2 backdrop-blur-md transition-colors pointer-events-auto"
                            onClick={() => setViewImage(null)}
                        >
                            <X className="w-6 h-6" />
                        </button>
                    </div>
                </div>
            )}

        </div>
    );
}

// ------------------------------------------------------------------------------------------------
// 3. Vendors Manager (Owner/Admin)
// ------------------------------------------------------------------------------------------------
function VendorsManager({ activePlant }: { activePlant: any }) {
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [isAdding, setIsAdding] = useState(false);
    const [name, setName] = useState('');
    const [type, setType] = useState('قطع غيار');
    const [selectedVendor, setSelectedVendor] = useState<Vendor | null>(null);
    const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
    const [editName, setEditName] = useState('');
    const [editType, setEditType] = useState('قطع غيار');
    const { profile } = useAuth();
    
    useEffect(() => {
        const unsub = onSnapshot(collection(db, 'vendors'), snap => {
            setVendors(snap.docs.map(d => ({ id: d.id, ...d.data() } as Vendor)));
        });
        return () => unsub();
    }, []);

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        await addDoc(collection(db, 'vendors'), { name, type, balance: 0, createdAt: serverTimestamp() });
        setName(''); setType('قطع غيار'); setIsAdding(false);
    };

    const handleEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingVendor) return;
        await setDoc(doc(db, 'vendors', editingVendor.id), { 
            name: editName, 
            type: editType 
        }, { merge: true });
        setEditingVendor(null);
    };

    if (selectedVendor) {
        return <VendorLedger vendor={selectedVendor} onBack={() => setSelectedVendor(null)} activePlant={activePlant} profile={profile} />;
    }

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex justify-between items-center bg-white p-6 rounded-xl border border-gray-100 shadow-sm">
                <div>
                    <h2 className="text-xl font-bold">الموردين (المشتريات الآجلة)</h2>
                    <p className="text-gray-500 text-sm">موردو قطع الغيار، الزيوت، ومقدمي الخدمات الآجلة للكسارات.</p>
                </div>
                <Button onClick={() => setIsAdding(!isAdding)} className="gap-2"><Plus className="w-5 h-5"/> إضافة مورد جديد</Button>
            </div>

            {isAdding && (
                 <Card className="p-6 border-brand-primary border-2 animate-in slide-in-from-top-4 duration-300">
                    <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div className="space-y-2">
                            <Label>اسم المورد / الشركة</Label>
                            <Input required value={name} onChange={e => setName(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label>التصنيف</Label>
                            <select className="w-full h-11 px-3 border-2 border-gray-200 rounded-lg font-bold" value={type} onChange={e => setType(e.target.value)}>
                                <option value="قطع غيار">قطع غيار ومعدات</option>
                                <option value="زيوت ومحروقات">زيوت ومحروقات</option>
                                <option value="ورش صيانة">ورش صيانة وحدادة</option>
                            </select>
                        </div>
                        <Button type="submit" className="w-full py-3 h-11">حفظ المورد</Button>
                    </form>
                </Card>
            )}

            {editingVendor && (
                 <Card className="p-6 border-amber-500 border-2 animate-in slide-in-from-top-4 duration-300">
                    <form onSubmit={handleEdit} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                        <div className="space-y-2 md:col-span-1">
                            <Label>تعديل اسم المورد</Label>
                            <Input required value={editName} onChange={e => setEditName(e.target.value)} />
                        </div>
                        <div className="space-y-2 md:col-span-1">
                            <Label>تعديل التصنيف</Label>
                            <select className="w-full h-11 px-3 border-2 border-gray-200 rounded-lg font-bold" value={editType} onChange={e => setEditType(e.target.value)}>
                                <option value="قطع غيار">قطع غيار ومعدات</option>
                                <option value="زيوت ومحروقات">زيوت ومحروقات</option>
                                <option value="ورش صيانة">ورش صيانة وحدادة</option>
                            </select>
                        </div>
                        <Button type="submit" className="w-full py-3 h-11 bg-amber-500 hover:bg-amber-600 md:col-span-1">تحديث بيانات المورد</Button>
                        <Button type="button" onClick={() => setEditingVendor(null)} variant="outline" className="w-full py-3 h-11 md:col-span-1">إلغاء</Button>
                    </form>
                </Card>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {vendors.map(v => (
                    <Card key={v.id} className="p-6 space-y-4 hover:shadow-md transition-shadow border border-gray-100">
                        <div className="flex justify-between items-start border-b border-gray-100 pb-4">
                            <div>
                                <h3 className="font-bold text-lg text-gray-800">{v.name}</h3>
                                <span className="bg-blue-50 text-blue-600 border border-blue-100 text-xs px-2 py-1 rounded-md font-bold mt-1 inline-block">{v.type}</span>
                            </div>
                            <div className="flex items-center gap-1">
                                {(profile?.role === 'owner' || profile?.role === 'accountant') && (
                                    <button 
                                        onClick={() => {
                                            setEditingVendor(v);
                                            setEditName(v.name);
                                            setEditType(v.type);
                                        }}
                                        className="text-amber-500 text-sm hover:underline p-1 hover:bg-amber-50 rounded"
                                    >
                                        تعديل
                                    </button>
                                )}
                                <button 
                                    onClick={() => {
                                        if (window.confirm(`هل أنت متأكد من رغبتك في حذف المورد: ${v.name}؟`)) {
                                            deleteDoc(doc(db, 'vendors', v.id))
                                                .then(() => alert("تم حذف المورد بنجاح"))
                                                .catch((err) => alert("خطأ في الحذف: " + err.message));
                                        }
                                    }} 
                                    className="text-red-400 text-sm hover:underline p-1 hover:bg-red-50 rounded"
                                >
                                    <X className="w-4 h-4"/>
                                </button>
                            </div>
                        </div>
                        <div>
                            <div className="text-sm font-bold text-gray-500">الرصيد المستحق (للمورد)</div>
                            <div className={cn("text-3xl font-black mt-1", v.balance > 0 ? "text-rose-600" : "text-emerald-600")}>{formatCurrency(v.balance)}</div>
                        </div>
                        <Button onClick={() => setSelectedVendor(v)} variant="outline" className="w-full text-brand-primary border-brand-primary/20 hover:bg-brand-primary/5">
                            إدارة كشف الحساب
                        </Button>
                    </Card>
                ))}
            </div>
            
            {vendors.length === 0 && !isAdding && (
                 <div className="text-center p-12 bg-white rounded-xl border border-gray-100 shadow-sm text-gray-500">
                     لا يوجد موردين مسجلين بعد. ابدأ بإضافة مورد.
                 </div>
            )}
        </div>
    );
}

function VendorLedger({ vendor, onBack, activePlant, profile }: any) {
    const [transactions, setTransactions] = useState<any[]>([]);
    const [isAddingTrans, setIsAddingTrans] = useState(false);
    const [type, setType] = useState('purchase'); // purchase, payment, discount
    const [amount, setAmount] = useState('');
    const [desc, setDesc] = useState('');
    const [paymentSource, setPaymentSource] = useState('cash_plant'); // cash_plant, bank_plant, management
    const [paidImmediately, setPaidImmediately] = useState(false);
    const [immediatePaymentAmount, setImmediatePaymentAmount] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    useEffect(() => {
        const q = query(collection(db, 'vendor_transactions'), where('vendorId', '==', vendor.id));
        const unsub = onSnapshot(q, snap => {
            const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            // Client-side sort to avoid requiring composite index
            data.sort((a: any, b: any) => {
                const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date || 0);
                const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date || 0);
                return dateB.getTime() - dateA.getTime();
            });
            setTransactions(data);
        }, (err) => {
            console.error("Vendor transactions snapshot error:", err);
            alert("خطأ في جلب الحركات: " + err.message);
        });
        return () => unsub();
    }, [vendor.id]);

    const handleSaveTransaction = async (e: React.FormEvent) => {
        e.preventDefault();
        const amt = parseFloat(amount);
        if (!amt || amt <= 0 || isSubmitting) return;

        setIsSubmitting(true);
        try {
            let description = desc;
            let balanceModifier = 0;
            
            let newTransRef: any = null;

            if (type === 'purchase') {
                balanceModifier = amt; // Increase debt
                if (!description) description = 'مشتريات آجلة';
            } else if (type === 'payment') {
                balanceModifier = -amt; // Decrease debt
                if (!description) {
                    if (paymentSource === 'cash_plant') description = 'سداد دفعة نقدية من الصندوق';
                    else if (paymentSource === 'bank_plant') description = 'سداد حوالة بنكية من حساب الكسارة';
                    else description = 'سداد دفعة من الإدارة';
                }
            } else if (type === 'discount') {
                balanceModifier = -amt; // Decrease debt
                if (!description) description = 'خصم مكتسب من المورد';
            }

            // 1. Record primary vendor transaction
            newTransRef = await addDoc(collection(db, 'vendor_transactions'), {
                vendorId: vendor.id,
                date: new Date(),
                amount: amt,
                type,
                paymentSource: type === 'payment' ? paymentSource : null,
                description,
                recordedBy: profile?.name || profile?.email || 'Accounting',
                createdAt: serverTimestamp()
            });

            // 2. If it's a payment from the plant, record it as an expense
            if (type === 'payment' && (paymentSource === 'cash_plant' || paymentSource === 'bank_plant')) {
                const expenseDocId = 'exp_vendor_' + newTransRef.id;
                const categoryStr = paymentSource === 'bank_plant' ? 'سداد مورد (حوالة بنكية)' : 'سداد مورد (نقدي)';
                await setDoc(doc(db, 'expenses', expenseDocId), {
                date: new Date(),
                amount: amt,
                category: categoryStr,
                description: `سداد للمورد (${vendor.name}) - ${description}`,
                recordedBy: profile?.name || profile?.email || 'Accounting',
                createdAt: serverTimestamp(),
                vendorTransId: newTransRef.id,
                plantId: activePlant?.id === 'total' ? 'global' : (activePlant?.id || 'main')
                });
            }

            // 3. Handle immediate payment (if type === 'purchase' and paidImmediately === true)
            if (type === 'purchase' && paidImmediately) {
                const immAmountNum = parseFloat(immediatePaymentAmount) || amt; // default to full amount if not specified
                if (immAmountNum > 0) {
                    let immDesc = '';
                    if (paymentSource === 'cash_plant') immDesc = 'سداد فوري للمشتريات (نقداً)';
                    else if (paymentSource === 'bank_plant') immDesc = 'سداد فوري للمشتريات (حوالة)';
                    else immDesc = 'سداد فوري للمشتريات (إدارة)';

                    const immTransRef = await addDoc(collection(db, 'vendor_transactions'), {
                        vendorId: vendor.id,
                        date: new Date(),
                        amount: immAmountNum,
                        type: 'payment',
                        paymentSource: paymentSource,
                        description: immDesc + (desc ? ` - ${desc}` : ''),
                        recordedBy: profile?.name || profile?.email || 'Accounting',
                        createdAt: serverTimestamp()
                    });

                    // Record expense for immediate payment if from plant
                    if (paymentSource === 'cash_plant' || paymentSource === 'bank_plant') {
                        const expenseDocId = 'exp_vendor_' + immTransRef.id;
                        const categoryStr = paymentSource === 'bank_plant' ? 'سداد مورد (حوالة بنكية)' : 'سداد مورد (نقدي)';
                        await setDoc(doc(db, 'expenses', expenseDocId), {
                            date: new Date(),
                            amount: immAmountNum,
                            category: categoryStr,
                            description: `سداد فوري للمورد (${vendor.name}) - ${description || 'تم السداد فور الشراء'}`,
                            recordedBy: profile?.name || profile?.email || 'Accounting',
                            createdAt: serverTimestamp(),
                            vendorTransId: immTransRef.id,
                            plantId: activePlant?.id === 'total' ? 'global' : (activePlant?.id || 'main')
                        });
                    }

                    // Also deduct from balanceModifier
                    balanceModifier -= immAmountNum;
                }
            }

            // 4. Update vendor balance
            await setDoc(doc(db, 'vendors', vendor.id), {
                balance: increment(balanceModifier)
            }, { merge: true });

            setIsAddingTrans(false);
            setAmount('');
            setDesc('');
            setPaidImmediately(false);
            setImmediatePaymentAmount('');
        } catch (err: any) {
            console.error('Error saving transaction:', err);
            alert('خطأ في حفظ العملية: ' + err.message);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDeleteTransaction = async (trans: any) => {
        if (!confirm('هل تأكيد حذف هذه الحركة؟ سيتم استرجاع الرصيد.')) return;
        
        try {
            let balanceModifier = 0;
            if (trans.type === 'purchase') balanceModifier = -trans.amount;
            else if (trans.type === 'payment' || trans.type === 'discount') balanceModifier = trans.amount;

            await deleteDoc(doc(db, 'vendor_transactions', trans.id));
            
            if (trans.type === 'payment' && (trans.paymentSource === 'cash_plant' || trans.paymentSource === 'bank_plant' || !trans.paymentSource)) {
                await deleteDoc(doc(db, 'expenses', 'exp_vendor_' + trans.id));
            }

            await setDoc(doc(db, 'vendors', vendor.id), {
                balance: increment(balanceModifier)
            }, { merge: true });
        } catch (err: any) {
            console.error('Error deleting transaction:', err);
            alert('خطأ في حذف العملية: ' + err.message);
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300 relative z-10 p-2">
            <div className="flex justify-between items-center bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                <div className="flex items-center gap-4">
                    <button onClick={onBack} className="p-2 hover:bg-gray-100 rounded-full transition-colors"><ArrowRight className="w-6 h-6"/></button>
                    <div>
                        <h2 className="text-xl font-bold flex items-center gap-2">
                            كشف حساب المورد: {vendor.name}
                        </h2>
                        <p className="text-gray-500 font-bold text-sm">التصنيف: {vendor.type}</p>
                    </div>
                </div>
                <div className="text-left">
                    <div className="text-sm font-bold text-gray-400">الرصيد المستحق الدفع</div>
                    <div className={cn("text-3xl font-black", vendor.balance > 0 ? "text-rose-600" : "text-emerald-600")}>
                        {formatCurrency(vendor.balance)}
                    </div>
                </div>
            </div>

            <Card className="p-4 border border-gray-100">
                <div className="flex gap-4">
                    <Button onClick={() => { setIsAddingTrans(true); setType('purchase'); }} className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold h-12">
                        تسجيل مشتريات (زيادة المديونية)
                    </Button>
                    <Button onClick={() => { setIsAddingTrans(true); setType('payment'); }} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-12">
                        تسكير/سداد مبلغ (من الصندوق)
                    </Button>
                    <Button onClick={() => { setIsAddingTrans(true); setType('discount'); }} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold h-12">
                        تسجيل خصم مكتسب (آلي)
                    </Button>
                </div>

                {isAddingTrans && (
                    <form onSubmit={handleSaveTransaction} className="mt-4 p-4 bg-gray-50 rounded-xl border border-gray-100 grid grid-cols-1 md:grid-cols-4 gap-4 items-end animate-in slide-in-from-top-2">
                        <div className="space-y-2">
                            <Label>المبلغ</Label>
                            <Input type="number" min="0.01" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} />
                        </div>
                        {type === 'payment' && (
                            <div className="space-y-2">
                                <Label>طريقة ومصدر السداد</Label>
                                <select className="w-full h-11 px-3 border-2 border-gray-200 rounded-lg font-bold" value={paymentSource} onChange={e => setPaymentSource(e.target.value)}>
                                    <option value="cash_plant">نقداً (من صندوق الكسارة)</option>
                                    <option value="bank_plant">حوالة بنكية (من حساب الكسارة)</option>
                                    <option value="management">سداد خارجي (من الإدارة)</option>
                                </select>
                            </div>
                        )}
                        <div className={cn("space-y-2", type === 'payment' ? "md:col-span-1" : "md:col-span-2")}>
                            <Label>التفاصيل والملاحظات</Label>
                            <Input value={desc} onChange={e => setDesc(e.target.value)} placeholder="مثال: فاتورة رقم 123..." />
                        </div>
                        {type === 'purchase' && (
                            <div className="md:col-span-4 space-y-4 pt-2 border-t mt-2">
                                <label className="flex items-center gap-3 select-none cursor-pointer w-max">
                                    <input type="checkbox" className="w-5 h-5 rounded text-rose-600 focus:ring-rose-600" checked={paidImmediately} onChange={e => setPaidImmediately(e.target.checked)} />
                                    <span className="font-bold text-gray-700">تسجيل سداد فوري لهذه المشتريات</span>
                                </label>

                                {paidImmediately && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in slide-in-from-top-2">
                                        <div className="space-y-2">
                                            <Label>مبلغ السداد المستقطع (الافتراضي هو المبلغ كامل)</Label>
                                            <Input type="number" min="0.01" step="0.01" required placeholder={amount} value={immediatePaymentAmount} onChange={e => setImmediatePaymentAmount(e.target.value)} />
                                        </div>
                                        <div className="space-y-2">
                                            <Label>مصدر السداد الفوري</Label>
                                            <select className="w-full h-11 px-3 border-2 border-gray-200 rounded-lg font-bold bg-white" value={paymentSource} onChange={e => setPaymentSource(e.target.value)}>
                                                <option value="cash_plant">نقداً (من صندوق الكسارة)</option>
                                                <option value="bank_plant">حوالة بنكية (من حساب الكسارة)</option>
                                                <option value="management">سداد خارجي (من الإدارة)</option>
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                        <div className="flex gap-2 md:col-span-4 mt-2">
                            <Button type="button" onClick={() => setIsAddingTrans(false)} variant="outline" className="flex-1 h-11">إلغاء</Button>
                            <Button type="submit" className="flex-1 h-11">حفظ الحركة</Button>
                        </div>
                    </form>
                )}
            </Card>

            <Card className="overflow-hidden border border-gray-100 shadow-sm">
                <Table>
                    <Thead>
                        <Tr className="bg-gray-50">
                            <Th>التاريخ</Th>
                            <Th>النوع</Th>
                            <Th>البيان / الملاحظات</Th>
                            <Th>المبلغ</Th>
                            <Th>المستخدم</Th>
                            <Th></Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {transactions.map((t: any) => (
                            <Tr key={t.id}>
                                <Td className="text-sm font-bold">{formatDate(t.date, 'date')}</Td>
                                <Td>
                                    <span className={cn("px-2 py-1 rounded text-xs font-bold",
                                        t.type === 'purchase' ? "bg-rose-100 text-rose-700" :
                                        t.type === 'payment' ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"
                                    )}>
                                        {t.type === 'purchase' ? 'مشتريات آجلة' : 
                                         t.type === 'payment' ? (t.paymentSource === 'cash_plant' ? 'سداد (نقدي/صندوق)' : t.paymentSource === 'bank_plant' ? 'سداد (حوالة بنكية)' : t.paymentSource === 'management' ? 'سداد (من الإدارة)' : 'سداد دفعة') : 'خصم مكتسب'}
                                    </span>
                                </Td>
                                <Td className="text-sm font-bold text-gray-700">{t.description}</Td>
                                <Td className={cn("font-black", 
                                    t.type === 'purchase' ? "text-rose-600" : "text-emerald-600"
                                )}>
                                    {formatCurrency(t.amount)}
                                </Td>
                                <Td className="text-xs text-gray-500 font-bold">{t.recordedBy}</Td>
                                <Td>
                                    <button onClick={() => handleDeleteTransaction(t)} className="text-red-400 hover:text-red-600 p-1 rounded-md hover:bg-red-50">
                                        <X className="w-4 h-4"/>
                                    </button>
                                </Td>
                            </Tr>
                        ))}
                        {transactions.length === 0 && (
                            <Tr><Td colSpan={6} className="text-center py-8 text-gray-500">لا توجد حركات مسجلة</Td></Tr>
                        )}
                    </Tbody>
                </Table>
            </Card>
        </div>
    );
}
