import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";

const ProfileBar = () => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    localStorage.removeItem("user");
    navigate("/login");
  };

  const userName = (() => {
    try {
      const raw = localStorage.getItem("user");
      if (raw) return JSON.parse(raw).name || "User";
    } catch {}
    return "User";
  })();

  const initials = userName.slice(0, 2).toUpperCase();

  return (
    <div ref={menuRef} className="relative flex items-center">
      <button
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/5 transition-colors"
      >
        <div className="w-8 h-8 rounded-lg bg-sky-900 flex items-center justify-center text-xs font-bold text-sky-300 ring-1 ring-white/10">
          {initials}
        </div>
        <span className="text-sm font-semibold text-white/80">{userName}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`text-white/40 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-2 w-44 rounded-xl border border-white/10 bg-[#0d1420] shadow-xl shadow-black/50 py-1 z-50">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-white/70 hover:bg-white/5 hover:text-white transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/40">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Log out
          </button>
        </div>
      )}
    </div>
  );
};

export default ProfileBar;
