'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useUser } from '@/context/UserContext';
import { FileText, Check, Share2 } from 'lucide-react';
interface NavbarProps {
  documentTitle?: string;
  onTitleChange?: (newTitle: string) => void;
  saveStatus?: 'saved' | 'saving' | 'error' | 'unsaved';
  onShareClick?: () => void;
  canEdit?: boolean;
  sharesCount?: number;
}

export default function Navbar({
  documentTitle,
  onTitleChange,
  saveStatus,
  onShareClick,
  canEdit = true,
  sharesCount = 0,
}: NavbarProps) {
  const { currentUser, logout } = useUser();
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(documentTitle || '');

  const handleTitleSubmit = () => {
    setIsEditingTitle(false);
    if (onTitleChange && tempTitle.trim() && tempTitle !== documentTitle) {
      onTitleChange(tempTitle.trim());
    } else {
      setTempTitle(documentTitle || '');
    }
  };

  return (
    <header
      className="app-navbar"
      style={{
        height: 'var(--header-height)',
        background: '#ffffff',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 20px',
        position: 'relative',
        zIndex: 60,
      }}
    >
      {/* Left: Brand or Document Title */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <Link
          onClick={(e) => {
            if (saveStatus && saveStatus !== 'saved') {
              e.preventDefault();
              alert('Wait for your edits to save before leaving.');
            }
          }}
          aria-label="DocSync"
          href="/"
          style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}
        >
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: 'var(--radius-md)',
              background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 2px 6px rgba(79, 70, 229, 0.3)',
            }}
          >
            <FileText size={18} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span
              style={{
                fontWeight: 700,
                fontSize: '16px',
                color: 'var(--text-main)',
                letterSpacing: '-0.02em',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              DocSync
            </span>
          </div>
        </Link>

        {documentTitle !== undefined && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              borderLeft: '1px solid var(--border-subtle)',
              paddingLeft: '16px',
            }}
          >
            {isEditingTitle && canEdit ? (
              <input
                type="text"
                aria-label="Document title"
                maxLength={160}
                value={tempTitle}
                onChange={(e) => setTempTitle(e.target.value)}
                onBlur={handleTitleSubmit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTitleSubmit();
                  if (e.key === 'Escape') {
                    setTempTitle(documentTitle);
                    setIsEditingTitle(false);
                  }
                }}
                autoFocus
                style={{
                  fontSize: '15px',
                  fontWeight: 600,
                  padding: '4px 8px',
                  border: '1px solid var(--border-focus)',
                  borderRadius: 'var(--radius-sm)',
                  outline: 'none',
                  width: 'min(220px,40vw)',
                }}
              />
            ) : (
              <div
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.click();
                }}
                onClick={() => {
                  if (canEdit) {
                    setTempTitle(documentTitle);
                    setIsEditingTitle(true);
                  }
                }}
                title={canEdit ? 'Click to rename document' : 'View only'}
                style={{
                  fontSize: '15px',
                  fontWeight: 600,
                  color: 'var(--text-main)',
                  cursor: canEdit ? 'pointer' : 'default',
                  padding: '4px 6px',
                  borderRadius: 'var(--radius-sm)',
                  transition: 'background-color 0.15s',
                }}
              >
                {documentTitle || 'Untitled document'}
              </div>
            )}

            {/* Save Status Indicator */}
            {saveStatus && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--text-muted)',
                }}
              >
                {saveStatus === 'saving' && (
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      color: 'var(--primary)',
                    }}
                  >
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: 'var(--primary)',
                        animation: 'pulseGlow 1s infinite',
                      }}
                    />
                    Saving...
                  </span>
                )}
                {saveStatus === 'saved' && (
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      color: 'var(--success)',
                    }}
                  >
                    <Check size={14} />
                    Saved
                  </span>
                )}
                {saveStatus === 'unsaved' && (
                  <span style={{ color: 'var(--warning)' }}>Unsaved changes</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Actions & Account */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        {onShareClick && (
          <button
            onClick={onShareClick}
            className="btn btn-primary"
            style={{ padding: '6px 14px', fontSize: '13px' }}
          >
            <Share2 size={15} />
            Share
            {sharesCount > 0 && (
              <span
                style={{
                  background: 'rgba(255, 255, 255, 0.25)',
                  padding: '1px 6px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '11px',
                  marginLeft: '2px',
                }}
              >
                {sharesCount}
              </span>
            )}
          </button>
        )}

        <div style={{ position: 'relative' }}>
          <button
            aria-label="Account"
            aria-expanded={userDropdownOpen}
            className="avatar-badge"
            style={{ background: currentUser.color, border: 0, cursor: 'pointer' }}
            onClick={() => setUserDropdownOpen(!userDropdownOpen)}
          >
            {currentUser.avatar}
          </button>
          {userDropdownOpen && (
            <div className="account-menu">
              <strong>{currentUser.name}</strong>
              <p>{currentUser.email}</p>
              <button className="btn btn-ghost" onClick={logout}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
