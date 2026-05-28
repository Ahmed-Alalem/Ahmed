import React, { useState, useEffect, useMemo } from 'react';
import { Card, Button, Input, Label, cn, Table, Thead, Tbody, Tr, Th, Td } from '../components/UI';
import { usePlants } from '../components/PlantProvider';
import { useAuth } from '../components/AuthProvider';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatCurrency } from '../lib/utils';
import { Calculator, FileText, BarChart3, Plus, Trash2, ArrowRight } from 'lucide-react';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  plantId: string;
}

export interface JournalEntryRow {
  accountId: string;
  debit: number;
  credit: number;
}

export interface JournalEntry {
  id: string;
  date: any;
  description: string;
  entries: JournalEntryRow[];
  totalAmount: number;
  plantId: string;
  createdBy: string;
}

export default function AccountingModule() {
  const { activePlant } = usePlants();
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState<'dashboard'|'accounts'|'journals'|'reports'>('dashboard');

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const balances = useMemo(() => {
    const accMap: Record<string, { debit: number, credit: number, name: string, type: AccountType, code: string }> = {};
    
    accounts.forEach(a => {
        accMap[a.id] = { debit: 0, credit: 0, name: a.name, type: a.type, code: a.code };
    });

    journals.forEach(j => {
        j.entries.forEach(e => {
            if (accMap[e.accountId]) {
                accMap[e.accountId].debit += e.debit;
                accMap[e.accountId].credit += e.credit;
            }
        });
    });

    return Object.values(accMap).map(acc => {
        let balance = 0;
        if (acc.type === 'asset' || acc.type === 'expense') {
            balance = acc.debit - acc.credit;
        } else {
            balance = acc.credit - acc.debit;
        }
        return {
            ...acc,
            netBalance: balance
        };
    });
  }, [accounts, journals]);

  if (loading) return <div className="p-8 text-center">جاري تحميل النظام المحاسبي...</div>;

  return (
    <div className="space-y-6">
      <div className="flex gap-2 bg-white p-2 rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
        <TabButton active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={BarChart3}>ملخص مالي</TabButton>
        <TabButton active={activeTab === 'accounts'} onClick={() => setActiveTab('accounts')} icon={FileText}>دليل الحسابات</TabButton>
        <TabButton active={activeTab === 'journals'} onClick={() => setActiveTab('journals')} icon={Calculator}>قيود اليومية</TabButton>
        <TabButton active={activeTab === 'reports'} onClick={() => setActiveTab('reports')} icon={FileText}>التقارير المحاسبية</TabButton>
      </div>

      {activeTab === 'dashboard' && <AccountingDashboard accounts={accounts} journals={journals} balances={balances} />}
      {activeTab === 'accounts' && <ChartOfAccounts accounts={accounts} plantId={activePlant?.id || ''} />}
      {activeTab === 'journals' && <JournalsManager accounts={accounts} journals={journals} plantId={activePlant?.id || ''} email={profile?.email || ''} />}
      {activeTab === 'reports' && <AccountingReports accounts={accounts} journals={journals} />}
      
    </div>
  );
}

function TabButton({ active, onClick, children, icon: Icon }: any) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 px-6 py-3 rounded-lg font-bold transition-all whitespace-nowrap",
        active ? "bg-brand-primary text-white shadow-md shadow-brand-primary/20" : "text-gray-500 hover:bg-gray-50"
      )}>
      <Icon className="w-5 h-5" />
      {children}
    </button>
  );
}

