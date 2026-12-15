import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, Check, Leaf, LockKeyhole, Mail, Store, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import type React from 'react';
import { api } from '../api';
import { apiError } from '../components/SocketBridge';
import { LanguageSelector } from '../components/LanguageSelector';
import { useAuth } from '../state/AuthContext';
import { translateStatic } from '../localization/translator';

const loginSchema = z.object({ email: z.string().email('Enter a valid email address'), password: z.string().min(1, 'Password is required') });
type LoginValues = z.infer<typeof loginSchema>;

const ownerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name'),
  email: z.string().email('Enter a valid email address'),
  mobile: z.string().trim().min(5, 'Enter a valid phone number'),
  password: z.string().min(12, 'Use at least 12 characters').regex(/[A-Z]/, 'Add an uppercase letter').regex(/[a-z]/, 'Add a lowercase letter').regex(/[0-9]/, 'Add a number'),
  businessName: z.string().trim().min(2, 'Enter your restaurant name'),
});
type OwnerValues = z.infer<typeof ownerSchema>;

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <main className="auth-page">
    <section className="auth-story">
      <div className="brand brand-light"><span className="brand-mark"><Leaf size={19} /></span> {translateStatic(" thyme")}<span className="brand-dot">{translateStatic(".")}</span></div>
      <div className="story-copy">
        <span className="eyebrow">{translateStatic("YOUR RESTAURANT, IN RHYTHM")}</span>
        <h1>{translateStatic("Good food.")}<br /><em>{translateStatic("Better flow.")}</em></h1>
        <p>{translateStatic("One calm, considered place to bring every part of your restaurant together.")}</p>
        <div className="story-badge"><span className="badge-check"><Check size={14} /></span> {translateStatic(" The little details, taken care of.")}</div>
      </div>
      <div className="story-bottom">{translateStatic("MADE FOR HOSPITALITY ")}<span>{translateStatic("© 2025 THYME")}</span></div>
    </section>
    <section className="auth-panel">
      <LanguageSelector className="auth-language-selector" />
      <div className="auth-card">
        <div className="auth-mobile-brand brand"><span className="brand-mark"><Leaf size={18} /></span> {translateStatic(" thyme")}<span className="brand-dot">{translateStatic(".")}</span></div>
        <span className="eyebrow">{title === 'Welcome back' ? translateStatic("GOOD TO SEE YOU") : translateStatic("LET’S GET YOU STARTED")}</span>
        <h2>{title}</h2>
        <p className="auth-subtitle">{subtitle}</p>
        {children}
      </div>
      <div className="auth-legal">{translateStatic("By continuing, you agree to our ")}<a href="#terms">{translateStatic("Terms")}</a> {translateStatic(" and ")}<a href="#privacy">{translateStatic("Privacy Policy")}</a>{translateStatic(".")}</div>
    </section>
  </main>;
}

