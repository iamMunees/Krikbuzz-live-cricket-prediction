'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/services/apiClient';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const emailInvalid = emailTouched && !emailValid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    if (!email.trim() || !emailValid) {
      setErrorMsg('Please enter a valid email address.');
      emailRef.current?.focus();
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await login(email.trim(), password);
      router.push('/');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="card"
      style={{ maxWidth: '460px', width: '100%', margin: '1.5rem auto' }}
      aria-labelledby="login-heading"
    >
      <h1 id="login-heading" style={{ marginTop: 0 }}>
        Sign in to LiveCricket
      </h1>

      <form onSubmit={handleSubmit} aria-labelledby="login-heading" noValidate>
        <div className="field-group">
          <label htmlFor="login-email" className="field-label">
            Email address <span aria-hidden="true">*</span>
          </label>
          <input
            ref={emailRef}
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            required
            className="field-input"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            onBlur={() => setEmailTouched(true)}
            aria-invalid={emailInvalid ? 'true' : undefined}
            aria-describedby={emailInvalid ? 'login-email-error' : undefined}
          />
          {emailInvalid && (
            <p id="login-email-error" className="error-text" role="alert">
              Please enter a valid email address.
            </p>
          )}
        </div>

        <div className="field-group">
          <label htmlFor="login-password" className="field-label">
            Password <span aria-hidden="true">*</span>
          </label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              enterKeyHint="done"
              required
              className="field-input"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-describedby="login-toggle-warning"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
            <span id="login-toggle-warning" className="visually-hidden">
              Warning: showing the password displays it on the screen.
            </span>
          </div>
        </div>

        {errorMsg && (
          <p className="error-text" role="alert" style={{ marginBottom: '0.85rem' }}>
            {errorMsg}
          </p>
        )}

        <button type="submit" className="btn" style={{ width: '100%' }} disabled={submitting}>
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>

      <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
        New to LiveCricket?{' '}
        <Link href="/signup" style={{ color: 'var(--text-info)' }}>
          Create an account
        </Link>
      </p>
    </section>
  );
}
