'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/services/apiClient';

export default function SignupPage() {
  const router = useRouter();
  const { signup } = useAuth();
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const emailInvalid = emailTouched && !emailValid;

  const passwordStrong =
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password);

  const passwordInvalid = passwordTouched && !passwordStrong;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    setPasswordTouched(true);

    if (!name.trim()) {
      setErrorMsg('Please enter your full name.');
      nameRef.current?.focus();
      return;
    }
    if (!emailValid) {
      setErrorMsg('Please enter a valid email address.');
      emailRef.current?.focus();
      return;
    }
    if (!passwordStrong) {
      setErrorMsg('Please enter a password meeting all complexity requirements.');
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await signup(name.trim(), email.trim(), password);
      router.push('/');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create account right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="card"
      style={{ maxWidth: '460px', width: '100%', margin: '1.5rem auto' }}
      aria-labelledby="signup-heading"
    >
      <h1 id="signup-heading" style={{ marginTop: 0 }}>
        Create your LiveCricket account
      </h1>

      <form onSubmit={handleSubmit} aria-labelledby="signup-heading" noValidate>
        <div className="field-group">
          <label htmlFor="signup-name" className="field-label">
            Full name <span aria-hidden="true">*</span>
          </label>
          <input
            ref={nameRef}
            id="signup-name"
            name="name"
            type="text"
            autoComplete="name"
            enterKeyHint="next"
            required
            className="field-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
          />
        </div>

        <div className="field-group">
          <label htmlFor="signup-email" className="field-label">
            Email address <span aria-hidden="true">*</span>
          </label>
          <input
            ref={emailRef}
            id="signup-email"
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
            aria-describedby={emailInvalid ? 'signup-email-error' : undefined}
          />
          {emailInvalid && (
            <p id="signup-email-error" className="error-text" role="alert">
              Please enter a valid email address.
            </p>
          )}
        </div>

        <div className="field-group">
          <label htmlFor="signup-password" className="field-label">
            Password <span aria-hidden="true">*</span>
          </label>
          <span id="signup-pwd-hint" className="field-hint">
            At least 8 characters with uppercase, lowercase, number, and special symbol.
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              ref={passwordRef}
              id="signup-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              enterKeyHint="done"
              required
              minLength={8}
              className="field-input"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              onBlur={() => setPasswordTouched(true)}
              aria-invalid={passwordInvalid ? 'true' : undefined}
              aria-describedby={
                passwordInvalid ? 'signup-pwd-error signup-pwd-hint' : 'signup-pwd-hint'
              }
            />
            <button
              type="button"
              className="btn btn-secondary"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-describedby="signup-toggle-warning"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
            <span id="signup-toggle-warning" className="visually-hidden">
              Warning: showing the password displays it on the screen.
            </span>
          </div>
          {passwordInvalid && (
            <p id="signup-pwd-error" className="error-text" role="alert">
              Password does not meet complexity requirements yet.
            </p>
          )}
        </div>

        {errorMsg && (
          <p className="error-text" role="alert" style={{ marginBottom: '0.85rem' }}>
            {errorMsg}
          </p>
        )}

        <button type="submit" className="btn" style={{ width: '100%' }} disabled={submitting}>
          {submitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
        Already have an account?{' '}
        <Link href="/login" style={{ color: 'var(--text-info)' }}>
          Sign in
        </Link>
      </p>
    </section>
  );
}
