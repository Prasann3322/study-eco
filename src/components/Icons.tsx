import React from 'react';

export const ArcheryTarget = ({ className, size = 24 }: { className?: string, size?: number }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="1.5" 
    strokeLinecap="round" 
    strokeLinejoin="round" 
    className={`pointer-events-none ${className || ''}`}
  >
    {/* Main concentric rings - High contrast */}
    <circle cx="12" cy="12" r="10" strokeWidth="2" />
    <circle cx="12" cy="12" r="6" strokeWidth="2" />
    <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
    
    {/* Stylized Arrow hitting bullseye */}
    <path d="M12 12L20 4" strokeWidth="2.5" />
    <path d="M20 4L17 4" strokeWidth="2" />
    <path d="M20 4L20 7" strokeWidth="2" />
  </svg>
);