// ----------------------------------------------------
// Dashboard
// ----------------------------------------------------
function AccountingDashboard({ accounts, journals, balances }: { accounts: Account[], journals: JournalEntry[], balances: any[] }) {
    const totalAssets = balances.filter(b => b.type === 'asset').reduce((a,b) => a + b.netBalance, 0);
    const totalLiab = balances.filter(b => b.type === 'liability').reduce((a,b) => a + b.netBalance, 0);
    const totalRev = balances.filter(b => b.type === 'revenue').reduce((a,b) => a + b.netBalance, 0);
    const totalExp = balances.filter(b => b.type === 'expense').reduce((a,b) => a + b.netBalance, 0);

    return (
        <Card className="p-8 space-y-6">
            <h2 className="text-2xl font-bold text-center">لوحة القيادة المحاسبية</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-6">
                <div className="bg-blue-50 p-6 rounded-xl border border-blue-100 text-center">
                    <div className="text-blue-500 font-bold mb-2">إجمالي الحسابات</div>
                    <div className="text-3xl font-black">{accounts.length}</div>
                </div>
                <div className="bg-emerald-50 p-6 rounded-xl border border-emerald-100 text-center">
                    <div className="text-emerald-500 font-bold mb-2">عدد القيود المرحلة</div>
                    <div className="text-3xl font-black">{journals.length}</div>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
                <div className="bg-purple-50 p-6 rounded-xl border border-purple-100">
                    <div className="text-purple-500 font-bold mb-2">إجمالي الأصول</div>
                    <div className="text-2xl font-black">{formatCurrency(totalAssets)}</div>
                </div>
                <div className="bg-amber-50 p-6 rounded-xl border border-amber-100">
                    <div className="text-amber-500 font-bold mb-2">إجمالي الخصوم</div>
                    <div className="text-2xl font-black">{formatCurrency(totalLiab)}</div>
                </div>
                <div className="bg-teal-50 p-6 rounded-xl border border-teal-100">
                    <div className="text-teal-500 font-bold mb-2">إجمالي الإيرادات</div>
                    <div className="text-2xl font-black">{formatCurrency(totalRev)}</div>
                </div>
                <div className="bg-rose-50 p-6 rounded-xl border border-rose-100">
                    <div className="text-rose-500 font-bold mb-2">إجمالي المصروفات</div>
                    <div className="text-2xl font-black">{formatCurrency(totalExp)}</div>
                </div>
            </div>
            
            {accounts.length === 0 && (
                <div className="mt-8 bg-amber-50 text-amber-800 p-6 rounded-xl border border-amber-200 text-center">
                    تبدو منصة المحاسبة فارغة! انتقل إلى "دليل الحسابات" لإضافة حساباتك أو تأسيس الدليل المجاني.
                </div>
            )}
        </Card>
    );
}


// ----------------------------------------------------
// Chart of Accounts
// ----------------------------------------------------
function ChartOfAccounts({ accounts, plantId }: { accounts: Account[], plantId: string }) {
    const [isAdding, setIsAdding] = useState(false);
    const [form, setForm] = useState({ code: '', name: '', type: 'asset' as AccountType });

    const handleSeed = async () => {
        if (!plantId) return;
        const defaults: Partial<Account>[] = [
            { code: '1100', name: 'الصندوق', type: 'asset' },
            { code: '1200', name: 'العملاء (الذمم)', type: 'asset' },
            { code: '2100', name: 'الموردين', type: 'liability' },
            { code: '3100', name: 'رأس المال', type: 'equity' },
            { code: '4100', name: 'إيرادات المبيعات', type: 'revenue' },
            { code: '5100', name: 'مصروفات تشغيلية', type: 'expense' },
        ];
        for(const acc of defaults) {
            await addDoc(collection(db, 'acc_accounts'), { ...acc, plantId });
        }
    };

    const handleSave = async (e: any) => {
        e.preventDefault();
        await addDoc(collection(db, 'acc_accounts'), { ...form, plantId });
        setIsAdding(false);
        setForm({ code: '', name: '', type: 'asset' });
    };

    const typeAr = {
        'asset': 'أصول (Assets)',
        'liability': 'خصوم (Liabilities)',
        'equity': 'حقوق ملكية (Equity)',
        'revenue': 'إيرادات (Revenue)',
        'expense': 'مصروفات (Expenses)',
    };

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center bg-white p-6 rounded-xl border border-gray-100 shadow-sm">
                <div>
                    <h2 className="text-xl font-bold">دليل الحسابات (Chart of Accounts)</h2>
                    <p className="text-gray-500 text-sm">إدارة كافة حساباتك المحاسبية الرئيسية والفرعية.</p>
                </div>
                <div className="flex gap-3">
                    {accounts.length === 0 && (
                        <Button onClick={handleSeed} variant="outline" className="text-brand-primary border-brand-primary">إنشاء دليل أساسي تلقائي</Button>
                    )}
                    <Button onClick={() => setIsAdding(true)} className="gap-2"><Plus className="w-5 h-5"/> حساب جديد</Button>
                </div>
            </div>

            {isAdding && (
                <Card className="p-6 border-brand-primary border-2">
                    <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                        <div className="space-y-2">
                            <Label>رمز الحساب</Label>
                            <Input required value={form.code} onChange={e => setForm({...form, code: e.target.value})} placeholder="مثال: 1101" />
                        </div>
                        <div className="space-y-2">
                            <Label>اسم الحساب</Label>
                            <Input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} placeholder="اسم طبيعي للحساب" />
                        </div>
                        <div className="space-y-2">
                            <Label>النوع الجوهري</Label>
                            <select required className="w-full h-11 px-3 border-2 border-gray-200 rounded-lg" value={form.type} onChange={e => setForm({...form, type: e.target.value as AccountType})}>
                                <option value="asset">أصول (Assets)</option>
                                <option value="liability">خصوم (Liabilities)</option>
                                <option value="equity">حقوق ملكية (Equity)</option>
                                <option value="revenue">إيرادات (Revenue)</option>
                                <option value="expense">مصروفات (Expenses)</option>
                            </select>
                        </div>
                        <div className="flex gap-2">
                            <Button type="submit" className="w-full">حفظ</Button>
                            <Button type="button" variant="outline" onClick={() => setIsAdding(false)}>إلغاء</Button>
                        </div>
                    </form>
                </Card>
            )}

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <Table>
                <Thead>
                    <Tr>
                        <Th>رمز الحساب</Th>
                        <Th>الاسم</Th>
                        <Th>النوع / الطبيعة</Th>
                        <Th className="text-left">إجراء</Th>
                    </Tr>
                </Thead>
                <Tbody>
                    {accounts.map(acc => (
                        <Tr key={acc.id}>
                            <Td className="font-mono font-bold text-brand-primary">{acc.code}</Td>
                            <Td className="font-bold">{acc.name}</Td>
                            <Td><span className="text-xs bg-gray-100 px-3 py-1 tracking-wider uppercase font-bold rounded-full">{typeAr[acc.type]}</span></Td>
                            <Td className="text-left">
                                <button onClick={() => deleteDoc(doc(db, 'acc_accounts', acc.id))} className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition-colors">
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </Td>
                        </Tr>
                    ))}
                </Tbody>
            </Table>
            </div>

        </div>
    );
}

