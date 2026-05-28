import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { usePlants } from './PlantProvider';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function PlantBadge({ plantId, name }: { plantId: string, name: string }) {
  const { getPlantStyle, plants } = usePlants();
  const style = getPlantStyle(plantId);
  const isHex = style.startsWith('#');
  
  return (
    <span 
      className={cn("px-2 py-0.5 rounded-full text-[10px] font-black border", !isHex && style)}
      style={isHex ? { backgroundColor: `${style}20`, color: style, borderColor: `${style}40` } : {}}
    >
      {name}
    </span>
  );
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
};

export function Button({ 
  className, 
  variant = 'primary', 
  size = 'md', 
  children,
  ...props 
}: ButtonProps) {
  const variants = {
    primary: 'bg-brand-primary text-white hover:bg-opacity-90',
    secondary: 'bg-brand-accent text-white hover:bg-opacity-90',
    outline: 'border-2 border-brand-primary text-brand-primary hover:bg-brand-primary hover:text-white',
    ghost: 'text-brand-primary hover:bg-brand-bg',
    danger: 'bg-red-600 text-white hover:bg-red-700',
  };
  
  const sizes = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2',
    lg: 'px-6 py-3 text-lg',
  };

  return (
    <button 
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium transition-all focus:outline-none disabled:opacity-50 disabled:pointer-events-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ className, children, ...props }: { className?: string, children: React.ReactNode, [key: string]: any }) {
  return (
    <div className={cn('bg-white rounded-xl card-shadow p-6', className)} {...props}>
      {children}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input 
      className={cn(
        'w-full bg-brand-bg border-0 rounded-lg px-4 py-2 text-brand-primary focus:ring-2 focus:ring-brand-primary outline-none transition-all placeholder:text-gray-400',
        className
      )}
      {...props}
    />
  );
}

export function Label({ children, className }: { children: React.ReactNode, className?: string }) {
  return (
    <label className={cn('block text-sm font-semibold text-gray-500 mb-1', className)}>
      {children}
    </label>
  );
}

// Unified Table Components
export function Table({ className, children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto bg-white rounded-xl shadow-sm border border-slate-200">
      <table className={cn("w-full text-right text-sm border-collapse", className)} {...props}>
        {children}
      </table>
    </div>
  );
}

export function Thead({ className, children, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead className={cn("bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold", className)} {...props}>
      {children}
    </thead>
  );
}

export function Tbody({ className, children, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody className={cn("divide-y divide-slate-100", className)} {...props}>
      {children}
    </tbody>
  );
}

export function Tr({ className, children, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={cn("hover:bg-slate-50/50 transition-colors group", className)} {...props}>
      {children}
    </tr>
  );
}

export function Th({ className, children, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th className={cn("px-4 py-3 align-middle font-semibold text-slate-600 whitespace-nowrap", className)} {...props}>
      {children}
    </th>
  );
}

export function Td({ className, children, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn("px-4 py-3 align-middle text-slate-800", className)} {...props}>
      {children}
    </td>
  );
}
