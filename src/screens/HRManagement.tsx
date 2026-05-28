import React, { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, getDocs, doc, deleteDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { Card, Button, Input, Label, cn, PlantBadge } from '../components/UI';
import { Users, UserPlus, Banknote, Calendar, BadgeCheck, Download, Trash2, X, Clock, Calculator, Minus, Edit2, Save, MoreVertical, Search } from 'lucide-react';
import { exportMultiSheetExcel } from '../lib/excelExport';
import { useAuth } from '../components/AuthProvider';
import { format } from 'date-fns';

export default function HRManagement() {
  const { activePlant, plants } = usePlants();
  const { profile, user } = useAuth();
  const [staff, setStaff] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [newStaff, setNewStaff] = useState({ name: '', position: 'عامل كسارة', customPosition: '', salary: 0 });

  // Edit Modal
  const [editModal, setEditModal] = useState<{ open: boolean, employee: any }>({ open: false, employee: null });
  const [editForm, setEditForm] = useState({ name: '', position: '', salary: 0 });

  const JOB_POSITIONS = [
    'محاسب',
    'فواتير وميزان',
    'مراقب',
    'مشغل كسارة',
    'طباخ',
    'عامل كسارة',
    'حداد',
    'سائق بوكلين',
    'سائق شيول',
    'سائق قلاب',
    'سائق وايت',
    'أخرى'
  ];

  const canManage = profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com';

  // Attendance Modal
  const [attendanceModal, setAttendanceModal] = useState<{ open: boolean, employee: any }>({ open: false, employee: null });
  const [attendanceForm, setAttendanceForm] = useState({ date: new Date().toISOString().split('T')[0], hoursWorked: 10, notes: '' });
  
  // Salary Modal
  const [salaryModal, setSalaryModal] = useState<{ open: boolean, employee: any }>({ open: false, employee: null });
  const [salaryMonth, setSalaryMonth] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [salaryDetails, setSalaryDetails] = useState({
     baseRealized: 0,
     overtimeHours: 0,
     overtimePay: 0,
     daysWorked: 0,
     advancesOrDeductions: 0,
     deductionNotes: '',
     netPayable: 0,
     isCalculated: false
  });
  
  const [isProcessing, setIsProcessing] = useState(false);
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [salaryRecords, setSalaryRecords] = useState<any[]>([]);
  const [viewFilterMonth, setViewFilterMonth] = useState(new Date().toISOString().slice(0, 7));

  useEffect(() => {
    if (!activePlant) return;
    const q = activePlant.id === 'total' 
        ? collection(db, 'hr')
        : query(collection(db, 'hr'), where('plantId', '==', activePlant.id));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setStaff(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (error) => console.error("HR error:", error));
    return unsubscribe;
  }, [activePlant]);

  useEffect(() => {
    if (!activePlant) return;
    
    // Fetch all attendance for stats
    const qAttendance = activePlant.id === 'total'
        ? collection(db, 'attendance')
        : query(collection(db, 'attendance'), where('plantId', '==', activePlant.id));
    const unsubAttendance = onSnapshot(qAttendance, (snapshot) => {
      setAttendanceRecords(snapshot.docs.map(doc => doc.data()));
    });

    // Fetch all salary payments for stats
    const qSalaries = activePlant.id === 'total'
        ? collection(db, 'salaries')
        : query(collection(db, 'salaries'), where('plantId', '==', activePlant.id));
    const unsubSalaries = onSnapshot(qSalaries, (snapshot) => {
      setSalaryRecords(snapshot.docs.map(doc => doc.data()));
    });

    return () => {
      unsubAttendance();
      unsubSalaries();
    };
  }, [activePlant]);

  // Calculations for stats
  const getEmployeeStats = (employee: any) => {
    const employeeId = employee.id;
    const employeeAttendance = attendanceRecords.filter(r => r.employeeId === employeeId);
    const employeePayments = salaryRecords.filter(r => r.employeeId === employeeId);
    
    const totalHours = employeeAttendance.reduce((sum, r) => sum + (r.hoursWorked || 0), 0);
    const totalPaid = employeePayments.reduce((sum, r) => sum + (r.netPaid || 0), 0);

    // Calculate Arrears (المتأخرات)
    // We look at all months that have attendance but no full salary payment
    const monthsWithAttendance = Array.from(new Set(employeeAttendance.map(r => r.date.slice(0, 7)))) as string[];
    const arrears: { month: string, remaining: number }[] = [];

    monthsWithAttendance.forEach((month: string) => {
      const paymentsForMonth = employeePayments.filter(p => p.month === month);
      const totalPaidForMonth = paymentsForMonth.reduce((sum, p) => sum + (p.netPaid || 0), 0);
      const expectedBase = employee.salary || 0;
      
      // If we paid less than the base salary for a month that had work
      if (totalPaidForMonth < expectedBase) {
        arrears.push({
          month,
          remaining: expectedBase - totalPaidForMonth
        });
      }
    });
    
    return { totalHours, totalPaid, arrears };
  };

  const globalStats = (() => {
    const totalBaseMonthly = staff.reduce((sum, s) => sum + (s.salary || 0), 0);
    const totalActuallyPaid = salaryRecords.reduce((sum, r) => sum + (r.netPaid || 0), 0);
    
    const paidThisMonth = salaryRecords.filter(r => r.month === viewFilterMonth).reduce((sum, r) => sum + (r.netPaid || 0), 0);
    const remainingThisMonth = Math.max(0, totalBaseMonthly - paidThisMonth);

    // Calculate sum of all arrears for all staff
    const totalArrears = staff.reduce((sum, s) => {
        const stats = getEmployeeStats(s);
        // We sum up arrears from months PREVIOUS to the filter month
        const previousArrears = stats.arrears
            .filter(a => a.month < viewFilterMonth)
            .reduce((sSum, a) => sSum + a.remaining, 0);
        return sum + previousArrears;
    }, 0);

    return { totalBaseMonthly, totalActuallyPaid, remainingThisMonth, paidThisMonth, totalArrears };
  })();

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlant) return;
    try {
      const finalPosition = newStaff.position === 'أخرى' && newStaff.customPosition ? newStaff.customPosition : newStaff.position;
      await addDoc(collection(db, 'hr'), { 
        name: newStaff.name,
        position: finalPosition,
        salary: newStaff.salary,
        plantId: activePlant.id,
        joinedAt: serverTimestamp()
      });
      setIsAdding(false);
      setNewStaff({ name: '', position: 'عامل كسارة', customPosition: '', salary: 0 });
    } catch (error) {
      alert('خطأ في إضافة الموظف');
    }
  };

  const handleAttendance = async () => {
     if (!activePlant || !attendanceModal.employee) return;
     setIsProcessing(true);
     try {
        const overtime = Math.max(0, attendanceForm.hoursWorked - 10);
        await addDoc(collection(db, 'attendance'), {
            employeeId: attendanceModal.employee.id,
            employeeName: attendanceModal.employee.name,
            plantId: activePlant.id,
            date: attendanceForm.date,
            hoursWorked: attendanceForm.hoursWorked,
            overtimeHours: overtime,
            notes: attendanceForm.notes,
            recordedAt: serverTimestamp()
        });
        alert('تم تسجيل التحضير بنجاح');
        setAttendanceModal({ open: false, employee: null });
        setAttendanceForm({ date: new Date().toISOString().split('T')[0], hoursWorked: 10, notes: '' });
     } catch (e) {
        alert('حدث خطأ أثناء التحضير');
     } finally {
        setIsProcessing(false);
     }
  };

  const calculateSalary = async () => {
      if (!activePlant || !salaryModal.employee) return;
      setIsProcessing(true);
      try {
          // Get start and end of selected month
          const start = `${salaryMonth}-01`;
          const end = `${salaryMonth}-31`; // Simplified, works for string comparison in firestore if dates are YYYY-MM-DD
          
          // Actually better to fetch all attendance for employee and filter locally for robustness
          const q = query(collection(db, 'attendance'), where('employeeId', '==', salaryModal.employee.id), where('plantId', '==', activePlant.id));
          const snapshot = await getDocs(q);
          const monthRecords = snapshot.docs.map(d => d.data()).filter(d => d.date.startsWith(salaryMonth));
          
          // Fetch advances from DailyLedger pushed into 'salaries' during this month
          const advances = salaryRecords.filter(r => 
             r.employeeId === salaryModal.employee.id && 
             r.month === salaryMonth && 
             r.isAdvance === true
          );
          const autoAdvanceAmount = advances.reduce((sum, a) => sum + (a.netPaid || 0), 0);
          const advanceNotesArr = advances.map(a => a.advanceNotes || a.deductionNotes).filter(n => n?.trim());
          const autoDeductionNotes = advanceNotesArr.length > 0 ? "سلف مسجلة: " + advanceNotesArr.join('، ') : "";
          
          let totalHoursWorked = 0;
          let totalOvertimeHours = 0;
          
          monthRecords.forEach(record => {
              totalHoursWorked += Math.min(record.hoursWorked, 10); // Cap standard hours at 10
              totalOvertimeHours += (record.overtimeHours || 0);
          });
          
          const hourlyRate = salaryModal.employee.salary / 30 / 10;
          const overtimeRate = hourlyRate; // الدوام الإضافي يضرب بـ 1 فقط بناء على طلب المالك
          
          const baseRealized = salaryModal.employee.salary; // By default we assume full salary minus absense, but let's just make base fixed or proportional. Let's make it proportional to attended standard hours!
          // Actually Saudi law standard: Base salary is fixed, absence is deducted. Or we just give fixed base + overtime for simplicity.
          // Let's give fixed base + overtime, and they can manually add deductions.
          
          const overtimePay = totalOvertimeHours * overtimeRate;
          
          setSalaryDetails({
              ...salaryDetails,
              daysWorked: monthRecords.length,
              overtimeHours: totalOvertimeHours,
              overtimePay: overtimePay,
              baseRealized: salaryModal.employee.salary,
              advancesOrDeductions: autoAdvanceAmount,
              deductionNotes: autoDeductionNotes,
              netPayable: salaryModal.employee.salary + overtimePay - autoAdvanceAmount,
              isCalculated: true
          });
          
      } catch (e) {
          console.error(e);
          alert('خطأ في حصر السجلات');
      } finally {
          setIsProcessing(false);
      }
  };

  // Recalculate net whenever deductions change
  useEffect(() => {
      if (salaryDetails.isCalculated) {
         setSalaryDetails(prev => ({
             ...prev,
             netPayable: prev.baseRealized + prev.overtimePay - prev.advancesOrDeductions
         }));
      }
  }, [salaryDetails.advancesOrDeductions, salaryDetails.baseRealized, salaryDetails.overtimePay]);


  const handlePaySalary = async () => {
      if (!activePlant || !salaryModal.employee) return;
      if (!window.confirm('تأكيد صرف الراتب؟ سيتم تقييده في الصرفيات.')) return;
      
      setIsProcessing(true);
      try {
          const amount = parseFloat(salaryDetails.netPayable.toString()) || 0;
          
          if (amount <= 0) {
              alert('المبلغ يجب أن يكون أكبر من صفر');
              setIsProcessing(false);
              return;
          }

          // Record expense in DailyLedger
          await addDoc(collection(db, 'expenses'), {
             amount: amount,
             description: `راتب ${salaryMonth} - ${salaryModal.employee.name}`,
             category: 'سلف ورواتب',
             recipient: salaryModal.employee.name,
             plantId: activePlant.id,
             date: serverTimestamp(),
             recordedBy: profile?.email || 'نظام HR'
          });
          
          // Record salary slip reference
          await addDoc(collection(db, 'salaries'), {
             employeeId: salaryModal.employee.id,
             employeeName: salaryModal.employee.name,
             plantId: activePlant.id,
             month: salaryMonth,
             baseSalary: salaryDetails.baseRealized,
             overtimeHours: salaryDetails.overtimeHours,
             overtimePay: salaryDetails.overtimePay,
             deductions: salaryDetails.advancesOrDeductions,
             deductionNotes: salaryDetails.deductionNotes,
             netPaid: amount,
             paidAt: serverTimestamp()
          });

          alert('تم الصرف بنجاح');
          setSalaryModal({ open: false, employee: null });
          setSalaryDetails({ baseRealized: 0, overtimeHours: 0, overtimePay: 0, advancesOrDeductions: 0, deductionNotes: '', netPayable: 0, isCalculated: false, daysWorked: 0 });
      } catch (e) {
          console.error("Salary Payment Error:", e);
          alert('تعذر صرف الراتب. تأكد من صلاحيات النظام.');
      } finally {
          setIsProcessing(false);
      }
  };

  const openEditModal = (employee: any) => {
      setEditModal({ open: true, employee });
      setEditForm({ name: employee.name, position: employee.position, salary: employee.salary });
  };

  const handleUpdateEmployee = async () => {
      if (!editModal.employee) return;
      setIsProcessing(true);
      try {
          await updateDoc(doc(db, 'hr', editModal.employee.id), {
              name: editForm.name,
              position: editForm.position,
              salary: editForm.salary
          });
          alert('تم التحديث بنجاح');
          setEditModal({ open: false, employee: null });
      } catch (e) {
          alert('خطأ في تحديث البيانات');
      } finally {
          setIsProcessing(false);
      }
  };

  const handleExportStaffExcel = () => {
    const staffData = staff.map(s => ({
      'الاسم': s.name,
      'المنصب': s.position,
      'الراتب': s.salary,
      'تاريخ الانضمام': s.joinedAt?.toDate ? s.joinedAt.toDate().toLocaleDateString('ar-SA') : ''
    }));

    exportMultiSheetExcel([{ data: staffData, sheetName: 'الموظفين' }], 'قائمة_الموظفين');
  };

  if (!activePlant && plants.length > 0) {
    return (
      <div className="flex flex-col items-center justify-center min-vh-[50vh] text-center p-8">
        <div className="bg-amber-50 p-8 rounded-3xl border-2 border-amber-100 max-w-sm">
          <p className="text-amber-800 font-bold text-lg">الرجاء اختيار الكسارة من القائمة العلوية لإدارة شؤون الموظفين.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-3xl border-2 border-slate-50 shadow-sm">
        <div className="flex items-center gap-4">
            <div className="bg-brand-primary p-3 rounded-2xl">
                <Users className="w-8 h-8 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-brand-primary">إدارة الموارد البشرية</h1>
              <p className="text-gray-400 text-xs font-bold">الرواتب والتحضير والكادر الوظيفي</p>
            </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input 
                   placeholder="بحث بالاسم..." 
                   className="pr-10 h-11 bg-slate-50 border-none rounded-2xl"
                   value={searchTerm}
                   onChange={e => setSearchTerm(e.target.value)}
                />
            </div>
            <div className="flex items-center gap-2 bg-slate-50 px-4 py-2 rounded-2xl border border-slate-100">
                <span className="text-[10px] font-black text-slate-400">الشهر:</span>
                <input 
                  type="month" 
                  className="bg-transparent border-none focus:ring-0 font-black text-brand-primary text-sm p-0 w-28"
                  value={viewFilterMonth}
                  onChange={(e) => setViewFilterMonth(e.target.value)}
                />
            </div>
            <Button 
                onClick={() => setIsAdding(!isAdding)} 
                disabled={activePlant?.id === 'total'}
                className={cn(
                    "gap-2 font-black h-11 px-6 rounded-2xl shadow-lg",
                    activePlant?.id === 'total' && "opacity-50 cursor-not-allowed grayscale"
                )}
            >
                <UserPlus className="w-4 h-4" /> إضافة
            </Button>
            <button onClick={handleExportStaffExcel} className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl hover:bg-emerald-100 transition-colors" title="تصدير Excel">
                <Download className="w-5 h-5" />
            </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="p-4 bg-brand-primary text-white space-y-1 border-none shadow-lg">
          <p className="font-bold text-[10px] opacity-80 uppercase tracking-widest">إجمالي الرواتب</p>
          <h3 className="text-xl font-black">{globalStats.totalBaseMonthly.toLocaleString()} <small className="text-[10px]">ر.س</small></h3>
        </Card>
        
        <Card className="p-4 bg-emerald-600 text-white space-y-1 border-none shadow-lg">
          <p className="font-bold text-[10px] opacity-80 uppercase tracking-widest">مصروف الشهر</p>
          <h3 className="text-xl font-black">{globalStats.paidThisMonth.toLocaleString()} <small className="text-[10px]">ر.س</small></h3>
        </Card>

        <Card className="p-4 bg-amber-500 text-white space-y-1 border-none shadow-lg">
          <p className="font-bold text-[10px] opacity-80 uppercase tracking-widest">متبقي الشهر</p>
          <h3 className="text-xl font-black">{globalStats.remainingThisMonth.toLocaleString()} <small className="text-[10px]">ر.س</small></h3>
        </Card>

        <Card className="p-4 bg-rose-600 text-white space-y-1 border-none shadow-lg">
          <p className="font-bold text-[10px] opacity-80 uppercase tracking-widest">ديون سابقة</p>
          <h3 className="text-xl font-black">{globalStats.totalArrears.toLocaleString()} <small className="text-[10px]">ر.س</small></h3>
        </Card>

        <Card className="p-4 bg-white border-2 border-brand-bg space-y-1 shadow-lg hidden lg:block">
          <p className="font-bold text-[10px] text-gray-400 uppercase tracking-widest">الموظفين</p>
          <h3 className="text-xl font-black text-brand-primary">{staff.length}</h3>
        </Card>
      </div>

      <div className="bg-brand-accent/5 p-4 rounded-2xl border border-brand-accent/10 flex items-center gap-3">
         <Calculator className="w-5 h-5 text-brand-accent" />
         <p className="text-xs font-bold text-brand-primary">
            تنبيه: الإحصائيات أعلاه تتغير بناءً على الشهر المختار في الفلتر العلوي، لمتابعة الانضباط المالي لكل شهر على حدة.
         </p>
      </div>

      {isAdding && (
        <Card className="max-w-md animate-in fade-in slide-in-from-top-4 mx-auto border-2 border-brand-accent/20">
          <form onSubmit={handleAdd} className="space-y-4">
            <h3 className="text-xl font-black text-brand-primary border-b pb-2">بيانات الموظف</h3>
            <div className="space-y-1">
              <Label>الاسم الكامل</Label>
              <Input required value={newStaff.name} onChange={e => setNewStaff({...newStaff, name: e.target.value})} placeholder="الاسم كما في الهوية" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label>المنصب / الوظيفة</Label>
                <select 
                  className="w-full h-12 px-3 border-2 border-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-accent transition-all font-bold"
                  value={newStaff.position} 
                  onChange={e => setNewStaff({...newStaff, position: e.target.value})}
                >
                  {JOB_POSITIONS.map(pos => <option key={pos} value={pos}>{pos}</option>)}
                </select>
                {newStaff.position === 'أخرى' && (
                   <Input 
                      placeholder="أدخل المسمى الوظيفي..."
                      className="mt-2"
                      value={newStaff.customPosition} 
                      onChange={e => setNewStaff({...newStaff, customPosition: e.target.value})} 
                   />
                )}
              </div>
              <div className="space-y-1">
                <Label>الراتب الأساسي</Label>
                <Input type="number" value={newStaff.salary} onChange={e => setNewStaff({...newStaff, salary: parseFloat(e.target.value) || 0})} />
              </div>
            </div>
            <Button type="submit" className="w-full py-4 font-black">حفظ الموظف</Button>
          </form>
        </Card>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {staff.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase())).map(person => {
          const stats = getEmployeeStats(person);
          const currentMonth = new Date().toISOString().slice(0, 7);
          const previousArrears = stats.arrears.filter(a => a.month < currentMonth);
          const totalPreviousArrears = previousArrears.reduce((sum, a) => sum + a.remaining, 0);
          
          // Determine Account Status Colors
          const isOwedMoney = totalPreviousArrears > 0;
          const isCleanAccount = totalPreviousArrears === 0 && stats.totalPaid > 0;
          
          let cardBg = "bg-white";
          let borderIndicator = "bg-slate-300";
          let iconBg = "bg-slate-50";
          let iconColor = "text-slate-400";
          
          if (isOwedMoney) {
              cardBg = "bg-rose-50/50";
              borderIndicator = "bg-rose-500";
              iconBg = "bg-rose-100 group-hover:bg-rose-500";
              iconColor = "text-rose-600 group-hover:text-white";
          } else if (isCleanAccount) {
              cardBg = "bg-emerald-50/50";
              borderIndicator = "bg-emerald-500";
              iconBg = "bg-emerald-100 group-hover:bg-emerald-500";
              iconColor = "text-emerald-600 group-hover:text-white";
          } else {
              // Default for new employees with no payment history yet
              cardBg = "bg-white";
              borderIndicator = "bg-brand-primary";
              iconBg = "bg-slate-50 group-hover:bg-brand-primary";
              iconColor = "text-brand-primary group-hover:text-white";
          }

          return (
          <Card key={person.id} className={cn("p-5 hover:shadow-xl transition-all border-none relative group overflow-hidden", cardBg)}>
            <div className={cn("absolute top-0 right-0 w-1.5 h-full transition-colors", borderIndicator)} />
            
            <div className="flex items-start justify-between mb-6 pr-4">
              <div className="flex items-center gap-4">
                <div className={cn("p-4 rounded-2xl transition-colors flex-shrink-0", iconBg)}>
                  <Users className={cn("w-6 h-6 transition-colors", iconColor)} />
                </div>
                <div>
                  <h3 className="font-black text-lg text-brand-primary leading-tight">{person.name}</h3>
                  <div className="flex flex-col gap-1 mt-1">
                    <PlantBadge plantId={person.plantId} name={plants.find(p => p.id === person.plantId)?.name || ''} />
                    <div className="flex items-center gap-2">
                       <BadgeCheck className={cn("w-3 h-3", isCleanAccount ? "text-emerald-500" : (isOwedMoney ? "text-rose-400" : "text-brand-primary"))} />
                       <p className="text-[10px] font-bold text-slate-400 uppercase">{person.position}</p>
                    </div>
                  </div>
                </div>
              </div>

              {canManage && activePlant?.id !== 'total' && (
                <div className="flex gap-1">
                    <button 
                        onClick={() => openEditModal(person)}
                        className="p-2 text-slate-300 hover:text-brand-accent hover:bg-brand-accent/5 rounded-xl transition-all"
                    >
                        <Edit2 className="w-4 h-4" />
                    </button>
                    <button 
                        onClick={async () => {
                            if (window.confirm('حذف الموظف نهائياً؟')) {
                                await deleteDoc(doc(db, 'hr', person.id));
                            }
                        }}
                        className="p-2 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 mb-4 pr-4">
                <div className="bg-white/60 px-3 py-2 rounded-xl text-center shadow-sm">
                    <p className="text-[9px] font-bold text-slate-400">ساعات العمل</p>
                    <p className="text-xs font-black text-slate-700">{stats.totalHours} ساعة</p>
                </div>
                <div className="bg-white/60 px-3 py-2 rounded-xl text-center shadow-sm">
                    <p className="text-[9px] font-bold text-slate-400">إجمالي المصروف</p>
                    <p className="text-xs font-black text-slate-700">{stats.totalPaid.toLocaleString()} ر.س</p>
                </div>
            </div>
            
            {/* Arrears Display */}
            {previousArrears.length > 0 && (
                <div className="mb-4 ml-0 mr-4 p-2 bg-rose-100/80 border border-rose-200 rounded-xl">
                    <div className="flex items-center justify-between mb-2 pb-2 border-b border-rose-200/50">
                        <p className="text-[9px] font-black text-rose-700 flex items-center gap-1 uppercase tracking-tighter">
                            <Clock className="w-3 h-3" /> إجمالي ديون سابقة
                        </p>
                        <p className="text-xs font-black text-rose-700">{totalPreviousArrears.toLocaleString()} ر.س</p>
                    </div>
                    <div className="max-h-20 overflow-y-auto space-y-1">
                        {previousArrears.slice(0, 2).map(a => (
                            <div key={a.month} className="flex justify-between text-[9px] font-bold text-rose-800/70">
                                <span>شهر {a.month}</span>
                                <span>{a.remaining.toLocaleString()} ر.س</span>
                            </div>
                        ))}
                        {previousArrears.length > 2 && <p className="text-[8px] text-center text-rose-400 font-bold">...</p>}
                    </div>
                </div>
            )}
            
            {isCleanAccount && previousArrears.length === 0 && (
                <div className="mb-4 ml-0 mr-4 p-2 bg-emerald-100/50 border border-emerald-200/50 rounded-xl flex items-center justify-center gap-2">
                    <BadgeCheck className="w-4 h-4 text-emerald-500" />
                    <p className="text-[10px] font-black text-emerald-700">حساب الموظف صافي (لايوجد ديون)</p>
                </div>
            )}

            <div className="space-y-3 pt-4 border-t border-slate-200/50 pr-4">
              <div className="flex justify-between items-center text-xs font-black">
                <span className="text-gray-500">الراتب الأساسي</span>
                <span className="text-slate-700 bg-white shadow-sm px-3 py-1 rounded-lg border border-slate-100">{person.salary.toLocaleString()} ر.س</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button 
                  onClick={() => setSalaryModal({ open: true, employee: person })}
                  variant="outline" 
                  className="text-[10px] font-black gap-2 py-2.5 rounded-xl border-emerald-200 text-emerald-700 hover:bg-emerald-100 bg-white"
                  disabled={!canManage || activePlant?.id === 'total'}
                >
                  <Banknote className="w-4 h-4" /> صرف راتب
                </Button>
                <Button 
                  onClick={() => setAttendanceModal({ open: true, employee: person })}
                  variant="outline" 
                  className="text-[10px] font-black gap-2 py-2.5 rounded-xl border-blue-200 text-blue-700 hover:bg-blue-100 bg-white"
                  disabled={!canManage || activePlant?.id === 'total'}
                >
                  <Calendar className="w-4 h-4" /> تحضير
                </Button>
              </div>
            </div>
          </Card>
        )})}

        {staff.length === 0 && (
          <div className="col-span-full py-20 bg-white/50 border-2 border-dashed border-slate-100 rounded-3xl flex flex-col items-center justify-center text-gray-400">
             <Users className="w-12 h-12 mb-4 opacity-20" />
             <p className="font-bold text-sm">لم يتم إضافة موظفين بعد</p>
          </div>
        )}
      </div>

      {/* Edit Employee Modal */}
      {editModal.open && editModal.employee && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
               <Card className="max-w-md w-full p-8 space-y-6 bg-white animate-in zoom-in-95">
                  <div className="flex justify-between items-center border-b pb-4">
                      <div>
                          <h3 className="text-xl font-black text-brand-primary">تعديل بيانات موظف</h3>
                          <p className="text-xs font-bold text-slate-500 mt-1">تحديث الاسم أو الراتب أو الوظيفة</p>
                      </div>
                      <button onClick={() => setEditModal({ open: false, employee: null })} className="p-2 hover:bg-slate-100 rounded-full text-slate-400"><X className="w-5 h-5"/></button>
                  </div>
                  <div className="space-y-4">
                      <div className="space-y-2">
                          <Label>الاسم الكامل</Label>
                          <Input 
                            value={editForm.name}
                            onChange={e => setEditForm({...editForm, name: e.target.value})}
                          />
                      </div>
                      <div className="space-y-2">
                          <Label>المسمى الوظيفي</Label>
                          <select 
                            className="w-full h-12 px-3 border-2 border-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-accent transition-all font-bold"
                            value={editForm.position} 
                            onChange={e => setEditForm({...editForm, position: e.target.value})}
                          >
                            {JOB_POSITIONS.map(pos => <option key={pos} value={pos}>{pos}</option>)}
                          </select>
                      </div>
                      <div className="space-y-2">
                          <Label>الراتب الشهري (ر.س)</Label>
                          <Input 
                            type="number"
                            value={editForm.salary}
                            onChange={e => setEditForm({...editForm, salary: parseFloat(e.target.value) || 0})}
                          />
                      </div>
                      <div className="pt-4">
                          <Button disabled={isProcessing} onClick={handleUpdateEmployee} className="w-full h-12 font-black flex items-center justify-center gap-2">
                              <Save className="w-5 h-5" /> {isProcessing ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                          </Button>
                      </div>
                  </div>
               </Card>
          </div>
      )}

      {/* Attendance Modal */}
      {attendanceModal.open && attendanceModal.employee && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
               <Card className="max-w-md w-full p-8 space-y-6 bg-white animate-in zoom-in-95">
                  <div className="flex justify-between items-center border-b pb-4">
                      <div>
                          <h3 className="text-xl font-black text-brand-primary">تسجيل تحضير يومي</h3>
                          <p className="text-xs font-bold text-slate-500 mt-1">{attendanceModal.employee.name} - الدوام الرسمي 10 ساعات</p>
                      </div>
                      <button onClick={() => setAttendanceModal({ open: false, employee: null })} className="p-2 hover:bg-slate-100 rounded-full text-slate-400"><X className="w-5 h-5"/></button>
                  </div>
                  <div className="space-y-4">
                      <div className="space-y-2">
                          <Label>التاريخ</Label>
                          <Input 
                            type="date" 
                            className="font-bold border-2" 
                            value={attendanceForm.date}
                            onChange={e => setAttendanceForm({...attendanceForm, date: e.target.value})}
                          />
                      </div>
                      <div className="space-y-2">
                          <Label>مجموع ساعات العمل اليومية</Label>
                          <Input 
                            type="number" 
                            className="font-black text-xl h-14 text-center border-2 border-brand-primary focus:ring-brand-accent" 
                            value={attendanceForm.hoursWorked}
                            onChange={e => setAttendanceForm({...attendanceForm, hoursWorked: parseFloat(e.target.value) || 0})}
                          />
                          <p className="text-[10px] font-bold text-slate-400 text-center">سيتم حساب ما زاد عن 10 ساعات كعمل إضافي تلقائياً.</p>
                      </div>
                      <div className="space-y-2">
                          <Label>ملاحظات الساعات (اختياري)</Label>
                          <Input 
                            placeholder="سبب التأخير أو الإضافي..."
                            value={attendanceForm.notes}
                            onChange={e => setAttendanceForm({...attendanceForm, notes: e.target.value})}
                          />
                      </div>
                      <div className="pt-4 flex gap-2">
                          <Button disabled={isProcessing} onClick={handleAttendance} className="flex-1 h-12 font-black bg-blue-600 hover:bg-blue-700 shadow-lg">
                              {isProcessing ? 'جاري الحفظ...' : 'حفظ التحضير'}
                          </Button>
                      </div>
                  </div>
               </Card>
          </div>
      )}

      {/* Salary Modal */}
      {salaryModal.open && salaryModal.employee && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
               <Card className="max-w-xl w-full p-8 space-y-6 bg-white animate-in zoom-in-95 overflow-y-auto max-h-[90vh]">
                  <div className="flex justify-between items-center border-b pb-4">
                      <div>
                          <h3 className="text-xl font-black text-emerald-600">مسير رواتب موظف</h3>
                          <p className="text-xs font-bold text-slate-500 mt-1">{salaryModal.employee.name} • أساسي: {salaryModal.employee.salary} ريال</p>
                      </div>
                      <button onClick={() => {
                          setSalaryModal({ open: false, employee: null });
                          setSalaryDetails({ baseRealized: 0, overtimeHours: 0, overtimePay: 0, daysWorked: 0, advancesOrDeductions: 0, deductionNotes: '', netPayable: 0, isCalculated: false });
                      }} className="p-2 hover:bg-slate-100 rounded-full text-slate-400"><X className="w-5 h-5"/></button>
                  </div>
                  
                  {!salaryDetails.isCalculated ? (
                      <div className="space-y-6">
                            <div className="bg-slate-50 p-6 rounded-2xl border-2 border-slate-100 text-center space-y-4">
                                <Label className="text-lg">تحديد شهر الراتب</Label>
                                <Input 
                                    type="month" 
                                    className="font-black text-xl h-14 text-center" 
                                    value={salaryMonth}
                                    onChange={e => setSalaryMonth(e.target.value)}
                                />
                                <Button onClick={calculateSalary} disabled={isProcessing} className="w-full h-14 font-black mt-4 shadow-lg text-lg">
                                    <Calculator className="w-5 h-5 ml-2" /> حصر الساعات وتحضير المسير
                                </Button>
                            </div>
                      </div>
                  ) : (
                      <div className="space-y-6 animate-in slide-in-from-bottom-4">
                          <div className="grid grid-cols-3 gap-4 pb-4 border-b border-dashed border-slate-200">
                             <div className="bg-slate-50 p-4 rounded-xl text-center">
                                 <p className="text-[10px] uppercase font-bold text-slate-500 mb-1">أيام العمل</p>
                                 <p className="text-xl font-black text-slate-800">{salaryDetails.daysWorked}</p>
                                 <p className="text-[9px] text-slate-400">سجل تحضير</p>
                             </div>
                             <div className="bg-slate-50 p-4 rounded-xl text-center">
                                 <p className="text-[10px] uppercase font-bold text-slate-500 mb-1">أساسي الشهر</p>
                                 <p className="text-xl font-black text-slate-800">{salaryDetails.baseRealized.toFixed(0)}</p>
                             </div>
                             <div className="bg-brand-accent/10 p-4 rounded-xl text-center">
                                 <p className="text-[10px] uppercase font-bold text-brand-accent mb-1">الإضافي ({salaryDetails.overtimeHours.toFixed(1)} س)</p>
                                 <p className="text-xl font-black text-brand-primary">+{salaryDetails.overtimePay.toFixed(2)}</p>
                                 <p className="text-[9px] text-brand-primary opacity-60">بنسبة 1x</p>
                             </div>
                          </div>

                          <div className="space-y-4 bg-rose-50 p-4 rounded-2xl border border-rose-100">
                              <div className="flex items-center gap-2 text-rose-700 font-black">
                                  <Minus className="w-4 h-4" /> السلف والخصومات
                              </div>
                              <div className="grid grid-cols-2 gap-4">
                                  <div className="space-y-2">
                                      <Label className="text-rose-700">مبلغ الخصم / السلفة (ريال)</Label>
                                      <Input 
                                          type="number" 
                                          className="font-black border-rose-200 focus:ring-rose-500" 
                                          value={salaryDetails.advancesOrDeductions}
                                          onChange={e => setSalaryDetails({...salaryDetails, advancesOrDeductions: parseFloat(e.target.value) || 0})}
                                      />
                                  </div>
                                  <div className="space-y-2">
                                      <Label className="text-rose-700">البيان والسبب</Label>
                                      <Input 
                                          placeholder="سلفة أسبوعية، غياب..." 
                                          className="border-rose-200 focus:ring-rose-500" 
                                          value={salaryDetails.deductionNotes}
                                          onChange={e => setSalaryDetails({...salaryDetails, deductionNotes: e.target.value})}
                                      />
                                  </div>
                              </div>
                          </div>

                          <div className="bg-emerald-600 rounded-2xl p-6 text-white shadow-xl flex items-center justify-between">
                              <div>
                                  <p className="text-emerald-200 font-bold text-sm uppercase tracking-widest">صافي الراتب المستحق</p>
                                  <p className="text-4xl font-black mt-1 leading-none">{salaryDetails.netPayable.toFixed(2)}<span className="text-lg ml-1 font-bold text-emerald-300">ر.س</span></p>
                              </div>
                              <Banknote className="w-12 h-12 text-emerald-400 opacity-50" />
                          </div>

                          <div className="flex gap-3 pt-4">
                              <Button disabled={isProcessing} onClick={handlePaySalary} className="flex-1 h-14 font-black shadow-lg text-lg bg-emerald-600 hover:bg-emerald-700">
                                  {isProcessing ? 'جاري الصرف والتقييد...' : 'اعتماد وصرف الراتب'}
                              </Button>
                              <Button 
                                variant="outline" 
                                className="h-14 font-bold border-2"
                                onClick={() => setSalaryDetails({ ...salaryDetails, isCalculated: false })}
                              >
                                  إعادة الحساب
                              </Button>
                          </div>
                      </div>
                  )}

               </Card>
          </div>
      )}
    </div>
  );
}
