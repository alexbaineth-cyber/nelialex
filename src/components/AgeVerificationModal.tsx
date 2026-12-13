import React, { useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { LanguageCode } from '../types/media';
import {
  loadAgeVerificationState,
  verifyAgeWithDob,
  verifyWithParentalPin,
} from '../lib/ageVerification';

interface AgeVerificationModalProps {
  language: LanguageCode;
  titleContext?: string;
  onVerified: () => void;
  onClose: () => void;
}

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTHS_SW = [
  'Januari',
  'Februari',
  'Machi',
  'Aprili',
  'Mei',
  'Juni',
  'Julai',
  'Agosti',
  'Septemba',
  'Oktoba',
  'Novemba',
  'Desemba',
];

export const AgeVerificationModal: React.FC<AgeVerificationModalProps> = ({
  language,
  titleContext,
  onVerified,
  onClose,
}) => {
  const isSw = language === 'sw';
  const currentYear = new Date().getFullYear();
  const savedState = loadAgeVerificationState();
  const hasPin = Boolean(savedState.pinCode);

  const [mode, setMode] = useState<'pin' | 'dob'>(hasPin ? 'pin' : 'dob');
  const [pinInput, setPinInput] = useState('');
  const [day, setDay] = useState('15');
  const [month, setMonth] = useState('6');
  const [year, setYear] = useState(String(currentYear - 25));
  const [optionalPin, setOptionalPin] = useState('');
  const [confirmed18, setConfirmed18] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const months = isSw ? MONTHS_SW : MONTHS_EN;
  const years = Array.from({ length: 95 }, (_, idx) => currentYear - idx);
  const days = Array.from({ length: 31 }, (_, idx) => idx + 1);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (verifyWithParentalPin(pinInput.trim())) {
      onVerified();
    } else {
      setErrorMsg(
        isSw
          ? 'PIN si sahihi. Jaribu tena au thibitisha kwa tarehe yako ya kuzaliwa.'
          : 'Incorrect security PIN. Retry or verify with your date of birth.'
      );
    }
  };

  const handleDobSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!confirmed18) {
      setErrorMsg(
        isSw
          ? 'Tafadhali weka tiki kuthibitisha kuwa una umri wa miaka 18 au zaidi.'
          : 'Please tick the confirmation box verifying you are 18 years or older.'
      );
      return;
    }

    if (optionalPin && !/^\d{4}$/.test(optionalPin.trim())) {
      setErrorMsg(
        isSw
          ? 'PIN ya usalama lazima iwe tarakimu 4 (au iache wazi).'
          : 'Security PIN must be exactly 4 digits (or leave it blank).'
      );
      return;
    }

    const result = verifyAgeWithDob(
      Number(day),
      Number(month),
      Number(year),
      optionalPin.trim() || undefined
    );

    if (!result.ok) {
      if (result.error === 'underage') {
        setErrorMsg(
          isSw
            ? 'Samahani, sehemu hii ya Adult Theme (18+) ni kwa wenye umri wa miaka 18 na kuendelea pekee.'
            : 'Access denied: Adult Theme (18+) content is strictly restricted to viewers aged 18 and older.'
        );
      } else {
        setErrorMsg(
          isSw
            ? 'Tarehe ya kuzaliwa si sahihi. Hakikisha siku, mwezi na mwaka.'
            : 'Invalid date of birth. Please check day, month, and year.'
        );
      }
      return;
    }

    onVerified();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSw ? 'Uthibitisho wa Umri 18+' : 'Age Verification 18+'}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 select-none"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-amber-500/30 bg-[#121218] p-6 text-zinc-100 shadow-[0_24px_80px_rgba(0,0,0,0.95)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/8 text-zinc-400 hover:bg-white/15 hover:text-white transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <span className="inline-block rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              18+ Mature Cinema
            </span>
            <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-white">
              {isSw ? 'Uthibitisho wa Umri (18+)' : 'Age Verification Required (18+)'}
            </h2>
          </div>
        </div>

        <p className="mt-3 text-xs sm:text-sm text-zinc-300 leading-relaxed">
          {titleContext
            ? isSw
              ? `"${titleContext}" imewekwa kwenye kategoria ya Adult Theme (18+ · tamthilia na filamu za watu wazima zinazofanana na TV-MA/R). Thibitisha umri wako kuendelea.`
              : `"${titleContext}" is rated Adult Theme (18+ · mature mainstream cinema similar to TV-MA / R). Verify your age to unlock access.`
            : isSw
            ? 'Sehemu ya Adult Theme (18+) ina filamu za watu wazima zilizopimwa 18+ / TV-MA (tamthilia za mapenzi, uhalifu na msisimko). Thibitisha umri wako ili kuendelea.'
            : 'The Adult Theme (18+) section contains mature-themed feature films and dramas (18+ / TV-MA / R-rated cinema). Verify your age to continue.'}
        </p>

        {hasPin && (
          <div className="mt-4 flex gap-2 rounded-lg bg-[#1A1A23] p-1">
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setMode('pin');
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                mode === 'pin' ? 'bg-[#F41E83] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {isSw ? 'Fungua kwa PIN' : 'Unlock with PIN'}
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setMode('dob');
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                mode === 'dob' ? 'bg-[#F41E83] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {isSw ? 'Tarehe ya Kuzaliwa' : 'Date of Birth'}
            </button>
          </div>
        )}

        {mode === 'pin' && hasPin ? (
          <form onSubmit={handlePinSubmit} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                {isSw ? 'Weka PIN ya Usalama (Tarakimu 4)' : 'Enter 4-Digit Security PIN'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  autoFocus
                  className="w-full rounded-lg border border-white/15 bg-[#1B1B24] pl-9 pr-3 py-2.5 text-center text-base tracking-[0.5em] font-mono text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-lg bg-white/10 hover:bg-white/15 py-2.5 text-xs sm:text-sm font-semibold text-zinc-200 transition-colors"
              >
                {isSw ? 'Rudi Nyuma' : 'Go Back'}
              </button>
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isSw ? 'Fungua 18+' : 'Unlock 18+'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleDobSubmit} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                {isSw ? 'Tarehe Yako ya Kuzaliwa' : 'Your Date of Birth'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Birth Day"
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#1B1B24] px-2.5 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Birth Month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#1B1B24] px-2.5 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  {months.map((label, idx) => (
                    <option key={label} value={idx + 1}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Birth Year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#1B1B24] px-2.5 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!hasPin && (
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  {isSw
                    ? 'Weka PIN ya Usalama ya Tarakimu 4 (Hiari)'
                    : 'Set Optional 4-Digit Security Lock PIN'}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={optionalPin}
                  onChange={(e) => setOptionalPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={isSw ? 'Mfano: 1234 (Hiari)' : 'e.g. 1234 (Optional)'}
                  className="w-full rounded-lg border border-white/15 bg-[#1B1B24] px-3 py-2 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-lg bg-[#1A1A23] border border-white/8 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed18}
                onChange={(e) => setConfirmed18(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#F41E83] rounded shrink-0"
              />
              <span className="text-[11px] sm:text-xs text-zinc-300 leading-snug">
                {isSw
                  ? 'Ninathibitisha kuwa nina umri wa miaka 18 au zaidi na ninakubali kutazama maudhui ya filamu za watu wazima (18+).'
                  : 'I confirm that I am 18 years of age or older and wish to view 18+ mature-themed cinema.'}
              </span>
            </label>

            {errorMsg && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-lg bg-white/10 hover:bg-white/15 py-2.5 text-xs sm:text-sm font-semibold text-zinc-200 transition-colors"
              >
                {isSw ? 'Ondoka' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isSw ? 'Thibitisha 18+' : 'Verify & Continue'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