export function LoginPage({ admin = false }: { admin?: boolean }) {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });
  const submit = handleSubmit(async (values) => {
    setError('');
    try {
      await api.post(admin ? '/platform/auth/login' : '/auth/login', values);
      const user = await refreshProfile();
      if (admin) navigate('/app/platform');
      else if (user.roles.includes('Customer')) {
        const { data: branches } = await api.get('/branches');
        const current = localStorage.getItem('restaurant_branch');
        const branch = branches.find((item: { id: string }) => item.id === current) ?? branches[0];
        if (branch) localStorage.setItem('restaurant_branch', branch.id);
        navigate(`/order?branch=${branch?.id ?? ''}`);
      } else navigate('/app');
    }
    catch (err) { setError(apiError(err)); }
  });
  return <AuthLayout title={admin ? 'Platform sign in' : 'Welcome back'} subtitle={admin ? 'Administrative access for the thyme. platform.' : 'Sign in to pick up right where you left off.'}>
    <form onSubmit={submit} className="auth-form">
      <label className="form-label">{translateStatic("Email address")}</label>
      <div className="input-wrap"><Mail size={17} /><input className={`form-control ${errors.email ? 'is-invalid' : ''}`} placeholder={translateStatic("you@restaurant.com")} autoComplete="email" {...register('email')} /></div>
      {errors.email && <div className="field-error">{errors.email.message}</div>}
      <div className="label-row"><label className="form-label">{translateStatic("Password")}</label><Link to="/forgot-password">{translateStatic("Forgot password?")}</Link></div>
      <div className="input-wrap"><LockKeyhole size={17} /><input className={`form-control ${errors.password ? 'is-invalid' : ''}`} type="password" placeholder={translateStatic("Enter your password")} autoComplete="current-password" {...register('password')} /></div>
      {errors.password && <div className="field-error">{errors.password.message}</div>}
      {error && <div className="alert alert-danger py-2 mt-3">{error}</div>}
      <button className="btn btn-forest w-100 mt-4" disabled={isSubmitting}>{isSubmitting ? translateStatic("Signing in…") : <>{translateStatic("Sign in ")}<ArrowRight size={17} /></>}</button>
    </form>
    {!admin && <div className="auth-switch">{translateStatic("New to thyme? ")}<Link to="/register">{translateStatic("Create an account ")}<ArrowRight size={14} /></Link></div>}
    {admin && <div className="auth-switch"><Link to="/login"><ArrowLeft size={14} /> {translateStatic(" Back to restaurant sign in")}</Link></div>}
    {!admin && <div className="auth-switch"><Link to="/platform/login">{translateStatic("Platform administrator sign in")}</Link></div>}
  </AuthLayout>;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<OwnerValues>({ resolver: zodResolver(ownerSchema) });
  const submit = handleSubmit(async (values) => {
    setError('');
    try { await api.post('/auth/register', values); await refreshProfile(); navigate('/app'); }
    catch (err) { setError(apiError(err)); }
  });
  return <AuthLayout title="A fresh start" subtitle="Let’s set up your restaurant’s home base.">
    <form onSubmit={submit} className="auth-form">
      <div className="form-grid">
        <Field label="Your name" icon={<UserRound size={16} />} error={errors.fullName?.message}><input className="form-control" placeholder={translateStatic("Alex Morgan")} autoComplete="name" {...register('fullName')} /></Field>
        <Field label="Restaurant name" icon={<Store size={16} />} error={errors.businessName?.message}><input className="form-control" placeholder={translateStatic("The Green Table")} {...register('businessName')} /></Field>
      </div>
      <Field label="Work email" icon={<Mail size={16} />} error={errors.email?.message}><input className="form-control" placeholder={translateStatic("you@restaurant.com")} autoComplete="email" {...register('email')} /></Field>
      <Field label="Mobile number" error={errors.mobile?.message}><input className="form-control" placeholder={translateStatic("+1 555 000 0000")} autoComplete="tel" {...register('mobile')} /></Field>
      <Field label="Create a password" icon={<LockKeyhole size={16} />} error={errors.password?.message}><input className="form-control" type="password" placeholder={translateStatic("At least 12 characters")} autoComplete="new-password" {...register('password')} /></Field>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <button className="btn btn-forest w-100 mt-2" disabled={isSubmitting}>{isSubmitting ? translateStatic("Creating your workspace…") : <>{translateStatic("Create your workspace ")}<ArrowRight size={17} /></>}</button>
    </form>
    <div className="auth-switch"><Link to="/login"><ArrowLeft size={14} /> {translateStatic(" Back to sign in")}</Link><span>{translateStatic("Already a member?")}</span></div>
  </AuthLayout>;
}

