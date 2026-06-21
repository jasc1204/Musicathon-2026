import { useNavigate, useLocation } from "react-router-dom";
import ProfileBar from "./ProfileBar";

const Navbar = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const links = [
    { path: "/search", label: "Search" },
    { path: "/my-songs", label: "My Library" },
  ];

  return (
    <div className="flex items-center justify-between px-8 py-3 border-b border-white/[0.04]">
      <div className="flex items-center gap-6">
        <button
          onClick={() => navigate("/menu")}
          className="text-lg font-extrabold tracking-tight text-white/90 hover:text-white transition-colors"
        >
          Musicathon
        </button>
        <nav className="flex items-center gap-1">
          {links.map((link) => {
            const active = location.pathname === link.path;
            return (
              <button
                key={link.path}
                onClick={() => navigate(link.path)}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-all duration-200 ${
                  active
                    ? "text-white/90 bg-white/[0.06]"
                    : "text-white/40 hover:text-white/70 hover:bg-white/[0.03]"
                }`}
              >
                {link.label}
              </button>
            );
          })}
        </nav>
      </div>
      <ProfileBar />
    </div>
  );
};

export default Navbar;
