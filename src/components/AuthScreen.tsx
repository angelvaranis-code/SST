import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, LogOut, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { motion } from 'motion/react';
import { BrandLogo } from './BrandLogo';
import { UserAccount } from '../types';
import { changeOwnPasswordClient, fetchBootstrapStatus } from '../services/authClient';

export const SplashLoader: React.FC = () => (
  <div className="min-h-screen bg-[#30343B] flex flex-col items-center justify-center p-6 text-center select-none">
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.55, ease: 'easeOut' }}
      className="flex flex-col items-center"
    >
      <BrandLogo size="lg" />
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.2 }}
        className="mt-3.5 inline-flex items-center gap-1.5 tracking-[0.22em] uppercase text-xs sm:text-sm"
      >
        <span className="text-[#D3D6DB] font-medium">by</span>
        <span className="text-[#E31B36] font-display font-extrabold tracking-[0.24em] drop-shadow-[0_0_12px_rgba(200,16,46,0.45)]">
          MOVELPRO
        </span>
      </motion.div>
    </motion.div>

    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4, delay: 0.3 }}
      className="mt-8 w-52 h-1 rounded-full bg-[#454B54] overflow-hidden"
    >
      <motion.div
        initial={{ x: '-100%' }}
        animate={{ x: '100%' }}
        transition={{ duration: 1.25, repeat: Infinity, ease: 'easeInOut' }}
        className="h-full w-1/2 bg-[#C8102E] rounded-full"
      />
    </motion.div>
  </div>
);

