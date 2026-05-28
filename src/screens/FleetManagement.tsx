import React, { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { usePlants } from '../components/PlantProvider';
import { Card, Button, Input, Label, cn } from '../components/UI';
import { Truck, Fuel, Plus, Info, Trash2 } from 'lucide-react';
import { doc, deleteDoc } from 'firebase/firestore';
import { useAuth } from '../components/AuthProvider';

export default function FleetManagement() {
  const { activePlant, plants } = usePlants();
  const { profile, user } = useAuth();
  const [fleet, setFleet] = useState<any[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [newEquip, setNewEquip] = useState({ name: '', type: 'شيول (Loader)', status: 'Operational' });

  useEffect(() => {
    if (!activePlant) return;
    const q = activePlant.id === 'total'
        ? collection(db, 'fleet')
        : query(collection(db, 'fleet'), where('plantId', '==', activePlant.id));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setFleet(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (error) => console.error("Fleet error:", error));
    return unsubscribe;
  }, [activePlant]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlant || activePlant.id === 'total') {
        alert("يرجى اختيار كسارة محددة لإضافة معدة");
        return;
    }
    try {
      await addDoc(collection(db, 'fleet'), { 
        ...newEquip, 
        plantId: activePlant.id,
        createdAt: serverTimestamp()
      });
      setIsAdding(false);
      setNewEquip({ name: '', type: 'شيول (Loader)', status: 'Operational' });
    } catch (error) {
      alert('خطأ في إضافة المعدة');
    }
  };

  if (!activePlant && plants.length > 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center p-8">
        <div className="bg-amber-50 p-8 rounded-3xl border-2 border-amber-100 max-w-sm">
          <p className="text-amber-800 font-bold text-lg">الرجاء اختيار الكسارة من القائمة العلوية لإدارة المعدات.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-brand-primary">المعدات والديزل</h1>
          <p className="text-gray-500 font-bold">إدارة أسطول المعدات ومخزون الوقود</p>
        </div>
        {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && (
          <Button 
              onClick={() => setIsAdding(!isAdding)} 
              disabled={activePlant?.id === 'total'}
              className={cn(
                  "gap-2 font-bold py-6 px-8 rounded-2xl shadow-lg",
                  activePlant?.id === 'total' && "opacity-50 cursor-not-allowed grayscale"
              )}
          >
            <Plus className="w-5 h-5" /> إضافة معدة جديدة
          </Button>
        )}
      </div>

      {isAdding && (
        <Card className="max-w-md animate-in fade-in slide-in-from-top-4 mx-auto border-2 border-brand-accent/20">
          <form onSubmit={handleAdd} className="space-y-6">
            <h3 className="text-xl font-black text-brand-primary border-b pb-2">بيانات المعدة الجديدة</h3>
            <div className="space-y-1">
              <Label>اسم المعدة / الرقم</Label>
              <Input required value={newEquip.name} onChange={e => setNewEquip({...newEquip, name: e.target.value})} placeholder="مثال: شيول كاتر بيلار 01" />
            </div>
            <div className="space-y-1">
              <Label>نوع المعدة</Label>
              <select className="w-full bg-brand-bg p-4 rounded-xl font-bold outline-none focus:ring-2 focus:ring-brand-primary transition-all" value={newEquip.type} onChange={e => setNewEquip({...newEquip, type: e.target.value})}>
                <option value="شيول (Loader)">شيول (Loader)</option>
                <option value="بوكلين (Excavator)">بوكلين (Excavator)</option>
                <option value="قلاب (Truck)">قلاب (Truck)</option>
                <option value="مولد (Generator)">مولد (Generator)</option>
              </select>
            </div>
            <Button type="submit" className="w-full py-4 text-lg font-bold">حفظ المعدة</Button>
          </form>
        </Card>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
        <Card className="bg-brand-primary text-white space-y-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:scale-150 transition-transform duration-700">
            <Fuel className="w-32 h-32" />
          </div>
          <div className="flex items-center gap-4 relative z-10">
            <div className="bg-white/10 p-4 rounded-2xl"><Fuel className="w-10 h-10 text-brand-accent shadow-glow" /></div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">مخزون الديزل الحالي</p>
              <h2 className="text-4xl font-black">24,500 <span className="text-lg">لتر</span></h2>
            </div>
          </div>
          <div className="pt-4 relative z-10">
            <Button variant="outline" className="w-full border-white/20 text-white hover:bg-white/10 py-6 font-black rounded-2xl">
              تسجيل توريد ديزل (قريباً)
            </Button>
          </div>
        </Card>

        {fleet.map(item => (
          <Card key={item.id} className="space-y-6 group hover:border-brand-accent transition-all duration-300">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-4">
                <div className="bg-gray-50 p-4 rounded-2xl group-hover:bg-brand-bg transition-colors"><Truck className="w-8 h-8 text-brand-primary" /></div>
                <div>
                  <h3 className="font-black text-xl text-brand-primary">{item.name}</h3>
                  <p className="text-xs font-bold text-gray-400 uppercase">{item.type}</p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <span className={cn(
                  "px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider",
                  item.status === 'Operational' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                )}>
                  {item.status === 'Operational' ? 'تعمل' : 'صيانة'}
                </span>
                {(profile?.role === 'owner' || user?.email?.toLowerCase() === 'asport199a@gmail.com') && activePlant?.id !== 'total' && (
                  <button 
                    onClick={async () => {
                      if (window.confirm('هل أنت متأكد من حذف هذه المعدة؟')) {
                        await deleteDoc(doc(db, 'fleet', item.id));
                      }
                    }}
                    className="text-rose-400 hover:text-rose-700 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-3 pt-4 border-t border-gray-100">
              <Button variant="outline" className="text-xs font-bold py-3 gap-2"><Info className="w-3 h-3" /> سجل الوقود</Button>
              <Button variant="outline" className="text-xs font-bold py-3 gap-2"><Info className="w-3 h-3" /> الصيانة</Button>
            </div>
          </Card>
        ))}

        {fleet.length === 0 && (
          <div className="col-span-full py-20 bg-white/50 border-2 border-dashed border-gray-200 rounded-3xl flex flex-col items-center justify-center text-gray-400">
            <Truck className="w-16 h-16 mb-4 opacity-30" />
            <p className="font-bold">لا يوجد معدات مسجلة حالياً لهذه الكسارة</p>
          </div>
        )}
      </div>
    </div>
  );
}