// ----------------------------------------------------
// Journals Manager
// ----------------------------------------------------
function JournalsManager({ accounts, journals, plantId, email }: { accounts: Account[], journals: JournalEntry[], plantId: string, email: string }) {
    const [isAdding, setIsAdding] = useState(false);
    const [date, setDate] = useState('');
    const [desc, setDesc] = useState('');
    const [entries, setEntries] = useState<JournalEntryRow[]>([
        { accountId: '', debit: 0, credit: 0 },
        { accountId: '', debit: 0, credit: 0 },
    ]);

    const totalDebit = entries.reduce((a,b) => a + (Number(b.debit)||0), 0);
    const totalCredit = entries.reduce((a,b) => a + (Number(b.credit)||0), 0);
    const isBalanced = totalDebit === totalCredit && totalDebit > 0;

    const handleSave = async () => {
        if (!isBalanced) return alert('خطأ: القيد غير متزن (المدين لا يساوي الدائن)');
        if (!date || !desc) return alert('البيانات ناقصة');
        
        await addDoc(collection(db, 'acc_journals'), {
            date: new Date(date),
            description: desc,
            entries: entries.filter(e => e.accountId),
            totalAmount: totalDebit,
            plantId,
            createdBy: email,
            createdAt: serverTimestamp()
        });

        setIsAdding(false);
        setEntries([{ accountId: '', debit: 0, credit: 0 }, { accountId: '', debit: 0, credit: 0 }]);
        setDesc('');
    };

    return (
         <div className="space-y-6">
            <div className="flex justify-between items-center bg-white p-6 rounded-xl border border-gray-100 shadow-sm">
                <div>
                    <h2 className="text-xl font-bold">قيود اليومية المزدوجة (Journal Entries)</h2>
                    <p className="text-gray-500 text-sm">تسجيل القيود المحاسبية اليدوية للتسويات، سداد الموردين، أو العمليات الرأسمالية.</p>
                </div>
                <Button onClick={() => setIsAdding(!isAdding)} className="gap-2"><Plus className="w-5 h-5"/> قيد جديد</Button>
            </div>

            {isAdding && (
                <Card className="p-6 border-brand-primary border-2 bg-blue-50/10 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label>التاريخ</Label>
                            <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label>البيان (وصف القيد)</Label>
                            <Input value={desc} onChange={e => setDesc(e.target.value)} placeholder="مثال: إيداع رأس المال النقدي" />
                        </div>
                    </div>

                    <div className="bg-white p-4 rounded-xl border border-gray-200">
                        <Table>
                            <Thead>
                                <Tr>
                                    <Th className="w-1/2">الحساب المحاسبي</Th>
                                    <Th className="w-1/4">مدين (Debit)</Th>
                                    <Th className="w-1/4">دائن (Credit)</Th>
                                </Tr>
                            </Thead>
                            <Tbody>
                                {entries.map((ent, i) => (
                                    <Tr key={i}>
                                        <Td>
                                            <select className="w-full h-10 px-2 border border-gray-200 rounded text-sm" value={ent.accountId} onChange={e => {
                                                const n = [...entries]; n[i].accountId = e.target.value; setEntries(n);
                                            }}>
                                                <option value="">-- اختر الحساب --</option>
                                                {accounts.map(a => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
                                            </select>
                                        </Td>
                                        <Td>
                                            <Input type="number" min="0" value={ent.debit || ''} onChange={e => {
                                                const n = [...entries]; n[i].debit = parseFloat(e.target.value)||0; setEntries(n);
                                            }} />
                                        </Td>
                                        <Td>
                                            <Input type="number" min="0" value={ent.credit || ''} onChange={e => {
                                                const n = [...entries]; n[i].credit = parseFloat(e.target.value)||0; setEntries(n);
                                            }} />
                                        </Td>
                                    </Tr>
                                ))}
                            </Tbody>
                            <tfoot className="bg-gray-50 font-bold border-t border-slate-200">
                                <Tr>
                                    <Td>الإجمالي</Td>
                                    <Td className={cn(totalDebit !== totalCredit ? "text-red-500" : "text-emerald-500")}>{formatCurrency(totalDebit)}</Td>
                                    <Td className={cn(totalDebit !== totalCredit ? "text-red-500" : "text-emerald-500")}>{formatCurrency(totalCredit)}</Td>
                                </Tr>
                            </tfoot>
                        </Table>
                        
                        <div className="mt-4 flex justify-between items-center">
                            <Button variant="outline" onClick={() => setEntries([...entries, { accountId:'', debit:0, credit:0 }])}>+ سطر إضافي</Button>
                            
                            <div className="flex gap-2 items-center">
                                {!isBalanced && <span className="text-red-500 font-bold text-sm">القيد غير متزن بمقدار {Math.abs(totalDebit - totalCredit)}</span>}
                                <Button onClick={handleSave} disabled={!isBalanced}>ترحيل القيد</Button>
                            </div>
                        </div>
                    </div>
                </Card>
            )}

            <div className="space-y-4">
                {journals.map(j => (
                    <Card key={j.id} className="p-0 overflow-hidden">
                        <div className="bg-gray-50 flex justify-between items-center p-4 border-b">
                            <div>
                                <div className="font-bold text-lg md:text-xl">{j.description}</div>
                                <div className="text-sm text-gray-500">{new Date(j.date?.seconds * 1000).toLocaleDateString('en-GB')} | المُدخل: {j.createdBy}</div>
                            </div>
                            <div className="text-xl font-black text-brand-primary">{formatCurrency(j.totalAmount)}</div>
                        </div>
                        <div className="p-4">
                            <Table>
                                <Thead>
                                    <Tr>
                                        <Th>اسم الحساب</Th>
                                        <Th>المدين</Th>
                                        <Th>الدائن</Th>
                                    </Tr>
                                </Thead>
                                <Tbody>
                                    {j.entries.map((e, idx) => {
                                        const acc = accounts.find(a => a.id === e.accountId);
                                        return (
                                            <Tr key={idx}>
                                                <Td className="font-bold">{acc?.code} - {acc?.name}</Td>
                                                <Td className="text-emerald-600 font-bold">{e.debit > 0 ? formatCurrency(e.debit) : '-'}</Td>
                                                <Td className="text-rose-600 font-bold">{e.credit > 0 ? formatCurrency(e.credit) : '-'}</Td>
                                            </Tr>
                                        )
                                    })}
                                </Tbody>
                            </Table>
                        </div>
                    </Card>
                ))}
                {journals.length === 0 && <div className="text-center p-8 text-gray-400 font-bold">لا توجد قيود يومية مسجلة.</div>}
            </div>
         </div>
    );
}

// ----------------------------------------------------
// Financial Reports (Trial Balance, etc)
// ----------------------------------------------------
function AccountingReports({ accounts, journals }: { accounts: Account[], journals: JournalEntry[] }) {
    
    // Calculates balances
    const balances = useMemo(() => {
        const accMap: Record<string, { debit: number, credit: number, name: string, type: AccountType, code: string }> = {};
        
        accounts.forEach(a => {
            accMap[a.id] = { debit: 0, credit: 0, name: a.name, type: a.type, code: a.code };
        });

        journals.forEach(j => {
            j.entries.forEach(e => {
                if (accMap[e.accountId]) {
                    accMap[e.accountId].debit += e.debit;
                    accMap[e.accountId].credit += e.credit;
                }
            });
        });

        // Compute net balance based on normal account nature
        // Assets & Expenses -> Debit Normal
        // Liabilities, Equity, Revenue -> Credit Normal
        return Object.values(accMap).map(acc => {
            let balance = 0;
            if (acc.type === 'asset' || acc.type === 'expense') {
                balance = acc.debit - acc.credit;
            } else {
                balance = acc.credit - acc.debit;
            }
            return {
                ...acc,
                netBalance: balance
            };
        }).filter(a => a.debit > 0 || a.credit > 0 || a.netBalance !== 0).sort((a,b) => a.code.localeCompare(b.code));

    }, [accounts, journals]);

    const totalAssets = balances.filter(b => b.type === 'asset').reduce((a,b) => a + b.netBalance, 0);
    const totalLiab = balances.filter(b => b.type === 'liability').reduce((a,b) => a + b.netBalance, 0);
    const totalEq = balances.filter(b => b.type === 'equity').reduce((a,b) => a + b.netBalance, 0);
    
    const totalRev = balances.filter(b => b.type === 'revenue').reduce((a,b) => a + b.netBalance, 0);
    const totalExp = balances.filter(b => b.type === 'expense').reduce((a,b) => a + b.netBalance, 0);
    
    const netIncome = totalRev - totalExp;

    return (
        <div className="space-y-8">
            <Card className="p-8 space-y-6">
                <h2 className="text-2xl font-black text-center mb-8">ميزان المراجعة (Trial Balance)</h2>
                <Table>
                    <Thead>
                        <Tr>
                            <Th>رقم الحساب</Th>
                            <Th>اسم الحساب</Th>
                            <Th>نوع الحساب</Th>
                            <Th className="text-left">الرصيد الفعلي</Th>
                        </Tr>
                    </Thead>
                    <Tbody>
                        {balances.map(b => (
                            <Tr key={b.code}>
                                <Td className="font-mono text-gray-500">{b.code}</Td>
                                <Td className="font-bold">{b.name}</Td>
                                <Td className="text-xs uppercase tracking-widest text-brand-accent">{b.type}</Td>
                                <Td className={cn("text-left font-black text-lg", b.netBalance >= 0 ? "text-emerald-600" : "text-rose-600")}>
                                    {formatCurrency(b.netBalance)}
                                </Td>
                            </Tr>
                        ))}
                    </Tbody>
                </Table>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card className="p-8 space-y-4">
                    <h2 className="text-xl font-bold border-b pb-4">قائمة الدخل (P&L)</h2>
                    <div className="flex justify-between items-center py-2 text-emerald-700">
                        <span className="font-bold">إجمالي الإيرادات</span>
                        <span className="font-black text-xl">{formatCurrency(totalRev)}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 text-rose-700 border-b pb-4">
                        <span className="font-bold">إجمالي المصروفات</span>
                        <span className="font-black text-xl">{formatCurrency(totalExp)}</span>
                    </div>
                    <div className="flex justify-between items-center py-4 bg-gray-50 rounded-lg px-4 mt-4">
                        <span className="font-black text-lg text-brand-primary">صافي الربح / الخسارة</span>
                        <span className={cn("font-black text-2xl", netIncome >= 0 ? "text-emerald-600" : "text-rose-600")}>
                            {formatCurrency(netIncome)}
                        </span>
                    </div>
                </Card>

                <Card className="p-8 space-y-4">
                    <h2 className="text-xl font-bold border-b pb-4">المركز المالي (Balance Sheet)</h2>
                    <div className="flex justify-between items-center py-2 text-blue-700">
                        <span className="font-bold">الأصول (Assets)</span>
                        <span className="font-black text-xl">{formatCurrency(totalAssets)}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 text-amber-700">
                        <span className="font-bold">الخصوم (Liabilities)</span>
                        <span className="font-black text-xl">{formatCurrency(totalLiab)}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 text-purple-700 border-b pb-4">
                        <span className="font-bold">حقوق الملكية (Equity)</span>
                        <span className="font-black text-xl">{formatCurrency(totalEq)}</span>
                    </div>
                     <div className="flex justify-between items-center py-4 bg-gray-50 rounded-lg px-4 mt-4">
                        <span className="font-black text-lg text-brand-primary">معادلة الميزانية (أصول = خصوم + حقوق + ارباح)</span>
                        <span className={cn("font-black text-xl text-gray-500 text-left")}>
                            {formatCurrency(totalAssets)} <br/>=<br/> {formatCurrency(totalLiab + totalEq + netIncome)}
                        </span>
                    </div>
                </Card>
            </div>
        </div>
    )
}