interface AuthScreenProps {
  onSignIn: (username: string, password: string) => Promise<void>;
  onBootstrapAdmin?: (password: string) => Promise<void>;
  errorMsg: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  onBootstrapAdmin,
  errorMsg,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [setupMode, setSetupMode] = useState(false);
  const [adminPass, setAdminPass] = useState('');
  const [adminConfirm, setAdminConfirm] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchBootstrapStatus().then((status) => {
      if (!mounted) return;
      setNeedsBootstrap(status.needsAdminBootstrap);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setSigningIn(true);
    try {
      await onSignIn(username, password);
    } finally {
      setSigningIn(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn || !onBootstrapAdmin) return;
    setSetupError(null);
    if (adminPass.length < 6) {
      setSetupError('La contraseña de administrador debe tener al menos 6 caracteres.');
      return;
    }
    if (adminPass !== adminConfirm) {
      setSetupError('Las contraseñas no coinciden.');
      return;
    }
    setSigningIn(true);
    try {
      await onBootstrapAdmin(adminPass);
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#30343B] text-white flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="w-full max-w-[400px] flex flex-col items-center gap-7"
      >
        <div className="flex flex-col items-center gap-1.5">
          <BrandLogo size="lg" />
          <span className="text-[11px] tracking-[0.22em] uppercase text-[#D3D6DB]">
            by <strong className="text-[#E31B36] font-extrabold">MOVELPRO</strong>
          </span>
        </div>

        {needsBootstrap && setupMode && onBootstrapAdmin ? (
          <form
            onSubmit={handleBootstrapSubmit}
            className="w-full rounded-3xl bg-[#3B4048] border border-[#C8102E]/60 p-6 sm:p-7 shadow-[0_20px_50px_rgba(0,0,0,0.45)] space-y-5"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#C8102E]/20 border border-[#C8102E]/50 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Activación inicial de ADMIN
                </h2>
                <p className="text-xs text-[#D3D6DB] mt-0.5 leading-relaxed">
                  Define la contraseña para la cuenta principal <strong className="text-white">ADMIN</strong> (SUPER_ADMIN). Este paso se bloquea automáticamente al completarse.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D3D6DB] mb-1.5">
                  Usuario
                </label>
                <input
                  type="text"
                  readOnly
                  value="ADMIN"
                  className="w-full rounded-2xl bg-[#30343B] border border-[#626A75] px-4 py-3 text-sm font-mono-data font-bold text-[#E31B36] opacity-90"
                />
              </div>

              <div>
                <label
                  htmlFor="bootstrap-admin-password"
                  className="block text-xs font-semibold text-[#D3D6DB] mb-1.5"
                >
                  Contraseña de administrador (mín. 6 caracteres)
                </label>
                <input
                  id="bootstrap-admin-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={adminPass}
                  onChange={(e) => setAdminPass(e.target.value)}
                  placeholder="Ingresa la contraseña inicial"
                  className="w-full rounded-2xl bg-[#30343B] border border-[#626A75] px-4 py-3 text-sm text-white placeholder:text-[#D3D6DB]/55 focus:outline-none focus:border-[#E31B36] transition"
                />
              </div>

              <div>
                <label
                  htmlFor="bootstrap-admin-confirm"
                  className="block text-xs font-semibold text-[#D3D6DB] mb-1.5"
                >
                  Confirmar contraseña
                </label>
                <input
                  id="bootstrap-admin-confirm"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={adminConfirm}
                  onChange={(e) => setAdminConfirm(e.target.value)}
                  placeholder="Repite la contraseña"
                  className="w-full rounded-2xl bg-[#30343B] border border-[#626A75] px-4 py-3 text-sm text-white placeholder:text-[#D3D6DB]/55 focus:outline-none focus:border-[#E31B36] transition"
                />
              </div>
            </div>

            {(setupError || errorMsg) && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FF5C70]/15 border border-[#FF5C70]/50 px-4 py-3 text-xs font-medium text-[#FF5C70] text-center"
              >
                {setupError || errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={signingIn}
                className="w-full min-h-[50px] rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] text-white font-extrabold text-sm tracking-wide px-5 py-3 active:scale-[0.99] transition disabled:opacity-60 shadow-lg"
              >
                {signingIn ? 'ACTIVANDO ADMIN...' : 'ACTIVAR Y ENTRAR'}
              </button>
              <button
                type="button"
                onClick={() => setSetupMode(false)}
                className="w-full py-2 text-xs text-[#D3D6DB] hover:text-white transition"
              >
                Ya tengo cuenta, ir a iniciar sesión
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="w-full rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 sm:p-7 shadow-[0_20px_50px_rgba(0,0,0,0.45)] space-y-5"
          >
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-semibold text-[#D3D6DB] mb-1.5"
                >
                  Usuario
                </label>
                <input
                  id="login-username"
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="characters"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ingresa tu usuario"
                  className="w-full rounded-2xl bg-[#30343B] border border-[#626A75] px-4 py-3 text-sm text-white placeholder:text-[#D3D6DB]/55 focus:outline-none focus:border-[#E31B36] transition"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-[#D3D6DB] mb-1.5"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresa tu contraseña"
                    className="w-full rounded-2xl bg-[#30343B] border border-[#626A75] pl-4 pr-12 py-3 text-sm text-white placeholder:text-[#D3D6DB]/55 focus:outline-none focus:border-[#E31B36] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label="Mostrar u ocultar contraseña"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-xl text-[#D3D6DB] hover:text-white transition"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FF5C70]/15 border border-[#FF5C70]/50 px-4 py-3 text-xs font-medium text-[#FF5C70] text-center"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="w-full min-h-[50px] rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] text-white font-extrabold text-sm tracking-wide px-5 py-3 active:scale-[0.99] transition disabled:opacity-60 shadow-lg"
            >
              {signingIn ? 'VERIFICANDO...' : 'INICIAR SESIÓN'}
            </button>

            {needsBootstrap && onBootstrapAdmin && (
              <button
                type="button"
                onClick={() => setSetupMode(true)}
                className="w-full py-1.5 text-xs text-[#E31B36] hover:underline transition"
              >
                Configurar contraseña inicial de ADMIN
              </button>
            )}
          </form>
        )}
      </motion.div>
    </div>
  );
};

interface PendingAccessScreenProps {
  account: UserAccount;
  onSignOut: () => Promise<void>;
}

export const PendingAccessScreen: React.FC<PendingAccessScreenProps> = ({ account, onSignOut }) => {
  return (
    <div className="min-h-screen bg-[#30343B] text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#3B4048] border border-[#626A75] p-7 text-center space-y-5 shadow-2xl">
        <div className="flex justify-center">
          <BrandLogo size="md" />
        </div>
        <div className="w-14 h-14 rounded-2xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7 text-[#FF5C70]" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            Acceso no autorizado
          </h2>
          <p className="text-sm text-[#D3D6DB] mt-2 leading-relaxed">
            La cuenta <strong className="text-white">{account.username || account.displayName}</strong> se encuentra inactiva o bloqueada. Contacte al administrador.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[46px] rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white hover:border-[#FF5C70] inline-flex items-center justify-center gap-2 transition"
        >
          <LogOut className="w-4 h-4" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );
};

interface ChangePasswordModalProps {
  onSuccess: (updatedUser: UserAccount) => void;
  onDismiss: () => void;
  isRecommendedInitial?: boolean;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  onSuccess,
  onDismiss,
  isRecommendedInitial = false,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    setSaving(true);
    try {
      const updated = await changeOwnPasswordClient(currentPassword, newPassword);
      onSuccess(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#C8102E]/20 border border-[#C8102E]/50 flex items-center justify-center">
              <KeyRound className="w-5 h-5 text-[#E31B36]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isRecommendedInitial ? 'Actualiza tu contraseña inicial' : 'Cambiar contraseña'}
              </h2>
              <p className="text-xs text-[#D3D6DB]">
                {isRecommendedInitial
                  ? 'Primer inicio de sesión detectado. Define una contraseña personal.'
                  : 'Actualiza tu clave de acceso a SST DATASTOCK'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar"
            className="text-[#D3D6DB] hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#D3D6DB] mb-1.5">
              Contraseña actual
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#D3D6DB] mb-1.5">
              Nueva contraseña (mínimo 6 caracteres)
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#D3D6DB] mb-1.5">
              Confirmar nueva contraseña
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#FF5C70]/15 border border-[#FF5C70]/45 p-3 text-xs text-[#FF5C70]">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            {isRecommendedInitial && (
              <button
                type="button"
                onClick={onDismiss}
                className="flex-1 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-[#D3D6DB] hover:text-white"
              >
                Continuar por ahora
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-xs font-bold disabled:opacity-60 transition"
            >
              {saving ? 'Guardando...' : 'Actualizar contraseña'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
