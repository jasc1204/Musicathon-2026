interface DevicePickersProps {
  mics: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
  mic: string;
  speaker: string;
  setMic: (id: string) => void;
  setSpeaker: (id: string) => void;
  denied: boolean;
  spkSupported: boolean;
}

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none"><path d="M6 9l6 6 6-6" /></svg>
);

const selectCls =
  "appearance-none w-full bg-white/[0.05] border border-white/12 rounded-lg pl-3 pr-9 py-2.5 text-sm font-medium text-white/85 hover:border-sky-400/40 focus:outline-none focus:border-sky-400/60 cursor-pointer transition-colors";

const DevicePickers = ({ mics, speakers, mic, speaker, setMic, setSpeaker, denied, spkSupported }: DevicePickersProps) => (
  <div className="space-y-4 text-left">
    {denied && (
      <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200/90">
        Microphone access is blocked, so device names can't be shown. Allow mic access in your browser to pick a specific device.
      </div>
    )}

    {/* Microphone */}
    <div>
      <label className="flex items-center gap-2 text-xs font-semibold text-white/70 mb-2">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-300"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /></svg>
        Microphone
      </label>
      <div className="relative">
        <select className={selectCls} value={mic} onChange={(e) => setMic(e.target.value)}>
          <option value="" className="bg-[#0b0e16]">System default</option>
          {mics.map((d) => (
            <option key={d.deviceId} value={d.deviceId} className="bg-[#0b0e16]">
              {d.label || `Microphone ${d.deviceId.slice(0, 6)}`}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
    </div>

    {/* Speaker */}
    <div>
      <label className="flex items-center gap-2 text-xs font-semibold text-white/70 mb-2">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-300"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" /></svg>
        Speaker / Output
      </label>
      <div className="relative">
        <select className={selectCls} value={speaker} onChange={(e) => setSpeaker(e.target.value)} disabled={!spkSupported}>
          <option value="" className="bg-[#0b0e16]">System default</option>
          {speakers.map((d) => (
            <option key={d.deviceId} value={d.deviceId} className="bg-[#0b0e16]">
              {d.label || `Speaker ${d.deviceId.slice(0, 6)}`}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
      {!spkSupported && (
        <p className="text-[11px] text-white/30 mt-1.5">Output selection isn't supported in this browser — it'll use the system default.</p>
      )}
    </div>
  </div>
);

export default DevicePickers;
