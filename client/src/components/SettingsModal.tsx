import React, { useState } from 'react';
import { KeyRound, Map, ShieldCheck, X } from 'lucide-react';
import { useGameStore } from '../store/gameStore';

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, googleMapsApiKey, setGoogleMapsApiKey } =
    useGameStore();
  const [inputKey, setInputKey] = useState(googleMapsApiKey);

  if (!settingsOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleMapsApiKey(inputKey);
    setSettingsOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#101417] border border-[#394652] rounded-[2px] overflow-hidden">
        <div className="px-4 py-3 bg-[#161b1f] border-b border-[#242c33] flex items-center justify-between">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#dce3e8]">
            <Map className="w-4 h-4 text-[#d49a2a]" />
            <span>НАСТРОЙКИ КАРТ И ТЕРМИНАЛА</span>
          </div>
          <button
            onClick={() => setSettingsOpen(false)}
            className="p-1 text-[#7f8d99] hover:text-[#dce3e8] rounded-[2px]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="p-3 rounded-[2px] bg-[#090b0c] border border-[#242c33] text-xs text-[#7f8d99] space-y-1.5">
            <div className="flex items-center gap-2 font-mono font-semibold text-[#dce3e8]">
              <ShieldCheck className="w-4 h-4 text-[#d49a2a]" />
              <span>
                Текущий режим:{' '}
                {googleMapsApiKey ? (
                  <span className="text-[#4ca674]">Google Maps API + Street View</span>
                ) : (
                  <span className="text-[#d49a2a]">OSM / Esri Fallback Mode</span>
                )}
              </span>
            </div>
            <p className="leading-relaxed">
              Без ключа приложение работает на открытых спутниковых тайлах{' '}
              <span className="text-[#dce3e8]">Esri World Imagery</span>,{' '}
              <span className="text-[#dce3e8]">OpenStreetMap</span> и режиме наземной разведки.
              При указании ключа Google Maps активируются Google Satellite, Hybrid и Street View.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#dce3e8]">
              <KeyRound className="w-3.5 h-3.5 text-[#d49a2a]" />
              <span>GOOGLE MAPS JAVASCRIPT API KEY (опционально)</span>
            </label>
            <input
              type="text"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="AIzaSy... (оставьте пустым для OSM / Esri)"
              className="w-full px-3 py-2 rounded-[2px] bg-[#090b0c] border border-[#242c33] focus:border-[#d49a2a] focus:outline-none font-mono text-xs text-[#dce3e8] placeholder:text-[#4e5b66]"
            />
            <p className="text-[11px] text-[#4e5b66]">
              Ключ сохраняется локально в браузере или задаётся через{' '}
              <code className="text-[#7f8d99]">VITE_GOOGLE_MAPS_API_KEY</code>.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#242c33]">
            {googleMapsApiKey && (
              <button
                type="button"
                onClick={() => {
                  setInputKey('');
                  setGoogleMapsApiKey('');
                  setSettingsOpen(false);
                }}
                className="px-3 py-2 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-xs text-[#7f8d99]"
              >
                Сбросить ключ
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="px-3 py-2 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-xs text-[#7f8d99]"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-[2px] bg-[#d49a2a] hover:bg-[#e0a838] font-mono text-xs font-bold text-[#090b0c] transition-colors"
            >
              Сохранить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
