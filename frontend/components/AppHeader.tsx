'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, BellOff, LogOut, Menu, Radio, Shield, WifiOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMatch } from '@/contexts/MatchContext';
import { API_BASE } from '@/services/apiClient';
import {
  getNotificationPermission,
  isWebPushSupported,
  isWicketAlertsUserEnabled,
  registerAppServiceWorker,
  requestWicketNotificationPermission,
  setWicketAlertsUserEnabled,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type WicketNotificationPermission,
} from '@/services/notifications';

const NAV_ITEMS = [
  { href: '/', label: 'Live Match' },
  { href: '/predictions', label: 'Predictions' },
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/chat', label: 'Chat' },
  { href: '/profile', label: 'Profile' },
] as const;

export function AppHeader() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { selectedFixture } = useMatch();
  const [notifPermission, setNotifPermission] = useState<WicketNotificationPermission>('default');
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(true);
  const [pushSupported, setPushSupported] = useState<boolean>(false);
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [isWide, setIsWide] = useState<boolean>(true);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);

  const headerRef = useRef<HTMLElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const prevWidthRef = useRef<number>(0);

  const brandSubText = selectedFixture
    ? `${selectedFixture.competition ?? 'T20 Match'} · ${selectedFixture.shortTitle ?? selectedFixture.id}`
    : 'Real-Time Match Center';

  useEffect(() => {
    void registerAppServiceWorker();
    setNotifPermission(getNotificationPermission());
    setAlertsEnabled(isWicketAlertsUserEnabled());
    setPushSupported(isWebPushSupported());
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (notifPermission === 'granted' && alertsEnabled && isWebPushSupported()) {
      void subscribeToWebPush(API_BASE, selectedFixture?.id ?? 'demo').then((ok) => {
        setPushSubscribed(ok);
      });
    } else {
      setPushSubscribed(false);
    }
  }, [notifPermission, alertsEnabled, selectedFixture?.id]);

  // Measure whether the header fits inline; otherwise switch smoothly to an anchored native popover menu.
  useEffect(() => {
    const headerEl = headerRef.current;
    const innerEl = innerRef.current;
    const menuEl = menuRef.current;
    if (!headerEl || !innerEl || !menuEl) return;

    const evaluateLayout = () => {
      const currentWidth = headerEl.clientWidth;
      const shouldBeWide = currentWidth >= 1260;

      const popoverApi = menuEl as unknown as {
        matches?: (sel: string) => boolean;
        hidePopover?: () => void;
      };

      if (shouldBeWide) {
        if (popoverApi.matches?.(':popover-open')) {
          popoverApi.hidePopover?.();
        }
        menuEl.removeAttribute('popover');
        setMenuOpen(false);
        setIsWide(true);
      } else {
        menuEl.setAttribute('popover', 'auto');
        setIsWide(false);
      }
      prevWidthRef.current = currentWidth;
    };

    evaluateLayout();

    const observer = new ResizeObserver(() => {
      evaluateLayout();
    });
    observer.observe(headerEl);

    const handleToggle = (e: Event) => {
      const toggleEvent = e as unknown as { newState?: string };
      setMenuOpen(toggleEvent.newState === 'open');
    };
    menuEl.addEventListener('toggle', handleToggle);

    return () => {
      observer.disconnect();
      menuEl.removeEventListener('toggle', handleToggle);
    };
  }, []);

  // Close mobile popover when route changes.
  useEffect(() => {
    const menuEl = menuRef.current as unknown as {
      matches?: (sel: string) => boolean;
      hidePopover?: () => void;
    } | null;
    if (menuEl?.matches?.(':popover-open')) {
      menuEl.hidePopover?.();
    }
  }, [pathname]);

  const handleAlertsClick = async () => {
    setAlertNotice(null);

    if (notifPermission === 'unsupported') {
      setAlertNotice(
        'Desktop alerts are unavailable in this browser; in-tab wicket banners stay active (closed-app push is not enabled).',
      );
      return;
    }

    if (notifPermission === 'denied') {
      setAlertNotice(
        'Browser notifications are blocked in site settings. Enable permission in the address bar for in-tab wicket alerts.',
      );
      return;
    }

    if (notifPermission === 'granted') {
      const next = !alertsEnabled;
      setAlertsEnabled(next);
      setWicketAlertsUserEnabled(next);
      if (next) {
        const ok = await subscribeToWebPush(API_BASE, selectedFixture?.id ?? 'demo');
        setPushSubscribed(ok);
      } else {
        setPushSubscribed(false);
        await unsubscribeFromWebPush(API_BASE);
      }
      return;
    }

    const perm = await requestWicketNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      setAlertsEnabled(true);
      const ok = await subscribeToWebPush(API_BASE, selectedFixture?.id ?? 'demo');
      setPushSubscribed(ok);
    } else if (perm === 'denied') {
      setAlertNotice(
        'Notifications blocked in browser settings; in-tab wicket banners remain active while this tab is open.',
      );
    }
  };

  const alertsButtonText =
    notifPermission === 'unsupported'
      ? 'Tab Alerts'
      : notifPermission === 'denied'
        ? 'Alerts Blocked'
        : notifPermission === 'granted'
          ? alertsEnabled
            ? pushSubscribed
              ? 'Push Alerts On'
              : 'Tab Alerts On'
            : 'Alerts Off'
          : pushSupported
            ? 'Enable Push Alerts'
            : 'Enable Tab Alerts';

  const alertsAriaPressed =
    notifPermission === 'granted' ? alertsEnabled : notifPermission === 'default' ? false : undefined;

  return (
    <header ref={headerRef} className={isWide ? 'site-header is-wide' : 'site-header'}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>
      <div ref={innerRef} className="header-inner">
        <div className="brand-wrap">
          <Link href="/" className="brand-title">
            <Radio size={20} aria-hidden="true" color="#059669" />
            <span>LiveCricket</span>
          </Link>
          {!isOnline ? (
            <span className="badge badge-warn">
              <WifiOff size={12} aria-hidden="true" />
              <span>OFFLINE PWA</span>
            </span>
          ) : selectedFixture?.status === 'UPCOMING' ? (
            <span className="badge badge-warn">UPCOMING</span>
          ) : (
            <span className="badge badge-live">LIVE</span>
          )}
          <span className="brand-sub">{brandSubText}</span>
        </div>

        <nav className="site-nav" aria-label="Primary">
          <div className="header-controls">
            {!isWide && (
              <button
                type="button"
                className={
                  notifPermission === 'granted' && alertsEnabled
                    ? 'btn btn-secondary badge-live'
                    : 'btn btn-secondary'
                }
                style={{ minHeight: '44px', padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}
                onClick={() => void handleAlertsClick()}
                aria-pressed={alertsAriaPressed}
                aria-label={alertsButtonText}
              >
                {notifPermission === 'granted' && !alertsEnabled ? (
                  <BellOff size={15} aria-hidden="true" />
                ) : (
                  <Bell size={15} aria-hidden="true" />
                )}
                <span className="visually-hidden">{alertsButtonText}</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary menu-button"
              popoverTarget="site-menu"
              popoverTargetAction="toggle"
              onClick={() => {
                // Fallback only for browsers lacking native Popover API support.
                if (typeof HTMLElement !== 'undefined' && !Object.hasOwn(HTMLElement.prototype, 'popover')) {
                  setMenuOpen((prev) => !prev);
                }
              }}
              aria-controls="site-menu"
              aria-expanded={menuOpen}
            >
              <Menu size={17} aria-hidden="true" />
              <span>Menu</span>
            </button>
          </div>

          <div
            ref={menuRef}
            id="site-menu"
            className="site-menu"
            data-open={!isWide && menuOpen ? 'true' : undefined}
          >
            <ul className="site-menu-links" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="nav-link"
                    aria-current={pathname === item.href ? 'page' : undefined}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              {user?.role === 'admin' && (
                <li>
                  <Link
                    href="/admin"
                    className="nav-link"
                    aria-current={pathname === '/admin' ? 'page' : undefined}
                  >
                    Admin
                  </Link>
                </li>
              )}
            </ul>

            <div className="site-menu-meta">
              <span className="badge" aria-label={`Current role ${user?.role ?? 'guest'}`}>
                <Shield size={13} aria-hidden="true" />
                <span>Role: {user?.role ?? 'guest'}</span>
              </span>

              <button
                type="button"
                className={
                  notifPermission === 'granted' && alertsEnabled
                    ? 'btn btn-secondary badge-live'
                    : 'btn btn-secondary'
                }
                style={{ minHeight: '38px', padding: '0.3rem 0.65rem', fontSize: '0.8rem' }}
                onClick={() => void handleAlertsClick()}
                aria-pressed={alertsAriaPressed}
                aria-label={alertsButtonText}
              >
                {notifPermission === 'granted' && !alertsEnabled ? (
                  <BellOff size={15} aria-hidden="true" />
                ) : (
                  <Bell size={15} aria-hidden="true" />
                )}
                <span>{alertsButtonText}</span>
              </button>

              {user ? (
                <>
                  <span className="badge badge-live" aria-label={`Signed in as ${user.name}`}>
                    {user.name}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: '38px', padding: '0.3rem 0.65rem', fontSize: '0.8rem' }}
                    onClick={logout}
                    aria-label="Log out"
                  >
                    <LogOut size={15} aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </>
              ) : (
                <>
                  <Link href="/login" className="nav-link">
                    Sign in
                  </Link>
                  <Link href="/signup" className="nav-link">
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </div>
        </nav>
      </div>

      {alertNotice && (
        <div
          role="status"
          style={{
            maxWidth: '1520px',
            margin: '0 auto',
            padding: '0 1rem 0.55rem',
            fontSize: '0.8rem',
            color: 'var(--text-warn)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <span>{alertNotice}</span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: '32px', padding: '0.15rem 0.5rem', fontSize: '0.75rem' }}
            onClick={() => setAlertNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}
    </header>
  );
}