export function CustomerRegisterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const dataSpace = params.get('branch') ?? '';
  const [error, setError] = useState('');
  const schema = z.object({
    fullName: z.string().trim().min(2),
    email: z.string().email(),
    password: z.string().min(12).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
  });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (values) => {
    setError('');
    if (!z.string().guid().safeParse(dataSpace).success) { setError('Open this page from a restaurant’s QR menu to choose its location.'); return; }
    try {
      localStorage.setItem('restaurant_branch', dataSpace);
      await api.post('/auth/customer/register', { ...values, dataSpace });
      await refreshProfile();
      navigate(`/order?branch=${dataSpace}`);
    } catch (err) { setError(apiError(err)); }
  });
  return <AuthLayout title="A seat at the table" subtitle="Create an account to send your order straight to the kitchen.">
    <form className="auth-form" onSubmit={submit}>
      <Field label="Your name" icon={<UserRound size={16} />} error={errors.fullName?.message}><input className="form-control" autoComplete="name" {...register('fullName')} /></Field>
      <Field label="Email address" icon={<Mail size={16} />} error={errors.email?.message}><input className="form-control" type="email" autoComplete="email" {...register('email')} /></Field>
      <Field label="Create a password" icon={<LockKeyhole size={16} />} error={errors.password?.message}><input className="form-control" type="password" autoComplete="new-password" {...register('password')} /></Field>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <button className="btn btn-forest w-100" disabled={isSubmitting}>{isSubmitting ? translateStatic("Setting your place…") : <>{translateStatic("Create customer account ")}<ArrowRight size={17} /></>}</button>
    </form>
    <div className="auth-switch"><Link to={`/order?branch=${dataSpace}`}><ArrowLeft size={14} /> {translateStatic(" Back to the menu")}</Link></div>
  </AuthLayout>;
}

function Field({ label, icon, error, children }: { label: string; icon?: React.ReactNode; error?: string; children: React.ReactNode }) {
  return <div className="field-group"><label className="form-label">{label}</label><div className={`input-wrap ${error ? 'has-error' : ''}`}>{icon}{children}</div>{error && <div className="field-error">{error}</div>}</div>;
}

export function PasswordHelpPage({ mode }: { mode: 'forgot' | 'reset' }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const schema = z.object({ email: z.string().email().optional(), password: z.string().min(12).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/).optional() })
    .superRefine((values, context) => {
      if (mode === 'forgot' && !values.email) context.addIssue({ code: 'custom', path: ['email'], message: 'Enter a valid email address' });
      if (mode === 'reset' && !values.password) context.addIssue({ code: 'custom', path: ['password'], message: 'Use at least 12 characters with upper, lower, and numeric characters' });
    });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<{ email?: string; password?: string }>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (values) => {
    setError(''); setMessage('');
    try {
      if (mode === 'forgot') await api.post('/auth/forgot-password', values);
      else await api.post('/auth/reset-password', { token: params.get('token'), password: values.password });
      setMessage(mode === 'forgot' ? 'If that account exists, we’ve sent password reset instructions.' : 'Your password has been updated.');
      if (mode === 'reset') setTimeout(() => navigate('/login'), 1400);
    } catch (err) { setError(apiError(err)); }
  });
  return <AuthLayout title={mode === 'forgot' ? 'Reset your password' : 'Choose a new password'} subtitle={mode === 'forgot' ? 'We’ll send you a link to get back into your account.' : 'Use at least 12 characters, including upper, lower, and numeric characters.'}>
    <form className="auth-form" onSubmit={submit}>
      {mode === 'forgot' ? <Field label="Email address" icon={<Mail size={16} />} error={errors.email?.message}><input className="form-control" type="email" placeholder={translateStatic("you@restaurant.com")} {...register('email')} /></Field>
        : <Field label="New password" icon={<LockKeyhole size={16} />} error={errors.password?.message}><input className="form-control" type="password" autoComplete="new-password" {...register('password')} /></Field>}
      {error && <div className="alert alert-danger py-2">{error}</div>}
      {message && <div className="alert alert-success py-2">{message}</div>}
      <button className="btn btn-forest w-100 mt-3" disabled={isSubmitting}>{isSubmitting ? translateStatic("Please wait…") : translateStatic("Continue")} <ArrowRight size={17} /></button>
    </form>
    <div className="auth-switch"><Link to="/login"><ArrowLeft size={14} /> {translateStatic(" Back to sign in")}</Link></div>
  </AuthLayout>;
}
