import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

const Register = () => {
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState("");

  // No server-side auth in this build — keep the entered name locally so the
  // profile menu has something to show, then head into the app.
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = firstName.trim() || "Singer";
    try { localStorage.setItem("user", JSON.stringify({ name })); } catch { /* storage blocked */ }
    navigate("/menu");
  };

  return (
    <div className="relative flex items-center justify-center min-h-screen overflow-hidden bg-black">
      <div className="absolute inset-0 bg-gradient-to-br from-sky-950/40 via-black to-sky-950/20" />

      <main className="relative z-10 flex rounded-2xl overflow-hidden shadow-2xl shadow-sky-500/10 ring-1 ring-white/[0.08] backdrop-blur-xl">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 bg-white/[0.04] backdrop-blur-2xl w-96 px-10 py-12">
          <div className="mb-2">
            <h1 className="text-2xl font-bold text-white">Create account</h1>
            <p className="text-sm text-white/30 mt-1">Start singing in seconds</p>
          </div>

          <div className="flex gap-3">
            <div className="flex flex-col w-full">
              <label htmlFor="name" className="text-xs text-white/40 mb-1">First name</label>
              <input
                id="name"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="David"
                className="w-full px-3 py-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-white text-sm placeholder:text-white/15 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.07] transition-all duration-200"
              />
            </div>
            <div className="flex flex-col w-full">
              <label htmlFor="lastname" className="text-xs text-white/40 mb-1">Last name</label>
              <input
                id="lastname"
                type="text"
                placeholder="Cruz"
                className="w-full px-3 py-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-white text-sm placeholder:text-white/15 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.07] transition-all duration-200"
              />
            </div>
          </div>

          <div className="flex flex-col">
            <label htmlFor="email" className="text-xs text-white/40 mb-1">Email</label>
            <input
              id="email"
              type="email"
              placeholder="david.cruz@example.com"
              className="w-full px-3 py-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-white text-sm placeholder:text-white/15 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.07] transition-all duration-200"
            />
          </div>

          <div className="flex flex-col">
            <label htmlFor="username" className="text-xs text-white/40 mb-1">Username</label>
            <input
              id="username"
              type="text"
              placeholder="Choose a username"
              className="w-full px-3 py-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-white text-sm placeholder:text-white/15 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.07] transition-all duration-200"
            />
          </div>

          <div className="flex flex-col">
            <label htmlFor="password" className="text-xs text-white/40 mb-1">Password</label>
            <input
              id="password"
              type="password"
              placeholder="Create a password"
              className="w-full px-3 py-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-white text-sm placeholder:text-white/15 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.07] transition-all duration-200"
            />
          </div>

          <button
            type="submit"
            className="mt-2 w-full py-2.5 rounded-full bg-sky-900 hover:bg-sky-800 text-sm font-semibold text-white transition-all duration-200"
          >
            Register
          </button>

          <p className="text-center text-xs text-white/30">
            Already have an account?{" "}
            <Link to="/login" className="text-sky-400 hover:text-sky-300 transition-colors">
              Log in
            </Link>
          </p>
        </form>

        <div className="hidden md:flex w-96 flex-col justify-end p-8 relative overflow-hidden bg-gradient-to-br from-sky-950/60 to-black/40 backdrop-blur-sm">
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
          <div className="relative z-10">
            <p className="text-3xl font-extrabold text-white tracking-tight">Musicathon</p>
            <p className="text-sm text-white/40 mt-2">Your AI singing coach. Real-time pitch feedback, lyric syncing, and personalized coaching.</p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Register;
