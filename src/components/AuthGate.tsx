import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, WifiOff } from 'lucide-react';

interface AuthGateProps {
  configured: boolean;
  isOnline: boolean;
  onLogin: (password: string) => Promise<void>;
}

export function AuthGate({ configured, isOnline, onLogin }: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Masukkan password pribadi Anda.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center px-5 py-10 safe-top">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center space-y-2">
          <div className="relative w-16 h-16 mx-auto">
            <img
              src="/icons/icon-192.png"
              alt="Logo Beatchis"
              width={64}
              height={64}
              className="w-16 h-16 rounded-[18px] shadow-md object-cover block"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center shadow-sm border"
              style={{
                backgroundColor: 'var(--ios-card)',
                borderColor: 'var(--ios-card-border)',
                color: 'var(--ios-blue)',
              }}
            >
              <Lock size={12} strokeWidth={2.5} />
            </span>
          </div>
          <h1 className="text-[28px] font-bold tracking-tight">Beatchis</h1>
          <p className="text-[14px]" style={{ color: 'var(--ios-secondary)' }}>
            Akses terkunci khusus pemilik. Data tersinkron ke Cloudflare D1.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="ios-card p-4 space-y-3.5">
          {!isOnline && (
            <div
              className="p-2.5 rounded-xl text-[12px] flex items-center gap-2"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-orange)' }}
            >
              <WifiOff size={15} className="shrink-0" />
              <span>Sedang offline. Login online diperlukan minimal sekali di perangkat ini.</span>
            </div>
          )}

          {!configured && (
            <div
              className="p-2.5 rounded-xl text-[12px]"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
            >
              Server belum memiliki <code>ADMIN_PASSWORD</code> dan <code>AUTH_SECRET</code>.
            </div>
          )}

          <div>
            <label
              htmlFor="auth-password"
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: 'var(--ios-secondary)' }}
            >
              Password Akses
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan password pribadi"
              className="ios-input"
              disabled={submitting || !isOnline}
            />
          </div>

          {error && (
            <p role="alert" className="text-[13px] font-medium" style={{ color: 'var(--ios-red)' }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !isOnline}
            className="w-full py-3 rounded-xl btn-primary font-semibold text-[15px] flex items-center justify-center gap-2 active:opacity-80 disabled:opacity-50"
          >
            <ShieldCheck size={18} />
            {submitting ? 'Memverifikasi...' : 'Buka Aplikasi'}
          </button>
        </form>
      </div>
    </div>
  );
}
