import React, { createContext, useContext, useState, useEffect } from 'react';
import { collection, query, onSnapshot, addDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Plant } from '../types';
import { useAuth } from './AuthProvider';

interface PlantContextType {
  plants: Plant[];
  activePlant: Plant | null;
  setActivePlant: (plant: Plant | null) => void;
  getPlantStyle: (id: string) => string;
}

const plantStyles = [
  'bg-blue-100 text-blue-800 border-blue-200',
  'bg-orange-100 text-orange-800 border-orange-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-purple-100 text-purple-800 border-purple-200',
];

const PlantContext = createContext<PlantContextType>({ plants: [], activePlant: null, setActivePlant: () => {}, getPlantStyle: () => '' });

export function PlantProvider({ children }: { children: React.ReactNode }) {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [activePlant, setActivePlant] = useState<Plant | null>(() => {
    const saved = localStorage.getItem('sahara_active_plant');
    if (!saved) return null;
    try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id) return parsed;
        // بيانات تالفة، تنظيف
        localStorage.removeItem('sahara_active_plant');
        return null;
    } catch {
        localStorage.removeItem('sahara_active_plant');
        return null;
    }
  });
  const { profile } = useAuth();

  useEffect(() => {
    if (!profile) return;

    const q = query(collection(db, 'plants'));
    const unsubscribe = onSnapshot(q, async (snapshot) => {
      const plantList = snapshot.docs
        .map(doc => ({ id: doc.id, ...doc.data() } as Plant))
        .sort((a, b) => a.name.localeCompare(b.name)); // Consistent order
      
      // Add "Total" option to the list
      const totalOption = { id: 'total', name: 'إجمالي الشركتين' }; 
      setPlants([totalOption, ...plantList]);
      
      // CRITICAL: Sync activePlant with the latest version from DB
      if (activePlant && activePlant.id !== 'total') {
        const latest = plantList.find(p => p.id === activePlant.id);
        if (latest && JSON.stringify(latest) !== JSON.stringify(activePlant)) {
           setActivePlant(latest);
        }
      }

      // Auto-set active plant if none exists or if assigned
      if (profile?.assignedPlantId) {
        const assigned = plantList.find(p => p.id === profile.assignedPlantId);
        if (assigned) {
          setActivePlant(assigned);
          localStorage.setItem('sahara_active_plant', JSON.stringify(assigned));
        }
      } else if (plantList.length > 0) {
        // If we don't have an active plant, or our current active plant isn't in the list
        const currentId = activePlant?.id;
        const completeList = [totalOption, ...plantList];
        const exists = completeList.some(p => p.id === currentId);
        
        if (!currentId || !exists) {
          setActivePlant(completeList[0]);
          localStorage.setItem('sahara_active_plant', JSON.stringify(completeList[0]));
        }
      }
    }, (error) => {
      console.error("Plant snapshot error:", error);
    });
    return unsubscribe;
  }, [profile]);

  const handleSetActivePlant = (plant: Plant | null) => {
    setActivePlant(plant);
    if (plant) {
      localStorage.setItem('sahara_active_plant', JSON.stringify(plant));
    } else {
      localStorage.removeItem('sahara_active_plant');
    }
  };

  const getPlantStyle = (id: string) => {
    if (id === 'total') return 'bg-slate-100 text-slate-800 border-slate-200';
    const plant = plants.find(p => p.id === id);
    if (plant?.color) return plant.color;
    const index = plants.findIndex(p => p.id === id);
    return plantStyles[index % plantStyles.length] || plantStyles[0];
  };

  return (
    <PlantContext.Provider value={{ plants, activePlant, setActivePlant: handleSetActivePlant, getPlantStyle }}>
      {children}
    </PlantContext.Provider>
  );
}

export const usePlants = () => useContext(PlantContext);
