import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { UserProfile } from '../types';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({ user: null, profile: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      console.log("Auth State Changed:", firebaseUser ? "User exists" : "No user");
      
      if (!firebaseUser) {
        setUser(null);
        setProfile(null);
        setLoading(false);
        setError(null);
        return;
      }

      setUser(firebaseUser);
      // Only set loading to true if we don't already have a profile (to prevent flickering on re-auth)
      if (!profile) setLoading(true);
      setError(null);
      
      try {
        const isAdminEmail = firebaseUser.email?.toLowerCase() === 'asport199a@gmail.com';
        
        // Timeout protection for profile load (10 seconds)
        const profilePromise = getDoc(doc(db, 'users', firebaseUser.uid));
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error("Profile load timeout")), 10000)
        );
        
        const userDoc = await Promise.race([profilePromise, timeoutPromise]) as any;
        
        if (userDoc.exists()) {
          const data = userDoc.data() as UserProfile;
          if (isAdminEmail && data.role !== 'owner') {
            const updated = { ...data, role: 'owner' as const };
            await setDoc(doc(db, 'users', firebaseUser.uid), updated);
            setProfile(updated);
          } else {
            setProfile(data);
          }
        } else {
          const newProfile: UserProfile = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            username: firebaseUser.email?.includes('@crushers.sys') 
              ? firebaseUser.email.split('@')[0] 
              : '',
            role: isAdminEmail ? 'owner' : 'pending',
          };
          await setDoc(doc(db, 'users', firebaseUser.uid), newProfile);
          setProfile(newProfile);
        }
      } catch (e: any) {
        console.error("Profile load error:", e);
        setError(e.message || "Failed to load user profile");
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider value={{ user, profile, loading, error } as any}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
